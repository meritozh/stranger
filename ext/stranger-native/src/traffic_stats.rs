use crate::service_classifier;
use crate::storage;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

const MAX_RETENTION_HOURS: u64 = 7 * 24; // 7 days = 168 hourly buckets
const MAX_KEYS_PER_HOUR: usize = 300;
const FLUSH_INTERVAL_SECS: u64 = 15;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficBucket {
    pub upload: u64,
    pub download: u64,
    pub connections: u64,
    #[serde(default)]
    pub proxy_upload: u64,
    #[serde(default)]
    pub proxy_download: u64,
    #[serde(default)]
    pub match_proxy_bytes: u64,
    #[serde(default)]
    pub last_rule: String,
    #[serde(default)]
    pub last_policy: String,
    #[serde(default)]
    pub service_name: String,
    #[serde(default)]
    pub service_category: String,
    #[serde(default)]
    pub service_region: String,
    #[serde(default)]
    pub rule_domain: String,
}

impl TrafficBucket {
    pub fn total(&self) -> u64 {
        self.upload.saturating_add(self.download)
    }

    pub fn proxy_total(&self) -> u64 {
        self.proxy_upload.saturating_add(self.proxy_download)
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HourlyTraffic {
    pub hour_ts: u64,
    #[serde(default)]
    pub by_process: HashMap<String, TrafficBucket>,
    #[serde(default)]
    pub by_host: HashMap<String, TrafficBucket>,
    #[serde(default)]
    pub by_service: HashMap<String, TrafficBucket>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersistedTrafficStore {
    #[serde(default)]
    hours: Vec<HourlyTraffic>,
}

struct TrafficStatsState {
    loaded: bool,
    dirty: bool,
    last_flush_secs: u64,
    hours: HashMap<u64, HourlyTraffic>,
}

impl Default for TrafficStatsState {
    fn default() -> Self {
        Self {
            loaded: false,
            dirty: false,
            last_flush_secs: 0,
            hours: HashMap::new(),
        }
    }
}

static STATS: OnceLock<Mutex<TrafficStatsState>> = OnceLock::new();

fn stats_mutex() -> &'static Mutex<TrafficStatsState> {
    STATS.get_or_init(|| Mutex::new(TrafficStatsState::default()))
}

fn stats_file_path() -> PathBuf {
    storage::data_dir().join("traffic_stats.json")
}

fn current_hour_ts(now_secs: u64) -> u64 {
    (now_secs / 3600) * 3600
}

fn ensure_loaded(st: &mut TrafficStatsState) {
    if st.loaded {
        return;
    }
    st.loaded = true;
    let path = stats_file_path();
    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(parsed) = serde_json::from_str::<PersistedTrafficStore>(&raw) {
            for h in parsed.hours {
                st.hours.insert(h.hour_ts, h);
            }
        }
    }
    prune_old_hours(st, storage::now_secs());
}

fn prune_old_hours(st: &mut TrafficStatsState, now_secs: u64) {
    let cutoff = current_hour_ts(now_secs).saturating_sub(MAX_RETENTION_HOURS * 3600);
    st.hours.retain(|&ts, _| ts >= cutoff);
}

fn trim_map_top_n(map: &mut HashMap<String, TrafficBucket>, limit: usize) {
    if map.len() <= limit {
        return;
    }
    let mut entries: Vec<(String, u64)> = map
        .iter()
        .map(|(k, v)| (k.clone(), v.total()))
        .collect();
    entries.sort_by(|a, b| b.1.cmp(&a.1));
    let keep: std::collections::HashSet<String> = entries
        .into_iter()
        .take(limit)
        .map(|(k, _)| k)
        .collect();
    map.retain(|k, _| keep.contains(k));
}

fn flush_if_needed(st: &mut TrafficStatsState, now_secs: u64, force: bool) {
    if !st.dirty && !force {
        return;
    }
    if !force && now_secs.saturating_sub(st.last_flush_secs) < FLUSH_INTERVAL_SECS {
        return;
    }
    prune_old_hours(st, now_secs);
    for h in st.hours.values_mut() {
        trim_map_top_n(&mut h.by_process, MAX_KEYS_PER_HOUR);
        trim_map_top_n(&mut h.by_host, MAX_KEYS_PER_HOUR);
        trim_map_top_n(&mut h.by_service, MAX_KEYS_PER_HOUR);
    }
    let mut hours_vec: Vec<HourlyTraffic> = st.hours.values().cloned().collect();
    hours_vec.sort_by_key(|h| h.hour_ts);
    let persisted = PersistedTrafficStore { hours: hours_vec };
    if let Ok(json) = serde_json::to_string(&persisted) {
        let path = stats_file_path();
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, &path);
        }
    }
    st.dirty = false;
    st.last_flush_secs = now_secs;
}

