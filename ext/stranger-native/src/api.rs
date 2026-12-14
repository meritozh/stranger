use crate::{
    config_merge, custom_bases, custom_groups, custom_nodes, custom_providers,
    custom_rule_providers, custom_rules, log_store, mihomo_client, models::*, storage, toolbox,
    traffic_stats,
};
use serde_json::{json, Value};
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

    #[cfg(any(target_os = "macos", target_os = "ios"))]
    let (tunnel_running, vpn_status) = {
        (
            crate::apple_runtime::is_vpn_running(),
            crate::apple_runtime::vpn_status_label().to_string(),
        )
    };

    #[cfg(not(any(target_os = "macos", target_os = "ios")))]
    let (tunnel_running, vpn_status) = (false, "unsupported".to_string());

    let running = if settings.controller_mode == "remote" {
        controller_reachable
    } else {
        tunnel_running || controller_reachable
    };

    let mode = mihomo_client::get_json(settings, "/configs", 2)
        .ok()
        .and_then(|v| v.get("mode").and_then(|m| m.as_str()).map(|s| s.to_lowercase()))
        .unwrap_or_else(|| settings.outbound_mode.clone());

    CoreStatus {
        running,
        controller_reachable,
        core_version: version,
        platform: current_platform().into(),
        tun_enabled: settings.tun_enabled,
        vpn_on_demand: settings.vpn_on_demand,
        controller_url: settings.controller_base_url(),
        controller_mode: settings.controller_mode.clone(),
        mode,
        vpn_status,
        data_dir: storage::data_dir().to_string_lossy().to_string(),
        last_error: None,
    }
}

fn fetch_remote_profile(url: &str) -> Result<(String, Option<SubscriptionInfo>, Option<String>), String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(10))
        .timeout_read(Duration::from_secs(20))
        .build();
    let resp = agent
        .get(url)
        .set("User-Agent", "mihomo/1.19.34")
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
    let bases = custom_bases::load_bases();
    let resolved = config_merge::resolve_merge_plan_with_bases(settings, &profiles, &bases);
    if resolved.general_source.as_deref() == Some(profile_id)
        || resolved.proxies_sources.iter().any(|id| id == profile_id)
        || resolved.groups_sources.iter().any(|id| id == profile_id)
        || resolved
            .rule_providers_sources
            .iter()
            .any(|id| id == profile_id)
        || resolved.rules_sources.iter().any(|id| id == profile_id)
    {
        return true;
    }
    custom_providers::load_providers().into_iter().any(|p| {
        p.enabled && p.profile_id.as_deref().map(str::trim) == Some(profile_id)
    })
}

fn base_affects_runtime(settings: &AppSettings, base_id: &str) -> bool {
    let profiles = storage::load_profiles();
    let bases = custom_bases::load_bases();
    let resolved = config_merge::resolve_merge_plan_with_bases(settings, &profiles, &bases);
    resolved.general_source.as_deref() == Some(base_id)
}

fn build_merge_plan_response(settings: &AppSettings) -> Value {
    let profiles = storage::load_profiles();
    let bases = custom_bases::load_bases();
    let resolved = config_merge::resolve_merge_plan_with_bases(settings, &profiles, &bases);
    let preview = config_merge::render_runtime_config(settings).ok();
    json!({
        "plan": settings.merge_plan,
        "resolved": resolved,
        "summary": {
            "nodeCount": preview.as_ref().map(|p| p.node_count).unwrap_or(0),
            "groupCount": preview.as_ref().map(|p| p.group_count).unwrap_or(0),
            "ruleProviderCount": preview.as_ref().map(|p| p.rule_provider_count).unwrap_or(0),
            "ruleCount": preview.as_ref().map(|p| p.rule_count).unwrap_or(0),
            "appliedOverrides": preview.map(|p| p.applied_overrides).unwrap_or_default(),
        }
    })
}

