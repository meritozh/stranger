use crate::models::{AppSettings, OverrideMeta, ProfileMeta, SubscriptionInfo};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn generate_id(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{prefix}_{:x}", nanos)
}

pub fn data_dir() -> PathBuf {
    // Prefer Apple App Group shared container so PacketTunnel.appex & main app share runtime.yaml
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    {
        if let Some(group_dir) = crate::apple_runtime::app_group_container() {
            let p = group_dir.join("Stranger");
            if fs::create_dir_all(&p).is_ok() && fs::read_dir(&p).is_ok() {
                return p;
            }
        }
    }

    if let Ok(home) = std::env::var("HOME") {
        #[cfg(target_os = "macos")]
        let base = PathBuf::from(home)
            .join("Library")
            .join("Application Support")
            .join("io.augite.stranger");
        #[cfg(not(target_os = "macos"))]
        let base = PathBuf::from(home).join("Documents").join("Stranger");
        let _ = fs::create_dir_all(&base);
        return base;
    }

    let fallback = std::env::temp_dir().join("stranger-data");
    let _ = fs::create_dir_all(&fallback);
    fallback
}

pub fn profiles_dir() -> PathBuf {
    let d = data_dir().join("profiles");
    let _ = fs::create_dir_all(&d);
    d
}

pub fn overrides_dir() -> PathBuf {
    let d = data_dir().join("overrides");
    let _ = fs::create_dir_all(&d);
    d
}

pub fn runtime_config_path() -> PathBuf {
    data_dir().join("runtime.yaml")
}

fn settings_path() -> PathBuf {
    data_dir().join("settings.json")
}

fn profiles_index_path() -> PathBuf {
    data_dir().join("profiles.json")
}

fn overrides_index_path() -> PathBuf {
    data_dir().join("overrides.json")
}

pub fn ensure_initialized() {
    let _ = fs::create_dir_all(profiles_dir());
    let _ = fs::create_dir_all(overrides_dir());

    if !profiles_index_path().exists() {
        let default_id = "profile_default".to_string();
        let starter_yaml = DEFAULT_STARTER_YAML;
        let _ = fs::write(profile_yaml_path(&default_id), starter_yaml);
        let (nodes, groups, rules) = crate::config_merge::inspect_yaml_counts(starter_yaml);
        let rule_providers = crate::config_merge::inspect_rule_provider_count(starter_yaml);
        let meta = ProfileMeta {
            id: default_id,
            name: "Stranger 默认配置".into(),
            kind: "local".into(),
            url: None,
            updated_at: now_secs(),
            subscription_info: None,
            node_count: nodes,
            group_count: groups,
            rule_provider_count: rule_providers,
            rule_count: rules,
        };
        let _ = save_profiles(&[meta]);
    }

    if !overrides_index_path().exists() {
        let now = now_secs();
        let presets = vec![
            (
                "ovr_cn_direct",
                "常用直连分流",
                "局域网、Apple 服务与国内常见域名直连，避免绕路",
                false,
                0,
                PRESET_OVERRIDE_DIRECT,
            ),
            (
                "ovr_ai_routing",
                "AI 服务策略分流",
                "将 OpenAI / Anthropic / Gemini 流量路由到 PROXY 策略组",
                false,
                1,
                PRESET_OVERRIDE_AI,
            ),
            (
                "ovr_dns_fakeip",
                "Stash 风格 Fake-IP DNS",
                "启用高性能 Fake-IP 与 DoH 上游 DNS，适配 PacketTunnel 防泄漏",
                false,
                2,
                PRESET_OVERRIDE_DNS,
            ),
        ];

        let mut metas = Vec::new();
        for (id, name, desc, enabled, order, content) in presets {
            let _ = fs::write(override_yaml_path(id), content);
            metas.push(OverrideMeta {
                id: id.into(),
                name: name.into(),
                description: desc.into(),
                enabled,
                order,
                updated_at: now,
            });
        }
        let _ = save_overrides(&metas);
    }
}

pub fn load_settings() -> AppSettings {
    let path = settings_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppSettings>(&raw) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(legacy_id) = val
                    .get("activeProfileId")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                {
                    let legacy = legacy_id.to_string();
                    let plan = &mut parsed.merge_plan;
                    let is_default_plan = plan.general_source.is_none()
                        && plan.proxies_sources.is_none()
                        && plan.groups_sources.is_none()
                        && plan.rule_providers_sources.is_none()
                        && plan.rules_sources.is_none();
                    if is_default_plan {
                        let profiles = load_profiles();
                        if profiles.iter().any(|p| p.id == legacy) {
                            plan.general_source = Some(legacy.clone());
                            plan.proxies_sources = Some(vec![
                                legacy.clone(),
                                "custom_nodes".to_string(),
                                "custom_providers".to_string(),
                            ]);
                            plan.groups_sources =
                                Some(vec!["custom_groups".to_string(), legacy.clone()]);
                            plan.rule_providers_sources =
                                Some(vec!["custom_rule_providers".to_string(), legacy.clone()]);
                            plan.rules_sources = Some(vec![
                                "custom_rules".to_string(),
                                "custom_rule_providers".to_string(),
                                legacy,
                            ]);
                        }
                    }
                    let _ = save_settings(&parsed);
                }
            }
            return parsed;
        }
    }
    AppSettings::default()
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    fs::write(settings_path(), raw).map_err(|e| e.to_string())
}

