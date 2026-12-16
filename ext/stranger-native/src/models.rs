use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GeoxUrlConfig {
    #[serde(default)]
    pub mmdb: String,
    #[serde(default)]
    pub geoip: String,
    #[serde(default)]
    pub geosite: String,
    #[serde(default)]
    pub asn: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_controller_port")]
    pub controller_port: u16,
    #[serde(default)]
    pub controller_secret: String,
    #[serde(default = "default_mixed_port")]
    pub mixed_port: u16,
    #[serde(default)]
    pub http_port: u16,
    #[serde(default)]
    pub socks_port: u16,
    #[serde(default)]
    pub authentication: Vec<String>,
    #[serde(default)]
    pub allow_lan: bool,
    #[serde(default = "default_true")]
    pub ipv6: bool,
    #[serde(default = "default_true")]
    pub unified_delay: bool,
    #[serde(default = "default_true")]
    pub sniffer_enabled: bool,
    #[serde(default = "default_true")]
    pub geo_auto_update: bool,
    #[serde(default = "default_geo_update_interval")]
    pub geo_update_interval: u32,
    #[serde(default)]
    pub geox_url: GeoxUrlConfig,
    #[serde(default = "default_find_process_mode")]
    pub find_process_mode: String, // "strict" | "always" | "off"
    #[serde(default)]
    pub tun_excluded_routes: Vec<String>,
    #[serde(default = "default_true")]
    pub auto_close_connections: bool,
    #[serde(default)]
    pub start_minimized: bool,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default)]
    pub traffic_monitor: TrafficMonitorConfig,
    #[serde(default)]
    pub dns_override_enabled: bool,
    #[serde(default)]
    pub dns_override: DnsOverrideConfig,
    #[serde(default = "default_outbound_mode")]
    pub outbound_mode: String, // "rule" | "global" | "direct"
    #[serde(default = "default_log_level")]
    pub log_level: String, // "debug" | "info" | "warning" | "error" | "silent"
    #[serde(default = "default_log_max_entries")]
    pub log_max_entries: usize,
    #[serde(default = "default_log_max_disk_mb")]
    pub log_max_disk_mb: u32,
    #[serde(default)]
    pub vpn_on_demand: bool,
    #[serde(default = "default_theme")]
    pub theme: String, // "system" | "light" | "dark"
    #[serde(default = "default_language")]
    pub language: String, // "system" | "zh" | "en"
    #[serde(default = "default_core_repo")]
    pub core_repo: String,
    #[serde(default = "default_test_url")]
    pub latency_test_url: String,
    #[serde(default)]
    pub selected_proxies: std::collections::HashMap<String, String>,
    #[serde(default)]
    pub active_profile_id: Option<String>,
}

fn default_controller_port() -> u16 { 9090 }
fn default_mixed_port() -> u16 { 7890 }
fn default_true() -> bool { true }
fn default_geo_update_interval() -> u32 { 168 }
fn default_find_process_mode() -> String { "strict".into() }
fn default_outbound_mode() -> String { "rule".into() }
fn default_log_level() -> String { "info".into() }
fn default_log_max_entries() -> usize { 1000 }
fn default_log_max_disk_mb() -> u32 { 4 }
fn default_theme() -> String { "system".into() }
fn default_language() -> String { "system".into() }
fn default_core_repo() -> String { "meritozh/stranger-core".into() }
fn default_test_url() -> String { "https://www.gstatic.com/generate_204".into() }
fn default_profile_fetch_mode() -> String { "auto".into() }

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            controller_port: default_controller_port(),
            controller_secret: String::new(),
            mixed_port: default_mixed_port(),
            http_port: 0,
            socks_port: 0,
            authentication: Vec::new(),
            allow_lan: false,
            ipv6: true,
            unified_delay: true,
            sniffer_enabled: true,
            geo_auto_update: true,
            geo_update_interval: default_geo_update_interval(),
            geox_url: GeoxUrlConfig::default(),
            find_process_mode: default_find_process_mode(),
            tun_excluded_routes: Vec::new(),
            auto_close_connections: true,
            start_minimized: false,
            close_to_tray: true,
            traffic_monitor: TrafficMonitorConfig::default(),
            dns_override_enabled: false,
            dns_override: DnsOverrideConfig::default(),
            outbound_mode: default_outbound_mode(),
            log_level: default_log_level(),
            log_max_entries: default_log_max_entries(),
            log_max_disk_mb: default_log_max_disk_mb(),
            vpn_on_demand: false,
            theme: default_theme(),
            language: default_language(),
            core_repo: default_core_repo(),
            latency_test_url: default_test_url(),
            selected_proxies: std::collections::HashMap::new(),
            active_profile_id: None,
        }
    }
}

impl AppSettings {
    pub fn controller_base_url(&self) -> String {
        format!("http://127.0.0.1:{}", self.controller_port)
    }

