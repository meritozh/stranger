use crate::models::{AppSettings, TrafficMonitorConfig};
use crate::service_classifier;
use crate::storage;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

const MAX_ALERTS: usize = 50;

#[derive(Debug, Clone)]
pub struct ConnectionDelta {
    pub host: String,
    pub process: String,
    pub up_delta: u64,
    pub down_delta: u64,
    pub is_proxied: bool,
    pub rule: String,
    pub rule_payload: String,
    pub policy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficAlertItem {
    pub id: String,
    /// Stable dedup / ignore key, e.g. "service:Bilibili" or "host:example.com"
    pub entity_key: String,
    /// "domestic_streaming_proxied" | "overseas_streaming_match" | "match_proxy_high_traffic" | "sustained_high_traffic"
    pub kind: String,
    /// "high" | "medium"
    pub severity: String,
    pub title_target: String,
    pub sample_host: String,
    pub sample_process: String,
    pub service_name: Option<String>,
    pub service_category: Option<String>,
    pub service_region: Option<String>,
    pub suspected_streaming: bool,
    pub rule: String,
    pub policy: String,
    pub is_proxied: bool,
    pub window_secs: u64,
    pub window_bytes: u64,
    pub proxy_bytes: u64,
    pub avg_bps: u64,
    pub suggested_rule: String,
    /// "DIRECT" | "PROXY" | "REJECT"
    pub suggested_action: String,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficAlertsResponse {
    pub alerts: Vec<TrafficAlertItem>,
    pub unread_count: usize,
}

#[derive(Debug, Clone)]
struct WindowSlice {
    ts: u64,
    up_bytes: u64,
    down_bytes: u64,
    proxy_bytes: u64,
    match_proxy_bytes: u64,
    sample_host: String,
    sample_process: String,
    rule_tag: String,
    policy: String,
}

#[derive(Debug, Default)]
struct EntityTracker {
    service_name: Option<String>,
    service_category: Option<String>,
    service_region: Option<String>,
    service_rule_domain: String,
    title_target: String,
    slices: VecDeque<WindowSlice>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedAlerts {
    #[serde(default)]
    alerts: Vec<TrafficAlertItem>,
}

#[derive(Default)]
struct MonitorState {
    loaded: bool,
    entities: HashMap<String, EntityTracker>,
    cooldown_until: HashMap<String, u64>,
    alerts: Vec<TrafficAlertItem>,
}

static MONITOR: OnceLock<Mutex<MonitorState>> = OnceLock::new();

fn monitor_mutex() -> &'static Mutex<MonitorState> {
    MONITOR.get_or_init(|| Mutex::new(MonitorState::default()))
}

fn alerts_file_path() -> PathBuf {
    storage::data_dir().join("traffic_alerts.json")
}

fn ensure_loaded(st: &mut MonitorState) {
    if st.loaded {
        return;
    }
    st.loaded = true;
    if let Ok(raw) = fs::read_to_string(alerts_file_path()) {
        if let Ok(parsed) = serde_json::from_str::<PersistedAlerts>(&raw) {
            st.alerts = parsed.alerts;
        }
    }
}

fn persist_alerts(alerts: &[TrafficAlertItem]) {
    let payload = PersistedAlerts {
        alerts: alerts.to_vec(),
    };
    if let Ok(json) = serde_json::to_string_pretty(&payload) {
        let path = alerts_file_path();
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, &path);
        }
    }
}

fn is_ignored(cfg: &TrafficMonitorConfig, entity_key: &str, host: &str, service_name: Option<&str>) -> bool {
    let ek_low = entity_key.to_ascii_lowercase();
    let host_low = host.to_ascii_lowercase();
    let svc_low = service_name.map(|s| s.to_ascii_lowercase());
    cfg.ignored_keys.iter().any(|raw| {
        let k = raw.trim().to_ascii_lowercase();
        if k.is_empty() {
            return false;
        }
        if k == ek_low || k == host_low {
            return true;
        }
        if let Some(ref svc) = svc_low {
            if k == *svc || k == format!("service:{svc}") {
                return true;
            }
        }
        if let Some(stripped) = k.strip_prefix("host:") {
            if host_low == stripped || host_low.ends_with(&format!(".{stripped}")) {
                return true;
            }
        }
        false
    })
}

