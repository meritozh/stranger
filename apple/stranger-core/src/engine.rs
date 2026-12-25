use anyhow::{Context, Result};
use dashmap::DashMap;
use meow_api::log_stream::{LogBroadcastLayer, LogMessage};
use meow_api::ApiServer;
use meow_common::{LanAclSlot, TunnelMode};
use meow_config::proxy_provider::ProxyProvider;
use meow_config::proxy_provider_refresh::ProxyProviderRefreshSupervisor;
use meow_config::raw::RawConfig;
use meow_config::rule_provider::RuleProvider;
use meow_config::rule_provider_refresh::RefreshSupervisor;
use meow_config::DiskConfigBaseline;
use meow_dns::DnsServer;
use meow_listener::{MixedListener, SnifferRuntime};
use meow_proxy::dialer::ProxyRegistry;
use meow_tunnel::{Statistics, Tunnel};
use parking_lot::{Mutex, RwLock};
use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Once, OnceLock};
use tokio::sync::broadcast;
use tokio::task::JoinHandle;
use tracing::{error, info, warn};
use tracing_subscriber::filter::LevelFilter;
use tracing_subscriber::prelude::*;

pub(crate) type SnifferSlot = Arc<RwLock<Arc<SnifferRuntime>>>;

struct EngineState {
    stats: Arc<Statistics>,
    live: LiveConfig,
    sniffer: SnifferSlot,
    api_task: Option<JoinHandle<()>>,
    listener_tasks: Vec<JoinHandle<()>>,
}

#[derive(Clone)]
struct LiveConfig {
    tunnel: Tunnel,
    raw_config: Arc<RwLock<RawConfig>>,
    disk_baseline: Arc<DiskConfigBaseline>,
    proxy_providers: Arc<DashMap<String, Arc<ProxyProvider>>>,
    rule_providers: Arc<RwLock<HashMap<String, Arc<RuleProvider>>>>,
    rule_provider_refresh: Arc<RefreshSupervisor>,
    proxy_provider_refresh: Arc<ProxyProviderRefreshSupervisor>,
    provider_dialer_registry: ProxyRegistry,
    dns_server_handle: Arc<RwLock<Option<meow_api::routes::DnsServerHandle>>>,
}

fn slot() -> &'static Mutex<Option<EngineState>> {
    static S: OnceLock<Mutex<Option<EngineState>>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(None))
}

fn log_broadcast_tx() -> &'static broadcast::Sender<LogMessage> {
    static TX: OnceLock<broadcast::Sender<LogMessage>> = OnceLock::new();
    TX.get_or_init(|| {
        let (tx, _) = broadcast::channel(256);
        tx
    })
}

fn init_logging_once() {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        let tx = log_broadcast_tx().clone();
        let log_layer = LogBroadcastLayer { tx }.with_filter(LevelFilter::INFO);
        let subscriber = tracing_subscriber::registry().with(log_layer);
        let _ = tracing::subscriber::set_global_default(subscriber);
    });
}

#[cfg(unix)]
fn raise_nofile_limit() {
    const TARGET: libc::rlim_t = if cfg!(target_os = "ios") { 4096 } else { 32_768 };
    unsafe {
        let mut lim = libc::rlimit {
            rlim_cur: 0,
            rlim_max: 0,
        };
        if libc::getrlimit(libc::RLIMIT_NOFILE, &mut lim) == 0 {
            let target = lim.rlim_max.min(TARGET);
            if lim.rlim_cur < target {
                lim.rlim_cur = target;
                let _ = libc::setrlimit(libc::RLIMIT_NOFILE, &lim);
            }
        }
    }
}

fn bind_socket_addr(listen: &str, port: u16) -> Result<SocketAddr> {
    let ip: IpAddr = listen
        .parse()
        .map_err(|e| anyhow::anyhow!("invalid bind address '{listen}': {e}"))?;
    Ok(SocketAddr::new(ip, port))
}

