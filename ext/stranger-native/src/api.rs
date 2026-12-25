use crate::{
    cli_install, config_merge, lan_sync, log_store, mihomo_client, models::*, storage, toolbox,
    traffic_monitor, traffic_stats,
};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;

fn current_platform() -> &'static str {
    #[cfg(target_os = "macos")]
    { "macos" }
    #[cfg(target_os = "ios")]
    { "ios" }
    #[cfg(not(any(target_os = "macos", target_os = "ios")))]
    { "other" }
}

pub fn build_core_status(settings: &AppSettings) -> CoreStatus {
    let version = mihomo_client::get_version(settings);
    let controller_reachable = version.is_some();

    #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
    let (tunnel_running, vpn_status) = {
        (
            crate::apple_runtime::is_vpn_running(),
            crate::apple_runtime::vpn_status_label().to_string(),
        )
    };

    #[cfg(not(all(feature = "nsh", any(target_os = "macos", target_os = "ios"))))]
    let (tunnel_running, vpn_status) = (
        false,
        if controller_reachable {
            "running".to_string()
        } else {
            "stopped".to_string()
        },
    );

    let running = tunnel_running || controller_reachable;

    let live_configs = mihomo_client::get_json(settings, "/configs", 2).ok();
    let mode = live_configs
        .as_ref()
        .and_then(|v| v.get("mode").and_then(|m| m.as_str()).map(|s| s.to_lowercase()))
        .unwrap_or_else(|| settings.outbound_mode.clone());
    let tun_enabled = live_configs
        .as_ref()
        .and_then(|v| v.get("tun"))
        .and_then(|t| t.get("enable"))
        .and_then(|e| e.as_bool());

    let mut last_error = storage::read_tunnel_last_error();
    if last_error.is_none() && tunnel_running && controller_reachable && tun_enabled == Some(false) {
        last_error = Some(
            "代理核心 TUN 监听未激活（tun.enable=false），流量无法进入代理核心".into(),
        );
    }

    CoreStatus {
        running,
        controller_reachable,
        core_version: version,
        platform: current_platform().into(),
        vpn_on_demand: settings.vpn_on_demand,
        controller_url: settings.controller_base_url(),
        mode,
        vpn_status,
        data_dir: storage::data_dir().to_string_lossy().to_string(),
        last_error,
    }
}

fn fetch_provider_direct(
    settings: &AppSettings,
    section: &str,
    name: &str,
) -> Result<Value, String> {
    use std::io::Read;

    let (ptype, url, path_rel) = config_merge::find_provider_spec(settings, section, name)?;
    if ptype != "http" || url.is_empty() {
        return Err(format!(
            "Provider '{name}' 不是远程 HTTP 订阅（type={ptype}），无需拉取"
        ));
    }

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(25))
        .build();
    let resp = agent
        .get(&url)
        .set("User-Agent", "mihomo/1.19.34")
        .call()
        .map_err(|e| format!("拉取 {name} 失败: {e}"))?;

    let sub_info = resp
        .header("subscription-userinfo")
        .and_then(storage::parse_subscription_userinfo);

    let mut bytes = Vec::new();
    resp.into_reader()
        .take(32 * 1024 * 1024)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("读取 {name} 响应失败: {e}"))?;

    if bytes.is_empty() {
        return Err(format!("Provider '{name}' 返回内容为空"));
    }

    let abs = config_merge::resolve_safe_provider_path(&path_rel)?;
    if let Some(parent) = abs.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("创建缓存目录失败: {e}"))?;
    }
    std::fs::write(&abs, &bytes)
        .map_err(|e| format!("写入缓存文件 {} 失败: {e}", abs.display()))?;

    if section == "proxy-providers" {
        let mut meta_map = storage::load_provider_meta();
        meta_map.insert(
            name.to_string(),
            ProviderSubMeta {
                subscription_info: sub_info.clone(),
                updated_at: storage::now_secs(),
            },
        );
        let _ = storage::save_provider_meta(&meta_map);
    }

    Ok(json!({
        "ok": true,
        "source": "direct",
        "path": path_rel,
        "bytes": bytes.len(),
        "subscriptionInfo": sub_info,
    }))
}

#[derive(Debug)]
struct InsecureServerCertVerifier;

