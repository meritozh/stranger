use crate::custom_providers::{self, CustomProxyProvider};
use crate::models::{AppSettings, MergePreview};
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
pub(crate) fn apply_ios_runtime_sanitization(root: &mut Mapping) {
    let rules_key = Value::String("rules".into());
    if let Some(Value::Sequence(seq)) = root.get_mut(&rules_key) {
        seq.retain(|item| item.as_str().map(|s| !is_process_rule_line(s)).unwrap_or(true));
    }
    root.insert(
        Value::String("find-process-mode".into()),
        Value::String("off".into()),
    );
    let dns_key = Value::String("dns".into());
    if let Some(Value::Mapping(dns_map)) = root.get_mut(&dns_key) {
        dns_map.insert(Value::String("use-hosts".into()), Value::Bool(false));
    }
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

#[allow(dead_code)]
pub fn resolve_merge_plan(
    settings: &AppSettings,
    profiles: &[crate::models::ProfileMeta],
) -> crate::models::ResolvedMergePlan {
    resolve_merge_plan_with_bases(settings, profiles, &[])
}

pub fn resolve_merge_plan_with_bases(
    settings: &AppSettings,
    profiles: &[crate::models::ProfileMeta],
    bases: &[crate::custom_bases::CustomBaseMeta],
) -> crate::models::ResolvedMergePlan {
    let valid_profile_ids: std::collections::HashSet<&str> =
        profiles.iter().map(|p| p.id.as_str()).collect();
    let valid_base_ids: std::collections::HashSet<&str> = profiles
        .iter()
        .map(|p| p.id.as_str())
        .chain(bases.iter().map(|b| b.id.as_str()))
        .collect();
    let fallback_profile_id = profiles.first().map(|p| p.id.clone());
    let fallback_base_id = fallback_profile_id
        .clone()
        .or_else(|| bases.first().map(|b| b.id.clone()));

    let plan = &settings.merge_plan;
    let is_custom = plan.general_source.is_some()
        || plan.proxies_sources.is_some()
        || plan.groups_sources.is_some()
        || plan.rule_providers_sources.is_some()
        || plan.rules_sources.is_some()
        || !plan.apply_overrides;

    let general_source = plan
        .general_source
        .as_deref()
        .filter(|id| valid_base_ids.contains(*id))
        .map(|s| s.to_string())
        .or_else(|| fallback_base_id.clone());

    let proxies_sources: Vec<String> = match &plan.proxies_sources {
        Some(list) => list
            .iter()
            .filter(|id| {
                *id == "custom_nodes"
                    || *id == "custom_providers"
                    || valid_profile_ids.contains(id.as_str())
            })
            .cloned()
            .collect(),
        None => {
            let mut out = Vec::new();
            if let Some(ref fid) = fallback_profile_id {
                out.push(fid.clone());
            }
            out.push("custom_nodes".into());
            out.push("custom_providers".into());
            out
        }
    };

    let groups_sources: Vec<String> = match &plan.groups_sources {
        Some(list) => list
            .iter()
            .filter(|id| *id == "custom_groups" || valid_profile_ids.contains(id.as_str()))
            .cloned()
            .collect(),
        None => {
            let mut out = vec!["custom_groups".to_string()];
            if let Some(ref fid) = fallback_profile_id {
                out.push(fid.clone());
            }
            out
        }
    };

    let rule_providers_sources: Vec<String> = match &plan.rule_providers_sources {
        Some(list) => list
            .iter()
            .filter(|id| {
                *id == "custom_rule_providers" || valid_profile_ids.contains(id.as_str())
            })
            .cloned()
            .collect(),
        None => {
            if let Some(ref legacy_rules) = plan.rules_sources {
                legacy_rules
                    .iter()
                    .filter(|id| {
                        *id == "custom_rule_providers" || valid_profile_ids.contains(id.as_str())
                    })
                    .cloned()
                    .collect()
            } else {
                let mut out = vec!["custom_rule_providers".to_string()];
                if let Some(ref fid) = fallback_profile_id {
                    out.push(fid.clone());
                }
                out
            }
        }
    };

    let rules_sources: Vec<String> = match &plan.rules_sources {
        Some(list) => list
            .iter()
            .filter(|id| *id == "custom_rules" || valid_profile_ids.contains(id.as_str()))
            .cloned()
            .collect(),
        None => {
            let mut out = vec!["custom_rules".to_string()];
            if let Some(ref fid) = fallback_profile_id {
                out.push(fid.clone());
            }
            out
        }
    };

    crate::models::ResolvedMergePlan {
        general_source,
        proxies_sources,
        groups_sources,
        rule_providers_sources,
        rules_sources,
        apply_overrides: plan.apply_overrides,
        is_custom,
    }
}

#[derive(Default)]
pub struct CustomProviderInputs {
    pub providers: Vec<CustomProxyProvider>,
    pub profile_maps: HashMap<String, Option<Mapping>>,
    pub custom_nodes: Vec<(String, String, Mapping)>,
}

fn make_unique_name(base: &str, existing: &mut HashSet<String>, tag: &str) -> String {
    if existing.insert(base.to_string()) {
        return base.to_string();
    }
    let prefixed = format!("[{tag}] {base}");
    if existing.insert(prefixed.clone()) {
        return prefixed;
    }
    let mut idx = 2usize;
    loop {
        let candidate = format!("[{tag} #{idx}] {base}");
        if existing.insert(candidate.clone()) {
            return candidate;
        }
        idx += 1;
    }
}

fn read_cached_provider_nodes(
    path_rel: &str,
    prefix: &str,
    dialer_proxy: Option<&str>,
    in_mem_providers: &HashMap<String, String>,
) -> Vec<(String, String, String, u64, bool, Option<String>)> {
    let raw = if let Some(mem) = in_mem_providers.get(path_rel) {
        mem.clone()
    } else {
        let p = Path::new(path_rel);
        let abs = if p.is_absolute() {
            p.to_path_buf()
        } else {
            storage::data_dir().join(path_rel.trim_start_matches("./"))
        };
        match std::fs::read_to_string(abs) {
            Ok(s) => s,
            Err(_) => return Vec::new(),
        }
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

#[allow(dead_code)]
pub fn compose_sections_from_maps(
    general_map: Option<Mapping>,
    proxy_sources: Vec<(String, Option<Mapping>)>,
    custom_node_maps: Vec<(String, Mapping)>,
    group_sources: Vec<Mapping>,
    rule_sources: Vec<(&str, Option<Mapping>, Vec<String>)>,
    override_yamls: Vec<(String, String)>,
) -> Result<(Mapping, Vec<String>), String> {
    let wrapped_groups: Vec<(&str, Option<Mapping>, Vec<Mapping>)> = group_sources
        .into_iter()
        .map(|m| ("profile", Some(m), Vec::new()))
        .collect();
    let rule_provider_sources: Vec<(&str, Option<Mapping>)> = rule_sources
        .iter()
        .map(|(src, map, _)| (*src, map.clone()))
        .collect();
    let (root, applied, _) = compose_sections(
        general_map,
        proxy_sources,
        custom_node_maps,
        &CustomProviderInputs::default(),
        wrapped_groups,
        rule_provider_sources,
        rule_sources,
        override_yamls,
    )?;
    Ok((root, applied))
}

fn serialize_provider_proxies_yaml(proxies: &[Mapping]) -> Result<String, String> {
    let mut doc = Mapping::new();
    doc.insert(
        Value::String("proxies".into()),
        Value::Sequence(proxies.iter().cloned().map(Value::Mapping).collect()),
    );
    serde_yaml::to_string(&Value::Mapping(doc))
        .map_err(|e| format!("序列化 provider YAML 失败: {e}"))
}

fn build_provider_override(dialer_proxy: &str, additional_prefix: &str) -> Option<Mapping> {
    let dp = dialer_proxy.trim();
    if dp.is_empty() && additional_prefix.is_empty() {
        return None;
    }
    let mut ov = Mapping::new();
    if !dp.is_empty() {
        ov.insert(
            Value::String("dialer-proxy".into()),
            Value::String(dp.to_string()),
        );
    }
    if !additional_prefix.is_empty() {
        ov.insert(
            Value::String("additional-prefix".into()),
            Value::String(additional_prefix.to_string()),
        );
    }
    Some(ov)
}

fn expand_group_use_providers(
    gmap: &mut Mapping,
    expanded_provider_keys: &HashMap<String, Vec<String>>,
    merged_proxy_providers: &Mapping,
) {
    let use_key = Value::String("use".into());
    let Some(Value::Sequence(use_seq)) = gmap.get(&use_key) else {
        return;
    };
    let mut new_use: Vec<Value> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut changed = false;
    for item in use_seq {
        let Some(name) = item.as_str() else {
            new_use.push(item.clone());
            continue;
        };
        if !merged_proxy_providers.contains_key(&Value::String(name.to_string())) {
            if let Some(targets) = expanded_provider_keys.get(name) {
                changed = true;
                for t in targets {
                    if seen.insert(t.clone()) {
                        new_use.push(Value::String(t.clone()));
                    }
                }
                continue;
            }
        }
        if seen.insert(name.to_string()) {
            new_use.push(Value::String(name.to_string()));
        }
    }
    if changed {
        gmap.insert(use_key, Value::Sequence(new_use));
    }
}

pub fn compose_sections(
    general_map: Option<Mapping>,
    proxy_sources: Vec<(String, Option<Mapping>)>,
    custom_node_maps: Vec<(String, Mapping)>,
    provider_inputs: &CustomProviderInputs,
    group_sources: Vec<(&str, Option<Mapping>, Vec<Mapping>)>,
    rule_provider_sources: Vec<(&str, Option<Mapping>)>,
    rule_sources: Vec<(&str, Option<Mapping>, Vec<String>)>,
    override_yamls: Vec<(String, String)>,
) -> Result<(Mapping, Vec<String>, Vec<(String, String)>), String> {
    // 1. General section: strip proxies / proxy-groups / rules / providers
    let mut root = general_map.unwrap_or_default();
    for key in [
        "proxies",
        "proxy-providers",
        "proxy-groups",
        "rules",
        "rule-providers",
    ] {
        root.remove(Value::String(key.into()));
    }

    // 2. Proxies & proxy-providers section: aggregate selected profiles + custom nodes + custom providers
    let mut existing_proxy_names: HashSet<String> = HashSet::new();
    let mut merged_proxies: Vec<Value> = Vec::new();
    let mut merged_proxy_names: Vec<String> = Vec::new();
    let mut merged_proxy_providers = Mapping::new();
    let mut generated_provider_files: Vec<(String, String)> = Vec::new();

    for (source_label, maybe_map) in proxy_sources {
        let Some(pmap) = maybe_map else { continue };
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
                let unique_name = if existing_proxy_names.contains(&orig_name) {
                    format!("[{source_label}] {orig_name}")
                } else {
                    orig_name
                };
                existing_proxy_names.insert(unique_name.clone());
                node_map.insert(
                    Value::String("name".into()),
                    Value::String(unique_name.clone()),
                );
                merged_proxy_names.push(unique_name);
                merged_proxies.push(Value::Mapping(node_map));
            }
        }
        if let Some(Value::Mapping(providers)) = pmap.get(Value::String("proxy-providers".into())) {
            for (k, v) in providers {
                merged_proxy_providers.insert(k.clone(), v.clone());
            }
        }
    }

    for (orig_name, mut node_map) in custom_node_maps {
        let unique_name = if existing_proxy_names.contains(&orig_name) {
            format!("[Custom] {orig_name}")
        } else {
            orig_name
        };
        existing_proxy_names.insert(unique_name.clone());
        node_map.insert(
            Value::String("name".into()),
            Value::String(unique_name.clone()),
        );
        merged_proxy_names.push(unique_name);
        merged_proxies.push(Value::Mapping(node_map));
    }

    let mut expanded_provider_keys: HashMap<String, Vec<String>> = HashMap::new();
    for cp in &provider_inputs.providers {
        if !cp.enabled || custom_providers::validate_provider_input(cp).is_err() {
            continue;
        }
        let key = cp.name.trim().to_string();
        let prefix = cp.additional_prefix.as_str();
        let dp = cp.dialer_proxy.trim();
        let ov_opt = build_provider_override(dp, prefix);

        match cp.source_kind.trim() {
            "http" => {
                let interval = if cp.interval == 0 { 43200 } else { cp.interval };
                let proxy_via = if cp.proxy.trim().is_empty() {
                    "DIRECT"
                } else {
                    cp.proxy.trim()
                };
                let rel_path = custom_providers::provider_rel_path(&cp.id);
                let mut prov_map = Mapping::new();
                prov_map.insert(Value::String("type".into()), Value::String("http".into()));
                prov_map.insert(
                    Value::String("url".into()),
                    Value::String(cp.url.trim().to_string()),
                );
                prov_map.insert(
                    Value::String("interval".into()),
                    Value::Number(serde_yaml::Number::from(interval)),
                );
                prov_map.insert(
                    Value::String("proxy".into()),
                    Value::String(proxy_via.to_string()),
                );
                prov_map.insert(Value::String("path".into()), Value::String(rel_path));
                if let Some(ov) = ov_opt {
                    prov_map.insert(Value::String("override".into()), Value::Mapping(ov));
                }
                merged_proxy_providers.insert(Value::String(key), Value::Mapping(prov_map));
            }
            "profile" => {
                let Some(pid) = cp
                    .profile_id
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                let Some(Some(pmap)) = provider_inputs.profile_maps.get(pid) else {
                    continue;
                };
                let mut temp_existing = existing_proxy_names.clone();
                let mut file_proxies: Vec<Mapping> = Vec::new();
                if let Some(Value::Sequence(pseq)) = pmap.get(Value::String("proxies".into())) {
                    for item in pseq {
                        let Some(mut node_map) = item.as_mapping().cloned() else {
                            continue;
                        };
                        let Some(orig_name) = node_map
                            .get(Value::String("name".into()))
                            .and_then(|v| v.as_str())
                        else {
                            continue;
                        };
                        let full_candidate = format!("{prefix}{orig_name}");
                        if !temp_existing.insert(full_candidate) {
                            let unique_raw =
                                make_unique_name(orig_name, &mut temp_existing, &key);
                            node_map.insert(
                                Value::String("name".into()),
                                Value::String(unique_raw),
                            );
                        }
                        file_proxies.push(node_map);
                    }
                }
                if !file_proxies.is_empty() {
                    if let Ok(yaml_str) = serialize_provider_proxies_yaml(&file_proxies) {
                        let rel_path = custom_providers::provider_rel_path(&cp.id);
                        generated_provider_files.push((rel_path.clone(), yaml_str));
                        let mut prov_map = Mapping::new();
                        prov_map.insert(Value::String("type".into()), Value::String("file".into()));
                        prov_map.insert(Value::String("path".into()), Value::String(rel_path));
                        if let Some(ov) = ov_opt {
                            prov_map.insert(Value::String("override".into()), Value::Mapping(ov));
                        }
                        merged_proxy_providers
                            .insert(Value::String(key), Value::Mapping(prov_map));
                    }
                } else if let Some(Value::Mapping(providers)) =
                    pmap.get(Value::String("proxy-providers".into()))
                {
                    let multi = providers.len() > 1;
                    for (sub_k, sub_v) in providers {
                        let (Some(k_str), Some(mut prov_map)) =
                            (sub_k.as_str(), sub_v.as_mapping().cloned())
                        else {
                            continue;
                        };
                        let out_key = if multi {
                            format!("{key}-{}", storage::sanitize_id(k_str))
                        } else {
                            key.clone()
                        };
                        if let Some(ref ov) = ov_opt {
                            let mut existing_ov = prov_map
                                .get(Value::String("override".into()))
                                .and_then(|x| x.as_mapping())
                                .cloned()
                                .unwrap_or_default();
                            for (ok, ov_val) in ov {
                                existing_ov.insert(ok.clone(), ov_val.clone());
                            }
                            prov_map.insert(
                                Value::String("override".into()),
                                Value::Mapping(existing_ov),
                            );
                        }
                        let prov_type = prov_map
                            .get(Value::String("type".into()))
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim()
                            .to_ascii_lowercase();
                        let is_http = prov_type == "http"
                            || (prov_type.is_empty()
                                && prov_map.contains_key(&Value::String("url".into())));
                        if is_http {
                            let sub_rel = format!(
                                "./providers/cp-{}-{}.yaml",
                                storage::sanitize_id(&cp.id),
                                storage::sanitize_id(k_str)
                            );
                            prov_map.insert(Value::String("path".into()), Value::String(sub_rel));
                        }
                        merged_proxy_providers
                            .insert(Value::String(out_key.clone()), Value::Mapping(prov_map));
                        if multi {
                            let entry = expanded_provider_keys.entry(key.clone()).or_default();
                            if !entry.contains(&out_key) {
                                entry.push(out_key);
                            }
                        }
                    }
                }
            }
            "custom_nodes" => {
                let id_filter: HashSet<&str> =
                    cp.custom_node_ids.iter().map(String::as_str).collect();
                let mut temp_existing = existing_proxy_names.clone();
                let mut file_proxies: Vec<Mapping> = Vec::new();
                for (nid, orig_name, nmap) in &provider_inputs.custom_nodes {
                    if !id_filter.is_empty() && !id_filter.contains(nid.as_str()) {
                        continue;
                    }
                    let mut node_map = nmap.clone();
                    let full_candidate = format!("{prefix}{orig_name}");
                    if !temp_existing.insert(full_candidate) {
                        let unique_raw = make_unique_name(orig_name, &mut temp_existing, &key);
                        node_map.insert(
                            Value::String("name".into()),
                            Value::String(unique_raw),
                        );
                    }
                    file_proxies.push(node_map);
                }
                if !file_proxies.is_empty() {
                    if let Ok(yaml_str) = serialize_provider_proxies_yaml(&file_proxies) {
                        let rel_path = custom_providers::provider_rel_path(&cp.id);
                        generated_provider_files.push((rel_path.clone(), yaml_str));
                        let mut prov_map = Mapping::new();
                        prov_map.insert(Value::String("type".into()), Value::String("file".into()));
                        prov_map.insert(Value::String("path".into()), Value::String(rel_path));
                        if let Some(ov) = ov_opt {
                            prov_map.insert(Value::String("override".into()), Value::Mapping(ov));
                        }
                        merged_proxy_providers
                            .insert(Value::String(key), Value::Mapping(prov_map));
                    }
                }
            }
            _ => {}
        }
    }

    // 3. Proxy-groups section: merge custom groups and selected profiles' groups (first source wins)
    let mut seen_groups: HashSet<String> = HashSet::new();
    let mut custom_group_names: HashSet<String> = HashSet::new();
    let mut merged_groups: Vec<Value> = Vec::new();
    for (src_id, maybe_gsrc, custom_gmaps) in group_sources {
        if src_id == "custom_groups" {
            for gmap in custom_gmaps {
                let Some(gname) = gmap
                    .get(Value::String("name".into()))
                    .and_then(|v| v.as_str())
                else {
                    continue;
                };
                if seen_groups.insert(gname.to_string()) {
                    custom_group_names.insert(gname.to_string());
                    merged_groups.push(Value::Mapping(gmap));
                }
            }
        } else if let Some(gsrc) = maybe_gsrc {
            if let Some(Value::Sequence(gseq)) = gsrc.get(Value::String("proxy-groups".into())) {
                for item in gseq {
                    let Some(gmap) = item.as_mapping() else {
                        continue;
                    };
                    let Some(gname) = gmap
                        .get(Value::String("name".into()))
                        .and_then(|v| v.as_str())
                    else {
                        continue;
                    };
                    if seen_groups.insert(gname.to_string()) {
                        merged_groups.push(item.clone());
                    }
                }
            }
        }
    }

    if !expanded_provider_keys.is_empty() {
        for g in merged_groups.iter_mut() {
            if let Some(gmap) = g.as_mapping_mut() {
                expand_group_use_providers(
                    gmap,
                    &expanded_provider_keys,
                    &merged_proxy_providers,
                );
            }
        }
    }

    // Inject base merged proxy nodes ONLY into static base profile groups (skip custom_groups and dynamic/filtered groups)
    if !merged_proxy_names.is_empty() {
        for g in merged_groups.iter_mut() {
            let Some(gmap) = g.as_mapping_mut() else {
                continue;
            };
            let gname = gmap
                .get(Value::String("name".into()))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if custom_group_names.contains(gname) {
                continue;
            }
            let gtype = gmap
                .get(Value::String("type".into()))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let uses_dynamic = gmap.get(Value::String("use".into())).is_some()
                || gmap
                    .get(Value::String("include-all".into()))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
                || gmap
                    .get(Value::String("include-all-proxies".into()))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
                || gmap
                    .get(Value::String("include-all-providers".into()))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false)
                || gmap
                    .get(Value::String("filter".into()))
                    .and_then(|v| v.as_str())
                    .map(|s| !s.trim().is_empty())
                    .unwrap_or(false);
            if matches!(
                gtype.as_str(),
                "select" | "url-test" | "fallback" | "load-balance"
            ) && !uses_dynamic
            {
                if let Some(Value::Sequence(gproxies)) =
                    gmap.get_mut(Value::String("proxies".into()))
                {
                    for name in &merged_proxy_names {
                        let val = Value::String(name.clone());
                        if !gproxies.contains(&val) {
                            gproxies.push(val);
                        }
                    }
                }
            }
        }
    }

    if merged_groups.is_empty() && !merged_proxy_names.is_empty() {
        let mut default_group = Mapping::new();
        default_group.insert(Value::String("name".into()), Value::String("PROXY".into()));
        default_group.insert(Value::String("type".into()), Value::String("select".into()));
        let mut members: Vec<Value> = merged_proxy_names
            .iter()
            .map(|n| Value::String(n.clone()))
            .collect();
        members.push(Value::String("DIRECT".into()));
        default_group.insert(Value::String("proxies".into()), Value::Sequence(members));
        merged_groups.push(Value::Mapping(default_group));
    }

    root.insert(
        Value::String("proxies".into()),
        Value::Sequence(merged_proxies),
    );
    if !merged_proxy_providers.is_empty() {
        root.insert(
            Value::String("proxy-providers".into()),
            Value::Mapping(merged_proxy_providers),
        );
    }
    root.insert(
        Value::String("proxy-groups".into()),
        Value::Sequence(merged_groups),
    );

    // 4. Rule-providers section: merge selected rule-provider sources (first source wins per key)
    let mut merged_rule_providers = Mapping::new();
    for (_src_id, maybe_map) in rule_provider_sources {
        if let Some(rmap) = maybe_map {
            if let Some(Value::Mapping(rprov)) = rmap.get(Value::String("rule-providers".into())) {
                for (k, v) in rprov {
                    if !merged_rule_providers.contains_key(k) {
                        merged_rule_providers.insert(k.clone(), v.clone());
                    }
                }
            }
        }
    }
    if !merged_rule_providers.is_empty() {
        root.insert(
            Value::String("rule-providers".into()),
            Value::Mapping(merged_rule_providers),
        );
    }

    // 5. Rules section: stack selected sources in priority order, MATCH at bottom, then YAML rule patches
    let mut seen_rules: HashSet<String> = HashSet::new();
    let mut normal_rules: Vec<Value> = Vec::new();
    let mut match_rules: Vec<Value> = Vec::new();

    let mut push_rule = |raw: &str| {
        let t = raw.trim();
        if t.is_empty() || !seen_rules.insert(t.to_string()) {
            return;
        }
        if t.to_ascii_uppercase().starts_with("MATCH,") {
            match_rules.push(Value::String(t.to_string()));
        } else {
            normal_rules.push(Value::String(t.to_string()));
        }
    };

    for (_src_id, maybe_map, custom_lines) in rule_sources {
        for line in custom_lines {
            push_rule(&line);
        }
        if let Some(rmap) = maybe_map {
            if let Some(Value::Sequence(rseq)) = rmap.get(Value::String("rules".into())) {
                for item in rseq {
                    let Some(raw) = item.as_str() else { continue };
                    push_rule(raw);
                }
            }
        }
    }
    if let Some(last_match) = match_rules.into_iter().last() {
        normal_rules.push(last_match);
    }
    root.insert(
        Value::String("rules".into()),
        Value::Sequence(normal_rules),
    );

    let mut applied = Vec::new();
    for (name, yaml) in override_yamls {
        apply_override_yaml(&mut root, &yaml)?;
        applied.push(name);
    }

    Ok((root, applied, generated_provider_files))
}