fn contained_provider_path(path: &str, name: Option<&str>) -> Option<String> {
    let p = Path::new(path);
    let escapes = p.is_absolute()
        || p.components()
            .any(|c| matches!(c, Component::ParentDir | Component::Prefix(_)));
    if !escapes {
        return None;
    }
    let basename = p
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty() && *s != ".." && *s != ".")
        .or(name)
        .unwrap_or("provider");
    Some(format!("./{basename}"))
}

fn contain_provider_paths(root: &mut serde_yaml::Mapping) {
    for section in ["rule-providers", "proxy-providers"] {
        let Some(serde_yaml::Value::Mapping(providers)) =
            root.get_mut(serde_yaml::Value::String(section.to_string()))
        else {
            continue;
        };
        for (name, entry) in providers.iter_mut() {
            let Some(entry) = entry.as_mapping_mut() else {
                continue;
            };
            let path_key = serde_yaml::Value::String("path".to_string());
            let Some(current) = entry.get(&path_key).and_then(serde_yaml::Value::as_str) else {
                continue;
            };
            if let Some(safe) = contained_provider_path(current, name.as_str()) {
                entry.insert(path_key, serde_yaml::Value::String(safe));
            }
        }
    }
}

/// Normalize runtime YAML for Apple PacketTunnel embedded execution:
/// - Keep provider paths strictly contained inside the App Group home dir.
/// - Ensure controller addr/secret match PacketTunnel startup arguments.
/// - Prevent meow-rs from trying to create its own OS TUN interface (Apple NEPacketTunnelProvider owns utun).
/// - Inject a bounded TCP connect timeout on iOS/macOS when unset.
fn prepare_embedded_yaml(
    yaml: &str,
    controller_addr: &str,
    controller_secret: &str,
) -> Result<String> {
    let mut doc: serde_yaml::Value =
        serde_yaml::from_str(yaml).context("parsing runtime YAML")?;
    if let serde_yaml::Value::Mapping(m) = &mut doc {
        if !controller_addr.trim().is_empty() {
            m.insert(
                serde_yaml::Value::String("external-controller".into()),
                serde_yaml::Value::String(controller_addr.trim().into()),
            );
        }
        if !controller_secret.trim().is_empty() {
            m.insert(
                serde_yaml::Value::String("secret".into()),
                serde_yaml::Value::String(controller_secret.trim().into()),
            );
        }

        // Remove unsupported TProxy / Redir listener shorthands.
        m.remove(serde_yaml::Value::String("redir-port".into()));
        m.remove(serde_yaml::Value::String("tproxy-port".into()));

        // Keep `tun.enable: true` in raw config for dashboard parity, but ensure
        // `tun.stack` is lwip and `auto-route` is false (Apple NE owns routes).
        if let Some(serde_yaml::Value::Mapping(tun)) =
            m.get_mut(serde_yaml::Value::String("tun".into()))
        {
            tun.insert(
                serde_yaml::Value::String("stack".into()),
                serde_yaml::Value::String("lwip".into()),
            );
            tun.insert(
                serde_yaml::Value::String("auto-route".into()),
                serde_yaml::Value::Bool(false),
            );
            tun.remove(serde_yaml::Value::String("recvmsgx".into()));
            tun.remove(serde_yaml::Value::String("sendmsgx".into()));
            tun.remove(serde_yaml::Value::String("processors-per-channel".into()));
        }

        let timeout_key = serde_yaml::Value::String("tcp-connect-timeout".into());
        if !m.contains_key(&timeout_key) {
            m.insert(timeout_key, serde_yaml::Value::Number(10.into()));
        }

        contain_provider_paths(m);
    }
    serde_yaml::to_string(&doc).context("serializing normalized runtime YAML")
}

fn raw_mode(raw: &RawConfig) -> TunnelMode {
    raw.mode
        .as_deref()
        .unwrap_or("rule")
        .parse::<TunnelMode>()
        .unwrap_or(TunnelMode::Rule)
}

