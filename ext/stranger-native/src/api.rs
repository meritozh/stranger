use crate::{config_merge, mihomo_client, models::*, storage, toolbox};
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
        system_proxy_enabled: settings.system_proxy_enabled,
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
        .set("User-Agent", "clash-verge/v2.2.0 Mihomo/1.19")
        .call()
        .map_err(|e| format!("拉取订阅失败: {e}"))?;

    let sub_info = resp
        .header("subscription-userinfo")
        .and_then(storage::parse_subscription_userinfo);

    let suggested_name = resp.header("content-disposition").and_then(|cd| {
        cd.split(';').find_map(|part| {
            let trimmed = part.trim();
            if let Some(rest) = trimmed.strip_prefix("filename*=") {
                Some(rest.trim_start_matches("UTF-8''").trim_matches('"').to_string())
            } else if let Some(rest) = trimmed.strip_prefix("filename=") {
                Some(rest.trim_matches('"').to_string())
            } else {
                None
            }
        })
    });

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
            settings.system_proxy_enabled = false;
            let _ = storage::save_settings(&settings);
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/reload" => {
            apply_config_if_running(&settings)?;
            serde_json::to_value(build_core_status(&settings)).map_err(|e| e.to_string())?
        }
        "/core/system-proxy" => {
            let enabled = payload
                .get("enabled")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            settings.system_proxy_enabled = enabled;
            storage::save_settings(&settings)?;
            #[cfg(target_os = "macos")]
            {
                crate::apple_runtime::set_system_proxy(enabled, settings.mixed_port)?;
            }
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
            if mihomo_client::get_version(&updated).is_some() {
                let _ = mihomo_client::patch_json(
                    &updated,
                    "/configs",
                    json!({
                        "mixed-port": updated.mixed_port,
                        "allow-lan": updated.allow_lan,
                        "ipv6": updated.ipv6,
                        "mode": updated.outbound_mode,
                        "log-level": updated.log_level,
                    }),
                );
            }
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

        // ---- Proxies & Providers ----
        "/proxies/list" => {
            let proxies = mihomo_client::get_json(&settings, "/proxies", 5)?;
            let providers = mihomo_client::get_json(&settings, "/providers/proxies", 5)
                .unwrap_or_else(|_| json!({ "providers": {} }));
            json!({
                "proxies": proxies.get("proxies").cloned().unwrap_or_else(|| json!({})),
                "providers": providers.get("providers").cloned().unwrap_or_else(|| json!({})),
            })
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
            let path = format!("/proxies/{}", mihomo_client::percent_encode(group));
            mihomo_client::put_json(&settings, &path, json!({ "name": name }))?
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
        "/connections/list" => mihomo_client::get_json(&settings, "/connections", 4)?,
        "/connections/close" => {
            let id = payload.get("id").and_then(|v| v.as_str()).ok_or("缺少 id")?;
            let path = format!("/connections/{}", mihomo_client::percent_encode(id));
            mihomo_client::delete_req(&settings, &path)?
        }
        "/connections/close-all" => mihomo_client::delete_req(&settings, "/connections")?,

        // ---- Rules ----
        "/rules/list" => {
            let rules = mihomo_client::get_json(&settings, "/rules", 5)?;
            let providers = mihomo_client::get_json(&settings, "/providers/rules", 5)
                .unwrap_or_else(|_| json!({ "providers": {} }));
            json!({
                "rules": rules.get("rules").cloned().unwrap_or_else(|| json!([])),
                "providers": providers.get("providers").cloned().unwrap_or_else(|| json!({})),
            })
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
            let (yaml, sub_info, _) = fetch_remote_profile(&url)?;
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