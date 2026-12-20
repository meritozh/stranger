#![cfg(target_os = "macos")]

use crate::{
    api, cli_install, config_merge, log_store, mihomo_client, models::AppSettings,
    service_classifier, storage, toolbox, traffic_monitor, traffic_stats,
};
use clap::{Parser, Subcommand};
use serde_json::{json, Value};
use std::ffi::OsString;
use std::fs;
use std::io::{self, IsTerminal, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

static CLI_MODE: AtomicBool = AtomicBool::new(false);

pub fn is_cli_mode() -> bool {
    CLI_MODE.load(Ordering::Relaxed)
}

/// Detects whether the current process was launched as the `stranger` CLI:
/// - Invoked via the lowercase `stranger` symlink (e.g. `~/.local/bin/stranger`), whereas
///   Finder/LaunchServices always launches `.../Contents/MacOS/Stranger` (capital `S`).
/// - Or explicitly invoked with `--cli` as the first argument (`Stranger --cli ...`).
pub fn is_cli_invocation() -> bool {
    let mut args = std::env::args_os();
    let Some(arg0) = args.next() else {
        return false;
    };
    if Path::new(&arg0).file_name().and_then(|s| s.to_str()) == Some("stranger") {
        return true;
    }
    if args.next().and_then(|s| s.into_string().ok()).as_deref() == Some("--cli") {
        return true;
    }
    false
}

const EXIT_OK: i32 = 0;
const EXIT_ERR: i32 = 1;
const EXIT_USAGE: i32 = 2;
const EXIT_CORE_OFFLINE: i32 = 3;

#[derive(Parser, Debug)]
#[command(
    name = "stranger",
    version = env!("STRANGER_APP_VERSION"),
    about = "Stranger CLI — AI-friendly local control for Stranger (mihomo) config, overrides, proxies, and traffic",
    propagate_version = true
)]
struct Cli {
    /// Output machine-readable JSON (auto-enabled when stdout is piped)
    #[arg(long, global = true)]
    json: bool,

    /// Force human-readable text output even when piped
    #[arg(long, global = true, conflicts_with = "json")]
    text: bool,

    /// Override Stranger data directory (or set STRANGER_DATA_DIR env var)
    #[arg(long, global = true)]
    data_dir: Option<PathBuf>,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand, Debug)]
enum Commands {
    /// Show core status, outbound mode, active profile, and data directory
    Status,
    /// Print sanitized diagnostic report
    Diag,
    /// Get or set outbound mode (rule | global | direct)
    Mode {
        /// New outbound mode (omit to inspect current mode)
        value: Option<String>,
    },
    /// Rebuild runtime.yaml and hot-reload running mihomo core
    Reload,
    /// Inspect or update AppSettings
    Settings {
        #[command(subcommand)]
        action: SettingsCmd,
    },
    /// Manage subscription/local YAML profiles
    Profile {
        #[command(subcommand)]
        action: ProfileCmd,
    },
    /// Manage custom YAML overrides (recommended way to patch rules & DNS)
    Override {
        #[command(subcommand)]
        action: OverrideCmd,
    },
    /// Inspect active rules or prepend a custom traffic rule override
    Rule {
        #[command(subcommand)]
        action: RuleCmd,
    },
    /// Inspect proxy groups/nodes, switch selection, or test latency
    Proxy {
        #[command(subcommand)]
        action: ProxyCmd,
    },
    /// Inspect 1d/3d/7d traffic consumption statistics and anomaly alerts
    Traffic {
        #[command(subcommand)]
        action: TrafficCmd,
    },
    /// Inspect or close live mihomo connections
    Connections {
        #[command(subcommand)]
        action: ConnectionsCmd,
    },
    /// Read persisted core logs with optional level/query filters
    Logs {
        /// Filter by level (debug | info | warning | error)
        #[arg(long)]
        level: Option<String>,
        /// Case-insensitive substring filter on log message
        #[arg(long)]
        query: Option<String>,
        /// Maximum number of most recent log lines to return
        #[arg(long, default_value_t = 100)]
        tail: usize,
    },
    /// Network diagnostics (outbound IP, DNS query, site probe)
    Toolbox {
        #[command(subcommand)]
        action: ToolboxCmd,
    },
    /// Cleanly remove the installed CLI symlink/binary and receipt with zero residue
    SelfUninstall {
        /// Confirm removal
        #[arg(long)]
        yes: bool,
    },
}

#[derive(Subcommand, Debug)]
enum SettingsCmd {
    /// Read all settings or a single camelCase key (e.g. mixedPort, outboundMode)
    Get { key: Option<String> },
    /// Patch settings via key=value pairs and/or --json-patch '{...}'
    Set {
        /// JSON object patch (e.g. '{"allowLan":true,"mixedPort":7890}')
        #[arg(long)]
        json_patch: Option<String>,
        /// Validate patch without saving or reloading
        #[arg(long)]
        dry_run: bool,
        /// Save without reloading running core
        #[arg(long)]
        no_reload: bool,
        /// Key=value assignments (camelCase keys; values parsed as JSON if valid, else string)
        #[arg(value_name = "KEY=VALUE")]
        pairs: Vec<String>,
    },
}

#[derive(Subcommand, Debug)]
enum ProfileCmd {
    /// List all profiles and active profile id
    List,
    /// Show raw YAML content of a profile (defaults to active profile)
    Show { id: Option<String> },
    /// Activate a profile by id
    Activate {
        id: String,
        #[arg(long)]
        no_reload: bool,
    },
    /// Overwrite a profile's YAML from --file <path|-> (prefer '-' stdin under macOS App Sandbox)
    Write {
        id: String,
        /// Path to YAML file, or '-' to read from stdin
        #[arg(long)]
        file: String,
        #[arg(long)]
        dry_run: bool,
        #[arg(long)]
        no_reload: bool,
    },
    /// Import a local YAML profile from --file <path|->
    ImportLocal {
        name: String,
        #[arg(long)]
        file: String,
        #[arg(long)]
        activate: bool,
        #[arg(long)]
        dry_run: bool,
    },
    /// Import a remote subscription profile URL
    ImportUrl {
        url: String,
        #[arg(long)]
        name: Option<String>,
        #[arg(long, default_value = "auto")]
        fetch_mode: String,
        #[arg(long)]
        activate: bool,
    },
    /// Refresh remote subscription profile(s)
    Update {
        /// Profile id (omit with --all to update every remote profile)
        id: Option<String>,
        #[arg(long)]
        all: bool,
    },
    /// Delete a profile by id
    Delete {
        id: String,
        #[arg(long)]
        no_reload: bool,
    },
    /// Preview merged runtime.yaml (active profile + enabled overrides + settings)
    Preview {
        /// Only output metadata summary without full merged YAML text
        #[arg(long)]
        summary_only: bool,
    },
}