pub fn start(
    home_dir: &str,
    config_path: &str,
    controller_addr: &str,
    controller_secret: &str,
) -> Result<()> {
    init_logging_once();
    #[cfg(unix)]
    raise_nofile_limit();

    let home = PathBuf::from(home_dir);
    let _ = std::fs::create_dir_all(&home);
    meow_common::set_home_dir(home);

    let original_yaml = std::fs::read_to_string(config_path)
        .with_context(|| format!("reading config from {config_path}"))?;
    let normalized = prepare_embedded_yaml(&original_yaml, controller_addr, controller_secret)?;
    let raw = meow_config::parse_raw_yaml(&normalized)
        .map_err(|e| anyhow::anyhow!("parsing normalized config: {e}"))?;

    let cache_dir = meow_config::resource_cache_dir_for_config_path(config_path);

    let rt = crate::engine_runtime();
    let mut config = rt.block_on(async {
        meow_config::build_config(raw, Some(cache_dir.as_path()))
            .await
            .map_err(|e| anyhow::anyhow!("building meow-rs config: {e}"))
    })?;

    meow_proxy::health::set_unified_delay(config.raw.unified_delay.unwrap_or(false));

    if !controller_addr.trim().is_empty() {
        if let Ok(addr) = controller_addr.trim().parse::<SocketAddr>() {
            config.api.external_controller = Some(addr);
        }
    }
    if !controller_secret.trim().is_empty() {
        config.api.secret = Some(controller_secret.trim().to_string());
    }

    let raw_config = Arc::new(RwLock::new(config.raw.clone()));
    let disk_baseline = Arc::new(DiskConfigBaseline::new());
    let lan_acl_slot = LanAclSlot::default();

    let tunnel = Tunnel::new_with_policy(
        Arc::clone(&config.dns.resolver_slot),
        config.direct_policy.clone(),
    );
    tunnel.set_selection_backing(Arc::clone(&config.selection));
    tunnel.set_dialer_registry(config.provider_dialer_registry.clone());
    tunnel.set_dns_outbound_cell(Arc::clone(&config.provider_dns_cell));
    tunnel.set_mode(config.general.mode);
    tunnel.set_connection_notes(config.general.connection_notes);
    tunnel.set_tcp_idle_timeout(config.general.tcp_idle_timeout);
    tunnel.set_process_lookup_mode(config.general.find_process_mode);
    tunnel.update_routing(
        config.proxies,
        config.rules,
        config.sub_rules,
        config.dialer_registry,
    );

    if let Some(cell) = &config.dns.respect_rules_cell {
        meow_tunnel::rules_dialer::publish(
            cell,
            &tunnel,
            config.dns.respect_rules_bootstrap.clone(),
        );
    }

    tunnel.reconcile_health_checks(&meow_config::extract_health_check_specs(
        config.raw.proxy_groups.as_deref().unwrap_or(&[]),
    ));

    // Spawn weak-gated background maintenance tasks so stop -> start never leaks tasks.
    {
        let _enter = rt.enter();
        meow_tunnel::udp::spawn_nat_sweeper(
            &tunnel.inner().nat_table,
            meow_tunnel::udp::DEFAULT_UDP_IDLE,
            meow_tunnel::udp::DEFAULT_SWEEP_INTERVAL,
        );
        let weak_stats = Arc::downgrade(tunnel.statistics());
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(std::time::Duration::from_secs(1));
            ticker.tick().await;
            loop {
                ticker.tick().await;
                let Some(stats) = weak_stats.upgrade() else {
                    break;
                };
                stats.sample_traffic();
            }
        });
    }

    let stats = tunnel.statistics().clone();
    let sniffer_runtime = Arc::new(SnifferRuntime::new(config.sniffer.clone()));
    let sniffer_slot: SnifferSlot = Arc::new(RwLock::new(Arc::clone(&sniffer_runtime)));

    let mut listener_tasks = Vec::new();
    let dns_server_handle: Arc<RwLock<Option<meow_api::routes::DnsServerHandle>>> =
        Arc::new(RwLock::new(None));

    if let Some(listen_addr) = config.dns.listen_addr {
        let dns_server = DnsServer::new(Arc::clone(&config.dns.resolver), listen_addr);
        let slot_dns = dns_server.resolver_slot();
        match rt.block_on(dns_server.bind()) {
            Ok(bound) => {
                let socket = bound.socket_weak();
                let task = rt.spawn(async move {
                    if let Err(e) = bound.run().await {
                        error!("DNS listener error: {e}");
                    }
                });
                *dns_server_handle.write() = Some(meow_api::routes::DnsServerHandle {
                    listen: listen_addr,
                    task,
                    resolver_slot: slot_dns,
                    socket: Some(socket),
                });
            }
            Err(e) => {
                warn!("dns.listen {listen_addr} skipped (in-TUN DNS still active): {e}");
            }
        }
    }

    let auth = config.auth.clone();
    for nl in &config.listeners.named {
        match &nl.spec {
            meow_config::ListenerSpec::Mixed
            | meow_config::ListenerSpec::Http
            | meow_config::ListenerSpec::Socks5 => {
                if let Ok(addr) = bind_socket_addr(&nl.listen, nl.port) {
                    let listener = MixedListener::new(tunnel.clone(), addr, nl.name.clone())
                        .with_sniffer(Arc::clone(&sniffer_runtime))
                        .with_auth(auth.clone())
                        .with_max_connections(nl.max_connections);
                    listener_tasks.push(rt.spawn(async move {
                        if let Err(e) = listener.run().await {
                            error!("Mixed listener error on {addr}: {e}");
                        }
                    }));
                }
            }
            _ => {}
        }
    }

    let proxy_providers: Arc<DashMap<String, Arc<ProxyProvider>>> =
        Arc::new(config.proxy_providers.into_iter().collect());
    let rule_providers = Arc::new(RwLock::new(config.rule_providers));
    let rule_provider_refresh = Arc::new(RefreshSupervisor::default());
    let proxy_provider_refresh = Arc::new(ProxyProviderRefreshSupervisor::default());
    {
        let _enter = rt.enter();
        rule_provider_refresh.reconcile(&rule_providers);
        proxy_provider_refresh.reconcile(&proxy_providers, config.raw.proxy_providers.as_ref());
        meow_config::proxy_provider::spawn_deferred_initial_fetches(&proxy_providers);
    }
    config.dropped_providers.record();

    let live = LiveConfig {
        tunnel: tunnel.clone(),
        raw_config,
        disk_baseline,
        proxy_providers,
        rule_providers,
        rule_provider_refresh,
        proxy_provider_refresh,
        provider_dialer_registry: config.provider_dialer_registry,
        dns_server_handle: Arc::clone(&dns_server_handle),
    };

    let api_task = config.api.external_controller.map(|addr| {
        let api_server = ApiServer::new(
            tunnel.clone(),
            Some(addr),
            config.api.secret.clone(),
            config.api.cors.clone(),
            Some(config_path.to_string()),
            Arc::clone(&live.raw_config),
            Arc::clone(&live.disk_baseline),
            log_broadcast_tx().clone(),
            Arc::clone(&live.proxy_providers),
            Arc::clone(&live.rule_providers),
            Arc::clone(&live.rule_provider_refresh),
            Arc::clone(&live.proxy_provider_refresh),
            config.listeners.named.clone(),
            None,
            None,
            Arc::clone(&live.dns_server_handle),
            live.provider_dialer_registry.clone(),
            None,
            lan_acl_slot,
        );
        crate::api_runtime().spawn(async move {
            if let Err(e) = api_server.run().await {
                error!("REST API server error on {addr}: {e}");
            }
        })
    });

    info!(
        "stranger-core (meow-rs v{}) started",
        env!("CARGO_PKG_VERSION")
    );

    *slot().lock() = Some(EngineState {
        stats,
        live,
        sniffer: sniffer_slot,
        api_task,
        listener_tasks,
    });
    Ok(())
}