impl rustls::client::danger::ServerCertVerifier for InsecureServerCertVerifier {
    fn verify_server_cert(
        &self,
        _end_entity: &rustls::pki_types::CertificateDer<'_>,
        _intermediates: &[rustls::pki_types::CertificateDer<'_>],
        _server_name: &rustls::pki_types::ServerName<'_>,
        _ocsp_response: &[u8],
        _now: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        Ok(rustls::client::danger::ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &rustls::pki_types::CertificateDer<'_>,
        _dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &rustls::pki_types::CertificateDer<'_>,
        _dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        Ok(rustls::client::danger::HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        vec![
            rustls::SignatureScheme::RSA_PKCS1_SHA256,
            rustls::SignatureScheme::RSA_PKCS1_SHA384,
            rustls::SignatureScheme::RSA_PKCS1_SHA512,
            rustls::SignatureScheme::ECDSA_NISTP256_SHA256,
            rustls::SignatureScheme::ECDSA_NISTP384_SHA384,
            rustls::SignatureScheme::ECDSA_NISTP521_SHA512,
            rustls::SignatureScheme::RSA_PSS_SHA256,
            rustls::SignatureScheme::RSA_PSS_SHA384,
            rustls::SignatureScheme::RSA_PSS_SHA512,
            rustls::SignatureScheme::ED25519,
        ]
    }
}

fn build_subscription_agent(proxy_url: Option<&str>, allow_insecure: bool) -> ureq::Agent {
    let mut builder = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(25));
    if let Some(p) = proxy_url {
        if let Ok(prx) = ureq::Proxy::new(p) {
            builder = builder.proxy(prx);
        }
    }
    if allow_insecure {
        let cfg = rustls::ClientConfig::builder()
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(InsecureServerCertVerifier))
            .with_no_client_auth();
        builder = builder.tls_config(Arc::new(cfg));
    }
    builder.build()
}

fn fetch_remote_profile_once(
    url: &str,
    proxy_url: Option<&str>,
    user_agent: &str,
    allow_insecure: bool,
) -> Result<(String, Option<SubscriptionInfo>, Option<String>), String> {
    let ua = if user_agent.trim().is_empty() {
        "mihomo/1.19.34"
    } else {
        user_agent.trim()
    };
    let agent = build_subscription_agent(proxy_url, allow_insecure);
    let resp = agent
        .get(url)
        .set("User-Agent", ua)
        .call()
        .map_err(|e| format!("拉取订阅失败: {e}"))?;

    let sub_info = resp
        .header("subscription-userinfo")
        .and_then(storage::parse_subscription_userinfo);

    let suggested_name = extract_profile_name(&resp);

    let body = resp
        .into_string()
        .map_err(|e| format!("读取订阅响应体失败: {e}"))?;

    if body.trim().is_empty() {
        return Err("订阅内容为空".into());
    }
    let _ = config_merge::validate_yaml(&body)?;
    Ok((body, sub_info, suggested_name))
}

fn fetch_remote_profile(
    settings: &AppSettings,
    url: &str,
    fetch_mode: &str,
    user_agent: &str,
    allow_insecure: bool,
) -> Result<(String, Option<SubscriptionInfo>, Option<String>), String> {
    let local_proxy = format!("http://127.0.0.1:{}", settings.mixed_port);
    match fetch_mode.trim().to_ascii_lowercase().as_str() {
        "direct" => fetch_remote_profile_once(url, None, user_agent, allow_insecure),
        "proxy" => fetch_remote_profile_once(url, Some(&local_proxy), user_agent, allow_insecure),
        _ => {
            // "auto": try direct first; if that fails and local core is reachable, retry via local proxy
            match fetch_remote_profile_once(url, None, user_agent, allow_insecure) {
                Ok(ok) => Ok(ok),
                Err(direct_err) => {
                    if mihomo_client::get_version(settings).is_some() {
                        fetch_remote_profile_once(url, Some(&local_proxy), user_agent, allow_insecure)
                            .map_err(|proxy_err| format!("{direct_err}（代理回退失败：{proxy_err}）"))
                    } else {
                        Err(direct_err)
                    }
                }
            }
        }
    }
}

pub fn run_due_profile_updates() {
    let settings = storage::load_settings();
    let mut list = storage::load_profiles();
    let now = storage::now_secs();
    let mut updated_any = false;
    let mut reload_needed = false;

    for item in &mut list {
        if item.kind != "remote" || item.update_interval_hours == 0 {
            continue;
        }
        let interval_secs = (item.update_interval_hours as u64).saturating_mul(3600);
        if now.saturating_sub(item.updated_at) < interval_secs {
            continue;
        }
        let Some(ref url) = item.url else { continue };
        if let Ok((yaml, sub_info, suggested)) = fetch_remote_profile(
            &settings,
            url,
            &item.fetch_mode,
            &item.user_agent,
            item.allow_insecure,
        ) {
            if let Some(clean_name) = suggested {
                if item.name.contains('%')
                    || item.name.starts_with("UTF-8''")
                    || item.name.starts_with("utf-8''")
                {
                    item.name = clean_name;
                }
            }
            let (n, g, r) = config_merge::inspect_yaml_counts(&yaml);
            let rp = config_merge::inspect_rule_provider_count(&yaml);
            if storage::write_profile_yaml(&item.id, &yaml).is_ok() {
                item.updated_at = storage::now_secs();
                item.subscription_info = sub_info;
                item.node_count = n;
                item.group_count = g;
                item.rule_provider_count = rp;
                item.rule_count = r;
                updated_any = true;
                if profile_affects_runtime(&settings, &item.id) {
                    reload_needed = true;
                }
            }
        }
    }

    if updated_any {
        let _ = storage::save_profiles(&list);
        if reload_needed {
            let _ = apply_config_if_running(&settings);
        }
    }
}

fn close_connections_for_group(settings: &AppSettings, group: &str) -> usize {
    let Ok(resp) = mihomo_client::get_json(settings, "/connections", 3) else {
        return 0;
    };
    let Some(arr) = resp.get("connections").and_then(|v| v.as_array()) else {
        return 0;
    };
    let mut closed = 0usize;
    for conn in arr {
        let Some(id) = conn.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let matches_group = conn
            .get("chains")
            .and_then(|v| v.as_array())
            .map(|chains| chains.iter().any(|c| c.as_str() == Some(group)))
            .unwrap_or(false);
        if matches_group {
            let p = format!("/connections/{}", mihomo_client::percent_encode(id));
            if mihomo_client::delete_req(settings, &p).is_ok() {
                closed += 1;
            }
        }
    }
    closed
}

fn redact_url_for_diag(raw: &str) -> String {
    if let Some((base, _)) = raw.split_once('?') {
        format!("{base}?<redacted>")
    } else {
        raw.to_string()
    }
}

pub fn build_diagnostic_report(settings: &AppSettings) -> String {
    let status = build_core_status(settings);
    let profiles = storage::load_profiles();
    let overrides = storage::load_overrides();
    let logs = log_store::snapshot(60);

    let mut out = String::new();
    out.push_str("=== Stranger Diagnostic Report (Sanitized) ===\n");
    out.push_str(&format!("Timestamp: {}\n", storage::now_secs()));
    out.push_str(&format!("Platform: {}\n", status.platform));
    out.push_str(&format!("Core Running: {} (VPN: {}, Reachable: {})\n", status.running, status.vpn_status, status.controller_reachable));
    if let Some(ref err) = status.last_error {
        out.push_str(&format!("Last Tunnel Error: {err}\n"));
    }
    out.push_str(&format!("Core Version: {}\n", status.core_version.as_deref().unwrap_or("unknown")));
    out.push_str(&format!("Outbound Mode: {}\n", status.mode));
    out.push_str(&format!(
        "Ports: mixed={}, http={}, socks={}, controller={}, allow_lan={}, auth_entries={}\n",
        settings.mixed_port,
        settings.http_port,
        settings.socks_port,
        settings.controller_port,
        settings.allow_lan,
        settings.authentication.len()
    ));
    out.push_str(&format!(
        "Options: ipv6={}, unified_delay={}, sniffer={}, geo_auto_update={} ({}h), find_process={}, auto_close_conns={}, dns_override={}\n",
        settings.ipv6,
        settings.unified_delay,
        settings.sniffer_enabled,
        settings.geo_auto_update,
        settings.geo_update_interval,
        settings.find_process_mode,
        settings.auto_close_connections,
        settings.dns_override_enabled
    ));
    out.push_str(&format!("Excluded TUN CIDRs: {:?}\n", settings.tun_excluded_routes));
    out.push_str(&format!("Profiles ({}):\n", profiles.len()));
    for p in &profiles {
        let url_hint = p
            .url
            .as_deref()
            .map(redact_url_for_diag)
            .unwrap_or_else(|| "local".into());
        out.push_str(&format!(
            "  - [{}] {} (kind={}, nodes={}, groups={}, rules={}, auto={}h, fetch={}, url={})\n",
            if settings.active_profile_id.as_deref() == Some(p.id.as_str()) { "*" } else { " " },
            p.name,
            p.kind,
            p.node_count,
            p.group_count,
            p.rule_count,
            p.update_interval_hours,
            p.fetch_mode,
            url_hint
        ));
    }
    out.push_str(&format!("Custom YAML Patches ({}):\n", overrides.len()));
    for o in &overrides {
        out.push_str(&format!(
            "  - [{}] {} (order={})\n",
            if o.enabled { "ON" } else { "OFF" },
            o.name,
            o.order
        ));
    }
    out.push_str(&format!("\nRecent Logs ({}):\n", logs.len()));
    for l in logs.iter().rev().take(40) {
        out.push_str(&format!("[{}] [{}] {}\n", l.ts, l.level, l.payload));
    }
    out
}

fn spawn_restore_proxy_selections(settings: AppSettings) {
    if settings.selected_proxies.is_empty() {
        return;
    }

    std::thread::spawn(move || {
        let mut reachable = false;
        for _ in 0..20 {
            if mihomo_client::get_version(&settings).is_some() {
                reachable = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(300));
        }
        if !reachable {
            return;
        }

        let mut pending: Vec<(String, String)> = settings
            .selected_proxies
            .iter()
            .filter(|(grp, node)| !grp.trim().is_empty() && !node.trim().is_empty())
            .map(|(g, n)| (g.clone(), n.clone()))
            .collect();

        for attempt in 0..6 {
            let mut next_pending = Vec::new();
            for (grp, node) in pending {
                let p = format!("/proxies/{}", mihomo_client::percent_encode(&grp));
                if mihomo_client::put_json(&settings, &p, json!({ "name": node })).is_err() {
                    next_pending.push((grp, node));
                }
            }
            if next_pending.is_empty() || attempt == 5 {
                break;
            }
            pending = next_pending;
            std::thread::sleep(Duration::from_millis(600));
        }
    });
}

fn profile_affects_runtime(settings: &AppSettings, profile_id: &str) -> bool {
    let profiles = storage::load_profiles();
    config_merge::resolve_active_profile_id(settings, &profiles).as_deref() == Some(profile_id)
}

pub fn restore_proxy_selections_now(settings: &AppSettings) {
    if settings.selected_proxies.is_empty() {
        return;
    }
    if mihomo_client::get_version(settings).is_none() {
        return;
    }
    for (grp, node) in &settings.selected_proxies {
        if grp.trim().is_empty() || node.trim().is_empty() {
            continue;
        }
        let p = format!("/proxies/{}", mihomo_client::percent_encode(grp));
        let _ = mihomo_client::put_json(settings, &p, json!({ "name": node }));
    }
}

pub fn apply_config_if_running(settings: &AppSettings) -> Result<(), String> {
    let _ = apply_config_sync(settings, false)?;
    Ok(())
}

/// Writes `runtime.yaml` and hot-reloads mihomo (and PacketTunnel when running inside the app).
/// Returns `Ok(true)` if the live core was reloaded.
pub fn apply_config_sync(settings: &AppSettings, sync_restore: bool) -> Result<bool, String> {
    let _ = config_merge::write_runtime_config(settings)?;
    let reachable = mihomo_client::get_version(settings).is_some();
    if reachable {
        let cfg_path = storage::runtime_config_path().to_string_lossy().to_string();
        mihomo_client::reload_config_file(settings, &cfg_path)?;
    }
    #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
    let tunnel_running = if crate::apple_runtime::is_vpn_running() {
        let _ = crate::apple_runtime::send_reload_message();
        true
    } else {
        false
    };
    #[cfg(not(all(feature = "nsh", any(target_os = "macos", target_os = "ios"))))]
    let tunnel_running = false;

    if reachable || tunnel_running {
        if sync_restore {
            restore_proxy_selections_now(settings);
        } else {
            spawn_restore_proxy_selections(settings.clone());
        }
    }
    Ok(reachable || tunnel_running)
}

fn download_first_valid(urls: &[String], max_bytes: u64, min_bytes: usize) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(6))
        .timeout_read(Duration::from_secs(25))
        .build();
    let mut last_err = String::from("无可用下载地址");
    for url in urls {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            continue;
        }
        match agent.get(trimmed).set("User-Agent", "stranger/1.0").call() {
            Ok(resp) => {
                let mut bytes = Vec::new();
                if let Err(e) = resp.into_reader().take(max_bytes).read_to_end(&mut bytes) {
                    last_err = format!("{trimmed}: 读取失败: {e}");
                    continue;
                }
                if bytes.len() >= min_bytes {
                    return Ok(bytes);
                }
                last_err = format!("{trimmed}: 文件大小异常 ({} bytes)", bytes.len());
            }
            Err(e) => {
                last_err = format!("{trimmed}: {e}");
            }
        }
    }
    Err(last_err)
}

