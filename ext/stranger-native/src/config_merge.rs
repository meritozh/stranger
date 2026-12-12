use crate::models::{AppSettings, MergePreview};
use crate::storage;
use serde_yaml::{Mapping, Value};

pub fn inspect_yaml_counts(yaml: &str) -> (usize, usize, usize) {
    let Ok(Value::Mapping(map)) = serde_yaml::from_str::<Value>(yaml) else {
        return (0, 0, 0);
    };
    let nodes = map
        .get(Value::String("proxies".into()))
        .and_then(|v| v.as_sequence())
        .map(|s| s.len())
        .unwrap_or(0);
    let groups = map
        .get(Value::String("proxy-groups".into()))
        .and_then(|v| v.as_sequence())
        .map(|s| s.len())
        .unwrap_or(0);
    let rules = map
        .get(Value::String("rules".into()))
        .and_then(|v| v.as_sequence())
        .map(|s| s.len())
        .unwrap_or(0);
    (nodes, groups, rules)
}

pub fn validate_yaml(yaml: &str) -> Result<(usize, usize, usize), String> {
    let val: Value = serde_yaml::from_str(yaml).map_err(|e| format!("YAML 语法错误: {e}"))?;
    if !val.is_mapping() {
        return Err("配置根节点必须是 YAML 对象 (mapping)".into());
    }
    Ok(inspect_yaml_counts(yaml))
}

fn deep_merge(base: &mut Mapping, patch: Mapping) {
    for (k, v) in patch {
        match (base.get_mut(&k), v) {
            (Some(Value::Mapping(base_sub)), Value::Mapping(patch_sub)) => {
                deep_merge(base_sub, patch_sub);
            }
            (_, other) => {
                base.insert(k, other);
            }
        }
    }
}

fn apply_list_patch(base: &mut Mapping, target_key: &str, prepend: Option<Value>, append: Option<Value>) {
    let key = Value::String(target_key.into());
    let mut existing = match base.remove(&key) {
        Some(Value::Sequence(seq)) => seq,
        _ => Vec::new(),
    };

    let mut out = Vec::new();
    if let Some(Value::Sequence(pre)) = prepend {
        out.extend(pre);
    }
    out.append(&mut existing);
    if let Some(Value::Sequence(app)) = append {
        out.extend(app);
    }
    base.insert(key, Value::Sequence(out));
}

pub fn apply_override_yaml(base: &mut Mapping, override_yaml: &str) -> Result<(), String> {
    let parsed: Value = serde_yaml::from_str(override_yaml)
        .map_err(|e| format!("覆写 YAML 解析失败: {e}"))?;
    let Value::Mapping(mut patch) = parsed else {
        return Ok(());
    };

    let pre_rules = patch.remove(Value::String("prepend-rules".into()));
    let app_rules = patch.remove(Value::String("append-rules".into()));
    if pre_rules.is_some() || app_rules.is_some() {
        apply_list_patch(base, "rules", pre_rules, app_rules);
    }

    let pre_proxies = patch.remove(Value::String("prepend-proxies".into()));
    let app_proxies = patch.remove(Value::String("append-proxies".into()));
    if pre_proxies.is_some() || app_proxies.is_some() {
        apply_list_patch(base, "proxies", pre_proxies, app_proxies);
    }

    let pre_groups = patch.remove(Value::String("prepend-proxy-groups".into()));
    let app_groups = patch.remove(Value::String("append-proxy-groups".into()));
    if pre_groups.is_some() || app_groups.is_some() {
        apply_list_patch(base, "proxy-groups", pre_groups, app_groups);
    }

    deep_merge(base, patch);
    Ok(())
}