pub fn reload(config_path: &str, controller_addr: &str, controller_secret: &str) -> Result<()> {
    let original_yaml = std::fs::read_to_string(config_path)
        .with_context(|| format!("reading config from {config_path}"))?;
    let normalized = prepare_embedded_yaml(&original_yaml, controller_addr, controller_secret)?;
    let raw = meow_config::parse_raw_yaml(&normalized)
        .map_err(|e| anyhow::anyhow!("parsing reload config: {e}"))?;

    let (live, sniffer_slot) = {
        let guard = slot().lock();
        let Some(state) = guard.as_ref() else {
            anyhow::bail!("meow-rs engine is not running");
        };
        (state.live.clone(), Arc::clone(&state.sniffer))
    };

    let mode = raw_mode(&raw);
    let connection_notes = raw.connection_notes.unwrap_or(false);
    let cache_dir = meow_config::resource_cache_dir_for_config_path(config_path);

    let rt = crate::engine_runtime();
    rt.block_on(async move {
        let _mutation_guard = meow_api::routes::CONFIG_MUTATION.lock().await;

        let existing_providers: HashMap<String, Arc<ProxyProvider>> = live
            .proxy_providers
            .iter()
            .map(|e| (e.key().clone(), Arc::clone(e.value())))
            .collect();

        let resolver_slot = live.tunnel.resolver_slot();
        let provider_dialer_registry = live.provider_dialer_registry.clone();
        let selection = live.tunnel.selection_backing();
        let dns_outbound_cell = live.tunnel.dns_outbound_cell();
        let direct_policy = live.tunnel.direct_policy_cell();
        let raw_for_build = raw.clone();
        let cache_dir_owned = cache_dir.clone();

        let rebuilt = tokio::task::spawn_blocking(move || {
            meow_config::rebuild_from_raw_runtime_with_policy(
                &raw_for_build,
                Some(&resolver_slot),
                &existing_providers,
                Some(cache_dir_owned.as_path()),
                &provider_dialer_registry,
                &selection,
                &dns_outbound_cell,
                Some(&direct_policy),
                None,
            )
        })
        .await
        .map_err(|e| anyhow::anyhow!("reload worker join error: {e}"))??;

        let meow_config::RebuildResult {
            proxies,
            rules,
            sub_rules,
            dialer_registry,
            rule_providers,
            proxy_providers,
            prefetched_payloads: _,
            dropped_providers,
        } = rebuilt;

        meow_proxy::health::set_unified_delay(raw.unified_delay.unwrap_or(false));
        live.tunnel.set_mode(mode);
        live.tunnel.set_connection_notes(connection_notes);
        live.tunnel
            .reload_routing(proxies, rules, sub_rules, Some(mode), dialer_registry);
        live.tunnel
            .reconcile_health_checks(&meow_config::extract_health_check_specs(
                raw.proxy_groups.as_deref().unwrap_or(&[]),
            ));

        // Update sniffer runtime in-place.
        let new_sniffer = meow_config::sniffer_config_from_raw(&raw).unwrap_or_default();
        *sniffer_slot.write() = Arc::new(SnifferRuntime::new(new_sniffer));

        // Commit provider registries & refresh loops.
        live.proxy_providers.clear();
        for (k, v) in proxy_providers {
            live.proxy_providers.insert(k, v);
        }
        {
            let mut rp = live.rule_providers.write();
            *rp = rule_providers;
        }
        live.rule_provider_refresh.reconcile(&live.rule_providers);
        live.proxy_provider_refresh
            .reconcile(&live.proxy_providers, raw.proxy_providers.as_ref());
        meow_config::proxy_provider::spawn_deferred_initial_fetches(&live.proxy_providers);
        dropped_providers.record();

        *live.raw_config.write() = raw;
        Ok::<(), anyhow::Error>(())
    })
}