fn evaluate_window(
    cfg: &TrafficMonitorConfig,
    now_secs: u64,
    entity_key: &str,
    tracker: &EntityTracker,
) -> Option<TrafficAlertItem> {
    let window_secs = cfg.window_secs.clamp(20, 600);
    let threshold_bytes = cfg.threshold_mb.max(5).saturating_mul(1024 * 1024);

    if tracker.slices.is_empty() {
        return None;
    }

    let mut total_up = 0u64;
    let mut total_down = 0u64;
    let mut total_proxy = 0u64;
    let mut total_match_proxy = 0u64;
    let mut active_ticks = 0usize;
    let mut first_active_ts = u64::MAX;
    let mut last_active_ts = 0u64;

    for s in &tracker.slices {
        let slice_total = s.up_bytes.saturating_add(s.down_bytes);
        let metric_slice = if cfg.proxy_only { s.proxy_bytes } else { slice_total };
        total_up = total_up.saturating_add(s.up_bytes);
        total_down = total_down.saturating_add(s.down_bytes);
        total_proxy = total_proxy.saturating_add(s.proxy_bytes);
        total_match_proxy = total_match_proxy.saturating_add(s.match_proxy_bytes);
        if metric_slice >= 64 * 1024 {
            active_ticks += 1;
            first_active_ts = first_active_ts.min(s.ts);
            last_active_ts = last_active_ts.max(s.ts);
        }
    }

    let total_bytes = total_up.saturating_add(total_down);
    let metric_bytes = if cfg.proxy_only { total_proxy } else { total_bytes };
    if metric_bytes < threshold_bytes {
        return None;
    }

    // Require sustained activity across multiple ticks rather than a single instant spike
    let min_span = (window_secs / 3).clamp(10, 45);
    let active_span = if last_active_ts >= first_active_ts {
        last_active_ts - first_active_ts
    } else {
        0
    };
    if active_ticks < 3 || active_span < min_span {
        return None;
    }

    let latest = tracker.slices.back()?;
    let span_for_rate = active_span.max(5);
    let avg_bps = metric_bytes / span_for_rate;
    let mostly_proxied = total_proxy.saturating_mul(2) >= total_bytes.max(1);
    let mostly_match_proxy = total_match_proxy.saturating_mul(2) >= total_proxy.max(1) && total_match_proxy > 0;
    let down_up_ratio = total_down / total_up.max(1);

    let is_streaming = tracker.service_category.as_deref() == Some("streaming");
    let region = tracker.service_region.as_deref().unwrap_or("");
    let suspected_streaming = !is_streaming && down_up_ratio >= 10 && total_down >= threshold_bytes;

    let (kind, severity, suggested_action) = if is_streaming && region == "domestic" && mostly_proxied {
        ("domestic_streaming_proxied", "high", "DIRECT")
    } else if is_streaming && region == "overseas" && mostly_match_proxy {
        ("overseas_streaming_match", "medium", "PROXY")
    } else if mostly_match_proxy && total_match_proxy >= threshold_bytes {
        ("match_proxy_high_traffic", "high", "DIRECT")
    } else {
        ("sustained_high_traffic", "medium", "DIRECT")
    };

    let suggested_rule = service_classifier::build_suggested_rule(
        &latest.sample_host,
        &latest.sample_process,
        &tracker.service_rule_domain,
        suggested_action,
    );

    Some(TrafficAlertItem {
        id: storage::generate_id("alert"),
        entity_key: entity_key.to_string(),
        kind: kind.to_string(),
        severity: severity.to_string(),
        title_target: tracker.title_target.clone(),
        sample_host: latest.sample_host.clone(),
        sample_process: latest.sample_process.clone(),
        service_name: tracker.service_name.clone(),
        service_category: tracker.service_category.clone(),
        service_region: tracker.service_region.clone(),
        suspected_streaming,
        rule: latest.rule_tag.clone(),
        policy: latest.policy.clone(),
        is_proxied: mostly_proxied,
        window_secs,
        window_bytes: total_bytes,
        proxy_bytes: total_proxy,
        avg_bps,
        suggested_rule,
        suggested_action: suggested_action.to_string(),
        created_at: now_secs,
        updated_at: now_secs,
    })
}