pub fn render_runtime_config(settings: &AppSettings) -> Result<MergePreview, String> {
    let profiles = storage::load_profiles();
    let active_id = settings
        .active_profile_id
        .clone()
        .or_else(|| profiles.first().map(|p| p.id.clone()))
        .ok_or_else(|| "尚未添加配置文件".to_string())?;

    let base_yaml = storage::read_profile_yaml(&active_id)?;
    let parsed: Value = serde_yaml::from_str(&base_yaml)
        .map_err(|e| format!("基础配置文件解析失败: {e}"))?;
    let mut root = match parsed {
        Value::Mapping(m) => m,
        _ => Mapping::new(),
    };

    // 1. Aggregate nodes from additional enabled subscriptions (merge_nodes: true)
    //    and enabled custom user nodes into a single unified proxies pool.
    let mut existing_names: std::collections::HashSet<String> = root
        .get(Value::String("proxies".into()))
        .and_then(|v| v.as_sequence())
        .map(|seq| {
            seq.iter()
                .filter_map(|p| p.as_mapping())
                .filter_map(|m| m.get(Value::String("name".into())).and_then(|n| n.as_str()))
                .map(|s| s.to_string())
                .collect()
        })
        .unwrap_or_default();

    let mut extra_proxies: Vec<Value> = Vec::new();
    let mut extra_node_names: Vec<String> = Vec::new();

    for prof in profiles.iter().filter(|p| p.merge_nodes && p.id != active_id) {
        if let Ok(yaml) = storage::read_profile_yaml(&prof.id) {
            if let Ok(Value::Mapping(pmap)) = serde_yaml::from_str::<Value>(&yaml) {
                if let Some(Value::Sequence(pseq)) = pmap.get(Value::String("proxies".into())) {
                    for item in pseq {
                        let Some(mut node_map) = item.as_mapping().cloned() else {
                            continue;
                        };
                        let Some(orig_name) = node_map
                            .get(Value::String("name".into()))
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string())
                        else {
                            continue;
                        };
                        let unique_name = if existing_names.contains(&orig_name) {
                            format!("[{}] {}", prof.name, orig_name)
                        } else {
                            orig_name
                        };
                        existing_names.insert(unique_name.clone());
                        node_map.insert(
                            Value::String("name".into()),
                            Value::String(unique_name.clone()),
                        );
                        extra_node_names.push(unique_name);
                        extra_proxies.push(Value::Mapping(node_map));
                    }
                }
            }
        }
    }

    for node in crate::custom_nodes::load_nodes().into_iter().filter(|n| n.enabled) {
        if let Some(Value::Mapping(mut node_map)) = crate::custom_nodes::to_yaml_value(&node) {
            let unique_name = if existing_names.contains(&node.name) {
                format!("[Custom] {}", node.name)
            } else {
                node.name.clone()
            };
            existing_names.insert(unique_name.clone());
            node_map.insert(
                Value::String("name".into()),
                Value::String(unique_name.clone()),
            );
            extra_node_names.push(unique_name);
            extra_proxies.push(Value::Mapping(node_map));
        }
    }

    if !extra_proxies.is_empty() {
        apply_list_patch(&mut root, "proxies", None, Some(Value::Sequence(extra_proxies)));

        let mut injected_any = false;
        if let Some(Value::Sequence(groups)) = root.get_mut(Value::String("proxy-groups".into())) {
            for g in groups.iter_mut() {
                let Some(gmap) = g.as_mapping_mut() else { continue };
                let gtype = gmap
                    .get(Value::String("type".into()))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if matches!(gtype.as_str(), "select" | "url-test" | "fallback" | "load-balance") {
                    if let Some(Value::Sequence(gproxies)) =
                        gmap.get_mut(Value::String("proxies".into()))
                    {
                        for name in &extra_node_names {
                            let val = Value::String(name.clone());
                            if !gproxies.contains(&val) {
                                gproxies.push(val);
                            }
                        }
                        injected_any = true;
                    }
                }
            }
        }
        if !injected_any {
            let mut default_group = Mapping::new();
            default_group.insert(Value::String("name".into()), Value::String("PROXY".into()));
            default_group.insert(Value::String("type".into()), Value::String("select".into()));
            let mut members: Vec<Value> = extra_node_names
                .iter()
                .map(|n| Value::String(n.clone()))
                .collect();
            members.push(Value::String("DIRECT".into()));
            default_group.insert(Value::String("proxies".into()), Value::Sequence(members));
            apply_list_patch(
                &mut root,
                "proxy-groups",
                Some(Value::Sequence(vec![Value::Mapping(default_group)])),
                None,
            );
        }
    }

    // 2. Apply YAML overrides in user-defined order
    let overrides = storage::load_overrides();
    let mut applied = Vec::new();
    for ovr in overrides.into_iter().filter(|o| o.enabled) {
        if let Ok(yaml) = storage::read_override_yaml(&ovr.id) {
            apply_override_yaml(&mut root, &yaml)?;
            applied.push(ovr.name);
        }
    }

    // 3. Prepend visual Custom Routing Rules at highest priority
    let custom_rules: Vec<Value> = crate::custom_rules::load_rules()
        .into_iter()
        .filter(|r| r.enabled && !r.payload.trim().is_empty() && !r.target.trim().is_empty())
        .map(|r| Value::String(r.to_clash_rule_line()))
        .collect();
    if !custom_rules.is_empty() {
        apply_list_patch(&mut root, "rules", Some(Value::Sequence(custom_rules)), None);
    }

    // Apply Stranger managed runtime settings
    root.insert(
        Value::String("mixed-port".into()),
        Value::Number((settings.mixed_port as u64).into()),
    );
    root.insert(
        Value::String("allow-lan".into()),
        Value::Bool(settings.allow_lan),
    );
    root.insert(Value::String("ipv6".into()), Value::Bool(settings.ipv6));
    root.insert(
        Value::String("mode".into()),
        Value::String(settings.outbound_mode.clone()),
    );
    root.insert(
        Value::String("log-level".into()),
        Value::String(settings.log_level.clone()),
    );
    root.insert(
        Value::String("external-controller".into()),
        Value::String(settings.local_controller_addr()),
    );
    if !settings.controller_secret.is_empty() {
        root.insert(
            Value::String("secret".into()),
            Value::String(settings.controller_secret.clone()),
        );
    }

    // Configure TUN block (macOS TUN / iOS PacketTunnel)
    let mut tun_map = match root.remove(Value::String("tun".into())) {
        Some(Value::Mapping(m)) => m,
        _ => Mapping::new(),
    };
    tun_map.insert(Value::String("enable".into()), Value::Bool(settings.tun_enabled));
    tun_map.insert(
        Value::String("stack".into()),
        Value::String(settings.tun_stack.clone()),
    );
    tun_map.insert(Value::String("auto-route".into()), Value::Bool(true));
    tun_map.insert(
        Value::String("auto-detect-interface".into()),
        Value::Bool(true),
    );
    tun_map.insert(
        Value::String("dns-hijack".into()),
        Value::Sequence(vec![
            Value::String("any:53".into()),
            Value::String("tcp://any:53".into()),
        ]),
    );
    root.insert(Value::String("tun".into()), Value::Mapping(tun_map));

    // Ensure DNS is enabled when TUN is enabled (required by mihomo TUN)
    if settings.tun_enabled {
        let mut dns_map = match root.remove(Value::String("dns".into())) {
            Some(Value::Mapping(m)) => m,
            _ => Mapping::new(),
        };
        dns_map.insert(Value::String("enable".into()), Value::Bool(true));
        dns_map
            .entry(Value::String("enhanced-mode".into()))
            .or_insert_with(|| Value::String("fake-ip".into()));
        dns_map
            .entry(Value::String("nameserver".into()))
            .or_insert_with(|| {
                Value::Sequence(vec![
                    Value::String("223.5.5.5".into()),
                    Value::String("119.29.29.29".into()),
                ])
            });
        root.insert(Value::String("dns".into()), Value::Mapping(dns_map));
    }

    let rendered = serde_yaml::to_string(&Value::Mapping(root))
        .map_err(|e| format!("生成运行配置失败: {e}"))?;
    let (node_count, group_count, rule_count) = inspect_yaml_counts(&rendered);

    Ok(MergePreview {
        yaml: rendered,
        node_count,
        group_count,
        rule_count,
        applied_overrides: applied,
    })
}