pub fn stop() {
    let prev = slot().lock().take();
    let Some(mut state) = prev else {
        return;
    };

    if let Some(api_task) = state.api_task.take() {
        api_task.abort();
        let _ = crate::api_runtime().block_on(async {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(2), api_task).await;
        });
    }

    if let Some(dns) = state.live.dns_server_handle.write().take() {
        dns.task.abort();
        let _ = crate::engine_runtime().block_on(async {
            let _ = tokio::time::timeout(std::time::Duration::from_secs(2), dns.task).await;
        });
    }

    let tasks = std::mem::take(&mut state.listener_tasks);
    if !tasks.is_empty() {
        for t in &tasks {
            t.abort();
        }
        let _ = crate::engine_runtime().block_on(async {
            for t in tasks {
                let _ = tokio::time::timeout(std::time::Duration::from_secs(1), t).await;
            }
        });
    }

    state.live.tunnel.close_all_udp_sessions();
    state.live.proxy_providers.clear();
    state.live.rule_providers.write().clear();
    // Dropping `state` drops both refresh supervisors, whose Drop impls abort all tasks.
}

pub fn is_running() -> bool {
    slot().lock().is_some()
}

pub fn tunnel() -> Option<Tunnel> {
    slot().lock().as_ref().map(|s| s.live.tunnel.clone())
}