fn update_geo_databases(settings: &AppSettings) -> Result<Value, String> {
    let dir = storage::data_dir();
    let mut updated = Vec::new();

    let mut mmdb_urls = Vec::new();
    if !settings.geox_url.mmdb.trim().is_empty() {
        mmdb_urls.push(settings.geox_url.mmdb.trim().to_string());
    }
    mmdb_urls.push("https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/country.mmdb".into());
    mmdb_urls.push("https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/country.mmdb".into());

    let mmdb_bytes = download_first_valid(&mmdb_urls, 32 * 1024 * 1024, 16 * 1024)
        .map_err(|e| format!("更新 Country.mmdb 失败: {e}"))?;
    storage::write_atomic(&dir.join("Country.mmdb"), &mmdb_bytes)?;
    updated.push("Country.mmdb");

    let mut geosite_urls = Vec::new();
    if !settings.geox_url.geosite.trim().is_empty() {
        geosite_urls.push(settings.geox_url.geosite.trim().to_string());
    }
    geosite_urls.push("https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/geosite.dat".into());
    geosite_urls.push("https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geosite.dat".into());

    if let Ok(geosite_bytes) = download_first_valid(&geosite_urls, 32 * 1024 * 1024, 16 * 1024) {
        storage::write_atomic(&dir.join("geosite.dat"), &geosite_bytes)?;
        updated.push("geosite.dat");
    }

    let _ = apply_config_if_running(settings);
    Ok(json!({ "ok": true, "updated": updated }))
}

fn is_mutating_route(route: &str) -> bool {
    matches!(
        route,
        "/core/mode"
            | "/settings/update"
            | "/traffic/alerts/ignore"
            | "/traffic/alerts/unignore"
            | "/traffic/rules/apply"
            | "/proxies/select"
            | "/profiles/activate"
            | "/profiles/import-url"
            | "/profiles/import-local"
            | "/profiles/update-options"
            | "/profiles/update"
            | "/profiles/update-all"
            | "/profiles/save-content"
            | "/profiles/delete"
            | "/overrides/create"
            | "/overrides/toggle"
            | "/overrides/move"
            | "/overrides/save-content"
            | "/overrides/delete"
            | "/sync/lan/pull"
            | "/sync/lan/scan"
            | "/cli/install"
            | "/cli/uninstall"
    )
}

pub fn dispatch(route: &str, body: &str) -> Result<String, String> {
    if is_mutating_route(route) {
        storage::with_config_lock(|| dispatch_inner(route, body))
    } else {
        dispatch_inner(route, body)
    }
}

