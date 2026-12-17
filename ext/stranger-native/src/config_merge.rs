use crate::models::{AppSettings, MergePreview, OverrideMeta, ProfileMeta};
use crate::storage;
use regex::Regex;
use serde_yaml::{Mapping, Value};
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[allow(dead_code)]
pub(crate) fn is_process_rule_type(rule_type: &str) -> bool {
    matches!(
        rule_type.trim().to_ascii_uppercase().as_str(),
        "PROCESS-NAME"
            | "PROCESS-PATH"
            | "PROCESS-NAME-REGEX"
            | "PROCESS-PATH-REGEX"
            | "PROCESS-NAME-WILDCARD"
            | "PROCESS-PATH-WILDCARD"
            | "UID"
    )
}

#[allow(dead_code)]
pub(crate) fn is_process_rule_line(line: &str) -> bool {
    let first = line.trim().split(',').next().unwrap_or("");
    is_process_rule_type(first)
}

#[allow(dead_code)]
pub(crate) fn ensure_tunnel_dns_enabled(root: &mut Mapping, ipv6: bool) {
    let dns_key = Value::String("dns".into());
    let needs_fill = match root.get(&dns_key) {
        Some(Value::Mapping(m)) => {
            !matches!(m.get(Value::String("enable".into())), Some(Value::Bool(true)))
        }
        _ => true,
    };
    if !needs_fill {
        return;
    }

    let mut dns = match root.remove(&dns_key) {
        Some(Value::Mapping(m)) => m,
        _ => Mapping::new(),
    };
    dns.insert(Value::String("enable".into()), Value::Bool(true));
    dns.entry(Value::String("ipv6".into()))
        .or_insert(Value::Bool(ipv6));
    dns.entry(Value::String("enhanced-mode".into()))
        .or_insert(Value::String("fake-ip".into()));
    dns.entry(Value::String("fake-ip-range".into()))
        .or_insert(Value::String("198.18.0.1/16".into()));
    dns.entry(Value::String("default-nameserver".into()))
        .or_insert_with(|| {
            Value::Sequence(vec![
                Value::String("223.5.5.5".into()),
                Value::String("119.29.29.29".into()),
            ])
        });
    dns.entry(Value::String("nameserver".into()))
        .or_insert_with(|| {
            Value::Sequence(vec![
                Value::String("https://doh.pub/dns-query".into()),
                Value::String("https://dns.alidns.com/dns-query".into()),
            ])
        });
    dns.entry(Value::String("fake-ip-filter".into()))
        .or_insert_with(|| {
            Value::Sequence(vec![
                Value::String("*.lan".into()),
                Value::String("*.local".into()),
                Value::String("+.msftconnecttest.com".into()),
                Value::String("localhost.ptlogin2.qq.com".into()),
            ])
        });
    root.insert(dns_key, Value::Mapping(dns));
}

#[allow(dead_code)]
pub(crate) fn apply_ios_runtime_sanitization(root: &mut Mapping) {
    let rules_key = Value::String("rules".into());
    if let Some(Value::Sequence(seq)) = root.get_mut(&rules_key) {
        seq.retain(|item| item.as_str().map(|s| !is_process_rule_line(s)).unwrap_or(true));
    }
    root.insert(
        Value::String("find-process-mode".into()),
        Value::String("off".into()),
    );
    // Keep iOS NEPacketTunnelProvider well under the 50 MB Jetsam ceiling
    // and match PacketTunnelProvider.swift's iOS utun MTU & safe readv I/O path.
    root.insert(
        Value::String("geodata-loader".into()),
        Value::String("memconservative".into()),
    );
    root.insert(
        Value::String("geosite-matcher".into()),
        Value::String("succinct".into()),
    );
    root.insert(Value::String("geo-auto-update".into()), Value::Bool(false));

    let dns_key = Value::String("dns".into());
    if let Some(Value::Mapping(dns_map)) = root.get_mut(&dns_key) {
        dns_map.insert(Value::String("use-hosts".into()), Value::Bool(false));
        dns_map.insert(Value::String("use-system-hosts".into()), Value::Bool(false));
        let cap_cache = match dns_map.get(Value::String("cache-max-size".into())) {
            Some(Value::Number(n)) => n.as_u64().map(|v| v > 1024).unwrap_or(true),
            _ => true,
        };
        if cap_cache {
            dns_map.insert(
                Value::String("cache-max-size".into()),
                Value::Number(serde_yaml::Number::from(1024)),
            );
        }
    }

    let tun_key = Value::String("tun".into());
    if let Some(Value::Mapping(tun_map)) = root.get_mut(&tun_key) {
        tun_map.insert(
            Value::String("mtu".into()),
            Value::Number(serde_yaml::Number::from(4064)),
        );
        tun_map.insert(Value::String("recvmsgx".into()), Value::Bool(false));
        tun_map.insert(Value::String("sendmsgx".into()), Value::Bool(false));
        tun_map.insert(
            Value::String("processors-per-channel".into()),
            Value::Number(serde_yaml::Number::from(1)),
        );
    }
}

pub fn resolve_active_profile_id(
    settings: &AppSettings,
    profiles: &[ProfileMeta],
) -> Option<String> {
    if let Some(ref id) = settings.active_profile_id {
        if profiles.iter().any(|p| &p.id == id) {
            return Some(id.clone());
        }
    }
    profiles.first().map(|p| p.id.clone())
}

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

