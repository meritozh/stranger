use crate::models::{AppSettings, LogEntry, TelemetrySnapshot, TrafficPoint};
use crate::storage;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

struct TelemetryState {
    target_url: String,
    target_secret: String,
    running_threads: bool,
    up: u64,
    down: u64,
    memory: u64,
    history: VecDeque<TrafficPoint>,
    logs: VecDeque<LogEntry>,
    next_log_id: u64,
}

impl Default for TelemetryState {
    fn default() -> Self {
        Self {
            target_url: String::new(),
            target_secret: String::new(),
            running_threads: false,
            up: 0,
            down: 0,
            memory: 0,
            history: VecDeque::with_capacity(64),
            logs: VecDeque::with_capacity(320),
            next_log_id: 1,
        }
    }
}

static TELEMETRY: OnceLock<Mutex<TelemetryState>> = OnceLock::new();

fn telemetry_state() -> &'static Mutex<TelemetryState> {
    TELEMETRY.get_or_init(|| Mutex::new(TelemetryState::default()))
}

pub fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn agent(timeout_secs: u64) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(3))
        .timeout_read(Duration::from_secs(timeout_secs))
        .timeout_write(Duration::from_secs(5))
        .build()
}

fn with_auth(req: ureq::Request, secret: &str) -> ureq::Request {
    if secret.is_empty() {
        req
    } else {
        req.set("Authorization", &format!("Bearer {secret}"))
    }
}

pub fn get_json(settings: &AppSettings, path: &str, timeout_secs: u64) -> Result<Value, String> {
    let url = format!("{}{}", settings.controller_base_url(), path);
    let req = with_auth(agent(timeout_secs).get(&url), &settings.controller_secret);
    let resp = req.call().map_err(|e| format!("请求 {path} 失败: {e}"))?;
    resp.into_json::<Value>()
        .map_err(|e| format!("解析 {path} 响应失败: {e}"))
}

pub fn put_json(settings: &AppSettings, path: &str, body: Value) -> Result<Value, String> {
    let url = format!("{}{}", settings.controller_base_url(), path);
    let req = with_auth(agent(10).put(&url), &settings.controller_secret);
    let resp = req
        .send_json(body)
        .map_err(|e| format!("PUT {path} 失败: {e}"))?;
    let text = resp.into_string().unwrap_or_default();
    if text.trim().is_empty() {
        Ok(json!({ "ok": true }))
    } else {
        Ok(serde_json::from_str(&text).unwrap_or_else(|_| json!({ "raw": text })))
    }
}

pub fn patch_json(settings: &AppSettings, path: &str, body: Value) -> Result<Value, String> {
    let url = format!("{}{}", settings.controller_base_url(), path);
    let req = with_auth(agent(10).request("PATCH", &url), &settings.controller_secret);
    let resp = req
        .send_json(body)
        .map_err(|e| format!("PATCH {path} 失败: {e}"))?;
    let text = resp.into_string().unwrap_or_default();
    if text.trim().is_empty() {
        Ok(json!({ "ok": true }))
    } else {
        Ok(serde_json::from_str(&text).unwrap_or_else(|_| json!({ "raw": text })))
    }
}

pub fn delete_req(settings: &AppSettings, path: &str) -> Result<Value, String> {
    let url = format!("{}{}", settings.controller_base_url(), path);
    let req = with_auth(agent(8).delete(&url), &settings.controller_secret);
    let _ = req.call().map_err(|e| format!("DELETE {path} 失败: {e}"))?;
    Ok(json!({ "ok": true }))
}

pub fn get_version(settings: &AppSettings) -> Option<String> {
    get_json(settings, "/version", 2)
        .ok()
        .and_then(|v| v.get("version").and_then(|s| s.as_str()).map(|s| s.to_string()))
}

pub fn reload_config_file(settings: &AppSettings, path: &str) -> Result<Value, String> {
    put_json(settings, "/configs?force=true", json!({ "path": path }))
}

