use crate::{config_merge, custom_nodes, custom_rules, log_store, mihomo_client, models::*, storage, toolbox, traffic_stats};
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

fn apply_config_if_running(settings: &AppSettings) -> Result<(), String> {
    let _ = config_merge::write_runtime_config(settings)?;
    if settings.controller_mode == "local" {
        if mihomo_client::get_version(settings).is_some() {
            let cfg_path = storage::runtime_config_path().to_string_lossy().to_string();
            let _ = mihomo_client::reload_config_file(settings, &cfg_path);
        }
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        if crate::apple_runtime::is_vpn_running() {
            let _ = crate::apple_runtime::send_reload_message();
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
                let saved_sel = settings.selected_proxies.clone();
                let s_clone = settings.clone();
                if !saved_sel.is_empty() {
                    std::thread::spawn(move || {
                        for _ in 0..15 {
                            if mihomo_client::get_version(&s_clone).is_some() {
                                for (grp, node) in &saved_sel {
                                    let p = format!("/proxies/{}", mihomo_client::percent_encode(grp));
                                    let _ = mihomo_client::put_json(&s_clone, &p, json!({ "name": node }));
                                }
                                break;
                            }
                            std::thread::sleep(Duration::from_millis(250));
                        }
                    });
                }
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
                json!({
                    "source": "live",
                    "proxies": proxies.get("proxies").cloned().unwrap_or_else(|| json!({})),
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
                "activeProfileId": settings.active_profile_id,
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
                rule_count,
                merge_nodes: false,
            };
            let mut list = storage::load_profiles();
            list.push(meta.clone());
            storage::save_profiles(&list)?;
            settings.active_profile_id = Some(id);
            storage::save_settings(&settings)?;
            let _ = apply_config_if_running(&settings);
            json!({ "profile": meta, "profiles": list, "activeProfileId": settings.active_profile_id })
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
                rule_count,
                merge_nodes: false,
            };
            let mut list = storage::load_profiles();
            list.push(meta.clone());
            storage::save_profiles(&list)?;
            settings.active_profile_id = Some(id);
            storage::save_settings(&settings)?;
            let _ = apply_config_if_running(&settings);
            json!({ "profile": meta, "profiles": list, "activeProfileId": settings.active_profile_id })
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
            storage::write_profile_yaml(id, &yaml)?;
            item.updated_at = storage::now_secs();
            item.subscription_info = sub_info;
            item.node_count = n;
            item.group_count = g;
            item.rule_count = r;
            storage::save_profiles(&list)?;
            if settings.active_profile_id.as_deref() == Some(id) {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "profiles": list, "activeProfileId": settings.active_profile_id })
        }
        "/profiles/activate" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let list = storage::load_profiles();
            if !list.iter().any(|p| p.id == id) {
                return Err("配置不存在".into());
            }
            settings.active_profile_id = Some(id.to_string());
            storage::save_settings(&settings)?;
            apply_config_if_running(&settings)?;
            json!({ "profiles": list, "activeProfileId": settings.active_profile_id })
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
            storage::write_profile_yaml(id, content)?;
            let mut list = storage::load_profiles();
            if let Some(p) = list.iter_mut().find(|p| p.id == id) {
                p.updated_at = storage::now_secs();
                p.node_count = n;
                p.group_count = g;
                p.rule_count = r;
            }
            storage::save_profiles(&list)?;
            if settings.active_profile_id.as_deref() == Some(id) {
                let _ = apply_config_if_running(&settings);
            }
            json!({ "ok": true, "profiles": list })
        }
        "/profiles/delete" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let mut list = storage::load_profiles();
            list.retain(|p| p.id != id);
            storage::remove_file_if_exists(&storage::profile_yaml_path(id));
            storage::save_profiles(&list)?;
            if settings.active_profile_id.as_deref() == Some(id) {
                settings.active_profile_id = list.first().map(|p| p.id.clone());
                storage::save_settings(&settings)?;
            }
            json!({ "profiles": list, "activeProfileId": settings.active_profile_id })
        }
        "/profiles/toggle-merge" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .ok_or("缺少 enabled")?;
            let mut list = storage::load_profiles();
            if let Some(p) = list.iter_mut().find(|p| p.id == id) {
                p.merge_nodes = enabled;
            }
            storage::save_profiles(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "profiles": list, "activeProfileId": settings.active_profile_id })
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
        "/custom-rules/create" => {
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
            let r_payload = payload
                .get("payload")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or({
                    #[cfg(target_os = "ios")]
                    { "请输入匹配内容（域名 / IP）" }
                    #[cfg(not(target_os = "ios"))]
                    { "请输入匹配内容（域名 / 进程名 / IP）" }
                })?;
            let target = payload
                .get("target")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .ok_or("请选择出站目标（直连 / 拦截 / 策略组 / 具体节点）")?;
            let note = payload
                .get("note")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();

            let mut list = custom_rules::load_rules();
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
                note,
                updated_at: storage::now_secs(),
            };
            list.insert(0, item.clone());
            custom_rules::save_rules(&list)?;
            let _ = apply_config_if_running(&settings);
            json!({ "rule": item, "rules": list })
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

        // ---- Section-Based Config Merge Plan ----
        "/merge-plan/get" => {
            let profiles = storage::load_profiles();
            let resolved = config_merge::resolve_merge_plan(&settings, &profiles);
            let preview = config_merge::render_runtime_config(&settings).ok();
            json!({
                "plan": settings.merge_plan,
                "resolved": resolved,
                "summary": {
                    "nodeCount": preview.as_ref().map(|p| p.node_count).unwrap_or(0),
                    "groupCount": preview.as_ref().map(|p| p.group_count).unwrap_or(0),
                    "ruleCount": preview.as_ref().map(|p| p.rule_count).unwrap_or(0),
                    "appliedOverrides": preview.map(|p| p.applied_overrides).unwrap_or_default(),
                }
            })
        }
        "/merge-plan/save" => {
            let new_plan: MergePlan =
                serde_json::from_value(payload).map_err(|e| format!("合并编排参数无效: {e}"))?;
            settings.merge_plan = new_plan;
            storage::save_settings(&settings)?;
            let _ = apply_config_if_running(&settings);
            let profiles = storage::load_profiles();
            let resolved = config_merge::resolve_merge_plan(&settings, &profiles);
            let preview = config_merge::render_runtime_config(&settings).ok();
            json!({
                "plan": settings.merge_plan,
                "resolved": resolved,
                "summary": {
                    "nodeCount": preview.as_ref().map(|p| p.node_count).unwrap_or(0),
                    "groupCount": preview.as_ref().map(|p| p.group_count).unwrap_or(0),
                    "ruleCount": preview.as_ref().map(|p| p.rule_count).unwrap_or(0),
                    "appliedOverrides": preview.map(|p| p.applied_overrides).unwrap_or_default(),
                }
            })
        }
        "/merge-plan/reset" => {
            settings.merge_plan = MergePlan::default();
            storage::save_settings(&settings)?;
            let _ = apply_config_if_running(&settings);
            let profiles = storage::load_profiles();
            let resolved = config_merge::resolve_merge_plan(&settings, &profiles);
            let preview = config_merge::render_runtime_config(&settings).ok();
            json!({
                "plan": settings.merge_plan,
                "resolved": resolved,
                "summary": {
                    "nodeCount": preview.as_ref().map(|p| p.node_count).unwrap_or(0),
                    "groupCount": preview.as_ref().map(|p| p.group_count).unwrap_or(0),
                    "ruleCount": preview.as_ref().map(|p| p.rule_count).unwrap_or(0),
                    "appliedOverrides": preview.map(|p| p.applied_overrides).unwrap_or_default(),
                }
            })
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