/// Ingest a batch of per-connection deltas from a single sampling tick.
pub fn ingest_batch(settings: &AppSettings, now_secs: u64, deltas: &[ConnectionDelta]) {
    let cfg = &settings.traffic_monitor;
    if !cfg.enabled || deltas.is_empty() {
        return;
    }

    // Aggregate this tick's deltas by entity_key so multi-connection CDNs coalesce cleanly
    struct TickAgg {
        service_name: Option<String>,
        service_category: Option<String>,
        service_region: Option<String>,
        service_rule_domain: String,
        title_target: String,
        up_bytes: u64,
        down_bytes: u64,
        proxy_bytes: u64,
        match_proxy_bytes: u64,
        sample_host: String,
        sample_process: String,
        rule_tag: String,
        policy: String,
        max_conn_bytes: u64,
    }

    let mut per_entity: HashMap<String, TickAgg> = HashMap::new();
    for d in deltas {
        let total = d.up_delta.saturating_add(d.down_delta);
        if total == 0 {
            continue;
        }
        let svc = service_classifier::classify_service(&d.host, &d.process, &d.rule_payload);
        let (entity_key, title_target, svc_name, svc_cat, svc_reg, svc_dom) = if let Some(m) = svc {
            (
                format!("service:{}", m.name),
                m.name.clone(),
                Some(m.name),
                Some(m.category),
                Some(m.region),
                m.rule_domain,
            )
        } else {
            let root_dom = service_classifier::extract_rule_domain(&d.host)
                .unwrap_or_else(|| d.host.clone());
            if root_dom.is_empty() || root_dom == "-" {
                continue;
            }
            (
                format!("host:{root_dom}"),
                root_dom,
                None,
                None,
                None,
                String::new(),
            )
        };

        let proxy_b = if d.is_proxied { total } else { 0 };
        let is_match = d.rule.trim().is_empty() || d.rule.trim().eq_ignore_ascii_case("MATCH");
        let match_proxy_b = if d.is_proxied && is_match { total } else { 0 };
        let rule_tag = service_classifier::format_rule_tag(&d.rule, &d.rule_payload);

        let entry = per_entity.entry(entity_key).or_insert_with(|| TickAgg {
            service_name: svc_name,
            service_category: svc_cat,
            service_region: svc_reg,
            service_rule_domain: svc_dom,
            title_target,
            up_bytes: 0,
            down_bytes: 0,
            proxy_bytes: 0,
            match_proxy_bytes: 0,
            sample_host: d.host.clone(),
            sample_process: d.process.clone(),
            rule_tag: rule_tag.clone(),
            policy: d.policy.clone(),
            max_conn_bytes: 0,
        });

        entry.up_bytes = entry.up_bytes.saturating_add(d.up_delta);
        entry.down_bytes = entry.down_bytes.saturating_add(d.down_delta);
        entry.proxy_bytes = entry.proxy_bytes.saturating_add(proxy_b);
        entry.match_proxy_bytes = entry.match_proxy_bytes.saturating_add(match_proxy_b);
        if total >= entry.max_conn_bytes {
            entry.max_conn_bytes = total;
            entry.sample_host = d.host.clone();
            entry.sample_process = d.process.clone();
            entry.rule_tag = rule_tag;
            entry.policy = d.policy.clone();
        }
    }

    if per_entity.is_empty() {
        return;
    }

    let window_secs = cfg.window_secs.clamp(20, 600);
    let cutoff = now_secs.saturating_sub(window_secs);
    let cooldown_secs = cfg.cooldown_mins.clamp(5, 1440).saturating_mul(60);

    let mut st = monitor_mutex().lock().unwrap();
    ensure_loaded(&mut st);

    let mut alerts_changed = false;
    let mut keys_to_eval = Vec::with_capacity(per_entity.len());

    for (ek, agg) in per_entity {
        if is_ignored(cfg, &ek, &agg.sample_host, agg.service_name.as_deref()) {
            continue;
        }
        let tracker = st.entities.entry(ek.clone()).or_default();
        tracker.service_name = agg.service_name;
        tracker.service_category = agg.service_category;
        tracker.service_region = agg.service_region;
        if !agg.service_rule_domain.is_empty() {
            tracker.service_rule_domain = agg.service_rule_domain;
        }
        tracker.title_target = agg.title_target;
        tracker.slices.push_back(WindowSlice {
            ts: now_secs,
            up_bytes: agg.up_bytes,
            down_bytes: agg.down_bytes,
            proxy_bytes: agg.proxy_bytes,
            match_proxy_bytes: agg.match_proxy_bytes,
            sample_host: agg.sample_host,
            sample_process: agg.sample_process,
            rule_tag: agg.rule_tag,
            policy: agg.policy,
        });
        while tracker.slices.front().map(|s| s.ts < cutoff).unwrap_or(false) {
            tracker.slices.pop_front();
        }
        keys_to_eval.push(ek);
    }

    for ek in keys_to_eval {
        if let Some(&until) = st.cooldown_until.get(&ek) {
            if now_secs < until {
                continue;
            }
        }
        let maybe_alert = st
            .entities
            .get(&ek)
            .and_then(|tr| evaluate_window(cfg, now_secs, &ek, tr));
        if let Some(alert) = maybe_alert {
            st.cooldown_until.insert(ek.clone(), now_secs.saturating_add(cooldown_secs));
            // Replace existing active alert for the same entity_key to avoid clutter
            st.alerts.retain(|a| a.entity_key != ek);
            st.alerts.insert(0, alert);
            if st.alerts.len() > MAX_ALERTS {
                st.alerts.truncate(MAX_ALERTS);
            }
            alerts_changed = true;
        }
    }

    // Periodically prune idle entities so memory stays tiny
    st.entities.retain(|_, tr| {
        while tr.slices.front().map(|s| s.ts < cutoff).unwrap_or(false) {
            tr.slices.pop_front();
        }
        !tr.slices.is_empty()
    });

    if alerts_changed {
        persist_alerts(&st.alerts);
    }
}