pub fn ensure_telemetry_collectors(settings: &AppSettings) {
    let base = settings.controller_base_url();
    let secret = settings.controller_secret.clone();
    let mut st = telemetry_state().lock().unwrap();
    st.target_url = base;
    st.target_secret = secret;
    if st.running_threads {
        return;
    }
    st.running_threads = true;
    drop(st);

    // 1. Traffic stream thread
    std::thread::spawn(|| loop {
        let (url, secret) = {
            let st = telemetry_state().lock().unwrap();
            (st.target_url.clone(), st.target_secret.clone())
        };
        if url.is_empty() {
            std::thread::sleep(Duration::from_secs(1));
            continue;
        }
        let req = with_auth(
            ureq::AgentBuilder::new()
                .timeout_connect(Duration::from_secs(2))
                .timeout_read(Duration::from_secs(15))
                .build()
                .get(&format!("{url}/traffic")),
            &secret,
        );
        if let Ok(resp) = req.call() {
            let reader = BufReader::new(resp.into_reader());
            for line in reader.lines() {
                let Ok(line) = line else { break };
                let (cur_url, _) = {
                    let st = telemetry_state().lock().unwrap();
                    (st.target_url.clone(), st.target_secret.clone())
                };
                if cur_url != url {
                    break;
                }
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    let up = v.get("up").and_then(|x| x.as_u64()).unwrap_or(0);
                    let down = v.get("down").and_then(|x| x.as_u64()).unwrap_or(0);
                    let mut st = telemetry_state().lock().unwrap();
                    st.up = up;
                    st.down = down;
                    if st.history.len() >= 60 {
                        st.history.pop_front();
                    }
                    st.history.push_back(TrafficPoint {
                        ts: storage::now_secs(),
                        up,
                        down,
                    });
                }
            }
        } else {
            let mut st = telemetry_state().lock().unwrap();
            st.up = 0;
            st.down = 0;
        }
        std::thread::sleep(Duration::from_secs(2));
    });

    // 2. Memory stream thread
    std::thread::spawn(|| loop {
        let (url, secret) = {
            let st = telemetry_state().lock().unwrap();
            (st.target_url.clone(), st.target_secret.clone())
        };
        if url.is_empty() {
            std::thread::sleep(Duration::from_secs(2));
            continue;
        }
        let req = with_auth(
            ureq::AgentBuilder::new()
                .timeout_connect(Duration::from_secs(2))
                .timeout_read(Duration::from_secs(15))
                .build()
                .get(&format!("{url}/memory")),
            &secret,
        );
        if let Ok(resp) = req.call() {
            let reader = BufReader::new(resp.into_reader());
            for line in reader.lines() {
                let Ok(line) = line else { break };
                let cur_url = telemetry_state().lock().unwrap().target_url.clone();
                if cur_url != url {
                    break;
                }
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    let mem = v.get("inuse").and_then(|x| x.as_u64()).unwrap_or(0);
                    telemetry_state().lock().unwrap().memory = mem;
                }
            }
        } else {
            telemetry_state().lock().unwrap().memory = 0;
        }
        std::thread::sleep(Duration::from_secs(3));
    });

    // 3. Logs stream thread
    std::thread::spawn(|| loop {
        let (url, secret) = {
            let st = telemetry_state().lock().unwrap();
            (st.target_url.clone(), st.target_secret.clone())
        };
        if url.is_empty() {
            std::thread::sleep(Duration::from_secs(2));
            continue;
        }
        let req = with_auth(
            ureq::AgentBuilder::new()
                .timeout_connect(Duration::from_secs(2))
                .timeout_read(Duration::from_secs(30))
                .build()
                .get(&format!("{url}/logs?level=info")),
            &secret,
        );
        if let Ok(resp) = req.call() {
            let reader = BufReader::new(resp.into_reader());
            for line in reader.lines() {
                let Ok(line) = line else { break };
                let cur_url = telemetry_state().lock().unwrap().target_url.clone();
                if cur_url != url {
                    break;
                }
                if let Ok(v) = serde_json::from_str::<Value>(&line) {
                    let level = v
                        .get("type")
                        .and_then(|x| x.as_str())
                        .unwrap_or("info")
                        .to_string();
                    let payload = v
                        .get("payload")
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    let mut st = telemetry_state().lock().unwrap();
                    let id = st.next_log_id;
                    st.next_log_id += 1;
                    if st.logs.len() >= 300 {
                        st.logs.pop_front();
                    }
                    st.logs.push_back(LogEntry {
                        id,
                        ts: storage::now_secs(),
                        level,
                        payload,
                    });
                }
            }
        }
        std::thread::sleep(Duration::from_secs(3));
    });
}

pub fn clear_logs() {
    telemetry_state().lock().unwrap().logs.clear();
}

pub fn telemetry_snapshot(settings: &AppSettings) -> TelemetrySnapshot {
    ensure_telemetry_collectors(settings);

    let (up_total, down_total, active_connections) = match get_json(settings, "/connections", 2) {
        Ok(v) => {
            let up_t = v.get("uploadTotal").and_then(|x| x.as_u64()).unwrap_or(0);
            let dn_t = v.get("downloadTotal").and_then(|x| x.as_u64()).unwrap_or(0);
            let cnt = v
                .get("connections")
                .and_then(|x| x.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            (up_t, dn_t, cnt)
        }
        Err(_) => (0, 0, 0),
    };

    let st = telemetry_state().lock().unwrap();
    TelemetrySnapshot {
        up: st.up,
        down: st.down,
        up_total,
        down_total,
        memory: st.memory,
        active_connections,
        history: st.history.iter().cloned().collect(),
        logs: st.logs.iter().cloned().collect(),
    }
}