#[derive(Subcommand, Debug)]
enum OverrideCmd {
    /// List all custom YAML overrides in execution order
    List,
    /// Show YAML content of an override by id
    Show { id: String },
    /// Create a new YAML override from --file <path|-> or --yaml <text>
    Create {
        name: String,
        #[arg(long, default_value = "")]
        desc: String,
        #[arg(long)]
        file: Option<String>,
        #[arg(long)]
        yaml: Option<String>,
        /// Enable immediately after creation
        #[arg(long)]
        enable: bool,
        #[arg(long)]
        dry_run: bool,
        #[arg(long)]
        no_reload: bool,
    },
    /// Update an existing override's YAML (and optionally name/description)
    Write {
        id: String,
        #[arg(long)]
        name: Option<String>,
        #[arg(long)]
        desc: Option<String>,
        #[arg(long)]
        file: Option<String>,
        #[arg(long)]
        yaml: Option<String>,
        #[arg(long)]
        dry_run: bool,
        #[arg(long)]
        no_reload: bool,
    },
    /// Enable an override and reload
    Enable {
        id: String,
        #[arg(long)]
        no_reload: bool,
    },
    /// Disable an override and reload
    Disable {
        id: String,
        #[arg(long)]
        no_reload: bool,
    },
    /// Delete an override
    Delete {
        id: String,
        #[arg(long)]
        no_reload: bool,
    },
}

#[derive(Subcommand, Debug)]
enum RuleCmd {
    /// List active rules (live core first, static YAML fallback)
    List {
        #[arg(long)]
        query: Option<String>,
        #[arg(long, default_value_t = 100)]
        limit: usize,
    },
    /// Prepend a rule (e.g. "DOMAIN-SUFFIX,example.com,DIRECT") via traffic rule override
    Add {
        rule: String,
        #[arg(long)]
        dry_run: bool,
        #[arg(long)]
        no_reload: bool,
    },
}

#[derive(Subcommand, Debug)]
enum ProxyCmd {
    /// List proxy groups (and optionally individual nodes)
    List {
        #[arg(long)]
        groups_only: bool,
        #[arg(long)]
        query: Option<String>,
    },
    /// Select a proxy node for a Selector group
    Select { group: String, node: String },
    /// Measure latency (ms) of a node or all nodes in a group
    Delay {
        name: String,
        /// Test every node in the named proxy group
        #[arg(long)]
        group: bool,
        #[arg(long, default_value_t = 5000)]
        timeout: u64,
    },
}

#[derive(Subcommand, Debug)]
enum TrafficCmd {
    /// Query 1d / 3d / 7d traffic stats grouped by host, process, or service
    Stats {
        #[arg(long, default_value_t = 1)]
        days: u32,
        #[arg(long, default_value = "host")]
        by: String,
        #[arg(long, default_value = "all")]
        filter: String,
        #[arg(long, default_value = "total")]
        sort: String,
        #[arg(long)]
        asc: bool,
        #[arg(long)]
        query: Option<String>,
        #[arg(long, default_value_t = 30)]
        limit: usize,
    },
    /// List or dismiss traffic anomaly alerts
    Alerts {
        #[arg(long)]
        dismiss: Option<String>,
        #[arg(long)]
        dismiss_all: bool,
    },
    /// Clear persisted 7-day traffic statistics
    Clear,
}

#[derive(Subcommand, Debug)]
enum ConnectionsCmd {
    /// List live connections directly from running mihomo controller
    List {
        #[arg(long)]
        query: Option<String>,
        #[arg(long, default_value_t = 50)]
        limit: usize,
    },
    /// Close a specific live connection by id
    Close { id: String },
    /// Close all active live connections
    CloseAll,
}

#[derive(Subcommand, Debug)]
enum ToolboxCmd {
    /// Query current outbound IP and geo information
    Ip,
    /// Resolve DNS records for a domain
    Dns {
        domain: String,
        #[arg(long = "type", default_value = "A")]
        record_type: String,
    },
    /// Probe connectivity to common sites
    Probe {
        /// Bypass local proxy and probe directly
        #[arg(long)]
        direct: bool,
    },
}

struct CliErr {
    code: i32,
    message: String,
}

impl CliErr {
    fn runtime(msg: impl Into<String>) -> Self {
        Self {
            code: EXIT_ERR,
            message: msg.into(),
        }
    }
    fn usage(msg: impl Into<String>) -> Self {
        Self {
            code: EXIT_USAGE,
            message: msg.into(),
        }
    }
    fn offline(msg: impl Into<String>) -> Self {
        Self {
            code: EXIT_CORE_OFFLINE,
            message: msg.into(),
        }
    }
}

fn read_input_content(file: Option<&str>, inline: Option<&str>) -> Result<String, CliErr> {
    if let Some(text) = inline {
        return Ok(text.to_string());
    }
    let Some(path) = file else {
        return Err(CliErr::usage("请提供 --file <path|-> 或 --yaml <content>"));
    };
    if path == "-" {
        let mut buf = String::new();
        io::stdin()
            .read_to_string(&mut buf)
            .map_err(|e| CliErr::runtime(format!("从 stdin 读取失败: {e}")))?;
        Ok(buf)
    } else {
        fs::read_to_string(path).map_err(|e| {
            if e.kind() == io::ErrorKind::PermissionDenied {
                CliErr::runtime(format!(
                    "沙盒限制无法直接读取外部文件 {path}，请改用管道传入（如: cat {path} | stranger ... --file -）或 --yaml 参数"
                ))
            } else {
                CliErr::runtime(format!("读取文件 {path} 失败: {e}"))
            }
        })
    }
}

fn parse_kv_value(raw: &str) -> Value {
    let trimmed = raw.trim();
    if trimmed == "true" {
        return Value::Bool(true);
    }
    if trimmed == "false" {
        return Value::Bool(false);
    }
    if trimmed == "null" {
        return Value::Null;
    }
    if let Ok(n) = trimmed.parse::<i64>() {
        return Value::Number(n.into());
    }
    if (trimmed.starts_with('[') && trimmed.ends_with(']'))
        || (trimmed.starts_with('{') && trimmed.ends_with('}'))
        || (trimmed.starts_with('"') && trimmed.ends_with('"'))
    {
        if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
            return v;
        }
    }
    Value::String(raw.to_string())
}

fn format_bytes(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut val = bytes as f64;
    let mut idx = 0;
    while val >= 1024.0 && idx < UNITS.len() - 1 {
        val /= 1024.0;
        idx += 1;
    }
    if idx == 0 {
        format!("{bytes} B")
    } else if val >= 100.0 {
        format!("{val:.0} {}", UNITS[idx])
    } else {
        format!("{val:.1} {}", UNITS[idx])
    }
}

fn dispatch_json(route: &str, body: Value) -> Result<Value, CliErr> {
    let raw = api::dispatch(route, &body.to_string()).map_err(CliErr::runtime)?;
    serde_json::from_str(&raw).map_err(|e| CliErr::runtime(format!("解析结果失败: {e}")))
}

fn maybe_reload(settings: &AppSettings, no_reload: bool) -> Result<bool, CliErr> {
    if no_reload {
        let _ = config_merge::write_runtime_config(settings).map_err(CliErr::runtime)?;
        return Ok(false);
    }
    api::apply_config_sync(settings, true).map_err(CliErr::runtime)
}

fn validate_rule_line(rule: &str) -> Result<String, CliErr> {
    let trimmed = rule.trim();
    if trimmed.is_empty() {
        return Err(CliErr::usage("规则不能为空"));
    }
    let parts: Vec<&str> = trimmed.split(',').collect();
    if parts.len() < 2 {
        return Err(CliErr::usage(
            "规则格式无效，示例: DOMAIN-SUFFIX,example.com,DIRECT",
        ));
    }
    Ok(trimmed.to_string())
}

