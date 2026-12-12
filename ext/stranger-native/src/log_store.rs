use crate::models::LogEntry;
use crate::storage;
use serde::Serialize;
use std::collections::VecDeque;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

struct LogStoreState {
    loaded: bool,
    next_id: u64,
    entries: VecDeque<LogEntry>,
}

impl Default for LogStoreState {
    fn default() -> Self {
        Self {
            loaded: false,
            next_id: 1,
            entries: VecDeque::with_capacity(1024),
        }
    }
}

static LOG_STORE: OnceLock<Mutex<LogStoreState>> = OnceLock::new();

fn store() -> &'static Mutex<LogStoreState> {
    LOG_STORE.get_or_init(|| Mutex::new(LogStoreState::default()))
}

fn logs_dir() -> PathBuf {
    let d = storage::data_dir().join("logs");
    let _ = fs::create_dir_all(&d);
    d
}

fn current_log_path() -> PathBuf {
    logs_dir().join("stranger.log")
}

fn previous_log_path() -> PathBuf {
    logs_dir().join("stranger.log.1")
}

fn sanitize_max_entries(n: usize) -> usize {
    n.clamp(100, 10_000)
}

fn sanitize_max_disk_bytes(mb: u32) -> u64 {
    (mb.clamp(1, 50) as u64) * 1024 * 1024
}

fn parse_log_line(line: &str, id: u64) -> Option<LogEntry> {
    let mut parts = line.splitn(3, '\t');
    let ts = parts.next()?.trim().parse::<u64>().ok()?;
    let level = parts.next()?.trim().to_string();
    let payload = parts.next()?.to_string();
    Some(LogEntry {
        id,
        ts,
        level,
        payload,
    })
}

fn ensure_loaded(st: &mut LogStoreState, max_entries: usize) {
    if st.loaded {
        return;
    }
    st.loaded = true;
    let cap = sanitize_max_entries(max_entries);
    for path in [previous_log_path(), current_log_path()] {
        if let Ok(raw) = fs::read_to_string(&path) {
            for line in raw.lines() {
                if let Some(entry) = parse_log_line(line, st.next_id) {
                    st.next_id += 1;
                    if st.entries.len() >= cap {
                        st.entries.pop_front();
                    }
                    st.entries.push_back(entry);
                }
            }
        }
    }
}

fn rotate_if_needed(current: &Path, previous: &Path, single_file_limit: u64) {
    if let Ok(meta) = fs::metadata(current) {
        if meta.len() >= single_file_limit {
            let _ = fs::remove_file(previous);
            let _ = fs::rename(current, previous);
        }
    }
}

fn append_to_disk(entry: &LogEntry, max_disk_mb: u32) {
    let total_limit = sanitize_max_disk_bytes(max_disk_mb);
    let per_file_limit = (total_limit / 2).max(256 * 1024);
    let cur = current_log_path();
    let prev = previous_log_path();
    rotate_if_needed(&cur, &prev, per_file_limit);

    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&cur) {
        let clean_payload = entry.payload.replace(['\r', '\n'], " ");
        let _ = writeln!(f, "{}\t{}\t{}", entry.ts, entry.level, clean_payload);
    }
}

pub fn push(level: String, payload: String, max_entries: usize, max_disk_mb: u32) {
    let cap = sanitize_max_entries(max_entries);
    let mut st = store().lock().unwrap();
    ensure_loaded(&mut st, cap);
    let id = st.next_id;
    st.next_id += 1;
    let entry = LogEntry {
        id,
        ts: storage::now_secs(),
        level,
        payload,
    };
    while st.entries.len() >= cap {
        st.entries.pop_front();
    }
    st.entries.push_back(entry.clone());
    drop(st);

    append_to_disk(&entry, max_disk_mb);
}

pub fn enforce_limits(max_entries: usize, max_disk_mb: u32) {
    let cap = sanitize_max_entries(max_entries);
    let mut st = store().lock().unwrap();
    ensure_loaded(&mut st, cap);
    while st.entries.len() > cap {
        st.entries.pop_front();
    }
    drop(st);

    let per_file_limit = (sanitize_max_disk_bytes(max_disk_mb) / 2).max(256 * 1024);
    rotate_if_needed(&current_log_path(), &previous_log_path(), per_file_limit);
}

pub fn snapshot(max_entries: usize) -> Vec<LogEntry> {
    let cap = sanitize_max_entries(max_entries);
    let mut st = store().lock().unwrap();
    ensure_loaded(&mut st, cap);
    while st.entries.len() > cap {
        st.entries.pop_front();
    }
    st.entries.iter().cloned().collect()
}

pub fn clear() {
    let mut st = store().lock().unwrap();
    st.loaded = true;
    st.entries.clear();
    drop(st);
    let _ = fs::remove_file(current_log_path());
    let _ = fs::remove_file(previous_log_path());
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogStorageStats {
    pub memory_count: usize,
    pub max_entries: usize,
    pub disk_bytes: u64,
    pub max_disk_bytes: u64,
}

pub fn stats(max_entries: usize, max_disk_mb: u32) -> LogStorageStats {
    let cap = sanitize_max_entries(max_entries);
    let mut st = store().lock().unwrap();
    ensure_loaded(&mut st, cap);
    let memory_count = st.entries.len();
    drop(st);

    let disk_bytes = [current_log_path(), previous_log_path()]
        .iter()
        .filter_map(|p| fs::metadata(p).ok().map(|m| m.len()))
        .sum();

    LogStorageStats {
        memory_count,
        max_entries: cap,
        disk_bytes,
        max_disk_bytes: sanitize_max_disk_bytes(max_disk_mb),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rotates_log_file_when_reaching_limit() {
        let dir = std::env::temp_dir().join(format!("stranger_log_test_{}", storage::now_secs()));
        let _ = fs::create_dir_all(&dir);
        let cur = dir.join("cur.log");
        let prev = dir.join("prev.log");
        fs::write(&cur, vec![b'a'; 1024]).unwrap();
        rotate_if_needed(&cur, &prev, 512);
        assert!(!cur.exists());
        assert!(prev.exists());
        assert_eq!(fs::metadata(&prev).unwrap().len(), 1024);
        let _ = fs::remove_dir_all(&dir);
    }
}