pub fn load_profiles() -> Vec<ProfileMeta> {
    ensure_initialized();
    let path = profiles_index_path();
    let mut list: Vec<ProfileMeta> = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    let mut repaired = false;
    for item in &mut list {
        if item.name.contains('%') {
            let decoded = crate::api::percent_decode(&item.name);
            if decoded != item.name && !decoded.trim().is_empty() {
                item.name = decoded;
                repaired = true;
            }
        }
    }
    if repaired {
        let _ = save_profiles(&list);
    }
    list
}

pub fn save_profiles(list: &[ProfileMeta]) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(profiles_index_path(), raw).map_err(|e| e.to_string())
}

pub fn profile_yaml_path(id: &str) -> PathBuf {
    profiles_dir().join(format!("{}.yaml", sanitize_id(id)))
}

pub fn read_profile_yaml(id: &str) -> Result<String, String> {
    fs::read_to_string(profile_yaml_path(id)).map_err(|e| format!("读取配置失败: {e}"))
}

pub fn write_profile_yaml(id: &str, content: &str) -> Result<(), String> {
    fs::write(profile_yaml_path(id), content).map_err(|e| format!("写入配置失败: {e}"))
}

pub fn load_overrides() -> Vec<OverrideMeta> {
    ensure_initialized();
    let path = overrides_index_path();
    let mut items: Vec<OverrideMeta> = fs::read_to_string(&path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    items.sort_by_key(|o| o.order);
    items
}

pub fn save_overrides(list: &[OverrideMeta]) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(list).map_err(|e| e.to_string())?;
    fs::write(overrides_index_path(), raw).map_err(|e| e.to_string())
}

pub fn override_yaml_path(id: &str) -> PathBuf {
    overrides_dir().join(format!("{}.yaml", sanitize_id(id)))
}

pub fn read_override_yaml(id: &str) -> Result<String, String> {
    fs::read_to_string(override_yaml_path(id)).map_err(|e| format!("读取覆写失败: {e}"))
}

pub fn write_override_yaml(id: &str, content: &str) -> Result<(), String> {
    fs::write(override_yaml_path(id), content).map_err(|e| format!("写入覆写失败: {e}"))
}

pub fn parse_subscription_userinfo(header: &str) -> Option<SubscriptionInfo> {
    let mut info = SubscriptionInfo::default();
    let mut any = false;
    for part in header.split(';') {
        let kv: Vec<&str> = part.trim().splitn(2, '=').collect();
        if kv.len() != 2 {
            continue;
        }
        let val = kv[1].trim().parse::<u64>().unwrap_or(0);
        match kv[0].trim().to_ascii_lowercase().as_str() {
            "upload" => { info.upload = val; any = true; }
            "download" => { info.download = val; any = true; }
            "total" => { info.total = val; any = true; }
            "expire" => { info.expire = val; any = true; }
            _ => {}
        }
    }
    if any { Some(info) } else { None }
}

pub fn sanitize_id(id: &str) -> String {
    id.chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect()
}

pub fn remove_file_if_exists(path: &Path) {
    let _ = fs::remove_file(path);
}

const DEFAULT_STARTER_YAML: &str = r#"mixed-port: 7890
allow-lan: false
mode: rule
log-level: info
ipv6: true

dns:
  enable: true
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  default-nameserver:
    - 223.5.5.5
    - 119.29.29.29
  nameserver:
    - https://dns.alidns.com/dns-query
    - https://doh.pub/dns-query

proxies: []

proxy-groups:
  - name: PROXY
    type: select
    proxies:
      - DIRECT

rules:
  - DOMAIN-SUFFIX,local,DIRECT
  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve
  - IP-CIDR,10.0.0.0/8,DIRECT,no-resolve
  - IP-CIDR,172.16.0.0/12,DIRECT,no-resolve
  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve
  - MATCH,PROXY
"#;

const PRESET_OVERRIDE_DIRECT: &str = r#"prepend-rules:
  - DOMAIN-SUFFIX,cn,DIRECT
  - DOMAIN-SUFFIX,icloud.com,DIRECT
  - DOMAIN-SUFFIX,apple.com,DIRECT
  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve
  - IP-CIDR,10.0.0.0/8,DIRECT,no-resolve
"#;

const PRESET_OVERRIDE_AI: &str = r#"prepend-rules:
  - DOMAIN-SUFFIX,openai.com,PROXY
  - DOMAIN-SUFFIX,chatgpt.com,PROXY
  - DOMAIN-SUFFIX,anthropic.com,PROXY
  - DOMAIN-SUFFIX,claude.ai,PROXY
  - DOMAIN-SUFFIX,gemini.google.com,PROXY
"#;

const PRESET_OVERRIDE_DNS: &str = r#"dns:
  enable: true
  ipv6: true
  enhanced-mode: fake-ip
  fake-ip-range: 198.18.0.1/16
  fake-ip-filter:
    - "*.lan"
    - "*.local"
    - "time.*.com"
    - "ntp.*.com"
  default-nameserver:
    - 223.5.5.5
    - 119.29.29.29
  nameserver:
    - https://dns.alidns.com/dns-query
    - https://doh.pub/dns-query
  fallback:
    - https://1.1.1.1/dns-query
    - https://dns.google/dns-query
"#;