fn run(cli: &Cli) -> Result<(Value, String), CliErr> {
    if let Some(ref dir) = cli.data_dir {
        storage::set_data_dir_override(dir.clone());
    }

    if let Commands::SelfUninstall { yes } = &cli.command {
        if !yes {
            return Err(CliErr::usage(
                "请传入 --yes 确认卸载（将删除已安装的 stranger CLI 链接/二进制并清理安装记录，不留残留）",
            ));
        }

        // When invoked via the signed Stranger.app symlink, reuse the saved security-scoped bookmark
        // so ONLY the symlink + receipt are removed (never touching Stranger.app itself).
        #[cfg(feature = "nsh")]
        {
            let before_path = cli_install::load_receipt()
                .map(|r| r.install_path)
                .or_else(|| cli_install::status().install_path);
            let st = cli_install::uninstall().map_err(CliErr::runtime)?;
            let out = json!({
                "ok": true,
                "removedPath": before_path,
                "cleanedReceipt": true,
                "status": st,
            });
            let text = match before_path {
                Some(p) => format!("已彻底卸载 stranger CLI ({p})，无残留文件。"),
                None => "已清理 stranger CLI 安装记录，无残留文件。".to_string(),
            };
            return Ok((out, text));
        }

        #[cfg(not(feature = "nsh"))]
        {
            let exe = std::env::current_exe()
                .map_err(|e| CliErr::runtime(format!("无法定位当前可执行文件: {e}")))?;
            let bytes = fs::read(&exe)
                .map_err(|e| CliErr::runtime(format!("读取当前可执行文件失败: {e}")))?;
            if !cli_install::has_cli_marker(&bytes) {
                return Err(CliErr::runtime(
                    "当前二进制不包含 Stranger CLI 标识，已中止删除以防误删",
                ));
            }
            cli_install::clean_receipt_and_lock();
            fs::remove_file(&exe).map_err(|e| {
                CliErr::runtime(format!(
                    "删除 {} 失败: {e}（如在系统目录请使用 sudo 执行）",
                    exe.display()
                ))
            })?;
            let out = json!({
                "ok": true,
                "removedBinary": exe.to_string_lossy(),
                "cleanedReceipt": true,
            });
            let text = format!("已彻底卸载 stranger CLI ({})，无残留文件。", exe.display());
            return Ok((out, text));
        }
    }

    let _ = storage::check_data_dir_access().map_err(CliErr::runtime)?;
    storage::ensure_initialized();

    match &cli.command {
        Commands::Status => {
            let settings = storage::load_settings();
            let status = api::build_core_status(&settings);
            let profiles = storage::load_profiles();
            let overrides = storage::load_overrides();
            let active_id = config_merge::resolve_active_profile_id(&settings, &profiles);
            let active_name = active_id
                .as_deref()
                .and_then(|id| profiles.iter().find(|p| p.id == id))
                .map(|p| p.name.clone());
            let enabled_overrides = overrides.iter().filter(|o| o.enabled).count();
            let val = json!({
                "status": status,
                "activeProfileId": active_id,
                "activeProfileName": active_name,
                "profileCount": profiles.len(),
                "overrideCount": overrides.len(),
                "enabledOverrideCount": enabled_overrides,
                "mixedPort": settings.mixed_port,
                "controllerPort": settings.controller_port,
            });
            let text = format!(
                "Core: {} (version={}, mode={})\nController: {} (reachable={})\nActive Profile: {} ({})\nOverrides: {}/{} enabled\nData Dir: {}",
                if status.running { "running" } else { "stopped" },
                status.core_version.as_deref().unwrap_or("none"),
                status.mode,
                status.controller_url,
                status.controller_reachable,
                active_name.as_deref().unwrap_or("-"),
                active_id.as_deref().unwrap_or("-"),
                enabled_overrides,
                overrides.len(),
                status.data_dir,
            );
            Ok((val, text))
        }

        Commands::Diag => {
            let settings = storage::load_settings();
            let report = api::build_diagnostic_report(&settings);
            Ok((json!({ "ok": true, "report": report }), report))
        }

        Commands::Mode { value } => {
            let settings = storage::load_settings();
            let Some(new_mode) = value else {
                let st = api::build_core_status(&settings);
                return Ok((
                    json!({ "mode": st.mode, "configuredMode": settings.outbound_mode }),
                    st.mode,
                ));
            };
            let normalized = new_mode.trim().to_ascii_lowercase();
            if !matches!(normalized.as_str(), "rule" | "global" | "direct") {
                return Err(CliErr::usage("mode 仅支持 rule | global | direct"));
            }
            let val = dispatch_json("/core/mode", json!({ "mode": normalized }))?;
            let text = format!("Outbound mode -> {normalized}");
            Ok((val, text))
        }

        Commands::Reload => {
            let settings = storage::load_settings();
            let reloaded = storage::with_config_lock(|| api::apply_config_sync(&settings, true))
                .map_err(CliErr::runtime)?;
            let st = api::build_core_status(&settings);
            let val = json!({
                "ok": true,
                "reloadedLive": reloaded,
                "runtimeConfig": storage::runtime_config_path().to_string_lossy(),
                "status": st,
            });
            let text = if reloaded {
                "runtime.yaml 已重新生成并热重载至 mihomo 内核。".to_string()
            } else {
                "runtime.yaml 已重新生成（当前内核未运行，下次启动时生效）。".to_string()
            };
            Ok((val, text))
        }

        Commands::Settings { action } => match action {
            SettingsCmd::Get { key } => {
                let settings = storage::load_settings();
                let val = serde_json::to_value(&settings).map_err(|e| CliErr::runtime(e.to_string()))?;
                if let Some(k) = key {
                    let found = val
                        .get(k)
                        .cloned()
                        .ok_or_else(|| CliErr::usage(format!("未知设置键: {k}")))?;
                    let text = serde_json::to_string_pretty(&found).unwrap_or_default();
                    Ok((json!({ "key": k, "value": found }), text))
                } else {
                    let text = serde_json::to_string_pretty(&val).unwrap_or_default();
                    Ok((val, text))
                }
            }
            SettingsCmd::Set {
                json_patch,
                dry_run,
                no_reload,
                pairs,
            } => {
                let mut patch_map = serde_json::Map::new();
                if let Some(raw) = json_patch {
                    let parsed: Value = serde_json::from_str(raw)
                        .map_err(|e| CliErr::usage(format!("--json-patch 不是合法 JSON: {e}")))?;
                    let Some(obj) = parsed.as_object() else {
                        return Err(CliErr::usage("--json-patch 必须是 JSON 对象"));
                    };
                    for (k, v) in obj {
                        patch_map.insert(k.clone(), v.clone());
                    }
                }
                for pair in pairs {
                    let Some((k, v)) = pair.split_once('=') else {
                        return Err(CliErr::usage(format!("无效参数 '{pair}'，格式应为 key=value")));
                    };
                    let key = k.trim();
                    if key.is_empty() {
                        return Err(CliErr::usage("设置键不能为空"));
                    }
                    patch_map.insert(key.to_string(), parse_kv_value(v));
                }
                if patch_map.is_empty() {
                    return Err(CliErr::usage("请至少提供一个 key=value 或 --json-patch"));
                }

                let current = storage::load_settings();
                let mut merged =
                    serde_json::to_value(&current).map_err(|e| CliErr::runtime(e.to_string()))?;
                let known_keys: std::collections::HashSet<String> = merged
                    .as_object()
                    .map(|m| m.keys().cloned().collect())
                    .unwrap_or_default();
                for k in patch_map.keys() {
                    if !known_keys.contains(k) {
                        return Err(CliErr::usage(format!("未知设置键: {k}")));
                    }
                }
                if let Some(dst) = merged.as_object_mut() {
                    for (k, v) in &patch_map {
                        dst.insert(k.clone(), v.clone());
                    }
                }
                let updated: AppSettings = serde_json::from_value(merged)
                    .map_err(|e| CliErr::usage(format!("设置值类型无效: {e}")))?;

                let requires_tunnel_restart = patch_map.contains_key("ipv6")
                    || patch_map.contains_key("tunExcludedRoutes")
                    || patch_map.contains_key("controllerPort")
                    || patch_map.contains_key("controllerSecret")
                    || patch_map.contains_key("vpnOnDemand");

                if *dry_run {
                    let preview = config_merge::render_runtime_config(&updated)
                        .map_err(CliErr::runtime)?;
                    return Ok((
                        json!({
                            "dryRun": true,
                            "valid": true,
                            "requiresTunnelRestart": requires_tunnel_restart,
                            "settings": updated,
                            "mergedCounts": {
                                "nodes": preview.node_count,
                                "groups": preview.group_count,
                                "rules": preview.rule_count,
                            }
                        }),
                        "Dry-run 校验通过（未写入磁盘）。".to_string(),
                    ));
                }

                let reloaded = storage::with_config_lock(|| {
                    storage::save_settings(&updated)?;
                    if *no_reload {
                        let _ = config_merge::write_runtime_config(&updated)?;
                        return Ok(false);
                    }
                    if mihomo_client::get_version(&updated).is_some() {
                        let _ = mihomo_client::patch_json(
                            &updated,
                            "/configs",
                            json!({
                                "mixed-port": updated.mixed_port,
                                "port": updated.http_port,
                                "socks-port": updated.socks_port,
                                "allow-lan": updated.allow_lan,
                                "ipv6": updated.ipv6,
                                "unified-delay": updated.unified_delay,
                                "mode": updated.outbound_mode,
                                "log-level": updated.log_level,
                            }),
                        );
                    }
                    api::apply_config_sync(&updated, true)
                })
                .map_err(CliErr::runtime)?;

                let val = json!({
                    "ok": true,
                    "reloadedLive": reloaded,
                    "requiresTunnelRestart": requires_tunnel_restart,
                    "settings": updated,
                });
                let text = format!("设置已保存（reloadedLive={reloaded}）。");
                Ok((val, text))
            }
        },

        Commands::Profile { action } => match action {
            ProfileCmd::List => {
                let val = dispatch_json("/profiles/list", json!({}))?;
                let active_id = val
                    .get("activeProfileId")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let mut lines = Vec::new();
                if let Some(arr) = val.get("profiles").and_then(|v| v.as_array()) {
                    for p in arr {
                        let id = p.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let name = p.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let kind = p.get("kind").and_then(|v| v.as_str()).unwrap_or("");
                        let nodes = p.get("nodeCount").and_then(|v| v.as_u64()).unwrap_or(0);
                        let rules = p.get("ruleCount").and_then(|v| v.as_u64()).unwrap_or(0);
                        let mark = if id == active_id { "*" } else { " " };
                        lines.push(format!(
                            "{mark} {id}\t{name}\t({kind}, nodes={nodes}, rules={rules})"
                        ));
                    }
                }
                Ok((val, lines.join("\n")))
            }
            ProfileCmd::Show { id } => {
                let settings = storage::load_settings();
                let profiles = storage::load_profiles();
                let target_id = match id {
                    Some(v) => v.clone(),
                    None => config_merge::resolve_active_profile_id(&settings, &profiles)
                        .ok_or_else(|| CliErr::runtime("没有可用的配置"))?,
                };
                let content = storage::read_profile_yaml(&target_id).map_err(CliErr::runtime)?;
                let meta = profiles.into_iter().find(|p| p.id == target_id);
                Ok((
                    json!({ "id": target_id, "meta": meta, "content": content }),
                    content,
                ))
            }
            ProfileCmd::Activate { id, no_reload } => {
                let val = storage::with_config_lock(|| {
                    let profiles = storage::load_profiles();
                    if !profiles.iter().any(|p| p.id == *id) {
                        return Err(format!("配置不存在: {id}"));
                    }
                    let mut settings = storage::load_settings();
                    settings.active_profile_id = Some(id.clone());
                    storage::save_settings(&settings)?;
                    let reloaded = if *no_reload {
                        let _ = config_merge::write_runtime_config(&settings)?;
                        false
                    } else {
                        api::apply_config_sync(&settings, true)?
                    };
                    Ok(json!({
                        "ok": true,
                        "activeProfileId": id,
                        "reloadedLive": reloaded,
                    }))
                })
                .map_err(CliErr::runtime)?;
                Ok((val, format!("已激活配置: {id}")))
            }
            ProfileCmd::Write {
                id,
                file,
                dry_run,
                no_reload,
            } => {
                let content = read_input_content(Some(file), None)?;
                let (nodes, groups, rules) =
                    config_merge::validate_yaml(&content).map_err(CliErr::usage)?;
                let rule_providers = config_merge::inspect_rule_provider_count(&content);
                if *dry_run {
                    return Ok((
                        json!({
                            "dryRun": true,
                            "valid": true,
                            "id": id,
                            "nodeCount": nodes,
                            "groupCount": groups,
                            "ruleProviderCount": rule_providers,
                            "ruleCount": rules,
                        }),
                        format!("Dry-run 校验通过: nodes={nodes}, groups={groups}, rules={rules}"),
                    ));
                }
                let reloaded = storage::with_config_lock(|| {
                    let mut profiles = storage::load_profiles();
                    let Some(meta) = profiles.iter_mut().find(|p| p.id == *id) else {
                        return Err(format!("配置不存在: {id}"));
                    };
                    storage::write_profile_yaml(id, &content)?;
                    meta.updated_at = storage::now_secs();
                    meta.node_count = nodes;
                    meta.group_count = groups;
                    meta.rule_provider_count = rule_providers;
                    meta.rule_count = rules;
                    storage::save_profiles(&profiles)?;
                    let settings = storage::load_settings();
                    let is_active =
                        config_merge::resolve_active_profile_id(&settings, &profiles).as_deref()
                            == Some(id.as_str());
                    if is_active {
                        if *no_reload {
                            let _ = config_merge::write_runtime_config(&settings)?;
                            Ok(false)
                        } else {
                            api::apply_config_sync(&settings, true)
                        }
                    } else {
                        Ok(false)
                    }
                })
                .map_err(CliErr::runtime)?;
                Ok((
                    json!({
                        "ok": true,
                        "id": id,
                        "nodeCount": nodes,
                        "groupCount": groups,
                        "ruleCount": rules,
                        "reloadedLive": reloaded,
                    }),
                    format!(
                        "已写入配置 {id} (nodes={nodes}, groups={groups}, rules={rules}, reloadedLive={reloaded})"
                    ),
                ))
            }
            ProfileCmd::ImportLocal {
                name,
                file,
                activate,
                dry_run,
            } => {
                let content = read_input_content(Some(file), None)?;
                let (nodes, groups, rules) =
                    config_merge::validate_yaml(&content).map_err(CliErr::usage)?;
                if *dry_run {
                    return Ok((
                        json!({
                            "dryRun": true,
                            "valid": true,
                            "name": name,
                            "nodeCount": nodes,
                            "groupCount": groups,
                            "ruleCount": rules,
                        }),
                        format!(
                            "Dry-run 校验通过: {name} (nodes={nodes}, groups={groups}, rules={rules})"
                        ),
                    ));
                }
                let mut val = dispatch_json(
                    "/profiles/import-local",
                    json!({ "name": name, "content": content }),
                )?;
                if *activate {
                    if let Some(new_id) = val
                        .get("profiles")
                        .and_then(|v| v.as_array())
                        .and_then(|a| a.last())
                        .and_then(|p| p.get("id"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                    {
                        val = dispatch_json("/profiles/activate", json!({ "id": new_id }))?;
                    }
                }
                Ok((val, format!("已导入本地配置: {name}")))
            }
            ProfileCmd::ImportUrl {
                url,
                name,
                fetch_mode,
                activate,
            } => {
                let mut body = json!({ "url": url, "fetchMode": fetch_mode });
                if let Some(n) = name {
                    body["name"] = Value::String(n.clone());
                }
                let mut val = dispatch_json("/profiles/import-url", body)?;
                if *activate {
                    if let Some(new_id) = val
                        .get("profiles")
                        .and_then(|v| v.as_array())
                        .and_then(|a| a.last())
                        .and_then(|p| p.get("id"))
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string())
                    {
                        val = dispatch_json("/profiles/activate", json!({ "id": new_id }))?;
                    }
                }
                Ok((val, format!("已导入远程订阅: {url}")))
            }
            ProfileCmd::Update { id, all } => {
                if *all || id.is_none() {
                    let val = dispatch_json("/profiles/update-all", json!({}))?;
                    let updated = val.get("updatedCount").and_then(|v| v.as_u64()).unwrap_or(0);
                    let failed = val.get("failedCount").and_then(|v| v.as_u64()).unwrap_or(0);
                    Ok((val, format!("更新完成: 成功 {updated}，失败 {failed}")))
                } else {
                    let pid = id.clone().unwrap();
                    let val = dispatch_json("/profiles/update", json!({ "id": pid }))?;
                    Ok((val, format!("已更新订阅配置: {pid}")))
                }
            }
            ProfileCmd::Delete { id, no_reload } => {
                let val = dispatch_json("/profiles/delete", json!({ "id": id }))?;
                if !*no_reload {
                    let settings = storage::load_settings();
                    let _ = api::apply_config_sync(&settings, true);
                }
                Ok((val, format!("已删除配置: {id}")))
            }
            ProfileCmd::Preview { summary_only } => {
                let settings = storage::load_settings();
                let preview =
                    config_merge::render_runtime_config(&settings).map_err(CliErr::runtime)?;
                if *summary_only {
                    let val = json!({
                        "nodeCount": preview.node_count,
                        "groupCount": preview.group_count,
                        "ruleProviderCount": preview.rule_provider_count,
                        "ruleCount": preview.rule_count,
                        "appliedOverrides": preview.applied_overrides,
                        "yamlBytes": preview.yaml.len(),
                    });
                    let text = format!(
                        "nodes={}, groups={}, ruleProviders={}, rules={}, overrides={:?}, bytes={}",
                        preview.node_count,
                        preview.group_count,
                        preview.rule_provider_count,
                        preview.rule_count,
                        preview.applied_overrides,
                        preview.yaml.len()
                    );
                    Ok((val, text))
                } else {
                    let yaml = preview.yaml.clone();
                    let val = serde_json::to_value(preview)
                        .map_err(|e| CliErr::runtime(e.to_string()))?;
                    Ok((val, yaml))
                }
            }
        },

        Commands::Override { action } => match action {
            OverrideCmd::List => {
                let val = dispatch_json("/overrides/list", json!({}))?;
                let mut lines = Vec::new();
                if let Some(arr) = val.get("overrides").and_then(|v| v.as_array()) {
                    for o in arr {
                        let id = o.get("id").and_then(|v| v.as_str()).unwrap_or("");
                        let name = o.get("name").and_then(|v| v.as_str()).unwrap_or("");
                        let enabled = o.get("enabled").and_then(|v| v.as_bool()).unwrap_or(false);
                        let desc = o.get("description").and_then(|v| v.as_str()).unwrap_or("");
                        lines.push(format!(
                            "[{}] {id}\t{name}{}",
                            if enabled { "ON " } else { "OFF" },
                            if desc.is_empty() {
                                String::new()
                            } else {
                                format!("  — {desc}")
                            }
                        ));
                    }
                }
                Ok((val, lines.join("\n")))
            }
            OverrideCmd::Show { id } => {
                let content = storage::read_override_yaml(id).map_err(CliErr::runtime)?;
                let meta = storage::load_overrides().into_iter().find(|o| o.id == *id);
                Ok((
                    json!({ "id": id, "meta": meta, "content": content }),
                    content,
                ))
            }
            OverrideCmd::Create {
                name,
                desc,
                file,
                yaml,
                enable,
                dry_run,
                no_reload,
            } => {
                let content = read_input_content(file.as_deref(), yaml.as_deref())?;
                let _ = config_merge::validate_yaml(&content).map_err(CliErr::usage)?;
                if *dry_run {
                    return Ok((
                        json!({ "dryRun": true, "valid": true, "name": name }),
                        format!("Dry-run 校验通过: {name}"),
                    ));
                }
                let created = dispatch_json(
                    "/overrides/create",
                    json!({ "name": name, "description": desc, "content": content }),
                )?;
                let new_id = created
                    .get("override")
                    .and_then(|o| o.get("id"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let mut reloaded = false;
                if *enable && !new_id.is_empty() {
                    storage::with_config_lock(|| {
                        let mut list = storage::load_overrides();
                        if let Some(item) = list.iter_mut().find(|o| o.id == new_id) {
                            item.enabled = true;
                            item.updated_at = storage::now_secs();
                        }
                        storage::save_overrides(&list)?;
                        Ok(())
                    })
                    .map_err(CliErr::runtime)?;
                    let settings = storage::load_settings();
                    reloaded = maybe_reload(&settings, *no_reload)?;
                }
                Ok((
                    json!({
                        "ok": true,
                        "id": new_id,
                        "enabled": enable,
                        "reloadedLive": reloaded,
                        "override": created.get("override"),
                    }),
                    format!(
                        "已创建覆写 {new_id} ({name}, enabled={enable}, reloadedLive={reloaded})"
                    ),
                ))
            }
            OverrideCmd::Write {
                id,
                name,
                desc,
                file,
                yaml,
                dry_run,
                no_reload,
            } => {
                let content = read_input_content(file.as_deref(), yaml.as_deref())?;
                let _ = config_merge::validate_yaml(&content).map_err(CliErr::usage)?;
                if *dry_run {
                    return Ok((
                        json!({ "dryRun": true, "valid": true, "id": id }),
                        format!("Dry-run 校验通过: {id}"),
                    ));
                }
                let reloaded = storage::with_config_lock(|| {
                    let mut list = storage::load_overrides();
                    let Some(item) = list.iter_mut().find(|o| o.id == *id) else {
                        return Err(format!("覆写不存在: {id}"));
                    };
                    storage::write_override_yaml(id, &content)?;
                    if let Some(n) = name {
                        if !n.trim().is_empty() {
                            item.name = n.trim().to_string();
                        }
                    }
                    if let Some(d) = desc {
                        item.description = d.trim().to_string();
                    }
                    item.updated_at = storage::now_secs();
                    let is_enabled = item.enabled;
                    storage::save_overrides(&list)?;
                    if is_enabled {
                        let settings = storage::load_settings();
                        if *no_reload {
                            let _ = config_merge::write_runtime_config(&settings)?;
                            Ok(false)
                        } else {
                            api::apply_config_sync(&settings, true)
                        }
                    } else {
                        Ok(false)
                    }
                })
                .map_err(CliErr::runtime)?;
                Ok((
                    json!({ "ok": true, "id": id, "reloadedLive": reloaded }),
                    format!("已写入覆写 {id} (reloadedLive={reloaded})"),
                ))
            }
            OverrideCmd::Enable { id, no_reload } => toggle_override(id, true, *no_reload),
            OverrideCmd::Disable { id, no_reload } => toggle_override(id, false, *no_reload),
            OverrideCmd::Delete { id, no_reload } => {
                let reloaded = storage::with_config_lock(|| {
                    let mut list = storage::load_overrides();
                    let was_enabled = list
                        .iter()
                        .find(|o| o.id == *id)
                        .map(|o| o.enabled)
                        .ok_or_else(|| format!("覆写不存在: {id}"))?;
                    list.retain(|o| o.id != *id);
                    storage::remove_file_if_exists(&storage::override_yaml_path(id));
                    storage::save_overrides(&list)?;
                    if was_enabled {
                        let settings = storage::load_settings();
                        if *no_reload {
                            let _ = config_merge::write_runtime_config(&settings)?;
                            Ok(false)
                        } else {
                            api::apply_config_sync(&settings, true)
                        }
                    } else {
                        Ok(false)
                    }
                })
                .map_err(CliErr::runtime)?;
                Ok((
                    json!({ "ok": true, "id": id, "reloadedLive": reloaded }),
                    format!("已删除覆写 {id} (reloadedLive={reloaded})"),
                ))
            }
        },

        Commands::Rule { action } => match action {
            RuleCmd::List { query, limit } => {
                let val = dispatch_json("/rules/list", json!({}))?;
                let q = query.as_deref().unwrap_or("").trim().to_ascii_lowercase();
                let all_rules = val
                    .get("rules")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let filtered: Vec<Value> = all_rules
                    .into_iter()
                    .filter(|r| {
                        if q.is_empty() {
                            return true;
                        }
                        let ty = r.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        let payload = r.get("payload").and_then(|v| v.as_str()).unwrap_or("");
                        let proxy = r.get("proxy").and_then(|v| v.as_str()).unwrap_or("");
                        format!("{ty},{payload},{proxy}")
                            .to_ascii_lowercase()
                            .contains(&q)
                    })
                    .collect();
                let total = filtered.len();
                let shown: Vec<Value> = filtered.into_iter().take(*limit).collect();
                let lines: Vec<String> = shown
                    .iter()
                    .map(|r| {
                        format!(
                            "{},{},{}",
                            r.get("type").and_then(|v| v.as_str()).unwrap_or(""),
                            r.get("payload").and_then(|v| v.as_str()).unwrap_or(""),
                            r.get("proxy").and_then(|v| v.as_str()).unwrap_or("")
                        )
                    })
                    .collect();
                let out = json!({
                    "source": val.get("source"),
                    "total": total,
                    "returned": shown.len(),
                    "rules": shown,
                });
                let mut text = lines.join("\n");
                if total > shown.len() {
                    text.push_str(&format!(
                        "\n... ({} / {} rules shown; use --limit or --query)",
                        shown.len(),
                        total
                    ));
                }
                Ok((out, text))
            }
            RuleCmd::Add {
                rule,
                dry_run,
                no_reload,
            } => {
                let clean = validate_rule_line(rule)?;
                if *dry_run {
                    let preview_yaml = config_merge::merge_prepend_rule_yaml(None, &clean)
                        .map_err(CliErr::usage)?;
                    return Ok((
                        json!({ "dryRun": true, "valid": true, "rule": clean, "yaml": preview_yaml }),
                        format!("Dry-run 校验通过: {clean}"),
                    ));
                }
                let (ovr, reloaded) = storage::with_config_lock(|| {
                    let (meta, _) = config_merge::upsert_traffic_rule_override(&clean)?;
                    let settings = storage::load_settings();
                    let rel = if *no_reload {
                        let _ = config_merge::write_runtime_config(&settings)?;
                        false
                    } else {
                        api::apply_config_sync(&settings, true)?
                    };
                    Ok((meta, rel))
                })
                .map_err(CliErr::runtime)?;
                Ok((
                    json!({
                        "ok": true,
                        "rule": clean,
                        "override": ovr,
                        "reloadedLive": reloaded,
                    }),
                    format!(
                        "已添加分流规则: {clean} (override={}, reloadedLive={reloaded})",
                        ovr.id
                    ),
                ))
            }
        },

        Commands::Proxy { action } => match action {
            ProxyCmd::List { groups_only, query } => {
                let val = dispatch_json("/proxies/list", json!({}))?;
                let q = query.as_deref().unwrap_or("").trim().to_ascii_lowercase();
                let group_types = ["Selector", "URLTest", "Fallback", "LoadBalance", "Relay", "Smart"];
                let mut filtered = serde_json::Map::new();
                let mut lines = Vec::new();
                if let Some(map) = val.get("proxies").and_then(|v| v.as_object()) {
                    for (name, item) in map {
                        let ty = item.get("type").and_then(|v| v.as_str()).unwrap_or("");
                        let is_group = group_types.contains(&ty);
                        if *groups_only && !is_group {
                            continue;
                        }
                        if !q.is_empty() && !name.to_ascii_lowercase().contains(&q) {
                            continue;
                        }
                        filtered.insert(name.clone(), item.clone());
                        if is_group {
                            let now = item.get("now").and_then(|v| v.as_str()).unwrap_or("-");
                            let count = item
                                .get("all")
                                .and_then(|v| v.as_array())
                                .map(|a| a.len())
                                .unwrap_or(0);
                            lines.push(format!("[{ty}] {name} -> {now} ({count} nodes)"));
                        } else {
                            let delay = item
                                .get("history")
                                .and_then(|v| v.as_array())
                                .and_then(|a| a.last())
                                .and_then(|h| h.get("delay"))
                                .and_then(|d| d.as_u64());
                            let delay_str = delay
                                .map(|ms| format!("{ms}ms"))
                                .unwrap_or_else(|| "-".to_string());
                            lines.push(format!("  {name}\t({ty})\t{delay_str}"));
                        }
                    }
                }
                lines.sort();
                let out = json!({
                    "source": val.get("source"),
                    "count": filtered.len(),
                    "proxies": filtered,
                });
                Ok((out, lines.join("\n")))
            }
            ProxyCmd::Select { group, node } => {
                let val = dispatch_json("/proxies/select", json!({ "group": group, "name": node }))?;
                let applied = val
                    .get("appliedLive")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                Ok((
                    val,
                    format!("已切换策略组 {group} -> {node} (appliedLive={applied})"),
                ))
            }
            ProxyCmd::Delay {
                name,
                group,
                timeout,
            } => {
                let settings = storage::load_settings();
                if mihomo_client::get_version(&settings).is_none() {
                    return Err(CliErr::offline("mihomo 内核未运行，无法测速"));
                }
                if *group {
                    let val = dispatch_json(
                        "/proxies/group-delay",
                        json!({ "group": name, "timeout": timeout }),
                    )?;
                    let mut lines = Vec::new();
                    if let Some(map) = val.as_object() {
                        for (k, v) in map {
                            lines.push(format!("{k}\t{}ms", v.as_u64().unwrap_or(0)));
                        }
                    }
                    lines.sort();
                    Ok((val, lines.join("\n")))
                } else {
                    let val = dispatch_json(
                        "/proxies/delay",
                        json!({ "name": name, "timeout": timeout }),
                    )?;
                    let delay = val.get("delay").and_then(|v| v.as_u64());
                    let text = match delay {
                        Some(ms) => format!("{name}: {ms} ms"),
                        None => format!(
                            "{name}: timeout ({})",
                            val.get("message")
                                .and_then(|v| v.as_str())
                                .unwrap_or("unreachable")
                        ),
                    };
                    Ok((val, text))
                }
            }
        },

        Commands::Traffic { action } => match action {
            TrafficCmd::Stats {
                days,
                by,
                filter,
                sort,
                asc,
                query,
                limit,
            } => {
                let d = match *days {
                    1 | 3 | 7 => *days,
                    _ => return Err(CliErr::usage("--days 仅支持 1 | 3 | 7")),
                };
                if !matches!(by.as_str(), "host" | "process" | "service") {
                    return Err(CliErr::usage("--by 仅支持 host | process | service"));
                }
                let report = traffic_stats::query(
                    d,
                    by,
                    filter,
                    sort,
                    !*asc,
                    query.as_deref().unwrap_or(""),
                );
                let total_items = report.items.len();
                let mut val =
                    serde_json::to_value(&report).map_err(|e| CliErr::runtime(e.to_string()))?;
                if let Some(items) = val.get_mut("items").and_then(|v| v.as_array_mut()) {
                    items.truncate(*limit);
                }
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("totalItems".into(), json!(total_items));
                    obj.insert("returnedItems".into(), json!(total_items.min(*limit)));
                }
                let mut lines = vec![format!(
                    "Traffic ({d}d, by={by}, filter={filter}): total={} (up={}, down={}, proxy={}, conns={})",
                    format_bytes(report.total_bytes),
                    format_bytes(report.total_upload),
                    format_bytes(report.total_download),
                    format_bytes(report.proxy_bytes),
                    report.total_connections
                )];
                for item in report.items.iter().take(*limit) {
                    lines.push(format!(
                        "  {:36} total={:>9}  proxy={:>5.1}%  conns={:<5}  rule={}",
                        item.name,
                        format_bytes(item.total),
                        item.proxy_pct,
                        item.connections,
                        if item.last_rule.is_empty() {
                            "-"
                        } else {
                            &item.last_rule
                        }
                    ));
                }
                if total_items > *limit {
                    lines.push(format!(
                        "... ({} / {} entries shown; use --limit)",
                        limit, total_items
                    ));
                }
                Ok((val, lines.join("\n")))
            }
            TrafficCmd::Alerts {
                dismiss,
                dismiss_all,
            } => {
                if *dismiss_all {
                    let res = traffic_monitor::dismiss_alert(None, true);
                    let val =
                        serde_json::to_value(res).map_err(|e| CliErr::runtime(e.to_string()))?;
                    return Ok((val, "已忽略全部流量告警。".to_string()));
                }
                if let Some(id) = dismiss {
                    let res = traffic_monitor::dismiss_alert(Some(id), false);
                    let val =
                        serde_json::to_value(res).map_err(|e| CliErr::runtime(e.to_string()))?;
                    return Ok((val, format!("已忽略告警: {id}")));
                }
                let res = traffic_monitor::list_alerts();
                let mut lines = vec![format!("Traffic Alerts: {} unread", res.unread_count)];
                for a in &res.alerts {
                    lines.push(format!(
                        "  [{}] {} ({}) {} in {}s | rule={} | suggest={}",
                        a.severity,
                        a.title_target,
                        a.id,
                        format_bytes(a.window_bytes),
                        a.window_secs,
                        a.rule,
                        a.suggested_rule
                    ));
                }
                let val = serde_json::to_value(res).map_err(|e| CliErr::runtime(e.to_string()))?;
                Ok((val, lines.join("\n")))
            }
            TrafficCmd::Clear => {
                traffic_stats::clear();
                Ok((json!({ "ok": true }), "已清空 7 天流量统计数据。".to_string()))
            }
        },

        Commands::Connections { action } => match action {
            ConnectionsCmd::List { query, limit } => {
                let settings = storage::load_settings();
                let resp = mihomo_client::fetch_live_connections(&settings)
                    .map_err(|e| CliErr::offline(format!("无法连接 mihomo 内核: {e}")))?;
                let q = query.as_deref().unwrap_or("").trim().to_ascii_lowercase();
                let up_total = resp.get("uploadTotal").and_then(|v| v.as_u64()).unwrap_or(0);
                let down_total = resp
                    .get("downloadTotal")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0);
                let raw_conns = resp
                    .get("connections")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();

                let mut filtered = Vec::new();
                for c in raw_conns {
                    let meta = c.get("metadata");
                    let host = meta
                        .and_then(|m| m.get("host").and_then(|v| v.as_str()))
                        .filter(|s| !s.is_empty())
                        .or_else(|| {
                            meta.and_then(|m| m.get("destinationIP").and_then(|v| v.as_str()))
                        })
                        .unwrap_or("-");
                    let proc_name = meta
                        .and_then(|m| m.get("process").and_then(|v| v.as_str()))
                        .unwrap_or("");
                    let rule = c.get("rule").and_then(|v| v.as_str()).unwrap_or("");
                    let rule_payload = c.get("rulePayload").and_then(|v| v.as_str()).unwrap_or("");
                    let chains: Vec<String> = c
                        .get("chains")
                        .and_then(|v| v.as_array())
                        .map(|a| {
                            a.iter()
                                .filter_map(|x| x.as_str().map(|s| s.to_string()))
                                .collect()
                        })
                        .unwrap_or_default();

                    if !q.is_empty() {
                        let hay = format!(
                            "{host} {proc_name} {rule} {rule_payload} {}",
                            chains.join(" ")
                        )
                        .to_ascii_lowercase();
                        if !hay.contains(&q) {
                            continue;
                        }
                    }
                    filtered.push(json!({
                        "id": c.get("id").and_then(|v| v.as_str()).unwrap_or(""),
                        "host": host,
                        "port": meta.and_then(|m| m.get("destinationPort").and_then(|v| v.as_str())).unwrap_or(""),
                        "network": meta.and_then(|m| m.get("network").and_then(|v| v.as_str())).unwrap_or(""),
                        "process": proc_name,
                        "upload": c.get("upload").and_then(|v| v.as_u64()).unwrap_or(0),
                        "download": c.get("download").and_then(|v| v.as_u64()).unwrap_or(0),
                        "rule": service_classifier::format_rule_tag(rule, rule_payload),
                        "policy": service_classifier::primary_policy(&chains),
                        "chains": chains,
                        "start": c.get("start").and_then(|v| v.as_str()).unwrap_or(""),
                    }));
                }

                let total = filtered.len();
                filtered.truncate(*limit);
                let mut lines = vec![format!(
                    "Active Connections: {} (upTotal={}, downTotal={})",
                    total,
                    format_bytes(up_total),
                    format_bytes(down_total)
                )];
                for c in &filtered {
                    let host = c.get("host").and_then(|v| v.as_str()).unwrap_or("-");
                    let port = c.get("port").and_then(|v| v.as_str()).unwrap_or("");
                    let proc_name = c.get("process").and_then(|v| v.as_str()).unwrap_or("-");
                    let up = c.get("upload").and_then(|v| v.as_u64()).unwrap_or(0);
                    let down = c.get("download").and_then(|v| v.as_u64()).unwrap_or(0);
                    let policy = c.get("policy").and_then(|v| v.as_str()).unwrap_or("-");
                    let rule = c.get("rule").and_then(|v| v.as_str()).unwrap_or("-");
                    lines.push(format!(
                        "  {host}:{port}  proc={proc_name}  up={}  down={}  policy={policy}  rule={rule}",
                        format_bytes(up),
                        format_bytes(down)
                    ));
                }
                let out = json!({
                    "uploadTotal": up_total,
                    "downloadTotal": down_total,
                    "total": total,
                    "returned": filtered.len(),
                    "connections": filtered,
                });
                Ok((out, lines.join("\n")))
            }
            ConnectionsCmd::Close { id } => {
                let val = dispatch_json("/connections/close", json!({ "id": id }))?;
                Ok((val, format!("已关闭连接: {id}")))
            }
            ConnectionsCmd::CloseAll => {
                let val = dispatch_json("/connections/close-all", json!({}))?;
                Ok((val, "已关闭全部活跃连接。".to_string()))
            }
        },

        Commands::Logs { level, query, tail } => {
            let settings = storage::load_settings();
            let all = log_store::snapshot(settings.log_max_entries.max(*tail));
            let lvl = level.as_deref().map(|s| s.trim().to_ascii_lowercase());
            let q = query.as_deref().unwrap_or("").trim().to_ascii_lowercase();
            let filtered: Vec<_> = all
                .into_iter()
                .filter(|entry| {
                    if let Some(ref want) = lvl {
                        if !entry.level.eq_ignore_ascii_case(want) {
                            return false;
                        }
                    }
                    if !q.is_empty() && !entry.payload.to_ascii_lowercase().contains(&q) {
                        return false;
                    }
                    true
                })
                .collect();
            let total = filtered.len();
            let start = total.saturating_sub(*tail);
            let slice = filtered[start..].to_vec();
            let lines: Vec<String> = slice
                .iter()
                .map(|l| format!("[{}] [{}] {}", l.ts, l.level, l.payload))
                .collect();
            let out = json!({
                "total": total,
                "returned": slice.len(),
                "logs": slice,
            });
            Ok((out, lines.join("\n")))
        }

        Commands::Toolbox { action } => {
            let settings = storage::load_settings();
            match action {
                ToolboxCmd::Ip => {
                    let val = toolbox::check_ip(&settings);
                    let text = serde_json::to_string_pretty(&val).unwrap_or_default();
                    Ok((val, text))
                }
                ToolboxCmd::Dns {
                    domain,
                    record_type,
                } => {
                    let val = toolbox::dns_query(&settings, domain, record_type)
                        .map_err(CliErr::runtime)?;
                    let text = serde_json::to_string_pretty(&val).unwrap_or_default();
                    Ok((val, text))
                }
                ToolboxCmd::Probe { direct } => {
                    let items = toolbox::probe_sites(&settings, !*direct);
                    let val = json!({ "items": items });
                    let text = serde_json::to_string_pretty(&val).unwrap_or_default();
                    Ok((val, text))
                }
            }
        }

        Commands::SelfUninstall { .. } => unreachable!(),
    }
}

fn toggle_override(id: &str, enabled: bool, no_reload: bool) -> Result<(Value, String), CliErr> {
    let reloaded = storage::with_config_lock(|| {
        let mut list = storage::load_overrides();
        let Some(item) = list.iter_mut().find(|o| o.id == id) else {
            return Err(format!("覆写不存在: {id}"));
        };
        item.enabled = enabled;
        item.updated_at = storage::now_secs();
        storage::save_overrides(&list)?;
        let settings = storage::load_settings();
        if no_reload {
            let _ = config_merge::write_runtime_config(&settings)?;
            Ok(false)
        } else {
            api::apply_config_sync(&settings, true)
        }
    })
    .map_err(CliErr::runtime)?;
    Ok((
        json!({ "ok": true, "id": id, "enabled": enabled, "reloadedLive": reloaded }),
        format!(
            "覆写 {id} 已{} (reloadedLive={reloaded})",
            if enabled { "启用" } else { "停用" }
        ),
    ))
}

/// Parses process arguments (supporting both `stranger ...` symlink and `Stranger --cli ...`),
/// runs the CLI command, prints output, and returns the exit code.
pub fn run_from_env() -> i32 {
    CLI_MODE.store(true, Ordering::Relaxed);

    let mut raw_args: Vec<OsString> = std::env::args_os().collect();
    if raw_args.len() >= 2
        && raw_args[1].to_str() == Some("--cli")
        && Path::new(&raw_args[0]).file_name().and_then(|s| s.to_str()) != Some("stranger")
    {
        raw_args.remove(1);
    }
    if !raw_args.is_empty() {
        raw_args[0] = OsString::from("stranger");
    }

    let cli = match Cli::try_parse_from(raw_args) {
        Ok(c) => c,
        Err(err) => {
            let _ = err.print();
            return err.exit_code();
        }
    };

    let use_json = cli.json || (!cli.text && !io::stdout().is_terminal());

    match run(&cli) {
        Ok((val, text)) => {
            if use_json {
                println!(
                    "{}",
                    serde_json::to_string(&val).unwrap_or_else(|_| "{}".into())
                );
            } else if !text.is_empty() {
                println!("{text}");
            }
            EXIT_OK
        }
        Err(err) => {
            if use_json {
                eprintln!(
                    "{}",
                    serde_json::to_string(&json!({
                        "ok": false,
                        "code": err.code,
                        "error": err.message,
                    }))
                    .unwrap_or_else(|_| format!("{{\"ok\":false,\"error\":\"{}\"}}", err.message))
                );
            } else {
                eprintln!("error: {}", err.message);
            }
            err.code
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_kv_values_for_settings_set() {
        assert_eq!(parse_kv_value("true"), Value::Bool(true));
        assert_eq!(parse_kv_value("false"), Value::Bool(false));
        assert_eq!(parse_kv_value("7890"), json!(7890));
        assert_eq!(parse_kv_value("[\"10.0.0.0/8\"]"), json!(["10.0.0.0/8"]));
        assert_eq!(parse_kv_value("global"), json!("global"));
    }

    #[test]
    fn validates_rule_lines() {
        assert!(validate_rule_line("DOMAIN-SUFFIX,example.com,DIRECT").is_ok());
        assert!(validate_rule_line("MATCH,PROXY").is_ok());
        assert!(validate_rule_line("").is_err());
        assert!(validate_rule_line("INVALID").is_err());
    }
}