pub fn list_alerts() -> TrafficAlertsResponse {
    let mut st = monitor_mutex().lock().unwrap();
    ensure_loaded(&mut st);
    TrafficAlertsResponse {
        unread_count: st.alerts.len(),
        alerts: st.alerts.clone(),
    }
}

pub fn summary_counts() -> (usize, Option<String>) {
    let mut st = monitor_mutex().lock().unwrap();
    ensure_loaded(&mut st);
    (st.alerts.len(), st.alerts.first().map(|a| a.id.clone()))
}

pub fn dismiss_alert(id: Option<&str>, clear_all: bool) -> TrafficAlertsResponse {
    let mut st = monitor_mutex().lock().unwrap();
    ensure_loaded(&mut st);
    if clear_all {
        st.alerts.clear();
    } else if let Some(target_id) = id {
        st.alerts.retain(|a| a.id != target_id);
    }
    persist_alerts(&st.alerts);
    TrafficAlertsResponse {
        unread_count: st.alerts.len(),
        alerts: st.alerts.clone(),
    }
}

pub fn remove_alerts_for_key(entity_key: &str) -> TrafficAlertsResponse {
    let mut st = monitor_mutex().lock().unwrap();
    ensure_loaded(&mut st);
    let key_low = entity_key.trim().to_ascii_lowercase();
    st.alerts.retain(|a| {
        a.entity_key.to_ascii_lowercase() != key_low
            && a.sample_host.to_ascii_lowercase() != key_low
    });
    st.entities.remove(entity_key);
    persist_alerts(&st.alerts);
    TrafficAlertsResponse {
        unread_count: st.alerts.len(),
        alerts: st.alerts.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_cfg() -> TrafficMonitorConfig {
        TrafficMonitorConfig {
            enabled: true,
            proxy_only: true,
            window_secs: 60,
            threshold_mb: 20,
            cooldown_mins: 60,
            notify_system: true,
            ignored_keys: Vec::new(),
        }
    }

    #[test]
    fn detects_domestic_streaming_proxied_across_sustained_window() {
        let cfg = make_cfg();
        let mut tracker = EntityTracker {
            service_name: Some("Bilibili".into()),
            service_category: Some("streaming".into()),
            service_region: Some("domestic".into()),
            service_rule_domain: "bilivideo.com".into(),
            title_target: "Bilibili".into(),
            slices: VecDeque::new(),
        };

        // 5 ticks over 25 seconds, 5MB each = 25MB (> 20MB threshold)
        for i in 0..5u64 {
            tracker.slices.push_back(WindowSlice {
                ts: 1000 + i * 5,
                up_bytes: 40_000,
                down_bytes: 5 * 1024 * 1024,
                proxy_bytes: 5 * 1024 * 1024 + 40_000,
                match_proxy_bytes: 5 * 1024 * 1024 + 40_000,
                sample_host: "upos-sz-mirrorcos.bilivideo.com".into(),
                sample_process: "Safari".into(),
                rule_tag: "MATCH".into(),
                policy: "PROXY".into(),
            });
        }

        let alert = evaluate_window(&cfg, 1020, "service:Bilibili", &tracker)
            .expect("should trigger domestic streaming proxied alert");
        assert_eq!(alert.kind, "domestic_streaming_proxied");
        assert_eq!(alert.severity, "high");
        assert_eq!(alert.suggested_action, "DIRECT");
        assert_eq!(alert.suggested_rule, "DOMAIN-SUFFIX,bilivideo.com,DIRECT");
    }

    #[test]
    fn ignores_single_spike_without_sustained_duration() {
        let cfg = make_cfg();
        let mut tracker = EntityTracker {
            service_name: None,
            service_category: None,
            service_region: None,
            service_rule_domain: String::new(),
            title_target: "cdn.example.com".into(),
            slices: VecDeque::new(),
        };
        tracker.slices.push_back(WindowSlice {
            ts: 1000,
            up_bytes: 1000,
            down_bytes: 30 * 1024 * 1024,
            proxy_bytes: 30 * 1024 * 1024,
            match_proxy_bytes: 30 * 1024 * 1024,
            sample_host: "cdn.example.com".into(),
            sample_process: "curl".into(),
            rule_tag: "MATCH".into(),
            policy: "PROXY".into(),
        });
        assert!(evaluate_window(&cfg, 1000, "host:example.com", &tracker).is_none());
    }

    #[test]
    fn detects_match_proxy_high_traffic_for_unknown_host() {
        let cfg = make_cfg();
        let mut tracker = EntityTracker {
            service_name: None,
            service_category: None,
            service_region: None,
            service_rule_domain: String::new(),
            title_target: "bigdownload.org".into(),
            slices: VecDeque::new(),
        };
        for i in 0..5u64 {
            tracker.slices.push_back(WindowSlice {
                ts: 2000 + i * 6,
                up_bytes: 20_000,
                down_bytes: 6 * 1024 * 1024,
                proxy_bytes: 6 * 1024 * 1024 + 20_000,
                match_proxy_bytes: 6 * 1024 * 1024 + 20_000,
                sample_host: "dl1.bigdownload.org".into(),
                sample_process: "Chrome".into(),
                rule_tag: "MATCH".into(),
                policy: "PROXY".into(),
            });
        }
        let alert = evaluate_window(&cfg, 2024, "host:bigdownload.org", &tracker)
            .expect("should trigger match_proxy_high_traffic");
        assert_eq!(alert.kind, "match_proxy_high_traffic");
        assert!(alert.suspected_streaming);
        assert_eq!(alert.suggested_rule, "DOMAIN-SUFFIX,bigdownload.org,DIRECT");
    }
}