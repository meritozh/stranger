use crate::storage;
use serde::{Deserialize, Serialize};
use serde_yaml::{Mapping, Value};
use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;

fn default_true() -> bool {
    true
}

fn default_group_type() -> String {
    "select".into()
}

fn default_member_mode() -> String {
    "include_all_proxies".into()
}

fn default_interval() -> u64 {
    300
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomProxyGroup {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub order: i32,
    #[serde(default = "default_group_type")]
    pub group_type: String, // "select" | "url-test" | "fallback" | "load-balance"
    #[serde(default = "default_member_mode")]
    pub member_mode: String, // "include_all_proxies" | "include_all" | "providers" | "manual"
    #[serde(default)]
    pub proxies: Vec<String>,
    #[serde(default)]
    pub use_providers: Vec<String>,
    #[serde(default)]
    pub filter: String,
    #[serde(default)]
    pub exclude_filter: String,
    #[serde(default)]
    pub test_url: String,
    #[serde(default = "default_interval")]
    pub interval: u64,
    #[serde(default)]
    pub tolerance: Option<u64>,
    #[serde(default)]
    pub updated_at: u64,
}

fn custom_groups_path() -> PathBuf {
    storage::data_dir().join("custom_groups.json")
}

pub fn load_groups() -> Vec<CustomProxyGroup> {
    let mut items: Vec<CustomProxyGroup> = fs::read_to_string(custom_groups_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    items.sort_by_key(|g| g.order);
    items
}

pub fn save_groups(list: &[CustomProxyGroup]) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(custom_groups_path(), raw).map_err(|e| e.to_string())
}

fn is_reserved_group_name(name: &str) -> bool {
    matches!(
        name.trim().to_ascii_uppercase().as_str(),
        "DIRECT" | "REJECT" | "GLOBAL"
    )
}

pub fn validate_group_input(group: &CustomProxyGroup) -> Result<(), String> {
    let name = group.name.trim();
    if name.is_empty() {
        return Err("请输入策略组名称".into());
    }
    if is_reserved_group_name(name) {
        return Err("策略组名称不能使用 DIRECT、REJECT 或 GLOBAL".into());
    }

    let gtype = group.group_type.trim();
    if !matches!(
        gtype,
        "select" | "url-test" | "fallback" | "load-balance"
    ) {
        return Err(format!("不支持的策略组类型: {gtype}"));
    }

    let mode = group.member_mode.trim();
    if !matches!(
        mode,
        "include_all_proxies" | "include_all" | "providers" | "manual"
    ) {
        return Err(format!("不支持的成员来源模式: {mode}"));
    }

    let clean_proxies: Vec<&str> = group
        .proxies
        .iter()
        .map(String::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if clean_proxies.iter().any(|p| *p == name) {
        return Err("策略组不能引用自身作为成员".into());
    }

    let clean_providers: Vec<&str> = group
        .use_providers
        .iter()
        .map(String::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    if mode == "manual" && clean_proxies.is_empty() {
        return Err("手动指定模式下请至少添加一个节点、子策略组或 DIRECT/REJECT".into());
    }
    if mode == "providers" && clean_providers.is_empty() && clean_proxies.is_empty() {
        return Err("请至少指定一个 proxy-provider 名称或成员节点".into());
    }

    Ok(())
}

impl CustomProxyGroup {
    pub fn to_yaml_mapping(&self, default_test_url: &str) -> Mapping {
        let mut map = Mapping::new();
        let group_name = self.name.trim();
        let gtype = self.group_type.trim();
        let mode = self.member_mode.trim();

        map.insert(
            Value::String("name".into()),
            Value::String(group_name.to_string()),
        );
        map.insert(
            Value::String("type".into()),
            Value::String(if gtype.is_empty() {
                "select".into()
            } else {
                gtype.to_string()
            }),
        );

        let mut seen_proxies = HashSet::new();
        let proxies_seq: Vec<Value> = self
            .proxies
            .iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty() && *s != group_name)
            .filter(|s| seen_proxies.insert((*s).to_string()))
            .map(|s| Value::String(s.to_string()))
            .collect();
        if !proxies_seq.is_empty() {
            map.insert(Value::String("proxies".into()), Value::Sequence(proxies_seq));
        }

        match mode {
            "include_all_proxies" => {
                map.insert(
                    Value::String("include-all-proxies".into()),
                    Value::Bool(true),
                );
            }
            "include_all" => {
                map.insert(Value::String("include-all".into()), Value::Bool(true));
            }
            "providers" => {
                let mut seen_use = HashSet::new();
                let use_seq: Vec<Value> = self
                    .use_providers
                    .iter()
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .filter(|s| seen_use.insert((*s).to_string()))
                    .map(|s| Value::String(s.to_string()))
                    .collect();
                if !use_seq.is_empty() {
                    map.insert(Value::String("use".into()), Value::Sequence(use_seq));
                }
            }
            _ => {}
        }

        if mode != "manual" {
            let f = self.filter.trim();
            if !f.is_empty() {
                map.insert(Value::String("filter".into()), Value::String(f.to_string()));
            }
            let ef = self.exclude_filter.trim();
            if !ef.is_empty() {
                map.insert(
                    Value::String("exclude-filter".into()),
                    Value::String(ef.to_string()),
                );
            }
        }

        if matches!(gtype, "url-test" | "fallback" | "load-balance") {
            let url = if self.test_url.trim().is_empty() {
                default_test_url.trim()
            } else {
                self.test_url.trim()
            };
            if !url.is_empty() {
                map.insert(Value::String("url".into()), Value::String(url.to_string()));
            }
            let interval = if self.interval > 0 { self.interval } else { 300 };
            map.insert(
                Value::String("interval".into()),
                Value::Number(serde_yaml::Number::from(interval)),
            );
            if gtype == "url-test" {
                let tol = self.tolerance.unwrap_or(50);
                map.insert(
                    Value::String("tolerance".into()),
                    Value::Number(serde_yaml::Number::from(tol)),
                );
            }
        }

        map
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_group() -> CustomProxyGroup {
        CustomProxyGroup {
            id: "grp_1".into(),
            name: "PROXY".into(),
            enabled: true,
            order: 0,
            group_type: "select".into(),
            member_mode: "include_all_proxies".into(),
            proxies: vec!["HK-Auto".into(), "DIRECT".into()],
            use_providers: vec![],
            filter: "(?i)香港|日本".into(),
            exclude_filter: "倍率".into(),
            test_url: String::new(),
            interval: 300,
            tolerance: None,
            updated_at: 0,
        }
    }

    #[test]
    fn emits_select_with_include_all_proxies_and_regex_filters() {
        let g = sample_group();
        assert!(validate_group_input(&g).is_ok());
        let map = g.to_yaml_mapping("https://www.gstatic.com/generate_204");
        assert_eq!(map[Value::String("name".into())], Value::String("PROXY".into()));
        assert_eq!(map[Value::String("type".into())], Value::String("select".into()));
        assert_eq!(
            map[Value::String("include-all-proxies".into())],
            Value::Bool(true)
        );
        assert_eq!(
            map[Value::String("filter".into())],
            Value::String("(?i)香港|日本".into())
        );
        assert_eq!(
            map[Value::String("exclude-filter".into())],
            Value::String("倍率".into())
        );
        let proxies = map[Value::String("proxies".into())].as_sequence().unwrap();
        assert_eq!(
            proxies,
            &vec![Value::String("HK-Auto".into()), Value::String("DIRECT".into())]
        );
        assert!(map.get(Value::String("url".into())).is_none());
    }

    #[test]
    fn emits_url_test_with_tolerance_and_interval() {
        let mut g = sample_group();
        g.name = "HK-Auto".into();
        g.group_type = "url-test".into();
        g.proxies = vec![];
        g.interval = 180;
        g.tolerance = Some(80);
        let map = g.to_yaml_mapping("https://cp.cloudflare.com/generate_204");
        assert_eq!(
            map[Value::String("type".into())],
            Value::String("url-test".into())
        );
        assert_eq!(
            map[Value::String("url".into())],
            Value::String("https://cp.cloudflare.com/generate_204".into())
        );
        assert_eq!(
            map[Value::String("interval".into())],
            Value::Number(180.into())
        );
        assert_eq!(
            map[Value::String("tolerance".into())],
            Value::Number(80.into())
        );
    }

    #[test]
    fn validates_manual_mode_reserved_names_and_self_cycle() {
        let mut g = sample_group();
        g.member_mode = "manual".into();
        g.proxies = vec![];
        assert!(validate_group_input(&g).is_err());

        g.proxies = vec!["DIRECT".into()];
        assert!(validate_group_input(&g).is_ok());

        g.proxies = vec!["PROXY".into()];
        assert!(validate_group_input(&g).is_err());

        g.name = "GLOBAL".into();
        g.proxies = vec!["DIRECT".into()];
        assert!(validate_group_input(&g).is_err());
    }
}