fn apply_config_if_running(settings: &AppSettings) -> Result<(), String> {
    let _ = config_merge::write_runtime_config(settings)?;
    if settings.controller_mode == "local" {
        let reachable = mihomo_client::get_version(settings).is_some();
        if reachable {
            let cfg_path = storage::runtime_config_path().to_string_lossy().to_string();
            let _ = mihomo_client::reload_config_file(settings, &cfg_path);
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        let tunnel_running = if crate::apple_runtime::is_vpn_running() {
            let _ = crate::apple_runtime::send_reload_message();
            true
        } else {
            false
        };
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        let tunnel_running = false;

        if reachable || tunnel_running {
            spawn_restore_proxy_selections(settings.clone());
        }
    }
    Ok(())
}

pub fn dispatch(route: &str, body: &str) -> Result<String, String> {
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
            mihomo_client::ensure_telemetry_collectors(&settings);
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/start" => {
            if settings.controller_mode == "remote" {
                mihomo_client::ensure_telemetry_collectors(&settings);
                let _ = mihomo_client::get_version(&settings)
                    .ok_or_else(|| format!("无法连接到远程控制器 {}", settings.controller_base_url()))?;
            } else {
                #[cfg(any(target_os = "macos", target_os = "ios"))]
                {
                    crate::apple_runtime::start_tunnel(&settings)?;
                }
                mihomo_client::ensure_telemetry_collectors(&settings);
                spawn_restore_proxy_selections(settings.clone());
            }
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/stop" => {
            if settings.controller_mode == "local" {
                #[cfg(any(target_os = "macos", target_os = "ios"))]
                {
                    crate::apple_runtime::stop_tunnel()?;
                }
            }
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/reload" => {
            apply_config_if_running(&settings)?;
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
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
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if payload.get("vpnOnDemand").is_some() {
                crate::apple_runtime::sync_on_demand(updated.vpn_on_demand);
            }
            let needs_full_reload = payload.get("ipv6").is_some()
                || payload.get("controllerPort").is_some()
                || payload.get("controllerSecret").is_some()
                || payload.get("dnsOverrideEnabled").is_some()
                || payload.get("dnsOverride").is_some()
                || payload.get("unifiedDelay").is_some();

            if mihomo_client::get_version(&updated).is_some() {
                let _ = mihomo_client::patch_json(
                    &updated,
                    "/configs",
                    json!({
                        "mixed-port": updated.mixed_port,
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
            } else if needs_full_reload && updated.controller_mode == "local" {
                #[cfg(any(target_os = "macos", target_os = "ios"))]
                if crate::apple_runtime::is_vpn_running() {
                    let _ = apply_config_if_running(&updated);
                }
            }
            log_store::enforce_limits(updated.log_max_entries, updated.log_max_disk_mb);
            mihomo_client::ensure_telemetry_collectors(&updated);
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

        // ---- 1d / 3d / 7d Traffic Consumption Stats ----
        "/stats/traffic" => {
            let range_days = payload
                .get("rangeDays")
                .and_then(|v| v.as_u64())
                .unwrap_or(1) as u32;
            #[cfg(target_os = "ios")]
            let group_by = "host";
            #[cfg(not(target_os = "ios"))]
            let group_by = payload
                .get("groupBy")
                .and_then(|v| v.as_str())
                .unwrap_or("host");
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
            let report = traffic_stats::query(range_days, group_by, sort_by, descending, query_text);
            serde_json::to_value(report).map_err(|e| e.to_string())?
        }
        "/stats/clear" => {
            traffic_stats::clear();
            json!({ "ok": true })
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
                json!({
                    "source": "live",
                    "proxies": proxies_val,
                    "providers": providers.get("providers").cloned().unwrap_or_else(|| json!({})),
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
            json!({ "ok": true, "appliedLive": applied_live })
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
            let path = format!("/providers/proxies/{}", mihomo_client::percent_encode(name));
            mihomo_client::put_json(&settings, &path, json!({}))?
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
            let path = format!("/providers/rules/{}", mihomo_client::percent_encode(name));
            mihomo_client::put_json(&settings, &path, json!({}))?
        }

        // ---- Profiles ----
        "/profiles/list" => {
            let list = storage::load_profiles();
            json!({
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

            let (yaml, sub_info, suggested) = fetch_remote_profile(url)?;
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
            };
            let mut list = storage::load_profiles();
            list.push(meta.clone());
            storage::save_profiles(&list)?;
            if profile_affects_runtime(&settings, &id) {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "profile": meta, "profiles": list })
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
            };
            let mut list = storage::load_profiles();
            list.push(meta.clone());
            storage::save_profiles(&list)?;
            if profile_affects_runtime(&settings, &id) {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "profile": meta, "profiles": list })
        }
        "/profiles/update" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = storage::load_profiles();
            let item = list.iter_mut().find(|p| p.id == id).ok_or("配置不存在")?;
            let url = item.url.clone().ok_or("本地配置不支持远程更新")?;
            let (yaml, sub_info, suggested) = fetch_remote_profile(&url)?;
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
            let was_affecting = profile_affects_runtime(&settings, id);
            let mut list = storage::load_profiles();
            list.retain(|p| p.id != id);
            storage::remove_file_if_exists(&storage::profile_yaml_path(id));
            storage::save_profiles(&list)?;

            let mut plan_changed = false;
            if settings.merge_plan.general_source.as_deref() == Some(id) {
                settings.merge_plan.general_source = None;
                plan_changed = true;
            }
            if let Some(ref mut src) = settings.merge_plan.proxies_sources {
                let before = src.len();
                src.retain(|s| s != id);
                if src.len() != before {
                    plan_changed = true;
                }
            }
            if let Some(ref mut src) = settings.merge_plan.groups_sources {
                let before = src.len();
                src.retain(|s| s != id);
                if src.len() != before {
                    plan_changed = true;
                }
            }
            if let Some(ref mut src) = settings.merge_plan.rule_providers_sources {
                let before = src.len();
                src.retain(|s| s != id);
                if src.len() != before {
                    plan_changed = true;
                }
            }
            if let Some(ref mut src) = settings.merge_plan.rules_sources {
                let before = src.len();
                src.retain(|s| s != id);
                if src.len() != before {
                    plan_changed = true;
                }
            }
            if plan_changed {
                storage::save_settings(&settings)?;
            }
            if was_affecting || plan_changed {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "profiles": list })
        }

        // ---- Standalone Custom Base Configs (Base Section) ----
        "/custom-bases/list" => {
            json!({ "bases": custom_bases::load_bases() })
        }
        "/custom-bases/create" => {
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("自定义 Base");
            let description = payload
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let content = payload
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or("Base 配置内容不能为空")?;
            let _ = config_merge::validate_yaml(content)?;
            let id = storage::generate_id("base");
            custom_bases::write_base_yaml(&id, content)?;
            let meta = custom_bases::CustomBaseMeta {
                id: id.clone(),
                name: name.to_string(),
                description,
                updated_at: storage::now_secs(),
            };
            let mut list = custom_bases::load_bases();
            list.push(meta.clone());
            custom_bases::save_bases(&list)?;
            json!({ "base": meta, "bases": list })
        }
        "/custom-bases/get-content" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let content = custom_bases::read_base_yaml(id)?;
            json!({ "id": id, "content": content })
        }
        "/custom-bases/save-content" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let content = payload
                .get("content")
                .and_then(|v| v.as_str())
                .ok_or("缺少 content")?;
            let _ = config_merge::validate_yaml(content)?;
            custom_bases::write_base_yaml(id, content)?;
            let mut list = custom_bases::load_bases();
            if let Some(b) = list.iter_mut().find(|b| b.id == id) {
                b.updated_at = storage::now_secs();
            }
            custom_bases::save_bases(&list)?;
            if base_affects_runtime(&settings, id) {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "ok": true, "bases": list })
        }
        "/custom-bases/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let was_affecting = base_affects_runtime(&settings, id);
            let mut list = custom_bases::load_bases();
            list.retain(|b| b.id != id);
            storage::remove_file_if_exists(&custom_bases::base_yaml_path(id));
            custom_bases::save_bases(&list)?;

            let mut plan_changed = false;
            if settings.merge_plan.general_source.as_deref() == Some(id) {
                settings.merge_plan.general_source = None;
                storage::save_settings(&settings)?;
                plan_changed = true;
            }
            if was_affecting || plan_changed {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "bases": list })
        }

        // ---- Custom User Nodes (Multi-Source Proxy Pool) ----
        "/custom-nodes/list" => {
            json!({ "nodes": custom_nodes::load_nodes() })
        }
        "/custom-nodes/import-uri" => {
            let text = payload
                .get("uri")
                .and_then(|v| v.as_str())
                .ok_or("请输入节点链接")?;
            let mut list = custom_nodes::load_nodes();
            let mut added = Vec::new();
            let mut errors = Vec::new();
            for line in text.lines() {
                let t = line.trim();
                if t.is_empty() || t.starts_with('#') {
                    continue;
                }
                match custom_nodes::parse_proxy_uri(t) {
                    Ok(node) => {
                        added.push(node.clone());
                        list.push(node);
                    }
                    Err(e) => errors.push(e),
                }
            }
            if added.is_empty() {
                return Err(errors
                    .first()
                    .cloned()
                    .unwrap_or_else(|| "未能解析任何有效节点链接".into()));
            }
            custom_nodes::save_nodes(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "added": added.len(), "nodes": list })
        }
        "/custom-nodes/toggle" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("缺少 enabled")?;
            let mut list = custom_nodes::load_nodes();
            if let Some(n) = list.iter_mut().find(|n| n.id == id) {
                n.enabled = enabled;
            }
            custom_nodes::save_nodes(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "nodes": list })
        }
        "/custom-nodes/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = custom_nodes::load_nodes();
            list.retain(|n| n.id != id);
            custom_nodes::save_nodes(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "nodes": list })
        }

        // ---- Visual Custom Routing Rules ----
        "/custom-rules/list" => {
            json!({ "rules": custom_rules::load_rules() })
        }
        "/custom-rules/create" | "/custom-rules/save" => {
            let id = payload
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let rule_type = payload
                .get("ruleType")
                .and_then(|v| v.as_str())
                .unwrap_or("DOMAIN-SUFFIX")
                .trim()
                .to_ascii_uppercase();
            #[cfg(target_os = "ios")]
            if config_merge::is_process_rule_type(&rule_type) {
                return Err("iOS 沙盒不支持按进程分流规则，请改用域名或 IP 规则".into());
            }
            let r_payload = if rule_type == "MATCH" {
                ""
            } else {
                payload
                    .get("payload")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .ok_or({
                        #[cfg(target_os = "ios")]
                        { "请输入匹配内容（域名 / IP / 规则集）" }
                        #[cfg(not(target_os = "ios"))]
                        { "请输入匹配内容（域名 / 进程名 / IP / 规则集）" }
                    })?
            };
            let target = payload
                .get("target")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or("请选择出站目标（直连 / 拦截 / 策略组 / 具体节点）")?;
            let no_resolve = payload
                .get("noResolve")
                .and_then(|v| v.as_bool())
                .or_else(|| {
                    if matches!(rule_type.as_str(), "IP-CIDR" | "IP-CIDR6") {
                        Some(true)
                    } else {
                        Some(false)
                    }
                });
            let note = payload
                .get("note")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();

            let mut list = custom_rules::load_rules();
            let saved = if !id.is_empty() {
                if let Some(existing) = list.iter_mut().find(|r| r.id == id) {
                    existing.rule_type = rule_type;
                    existing.payload = r_payload.to_string();
                    existing.target = target.to_string();
                    existing.no_resolve = no_resolve;
                    existing.note = note;
                    existing.updated_at = storage::now_secs();
                    existing.clone()
                } else {
                    let order = list.len() as i32;
                    let item = custom_rules::CustomRule {
                        id,
                        enabled: true,
                        order,
                        rule_type,
                        payload: r_payload.to_string(),
                        target: target.to_string(),
                        no_resolve,
                        note,
                        updated_at: storage::now_secs(),
                    };
                    list.push(item.clone());
                    item
                }
            } else {
                for r in &mut list {
                    r.order += 1;
                }
                let item = custom_rules::CustomRule {
                    id: storage::generate_id("rule"),
                    enabled: true,
                    order: 0,
                    rule_type,
                    payload: r_payload.to_string(),
                    target: target.to_string(),
                    no_resolve,
                    note,
                    updated_at: storage::now_secs(),
                };
                list.insert(0, item.clone());
                item
            };
            custom_rules::save_rules(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "rule": saved, "rules": list })
        }
        "/custom-rules/import-yaml" => {
            let yaml = payload
                .get("yaml")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let mode = payload
                .get("mode")
                .and_then(|v| v.as_str())
                .unwrap_or("append")
                .trim()
                .to_ascii_lowercase();
            let parsed = custom_rules::parse_rules_yaml(yaml)?;
            let added = parsed.len();
            let mut list = if mode == "replace" {
                parsed
            } else {
                let mut existing = custom_rules::load_rules();
                existing.extend(parsed);
                existing
            };
            for (i, r) in list.iter_mut().enumerate() {
                r.order = i as i32;
            }
            custom_rules::save_rules(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "rules": list, "added": added })
        }
        "/custom-rules/toggle" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("缺少 enabled")?;
            let mut list = custom_rules::load_rules();
            if let Some(r) = list.iter_mut().find(|r| r.id == id) {
                r.enabled = enabled;
                r.updated_at = storage::now_secs();
            }
            custom_rules::save_rules(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "rules": list })
        }
        "/custom-rules/move" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let dir = payload.get("direction").and_then(|v| v.as_str()).unwrap_or("up");
            let mut list = custom_rules::load_rules();
            if let Some(idx) = list.iter().position(|r| r.id == id) {
                let target = if dir == "up" && idx > 0 {
                    Some(idx - 1)
                } else if dir == "down" && idx + 1 < list.len() {
                    Some(idx + 1)
                } else {
                    None
                };
                if let Some(t) = target {
                    list.swap(idx, t);
                    for (i, r) in list.iter_mut().enumerate() {
                        r.order = i as i32;
                    }
                    custom_rules::save_rules(&list)?;
                    let _ = apply_config_if_running(&settings);
                }
            }
            json!({ "rules": list })
        }
        "/custom-rules/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = custom_rules::load_rules();
            list.retain(|r| r.id != id);
            for (i, r) in list.iter_mut().enumerate() {
                r.order = i as i32;
            }
            custom_rules::save_rules(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "rules": list })
        }

        // ---- Custom Proxy Groups (Self-Assembled mihomo proxy-groups) ----
        "/custom-groups/list" => {
            json!({ "groups": custom_groups::load_groups() })
        }
        "/custom-groups/save" => {
            let mut group: custom_groups::CustomProxyGroup =
                serde_json::from_value(payload).map_err(|e| format!("策略组参数无效: {e}"))?;
            group.name = group.name.trim().to_string();
            group.group_type = group.group_type.trim().to_ascii_lowercase();
            if group.group_type.is_empty() {
                group.group_type = "select".into();
            }
            group.member_mode = group.member_mode.trim().to_string();
            if group.member_mode.is_empty() {
                group.member_mode = "include_all_proxies".into();
            }
            group.proxies = group
                .proxies
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            group.use_providers = group
                .use_providers
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            group.filter = group.filter.trim().to_string();
            group.exclude_filter = group.exclude_filter.trim().to_string();
            group.test_url = group.test_url.trim().to_string();
            if group.interval == 0 {
                group.interval = 300;
            }
            group.updated_at = storage::now_secs();

            custom_groups::validate_group_input(&group)?;

            let mut list = custom_groups::load_groups();
            let is_new = group.id.trim().is_empty();
            if is_new {
                group.id = storage::generate_id("grp");
                group.order = list.iter().map(|g| g.order).max().unwrap_or(-1) + 1;
                list.push(group.clone());
            } else if let Some(existing) = list.iter_mut().find(|g| g.id == group.id) {
                group.order = existing.order;
                *existing = group.clone();
            } else {
                group.order = list.iter().map(|g| g.order).max().unwrap_or(-1) + 1;
                list.push(group.clone());
            }
            custom_groups::save_groups(&list)?;

            let _ = apply_config_if_running(&settings);
            json!({ "group": group, "groups": list })
        }
        "/custom-groups/toggle" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("缺少 enabled")?;
            let mut list = custom_groups::load_groups();
            if let Some(g) = list.iter_mut().find(|g| g.id == id) {
                g.enabled = enabled;
                g.updated_at = storage::now_secs();
            }
            custom_groups::save_groups(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "groups": list })
        }
        "/custom-groups/move" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let dir = payload.get("direction").and_then(|v| v.as_str()).unwrap_or("up");
            let mut list = custom_groups::load_groups();
            if let Some(idx) = list.iter().position(|g| g.id == id) {
                let target = if dir == "up" && idx > 0 {
                    Some(idx - 1)
                } else if dir == "down" && idx + 1 < list.len() {
                    Some(idx + 1)
                } else {
                    None
                };
                if let Some(t) = target {
                    list.swap(idx, t);
                    for (i, g) in list.iter_mut().enumerate() {
                        g.order = i as i32;
                    }
                    custom_groups::save_groups(&list)?;
                    let _ = apply_config_if_running(&settings);
                }
            }
            json!({ "groups": list })
        }
        "/custom-groups/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = custom_groups::load_groups();
            list.retain(|g| g.id != id);
            for (i, g) in list.iter_mut().enumerate() {
                g.order = i as i32;
            }
            custom_groups::save_groups(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "groups": list })
        }

        // ---- Section-Based Config Merge Plan ----
        "/merge-plan/get" => build_merge_plan_response(&settings),
        "/merge-plan/save" => {
            let new_plan: MergePlan =
                serde_json::from_value(payload).map_err(|e| format!("合并编排参数无效: {e}"))?;
            settings.merge_plan = new_plan;
            storage::save_settings(&settings)?;
            let _ = apply_config_if_running(&settings);
            build_merge_plan_response(&settings)
        }
        "/merge-plan/reset" => {
            settings.merge_plan = MergePlan::default();
            storage::save_settings(&settings)?;
            let _ = apply_config_if_running(&settings);
            build_merge_plan_response(&settings)
        }

        // ---- Custom Proxy Providers (proxy-providers) ----
        "/custom-providers/list" => json!({
            "providers": custom_providers::load_providers(),
        }),
        "/custom-providers/save" => {
            let mut provider: custom_providers::CustomProxyProvider =
                serde_json::from_value(payload).map_err(|e| format!("代理集参数无效: {e}"))?;
            provider.name = provider.name.trim().to_string();
            provider.source_kind = provider.source_kind.trim().to_string();
            if provider.source_kind.is_empty() {
                provider.source_kind = "http".into();
            }
            provider.url = provider.url.trim().to_string();
            if provider.interval == 0 {
                provider.interval = 43200;
            }
            if provider.proxy.trim().is_empty() {
                provider.proxy = "DIRECT".into();
            } else {
                provider.proxy = provider.proxy.trim().to_string();
            }
            provider.profile_id = provider
                .profile_id
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            provider.custom_node_ids = provider
                .custom_node_ids
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
            provider.dialer_proxy = provider.dialer_proxy.trim().to_string();
            if provider.additional_prefix.trim().is_empty() {
                provider.additional_prefix.clear();
            }
            provider.updated_at = storage::now_secs();

            custom_providers::validate_provider_input(&provider)?;

            let mut list = custom_providers::load_providers();
            if list
                .iter()
                .any(|p| p.id != provider.id && p.name.eq_ignore_ascii_case(&provider.name))
            {
                return Err(format!("代理集名称「{}」已存在", provider.name));
            }
            let is_new = provider.id.trim().is_empty();
            if is_new {
                provider.id = storage::generate_id("cp");
                list.push(provider.clone());
            } else if let Some(existing) = list.iter_mut().find(|p| p.id == provider.id) {
                if existing.source_kind != provider.source_kind
                    || existing.url != provider.url
                    || existing.profile_id != provider.profile_id
                {
                    custom_providers::cleanup_provider_cache(&provider.id);
                }
                *existing = provider.clone();
            } else {
                list.push(provider.clone());
            }
            custom_providers::save_providers(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({
                "provider": provider,
                "providers": list,
            })
        }
        "/custom-providers/toggle" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("缺少 enabled")?;
            let mut list = custom_providers::load_providers();
            if let Some(p) = list.iter_mut().find(|p| p.id == id) {
                p.enabled = enabled;
                p.updated_at = storage::now_secs();
            }
            custom_providers::save_providers(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "providers": list })
        }
        "/custom-providers/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = custom_providers::load_providers();
            list.retain(|p| p.id != id);
            custom_providers::save_providers(&list)?;
            custom_providers::cleanup_provider_cache(id);
            let _ = apply_config_if_running(&settings);
            json!({ "providers": list })
        }

        // ---- Custom Rule Providers (rule-providers) ----
        "/custom-rule-providers/list" => json!({
            "providers": custom_rule_providers::load_providers(),
        }),
        "/custom-rule-providers/save" => {
            let id = payload
                .get("id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let name = payload
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let provider_type = payload
                .get("providerType")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "http".to_string());
            let url = payload
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let path = payload
                .get("path")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let behavior = payload
                .get("behavior")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("domain")
                .to_string();
            let format = payload
                .get("format")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("yaml")
                .to_string();
            let interval = payload
                .get("interval")
                .and_then(|v| v.as_u64())
                .filter(|v| *v > 0)
                .unwrap_or(86400);
            let enabled = payload.get("enabled").and_then(|v| v.as_bool());

            let mut list = custom_rule_providers::load_providers();
            let is_new = id.is_empty();
            custom_rule_providers::validate_provider_input(
                &name,
                &provider_type,
                &url,
                &path,
                &behavior,
                &format,
                interval,
                &list,
                if is_new { None } else { Some(id.as_str()) },
            )?;

            let saved = if is_new {
                let item = custom_rule_providers::CustomRuleProvider {
                    id: storage::generate_id("rp"),
                    name,
                    provider_type,
                    url,
                    path,
                    behavior,
                    format,
                    interval,
                    enabled: enabled.unwrap_or(true),
                    created_at: storage::now_secs(),
                };
                list.push(item.clone());
                item
            } else if let Some(existing) = list.iter_mut().find(|p| p.id == id) {
                if existing.provider_type != provider_type
                    || existing.url != url
                    || existing.path != path
                    || existing.format != format
                    || existing.behavior != behavior
                {
                    custom_rule_providers::cleanup_provider_cache(existing);
                }
                existing.name = name;
                existing.provider_type = provider_type;
                existing.url = url;
                existing.path = path;
                existing.behavior = behavior;
                existing.format = format;
                existing.interval = interval;
                if let Some(en) = enabled {
                    existing.enabled = en;
                }
                existing.clone()
            } else {
                let item = custom_rule_providers::CustomRuleProvider {
                    id,
                    name,
                    provider_type,
                    url,
                    path,
                    behavior,
                    format,
                    interval,
                    enabled: enabled.unwrap_or(true),
                    created_at: storage::now_secs(),
                };
                list.push(item.clone());
                item
            };

            custom_rule_providers::save_providers(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({
                "provider": saved,
                "providers": list,
            })
        }
        "/custom-rule-providers/import-yaml" => {
            let yaml = payload
                .get("yaml")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let mode = payload
                .get("mode")
                .and_then(|v| v.as_str())
                .unwrap_or("merge")
                .trim()
                .to_ascii_lowercase();
            let parsed = custom_rule_providers::parse_rule_providers_yaml(yaml)?;
            let mut list = custom_rule_providers::load_providers();
            let mut added = 0usize;
            let mut updated = 0usize;

            if mode == "replace" {
                let mut next_list = Vec::with_capacity(parsed.len());
                for mut item in parsed {
                    if let Some(old) = list.iter().find(|p| p.name.eq_ignore_ascii_case(&item.name)) {
                        if old.provider_type != item.provider_type
                            || old.url != item.url
                            || old.path != item.path
                            || old.format != item.format
                            || old.behavior != item.behavior
                        {
                            custom_rule_providers::cleanup_provider_cache(old);
                        }
                        item.id = old.id.clone();
                        item.enabled = old.enabled;
                        updated += 1;
                    } else {
                        added += 1;
                    }
                    next_list.push(item);
                }
                for old in &list {
                    if !next_list.iter().any(|p| p.name.eq_ignore_ascii_case(&old.name)) {
                        custom_rule_providers::cleanup_provider_cache(old);
                    }
                }
                list = next_list;
            } else {
                for item in parsed {
                    if let Some(existing) = list
                        .iter_mut()
                        .find(|p| p.name.eq_ignore_ascii_case(&item.name))
                    {
                        if existing.provider_type != item.provider_type
                            || existing.url != item.url
                            || existing.path != item.path
                            || existing.format != item.format
                            || existing.behavior != item.behavior
                        {
                            custom_rule_providers::cleanup_provider_cache(existing);
                        }
                        existing.name = item.name;
                        existing.provider_type = item.provider_type;
                        existing.url = item.url;
                        existing.path = item.path;
                        existing.behavior = item.behavior;
                        existing.format = item.format;
                        existing.interval = item.interval;
                        updated += 1;
                    } else {
                        list.push(item);
                        added += 1;
                    }
                }
            }

            custom_rule_providers::save_providers(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({
                "providers": list,
                "added": added,
                "updated": updated,
            })
        }
        "/custom-rule-providers/toggle" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("缺少 enabled")?;
            let mut list = custom_rule_providers::load_providers();
            if let Some(p) = list.iter_mut().find(|p| p.id == id) {
                p.enabled = enabled;
            }
            custom_rule_providers::save_providers(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "providers": list })
        }
        "/custom-rule-providers/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = custom_rule_providers::load_providers();
            if let Some(removed) = list.iter().find(|p| p.id == id).cloned() {
                custom_rule_providers::cleanup_provider_cache(&removed);
            }
            list.retain(|p| p.id != id);
            custom_rule_providers::save_providers(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "providers": list })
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
            let _ = config_merge::validate_yaml(content)?;
            storage::write_override_yaml(id, content)?;
            let mut list = storage::load_overrides();
            if let Some(o) = list.iter_mut().find(|o| o.id == id) {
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