fn load_profile_mapping(profile_id: &str) -> Option<Mapping> {
    let yaml = storage::read_profile_yaml(profile_id).ok()?;
    match serde_yaml::from_str::<Value>(&yaml).ok()? {
        Value::Mapping(m) => Some(m),
        _ => None,
    }
}

pub fn build_rule_providers_source(
    providers: &[crate::custom_rule_providers::CustomRuleProvider],
) -> Option<Mapping> {
    let enabled: Vec<&crate::custom_rule_providers::CustomRuleProvider> = providers
        .iter()
        .filter(|p| {
            if !p.enabled || p.name.trim().is_empty() {
                return false;
            }
            if p.provider_type.trim() == "file" {
                !p.path.trim().is_empty()
            } else {
                !p.url.trim().is_empty()
            }
        })
        .collect();
    if enabled.is_empty() {
        return None;
    }
    let mut rp_map = Mapping::new();
    for p in enabled {
        rp_map.insert(
            Value::String(p.name.trim().to_string()),
            Value::Mapping(crate::custom_rule_providers::to_yaml_mapping(p)),
        );
    }
    let mut wrapper = Mapping::new();
    wrapper.insert(
        Value::String("rule-providers".into()),
        Value::Mapping(rp_map),
    );
    Some(wrapper)
}