pub fn write_runtime_config(settings: &AppSettings) -> Result<MergePreview, String> {
    let preview = render_runtime_config(settings)?;
    std::fs::write(storage::runtime_config_path(), &preview.yaml)
        .map_err(|e| format!("写入 runtime.yaml 失败: {e}"))?;
    Ok(preview)
}


fn normalize_group_type(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "select" | "selector" => "Selector".into(),
        "url-test" | "urltest" => "URLTest".into(),
        "fallback" => "Fallback".into(),
        "load-balance" | "loadbalance" => "LoadBalance".into(),
        "relay" => "Relay".into(),
        "smart" => "Smart".into(),
        other if !other.is_empty() => {
            let mut chars = other.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => "Selector".into(),
            }
        }
        _ => "Selector".into(),
    }
}

fn normalize_proxy_type(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "ss" => "Shadowsocks".into(),
        "ssr" => "ShadowsocksR".into(),
        "vmess" => "VMess".into(),
        "vless" => "VLESS".into(),
        "trojan" => "Trojan".into(),
        "hysteria" => "Hysteria".into(),
        "hysteria2" | "hy2" => "Hysteria2".into(),
        "tuic" => "TUIC".into(),
        "wireguard" => "WireGuard".into(),
        "socks5" => "SOCKS5".into(),
        "http" => "HTTP".into(),
        "direct" => "Direct".into(),
        "reject" => "Reject".into(),
        other if !other.is_empty() => other.to_string(),
        _ => "Proxy".into(),
    }
}