#[derive(Debug, Clone)]
pub struct TrafficDeltaInput<'a> {
    pub process: &'a str,
    pub host: &'a str,
    pub up_delta: u64,
    pub down_delta: u64,
    pub is_new_conn: bool,
    pub is_proxied: bool,
    pub rule: &'a str,
    pub rule_payload: &'a str,
    pub policy: &'a str,
}

fn apply_delta_to_bucket(
    e: &mut TrafficBucket,
    input: &TrafficDeltaInput<'_>,
    rule_tag: &str,
    svc: Option<&service_classifier::ServiceMatch>,
    fallback_rule_domain: Option<&str>,
) {
    e.upload = e.upload.saturating_add(input.up_delta);
    e.download = e.download.saturating_add(input.down_delta);
    if input.is_new_conn {
        e.connections = e.connections.saturating_add(1);
    }
    if input.is_proxied {
        e.proxy_upload = e.proxy_upload.saturating_add(input.up_delta);
        e.proxy_download = e.proxy_download.saturating_add(input.down_delta);
        let is_match = input.rule.trim().is_empty() || input.rule.trim().eq_ignore_ascii_case("MATCH");
        if is_match {
            e.match_proxy_bytes = e
                .match_proxy_bytes
                .saturating_add(input.up_delta.saturating_add(input.down_delta));
        }
    }
    if !rule_tag.is_empty() {
        e.last_rule = rule_tag.to_string();
    }
    if !input.policy.trim().is_empty() {
        e.last_policy = input.policy.trim().to_string();
    }
    if let Some(m) = svc {
        e.service_name = m.name.clone();
        e.service_category = m.category.clone();
        e.service_region = m.region.clone();
        if !m.rule_domain.is_empty() {
            e.rule_domain = m.rule_domain.clone();
        }
    } else if e.rule_domain.is_empty() {
        if let Some(dom) = fallback_rule_domain {
            e.rule_domain = dom.to_string();
        }
    }
}

pub fn record_delta(input: &TrafficDeltaInput<'_>) {
    if input.up_delta == 0 && input.down_delta == 0 && !input.is_new_conn {
        return;
    }
    let now = storage::now_secs();
    let hour = current_hour_ts(now);

    let svc = service_classifier::classify_service(input.host, input.process, input.rule_payload);
    let rule_tag = service_classifier::format_rule_tag(input.rule, input.rule_payload);
    let fallback_dom = service_classifier::extract_rule_domain(input.host);

    let mut st = stats_mutex().lock().unwrap();
    ensure_loaded(&mut st);

    let bucket = st.hours.entry(hour).or_insert_with(|| HourlyTraffic {
        hour_ts: hour,
        by_process: HashMap::new(),
        by_host: HashMap::new(),
        by_service: HashMap::new(),
    });

    #[cfg(not(target_os = "ios"))]
    if !input.process.is_empty() {
        let e = bucket.by_process.entry(input.process.to_string()).or_default();
        apply_delta_to_bucket(e, input, &rule_tag, svc.as_ref(), fallback_dom.as_deref());
    }

    if !input.host.is_empty() && input.host != "-" {
        let e = bucket.by_host.entry(input.host.to_string()).or_default();
        apply_delta_to_bucket(e, input, &rule_tag, svc.as_ref(), fallback_dom.as_deref());
    }

    let service_key = if let Some(ref m) = svc {
        m.name.clone()
    } else if let Some(ref dom) = fallback_dom {
        dom.clone()
    } else if !input.host.is_empty() && input.host != "-" {
        input.host.to_string()
    } else {
        String::new()
    };

    if !service_key.is_empty() {
        let e = bucket.by_service.entry(service_key).or_default();
        apply_delta_to_bucket(e, input, &rule_tag, svc.as_ref(), fallback_dom.as_deref());
    }

    st.dirty = true;
    flush_if_needed(&mut st, now, false);
}