fn dispatch_inner(route: &str, body: &str) -> Result<String, String> {
    storage::ensure_initialized();
    let payload: Value = if body.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(body).map_err(|e| format!("请求参数 JSON 无效: {e}"))?
    };

    let mut settings = storage::load_settings();

    let result: Value = match route {
        // ---- Core & PacketTunnel Extension ----
        "/status" => {
            #[cfg(feature = "nsh")]
            {
                #[cfg(target_os = "macos")]
                if !crate::cli::is_cli_mode() {
                    mihomo_client::ensure_telemetry_collectors(&settings);
                }
                #[cfg(not(target_os = "macos"))]
                mihomo_client::ensure_telemetry_collectors(&settings);
            }
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/start" => {
            #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
            {
                crate::apple_runtime::start_tunnel(&settings)?;
            }
            #[cfg(feature = "nsh")]
            mihomo_client::ensure_telemetry_collectors(&settings);
            spawn_restore_proxy_selections(settings.clone());
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/stop" => {
            #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
            {
                crate::apple_runtime::stop_tunnel()?;
            }
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/reload" => {
            apply_config_if_running(&settings)?;
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/geo/update" => {
            update_geo_databases(&settings)?
        }
        "/core/mode" => {
            let mode = payload
                .get("mode")
                .and_then(|v| v.as_str())
                .unwrap_or("rule")
                .to_lowercase();
            settings.outbound_mode = mode.clone();
            storage::save_settings(&settings)?;
            if mihomo_client::get_version(&settings).is_some() {
                mihomo_client::patch_json(&settings, "/configs", json!({ "mode": mode }))?;
            }
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }

        // ---- Settings ----
        "/settings/get" => serde_json::to_value(&settings).map_err(|e| e.to_string())?,
        "/settings/update" => {
            let mut merged = serde_json::to_value(&settings).map_err(|e| e.to_string())?;
            if let (Some(dst), Some(src)) = (merged.as_object_mut(), payload.as_object()) {
                for (k, v) in src {
                    dst.insert(k.clone(), v.clone());
                }
            }
            let updated: AppSettings =
                serde_json::from_value(merged).map_err(|e| format!("设置格式无效: {e}"))?;
            storage::save_settings(&updated)?;
            #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
            if payload.get("vpnOnDemand").is_some() {
                crate::apple_runtime::sync_on_demand(updated.vpn_on_demand);
            }
            let needs_full_reload = payload.get("ipv6").is_some()
                || payload.get("controllerPort").is_some()
                || payload.get("controllerSecret").is_some()
                || payload.get("httpPort").is_some()
                || payload.get("socksPort").is_some()
                || payload.get("authentication").is_some()
                || payload.get("findProcessMode").is_some()
                || payload.get("tunExcludedRoutes").is_some()
                || payload.get("dnsOverrideEnabled").is_some()
                || payload.get("dnsOverride").is_some()
                || payload.get("unifiedDelay").is_some()
                || payload.get("snifferEnabled").is_some()
                || payload.get("geoAutoUpdate").is_some()
                || payload.get("geoUpdateInterval").is_some()
                || payload.get("geoxUrl").is_some();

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
                if needs_full_reload {
                    let _ = apply_config_if_running(&updated);
                }
            } else if needs_full_reload {
                #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
                if crate::apple_runtime::is_vpn_running() {
                    let _ = apply_config_if_running(&updated);
                }
            }
            log_store::enforce_limits(updated.log_max_entries, updated.log_max_disk_mb);
            #[cfg(feature = "nsh")]
            {
                #[cfg(target_os = "macos")]
                if !crate::cli::is_cli_mode() {
                    mihomo_client::ensure_telemetry_collectors(&updated);
                }
                #[cfg(not(target_os = "macos"))]
                mihomo_client::ensure_telemetry_collectors(&updated);
            }
            serde_json::to_value(&updated).map_err(|e| e.to_string())?
        }

        // ---- Telemetry & Logs ----
        "/telemetry/snapshot" => {
            serde_json::to_value(mihomo_client::telemetry_snapshot(&settings))
                .map_err(|e| e.to_string())?
        }
        "/logs/clear" => {
            mihomo_client::clear_logs();
            json!({ "ok": true })
        }
        "/logs/stats" => {
            serde_json::to_value(log_store::stats(
                settings.log_max_entries,
                settings.log_max_disk_mb,
            ))
            .map_err(|e| e.to_string())?
        }

        // ---- 1d / 3d / 7d Traffic Consumption Stats & Anomaly Alerts ----
        "/stats/traffic" => {
            let range_days = payload
                .get("rangeDays")
                .and_then(|v| v.as_u64())
                .unwrap_or(1) as u32;
            let raw_group = payload
                .get("groupBy")
                .and_then(|v| v.as_str())
                .unwrap_or("host");
            #[cfg(target_os = "ios")]
            let group_by = if raw_group == "service" { "service" } else { "host" };
            #[cfg(not(target_os = "ios"))]
            let group_by = raw_group;
            let filter = payload
                .get("filter")
                .and_then(|v| v.as_str())
                .unwrap_or("all");
            let sort_by = payload
                .get("sortBy")
                .and_then(|v| v.as_str())
                .unwrap_or("total");
            let descending = payload
                .get("descending")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let query_text = payload
                .get("query")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let report =
                traffic_stats::query(range_days, group_by, filter, sort_by, descending, query_text);
            serde_json::to_value(report).map_err(|e| e.to_string())?
        }
        "/stats/clear" => {
            traffic_stats::clear();
            json!({ "ok": true })
        }
        "/traffic/alerts" => {
            serde_json::to_value(traffic_monitor::list_alerts()).map_err(|e| e.to_string())?
        }
        "/traffic/alerts/dismiss" => {
            let clear_all = payload.get("all").and_then(|v| v.as_bool()).unwrap_or(false);
            let id = payload.get("id").and_then(|v| v.as_str());
            serde_json::to_value(traffic_monitor::dismiss_alert(id, clear_all))
                .map_err(|e| e.to_string())?
        }
        "/traffic/alerts/ignore" => {
            let key = payload
                .get("key")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "缺少忽略目标 key".to_string())?;
            if !settings
                .traffic_monitor
                .ignored_keys
                .iter()
                .any(|k| k.eq_ignore_ascii_case(key))
            {
                settings.traffic_monitor.ignored_keys.push(key.to_string());
                storage::save_settings(&settings)?;
            }
            let alerts = traffic_monitor::remove_alerts_for_key(key);
            json!({
                "ok": true,
                "settings": settings,
                "alerts": alerts.alerts,
                "unreadCount": alerts.unread_count,
            })
        }
        "/traffic/alerts/unignore" => {
            let key = payload
                .get("key")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            settings
                .traffic_monitor
                .ignored_keys
                .retain(|k| !k.eq_ignore_ascii_case(key));
            storage::save_settings(&settings)?;
            json!({
                "ok": true,
                "settings": settings,
            })
        }
        "/traffic/rules/apply" => {
            let rule = payload
                .get("rule")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "分流规则不能为空".to_string())?;
            let alert_id = payload.get("alertId").and_then(|v| v.as_str());
            let (ovr_meta, overrides_list) = config_merge::upsert_traffic_rule_override(rule)?;
            apply_config_if_running(&settings)?;
            let alerts_res = if let Some(aid) = alert_id {
                traffic_monitor::dismiss_alert(Some(aid), false)
            } else {
                traffic_monitor::list_alerts()
            };
            json!({
                "ok": true,
                "rule": rule,
                "override": ovr_meta,
                "overrides": overrides_list,
                "alerts": alerts_res.alerts,
                "unreadCount": alerts_res.unread_count,
            })
        }

        // ---- Proxies & Providers (Live core first, automatic static YAML fallback when stopped) ----
        "/proxies/list" => {
            if let Ok(proxies) = mihomo_client::get_json(&settings, "/proxies", 3) {
                let providers = mihomo_client::get_json(&settings, "/providers/proxies", 3)
                    .unwrap_or_else(|_| json!({ "providers": {} }));
                let mut proxies_val = proxies.get("proxies").cloned().unwrap_or_else(|| json!({}));
                let static_dialer = config_merge::extract_static_dialer_map(&settings);
                if let Some(obj) = proxies_val.as_object_mut() {
                    for (name, node_val) in obj.iter_mut() {
                        if let Some(node_obj) = node_val.as_object_mut() {
                            if let Some(dp) = node_obj
                                .get("dialer-proxy")
                                .and_then(|v| v.as_str())
                                .filter(|s| !s.is_empty())
                                .map(|s| s.to_string())
                            {
                                node_obj.insert("dialerProxy".into(), json!(dp));
                            } else if let Some(dp) = static_dialer.get(name) {
                                node_obj.insert("dialerProxy".into(), json!(dp));
                            }
                        }
                    }
                }
                let mut providers_val = providers
                    .get("providers")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                if let Some(pobj) = providers_val.as_object_mut() {
                    let mut meta_map = storage::load_provider_meta();
                    let mut meta_dirty = false;
                    for (pname, pval) in pobj.iter_mut() {
                        let Some(pmap) = pval.as_object_mut() else {
                            continue;
                        };
                        if let Some(si_obj) = pmap
                            .get("subscriptionInfo")
                            .and_then(|v| v.as_object())
                        {
                            let up = si_obj
                                .get("Upload")
                                .or_else(|| si_obj.get("upload"))
                                .and_then(|v| v.as_u64())
                                .unwrap_or(0);
                            let down = si_obj
                                .get("Download")
                                .or_else(|| si_obj.get("download"))
                                .and_then(|v| v.as_u64())
                                .unwrap_or(0);
                            let total = si_obj
                                .get("Total")
                                .or_else(|| si_obj.get("total"))
                                .and_then(|v| v.as_u64())
                                .unwrap_or(0);
                            let expire = si_obj
                                .get("Expire")
                                .or_else(|| si_obj.get("expire"))
                                .and_then(|v| v.as_u64())
                                .unwrap_or(0);
                            if up > 0 || down > 0 || total > 0 || expire > 0 {
                                let next_si = SubscriptionInfo {
                                    upload: up,
                                    download: down,
                                    total,
                                    expire,
                                };
                                let changed = meta_map
                                    .get(pname)
                                    .and_then(|m| m.subscription_info.as_ref())
                                    .map(|old| {
                                        old.upload != next_si.upload
                                            || old.download != next_si.download
                                            || old.total != next_si.total
                                            || old.expire != next_si.expire
                                    })
                                    .unwrap_or(true);
                                if changed {
                                    meta_map.insert(
                                        pname.clone(),
                                        ProviderSubMeta {
                                            subscription_info: Some(next_si),
                                            updated_at: storage::now_secs(),
                                        },
                                    );
                                    meta_dirty = true;
                                }
                            }
                        } else if let Some(saved) = meta_map.get(pname) {
                            if let Some(ref si) = saved.subscription_info {
                                pmap.insert(
                                    "subscriptionInfo".into(),
                                    json!({
                                        "Upload": si.upload,
                                        "Download": si.download,
                                        "Total": si.total,
                                        "Expire": si.expire,
                                    }),
                                );
                            }
                            if saved.updated_at > 0 && !pmap.contains_key("updatedAtEpoch") {
                                pmap.insert("updatedAtEpoch".into(), json!(saved.updated_at));
                            }
                        }
                    }
                    if meta_dirty {
                        let _ = storage::save_provider_meta(&meta_map);
                    }
                }
                json!({
                    "source": "live",
                    "proxies": proxies_val,
                    "providers": providers_val,
                })
            } else {
                config_merge::parse_static_proxies(&settings)?
            }
        }
        "/proxies/select" => {
            let group = payload
                .get("group")
                .and_then(|v| v.as_str())
                .ok_or("缺少 group")?;
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or("缺少 name")?;
            settings
                .selected_proxies
                .insert(group.to_string(), name.to_string());
            storage::save_settings(&settings)?;
            let path = format!("/proxies/{}", mihomo_client::percent_encode(group));
            let applied_live = mihomo_client::put_json(&settings, &path, json!({ "name": name })).is_ok();
            let closed_connections = if applied_live && settings.auto_close_connections {
                close_connections_for_group(&settings, group)
            } else {
                0
            };
            json!({
                "ok": true,
                "appliedLive": applied_live,
                "closedConnections": closed_connections,
            })
        }
        "/cache/flush-fakeip" => {
            if mihomo_client::get_version(&settings).is_none() {
                return Err("请先启动代理核心后再清理 Fake-IP 缓存".into());
            }
            mihomo_client::post_json(&settings, "/cache/fakeip/flush", json!({}), 8)?
        }
        "/cache/flush-dns" => {
            if mihomo_client::get_version(&settings).is_none() {
                return Err("请先启动代理核心后再清理 DNS 缓存".into());
            }
            mihomo_client::post_json(&settings, "/cache/dns/flush", json!({}), 8)?
        }
        "/proxies/delay" => {
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or("缺少 name")?;
            let timeout = payload
                .get("timeout")
                .and_then(|v| v.as_u64())
                .unwrap_or(5000);
            let test_url = payload
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or(&settings.latency_test_url);
            let path = format!(
                "/proxies/{}/delay?timeout={timeout}&url={}",
                mihomo_client::percent_encode(name),
                mihomo_client::percent_encode(test_url)
            );
            mihomo_client::get_json(&settings, &path, 8)?
        }
        "/proxies/group-delay" => {
            let group = payload
                .get("group")
                .and_then(|v| v.as_str())
                .ok_or("缺少 group")?;
            let timeout = payload
                .get("timeout")
                .and_then(|v| v.as_u64())
                .unwrap_or(5000);
            let test_url = payload
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or(&settings.latency_test_url);
            let path = format!(
                "/group/{}/delay?timeout={timeout}&url={}",
                mihomo_client::percent_encode(group),
                mihomo_client::percent_encode(test_url)
            );
            mihomo_client::get_json(&settings, &path, 12)?
        }
        "/providers/proxies/update" => {
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or("缺少 provider name")?;
            if mihomo_client::get_version(&settings).is_some() {
                let path = format!("/providers/proxies/{}", mihomo_client::percent_encode(name));
                mihomo_client::put_json(&settings, &path, json!({}))?
            } else {
                fetch_provider_direct(&settings, "proxy-providers", name)?
            }
        }

        // ---- Connections ----
        "/connections/list" => mihomo_client::list_tracked_connections(&settings),
        "/connections/close" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let path = format!("/connections/{}", mihomo_client::percent_encode(id));
            mihomo_client::delete_req(&settings, &path)?
        }
        "/connections/close-all" => mihomo_client::delete_req(&settings, "/connections")?,
        "/connections/clear-closed" => {
            mihomo_client::clear_closed_connections();
            json!({ "ok": true })
        }

        // ---- Rules (Live core first, automatic static YAML fallback when stopped) ----
        "/rules/list" => {
            if let Ok(rules) = mihomo_client::get_json(&settings, "/rules", 3) {
                let providers = mihomo_client::get_json(&settings, "/providers/rules", 3)
                    .unwrap_or_else(|_| json!({ "providers": {} }));
                json!({
                    "source": "live",
                    "rules": rules.get("rules").cloned().unwrap_or_else(|| json!([])),
                    "providers": providers.get("providers").cloned().unwrap_or_else(|| json!({})),
                })
            } else {
                config_merge::parse_static_rules(&settings)?
            }
        }
        "/providers/rules/update" => {
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .ok_or("缺少 rule provider name")?;
            if mihomo_client::get_version(&settings).is_some() {
                let path = format!("/providers/rules/{}", mihomo_client::percent_encode(name));
                mihomo_client::put_json(&settings, &path, json!({}))?
            } else {
                fetch_provider_direct(&settings, "rule-providers", name)?
            }
        }

        // ---- Profiles ----
        "/profiles/list" => {
            let list = storage::load_profiles();
            let active_id = config_merge::resolve_active_profile_id(&settings, &list);
            json!({
                "profiles": list,
                "activeProfileId": active_id,
            })
        }
        "/profiles/activate" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let list = storage::load_profiles();
            if !list.iter().any(|p| p.id == id) {
                return Err("配置不存在".into());
            }
            settings.active_profile_id = Some(id.to_string());
            storage::save_settings(&settings)?;
            let _ = apply_config_if_running(&settings);
            json!({
                "activeProfileId": settings.active_profile_id,
                "profiles": list,
            })
        }
        "/profiles/import-url" => {
            let url = payload
                .get("url")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or("请输入有效的订阅链接")?;
            let custom_name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());
            let update_interval_hours = payload
                .get("updateIntervalHours")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as u32;
            let fetch_mode = payload
                .get("fetchMode")
                .and_then(|v| v.as_str())
                .unwrap_or("auto")
                .to_string();
            let user_agent = payload
                .get("userAgent")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let allow_insecure = payload
                .get("allowInsecure")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let (yaml, sub_info, suggested) =
                fetch_remote_profile(&settings, url, &fetch_mode, &user_agent, allow_insecure)?;
            let (node_count, group_count, rule_count) = config_merge::inspect_yaml_counts(&yaml);
            let rule_provider_count = config_merge::inspect_rule_provider_count(&yaml);
            let id = storage::generate_id("sub");
            storage::write_profile_yaml(&id, &yaml)?;

            let name = custom_name
                .map(|s| s.to_string())
                .or(suggested)
                .unwrap_or_else(|| {
                    url.split("://")
                        .nth(1)
                        .and_then(|s| s.split('/').next())
                        .unwrap_or("远程订阅")
                        .to_string()
                });

            let meta = ProfileMeta {
                id: id.clone(),
                name,
                kind: "remote".into(),
                url: Some(url.to_string()),
                updated_at: storage::now_secs(),
                subscription_info: sub_info,
                node_count,
                group_count,
                rule_provider_count,
                rule_count,
                update_interval_hours,
                fetch_mode,
                user_agent,
                allow_insecure,
            };
            let mut list = storage::load_profiles();
            list.push(meta.clone());
            storage::save_profiles(&list)?;
            if settings.active_profile_id.is_none() {
                settings.active_profile_id = Some(id.clone());
                storage::save_settings(&settings)?;
            }
            if profile_affects_runtime(&settings, &id) {
                let _ = apply_config_if_running(&settings);
            }
            let active_id = config_merge::resolve_active_profile_id(&settings, &list);
            json!({ "profile": meta, "profiles": list, "activeProfileId": active_id })
        }
        "/profiles/import-local" => {
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("本地配置");
            let content = payload
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or("配置内容不能为空")?;
            let (node_count, group_count, rule_count) = config_merge::validate_yaml(content)?;
            let rule_provider_count = config_merge::inspect_rule_provider_count(content);
            let id = storage::generate_id("local");
            storage::write_profile_yaml(&id, content)?;
            let meta = ProfileMeta {
                id: id.clone(),
                name: name.to_string(),
                kind: "local".into(),
                url: None,
                updated_at: storage::now_secs(),
                subscription_info: None,
                node_count,
                group_count,
                rule_provider_count,
                rule_count,
                update_interval_hours: 0,
                fetch_mode: "auto".into(),
                user_agent: String::new(),
                allow_insecure: false,
            };
            let mut list = storage::load_profiles();
            list.push(meta.clone());
            storage::save_profiles(&list)?;
            if settings.active_profile_id.is_none() {
                settings.active_profile_id = Some(id.clone());
                storage::save_settings(&settings)?;
            }
            if profile_affects_runtime(&settings, &id) {
                let _ = apply_config_if_running(&settings);
            }
            let active_id = config_merge::resolve_active_profile_id(&settings, &list);
            json!({ "profile": meta, "profiles": list, "activeProfileId": active_id })
        }
        "/profiles/update-options" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = storage::load_profiles();
            let item = list.iter_mut().find(|p| p.id == id).ok_or("配置不存在")?;
            if let Some(name) = payload.get("name").and_then(|v| v.as_str()).map(str::trim) {
                if !name.is_empty() {
                    item.name = name.to_string();
                }
            }
            if let Some(url) = payload.get("url").and_then(|v| v.as_str()).map(str::trim) {
                if !url.is_empty() && item.kind == "remote" {
                    item.url = Some(url.to_string());
                }
            }
            if let Some(hours) = payload.get("updateIntervalHours").and_then(|v| v.as_u64()) {
                item.update_interval_hours = hours as u32;
            }
            if let Some(fm) = payload.get("fetchMode").and_then(|v| v.as_str()) {
                item.fetch_mode = match fm {
                    "direct" | "proxy" => fm.to_string(),
                    _ => "auto".to_string(),
                };
            }
            if let Some(ua) = payload.get("userAgent").and_then(|v| v.as_str()) {
                item.user_agent = ua.trim().to_string();
            }
            if let Some(ins) = payload.get("allowInsecure").and_then(|v| v.as_bool()) {
                item.allow_insecure = ins;
            }
            storage::save_profiles(&list)?;
            json!({ "ok": true, "profiles": list })
        }
        "/profiles/update" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = storage::load_profiles();
            let item = list.iter_mut().find(|p| p.id == id).ok_or("配置不存在")?;
            let url = item.url.clone().ok_or("本地配置不支持远程更新")?;
            let (yaml, sub_info, suggested) = fetch_remote_profile(
                &settings,
                &url,
                &item.fetch_mode,
                &item.user_agent,
                item.allow_insecure,
            )?;
            if let Some(clean_name) = suggested {
                if item.name.contains('%') || item.name.starts_with("UTF-8''") || item.name.starts_with("utf-8''") {
                    item.name = clean_name;
                }
            }
            let (n, g, r) = config_merge::inspect_yaml_counts(&yaml);
            let rp = config_merge::inspect_rule_provider_count(&yaml);
            storage::write_profile_yaml(id, &yaml)?;
            item.updated_at = storage::now_secs();
            item.subscription_info = sub_info;
            item.node_count = n;
            item.group_count = g;
            item.rule_provider_count = rp;
            item.rule_count = r;
            storage::save_profiles(&list)?;
            if profile_affects_runtime(&settings, id) {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "profiles": list })
        }
        "/profiles/update-all" => {
            let mut list = storage::load_profiles();
            let mut updated_count = 0usize;
            let mut failed: Vec<String> = Vec::new();
            let mut reload_needed = false;
            for item in &mut list {
                if item.kind != "remote" {
                    continue;
                }
                let Some(url) = item.url.clone() else { continue };
                match fetch_remote_profile(
                    &settings,
                    &url,
                    &item.fetch_mode,
                    &item.user_agent,
                    item.allow_insecure,
                ) {
                    Ok((yaml, sub_info, suggested)) => {
                        if let Some(clean_name) = suggested {
                            if item.name.contains('%')
                                || item.name.starts_with("UTF-8''")
                                || item.name.starts_with("utf-8''")
                            {
                                item.name = clean_name;
                            }
                        }
                        let (n, g, r) = config_merge::inspect_yaml_counts(&yaml);
                        let rp = config_merge::inspect_rule_provider_count(&yaml);
                        if storage::write_profile_yaml(&item.id, &yaml).is_ok() {
                            item.updated_at = storage::now_secs();
                            item.subscription_info = sub_info;
                            item.node_count = n;
                            item.group_count = g;
                            item.rule_provider_count = rp;
                            item.rule_count = r;
                            updated_count += 1;
                            if profile_affects_runtime(&settings, &item.id) {
                                reload_needed = true;
                            }
                        } else {
                            failed.push(item.name.clone());
                        }
                    }
                    Err(_) => failed.push(item.name.clone()),
                }
            }
            storage::save_profiles(&list)?;
            if reload_needed {
                let _ = apply_config_if_running(&settings);
            }
            json!({
                "ok": true,
                "updatedCount": updated_count,
                "failedCount": failed.len(),
                "failedNames": failed,
                "profiles": list,
            })
        }
        "/profiles/get-content" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let content = storage::read_profile_yaml(id)?;
            json!({ "id": id, "content": content })
        }
        "/profiles/save-content" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let content = payload
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or("缺少 content")?;
            let (n, g, r) = config_merge::validate_yaml(content)?;
            let rp = config_merge::inspect_rule_provider_count(content);
            storage::write_profile_yaml(id, content)?;
            let mut list = storage::load_profiles();
            if let Some(p) = list.iter_mut().find(|p| p.id == id) {
                p.updated_at = storage::now_secs();
                p.node_count = n;
                p.group_count = g;
                p.rule_provider_count = rp;
                p.rule_count = r;
            }
            storage::save_profiles(&list)?;
            if profile_affects_runtime(&settings, id) {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "ok": true, "profiles": list })
        }
        "/profiles/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let was_active = profile_affects_runtime(&settings, id);
            let mut list = storage::load_profiles();
            list.retain(|p| p.id != id);
            storage::remove_file_if_exists(&storage::profile_yaml_path(id));
            storage::save_profiles(&list)?;

            if settings.active_profile_id.as_deref() == Some(id) {
                settings.active_profile_id = list.first().map(|p| p.id.clone());
                storage::save_settings(&settings)?;
            }
            if was_active {
                let _ = apply_config_if_running(&settings);
            }
            let active_id = config_merge::resolve_active_profile_id(&settings, &list);
            json!({ "profiles": list, "activeProfileId": active_id })
        }

        "/profiles/preview-merged" => {
            let preview = config_merge::render_runtime_config(&settings)?;
            serde_json::to_value(preview).map_err(|e| e.to_string())?
        }

        // ---- Overrides (Stash 风格覆写) ----
        "/overrides/list" => {
            let list = storage::load_overrides();
            json!({ "overrides": list })
        }
        "/overrides/create" => {
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or("请输入覆写名称")?;
            let description = payload
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let content = payload
                .get("content")
                .and_then(|v| v.as_str())
                .unwrap_or("prepend-rules:\n  - DOMAIN-SUFFIX,example.com,PROXY\n");
            let _ = config_merge::validate_yaml(content)?;
            let id = storage::generate_id("ovr");
            storage::write_override_yaml(&id, content)?;
            let mut list = storage::load_overrides();
            let next_order = list.iter().map(|o| o.order).max().unwrap_or(-1) + 1;
            let meta = OverrideMeta {
                id,
                name: name.to_string(),
                description,
                enabled: true,
                order: next_order,
                updated_at: storage::now_secs(),
            };
            list.push(meta.clone());
            storage::save_overrides(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "override": meta, "overrides": list })
        }
        "/overrides/toggle" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("缺少 enabled")?;
            let mut list = storage::load_overrides();
            if let Some(o) = list.iter_mut().find(|o| o.id == id) {
                o.enabled = enabled;
                o.updated_at = storage::now_secs();
            }
            storage::save_overrides(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "overrides": list })
        }
        "/overrides/move" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let dir = payload.get("direction").and_then(|v| v.as_str()).unwrap_or("up");
            let mut list = storage::load_overrides();
            if let Some(idx) = list.iter().position(|o| o.id == id) {
                let target = if dir == "up" && idx > 0 {
                    Some(idx - 1)
                } else if dir == "down" && idx + 1 < list.len() {
                    Some(idx + 1)
                } else {
                    None
                };
                if let Some(t) = target {
                    list.swap(idx, t);
                    for (i, item) in list.iter_mut().enumerate() {
                        item.order = i as i32;
                    }
                    storage::save_overrides(&list)?;
                    let _ = apply_config_if_running(&settings);
                }
            }
            json!({ "overrides": list })
        }
        "/overrides/get-content" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let content = storage::read_override_yaml(id)?;
            json!({ "id": id, "content": content })
        }
        "/overrides/save-content" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let content = payload
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or("缺少 content")?;
            let new_name = match payload.get("name").and_then(|v| v.as_str()) {
                Some(raw) => {
                    let trimmed = raw.trim();
                    if trimmed.is_empty() {
                        return Err("请输入补丁名称".into());
                    }
                    Some(trimmed.to_string())
                }
                None => None,
            };
            let new_desc = payload
                .get("description")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string());
            let _ = config_merge::validate_yaml(content)?;
            storage::write_override_yaml(id, content)?;
            let mut list = storage::load_overrides();
            if let Some(o) = list.iter_mut().find(|o| o.id == id) {
                if let Some(name) = new_name {
                    o.name = name;
                }
                if let Some(desc) = new_desc {
                    o.description = desc;
                }
                o.updated_at = storage::now_secs();
            }
            storage::save_overrides(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "ok": true, "overrides": list })
        }
        "/overrides/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = storage::load_overrides();
            list.retain(|o| o.id != id);
            storage::remove_file_if_exists(&storage::override_yaml_path(id));
            storage::save_overrides(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "overrides": list })
        }

        // ---- Network Toolbox ----
        "/toolbox/ip" => toolbox::check_ip(&settings),
        "/toolbox/dns" => {
            let domain = payload
                .get("domain")
                .and_then(|v| v.as_str())
                .filter(|s| !s.trim().is_empty())
                .ok_or("请输入要查询的域名")?;
            let rtype = payload.get("type").and_then(|v| v.as_str()).unwrap_or("A");
            toolbox::dns_query(&settings, domain, rtype)?
        }
        "/toolbox/probe" => {
            let use_proxy = payload
                .get("useProxy")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let items = toolbox::probe_sites(&settings, use_proxy);
            json!({ "items": items })
        }

        // ---- LAN QR Sync (macOS -> iOS) ----
        "/sync/lan/start" => {
            let include_profiles = payload.get("includeProfiles").and_then(|v| v.as_bool()).unwrap_or(true);
            let include_overrides = payload.get("includeOverrides").and_then(|v| v.as_bool()).unwrap_or(true);
            let include_settings = payload.get("includeSettings").and_then(|v| v.as_bool()).unwrap_or(true);
            let info = lan_sync::start_session(include_profiles, include_overrides, include_settings)?;
            serde_json::to_value(info).map_err(|e| e.to_string())?
        }
        "/sync/lan/status" => {
            serde_json::to_value(lan_sync::session_status()).map_err(|e| e.to_string())?
        }
        "/sync/lan/stop" => {
            serde_json::to_value(lan_sync::stop_session()).map_err(|e| e.to_string())?
        }
        "/sync/lan/pull" => {
            let url = payload
                .get("url")
                .and_then(|v| v.as_str())
                .ok_or("缺少同步链接 url")?;
            let res = lan_sync::pull_from_url(url)?;
            let updated_settings = storage::load_settings();
            let _ = apply_config_if_running(&updated_settings);
            serde_json::to_value(res).map_err(|e| e.to_string())?
        }
        "/sync/lan/scan" => {
            #[cfg(all(feature = "nsh", target_os = "ios"))]
            {
                let scanned_url = crate::apple_runtime::scan_qr_code()?;
                let res = lan_sync::pull_from_url(&scanned_url)?;
                let updated_settings = storage::load_settings();
                let _ = apply_config_if_running(&updated_settings);
                serde_json::to_value(res).map_err(|e| e.to_string())?
            }
            #[cfg(not(all(feature = "nsh", target_os = "ios")))]
            {
                return Err("相机扫码仅在 iOS 设备上可用".into());
            }
        }

        // ---- System Diagnostics & Folder Shortcuts ----
        "/system/open-dir" => {
            let kind = payload.get("kind").and_then(|v| v.as_str()).unwrap_or("config");
            let dir = match kind {
                "logs" => storage::data_dir().join("logs"),
                _ => storage::data_dir(),
            };
            let _ = std::fs::create_dir_all(&dir);
            let path_str = dir.to_string_lossy().to_string();
            #[cfg(all(feature = "nsh", target_os = "macos"))]
            {
                crate::apple_runtime::open_local_path(&path_str)?;
                json!({ "ok": true, "path": path_str })
            }
            #[cfg(not(all(feature = "nsh", target_os = "macos")))]
            {
                json!({ "ok": false, "path": path_str })
            }
        }
        "/system/diagnostic-report" => {
            let report = build_diagnostic_report(&settings);
            json!({ "ok": true, "report": report })
        }

        // ---- macOS Standalone CLI Install / Uninstall (Zero Residue) ----
        "/cli/status" => {
            serde_json::to_value(cli_install::status()).map_err(|e| e.to_string())?
        }
        "/cli/install" => {
            let st = cli_install::install()?;
            serde_json::to_value(st).map_err(|e| e.to_string())?
        }
        "/cli/uninstall" => {
            let st = cli_install::uninstall()?;
            serde_json::to_value(st).map_err(|e| e.to_string())?
        }

        _ => return Err(format!("未知原生路由: {route}")),
    };

    serde_json::to_string(&result).map_err(|e| e.to_string())
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