pub fn parse_static_proxies_from_yaml(
    yaml: &str,
    selected_map: &std::collections::HashMap<String, String>,
) -> serde_json::Value {
    use serde_json::{json, Map as JMap, Value as JVal};

    let Ok(Value::Mapping(root)) = serde_yaml::from_str::<Value>(yaml) else {
        return json!({ "source": "config", "proxies": {}, "providers": {} });
    };

    let mut proxies_obj = JMap::new();
    proxies_obj.insert(
        "DIRECT".into(),
        json!({ "name": "DIRECT", "type": "Direct", "history": [] }),
    );
    proxies_obj.insert(
        "REJECT".into(),
        json!({ "name": "REJECT", "type": "Reject", "history": [] }),
    );

    let mut node_names: Vec<String> = Vec::new();
    if let Some(Value::Sequence(seq)) = root.get(Value::String("proxies".into())) {
        for item in seq {
            let Some(map) = item.as_mapping() else { continue };
            let Some(name) = map
                .get(Value::String("name".into()))
                .and_then(|v| v.as_str())
            else {
                continue;
            };
            let raw_type = map
                .get(Value::String("type".into()))
                .and_then(|v| v.as_str())
                .unwrap_or("proxy");
            let server = map
                .get(Value::String("server".into()))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let port = map
                .get(Value::String("port".into()))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let udp = map
                .get(Value::String("udp".into()))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            node_names.push(name.to_string());
            proxies_obj.insert(
                name.to_string(),
                json!({
                    "name": name,
                    "type": normalize_proxy_type(raw_type),
                    "server": server,
                    "port": port,
                    "udp": udp,
                    "history": [],
                }),
            );
        }
    }

    let mut group_names: Vec<String> = Vec::new();
    if let Some(Value::Sequence(seq)) = root.get(Value::String("proxy-groups".into())) {
        for item in seq {
            let Some(map) = item.as_mapping() else { continue };
            let Some(name) = map
                .get(Value::String("name".into()))
                .and_then(|v| v.as_str())
            else {
                continue;
            };
            let raw_type = map
                .get(Value::String("type".into()))
                .and_then(|v| v.as_str())
                .unwrap_or("select");
            let mut all: Vec<String> = map
                .get(Value::String("proxies".into()))
                .and_then(|v| v.as_sequence())
                .map(|s| {
                    s.iter()
                        .filter_map(|x| x.as_str().map(|t| t.to_string()))
                        .collect()
                })
                .unwrap_or_default();

            let include_all = map
                .get(Value::String("include-all".into()))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
                || map
                    .get(Value::String("include-all-proxies".into()))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
            if include_all && all.is_empty() {
                all = node_names.clone();
            }

            let saved = selected_map
                .get(name)
                .filter(|sel| all.iter().any(|candidate| candidate == *sel))
                .cloned();
            let now = saved
                .or_else(|| all.first().cloned())
                .unwrap_or_else(|| "DIRECT".into());

            group_names.push(name.to_string());
            proxies_obj.insert(
                name.to_string(),
                json!({
                    "name": name,
                    "type": normalize_group_type(raw_type),
                    "now": now,
                    "all": all,
                    "history": [],
                }),
            );
        }
    }

    let mut global_all = group_names;
    global_all.push("DIRECT".into());
    global_all.push("REJECT".into());
    let global_now = selected_map
        .get("GLOBAL")
        .filter(|s| global_all.iter().any(|c| c == *s))
        .cloned()
        .or_else(|| global_all.first().cloned())
        .unwrap_or_else(|| "DIRECT".into());
    proxies_obj.insert(
        "GLOBAL".into(),
        json!({
            "name": "GLOBAL",
            "type": "Selector",
            "now": global_now,
            "all": global_all,
            "history": [],
        }),
    );

    let mut providers_obj = JMap::new();
    if let Some(Value::Mapping(pmap)) = root.get(Value::String("proxy-providers".into())) {
        for (k, v) in pmap {
            let Some(name) = k.as_str() else { continue };
            let vehicle = v
                .as_mapping()
                .and_then(|m| m.get(Value::String("type".into())))
                .and_then(|t| t.as_str())
                .unwrap_or("HTTP");
            providers_obj.insert(
                name.to_string(),
                json!({
                    "name": name,
                    "vehicleType": vehicle.to_uppercase(),
                    "proxies": [],
                }),
            );
        }
    }

    json!({
        "source": "config",
        "proxies": JVal::Object(proxies_obj),
        "providers": JVal::Object(providers_obj),
    })
}

