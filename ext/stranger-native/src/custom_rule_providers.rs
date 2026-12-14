use crate::storage;
use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Number, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

/// A custom mihomo `rule-providers` definition (pure rule-set metadata, no target policy).
/// Target policies are assigned explicitly in `rules` via `RULE-SET,<name>,<target>`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomRuleProvider {
    pub id: String,
    pub name: String,
    #[serde(default = "default_provider_type")]
    pub provider_type: String, // "http" | "file"
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub path: String,
    #[serde(default = "default_behavior")]
    pub behavior: String, // "domain" | "ipcidr" | "classical"
    #[serde(default = "default_format")]
    pub format: String, // "yaml" | "text" | "mrs"
    #[serde(default = "default_interval")]
    pub interval: u64,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub created_at: u64,
}

fn default_provider_type() -> String {
    "http".to_string()
}

fn default_behavior() -> String {
    "domain".to_string()
}

fn default_format() -> String {
    "yaml".to_string()
}

fn default_interval() -> u64 {
    86400
}

fn default_true() -> bool {
    true
}

pub fn providers_path() -> PathBuf {
    storage::data_dir().join("custom_rule_providers.json")
}

pub fn load_providers() -> Vec<CustomRuleProvider> {
    let path = providers_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(list) = serde_json::from_str::<Vec<CustomRuleProvider>>(&raw) {
            return list;
        }
    }
    Vec::new()
}

pub fn save_providers(list: &[CustomRuleProvider]) -> Result<(), String> {
    let path = providers_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(&path, json).map_err(|e| e.to_string())
}

pub fn default_rel_path(name: &str, id: &str, format: &str) -> String {
    let ext = match format.trim() {
        "mrs" => "mrs",
        "text" => "txt",
        _ => "yaml",
    };
    let stem = storage::sanitize_id(if !name.trim().is_empty() { name } else { id });
    format!("./ruleset/{stem}.{ext}")
}

pub fn effective_path(provider: &CustomRuleProvider) -> String {
    let custom = provider.path.trim();
    if !custom.is_empty() {
        return custom.to_string();
    }
    default_rel_path(&provider.name, &provider.id, &provider.format)
}

fn is_safe_relative_ruleset_path(p: &str) -> Option<PathBuf> {
    let trimmed = p.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = Path::new(trimmed);
    if path.is_absolute() {
        return None;
    }
    let mut cleaned = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::Normal(seg) => cleaned.push(seg),
            _ => return None,
        }
    }
    if cleaned.as_os_str().is_empty() {
        return None;
    }
    Some(storage::data_dir().join(cleaned))
}

pub fn cleanup_provider_cache(provider: &CustomRuleProvider) {
    let dir = storage::data_dir().join("ruleset");
    for stem in [storage::sanitize_id(&provider.id), storage::sanitize_id(&provider.name)] {
        for ext in ["yaml", "txt", "mrs"] {
            storage::remove_file_if_exists(&dir.join(format!("{stem}.{ext}")));
        }
    }
    if provider.provider_type.trim() == "http" {
        if let Some(abs) = is_safe_relative_ruleset_path(&provider.path) {
            storage::remove_file_if_exists(&abs);
        }
    }
}

pub fn infer_format(url: &str, path: &str) -> String {
    for candidate in [url, path] {
        let clean = candidate
            .trim()
            .split(&['?', '#'][..])
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();
        if clean.ends_with(".mrs") {
            return "mrs".to_string();
        }
        if clean.ends_with(".list") {
            return "text".to_string();
        }
    }
    "yaml".to_string()
}