pub fn render_runtime_config(settings: &AppSettings) -> Result<MergePreview, String> {
    let (preview, _) = render_runtime_config_with_files(settings)?;
    Ok(preview)
}

pub fn render_runtime_config_with_files(
    settings: &AppSettings,
) -> Result<(MergePreview, Vec<(String, String)>), String> {
    let profiles = storage::load_profiles();
    let custom_bases = crate::custom_bases::load_bases();
    if profiles.is_empty() && custom_bases.is_empty() {
        return Err("尚未添加配置文件".to_string());
    }

    let resolved = resolve_merge_plan_with_bases(settings, &profiles, &custom_bases);
    let mut cache: std::collections::HashMap<String, Option<Mapping>> =
        std::collections::HashMap::new();
    let mut get_map = |id: &str| -> Option<Mapping> {
        if let Some(cached) = cache.get(id) {
            return cached.clone();
        }
        let loaded = load_profile_mapping(id);
        cache.insert(id.to_string(), loaded.clone());
        loaded
    };
    let name_of = |id: &str| -> String {
        profiles
            .iter()
            .find(|p| p.id == id)
            .map(|p| p.name.clone())
            .unwrap_or_else(|| id.to_string())
    };
    let is_custom_base = |id: &str| custom_bases.iter().any(|b| b.id == id);

    let general_map = resolved.general_source.as_deref().and_then(|id| {
        if is_custom_base(id) {
            crate::custom_bases::load_base_mapping(id)
        } else {
            get_map(id)
        }
    });

    let mut proxy_sources = Vec::new();
    let mut include_custom_nodes = false;
    let mut include_custom_providers = false;
    for src_id in &resolved.proxies_sources {
        if src_id == "custom_nodes" {
            include_custom_nodes = true;
        } else if src_id == "custom_providers" {
            include_custom_providers = true;
        } else {
            proxy_sources.push((name_of(src_id), get_map(src_id)));
        }
    }

    let enabled_custom_nodes_raw = crate::custom_nodes::load_nodes();
    let all_custom_node_maps: Vec<(String, String, Mapping)> = enabled_custom_nodes_raw
        .iter()
        .filter(|n| n.enabled)
        .filter_map(|n| match crate::custom_nodes::to_yaml_value(n) {
            Some(Value::Mapping(m)) => Some((n.id.clone(), n.name.clone(), m)),
            _ => None,
        })
        .collect();

    let custom_node_maps: Vec<(String, Mapping)> = if include_custom_nodes {
        all_custom_node_maps
            .iter()
            .map(|(_, name, m)| (name.clone(), m.clone()))
            .collect()
    } else {
        Vec::new()
    };

    let provider_inputs = if include_custom_providers {
        let providers = custom_providers::load_providers();
        let mut prov_profile_maps: HashMap<String, Option<Mapping>> = HashMap::new();
        for cp in &providers {
            if let Some(ref pid) = cp.profile_id {
                let trimmed = pid.trim();
                if !trimmed.is_empty() && !prov_profile_maps.contains_key(trimmed) {
                    prov_profile_maps.insert(trimmed.to_string(), get_map(trimmed));
                }
            }
        }
        CustomProviderInputs {
            providers,
            profile_maps: prov_profile_maps,
            custom_nodes: all_custom_node_maps,
        }
    } else {
        CustomProviderInputs::default()
    };

    let custom_group_maps: Vec<Mapping> = crate::custom_groups::load_groups()
        .into_iter()
        .filter(|g| g.enabled)
        .map(|g| g.to_yaml_mapping(&settings.latency_test_url))
        .collect();

    let mut group_sources: Vec<(&str, Option<Mapping>, Vec<Mapping>)> = Vec::new();
    for src_id in &resolved.groups_sources {
        if src_id == "custom_groups" {
            group_sources.push(("custom_groups", None, custom_group_maps.clone()));
        } else {
            group_sources.push((src_id.as_str(), get_map(src_id), Vec::new()));
        }
    }

    let all_custom_rule_providers = crate::custom_rule_providers::load_providers();
    let custom_rp_map = build_rule_providers_source(&all_custom_rule_providers);

    let mut rule_provider_sources: Vec<(&str, Option<Mapping>)> = Vec::new();
    for src_id in &resolved.rule_providers_sources {
        if src_id == "custom_rule_providers" {
            rule_provider_sources.push(("custom_rule_providers", custom_rp_map.clone()));
        } else {
            rule_provider_sources.push((src_id.as_str(), get_map(src_id)));
        }
    }

    let mut rule_sources: Vec<(&str, Option<Mapping>, Vec<String>)> = Vec::new();
    for src_id in &resolved.rules_sources {
        if src_id == "custom_rules" {
            let lines: Vec<String> = crate::custom_rules::load_rules()
                .into_iter()
                .filter(|r| {
                    r.enabled
                        && !r.target.trim().is_empty()
                        && (r.rule_type.trim().eq_ignore_ascii_case("MATCH")
                            || !r.payload.trim().is_empty())
                })
                .filter(|r| {
                    #[cfg(target_os = "ios")]
                    {
                        !is_process_rule_type(&r.rule_type)
                    }
                    #[cfg(not(target_os = "ios"))]
                    {
                        let _ = r;
                        true
                    }
                })
                .map(|r| r.to_clash_rule_line())
                .collect();
            rule_sources.push(("custom_rules", None, lines));
        } else {
            rule_sources.push((src_id.as_str(), get_map(src_id), Vec::new()));
        }
    }

    let override_yamls: Vec<(String, String)> = if resolved.apply_overrides {
        storage::load_overrides()
            .into_iter()
            .filter(|o| o.enabled)
            .filter_map(|o| storage::read_override_yaml(&o.id).ok().map(|y| (o.name, y)))
            .collect()
    } else {
        Vec::new()
    };

    let (mut root, applied, generated_files) = compose_sections(
        general_map,
        proxy_sources,
        custom_node_maps,
        &provider_inputs,
        group_sources,
        rule_provider_sources,
        rule_sources,
        override_yamls,
    )?;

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
    }

    if settings.tun_enabled {
        let mut tun = Mapping::new();
        tun.insert(Value::String("enable".into()), Value::Bool(true));
        // Sandboxed Apple NEPacketTunnelProvider (macOS & iOS) runs safely on userspace gVisor stack;
        // system routing and utun fd lifecycle are owned directly by NEPacketTunnelProvider.
        tun.insert(Value::String("stack".into()), Value::String("gvisor".into()));
        tun.insert(Value::String("auto-route".into()), Value::Bool(false));
        tun.insert(Value::String("auto-detect-interface".into()), Value::Bool(false));
        let mut dns_hijack = Vec::new();
        dns_hijack.push(Value::String("any:53".into()));
        tun.insert(Value::String("dns-hijack".into()), Value::Sequence(dns_hijack));
        root.insert(Value::String("tun".into()), Value::Mapping(tun));
    }

    #[cfg(target_os = "ios")]
    apply_ios_runtime_sanitization(&mut root);

    let yaml = serde_yaml::to_string(&Value::Mapping(root))
        .map_err(|e| format!("渲染最终配置失败: {e}"))?;
    let (node_count, group_count, rule_count) = inspect_yaml_counts(&yaml);
    let rule_provider_count = inspect_rule_provider_count(&yaml);

    Ok((
        MergePreview {
            yaml,
            node_count,
            group_count,
            rule_provider_count,
            rule_count,
            applied_overrides: applied,
        },
        generated_files,
    ))
}