pub fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| input.to_string())
}

fn decode_base64_utf8(input: &str) -> Option<String> {
    let cleaned: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    let mut out = Vec::with_capacity(cleaned.len() * 3 / 4);
    let val = |b: u8| -> Option<u8> {
        match b {
            b'A'..=b'Z' => Some(b - b'A'),
            b'a'..=b'z' => Some(b - b'a' + 26),
            b'0'..=b'9' => Some(b - b'0' + 52),
            b'+' | b'-' => Some(62),
            b'/' | b'_' => Some(63),
            _ => None,
        }
    };
    let mut i = 0;
    while i < cleaned.len() {
        let a = val(cleaned[i])?;
        let b = if i + 1 < cleaned.len() { val(cleaned[i + 1])? } else { break };
        out.push((a << 2) | (b >> 4));
        if i + 2 < cleaned.len() && cleaned[i + 2] != b'=' {
            let c = val(cleaned[i + 2])?;
            out.push((b << 4) | (c >> 2));
            if i + 3 < cleaned.len() && cleaned[i + 3] != b'=' {
                let d = val(cleaned[i + 3])?;
                out.push((c << 6) | d);
            }
        }
        i += 4;
    }
    String::from_utf8(out).ok()
}

fn parse_content_disposition_name(cd: &str) -> Option<String> {
    let mut filename_star: Option<String> = None;
    let mut filename_plain: Option<String> = None;
    for part in cd.split(';') {
        let trimmed = part.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("filename*=") {
            let raw = trimmed[10..].trim().trim_matches('"');
            let value = if let Some(idx) = raw.find("''") {
                &raw[idx + 2..]
            } else {
                raw
            };
            let decoded = percent_decode(value).trim().to_string();
            if !decoded.is_empty() {
                filename_star = Some(decoded);
            }
        } else if lower.starts_with("filename=") {
            let raw = trimmed[9..].trim().trim_matches('"');
            let decoded = percent_decode(raw).trim().to_string();
            if !decoded.is_empty() {
                filename_plain = Some(decoded);
            }
        }
    }
    let name = filename_star.or(filename_plain)?;
    let stripped = name
        .strip_suffix(".yaml")
        .or_else(|| name.strip_suffix(".yml"))
        .unwrap_or(&name)
        .trim()
        .to_string();
    if stripped.is_empty() { None } else { Some(stripped) }
}

