use crate::models::{AppSettings, OverrideMeta, ProfileMeta, ProviderSubMeta, SubscriptionInfo};
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

#[cfg(all(not(feature = "nsh"), target_os = "macos"))]
const APP_GROUP_ID: &str = "group.io.augite.stranger";

static DATA_DIR_OVERRIDE: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();
static CONFIG_PROCESS_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

fn data_dir_override_slot() -> &'static Mutex<Option<PathBuf>> {
    DATA_DIR_OVERRIDE.get_or_init(|| Mutex::new(None))
}

pub fn set_data_dir_override(path: PathBuf) {
    let mut guard = data_dir_override_slot().lock().unwrap();
    *guard = Some(path);
}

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

/// Checks if the macOS App Group container exists on disk but cannot be accessed due to TCC.
pub fn check_data_dir_access() -> Result<PathBuf, String> {
    if let Some(custom) = data_dir_override_slot().lock().unwrap().clone() {
        fs::create_dir_all(&custom)
            .map_err(|e| format!("无法访问指定数据目录 {}: {e}", custom.display()))?;
        return Ok(custom);
    }
    if let Ok(env_dir) = std::env::var("STRANGER_DATA_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            fs::create_dir_all(&p)
                .map_err(|e| format!("无法访问 STRANGER_DATA_DIR ({}): {e}", p.display()))?;
            return Ok(p);
        }
    }

    #[cfg(all(not(feature = "nsh"), target_os = "macos"))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let group_root = PathBuf::from(&home)
                .join("Library")
                .join("Group Containers")
                .join(APP_GROUP_ID);
            let group_stranger = group_root.join("Stranger");
            match fs::read_dir(&group_stranger) {
                Ok(_) => return Ok(group_stranger),
                Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied => {
                    return Err(format!(
                        "无权访问 Stranger 数据目录 {}（macOS App Data 权限受限）。请在系统弹窗中允许当前终端访问，或在「系统设置 → 隐私与安全性 → 完全磁盘访问权限 / App 管理」中授权，或使用 --data-dir 指定目录。",
                        group_stranger.display()
                    ));
                }
                Err(_) => {}
            }
        }
    }

    Ok(data_dir())
}

pub fn data_dir() -> PathBuf {
    if let Some(custom) = data_dir_override_slot().lock().unwrap().clone() {
        let _ = fs::create_dir_all(&custom);
        return custom;
    }

    if let Ok(env_dir) = std::env::var("STRANGER_DATA_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            let p = PathBuf::from(trimmed);
            let _ = fs::create_dir_all(&p);
            return p;
        }
    }

    // Prefer Apple App Group shared container so PacketTunnel.appex & main app share runtime.yaml
    #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
    {
        if let Some(group_dir) = crate::apple_runtime::app_group_container() {
            let p = group_dir.join("Stranger");
            if fs::create_dir_all(&p).is_ok() && fs::read_dir(&p).is_ok() {
                return p;
            }
        }
    }

    // Standalone macOS CLI: locate the signed app's App Group container directly on disk first.
    #[cfg(all(not(feature = "nsh"), target_os = "macos"))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let group_stranger = PathBuf::from(&home)
                .join("Library")
                .join("Group Containers")
                .join(APP_GROUP_ID)
                .join("Stranger");
            if group_stranger.is_dir() && fs::read_dir(&group_stranger).is_ok() {
                return group_stranger;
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

pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {e}"))?;
    }
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    let tmp_path = path.with_file_name(format!(".{file_name}.tmp.{}.{nanos}", std::process::id()));
    fs::write(&tmp_path, bytes).map_err(|e| format!("写入临时文件失败: {e}"))?;
    if let Err(e) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("原子替换文件失败: {e}"));
    }
    Ok(())
}

pub fn lock_file_path() -> PathBuf {
    data_dir().join(".stranger.lock")
}

/// Serializes configuration mutations across threads and across GUI/CLI processes.
pub fn with_config_lock<T, F: FnOnce() -> Result<T, String>>(f: F) -> Result<T, String> {
    let proc_lock = CONFIG_PROCESS_LOCK.get_or_init(|| Mutex::new(()));
    let _proc_guard = proc_lock.lock().unwrap_or_else(|e| e.into_inner());

    let lock_path = lock_file_path();
    let file_guard = OpenOptions::new()
        .create(true)
        .read(true)
        .write(true)
        .open(&lock_path)
        .ok();
    if let Some(ref file) = file_guard {
        let _ = file.lock();
    }
    let res = f();
    if let Some(ref file) = file_guard {
        let _ = file.unlock();
    }
    res
}