pub fn write_runtime_config(settings: &AppSettings) -> Result<MergePreview, String> {
    let (preview, generated_files) = render_runtime_config_with_files(settings)?;
    if preview.yaml.contains("proxy-providers:") || !generated_files.is_empty() {
        let _ = std::fs::create_dir_all(storage::data_dir().join("providers"));
    }
    if preview.yaml.contains("rule-providers:") {
        let _ = std::fs::create_dir_all(storage::data_dir().join("ruleset"));
    }
    for (rel_path, content) in generated_files {
        let p = Path::new(&rel_path);
        let abs = if p.is_absolute() {
            p.to_path_buf()
        } else {
            storage::data_dir().join(rel_path.trim_start_matches("./"))
        };
        if let Some(parent) = abs.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        std::fs::write(&abs, content)
            .map_err(|e| format!("写入 provider 文件 {} 失败: {e}", abs.display()))?;
    }
    std::fs::write(storage::runtime_config_path(), &preview.yaml)
        .map_err(|e| format!("写入 runtime.yaml 失败: {e}"))?;
    Ok(preview)
}

pub fn extract_static_dialer_map(settings: &AppSettings) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let Ok((preview, generated_files)) = render_runtime_config_with_files(settings) else {
        return out;
    };
    let in_mem: HashMap<String, String> = generated_files.into_iter().collect();
    let Ok(Value::Mapping(root)) = serde_yaml::from_str::<Value>(&preview.yaml) else {
        return out;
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
                out.insert(name.to_string(), dp.to_string());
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
            let ov = m.get(Value::String("override".into())).and_then(|x| x.as_mapping());
            let prefix = ov
                .and_then(|o| o.get(Value::String("additional-prefix".into())))
                .and_then(|x| x.as_str())
                .unwrap_or("");
            let dp = ov
                .and_then(|o| o.get(Value::String("dialer-proxy".into())))
                .and_then(|x| x.as_str());
            for (name, _, _, _, _, node_dp) in
                read_cached_provider_nodes(path_rel, prefix, dp, &in_mem)
            {
                if let Some(d) = node_dp {
                    out.insert(name, d);
                }
            }
        }
    }
    out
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