pub fn validate_provider_input(
    name: &str,
    provider_type: &str,
    url: &str,
    path: &str,
    behavior: &str,
    format: &str,
    interval: u64,
    existing: &[CustomRuleProvider],
    ignore_id: Option<&str>,
) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Rule provider name cannot be empty".into());
    }
    if name.contains(',') || name.contains('\n') || name.contains('\r') {
        return Err("Rule provider name cannot contain commas or line breaks".into());
    }
    if existing
        .iter()
        .any(|p| Some(p.id.as_str()) != ignore_id && p.name.eq_ignore_ascii_case(name))
    {
        return Err(format!("Rule provider '{name}' already exists"));
    }

    let ptype = provider_type.trim();
    if !matches!(ptype, "http" | "file") {
        return Err(format!("Unsupported rule-provider type: {provider_type}"));
    }

    if ptype == "http" {
        let url = url.trim();
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return Err(format!(
                "Rule provider '{name}' URL must start with http:// or https://"
            ));
        }
        if interval < 60 {
            return Err(format!(
                "Rule provider '{name}' update interval must be at least 60 seconds"
            ));
        }
    } else if path.trim().is_empty() {
        return Err(format!(
            "Rule provider '{name}' of type 'file' requires a path"
        ));
    }

    if !matches!(behavior.trim(), "domain" | "ipcidr" | "classical") {
        return Err(format!(
            "Rule provider '{name}' has unsupported behavior: {behavior}"
        ));
    }

    if !matches!(format.trim(), "yaml" | "text" | "mrs") {
        return Err(format!(
            "Rule provider '{name}' has unsupported format: {format}"
        ));
    }

    Ok(())
}

pub fn to_yaml_mapping(provider: &CustomRuleProvider) -> Mapping {
    let ptype = if provider.provider_type.trim() == "file" {
        "file"
    } else {
        "http"
    };
    let mut map = Mapping::new();
    map.insert(Value::String("type".into()), Value::String(ptype.into()));
    map.insert(
        Value::String("behavior".into()),
        Value::String(provider.behavior.trim().to_string()),
    );
    map.insert(
        Value::String("format".into()),
        Value::String(provider.format.trim().to_string()),
    );
    if ptype == "http" {
        map.insert(
            Value::String("url".into()),
            Value::String(provider.url.trim().to_string()),
        );
    }
    map.insert(
        Value::String("path".into()),
        Value::String(effective_path(provider)),
    );
    if ptype == "http" {
        map.insert(
            Value::String("interval".into()),
            Value::Number(Number::from(provider.interval.max(60))),
        );
    }
    map
}

