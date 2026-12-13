use crate::storage;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

fn default_true() -> bool {
    true
}

fn default_source_kind() -> String {
    "http".into()
}

fn default_interval() -> u64 {
    43200
}

fn default_proxy() -> String {
    "DIRECT".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomProxyProvider {
    #[serde(default)]
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_source_kind")]
    pub source_kind: String, // "http" | "profile" | "custom_nodes"
    #[serde(default)]
    pub url: String,
    #[serde(default = "default_interval")]
    pub interval: u64,
    #[serde(default = "default_proxy")]
    pub proxy: String,
    #[serde(default)]
    pub profile_id: Option<String>,
    #[serde(default)]
    pub custom_node_ids: Vec<String>,
    #[serde(default)]
    pub dialer_proxy: String,
    #[serde(default)]
    pub additional_prefix: String,
    #[serde(default)]
    pub updated_at: u64,
}

fn custom_providers_path() -> PathBuf {
    storage::data_dir().join("custom_providers.json")
}

pub fn load_providers() -> Vec<CustomProxyProvider> {
    fs::read_to_string(custom_providers_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_providers(list: &[CustomProxyProvider]) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(custom_providers_path(), raw).map_err(|e| e.to_string())
}

pub fn provider_rel_path(id: &str) -> String {
    format!("./providers/cp-{}.yaml", storage::sanitize_id(id))
}

pub fn provider_abs_path(id: &str) -> PathBuf {
    storage::data_dir()
        .join("providers")
        .join(format!("cp-{}.yaml", storage::sanitize_id(id)))
}

pub fn cleanup_provider_cache(id: &str) {
    storage::remove_file_if_exists(&provider_abs_path(id));
    let prefix = format!("cp-{}-", storage::sanitize_id(id));
    let providers_dir = storage::data_dir().join("providers");
    if let Ok(entries) = fs::read_dir(providers_dir) {
        for entry in entries.flatten() {
            let fname = entry.file_name();
            let s = fname.to_string_lossy();
            if s.starts_with(&prefix) && s.ends_with(".yaml") {
                storage::remove_file_if_exists(&entry.path());
            }
        }
    }
}

pub fn validate_provider_input(provider: &CustomProxyProvider) -> Result<(), String> {
    let name = provider.name.trim();
    if name.is_empty() {
        return Err("请输入代理集名称 (proxy-providers key)".into());
    }
    if name.contains('/') || name.contains('\\') || name.contains('\n') || name.contains('\r') {
        return Err("代理集名称不能包含斜杠或换行符".into());
    }

    match provider.source_kind.trim() {
        "http" => {
            let url = provider.url.trim();
            if !(url.starts_with("https://") || url.starts_with("http://")) {
                return Err("请填写有效的 http:// 或 https:// 订阅链接".into());
            }
        }
        "profile" => {
            let pid = provider
                .profile_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty());
            if pid.is_none() {
                return Err("请选择提供节点的配置文件".into());
            }
        }
        "custom_nodes" => {}
        other => return Err(format!("不支持的代理集来源类型: {other}")),
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_provider() -> CustomProxyProvider {
        CustomProxyProvider {
            id: "prov_1".into(),
            name: "airport-tokyo".into(),
            enabled: true,
            source_kind: "http".into(),
            url: "https://1.2.3.4:8443/sub?token=secret".into(),
            interval: 43200,
            proxy: "DIRECT".into(),
            profile_id: None,
            custom_node_ids: vec![],
            dialer_proxy: "Airport · 香港入口".into(),
            additional_prefix: "东京 · ".into(),
            updated_at: 0,
        }
    }

    #[test]
    fn validates_provider_inputs() {
        assert!(validate_provider_input(&sample_provider()).is_ok());

        let mut bad_name = sample_provider();
        bad_name.name = "bad/name".into();
        assert!(validate_provider_input(&bad_name).is_err());

        let mut bad_url = sample_provider();
        bad_url.url = "ftp://example.com".into();
        assert!(validate_provider_input(&bad_url).is_err());

        let mut missing_prof = sample_provider();
        missing_prof.source_kind = "profile".into();
        missing_prof.profile_id = None;
        assert!(validate_provider_input(&missing_prof).is_err());
    }

    #[test]
    fn builds_expected_provider_paths() {
        assert_eq!(provider_rel_path("prov_1"), "./providers/cp-prov_1.yaml");
        assert!(provider_abs_path("prov_1")
            .to_string_lossy()
            .ends_with("providers/cp-prov_1.yaml"));
    }
}
