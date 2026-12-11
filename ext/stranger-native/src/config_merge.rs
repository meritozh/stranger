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

    let overrides = storage::load_overrides();
    let mut applied = Vec::new();
    for ovr in overrides.into_iter().filter(|o| o.enabled) {
        if let Ok(yaml) = storage::read_override_yaml(&ovr.id) {
            apply_override_yaml(&mut root, &yaml)?;
            applied.push(ovr.name);
        }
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
}