/// Parse one or more Clash/mihomo `rule-providers` definitions from YAML.
/// Accepts either a top-level `rule-providers:` mapping or a bare mapping of `<name>: { ... }`.
pub fn parse_rule_providers_yaml(raw_yaml: &str) -> Result<Vec<CustomRuleProvider>, String> {
    let trimmed = raw_yaml.trim();
    if trimmed.is_empty() {
        return Err("YAML 内容不能为空".into());
    }
    let val: Value =
        serde_yaml::from_str(trimmed).map_err(|e| format!("YAML 语法错误: {e}"))?;
    let Value::Mapping(root) = val else {
        return Err("请输入有效的 rule-providers YAML 映射对象".into());
    };

    let entries = if let Some(inner) = root.get(Value::String("rule-providers".into())) {
        inner
            .as_mapping()
            .ok_or_else(|| "rule-providers 必须是一个键值对映射对象".to_string())?
    } else {
        &root
    };

    if entries.is_empty() {
        return Err("未在 YAML 中找到任何 Rule Provider 定义".into());
    }

    let now = storage::now_secs();
    let mut seen_names: HashSet<String> = HashSet::new();
    let mut out = Vec::with_capacity(entries.len());

    for (idx, (k, v)) in entries.iter().enumerate() {
        let name = k
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Rule Provider 名称必须是非空字符串".to_string())?
            .to_string();

        if !seen_names.insert(name.to_ascii_lowercase()) {
            return Err(format!("YAML 中存在重复的 Rule Provider 名称: {name}"));
        }

        let map = v
            .as_mapping()
            .ok_or_else(|| format!("Rule Provider '{name}' 的配置必须是一个 YAML 对象"))?;

        let provider_type = map
            .get(Value::String("type".into()))
            .and_then(|x| x.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(default_provider_type);

        let behavior = map
            .get(Value::String("behavior".into()))
            .and_then(|x| x.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(default_behavior);

        let url = map
            .get(Value::String("url".into()))
            .and_then(|x| x.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();

        let path = map
            .get(Value::String("path".into()))
            .and_then(|x| x.as_str())
            .map(str::trim)
            .unwrap_or("")
            .to_string();

        let format = map
            .get(Value::String("format".into()))
            .and_then(|x| x.as_str())
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| infer_format(&url, &path));

        let interval = map
            .get(Value::String("interval".into()))
            .and_then(|x| x.as_u64())
            .filter(|v| *v > 0)
            .unwrap_or_else(default_interval);

        validate_provider_input(
            &name,
            &provider_type,
            &url,
            &path,
            &behavior,
            &format,
            interval,
            &[],
            None,
        )?;

        out.push(CustomRuleProvider {
            id: storage::generate_id(&format!("rp{idx}")),
            name,
            provider_type,
            url,
            path,
            behavior,
            format,
            interval,
            enabled: true,
            created_at: now + idx as u64,
        });
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_multiple_rule_providers_from_yaml_without_target_policy() {
        let yaml = r#"
rule-providers:
  reject:
    type: http
    behavior: domain
    url: "https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/reject.txt"
    path: ./ruleset/reject.yaml
    interval: 86400

  icloud:
    type: http
    behavior: domain
    url: "https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/icloud.txt"
    path: ./ruleset/icloud.yaml
    interval: 86400

  apple:
    type: http
    behavior: domain
    url: "https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/apple.txt"
    path: ./ruleset/apple.yaml
    interval: 86400

  google:
    type: http
    behavior: domain
    url: "https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/google.txt"
    path: ./ruleset/google.yaml
    interval: 86400
"#;
        let parsed = parse_rule_providers_yaml(yaml).unwrap();
        assert_eq!(parsed.len(), 4);
        assert_eq!(parsed[0].name, "reject");
        assert_eq!(parsed[0].provider_type, "http");
        assert_eq!(parsed[0].behavior, "domain");
        assert_eq!(parsed[0].format, "yaml");
        assert_eq!(parsed[0].path, "./ruleset/reject.yaml");
        assert_eq!(parsed[0].interval, 86400);
        assert_eq!(parsed[3].name, "google");

        let yaml_map = to_yaml_mapping(&parsed[0]);
        assert_eq!(
            yaml_map.get(Value::String("type".into())).and_then(|v| v.as_str()),
            Some("http")
        );
        assert_eq!(
            yaml_map.get(Value::String("path".into())).and_then(|v| v.as_str()),
            Some("./ruleset/reject.yaml")
        );
        assert_eq!(
            yaml_map.get(Value::String("behavior".into())).and_then(|v| v.as_str()),
            Some("domain")
        );
    }

    #[test]
    fn parses_bare_rule_provider_mapping_and_validates_errors() {
        let bare = r#"
telegramcidr:
  type: http
  behavior: ipcidr
  url: "https://example.com/telegram.mrs"
  interval: 3600
local_set:
  type: file
  behavior: classical
  path: ./ruleset/local.yaml
"#;
        let parsed = parse_rule_providers_yaml(bare).unwrap();
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].name, "telegramcidr");
        assert_eq!(parsed[0].format, "mrs");
        assert_eq!(parsed[0].interval, 3600);
        assert_eq!(effective_path(&parsed[0]), "./ruleset/telegramcidr.mrs");

        assert_eq!(parsed[1].name, "local_set");
        assert_eq!(parsed[1].provider_type, "file");
        assert_eq!(parsed[1].path, "./ruleset/local.yaml");

        assert!(validate_provider_input(
            "bad,name",
            "http",
            "https://example.com/a.txt",
            "",
            "domain",
            "yaml",
            86400,
            &[],
            None,
        )
        .is_err());
        assert!(validate_provider_input(
            "custom",
            "http",
            "ftp://example.com/a.txt",
            "",
            "domain",
            "yaml",
            86400,
            &[],
            None,
        )
        .is_err());
        assert!(validate_provider_input(
            "custom",
            "file",
            "",
            "",
            "domain",
            "yaml",
            86400,
            &[],
            None,
        )
        .is_err());
    }
}