pub fn inspect_rule_provider_count(yaml: &str) -> usize {
    let Ok(Value::Mapping(map)) = serde_yaml::from_str::<Value>(yaml) else {
        return 0;
    };
    map.get(Value::String("rule-providers".into()))
        .and_then(|v| v.as_mapping())
        .map(|m| m.len())
        .unwrap_or(0)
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

fn apply_list_patch(
    base: &mut Mapping,
    target_key: &str,
    prepend: Option<Value>,
    append: Option<Value>,
) {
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
    let parsed: Value =
        serde_yaml::from_str(override_yaml).map_err(|e| format!("覆写 YAML 解析失败: {e}"))?;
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

fn read_cached_provider_nodes(
    path_rel: &str,
    prefix: &str,
    dialer_proxy: Option<&str>,
) -> Vec<(String, String, String, u64, bool, Option<String>)> {
    let p = Path::new(path_rel);
    let abs = if p.is_absolute() {
        p.to_path_buf()
    } else {
        storage::data_dir().join(path_rel.trim_start_matches("./"))
    };
    let Ok(raw) = std::fs::read_to_string(abs) else {
        return Vec::new();
    };
    let Ok(Value::Mapping(map)) = serde_yaml::from_str::<Value>(&raw) else {
        return Vec::new();
    };
    let Some(Value::Sequence(seq)) = map.get(Value::String("proxies".into())) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in seq {
        let Some(nmap) = item.as_mapping() else {
            continue;
        };
        let Some(orig_name) = nmap
            .get(Value::String("name".into()))
            .and_then(|v| v.as_str())
        else {
            continue;
        };
        let full_name = format!("{prefix}{orig_name}");
        let raw_type = nmap
            .get(Value::String("type".into()))
            .and_then(|v| v.as_str())
            .unwrap_or("proxy")
            .to_string();
        let server = nmap
            .get(Value::String("server".into()))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let port = nmap
            .get(Value::String("port".into()))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        let udp = nmap
            .get(Value::String("udp".into()))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        let dp = nmap
            .get(Value::String("dialer-proxy".into()))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .or_else(|| dialer_proxy.map(|s| s.to_string()));
        out.push((full_name, raw_type, server, port, udp, dp));
    }
    out
}

pub fn resolve_safe_provider_path(path_rel: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = path_rel.trim();
    if trimmed.is_empty() {
        return Err("provider 缺少本地缓存路径 path".into());
    }
    let p = Path::new(trimmed);
    if p.is_absolute() {
        return Ok(p.to_path_buf());
    }
    let mut cleaned = std::path::PathBuf::new();
    for comp in p.components() {
        match comp {
            std::path::Component::CurDir => {}
            std::path::Component::Normal(seg) => cleaned.push(seg),
            _ => return Err(format!("不安全的 provider 路径: {trimmed}")),
        }
    }
    if cleaned.as_os_str().is_empty() {
        return Err(format!("无效的 provider 路径: {trimmed}"));
    }
    Ok(storage::data_dir().join(cleaned))
}

pub fn find_provider_spec_from_yaml(
    yaml: &str,
    section: &str,
    name: &str,
) -> Result<(String, String, String), String> {
    let parsed: Value =
        serde_yaml::from_str(yaml).map_err(|e| format!("解析配置失败: {e}"))?;
    let root = parsed
        .as_mapping()
        .ok_or_else(|| "配置根节点必须是 YAML 对象".to_string())?;
    let sec_map = root
        .get(Value::String(section.into()))
        .and_then(|v| v.as_mapping())
        .ok_or_else(|| format!("配置中未找到 {section}"))?;
    let prov = sec_map
        .get(Value::String(name.into()))
        .and_then(|v| v.as_mapping())
        .ok_or_else(|| format!("配置中未找到 {section}.{name}"))?;

    let ptype = prov
        .get(Value::String("type".into()))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "http".to_string());
    let url = prov
        .get(Value::String("url".into()))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string();
    let default_dir = if section == "rule-providers" {
        "ruleset"
    } else {
        "providers"
    };
    let path_rel = prov
        .get(Value::String("path".into()))
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("./{default_dir}/{}.yaml", storage::sanitize_id(name)));

    Ok((ptype, url, path_rel))
}

pub fn find_provider_spec(
    settings: &AppSettings,
    section: &str,
    name: &str,
) -> Result<(String, String, String), String> {
    let preview = render_runtime_config(settings)?;
    find_provider_spec_from_yaml(&preview.yaml, section, name)
}

fn count_cached_rule_provider_entries(path_rel: &str) -> Option<usize> {
    let abs = resolve_safe_provider_path(path_rel).ok()?;
    let raw = std::fs::read_to_string(abs).ok()?;
    if let Ok(Value::Mapping(map)) = serde_yaml::from_str::<Value>(&raw) {
        if let Some(Value::Sequence(seq)) = map.get(Value::String("payload".into())) {
            return Some(seq.len());
        }
    }
    let lines = raw
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .count();
    Some(lines)
}