pub fn parse_static_rules_from_yaml(yaml: &str) -> serde_json::Value {
    use serde_json::{json, Map as JMap, Value as JVal};

    let Ok(Value::Mapping(root)) = serde_yaml::from_str::<Value>(yaml) else {
        return json!({ "source": "config", "rules": [], "providers": {} });
    };

    let mut rules_vec: Vec<JVal> = Vec::new();
    if let Some(Value::Sequence(seq)) = root.get(Value::String("rules".into())) {
        for item in seq {
            let Some(raw) = item.as_str() else { continue };
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let parts: Vec<&str> = trimmed.split(',').map(|s| s.trim()).collect();
            let (rtype, payload, proxy) = if parts.len() == 2 {
                (parts[0], "", parts[1])
            } else if parts.len() >= 3 {
                (parts[0], parts[1], parts[2])
            } else {
                ("RULE", trimmed, "DIRECT")
            };
            rules_vec.push(json!({
                "type": rtype,
                "payload": payload,
                "proxy": proxy,
            }));
        }
    }

    let mut providers_obj = JMap::new();
    if let Some(Value::Mapping(rmap)) = root.get(Value::String("rule-providers".into())) {
        for (k, v) in rmap {
            let Some(name) = k.as_str() else { continue };
            let behavior = v
                .as_mapping()
                .and_then(|m| m.get(Value::String("behavior".into())))
                .and_then(|t| t.as_str())
                .unwrap_or("classical");
            let vehicle = v
                .as_mapping()
                .and_then(|m| m.get(Value::String("type".into())))
                .and_then(|t| t.as_str())
                .unwrap_or("HTTP");
            providers_obj.insert(
                name.to_string(),
                json!({
                    "name": name,
                    "behavior": behavior,
                    "vehicleType": vehicle.to_uppercase(),
                }),
            );
        }
    }

    json!({
        "source": "config",
        "rules": JVal::Array(rules_vec),
        "providers": JVal::Object(providers_obj),
    })
}