fn extract_profile_name(resp: &ureq::Response) -> Option<String> {
    if let Some(pt) = resp.header("profile-title") {
        let trimmed = pt.trim();
        if let Some(b64) = trimmed
            .strip_prefix("base64:")
            .or_else(|| trimmed.strip_prefix("BASE64:"))
        {
            if let Some(decoded) = decode_base64_utf8(b64) {
                let clean = decoded.trim().to_string();
                if !clean.is_empty() {
                    return Some(clean);
                }
            }
        } else if !trimmed.is_empty() {
            return Some(percent_decode(trimmed));
        }
    }
    resp.header("content-disposition")
        .and_then(parse_content_disposition_name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_rfc5987_utf8_content_disposition() {
        let name = parse_content_disposition_name(
            "attachment;filename*=UTF-8''%E7%8B%97%E7%8B%97%E5%8A%A0%E9%80%9F.com",
        );
        assert_eq!(name.as_deref(), Some("狗狗加速.com"));
    }

    #[test]
    fn decodes_plain_percent_and_strips_yaml_ext() {
        let name = parse_content_disposition_name(
            r#"attachment; filename="%E6%B5%8B%E8%AF%95%E8%AE%A2%E9%98%85.yaml""#,
        );
        assert_eq!(name.as_deref(), Some("测试订阅"));
    }

    #[test]
    fn decodes_base64_profile_title() {
        assert_eq!(
            decode_base64_utf8("54uX54uX5Yqg6YCf").as_deref(),
            Some("狗狗加速")
        );
    }
}