pub fn cli_install_receipt_path() -> PathBuf {
    data_dir().join("cli_install.json")
}

/// Lightweight metadata fingerprint so the GUI detects external CLI config edits.
pub fn config_fingerprint() -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for path in [settings_path(), profiles_index_path(), overrides_index_path()] {
        if let Ok(meta) = fs::metadata(&path) {
            let len = meta.len();
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_nanos() as u64)
                .unwrap_or(0);
            for v in [len, mtime] {
                hash ^= v;
                hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
            }
        }
    }
    hash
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

pub fn tunnel_last_error_path() -> PathBuf {
    data_dir().join("tunnel_last_error.txt")
}

pub fn read_tunnel_last_error() -> Option<String> {
    fs::read_to_string(tunnel_last_error_path())
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn clear_tunnel_last_error() {
    let _ = fs::remove_file(tunnel_last_error_path());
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
            update_interval_hours: 0,
            fetch_mode: "auto".into(),
            user_agent: String::new(),
            allow_insecure: false,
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
            if parsed.active_profile_id.is_none() {
                if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(legacy_gen) = val
                        .get("mergePlan")
                        .and_then(|m| m.get("generalSource"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                    {
                        let profiles = load_profiles();
                        if profiles.iter().any(|p| p.id == legacy_gen) {
                            parsed.active_profile_id = Some(legacy_gen.to_string());
                            let _ = save_settings(&parsed);
                        }
                    }
                }
            }
            return parsed;
        }
    }
    AppSettings::default()
}

pub fn save_settings(settings: &AppSettings) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    write_atomic(&settings_path(), raw.as_bytes())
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
    write_atomic(&profiles_index_path(), raw.as_bytes())
}

pub fn profile_yaml_path(id: &str) -> PathBuf {
    profiles_dir().join(format!("{}.yaml", sanitize_id(id)))
}

pub fn read_profile_yaml(id: &str) -> Result<String, String> {
    fs::read_to_string(profile_yaml_path(id)).map_err(|e| format!("读取配置失败: {e}"))
}

pub fn write_profile_yaml(id: &str, content: &str) -> Result<(), String> {
    write_atomic(&profile_yaml_path(id), content.as_bytes())
        .map_err(|e| format!("写入配置失败: {e}"))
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
    write_atomic(&overrides_index_path(), raw.as_bytes())
}

pub fn override_yaml_path(id: &str) -> PathBuf {
    overrides_dir().join(format!("{}.yaml", sanitize_id(id)))
}

pub fn read_override_yaml(id: &str) -> Result<String, String> {
    fs::read_to_string(override_yaml_path(id)).map_err(|e| format!("读取覆写失败: {e}"))
}

pub fn write_override_yaml(id: &str, content: &str) -> Result<(), String> {
    write_atomic(&override_yaml_path(id), content.as_bytes())
        .map_err(|e| format!("写入覆写失败: {e}"))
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

pub fn provider_meta_path() -> PathBuf {
    data_dir().join("provider_meta.json")
}

pub fn load_provider_meta() -> std::collections::HashMap<String, ProviderSubMeta> {
    fs::read_to_string(provider_meta_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

pub fn save_provider_meta(
    map: &std::collections::HashMap<String, ProviderSubMeta>,
) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(map).map_err(|e| e.to_string())?;
    write_atomic(&provider_meta_path(), raw.as_bytes())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_atomic_replaces_target_cleanly_without_leftover_tmp() {
        let dir = std::env::temp_dir().join(format!(
            "stranger-atomic-test-{}",
            generate_id("t")
        ));
        fs::create_dir_all(&dir).unwrap();
        let target = dir.join("settings.json");

        write_atomic(&target, b"{\"v\":1}").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "{\"v\":1}");

        write_atomic(&target, b"{\"v\":2}").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "{\"v\":2}");

        let entries: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .collect();
        assert_eq!(entries.len(), 1, "no temporary files should remain");

        let _ = fs::remove_dir_all(&dir);
    }
}