fn ensure_provider_parent_dirs(root: &Mapping) {
    let data_dir = storage::data_dir();
    for section in ["proxy-providers", "rule-providers"] {
        if let Some(Value::Mapping(map)) = root.get(Value::String(section.into())) {
            for (_k, v) in map {
                let Some(path_str) = v
                    .as_mapping()
                    .and_then(|m| m.get(Value::String("path".into())))
                    .and_then(|x| x.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                let p = Path::new(path_str);
                if p.is_absolute() {
                    continue;
                }
                let abs = data_dir.join(path_str.trim_start_matches("./"));
                if let Some(parent) = abs.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
            }
        }
    }
}

pub(crate) fn apply_sniffer_config(root: &mut Mapping, enabled: bool) {
    let key = Value::String("sniffer".into());
    if !enabled {
        if let Some(Value::Mapping(existing)) = root.get_mut(&key) {
            existing.insert(Value::String("enable".into()), Value::Bool(false));
        } else {
            let mut sniffer = Mapping::new();
            sniffer.insert(Value::String("enable".into()), Value::Bool(false));
            root.insert(key, Value::Mapping(sniffer));
        }
        return;
    }

    // If user already supplied a custom sniffer block, preserve its fine-tuned fields and ensure enable: true
    if let Some(Value::Mapping(existing)) = root.get_mut(&key) {
        existing.insert(Value::String("enable".into()), Value::Bool(true));
        if !existing.contains_key(Value::String("parse-pure-ip".into())) {
            existing.insert(Value::String("parse-pure-ip".into()), Value::Bool(true));
        }
        return;
    }

    let mut sniffer = Mapping::new();
    sniffer.insert(Value::String("enable".into()), Value::Bool(true));
    sniffer.insert(Value::String("force-dns-mapping".into()), Value::Bool(true));
    sniffer.insert(Value::String("parse-pure-ip".into()), Value::Bool(true));
    sniffer.insert(Value::String("override-destination".into()), Value::Bool(false));

    let mut sniff = Mapping::new();
    let mut http = Mapping::new();
    http.insert(
        Value::String("ports".into()),
        Value::Sequence(vec![
            Value::Number(serde_yaml::Number::from(80)),
            Value::String("8080-8880".into()),
        ]),
    );
    http.insert(Value::String("override-destination".into()), Value::Bool(true));
    sniff.insert(Value::String("HTTP".into()), Value::Mapping(http));

    let mut tls = Mapping::new();
    tls.insert(
        Value::String("ports".into()),
        Value::Sequence(vec![
            Value::Number(serde_yaml::Number::from(443)),
            Value::Number(serde_yaml::Number::from(8443)),
        ]),
    );
    sniff.insert(Value::String("TLS".into()), Value::Mapping(tls));

    let mut quic = Mapping::new();
    quic.insert(
        Value::String("ports".into()),
        Value::Sequence(vec![
            Value::Number(serde_yaml::Number::from(443)),
            Value::Number(serde_yaml::Number::from(8443)),
        ]),
    );
    sniff.insert(Value::String("QUIC".into()), Value::Mapping(quic));

    sniffer.insert(Value::String("sniff".into()), Value::Mapping(sniff));
    sniffer.insert(
        Value::String("skip-domain".into()),
        Value::Sequence(vec![
            Value::String("Mijia Cloud".into()),
            Value::String("+.push.apple.com".into()),
        ]),
    );

    root.insert(key, Value::Mapping(sniffer));
}

pub(crate) fn apply_geo_auto_update_config(
    root: &mut Mapping,
    enabled: bool,
    interval_hours: u32,
    geox: &crate::models::GeoxUrlConfig,
) {
    root.insert(
        Value::String("geo-auto-update".into()),
        Value::Bool(enabled),
    );
    if enabled {
        let clamped = interval_hours.clamp(1, 2160);
        root.insert(
            Value::String("geo-update-interval".into()),
            Value::Number(serde_yaml::Number::from(clamped)),
        );
    }

    let entries = [
        ("mmdb", geox.mmdb.trim()),
        ("geoip", geox.geoip.trim()),
        ("geosite", geox.geosite.trim()),
        ("asn", geox.asn.trim()),
    ];
    if entries.iter().any(|(_, v)| !v.is_empty()) {
        let key = Value::String("geox-url".into());
        let mut map = match root.remove(&key) {
            Some(Value::Mapping(m)) => m,
            _ => Mapping::new(),
        };
        for (k, v) in entries {
            if !v.is_empty() {
                map.insert(Value::String(k.into()), Value::String(v.to_string()));
            }
        }
        root.insert(key, Value::Mapping(map));
    }
}

pub const TRAFFIC_RULES_OVERRIDE_ID: &str = "ovr_traffic_rules";

fn rule_match_key(line: &str) -> Option<(String, String)> {
    let parts: Vec<&str> = line.trim().split(',').map(str::trim).collect();
    if parts.len() >= 3 {
        Some((parts[0].to_ascii_uppercase(), parts[1].to_ascii_lowercase()))
    } else {
        None
    }
}

pub fn merge_prepend_rule_yaml(existing_yaml: Option<&str>, rule_line: &str) -> Result<String, String> {
    let trimmed = rule_line.trim();
    if trimmed.is_empty() || !trimmed.contains(',') {
        return Err("分流规则格式无效".into());
    }

    let mut root = if let Some(raw) = existing_yaml {
        match serde_yaml::from_str::<Value>(raw) {
            Ok(Value::Mapping(m)) => m,
            _ => Mapping::new(),
        }
    } else {
        Mapping::new()
    };

    let key = Value::String("prepend-rules".into());
    let mut seq = match root.remove(&key) {
        Some(Value::Sequence(s)) => s,
        _ => Vec::new(),
    };

    let target_key = rule_match_key(trimmed);
    seq.retain(|item| {
        let Some(s) = item.as_str() else { return true };
        if s.trim().eq_ignore_ascii_case(trimmed) {
            return false;
        }
        if let (Some(tk), Some(ek)) = (&target_key, rule_match_key(s)) {
            if tk == &ek {
                return false;
            }
        }
        true
    });

    seq.insert(0, Value::String(trimmed.to_string()));
    root.insert(key, Value::Sequence(seq));

    serde_yaml::to_string(&Value::Mapping(root))
        .map_err(|e| format!("序列化流量规则覆写失败: {e}"))
}

pub fn upsert_traffic_rule_override(rule_line: &str) -> Result<(OverrideMeta, Vec<OverrideMeta>), String> {
    let mut list = storage::load_overrides();
    let now = storage::now_secs();
    let existing_yaml = storage::read_override_yaml(TRAFFIC_RULES_OVERRIDE_ID).ok();
    let next_yaml = merge_prepend_rule_yaml(existing_yaml.as_deref(), rule_line)?;
    storage::write_override_yaml(TRAFFIC_RULES_OVERRIDE_ID, &next_yaml)?;

    let meta = if let Some(existing) = list.iter_mut().find(|o| o.id == TRAFFIC_RULES_OVERRIDE_ID) {
        existing.enabled = true;
        existing.updated_at = now;
        existing.clone()
    } else {
        let min_order = list.iter().map(|o| o.order).min().unwrap_or(0);
        let created = OverrideMeta {
            id: TRAFFIC_RULES_OVERRIDE_ID.to_string(),
            name: "Traffic 分流规则".into(),
            description: "由流量统计与异常监控一键添加的前置分流规则".into(),
            enabled: true,
            order: min_order - 1,
            updated_at: now,
        };
        list.insert(0, created.clone());
        created
    };

    list.sort_by_key(|o| o.order);
    storage::save_overrides(&list)?;
    Ok((meta, list))
}

pub fn render_runtime_config(settings: &AppSettings) -> Result<MergePreview, String> {
    let profiles = storage::load_profiles();
    let Some(active_id) = resolve_active_profile_id(settings, &profiles) else {
        return Err("尚未添加配置文件".to_string());
    };
    let raw_profile = storage::read_profile_yaml(&active_id)?;
    let parsed: Value = serde_yaml::from_str(&raw_profile)
        .map_err(|e| format!("解析当前配置文件失败: {e}"))?;
    let Value::Mapping(mut root) = parsed else {
        return Err("配置文件根节点必须是 YAML 对象".to_string());
    };

    let override_yamls: Vec<(String, String)> = storage::load_overrides()
        .into_iter()
        .filter(|o| o.enabled)
        .filter_map(|o| storage::read_override_yaml(&o.id).ok().map(|y| (o.name, y)))
        .collect();

    let mut applied = Vec::new();
    for (name, yaml) in override_yamls {
        apply_override_yaml(&mut root, &yaml)?;
        applied.push(name);
    }

    // Inject Stranger managed runtime settings so external controller & modes always stay in sync
    root.insert(
        Value::String("external-controller".into()),
        Value::String(settings.local_controller_addr()),
    );
    if !settings.controller_secret.trim().is_empty() {
        root.insert(
            Value::String("secret".into()),
            Value::String(settings.controller_secret.trim().to_string()),
        );
    }
    root.insert(
        Value::String("mixed-port".into()),
        Value::Number(serde_yaml::Number::from(settings.mixed_port)),
    );
    if settings.http_port > 0 {
        root.insert(
            Value::String("port".into()),
            Value::Number(serde_yaml::Number::from(settings.http_port)),
        );
    } else {
        root.remove(Value::String("port".into()));
    }
    if settings.socks_port > 0 {
        root.insert(
            Value::String("socks-port".into()),
            Value::Number(serde_yaml::Number::from(settings.socks_port)),
        );
    } else {
        root.remove(Value::String("socks-port".into()));
    }
    let clean_auth: Vec<Value> = settings
        .authentication
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.contains(':'))
        .map(|s| Value::String(s.to_string()))
        .collect();
    if !clean_auth.is_empty() {
        root.insert(
            Value::String("authentication".into()),
            Value::Sequence(clean_auth),
        );
    }
    root.insert(
        Value::String("allow-lan".into()),
        Value::Bool(settings.allow_lan),
    );
    let fpm = match settings.find_process_mode.trim().to_ascii_lowercase().as_str() {
        "always" => "always",
        "off" => "off",
        _ => "strict",
    };
    root.insert(
        Value::String("find-process-mode".into()),
        Value::String(fpm.into()),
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
        Value::String("unified-delay".into()),
        Value::Bool(settings.unified_delay),
    );

    if settings.dns_override_enabled {
        let d = &settings.dns_override;
        let mut dns = Mapping::new();
        dns.insert(Value::String("enable".into()), Value::Bool(true));
        dns.insert(Value::String("ipv6".into()), Value::Bool(d.ipv6));
        dns.insert(Value::String("use-hosts".into()), Value::Bool(d.use_hosts));
        dns.insert(
            Value::String("enhanced-mode".into()),
            Value::String(if d.enhanced_mode == "redir-host" {
                "redir-host".into()
            } else {
                "fake-ip".into()
            }),
        );
        if !d.fake_ip_range.trim().is_empty() {
            dns.insert(
                Value::String("fake-ip-range".into()),
                Value::String(d.fake_ip_range.trim().to_string()),
            );
        }
        let to_seq = |list: &[String]| -> Value {
            Value::Sequence(
                list.iter()
                    .map(|s| s.trim())
                    .filter(|s| !s.is_empty())
                    .map(|s| Value::String(s.to_string()))
                    .collect(),
            )
        };
        if !d.default_nameserver.is_empty() {
            dns.insert(
                Value::String("default-nameserver".into()),
                to_seq(&d.default_nameserver),
            );
        }
        if !d.nameserver.is_empty() {
            dns.insert(Value::String("nameserver".into()), to_seq(&d.nameserver));
        }
        if !d.fallback.is_empty() {
            dns.insert(Value::String("fallback".into()), to_seq(&d.fallback));
        }
        if !d.fake_ip_filter.is_empty() {
            dns.insert(
                Value::String("fake-ip-filter".into()),
                to_seq(&d.fake_ip_filter),
            );
        }
        root.insert(Value::String("dns".into()), Value::Mapping(dns));
    } else {
        // PacketTunnelProvider unconditionally routes system DNS to 198.18.0.2;
        // ensure mihomo's internal DNS service is enabled even if the active profile omits dns:.
        ensure_tunnel_dns_enabled(&mut root, settings.ipv6);
    }

    apply_sniffer_config(&mut root, settings.sniffer_enabled);
    apply_geo_auto_update_config(
        &mut root,
        settings.geo_auto_update,
        settings.geo_update_interval,
        &settings.geox_url,
    );

    // Always run via Apple NEPacketTunnelProvider (userspace gVisor stack);
    // utun fd lifecycle & system routing are owned by PacketTunnelProvider.
    let mut tun = Mapping::new();
    tun.insert(Value::String("enable".into()), Value::Bool(true));
    tun.insert(Value::String("stack".into()), Value::String("gvisor".into()));
    tun.insert(Value::String("auto-route".into()), Value::Bool(false));
    tun.insert(
        Value::String("auto-detect-interface".into()),
        Value::Bool(false),
    );
    let dns_hijack = vec![Value::String("any:53".into())];
    tun.insert(
        Value::String("dns-hijack".into()),
        Value::Sequence(dns_hijack),
    );
    let excluded: Vec<Value> = settings
        .tun_excluded_routes
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.contains('/'))
        .map(|s| Value::String(s.to_string()))
        .collect();
    if !excluded.is_empty() {
        tun.insert(
            Value::String("route-exclude-address".into()),
            Value::Sequence(excluded),
        );
    }
    root.insert(Value::String("tun".into()), Value::Mapping(tun));

    #[cfg(target_os = "ios")]
    apply_ios_runtime_sanitization(&mut root);

    let yaml = serde_yaml::to_string(&Value::Mapping(root))
        .map_err(|e| format!("渲染最终配置失败: {e}"))?;
    let (node_count, group_count, rule_count) = inspect_yaml_counts(&yaml);
    let rule_provider_count = inspect_rule_provider_count(&yaml);

    Ok(MergePreview {
        yaml,
        node_count,
        group_count,
        rule_provider_count,
        rule_count,
        applied_overrides: applied,
    })
}