    pub fn local_controller_addr(&self) -> String {
        format!("127.0.0.1:{}", self.controller_port)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficMonitorConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub proxy_only: bool,
    #[serde(default = "default_monitor_window_secs")]
    pub window_secs: u64,
    #[serde(default = "default_monitor_threshold_mb")]
    pub threshold_mb: u64,
    #[serde(default = "default_monitor_cooldown_mins")]
    pub cooldown_mins: u64,
    #[serde(default = "default_true")]
    pub notify_system: bool,
    #[serde(default)]
    pub ignored_keys: Vec<String>,
}

fn default_monitor_window_secs() -> u64 { 60 }
fn default_monitor_threshold_mb() -> u64 { 50 }
fn default_monitor_cooldown_mins() -> u64 { 60 }

impl Default for TrafficMonitorConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            proxy_only: true,
            window_secs: default_monitor_window_secs(),
            threshold_mb: default_monitor_threshold_mb(),
            cooldown_mins: default_monitor_cooldown_mins(),
            notify_system: true,
            ignored_keys: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DnsOverrideConfig {
    #[serde(default = "default_enhanced_mode")]
    pub enhanced_mode: String, // "fake-ip" | "redir-host"
    #[serde(default = "default_fake_ip_range")]
    pub fake_ip_range: String,
    #[serde(default)]
    pub ipv6: bool,
    #[serde(default = "default_true")]
    pub use_hosts: bool,
    #[serde(default = "default_dns_bootstrap")]
    pub default_nameserver: Vec<String>,
    #[serde(default = "default_dns_nameserver")]
    pub nameserver: Vec<String>,
    #[serde(default = "default_dns_fallback")]
    pub fallback: Vec<String>,
    #[serde(default = "default_fake_ip_filter")]
    pub fake_ip_filter: Vec<String>,
}

fn default_enhanced_mode() -> String { "fake-ip".into() }
fn default_fake_ip_range() -> String { "198.18.0.1/16".into() }
fn default_dns_bootstrap() -> Vec<String> {
    vec!["223.5.5.5".into(), "119.29.29.29".into()]
}
fn default_dns_nameserver() -> Vec<String> {
    vec![
        "https://doh.pub/dns-query".into(),
        "https://dns.alidns.com/dns-query".into(),
    ]
}
fn default_dns_fallback() -> Vec<String> {
    vec![
        "https://1.1.1.1/dns-query".into(),
        "https://dns.google/dns-query".into(),
    ]
}
fn default_fake_ip_filter() -> Vec<String> {
    vec![
        "*.lan".into(),
        "*.local".into(),
        "+.msftconnecttest.com".into(),
        "localhost.ptlogin2.qq.com".into(),
    ]
}

impl Default for DnsOverrideConfig {
    fn default() -> Self {
        Self {
            enhanced_mode: default_enhanced_mode(),
            fake_ip_range: default_fake_ip_range(),
            ipv6: false,
            use_hosts: true,
            default_nameserver: default_dns_bootstrap(),
            nameserver: default_dns_nameserver(),
            fallback: default_dns_fallback(),
            fake_ip_filter: default_fake_ip_filter(),
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionInfo {
    pub upload: u64,
    pub download: u64,
    pub total: u64,
    pub expire: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSubMeta {
    #[serde(default)]
    pub subscription_info: Option<SubscriptionInfo>,
    #[serde(default)]
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileMeta {
    pub id: String,
    pub name: String,
    pub kind: String, // "remote" | "local"
    #[serde(default)]
    pub url: Option<String>,
    pub updated_at: u64,
    #[serde(default)]
    pub subscription_info: Option<SubscriptionInfo>,
    #[serde(default)]
    pub node_count: usize,
    #[serde(default)]
    pub group_count: usize,
    #[serde(default)]
    pub rule_provider_count: usize,
    #[serde(default)]
    pub rule_count: usize,
    /// Auto-update interval in hours (0 = manual only)
    #[serde(default)]
    pub update_interval_hours: u32,
    /// "auto" | "direct" | "proxy"
    #[serde(default = "default_profile_fetch_mode")]
    pub fetch_mode: String,
    #[serde(default)]
    pub user_agent: String,
    #[serde(default)]
    pub allow_insecure: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OverrideMeta {
    pub id: String,
    pub name: String,
    pub description: String,
    pub enabled: bool,
    pub order: i32,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreStatus {
    pub running: bool,
    pub controller_reachable: bool,
    pub core_version: Option<String>,
    pub platform: String,
    pub vpn_on_demand: bool,
    pub controller_url: String,
    pub mode: String,
    pub vpn_status: String,
    pub data_dir: String,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficPoint {
    pub ts: u64,
    pub up: u64,
    pub down: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub id: u64,
    pub ts: u64,
    pub level: String,
    pub payload: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetrySnapshot {
    pub up: u64,
    pub down: u64,
    pub up_total: u64,
    pub down_total: u64,
    pub memory: u64,
    pub active_connections: usize,
    pub history: Vec<TrafficPoint>,
    pub logs: Vec<LogEntry>,
    #[serde(default)]
    pub traffic_alert_count: usize,
    #[serde(default)]
    pub latest_alert_id: Option<String>,
    #[serde(default)]
    pub config_fingerprint: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliInstallStatus {
    pub supported: bool,
    pub bundled: bool,
    pub installed: bool,
    pub needs_update: bool,
    pub install_path: Option<String>,
    pub dir_path: Option<String>,
    pub installed_version: Option<String>,
    pub bundled_version: String,
    pub path_in_env: bool,
    pub suggested_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePreview {
    pub yaml: String,
    pub node_count: usize,
    pub group_count: usize,
    #[serde(default)]
    pub rule_provider_count: usize,
    pub rule_count: usize,
    pub applied_overrides: Vec<String>,
}