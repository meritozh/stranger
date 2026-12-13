use crate::storage;
use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Number, Value};
use std::fs;
use std::path::PathBuf;

/// A subscribed remote rule-provider definition (compiled into `rule-providers` + `RULE-SET` rule).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CustomRuleProvider {
    pub id: String,
    pub name: String,
    pub url: String,
    #[serde(default = "default_behavior")]
    pub behavior: String,
    #[serde(default = "default_format")]
    pub format: String,
    #[serde(default = "default_target")]
    pub target: String,
    #[serde(default)]
    pub no_resolve: bool,
    #[serde(default = "default_interval")]
    pub interval: u64,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub created_at: u64,
}

fn default_behavior() -> String {
    "domain".to_string()
}

fn default_format() -> String {
    "yaml".to_string()
}

fn default_target() -> String {
    "DIRECT".to_string()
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

pub fn provider_rel_path(id: &str, format: &str) -> String {
    let ext = match format.trim() {
        "mrs" => "mrs",
        "text" => "txt",
        _ => "yaml",
    };
    format!("./ruleset/{}.{}", storage::sanitize_id(id), ext)
}

pub fn cleanup_provider_cache(id: &str) {
    let safe_id = storage::sanitize_id(id);
    let dir = storage::data_dir().join("ruleset");
    for ext in ["yaml", "txt", "mrs"] {
        storage::remove_file_if_exists(&dir.join(format!("{safe_id}.{ext}")));
    }
}

pub fn validate_provider_input(
    name: &str,
    url: &str,
    behavior: &str,
    format: &str,
    target: &str,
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

    let url = url.trim();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("Rule provider URL must start with http:// or https://".into());
    }

    if !matches!(behavior.trim(), "domain" | "ipcidr" | "classical") {
        return Err(format!("Unsupported rule-provider behavior: {behavior}"));
    }

    if !matches!(format.trim(), "yaml" | "text" | "mrs") {
        return Err(format!("Unsupported rule-provider format: {format}"));
    }

    let target = target.trim();
    if target.is_empty() || target.contains(',') || target.contains('\n') || target.contains('\r') {
        return Err("Policy target cannot be empty or contain commas".into());
    }

    if interval < 60 {
        return Err("Update interval must be at least 60 seconds".into());
    }

    Ok(())
}

pub fn to_yaml_mapping(provider: &CustomRuleProvider) -> Mapping {
    let mut map = Mapping::new();
    map.insert(Value::String("type".into()), Value::String("http".into()));
    map.insert(
        Value::String("behavior".into()),
        Value::String(provider.behavior.trim().to_string()),
    );
    map.insert(
        Value::String("format".into()),
        Value::String(provider.format.trim().to_string()),
    );
    map.insert(
        Value::String("url".into()),
        Value::String(provider.url.trim().to_string()),
    );
    map.insert(
        Value::String("path".into()),
        Value::String(provider_rel_path(&provider.id, &provider.format)),
    );
    map.insert(
        Value::String("interval".into()),
        Value::Number(Number::from(provider.interval.max(60))),
    );
    map
}

pub fn to_rule_set_line(provider: &CustomRuleProvider) -> String {
    let name = provider.name.trim();
    let target = provider.target.trim();
    let supports_no_resolve = matches!(provider.behavior.trim(), "ipcidr" | "classical");
    if provider.no_resolve && supports_no_resolve {
        format!("RULE-SET,{name},{target},no-resolve")
    } else {
        format!("RULE-SET,{name},{target}")
    }
}

/// Build the Loyalsoldier/clash-rules preset list (using jsDelivr @release CDN URLs and yaml format).
pub fn loyalsoldier_presets(proxy_target: &str) -> Vec<CustomRuleProvider> {
    let resolved_proxy = if proxy_target.trim().is_empty() {
        "PROXY"
    } else {
        proxy_target.trim()
    };
    let specs: &[(&str, &str, &str, bool)] = &[
        ("private", "domain", "DIRECT", false),
        ("lancidr", "ipcidr", "DIRECT", true),
        ("reject", "domain", "REJECT", false),
        ("icloud", "domain", "DIRECT", false),
        ("apple", "domain", "DIRECT", false),
        ("google", "domain", resolved_proxy, false),
        ("proxy", "domain", resolved_proxy, false),
        ("gfw", "domain", resolved_proxy, false),
        ("tld-not-cn", "domain", resolved_proxy, false),
        ("telegramcidr", "ipcidr", resolved_proxy, true),
        ("direct", "domain", "DIRECT", false),
        ("cncidr", "ipcidr", "DIRECT", true),
    ];
    let now = storage::now_secs();
    specs
        .iter()
        .enumerate()
        .map(|(idx, (name, behavior, target, no_resolve))| CustomRuleProvider {
            id: format!("rp_ls_{}", name.replace('-', "_")),
            name: (*name).to_string(),
            url: format!("https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/{name}.txt"),
            behavior: (*behavior).to_string(),
            format: "yaml".to_string(),
            target: (*target).to_string(),
            no_resolve: *no_resolve,
            interval: 86400,
            enabled: true,
            created_at: now + idx as u64,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_and_compiles_rule_providers_and_loyalsoldier_preset() {
        let presets = loyalsoldier_presets("PROXY");
        assert_eq!(presets.len(), 12);
        let reject = presets.iter().find(|p| p.name == "reject").unwrap();
        assert_eq!(reject.behavior, "domain");
        assert_eq!(reject.format, "yaml");
        assert_eq!(reject.target, "REJECT");
        assert!(!reject.no_resolve);
        assert_eq!(
            reject.url,
            "https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/reject.txt"
        );
        assert_eq!(to_rule_set_line(reject), "RULE-SET,reject,REJECT");

        let cncidr = presets.iter().find(|p| p.name == "cncidr").unwrap();
        assert_eq!(cncidr.behavior, "ipcidr");
        assert!(cncidr.no_resolve);
        assert_eq!(to_rule_set_line(cncidr), "RULE-SET,cncidr,DIRECT,no-resolve");

        let yaml_map = to_yaml_mapping(cncidr);
        assert_eq!(
            yaml_map.get(Value::String("type".into())).and_then(|v| v.as_str()),
            Some("http")
        );
        assert_eq!(
            yaml_map.get(Value::String("format".into())).and_then(|v| v.as_str()),
            Some("yaml")
        );
        assert_eq!(
            yaml_map.get(Value::String("behavior".into())).and_then(|v| v.as_str()),
            Some("ipcidr")
        );
        assert_eq!(
            yaml_map.get(Value::String("path".into())).and_then(|v| v.as_str()),
            Some("./ruleset/rp_ls_cncidr.yaml")
        );

        assert!(validate_provider_input(
            "reject",
            "https://example.com/a.txt",
            "domain",
            "yaml",
            "REJECT",
            86400,
            &presets,
            None,
        )
        .is_err());
        assert!(validate_provider_input(
            "bad,name",
            "https://example.com/a.txt",
            "domain",
            "yaml",
            "REJECT",
            86400,
            &[],
            None,
        )
        .is_err());
        assert!(validate_provider_input(
            "custom",
            "ftp://example.com/a.txt",
            "domain",
            "yaml",
            "PROXY",
            86400,
            &[],
            None,
        )
        .is_err());
        assert!(validate_provider_input(
            "custom",
            "https://example.com/a.txt",
            "domain",
            "yaml",
            "PROXY",
            86400,
            &[],
            None,
        )
        .is_ok());
    }
}