pub fn clear() {
    let now = storage::now_secs();
    let mut st = stats_mutex().lock().unwrap();
    st.loaded = true;
    st.hours.clear();
    st.dirty = true;
    flush_if_needed(&mut st, now, true);
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficRankItem {
    pub name: String,
    pub upload: u64,
    pub download: u64,
    pub total: u64,
    pub connections: u64,
    pub share_pct: f64,
    pub proxy_bytes: u64,
    pub proxy_pct: f64,
    pub match_proxy_bytes: u64,
    pub service_name: Option<String>,
    pub service_category: Option<String>,
    pub service_region: Option<String>,
    pub last_rule: String,
    pub last_policy: String,
    pub suggested_rule_domain: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficStatsReport {
    pub range_days: u32,
    pub group_by: String,
    pub filter: String,
    pub total_upload: u64,
    pub total_download: u64,
    pub total_bytes: u64,
    pub total_connections: u64,
    pub proxy_bytes: u64,
    pub streaming_bytes: u64,
    pub match_proxy_bytes: u64,
    pub items: Vec<TrafficRankItem>,
}

fn merge_bucket(dst: &mut TrafficBucket, src: &TrafficBucket) {
    dst.upload = dst.upload.saturating_add(src.upload);
    dst.download = dst.download.saturating_add(src.download);
    dst.connections = dst.connections.saturating_add(src.connections);
    dst.proxy_upload = dst.proxy_upload.saturating_add(src.proxy_upload);
    dst.proxy_download = dst.proxy_download.saturating_add(src.proxy_download);
    dst.match_proxy_bytes = dst.match_proxy_bytes.saturating_add(src.match_proxy_bytes);
    if !src.last_rule.is_empty() {
        dst.last_rule = src.last_rule.clone();
    }
    if !src.last_policy.is_empty() {
        dst.last_policy = src.last_policy.clone();
    }
    if !src.service_name.is_empty() {
        dst.service_name = src.service_name.clone();
        dst.service_category = src.service_category.clone();
        dst.service_region = src.service_region.clone();
    }
    if !src.rule_domain.is_empty() {
        dst.rule_domain = src.rule_domain.clone();
    }
}

fn aggregate_hours(
    hours: &HashMap<u64, HourlyTraffic>,
    now_secs: u64,
    range_days: u32,
    group_by: &str,
    filter: &str,
    sort_by: &str,
    descending: bool,
    query: &str,
) -> TrafficStatsReport {
    let days = match range_days {
        1 | 3 | 7 => range_days,
        _ => 1,
    };
    let normalized_group = match group_by {
        "process" => "process",
        "service" => "service",
        _ => "host",
    };
    let normalized_filter = match filter {
        "streaming" | "proxied" | "match_proxy" => filter,
        _ => "all",
    };

    let cutoff = current_hour_ts(now_secs).saturating_sub((days as u64) * 24 * 3600);
    let mut merged: HashMap<String, TrafficBucket> = HashMap::new();

    // Sort hours chronologically so last_rule / last_policy reflect the newest bucket
    let mut ordered_hours: Vec<(u64, &HourlyTraffic)> = hours
        .iter()
        .filter(|(ts, _)| **ts >= cutoff)
        .map(|(ts, h)| (*ts, h))
        .collect();
    ordered_hours.sort_by_key(|(ts, _)| *ts);

    for (_ts, hour) in ordered_hours {
        if normalized_group == "service" && hour.by_service.is_empty() && !hour.by_host.is_empty() {
            // Backfill legacy hourly buckets that predate `by_service`
            for (host_name, b) in &hour.by_host {
                let svc = service_classifier::classify_service(host_name, "", "");
                let key = svc
                    .as_ref()
                    .map(|m| m.name.clone())
                    .or_else(|| service_classifier::extract_rule_domain(host_name))
                    .unwrap_or_else(|| host_name.clone());
                let entry = merged.entry(key).or_default();
                merge_bucket(entry, b);
                if let Some(m) = svc {
                    entry.service_name = m.name;
                    entry.service_category = m.category;
                    entry.service_region = m.region;
                    if !m.rule_domain.is_empty() {
                        entry.rule_domain = m.rule_domain;
                    }
                }
            }
            continue;
        }

        let src = match normalized_group {
            "process" => &hour.by_process,
            "service" => &hour.by_service,
            _ => &hour.by_host,
        };
        for (name, b) in src {
            let entry = merged.entry(name.clone()).or_default();
            merge_bucket(entry, b);
            // Retroactively classify legacy host entries that didn't have service metadata yet
            if entry.service_name.is_empty() && normalized_group != "process" {
                if let Some(m) = service_classifier::classify_service(name, "", "") {
                    entry.service_name = m.name;
                    entry.service_category = m.category;
                    entry.service_region = m.region;
                    if entry.rule_domain.is_empty() && !m.rule_domain.is_empty() {
                        entry.rule_domain = m.rule_domain;
                    }
                }
            }
        }
    }

    let mut total_upload = 0u64;
    let mut total_download = 0u64;
    let mut total_connections = 0u64;
    let mut proxy_bytes = 0u64;
    let mut streaming_bytes = 0u64;
    let mut match_proxy_bytes = 0u64;

    for b in merged.values() {
        total_upload = total_upload.saturating_add(b.upload);
        total_download = total_download.saturating_add(b.download);
        total_connections = total_connections.saturating_add(b.connections);
        proxy_bytes = proxy_bytes.saturating_add(b.proxy_total());
        match_proxy_bytes = match_proxy_bytes.saturating_add(b.match_proxy_bytes);
        if b.service_category == "streaming" {
            streaming_bytes = streaming_bytes.saturating_add(b.total());
        }
    }
    let total_bytes = total_upload.saturating_add(total_download);

    let q = query.trim().to_ascii_lowercase();
    let mut items: Vec<TrafficRankItem> = merged
        .into_iter()
        .filter(|(name, b)| {
            let pass_filter = match normalized_filter {
                "streaming" => b.service_category == "streaming",
                "proxied" => b.proxy_total() > 0,
                "match_proxy" => b.match_proxy_bytes > 0,
                _ => true,
            };
            if !pass_filter {
                return false;
            }
            if q.is_empty() {
                return true;
            }
            name.to_ascii_lowercase().contains(&q)
                || b.service_name.to_ascii_lowercase().contains(&q)
                || b.last_rule.to_ascii_lowercase().contains(&q)
                || b.last_policy.to_ascii_lowercase().contains(&q)
        })
        .map(|(name, b)| {
            let total = b.total();
            let pbytes = b.proxy_total();
            let share_pct = if total_bytes > 0 {
                ((total as f64) * 1000.0 / (total_bytes as f64)).round() / 10.0
            } else {
                0.0
            };
            let proxy_pct = if total > 0 {
                ((pbytes as f64) * 1000.0 / (total as f64)).round() / 10.0
            } else {
                0.0
            };
            let suggested_rule_domain = if !b.rule_domain.is_empty() {
                Some(b.rule_domain)
            } else if normalized_group != "process" {
                service_classifier::extract_rule_domain(&name)
            } else {
                None
            };
            TrafficRankItem {
                name,
                upload: b.upload,
                download: b.download,
                total,
                connections: b.connections,
                share_pct,
                proxy_bytes: pbytes,
                proxy_pct,
                match_proxy_bytes: b.match_proxy_bytes,
                service_name: if b.service_name.is_empty() { None } else { Some(b.service_name) },
                service_category: if b.service_category.is_empty() { None } else { Some(b.service_category) },
                service_region: if b.service_region.is_empty() { None } else { Some(b.service_region) },
                last_rule: b.last_rule,
                last_policy: b.last_policy,
                suggested_rule_domain,
            }
        })
        .collect();

    items.sort_by(|a, b| {
        let ord = match sort_by {
            "download" => a.download.cmp(&b.download),
            "upload" => a.upload.cmp(&b.upload),
            "proxy" => a.proxy_bytes.cmp(&b.proxy_bytes),
            "connections" => a.connections.cmp(&b.connections),
            "name" => a.name.cmp(&b.name),
            _ => a.total.cmp(&b.total),
        };
        let ordered = if descending { ord.reverse() } else { ord };
        ordered.then_with(|| b.total.cmp(&a.total)).then_with(|| a.name.cmp(&b.name))
    });

    items.truncate(200);

    TrafficStatsReport {
        range_days: days,
        group_by: normalized_group.into(),
        filter: normalized_filter.into(),
        total_upload,
        total_download,
        total_bytes,
        total_connections,
        proxy_bytes,
        streaming_bytes,
        match_proxy_bytes,
        items,
    }
}

pub fn query(
    range_days: u32,
    group_by: &str,
    filter: &str,
    sort_by: &str,
    descending: bool,
    query_text: &str,
) -> TrafficStatsReport {
    #[cfg(target_os = "ios")]
    let group_by = if group_by == "service" { "service" } else { "host" };
    let now = storage::now_secs();
    let mut st = stats_mutex().lock().unwrap();
    ensure_loaded(&mut st);
    flush_if_needed(&mut st, now, false);
    aggregate_hours(
        &st.hours,
        now,
        range_days,
        group_by,
        filter,
        sort_by,
        descending,
        query_text,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregates_and_filters_by_time_window_and_streaming() {
        let now = 1_700_000_000u64;
        let h_now = current_hour_ts(now);
        let h_2d = h_now - 48 * 3600;
        let h_5d = h_now - 120 * 3600;
        let h_9d = h_now - 216 * 3600;

        let mut hours = HashMap::new();
        for (ts, host, down, up, proxied) in [
            (h_now, "api.openai.com", 5000u64, 1000u64, true),
            (h_2d, "rr1---sn-a.googlevideo.com", 20000, 500, true),
            (h_5d, "github.com", 8000, 4000, false),
            (h_9d, "expired.example", 99999, 99999, true),
        ] {
            let mut by_host = HashMap::new();
            by_host.insert(
                host.to_string(),
                TrafficBucket {
                    upload: up,
                    download: down,
                    connections: 2,
                    proxy_upload: if proxied { up } else { 0 },
                    proxy_download: if proxied { down } else { 0 },
                    match_proxy_bytes: if proxied { up + down } else { 0 },
                    last_rule: "MATCH".into(),
                    last_policy: if proxied { "PROXY".into() } else { "DIRECT".into() },
                    ..Default::default()
                },
            );
            hours.insert(
                ts,
                HourlyTraffic {
                    hour_ts: ts,
                    by_process: HashMap::new(),
                    by_host,
                    by_service: HashMap::new(),
                },
            );
        }

        let r1 = aggregate_hours(&hours, now, 1, "host", "all", "download", true, "");
        assert_eq!(r1.items.len(), 1);
        assert_eq!(r1.items[0].name, "api.openai.com");

        let r3_stream = aggregate_hours(&hours, now, 3, "service", "streaming", "download", true, "");
        assert_eq!(r3_stream.items.len(), 1);
        assert_eq!(r3_stream.items[0].name, "YouTube");
        assert_eq!(r3_stream.items[0].service_category.as_deref(), Some("streaming"));
        assert_eq!(r3_stream.streaming_bytes, 20500);

        let r7 = aggregate_hours(&hours, now, 7, "host", "all", "upload", true, "");
        assert_eq!(r7.items.len(), 3);
        assert_eq!(r7.items[0].name, "github.com");
        assert!(!r7.items.iter().any(|i| i.name == "expired.example"));
    }
}