pub fn write_runtime_config(settings: &AppSettings) -> Result<MergePreview, String> {
    let preview = render_runtime_config(settings)?;
    if let Ok(Value::Mapping(root)) = serde_yaml::from_str::<Value>(&preview.yaml) {
        ensure_provider_parent_dirs(&root);
    }
    if preview.yaml.contains("proxy-providers:") {
        let _ = std::fs::create_dir_all(storage::data_dir().join("providers"));
    }
    if preview.yaml.contains("rule-providers:") {
        let _ = std::fs::create_dir_all(storage::data_dir().join("ruleset"));
    }
    std::fs::write(storage::runtime_config_path(), &preview.yaml)
        .map_err(|e| format!("写入 runtime.yaml 失败: {e}"))?;
    Ok(preview)
}

pub fn extract_static_dialer_map(settings: &AppSettings) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Ok(preview) = render_runtime_config(settings) else {
        return out;
    };
    extract_static_dialer_map_from_yaml(&preview.yaml, &mut out);
    out
}

pub fn extract_static_dialer_map_from_yaml(yaml: &str, out: &mut HashMap<String, String>) {
    let Ok(Value::Mapping(root)) = serde_yaml::from_str::<Value>(yaml) else {
        return;
    };
    if let Some(Value::Sequence(seq)) = root.get(Value::String("proxies".into())) {
        for item in seq {
            let Some(m) = item.as_mapping() else {
                continue;
            };
            if let (Some(name), Some(dp)) = (
                m.get(Value::String("name".into())).and_then(|v| v.as_str()),
                m.get(Value::String("dialer-proxy".into()))
                    .and_then(|v| v.as_str()),
            ) {
                if !dp.trim().is_empty() {
                    out.insert(name.to_string(), dp.trim().to_string());
                }
            }
        }
    }
    if let Some(Value::Mapping(pmap)) = root.get(Value::String("proxy-providers".into())) {
        for (_, v) in pmap {
            let Some(m) = v.as_mapping() else {
                continue;
            };
            let Some(path_rel) = m.get(Value::String("path".into())).and_then(|x| x.as_str())
            else {
                continue;
            };
            let ov = m
                .get(Value::String("override".into()))
                .and_then(|x| x.as_mapping());
            let prefix = ov
                .and_then(|o| o.get(Value::String("additional-prefix".into())))
                .and_then(|x| x.as_str())
                .unwrap_or("");
            let ov_dp = ov
                .and_then(|o| o.get(Value::String("dialer-proxy".into())))
                .and_then(|x| x.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());
            for (full_name, _, _, _, _, dp) in read_cached_provider_nodes(path_rel, prefix, ov_dp) {
                if let Some(d) = dp {
                    if !d.trim().is_empty() {
                        out.insert(full_name, d.trim().to_string());
                    }
                }
            }
        }
    }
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
        "anytls" => "AnyTLS".into(),
        "mieru" => "Mieru".into(),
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
            let Some(map) = item.as_mapping() else {
                continue;
            };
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
            let dialer_proxy = map
                .get(Value::String("dialer-proxy".into()))
                .and_then(|v| v.as_str());

            node_names.push(name.to_string());
            let mut node_json = json!({
                "name": name,
                "type": normalize_proxy_type(raw_type),
                "server": server,
                "port": port,
                "udp": udp,
                "history": [],
            });
            if let Some(dp) = dialer_proxy {
                node_json["dialerProxy"] = json!(dp);
            }
            proxies_obj.insert(name.to_string(), node_json);
        }
    }

    let mut providers_obj = JMap::new();
    let saved_provider_meta = storage::load_provider_meta();
    let mut provider_node_names: HashMap<String, Vec<String>> = HashMap::new();
    let mut all_provider_node_names: Vec<String> = Vec::new();
    let mut all_provider_seen: HashSet<String> = HashSet::new();
    if let Some(Value::Mapping(pmap)) = root.get(Value::String("proxy-providers".into())) {
        for (k, v) in pmap {
            let Some(name) = k.as_str() else { continue };
            let vmap = v.as_mapping();
            let vehicle = vmap
                .and_then(|m| m.get(Value::String("type".into())))
                .and_then(|t| t.as_str())
                .unwrap_or("HTTP");
            let path_rel = vmap
                .and_then(|m| m.get(Value::String("path".into())))
                .and_then(|t| t.as_str());
            let ov_map = vmap
                .and_then(|m| m.get(Value::String("override".into())))
                .and_then(|t| t.as_mapping());
            let add_prefix = ov_map
                .and_then(|o| o.get(Value::String("additional-prefix".into())))
                .and_then(|t| t.as_str())
                .unwrap_or("");
            let ov_dialer = ov_map
                .and_then(|o| o.get(Value::String("dialer-proxy".into())))
                .and_then(|t| t.as_str());

            let mut prov_proxies_json: Vec<JVal> = Vec::new();
            let mut prov_names: Vec<String> = Vec::new();
            if let Some(p_rel) = path_rel {
                for (full_name, raw_type, server, port, udp, dp) in
                    read_cached_provider_nodes(p_rel, add_prefix, ov_dialer)
                {
                    let mut pnode = json!({
                        "name": full_name,
                        "type": normalize_proxy_type(&raw_type),
                        "server": server,
                        "port": port,
                        "udp": udp,
                        "history": [],
                    });
                    if let Some(ref d) = dp {
                        pnode["dialerProxy"] = json!(d);
                    }
                    proxies_obj
                        .entry(full_name.clone())
                        .or_insert_with(|| pnode.clone());
                    prov_proxies_json.push(pnode);
                    if all_provider_seen.insert(full_name.clone()) {
                        all_provider_node_names.push(full_name.clone());
                    }
                    prov_names.push(full_name);
                }
            }
            provider_node_names.insert(name.to_string(), prov_names);
            let mut prov_json = json!({
                "name": name,
                "vehicleType": vehicle.to_uppercase(),
                "proxies": prov_proxies_json,
            });
            if let Some(meta) = saved_provider_meta.get(name) {
                if let Some(ref si) = meta.subscription_info {
                    prov_json["subscriptionInfo"] = json!({
                        "Upload": si.upload,
                        "Download": si.download,
                        "Total": si.total,
                        "Expire": si.expire,
                    });
                }
                if meta.updated_at > 0 {
                    prov_json["updatedAtEpoch"] = json!(meta.updated_at);
                }
            }
            if prov_json.get("updatedAtEpoch").is_none() {
                if let Some(p_rel) = path_rel {
                    if let Ok(abs) = resolve_safe_provider_path(p_rel) {
                        if let Ok(Ok(dur)) = std::fs::metadata(abs)
                            .and_then(|m| m.modified())
                            .map(|t| t.duration_since(std::time::UNIX_EPOCH))
                        {
                            prov_json["updatedAtEpoch"] = json!(dur.as_secs());
                        }
                    }
                }
            }
            providers_obj.insert(name.to_string(), prov_json);
        }
    }

    let mut group_names: Vec<String> = Vec::new();
    if let Some(Value::Sequence(seq)) = root.get(Value::String("proxy-groups".into())) {
        for item in seq {
            let Some(map) = item.as_mapping() else {
                continue;
            };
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
            let explicit: Vec<String> = map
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
                .unwrap_or(false);
            let include_all_proxies = map
                .get(Value::String("include-all-proxies".into()))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let include_all_providers = map
                .get(Value::String("include-all-providers".into()))
                .and_then(|v| v.as_bool())
                .unwrap_or(false);

            let mut dynamic_candidates: Vec<String> = Vec::new();
            let mut dyn_seen: HashSet<String> = HashSet::new();
            let mut push_dyn = |candidate: &str| {
                if dyn_seen.insert(candidate.to_string()) {
                    dynamic_candidates.push(candidate.to_string());
                }
            };

            if include_all || include_all_proxies {
                for n in &node_names {
                    push_dyn(n);
                }
            }
            if include_all || include_all_providers {
                for pn in &all_provider_node_names {
                    push_dyn(pn);
                }
            } else if let Some(Value::Sequence(use_seq)) = map.get(Value::String("use".into())) {
                for u in use_seq {
                    if let Some(pname) = u.as_str() {
                        if let Some(pnodes) = provider_node_names.get(pname) {
                            for pn in pnodes {
                                push_dyn(pn);
                            }
                        }
                    }
                }
            }

            let filter_re = map
                .get(Value::String("filter".into()))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .and_then(|pat| Regex::new(pat).ok());
            let exclude_re = map
                .get(Value::String("exclude-filter".into()))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .and_then(|pat| Regex::new(pat).ok());

            let mut all = explicit;
            for cand in dynamic_candidates {
                let keep_inc = filter_re.as_ref().map(|r| r.is_match(&cand)).unwrap_or(true);
                let skip_exc = exclude_re
                    .as_ref()
                    .map(|r| r.is_match(&cand))
                    .unwrap_or(false);
                if keep_inc && !skip_exc && !all.contains(&cand) {
                    all.push(cand);
                }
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
            let rule_count = v
                .as_mapping()
                .and_then(|m| m.get(Value::String("path".into())))
                .and_then(|t| t.as_str())
                .and_then(count_cached_rule_provider_entries);
            let mut item = json!({
                "name": name,
                "behavior": behavior,
                "vehicleType": vehicle.to_uppercase(),
            });
            if let Some(cnt) = rule_count {
                item["ruleCount"] = json!(cnt);
            }
            providers_obj.insert(name.to_string(), item);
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
    Ok(parse_static_proxies_from_yaml(
        &preview.yaml,
        &settings.selected_proxies,
    ))
}

pub fn parse_static_rules(settings: &AppSettings) -> Result<serde_json::Value, String> {
    let preview = render_runtime_config(settings)?;
    Ok(parse_static_rules_from_yaml(&preview.yaml))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_map(yaml: &str) -> Mapping {
        match serde_yaml::from_str::<Value>(yaml).unwrap() {
            Value::Mapping(m) => m,
            _ => panic!("expected mapping"),
        }
    }

    #[test]
    fn override_prepends_and_appends_rules_proxies_groups_and_providers() {
        let base_yaml = r#"
proxies:
  - { name: HK-1, type: anytls, server: hk.example.com, port: 443 }
  - { name: US-1, type: ss, server: us.example.com, port: 443, cipher: aes-128-gcm, password: test }
proxy-groups:
  - name: PROXY
    type: select
    proxies: [HK-1, US-1]
rules:
  - MATCH,PROXY
"#;
        let mut root = parse_map(base_yaml);

        let patch_yaml = r#"
proxy-providers:
  airport-tokyo:
    type: http
    url: "https://example.com/tokyo.yaml"
    interval: 43200
    proxy: DIRECT
    path: ./providers/airport-tokyo.yaml
    override:
      dialer-proxy: "Agent · 入口"
      additional-prefix: "东京 · "
rule-providers:
  reject:
    type: http
    behavior: domain
    url: "https://example.com/reject.txt"
    path: ./ruleset/reject.yaml
    interval: 86400
prepend-proxy-groups:
  - name: "Agent · 入口"
    type: select
    include-all-proxies: true
  - name: "Airport · 东京出口"
    type: select
    use:
      - airport-tokyo
prepend-rules:
  - DOMAIN-SUFFIX,openai.com,Airport · 东京出口
  - RULE-SET,reject,REJECT
append-rules:
  - DOMAIN-SUFFIX,tail.example.com,DIRECT
"#;
        apply_override_yaml(&mut root, patch_yaml).unwrap();

        let rendered = serde_yaml::to_string(&Value::Mapping(root)).unwrap();
        let (nodes, groups, rule_count) = inspect_yaml_counts(&rendered);
        assert_eq!(nodes, 2);
        assert_eq!(groups, 3);
        assert_eq!(rule_count, 4);
        assert_eq!(inspect_rule_provider_count(&rendered), 1);

        let parsed_proxies = parse_static_proxies_from_yaml(&rendered, &HashMap::new());
        let agent_entry_all = parsed_proxies["proxies"]["Agent · 入口"]["all"]
            .as_array()
            .unwrap();
        assert_eq!(agent_entry_all.len(), 2);
        assert_eq!(agent_entry_all[0].as_str(), Some("HK-1"));
        assert_eq!(agent_entry_all[1].as_str(), Some("US-1"));
        assert!(parsed_proxies["providers"]["airport-tokyo"].is_object());

        let (pt, pu, pp) =
            find_provider_spec_from_yaml(&rendered, "proxy-providers", "airport-tokyo").unwrap();
        assert_eq!(pt, "http");
        assert_eq!(pu, "https://example.com/tokyo.yaml");
        assert_eq!(pp, "./providers/airport-tokyo.yaml");

        let (rt, ru, rp) =
            find_provider_spec_from_yaml(&rendered, "rule-providers", "reject").unwrap();
        assert_eq!(rt, "http");
        assert_eq!(ru, "https://example.com/reject.txt");
        assert_eq!(rp, "./ruleset/reject.yaml");

        let parsed_rules = parse_static_rules_from_yaml(&rendered);
        let rules = parsed_rules["rules"].as_array().unwrap();
        assert_eq!(rules[0]["payload"].as_str(), Some("openai.com"));
        assert_eq!(rules[0]["proxy"].as_str(), Some("Airport · 东京出口"));
        assert_eq!(rules[1]["type"].as_str(), Some("RULE-SET"));
        assert_eq!(rules[1]["payload"].as_str(), Some("reject"));
        assert!(parsed_rules["providers"]["reject"].is_object());
    }

    #[test]
    fn resolves_active_profile_with_fallback_to_first() {
        let profiles = vec![
            ProfileMeta {
                id: "p1".into(),
                name: "One".into(),
                kind: "remote".into(),
                url: None,
                updated_at: 1,
                subscription_info: None,
                node_count: 1,
                group_count: 1,
                rule_provider_count: 0,
                rule_count: 1,
                update_interval_hours: 0,
                fetch_mode: "auto".into(),
                user_agent: String::new(),
                allow_insecure: false,
            },
            ProfileMeta {
                id: "p2".into(),
                name: "Two".into(),
                kind: "local".into(),
                url: None,
                updated_at: 2,
                subscription_info: None,
                node_count: 2,
                group_count: 2,
                rule_provider_count: 0,
                rule_count: 2,
                update_interval_hours: 0,
                fetch_mode: "auto".into(),
                user_agent: String::new(),
                allow_insecure: false,
            },
        ];

        let mut settings = AppSettings::default();
        assert_eq!(
            resolve_active_profile_id(&settings, &profiles).as_deref(),
            Some("p1")
        );

        settings.active_profile_id = Some("p2".into());
        assert_eq!(
            resolve_active_profile_id(&settings, &profiles).as_deref(),
            Some("p2")
        );

        settings.active_profile_id = Some("missing".into());
        assert_eq!(
            resolve_active_profile_id(&settings, &profiles).as_deref(),
            Some("p1")
        );
    }

    #[test]
    fn ios_sanitization_strips_process_rules_and_enforces_ios_tun_and_memory_limits() {
        let mut root = parse_map(
            r#"
find-process-mode: always
geo-auto-update: true
geodata-loader: standard
geosite-matcher: mph
dns:
  enable: true
  use-hosts: true
  use-system-hosts: true
  cache-max-size: 8192
tun:
  enable: true
  stack: gvisor
rules:
  - PROCESS-NAME,Cursor,PROXY
  - DOMAIN-SUFFIX,openai.com,PROXY
  - MATCH,DIRECT
"#,
        );
        apply_ios_runtime_sanitization(&mut root);
        assert_eq!(
            root[Value::String("find-process-mode".into())],
            Value::String("off".into())
        );
        assert_eq!(
            root[Value::String("geodata-loader".into())],
            Value::String("memconservative".into())
        );
        assert_eq!(
            root[Value::String("geosite-matcher".into())],
            Value::String("succinct".into())
        );
        assert_eq!(
            root[Value::String("geo-auto-update".into())],
            Value::Bool(false)
        );
        let rules: Vec<&str> = root[Value::String("rules".into())]
            .as_sequence()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(rules, vec!["DOMAIN-SUFFIX,openai.com,PROXY", "MATCH,DIRECT"]);
        assert_eq!(
            root[Value::String("dns".into())]["use-hosts"],
            Value::Bool(false)
        );
        assert_eq!(
            root[Value::String("dns".into())]["use-system-hosts"],
            Value::Bool(false)
        );
        assert_eq!(
            root[Value::String("dns".into())]["cache-max-size"],
            Value::Number(serde_yaml::Number::from(1024))
        );
        assert_eq!(
            root[Value::String("tun".into())]["mtu"],
            Value::Number(serde_yaml::Number::from(4064))
        );
        assert_eq!(
            root[Value::String("tun".into())]["recvmsgx"],
            Value::Bool(false)
        );
        assert_eq!(
            root[Value::String("tun".into())]["sendmsgx"],
            Value::Bool(false)
        );
    }

    #[test]
    fn tunnel_dns_fallback_enables_fake_ip_when_profile_omits_dns() {
        let mut root = parse_map("mode: rule\nrules:\n  - MATCH,DIRECT\n");
        ensure_tunnel_dns_enabled(&mut root, false);
        let dns = root[Value::String("dns".into())].as_mapping().unwrap();
        assert_eq!(dns[Value::String("enable".into())], Value::Bool(true));
        assert_eq!(
            dns[Value::String("enhanced-mode".into())],
            Value::String("fake-ip".into())
        );

        let mut existing = parse_map(
            r#"
dns:
  enable: true
  enhanced-mode: redir-host
  nameserver:
    - 1.1.1.1
"#,
        );
        ensure_tunnel_dns_enabled(&mut existing, true);
        assert_eq!(
            existing[Value::String("dns".into())]["enhanced-mode"],
            Value::String("redir-host".into())
        );
    }

    #[test]
    fn sniffer_defaults_enabled_and_respects_disable_flag() {
        let mut root = parse_map("mode: rule
");
        apply_sniffer_config(&mut root, true);
        let sniffer = root[Value::String("sniffer".into())].as_mapping().unwrap();
        assert_eq!(sniffer[Value::String("enable".into())], Value::Bool(true));
        assert_eq!(sniffer[Value::String("parse-pure-ip".into())], Value::Bool(true));
        let sniff = sniffer[Value::String("sniff".into())].as_mapping().unwrap();
        assert!(sniff.contains_key(Value::String("TLS".into())));
        assert!(sniff.contains_key(Value::String("QUIC".into())));

        apply_sniffer_config(&mut root, false);
        assert_eq!(
            root[Value::String("sniffer".into())]["enable"],
            Value::Bool(false)
        );
    }

    #[test]
    fn geo_auto_update_defaults_enabled_and_preserves_custom_geox_url() {
        let mut root = parse_map(
            r#"
mode: rule
geox-url:
  mmdb: "https://mirror.example.com/country.mmdb"
"#,
        );
        let empty_geox = crate::models::GeoxUrlConfig::default();
        apply_geo_auto_update_config(&mut root, true, 168, &empty_geox);
        assert_eq!(root[Value::String("geo-auto-update".into())], Value::Bool(true));
        assert_eq!(
            root[Value::String("geo-update-interval".into())],
            Value::Number(serde_yaml::Number::from(168))
        );
        assert_eq!(
            root[Value::String("geox-url".into())]["mmdb"],
            Value::String("https://mirror.example.com/country.mmdb".into())
        );

        let override_geox = crate::models::GeoxUrlConfig {
            geosite: "https://cdn.example.com/geosite.dat".into(),
            ..Default::default()
        };
        apply_geo_auto_update_config(&mut root, true, 72, &override_geox);
        assert_eq!(
            root[Value::String("geox-url".into())]["geosite"],
            Value::String("https://cdn.example.com/geosite.dat".into())
        );
        assert_eq!(
            root[Value::String("geox-url".into())]["mmdb"],
            Value::String("https://mirror.example.com/country.mmdb".into())
        );

        apply_geo_auto_update_config(&mut root, false, 168, &empty_geox);
        assert_eq!(root[Value::String("geo-auto-update".into())], Value::Bool(false));
    }

    #[test]
    fn merge_prepend_rule_replaces_same_matcher_and_deduplicates() {
        let y1 = merge_prepend_rule_yaml(None, "DOMAIN-SUFFIX,bilivideo.com,DIRECT").unwrap();
        let y2 = merge_prepend_rule_yaml(Some(&y1), "DOMAIN-SUFFIX,googlevideo.com,PROXY").unwrap();
        let y3 = merge_prepend_rule_yaml(Some(&y2), "DOMAIN-SUFFIX,bilivideo.com,REJECT").unwrap();
        let root = parse_map(&y3);
        let rules: Vec<&str> = root[Value::String("prepend-rules".into())]
            .as_sequence()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_str())
            .collect();
        assert_eq!(
            rules,
            vec![
                "DOMAIN-SUFFIX,bilivideo.com,REJECT",
                "DOMAIN-SUFFIX,googlevideo.com,PROXY"
            ]
        );
    }
}