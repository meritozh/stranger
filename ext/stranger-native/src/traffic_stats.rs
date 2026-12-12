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
}

impl TrafficBucket {
    pub fn total(&self) -> u64 {
        self.upload.saturating_add(self.download)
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

pub fn record_delta(
    process: &str,
    host: &str,
    up_delta: u64,
    down_delta: u64,
    is_new_conn: bool,
) {
    if up_delta == 0 && down_delta == 0 && !is_new_conn {
        return;
    }
    let now = storage::now_secs();
    let hour = current_hour_ts(now);

    let mut st = stats_mutex().lock().unwrap();
    ensure_loaded(&mut st);

    let bucket = st.hours.entry(hour).or_insert_with(|| HourlyTraffic {
        hour_ts: hour,
        by_process: HashMap::new(),
        by_host: HashMap::new(),
    });

    #[cfg(not(target_os = "ios"))]
    if !process.is_empty() {
        let e = bucket.by_process.entry(process.to_string()).or_default();
        e.upload = e.upload.saturating_add(up_delta);
        e.download = e.download.saturating_add(down_delta);
        if is_new_conn {
            e.connections = e.connections.saturating_add(1);
        }
    }
    #[cfg(target_os = "ios")]
    let _ = process;

    if !host.is_empty() && host != "-" {
        let e = bucket.by_host.entry(host.to_string()).or_default();
        e.upload = e.upload.saturating_add(up_delta);
        e.download = e.download.saturating_add(down_delta);
        if is_new_conn {
            e.connections = e.connections.saturating_add(1);
        }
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
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficStatsReport {
    pub range_days: u32,
    pub group_by: String,
    pub total_upload: u64,
    pub total_download: u64,
    pub total_bytes: u64,
    pub total_connections: u64,
    pub items: Vec<TrafficRankItem>,
}

fn aggregate_hours(
    hours: &HashMap<u64, HourlyTraffic>,
    now_secs: u64,
    range_days: u32,
    group_by: &str,
    sort_by: &str,
    descending: bool,
    query: &str,
) -> TrafficStatsReport {
    let days = match range_days {
        1 | 3 | 7 => range_days,
        _ => 1,
    };
    let cutoff = current_hour_ts(now_secs).saturating_sub((days as u64) * 24 * 3600);
    let mut merged: HashMap<String, TrafficBucket> = HashMap::new();

    for (&ts, hour) in hours {
        if ts < cutoff {
            continue;
        }
        let src = if group_by == "host" {
            &hour.by_host
        } else {
            &hour.by_process
        };
        for (name, b) in src {
            let entry = merged.entry(name.clone()).or_default();
            entry.upload = entry.upload.saturating_add(b.upload);
            entry.download = entry.download.saturating_add(b.download);
            entry.connections = entry.connections.saturating_add(b.connections);
        }
    }

    let mut total_upload = 0u64;
    let mut total_download = 0u64;
    let mut total_connections = 0u64;
    for b in merged.values() {
        total_upload = total_upload.saturating_add(b.upload);
        total_download = total_download.saturating_add(b.download);
        total_connections = total_connections.saturating_add(b.connections);
    }
    let total_bytes = total_upload.saturating_add(total_download);

    let q = query.trim().to_ascii_lowercase();
    let mut items: Vec<TrafficRankItem> = merged
        .into_iter()
        .filter(|(name, _)| q.is_empty() || name.to_ascii_lowercase().contains(&q))
        .map(|(name, b)| {
            let total = b.total();
            let share_pct = if total_bytes > 0 {
                ((total as f64) * 1000.0 / (total_bytes as f64)).round() / 10.0
            } else {
                0.0
            };
            TrafficRankItem {
                name,
                upload: b.upload,
                download: b.download,
                total,
                connections: b.connections,
                share_pct,
            }
        })
        .collect();

    items.sort_by(|a, b| {
        let ord = match sort_by {
            "download" => a.download.cmp(&b.download),
            "upload" => a.upload.cmp(&b.upload),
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
        group_by: if group_by == "host" { "host" } else { "process" }.into(),
        total_upload,
        total_download,
        total_bytes,
        total_connections,
        items,
    }
}

pub fn query(
    range_days: u32,
    group_by: &str,
    sort_by: &str,
    descending: bool,
    query_text: &str,
) -> TrafficStatsReport {
    #[cfg(target_os = "ios")]
    let group_by = {
        let _ = group_by;
        "host"
    };
    let now = storage::now_secs();
    let mut st = stats_mutex().lock().unwrap();
    ensure_loaded(&mut st);
    flush_if_needed(&mut st, now, false);
    aggregate_hours(
        &st.hours,
        now,
        range_days,
        group_by,
        sort_by,
        descending,
        query_text,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregates_and_filters_by_time_window() {
        let now = 1_700_000_000u64;
        let h_now = current_hour_ts(now);
        let h_2d = h_now - 48 * 3600;
        let h_5d = h_now - 120 * 3600;
        let h_9d = h_now - 216 * 3600;

        let mut hours = HashMap::new();
        for (ts, host, down, up) in [
            (h_now, "api.openai.com", 5000u64, 1000u64),
            (h_2d, "cdn.youtube.com", 20000, 500),
            (h_5d, "github.com", 8000, 4000),
            (h_9d, "expired.example", 99999, 99999),
        ] {
            let mut by_host = HashMap::new();
            by_host.insert(
                host.to_string(),
                TrafficBucket {
                    upload: up,
                    download: down,
                    connections: 2,
                },
            );
            hours.insert(
                ts,
                HourlyTraffic {
                    hour_ts: ts,
                    by_process: HashMap::new(),
                    by_host,
                },
            );
        }

        let r1 = aggregate_hours(&hours, now, 1, "host", "download", true, "");
        assert_eq!(r1.items.len(), 1);
        assert_eq!(r1.items[0].name, "api.openai.com");

        let r3 = aggregate_hours(&hours, now, 3, "host", "download", true, "");
        assert_eq!(r3.items.len(), 2);
        assert_eq!(r3.items[0].name, "cdn.youtube.com");

        let r7 = aggregate_hours(&hours, now, 7, "host", "upload", true, "");
        assert_eq!(r7.items.len(), 3);
        assert_eq!(r7.items[0].name, "github.com");
        assert!(!r7.items.iter().any(|i| i.name == "expired.example"));
    }
}