#[allow(dead_code)]
pub fn parse_static_proxies_from_yaml(
    yaml: &str,
    selected_map: &std::collections::HashMap<String, String>,
) -> serde_json::Value {
    parse_static_proxies_from_yaml_with_providers(yaml, selected_map, &HashMap::new())
}

pub fn parse_static_proxies_from_yaml_with_providers(
    yaml: &str,
    selected_map: &std::collections::HashMap<String, String>,
    in_mem_providers: &HashMap<String, String>,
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
                    read_cached_provider_nodes(p_rel, add_prefix, ov_dialer, in_mem_providers)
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
            providers_obj.insert(
                name.to_string(),
                json!({
                    "name": name,
                    "vehicleType": vehicle.to_uppercase(),
                    "proxies": prov_proxies_json,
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
    let (preview, generated_files) = render_runtime_config_with_files(settings)?;
    let in_mem: HashMap<String, String> = generated_files.into_iter().collect();
    Ok(parse_static_proxies_from_yaml_with_providers(
        &preview.yaml,
        &settings.selected_proxies,
        &in_mem,
    ))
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


    #[test]
    fn composes_config_by_section_from_multiple_sources() {
        let prof_a: Mapping = match serde_yaml::from_str::<Value>(r#"
dns:
  enable: true
  enhanced-mode: fake-ip
proxies:
  - { name: HK-01, type: ss, server: a.example.com, port: 443 }
proxy-groups:
  - name: GROUP-A
    type: select
    proxies: [HK-01]
rules:
  - DOMAIN-SUFFIX,alpha.com,GROUP-A
  - MATCH,GROUP-A
"#).unwrap() {
            Value::Mapping(m) => m,
            _ => unreachable!(),
        };

        let prof_b: Mapping = match serde_yaml::from_str::<Value>(r#"
dns:
  enable: false
proxies:
  - { name: HK-01, type: trojan, server: b.example.com, port: 443 }
  - { name: JP-01, type: trojan, server: jp.example.com, port: 443 }
proxy-groups:
  - name: GROUP-B
    type: select
    proxies: [JP-01]
rules:
  - DOMAIN-SUFFIX,beta.com,GROUP-B
  - MATCH,GROUP-B
"#).unwrap() {
            Value::Mapping(m) => m,
            _ => unreachable!(),
        };

        let custom_node: Mapping = match serde_yaml::from_str::<Value>(
            "{ name: MY-NODE, type: hysteria2, server: my.example.com, port: 8443 }"
        ).unwrap() {
            Value::Mapping(m) => m,
            _ => unreachable!(),
        };

        let (merged, _) = compose_sections_from_maps(
            Some(prof_a.clone()),
            vec![("SubA".into(), Some(prof_a.clone())), ("SubB".into(), Some(prof_b.clone()))],
            vec![("MY-NODE".into(), custom_node)],
            vec![prof_b.clone()],
            vec![
                ("custom_rules", None, vec!["PROCESS-NAME,Cursor,MY-NODE".into()]),
                ("a", Some(prof_a), vec![]),
                ("b", Some(prof_b), vec![]),
            ],
            vec![],
        ).unwrap();

        // General came from prof_a (dns.enable == true)
        assert_eq!(merged[Value::String("dns".into())]["enable"], Value::Bool(true));

        // Proxies aggregated from A + B (deduped HK-01 -> [SubB] HK-01) + MY-NODE
        let proxies = merged[Value::String("proxies".into())].as_sequence().unwrap();
        assert_eq!(proxies.len(), 4);
        let names: Vec<&str> = proxies.iter().map(|p| p["name"].as_str().unwrap()).collect();
        assert!(names.contains(&"HK-01"));
        assert!(names.contains(&"[SubB] HK-01"));
        assert!(names.contains(&"JP-01"));
        assert!(names.contains(&"MY-NODE"));

        // Proxy-groups came from prof_b and received all merged nodes
        let groups = merged[Value::String("proxy-groups".into())].as_sequence().unwrap();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0]["name"], Value::String("GROUP-B".into()));
        let gproxies: Vec<&str> = groups[0]["proxies"].as_sequence().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
        assert!(gproxies.contains(&"MY-NODE"));
        assert!(gproxies.contains(&"HK-01"));

        // Rules stacked custom -> A -> B, with MATCH deferred to the very end!
        let rules: Vec<&str> = merged[Value::String("rules".into())].as_sequence().unwrap().iter().map(|v| v.as_str().unwrap()).collect();
        assert_eq!(rules, vec![
            "PROCESS-NAME,Cursor,MY-NODE",
            "DOMAIN-SUFFIX,alpha.com,GROUP-A",
            "DOMAIN-SUFFIX,beta.com,GROUP-B",
            "MATCH,GROUP-B",
        ]);
    }

    #[test]
    fn ios_sanitization_strips_all_process_rules_and_disables_find_process_mode() {
        let yaml = r#"
dns:
  enable: true
  use-hosts: true
rules:
  - PROCESS-NAME,Cursor,PROXY
  - PROCESS-PATH,/Applications/Safari.app/Contents/MacOS/Safari,DIRECT
  - PROCESS-NAME-REGEX,^curl,DIRECT
  - PROCESS-PATH-REGEX,^/usr/bin/,DIRECT
  - PROCESS-NAME-WILDCARD,Code*,PROXY
  - PROCESS-PATH-WILDCARD,/opt/*,DIRECT
  - UID,501,DIRECT
  - DOMAIN-SUFFIX,openai.com,PROXY
  - IP-CIDR,192.168.0.0/16,DIRECT,no-resolve
  - MATCH,PROXY
"#;
        let mut root = match serde_yaml::from_str::<Value>(yaml).unwrap() {
            Value::Mapping(m) => m,
            _ => unreachable!(),
        };

        apply_ios_runtime_sanitization(&mut root);

        assert_eq!(
            root[Value::String("find-process-mode".into())],
            Value::String("off".into())
        );
        assert_eq!(
            root[Value::String("dns".into())][Value::String("use-hosts".into())],
            Value::Bool(false)
        );
        let rules: Vec<&str> = root[Value::String("rules".into())]
            .as_sequence()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(
            rules,
            vec![
                "DOMAIN-SUFFIX,openai.com,PROXY",
                "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
                "MATCH,PROXY",
            ]
        );
    }

    fn parse_map(yaml: &str) -> Mapping {
        match serde_yaml::from_str::<Value>(yaml).unwrap() {
            Value::Mapping(m) => m,
            _ => unreachable!(),
        }
    }

    fn sample_http_provider() -> CustomProxyProvider {
        CustomProxyProvider {
            id: "tokyo_1".into(),
            name: "airport-tokyo".into(),
            enabled: true,
            source_kind: "http".into(),
            url: "https://34.1.2.3/sub?token=secret".into(),
            interval: 43200,
            proxy: "DIRECT".into(),
            profile_id: None,
            custom_node_ids: vec![],
            dialer_proxy: "Airport · 香港入口".into(),
            additional_prefix: "东京 · ".into(),
            updated_at: 0,
        }
    }

    #[test]
    fn custom_providers_compile_http_profile_and_custom_nodes_with_dialer_proxy() {
        let third_party = parse_map(
            r#"
proxies:
  - { name: "🇭🇰3香港-专线(AnyTLS)", type: anytls, server: hk3.example.com, port: 443 }
proxy-groups:
  - name: PROXY
    type: select
    proxies: ["🇭🇰3香港-专线(AnyTLS)"]
rules:
  - MATCH,PROXY
"#,
        );
        let tokyo_prof = parse_map(
            r#"
proxies:
  - { name: "Hysteria2", type: hysteria2, server: 34.1.2.3, port: 443 }
"#,
        );
        let custom_jp =
            parse_map("{ name: \"VLESS-REALITY\", type: vless, server: 34.2.3.4, port: 8443 }");

        let mut prov_prof = sample_http_provider();
        prov_prof.id = "tokyo_prof".into();
        prov_prof.name = "tokyo-prof".into();
        prov_prof.source_kind = "profile".into();
        prov_prof.profile_id = Some("jp_sub".into());

        let mut prov_custom = sample_http_provider();
        prov_custom.id = "tokyo_custom".into();
        prov_custom.name = "tokyo-custom".into();
        prov_custom.source_kind = "custom_nodes".into();
        prov_custom.custom_node_ids = vec!["node_1".into()];

        let mut profile_maps = HashMap::new();
        profile_maps.insert("jp_sub".into(), Some(tokyo_prof));

        let (root, _, gen_files) = compose_sections(
            Some(third_party.clone()),
            vec![("ThirdParty".into(), Some(third_party.clone()))],
            vec![],
            &CustomProviderInputs {
                providers: vec![sample_http_provider(), prov_prof, prov_custom],
                profile_maps,
                custom_nodes: vec![("node_1".into(), "VLESS-REALITY".into(), custom_jp)],
            },
            vec![("sub_1", Some(third_party.clone()), Vec::new())],
            vec![("sub_1", Some(third_party.clone()))],
            vec![("sub_1", Some(third_party), vec![])],
            vec![],
        )
        .unwrap();

        let providers = root[Value::String("proxy-providers".into())].as_mapping().unwrap();
        assert_eq!(providers["airport-tokyo"]["type"], Value::String("http".into()));
        assert_eq!(
            providers["airport-tokyo"]["override"]["dialer-proxy"],
            Value::String("Airport · 香港入口".into())
        );
        assert_eq!(
            providers["airport-tokyo"]["override"]["additional-prefix"],
            Value::String("东京 · ".into())
        );
        assert_eq!(providers["tokyo-prof"]["type"], Value::String("file".into()));
        assert_eq!(providers["tokyo-custom"]["type"], Value::String("file".into()));
        assert_eq!(gen_files.len(), 2);
        assert_eq!(gen_files[0].0, "./providers/cp-tokyo_prof.yaml");
        assert_eq!(gen_files[1].0, "./providers/cp-tokyo_custom.yaml");

        // Base PROXY group stays unpolluted by provider nodes
        let groups = root[Value::String("proxy-groups".into())].as_sequence().unwrap();
        let base_members: Vec<&str> = groups[0]["proxies"]
            .as_sequence()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(base_members, vec!["🇭🇰3香港-专线(AnyTLS)"]);
    }

    #[test]
    fn self_assembled_custom_groups_providers_and_match_rule_without_profile_sections() {
        let third_party = parse_map(
            r#"
proxies:
  - { name: "🇭🇰3香港-专线(AnyTLS)", type: anytls, server: hk3.example.com, port: 443 }
  - { name: "🇺🇸美国-普通", type: trojan, server: us.example.com, port: 443 }
proxy-groups:
  - name: ThirdPartyBloatedGroup
    type: select
    proxies: ["🇭🇰3香港-专线(AnyTLS)"]
rules:
  - DOMAIN-SUFFIX,bloated.example,ThirdPartyBloatedGroup
  - MATCH,ThirdPartyBloatedGroup
"#,
        );

        let cg_entry = crate::custom_groups::CustomProxyGroup {
            id: "cg_hk".into(),
            name: "Airport · 香港入口".into(),
            enabled: true,
            order: 0,
            group_type: "select".into(),
            member_mode: "include_all_proxies".into(),
            proxies: vec![],
            use_providers: vec![],
            filter: "(?i)香港.*AnyTLS".into(),
            exclude_filter: "集群".into(),
            test_url: String::new(),
            interval: 300,
            tolerance: None,
            updated_at: 0,
        };
        let cg_exit = crate::custom_groups::CustomProxyGroup {
            id: "cg_exit".into(),
            name: "Airport · 东京出口".into(),
            enabled: true,
            order: 1,
            group_type: "select".into(),
            member_mode: "providers".into(),
            proxies: vec![],
            use_providers: vec!["airport-tokyo".into()],
            filter: String::new(),
            exclude_filter: String::new(),
            test_url: String::new(),
            interval: 300,
            tolerance: None,
            updated_at: 0,
        };
        let cg_main = crate::custom_groups::CustomProxyGroup {
            id: "cg_main".into(),
            name: "PROXY".into(),
            enabled: true,
            order: 2,
            group_type: "select".into(),
            member_mode: "manual".into(),
            proxies: vec!["Airport · 东京出口".into(), "Airport · 香港入口".into(), "DIRECT".into()],
            use_providers: vec![],
            filter: String::new(),
            exclude_filter: String::new(),
            test_url: String::new(),
            interval: 300,
            tolerance: None,
            updated_at: 0,
        };
        let custom_gmaps = vec![
            cg_entry.to_yaml_mapping("https://www.gstatic.com/generate_204"),
            cg_exit.to_yaml_mapping("https://www.gstatic.com/generate_204"),
            cg_main.to_yaml_mapping("https://www.gstatic.com/generate_204"),
        ];

        let (root, _, _) = compose_sections(
            Some(third_party.clone()),
            vec![("ThirdParty".into(), Some(third_party))],
            vec![],
            &CustomProviderInputs {
                providers: vec![sample_http_provider()],
                profile_maps: HashMap::new(),
                custom_nodes: vec![],
            },
            vec![("custom_groups", None, custom_gmaps)],
            vec![],
            vec![(
                "custom_rules",
                None,
                vec![
                    "DOMAIN-SUFFIX,openai.com,Airport · 东京出口".into(),
                    "DOMAIN-SUFFIX,apple.com,DIRECT".into(),
                    "MATCH,PROXY".into(),
                ],
            )],
            vec![],
        )
        .unwrap();

        let groups = root[Value::String("proxy-groups".into())].as_sequence().unwrap();
        let group_names: Vec<&str> = groups
            .iter()
            .map(|g| g["name"].as_str().unwrap())
            .collect();
        assert_eq!(
            group_names,
            vec!["Airport · 香港入口", "Airport · 东京出口", "PROXY"]
        );
        assert_eq!(groups[0]["include-all-proxies"], Value::Bool(true));
        assert_eq!(groups[0]["filter"], Value::String("(?i)香港.*AnyTLS".into()));
        assert_eq!(
            groups[1]["use"].as_sequence().unwrap(),
            &vec![Value::String("airport-tokyo".into())]
        );

        let rules: Vec<&str> = root[Value::String("rules".into())]
            .as_sequence()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(
            rules,
            vec![
                "DOMAIN-SUFFIX,openai.com,Airport · 东京出口",
                "DOMAIN-SUFFIX,apple.com,DIRECT",
                "MATCH,PROXY",
            ]
        );
    }

    #[test]
    fn static_proxies_evaluates_native_filters_and_in_memory_file_providers() {
        let yaml = r#"
proxies:
  - { name: "🇭🇰1香港-专线(AnyTLS)", type: anytls, server: hk1.example.com, port: 443 }
  - { name: "🇭🇰3香港-专线(AnyTLS)", type: anytls, server: hk3.example.com, port: 443 }
  - { name: "🇭🇰3香港集群(AnyTLS)", type: anytls, server: hkc.example.com, port: 443 }
  - { name: "🇺🇸美国-Mieru", type: mieru, server: us.example.com, port: 443 }
proxy-providers:
  airport-tokyo:
    type: file
    path: ./providers/cp-tokyo_1.yaml
    override:
      dialer-proxy: "Airport · 香港入口"
      additional-prefix: "东京 · "
proxy-groups:
  - name: "Airport · 香港入口"
    type: select
    include-all-proxies: true
    filter: "(?i)香港.*AnyTLS"
    exclude-filter: "集群"
    proxies: ["DIRECT"]
  - name: "Airport · 东京出口"
    type: select
    use: ["airport-tokyo"]
"#;
        let mut in_mem = HashMap::new();
        in_mem.insert(
            "./providers/cp-tokyo_1.yaml".to_string(),
            "proxies:\n  - { name: \"VLESS-REALITY\", type: vless, server: 34.1.2.3, port: 8443 }\n"
                .to_string(),
        );
        let p = parse_static_proxies_from_yaml_with_providers(yaml, &HashMap::new(), &in_mem);
        assert_eq!(p["proxies"]["🇭🇰1香港-专线(AnyTLS)"]["type"], "AnyTLS");
        assert_eq!(p["proxies"]["🇺🇸美国-Mieru"]["type"], "Mieru");
        assert_eq!(
            p["proxies"]["东京 · VLESS-REALITY"]["dialerProxy"],
            "Airport · 香港入口"
        );
        let entry_all: Vec<&str> = p["proxies"]["Airport · 香港入口"]["all"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(
            entry_all,
            vec!["DIRECT", "🇭🇰1香港-专线(AnyTLS)", "🇭🇰3香港-专线(AnyTLS)"]
        );
        let exit_all: Vec<&str> = p["proxies"]["Airport · 东京出口"]["all"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(exit_all, vec!["东京 · VLESS-REALITY"]);
    }

    #[test]
    fn expands_multi_provider_group_refs_and_preserves_file_provider_paths() {
        let multi_sub = parse_map(
            r#"
proxy-providers:
  hk:
    type: http
    url: https://hk.example/sub
    interval: 3600
    path: ./providers/old-hk.yaml
  jp:
    type: file
    path: ./providers/jp-local.yaml
"#,
        );
        let single_file_sub = parse_map(
            r#"
proxy-providers:
  local_only:
    type: file
    path: ./providers/existing.yaml
"#,
        );

        let cp_multi = CustomProxyProvider {
            id: "cp_multi".into(),
            name: "airport".into(),
            enabled: true,
            source_kind: "profile".into(),
            url: String::new(),
            interval: 43200,
            proxy: "DIRECT".into(),
            profile_id: Some("multi_sub".into()),
            custom_node_ids: vec![],
            dialer_proxy: "HK-Entry".into(),
            additional_prefix: "Tokyo · ".into(),
            updated_at: 0,
        };
        let cp_single = CustomProxyProvider {
            id: "cp_single".into(),
            name: "local-jp".into(),
            enabled: true,
            source_kind: "profile".into(),
            url: String::new(),
            interval: 43200,
            proxy: "DIRECT".into(),
            profile_id: Some("single_file_sub".into()),
            custom_node_ids: vec![],
            dialer_proxy: "HK-Entry".into(),
            additional_prefix: String::new(),
            updated_at: 0,
        };

        let cg_exit = crate::custom_groups::CustomProxyGroup {
            id: "cg_exit".into(),
            name: "AI-Exit".into(),
            enabled: true,
            order: 0,
            group_type: "select".into(),
            member_mode: "providers".into(),
            proxies: vec![],
            use_providers: vec!["airport".into(), "airport-hk".into()],
            filter: String::new(),
            exclude_filter: String::new(),
            test_url: String::new(),
            interval: 300,
            tolerance: None,
            updated_at: 0,
        };

        let mut profile_maps = HashMap::new();
        profile_maps.insert("multi_sub".into(), Some(multi_sub));
        profile_maps.insert("single_file_sub".into(), Some(single_file_sub));

        let (root, _, gen_files) = compose_sections(
            None,
            vec![],
            vec![],
            &CustomProviderInputs {
                providers: vec![cp_multi, cp_single],
                profile_maps,
                custom_nodes: vec![],
            },
            vec![(
                "custom_groups",
                None,
                vec![cg_exit.to_yaml_mapping("https://www.gstatic.com/generate_204")],
            )],
            vec![],
            vec![],
            vec![],
        )
        .unwrap();

        assert!(gen_files.is_empty());

        let providers = root[Value::String("proxy-providers".into())]
            .as_mapping()
            .unwrap();
        assert!(!providers.contains_key(&Value::String("airport".into())));
        assert_eq!(
            providers["airport-hk"]["path"],
            Value::String("./providers/cp-cp_multi-hk.yaml".into())
        );
        assert_eq!(
            providers["airport-hk"]["override"]["dialer-proxy"],
            Value::String("HK-Entry".into())
        );
        assert_eq!(
            providers["airport-hk"]["override"]["additional-prefix"],
            Value::String("Tokyo · ".into())
        );
        assert_eq!(
            providers["airport-jp"]["path"],
            Value::String("./providers/jp-local.yaml".into())
        );
        assert_eq!(
            providers["airport-jp"]["override"]["dialer-proxy"],
            Value::String("HK-Entry".into())
        );
        assert_eq!(
            providers["airport-jp"]["override"]["additional-prefix"],
            Value::String("Tokyo · ".into())
        );
        assert_eq!(
            providers["local-jp"]["path"],
            Value::String("./providers/existing.yaml".into())
        );

        let groups = root[Value::String("proxy-groups".into())]
            .as_sequence()
            .unwrap();
        let use_list: Vec<&str> = groups[0]["use"]
            .as_sequence()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(use_list, vec!["airport-hk", "airport-jp"]);
    }

    #[test]
    fn resolve_merge_plan_uses_first_profile_fallback_and_explicit_plan() {
        let profiles = vec![
            crate::models::ProfileMeta {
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
            },
            crate::models::ProfileMeta {
                id: "p2".into(),
                name: "Two".into(),
                kind: "local".into(),
                url: None,
                updated_at: 2,
                subscription_info: None,
                node_count: 2,
                group_count: 2,
                rule_provider_count: 1,
                rule_count: 2,
            },
        ];

        let default_settings = AppSettings::default();
        let resolved_default = resolve_merge_plan(&default_settings, &profiles);
        assert_eq!(resolved_default.general_source.as_deref(), Some("p1"));
        assert_eq!(
            resolved_default.proxies_sources,
            vec!["p1", "custom_nodes", "custom_providers"]
        );
        assert_eq!(
            resolved_default.groups_sources,
            vec!["custom_groups", "p1"]
        );
        assert_eq!(
            resolved_default.rules_sources,
            vec!["custom_rules", "p1"]
        );
        assert!(!resolved_default.is_custom);

        let mut explicit = AppSettings::default();
        explicit.merge_plan.general_source = Some("p2".into());
        explicit.merge_plan.proxies_sources = Some(vec!["p2".into(), "custom_nodes".into()]);
        explicit.merge_plan.rules_sources =
            Some(vec!["custom_rules".into(), "p2".into(), "missing".into()]);
        let resolved_explicit = resolve_merge_plan(&explicit, &profiles);
        assert_eq!(resolved_explicit.general_source.as_deref(), Some("p2"));
        assert_eq!(resolved_explicit.proxies_sources, vec!["p2", "custom_nodes"]);
        assert_eq!(
            resolved_explicit.rules_sources,
            vec!["custom_rules", "p2"]
        );
        assert!(resolved_explicit.is_custom);
    }

    #[test]
    fn composes_custom_rule_providers_without_auto_rules_and_pairs_with_custom_rules() {
        let base_map = parse_map(
            r#"
proxies:
  - name: HK-01
    type: ss
    server: hk.example.com
    port: 443
    cipher: aes-128-gcm
    password: pass
proxy-groups:
  - name: PROXY
    type: select
    proxies: [HK-01]
rules:
  - DOMAIN-SUFFIX,example.com,PROXY
  - MATCH,PROXY
"#,
        );

        let mut parsed_rps = crate::custom_rule_providers::parse_rule_providers_yaml(
            r#"
rule-providers:
  reject:
    type: http
    behavior: domain
    url: "https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/reject.txt"
    path: ./ruleset/reject.yaml
    interval: 86400
  telegramcidr:
    type: http
    behavior: ipcidr
    url: "https://cdn.jsdelivr.net/gh/Loyalsoldier/clash-rules@release/telegramcidr.txt"
    path: ./ruleset/telegramcidr.yaml
    interval: 86400
  disabled_set:
    type: http
    behavior: domain
    url: "https://example.com/disabled.txt"
"#,
        )
        .unwrap();
        parsed_rps[2].enabled = false;
        let rp_map = build_rule_providers_source(&parsed_rps);

        let parsed_rules = crate::custom_rules::parse_rules_yaml(
            r#"
rules:
  - DOMAIN,clash.razord.top,DIRECT
  - RULE-SET,reject,REJECT
  - RULE-SET,telegramcidr,PROXY
"#,
        )
        .unwrap();
        let custom_rule_lines: Vec<String> = parsed_rules
            .iter()
            .map(|r| r.to_clash_rule_line())
            .collect();

        let (root, _, _) = compose_sections(
            Some(base_map.clone()),
            vec![("Base".into(), Some(base_map.clone()))],
            vec![],
            &CustomProviderInputs::default(),
            vec![("Base", Some(base_map.clone()), vec![])],
            vec![("custom_rule_providers", rp_map)],
            vec![
                ("custom_rules", None, custom_rule_lines),
                ("base", Some(base_map), vec![]),
            ],
            vec![],
        )
        .unwrap();

        let rps = root[Value::String("rule-providers".into())]
            .as_mapping()
            .unwrap();
        assert_eq!(rps.len(), 2);
        assert_eq!(
            rps[Value::String("reject".into())]["path"],
            Value::String("./ruleset/reject.yaml".into())
        );
        assert_eq!(
            rps[Value::String("telegramcidr".into())]["behavior"],
            Value::String("ipcidr".into())
        );

        let rules: Vec<&str> = root[Value::String("rules".into())]
            .as_sequence()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(
            rules,
            vec![
                "DOMAIN,clash.razord.top,DIRECT",
                "RULE-SET,reject,REJECT",
                "RULE-SET,telegramcidr,PROXY",
                "DOMAIN-SUFFIX,example.com,PROXY",
                "MATCH,PROXY",
            ]
        );
    }

    #[test]
    fn resolves_custom_base_and_independent_rule_provider_sources() {
        let profiles = vec![
            crate::models::ProfileMeta {
                id: "p1".into(),
                name: "One".into(),
                kind: "remote".into(),
                url: None,
                updated_at: 1,
                subscription_info: None,
                node_count: 2,
                group_count: 1,
                rule_provider_count: 2,
                rule_count: 5,
            },
        ];
        let bases = vec![crate::custom_bases::CustomBaseMeta {
            id: "base_dns".into(),
            name: "Custom DNS Base".into(),
            description: "My DNS".into(),
            updated_at: 10,
        }];

        let mut settings = AppSettings::default();
        settings.merge_plan.general_source = Some("base_dns".into());
        settings.merge_plan.rule_providers_sources = Some(vec!["p1".into()]);
        settings.merge_plan.rules_sources = Some(vec!["custom_rules".into()]);

        let resolved = resolve_merge_plan_with_bases(&settings, &profiles, &bases);
        assert_eq!(resolved.general_source.as_deref(), Some("base_dns"));
        assert_eq!(resolved.rule_providers_sources, vec!["p1"]);
        assert_eq!(resolved.rules_sources, vec!["custom_rules"]);
        assert!(resolved.is_custom);

        // Verify rule-providers from Profile A stay isolated from rules of Profile B
        let prof_a = parse_map(
            r#"
rule-providers:
  corp:
    type: http
    behavior: domain
    url: https://example.com/corp.yaml
    path: ./ruleset/corp.yaml
rules:
  - DOMAIN-SUFFIX,ignored-a.com,DIRECT
"#,
        );
        let prof_b = parse_map(
            r#"
rule-providers:
  unused_b:
    type: http
    behavior: domain
    url: https://example.com/b.yaml
    path: ./ruleset/b.yaml
rules:
  - RULE-SET,corp,PROXY
  - MATCH,DIRECT
"#,
        );
        let (root, _, _) = compose_sections(
            None,
            vec![],
            vec![],
            &CustomProviderInputs::default(),
            vec![],
            vec![("p_a", Some(prof_a))],
            vec![("p_b", Some(prof_b), vec![])],
            vec![],
        )
        .unwrap();

        let rps = root[Value::String("rule-providers".into())]
            .as_mapping()
            .unwrap();
        assert!(rps.contains_key(&Value::String("corp".into())));
        assert!(!rps.contains_key(&Value::String("unused_b".into())));

        let rules: Vec<&str> = root[Value::String("rules".into())]
            .as_sequence()
            .unwrap()
            .iter()
            .map(|v| v.as_str().unwrap())
            .collect();
        assert_eq!(rules, vec!["RULE-SET,corp,PROXY", "MATCH,DIRECT"]);
    }
}