pub fn parse_static_proxies(settings: &AppSettings) -> Result<serde_json::Value, String> {
    let preview = render_runtime_config(settings)?;
    Ok(parse_static_proxies_from_yaml(&preview.yaml, &settings.selected_proxies))
}

pub fn parse_static_rules(settings: &AppSettings) -> Result<serde_json::Value, String> {
    let preview = render_runtime_config(settings)?;
    Ok(parse_static_rules_from_yaml(&preview.yaml))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn override_prepends_and_appends_rules() {
        let base_yaml = r#"
proxies:
  - { name: HK-1, type: ss, server: 1.1.1.1, port: 443, cipher: aes-128-gcm, password: test }
rules:
  - MATCH,PROXY
"#;
        let mut root = match serde_yaml::from_str::<Value>(base_yaml).unwrap() {
            Value::Mapping(m) => m,
            _ => panic!("expected mapping"),
        };
        apply_override_yaml(
            &mut root,
            r#"
prepend-rules:
  - DOMAIN-SUFFIX,openai.com,PROXY
append-rules:
  - DOMAIN-SUFFIX,fallback.test,DIRECT
"#,
        )
        .unwrap();
        let rules = root
            .get(Value::String("rules".into()))
            .unwrap()
            .as_sequence()
            .unwrap();
        assert_eq!(rules.len(), 3);
        assert_eq!(rules[0].as_str().unwrap(), "DOMAIN-SUFFIX,openai.com,PROXY");
        assert_eq!(rules[1].as_str().unwrap(), "MATCH,PROXY");
        assert_eq!(
            rules[2].as_str().unwrap(),
            "DOMAIN-SUFFIX,fallback.test,DIRECT"
        );
    }
    #[test]
    fn parses_static_proxies_and_rules_with_persisted_selection() {
        let yaml = r#"
proxies:
  - { name: HK-01, type: ss, server: hk.example.com, port: 443, udp: true }
  - { name: JP-01, type: trojan, server: jp.example.com, port: 8443 }
proxy-groups:
  - name: PROXY
    type: select
    proxies: [HK-01, JP-01, DIRECT]
rules:
  - DOMAIN-SUFFIX,openai.com,PROXY
  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve
  - MATCH,PROXY
"#;
        let mut sel = std::collections::HashMap::new();
        sel.insert("PROXY".into(), "JP-01".into());
        let p = parse_static_proxies_from_yaml(yaml, &sel);
        assert_eq!(p["proxies"]["PROXY"]["now"], "JP-01");
        assert_eq!(p["proxies"]["HK-01"]["type"], "Shadowsocks");
        assert_eq!(p["proxies"]["JP-01"]["server"], "jp.example.com");

        let r = parse_static_rules_from_yaml(yaml);
        let rules = r["rules"].as_array().unwrap();
        assert_eq!(rules.len(), 3);
        assert_eq!(rules[0]["type"], "DOMAIN-SUFFIX");
        assert_eq!(rules[0]["payload"], "openai.com");
        assert_eq!(rules[0]["proxy"], "PROXY");
        assert_eq!(rules[2]["type"], "MATCH");
        assert_eq!(rules[2]["proxy"], "PROXY");
    }

}
