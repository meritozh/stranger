use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_controller_mode")]
    pub controller_mode: String, // "local" (PacketTunnel) | "remote"
    #[serde(default = "default_controller_host")]
    pub controller_host: String,
    #[serde(default = "default_controller_port")]
    pub controller_port: u16,
    #[serde(default)]
    pub controller_secret: String,
    #[serde(default = "default_mixed_port")]
    pub mixed_port: u16,
    #[serde(default)]
    pub allow_lan: bool,
    #[serde(default = "default_true")]
    pub ipv6: bool,
    #[serde(default = "default_true")]
    pub unified_delay: bool,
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
    #[serde(default = "default_true")]
    pub tun_enabled: bool,
    #[serde(default = "default_tun_stack")]
    pub tun_stack: String, // "gvisor" | "mixed" | "system"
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
    pub merge_plan: MergePlan,
}

fn default_controller_mode() -> String { "local".into() }
fn default_controller_host() -> String { "127.0.0.1".into() }
fn default_controller_port() -> u16 { 9090 }
fn default_mixed_port() -> u16 { 7890 }
fn default_true() -> bool { true }
fn default_outbound_mode() -> String { "rule".into() }
fn default_log_level() -> String { "info".into() }
fn default_log_max_entries() -> usize { 1000 }
fn default_log_max_disk_mb() -> u32 { 4 }
fn default_tun_stack() -> String { "gvisor".into() }
fn default_theme() -> String { "system".into() }
fn default_language() -> String { "system".into() }
fn default_core_repo() -> String { "meritozh/stranger-core".into() }
fn default_test_url() -> String { "https://www.gstatic.com/generate_204".into() }

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            controller_mode: default_controller_mode(),
            controller_host: default_controller_host(),
            controller_port: default_controller_port(),
            controller_secret: String::new(),
            mixed_port: default_mixed_port(),
            allow_lan: false,
            ipv6: true,
            unified_delay: true,
            dns_override_enabled: false,
            dns_override: DnsOverrideConfig::default(),
            outbound_mode: default_outbound_mode(),
            log_level: default_log_level(),
            log_max_entries: default_log_max_entries(),
            log_max_disk_mb: default_log_max_disk_mb(),
            tun_enabled: true,
            tun_stack: default_tun_stack(),
            vpn_on_demand: false,
            theme: default_theme(),
            language: default_language(),
            core_repo: default_core_repo(),
            latency_test_url: default_test_url(),
            selected_proxies: std::collections::HashMap::new(),
            merge_plan: MergePlan::default(),
        }
    }
}

impl AppSettings {
    pub fn controller_base_url(&self) -> String {
        let host = if self.controller_mode == "remote" {
            self.controller_host.trim()
        } else {
            "127.0.0.1"
        };
        let host = if host.is_empty() { "127.0.0.1" } else { host };
        if host.starts_with("http://") || host.starts_with("https://") {
            host.trim_end_matches('/').to_string()
        } else {
            format!("http://{}:{}", host, self.controller_port)
        }
    }

    pub fn local_controller_addr(&self) -> String {
        format!("127.0.0.1:{}", self.controller_port)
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
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MergePlan {
    /// Profile or Custom Base ID supplying Base / General config (DNS, sniffer, tun, geodata, etc.).
    /// None = follow first available profile.
    #[serde(default)]
    pub general_source: Option<String>,
    /// Ordered source IDs supplying `proxies` & `proxy-providers` (profile IDs + "custom_nodes" + "custom_providers").
    /// None = auto (first profile + "custom_nodes" + "custom_providers").
    #[serde(default)]
    pub proxies_sources: Option<Vec<String>>,
    /// Ordered source IDs supplying `proxy-groups` ("custom_groups" + profile IDs).
    /// None = auto (["custom_groups", first profile]).
    #[serde(default)]
    pub groups_sources: Option<Vec<String>>,
    /// Ordered source IDs supplying `rule-providers` ("custom_rule_providers" + profile IDs).
    /// None = auto (["custom_rule_providers", first profile], or derived from legacy `rules_sources`).
    #[serde(default)]
    pub rule_providers_sources: Option<Vec<String>>,
    /// Ordered source IDs supplying `rules` ("custom_rules" + "custom_rule_providers" + profile IDs).
    /// None = auto (["custom_rules", "custom_rule_providers", first profile]).
    #[serde(default)]
    pub rules_sources: Option<Vec<String>>,
    /// Whether enabled YAML rule patches (overrides) are applied on top of the composed config.
    #[serde(default = "default_true")]
    pub apply_overrides: bool,
}

impl Default for MergePlan {
    fn default() -> Self {
        Self {
            general_source: None,
            proxies_sources: None,
            groups_sources: None,
            rule_providers_sources: None,
            rules_sources: None,
            apply_overrides: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedMergePlan {
    pub general_source: Option<String>,
    pub proxies_sources: Vec<String>,
    pub groups_sources: Vec<String>,
    pub rule_providers_sources: Vec<String>,
    pub rules_sources: Vec<String>,
    pub apply_overrides: bool,
    pub is_custom: bool,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubscriptionInfo {
    pub upload: u64,
    pub download: u64,
    pub total: u64,
    pub expire: u64,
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
    pub tun_enabled: bool,
    pub vpn_on_demand: bool,
    pub controller_url: String,
    pub controller_mode: String,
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