pub fn sniffer_slot() -> SnifferSlot {
    slot()
        .lock()
        .as_ref()
        .map(|s| Arc::clone(&s.sniffer))
        .unwrap_or_else(|| Arc::new(RwLock::new(Arc::new(SnifferRuntime::new(Default::default())))))
}

pub fn traffic_json() -> String {
    let guard = slot().lock();
    let Some(state) = guard.as_ref() else {
        return r#"{"up":0,"down":0,"upTotal":0,"downTotal":0}"#.to_string();
    };
    let (up, down, up_total, down_total) = state.stats.traffic_snapshot();
    serde_json::json!({
        "up": up,
        "down": down,
        "upTotal": up_total,
        "downTotal": down_total,
    })
    .to_string()
}

pub fn core_version() -> String {
    "v0.33.3".to_string()
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
pub fn resident_memory_bytes() -> u64 {
    // Query mach task_info(MACH_TASK_BASIC_INFO) for exact Apple RSS.
    #[repr(C)]
    struct MachTaskBasicInfo {
        virtual_size: u64,
        resident_size: u64,
        resident_size_max: u64,
        user_time: [u32; 2],
        system_time: [u32; 2],
        policy: i32,
        suspend_count: i32,
    }
    const MACH_TASK_BASIC_INFO: u32 = 20;
    extern "C" {
        fn mach_task_self() -> u32;
        fn task_info(
            target_task: u32,
            flavor: u32,
            task_info_out: *mut MachTaskBasicInfo,
            task_info_out_cnt: *mut u32,
        ) -> i32;
    }
    unsafe {
        let mut info = std::mem::zeroed::<MachTaskBasicInfo>();
        let mut count =
            (std::mem::size_of::<MachTaskBasicInfo>() / std::mem::size_of::<u32>()) as u32;
        if task_info(mach_task_self(), MACH_TASK_BASIC_INFO, &mut info, &mut count) == 0 {
            info.resident_size
        } else {
            0
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "ios")))]
pub fn resident_memory_bytes() -> u64 {
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepare_embedded_yaml_normalizes_tun_and_provider_paths() {
        let input = r#"
mode: rule
redir-port: 7892
tproxy-port: 7893
tun:
  enable: true
  stack: gvisor
  auto-route: true
  recvmsgx: false
  sendmsgx: false
  processors-per-channel: 1
rule-providers:
  reject:
    type: file
    behavior: domain
    path: /Users/example/.config/clash/reject.yaml
proxy-providers:
  airport:
    type: file
    path: ../../escape/airport.yaml
proxies: []
rules:
  - MATCH,DIRECT
"#;
        let out = prepare_embedded_yaml(input, "127.0.0.1:19090", "test-secret").unwrap();
        let doc: serde_yaml::Value = serde_yaml::from_str(&out).unwrap();
        let root = doc.as_mapping().unwrap();

        assert_eq!(
            root[serde_yaml::Value::String("external-controller".into())],
            serde_yaml::Value::String("127.0.0.1:19090".into())
        );
        assert_eq!(
            root[serde_yaml::Value::String("secret".into())],
            serde_yaml::Value::String("test-secret".into())
        );
        assert!(root.get(serde_yaml::Value::String("redir-port".into())).is_none());
        assert!(root.get(serde_yaml::Value::String("tproxy-port".into())).is_none());

        let tun = root[serde_yaml::Value::String("tun".into())]
            .as_mapping()
            .unwrap();
        assert_eq!(
            tun[serde_yaml::Value::String("stack".into())],
            serde_yaml::Value::String("lwip".into())
        );
        assert_eq!(
            tun[serde_yaml::Value::String("auto-route".into())],
            serde_yaml::Value::Bool(false)
        );
        assert!(tun.get(serde_yaml::Value::String("recvmsgx".into())).is_none());

        let rp = root[serde_yaml::Value::String("rule-providers".into())]
            .as_mapping()
            .unwrap();
        assert_eq!(
            rp[serde_yaml::Value::String("reject".into())]["path"],
            serde_yaml::Value::String("./reject.yaml".into())
        );
        let pp = root[serde_yaml::Value::String("proxy-providers".into())]
            .as_mapping()
            .unwrap();
        assert_eq!(
            pp[serde_yaml::Value::String("airport".into())]["path"],
            serde_yaml::Value::String("./airport.yaml".into())
        );
    }

    #[test]
    fn start_reload_stop_lifecycle_serves_controller_api() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let ctrl_addr = listener.local_addr().unwrap();
        drop(listener);

        let mixed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let mixed_port = mixed.local_addr().unwrap().port();
        drop(mixed);

        let dir = std::env::temp_dir().join(format!("stranger-core-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let cfg_path = dir.join("runtime.yaml");
        let yaml = format!(
            "mode: rule\nmixed-port: {mixed_port}\ntun:\n  enable: true\n  stack: lwip\n  auto-route: false\nproxies: []\nrules:\n  - MATCH,DIRECT\n"
        );
        std::fs::write(&cfg_path, &yaml).unwrap();

        start(
            dir.to_str().unwrap(),
            cfg_path.to_str().unwrap(),
            &ctrl_addr.to_string(),
            "secret123",
        )
        .expect("engine start should succeed");
        assert!(is_running());

        // Give the API listener a brief moment to bind on api_runtime.
        let mut resp_text = String::new();
        for _ in 0..30 {
            if let Ok(mut stream) = std::net::TcpStream::connect(ctrl_addr) {
                use std::io::{Read, Write};
                let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                let req = format!(
                    "GET /version HTTP/1.1\r\nHost: {ctrl_addr}\r\nAuthorization: Bearer secret123\r\nConnection: close\r\n\r\n"
                );
                stream.write_all(req.as_bytes()).unwrap();
                let _ = stream.read_to_string(&mut resp_text);
                if resp_text.contains("200 OK") {
                    break;
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        assert!(
            resp_text.contains("200 OK") && resp_text.contains("v0.33.3"),
            "unexpected /version response: {resp_text}"
        );

        reload(
            cfg_path.to_str().unwrap(),
            &ctrl_addr.to_string(),
            "secret123",
        )
        .expect("engine reload should succeed");
        assert!(traffic_json().contains("upTotal"));

        stop();
        assert!(!is_running());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
