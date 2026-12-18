use crate::models::{AppSettings, OverrideMeta, ProfileMeta};
use crate::storage;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::net::{Ipv4Addr, TcpListener, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const SYNC_TTL_SECS: u64 = 300; // 5 minutes

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncProfileEntry {
    pub meta: ProfileMeta,
    pub yaml: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOverrideEntry {
    pub meta: OverrideMeta,
    pub yaml: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncBundle {
    pub version: u32,
    pub exported_at: u64,
    pub source_platform: String,
    #[serde(default)]
    pub active_profile_id: Option<String>,
    #[serde(default)]
    pub profiles: Option<Vec<SyncProfileEntry>>,
    #[serde(default)]
    pub overrides: Option<Vec<SyncOverrideEntry>>,
    #[serde(default)]
    pub settings: Option<AppSettings>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncSessionInfo {
    pub active: bool,
    pub url: String,
    pub lan_ip: String,
    pub port: u16,
    pub expires_at: u64,
    pub served_count: usize,
    pub qr_data_url: String,
    pub profile_count: usize,
    pub override_count: usize,
    pub include_settings: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanSyncPullResult {
    pub ok: bool,
    pub profiles_imported: usize,
    pub overrides_imported: usize,
    pub settings_applied: bool,
}

struct ActiveSession {
    url: String,
    lan_ip: String,
    port: u16,
    expires_at: u64,
    qr_data_url: String,
    profile_count: usize,
    override_count: usize,
    include_settings: bool,
    stop_flag: Arc<AtomicBool>,
    served_count: Arc<AtomicUsize>,
}

static SESSION: OnceLock<Mutex<Option<ActiveSession>>> = OnceLock::new();

fn session_mutex() -> &'static Mutex<Option<ActiveSession>> {
    SESSION.get_or_init(|| Mutex::new(None))
}

fn generate_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id() as u128;
    let mixed = nanos ^ (pid.rotate_left(37)) ^ 0x9e37_79b9_7f4a_7c15_u128;
    let mixed2 = mixed.wrapping_mul(0xbf58_476d_1ce4_e5b9).rotate_right(29);
    format!("{:016x}{:016x}", mixed as u64, mixed2 as u64)
}

fn is_usable_lan_ipv4(v4: Ipv4Addr) -> bool {
    let [a, b, _, _] = v4.octets();
    if v4.is_loopback() || v4.is_unspecified() || v4.is_link_local() || v4.is_multicast() || v4.is_broadcast() {
        return false;
    }
    // Exclude RFC 2544 / mihomo TUN fake-ip range (198.18.0.0/15) and CGNAT/Tailscale (100.64.0.0/10)
    if a == 198 && (b == 18 || b == 19) {
        return false;
    }
    if a == 100 && (64..=127).contains(&b) {
        return false;
    }
    a < 224
}

fn is_rfc1918(v4: Ipv4Addr) -> bool {
    let [a, b, _, _] = v4.octets();
    a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168)
}

fn probe_udp_local_ipv4(target: &str) -> Option<Ipv4Addr> {
    let sock = UdpSocket::bind("0.0.0.0:0").ok()?;
    sock.connect(target).ok()?;
    match sock.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(v4) if is_usable_lan_ipv4(v4) => Some(v4),
        _ => None,
    }
}

fn detect_lan_ipv4() -> Option<String> {
    #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
    {
        if let Some(ip) = crate::apple_runtime::detect_lan_ipv4() {
            if ip.parse::<Ipv4Addr>().is_ok_and(is_usable_lan_ipv4) {
                return Some(ip);
            }
        }
    }

    // Probe RFC 1918 targets first so PacketTunnel (which excludes private LAN subnets
    // and hijacks 0.0.0.0/0 to 198.18.0.1) still reveals the physical Wi-Fi/Ethernet IP.
    let mut fallback_ip: Option<Ipv4Addr> = None;
    for target in ["192.168.0.1:80", "10.0.0.1:80", "172.16.0.1:80", "8.8.8.8:80"] {
        if let Some(v4) = probe_udp_local_ipv4(target) {
            if is_rfc1918(v4) {
                return Some(v4.to_string());
            }
            if fallback_ip.is_none() {
                fallback_ip = Some(v4);
            }
        }
    }
    fallback_ip.map(|ip| ip.to_string())
}

pub fn build_sync_bundle(
    include_profiles: bool,
    include_overrides: bool,
    include_settings: bool,
) -> LanSyncBundle {
    let settings = storage::load_settings();
    let profiles = if include_profiles {
        let list = storage::load_profiles();
        let entries = list
            .into_iter()
            .filter_map(|meta| {
                let yaml = storage::read_profile_yaml(&meta.id).ok()?;
                Some(SyncProfileEntry { meta, yaml })
            })
            .collect();
        Some(entries)
    } else {
        None
    };

    let overrides = if include_overrides {
        let list = storage::load_overrides();
        let entries = list
            .into_iter()
            .filter_map(|meta| {
                let yaml = storage::read_override_yaml(&meta.id).ok()?;
                Some(SyncOverrideEntry { meta, yaml })
            })
            .collect();
        Some(entries)
    } else {
        None
    };

    LanSyncBundle {
        version: 1,
        exported_at: storage::now_secs(),
        source_platform: if cfg!(target_os = "macos") {
            "macos".into()
        } else {
            "other".into()
        },
        active_profile_id: settings.active_profile_id.clone(),
        profiles,
        overrides,
        settings: if include_settings { Some(settings) } else { None },
    }
}

pub fn apply_sync_bundle(bundle: LanSyncBundle) -> Result<LanSyncPullResult, String> {
    if bundle.version != 1 {
        return Err(format!("不支持的同步包版本: {}", bundle.version));
    }

    let mut profiles_imported = 0usize;
    if let Some(entries) = bundle.profiles {
        let mut metas = Vec::with_capacity(entries.len());
        for entry in entries {
            storage::write_profile_yaml(&entry.meta.id, &entry.yaml)?;
            metas.push(entry.meta);
            profiles_imported += 1;
        }
        if !metas.is_empty() {
            storage::save_profiles(&metas)?;
        }
    }

    let mut overrides_imported = 0usize;
    if let Some(entries) = bundle.overrides {
        let mut metas = Vec::with_capacity(entries.len());
        for entry in entries {
            storage::write_override_yaml(&entry.meta.id, &entry.yaml)?;
            metas.push(entry.meta);
            overrides_imported += 1;
        }
        storage::save_overrides(&metas)?;
    }

    let mut settings_applied = false;
    let mut local_settings = storage::load_settings();
    if let Some(mut incoming) = bundle.settings {
        // Preserve platform-local desktop lifecycle fields on receiver
        incoming.start_minimized = local_settings.start_minimized;
        incoming.close_to_tray = local_settings.close_to_tray;
        if let Some(ref aid) = bundle.active_profile_id {
            incoming.active_profile_id = Some(aid.clone());
        }
        storage::save_settings(&incoming)?;
        settings_applied = true;
    } else if let Some(aid) = bundle.active_profile_id {
        local_settings.active_profile_id = Some(aid);
        storage::save_settings(&local_settings)?;
    }

    Ok(LanSyncPullResult {
        ok: true,
        profiles_imported,
        overrides_imported,
        settings_applied,
    })
}

fn spawn_sync_server(
    listener: TcpListener,
    token: String,
    body_bytes: Arc<Vec<u8>>,
    expires_at: u64,
    stop_flag: Arc<AtomicBool>,
    served_count: Arc<AtomicUsize>,
) {
    let _ = listener.set_nonblocking(true);
    let expected_path = format!("/sync?token={token}");

    std::thread::spawn(move || {
        while !stop_flag.load(Ordering::Relaxed) && storage::now_secs() < expires_at {
            match listener.accept() {
                Ok((mut stream, _)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
                    let mut req_line = String::new();
                    let mut reader = BufReader::new(&stream);
                    let _ = reader.read_line(&mut req_line);
                    // Drain remaining HTTP request headers cleanly to avoid TCP RST on close
                    for _ in 0..64 {
                        let mut hdr = String::new();
                        match reader.read_line(&mut hdr) {
                            Ok(0) | Err(_) => break,
                            Ok(_) if hdr == "\r\n" || hdr == "\n" => break,
                            Ok(_) => {}
                        }
                    }
                    let mut parts = req_line.split_whitespace();
                    let method = parts.next().unwrap_or("");
                    let path = parts.next().unwrap_or("");

                    if method == "GET" && path == expected_path {
                        let header = format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body_bytes.len()
                        );
                        if stream.write_all(header.as_bytes()).is_ok()
                            && stream.write_all(&body_bytes).is_ok()
                        {
                            let _ = stream.flush();
                            served_count.fetch_add(1, Ordering::Relaxed);
                        }
                    } else {
                        let msg = b"{\"error\":\"unauthorized\"}";
                        let header = format!(
                            "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            msg.len()
                        );
                        let _ = stream.write_all(header.as_bytes());
                        let _ = stream.write_all(msg);
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(80));
                }
                Err(_) => break,
            }
        }
        stop_flag.store(true, Ordering::Relaxed);
    });
}

fn build_qr_data_url(url: &str) -> String {
    #[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
    {
        if let Ok(b64) = crate::apple_runtime::generate_qr_png_base64(url) {
            return format!("data:image/png;base64,{b64}");
        }
    }
    let _ = url;
    String::new()
}

pub fn start_session(
    include_profiles: bool,
    include_overrides: bool,
    include_settings: bool,
) -> Result<LanSyncSessionInfo, String> {
    stop_session();

    let bundle = build_sync_bundle(include_profiles, include_overrides, include_settings);
    let profile_count = bundle.profiles.as_ref().map(|v| v.len()).unwrap_or(0);
    let override_count = bundle.overrides.as_ref().map(|v| v.len()).unwrap_or(0);
    let body_bytes = Arc::new(
        serde_json::to_vec(&bundle).map_err(|e| format!("打包同步数据失败: {e}"))?,
    );

    let listener = TcpListener::bind("0.0.0.0:0")
        .map_err(|e| format!("启动局域网同步监听失败: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("获取同步端口失败: {e}"))?
        .port();
    let lan_ip = detect_lan_ipv4()
        .ok_or_else(|| "未检测到可用的局域网 IPv4 地址，请确认 Mac 已连接 Wi-Fi 或有线局域网".to_string())?;
    let token = generate_token();
    let url = format!("http://{lan_ip}:{port}/sync?token={token}");
    let expires_at = storage::now_secs().saturating_add(SYNC_TTL_SECS);
    let qr_data_url = build_qr_data_url(&url);

    let stop_flag = Arc::new(AtomicBool::new(false));
    let served_count = Arc::new(AtomicUsize::new(0));

    spawn_sync_server(
        listener,
        token,
        body_bytes,
        expires_at,
        Arc::clone(&stop_flag),
        Arc::clone(&served_count),
    );

    let info = LanSyncSessionInfo {
        active: true,
        url: url.clone(),
        lan_ip: lan_ip.clone(),
        port,
        expires_at,
        served_count: 0,
        qr_data_url: qr_data_url.clone(),
        profile_count,
        override_count,
        include_settings,
    };

    let mut guard = session_mutex().lock().unwrap();
    *guard = Some(ActiveSession {
        url,
        lan_ip,
        port,
        expires_at,
        qr_data_url,
        profile_count,
        override_count,
        include_settings,
        stop_flag,
        served_count,
    });
    Ok(info)
}

pub fn session_status() -> LanSyncSessionInfo {
    let mut guard = session_mutex().lock().unwrap();
    let now = storage::now_secs();
    if let Some(ref sess) = *guard {
        let expired = now >= sess.expires_at || sess.stop_flag.load(Ordering::Relaxed);
        if !expired {
            return LanSyncSessionInfo {
                active: true,
                url: sess.url.clone(),
                lan_ip: sess.lan_ip.clone(),
                port: sess.port,
                expires_at: sess.expires_at,
                served_count: sess.served_count.load(Ordering::Relaxed),
                qr_data_url: sess.qr_data_url.clone(),
                profile_count: sess.profile_count,
                override_count: sess.override_count,
                include_settings: sess.include_settings,
            };
        }
        *guard = None;
    }
    LanSyncSessionInfo {
        active: false,
        url: String::new(),
        lan_ip: String::new(),
        port: 0,
        expires_at: 0,
        served_count: 0,
        qr_data_url: String::new(),
        profile_count: 0,
        override_count: 0,
        include_settings: false,
    }
}

pub fn stop_session() -> LanSyncSessionInfo {
    let mut guard = session_mutex().lock().unwrap();
    if let Some(sess) = guard.take() {
        sess.stop_flag.store(true, Ordering::Relaxed);
    }
    LanSyncSessionInfo {
        active: false,
        url: String::new(),
        lan_ip: String::new(),
        port: 0,
        expires_at: 0,
        served_count: 0,
        qr_data_url: String::new(),
        profile_count: 0,
        override_count: 0,
        include_settings: false,
    }
}

pub fn pull_from_url(raw_url: &str) -> Result<LanSyncPullResult, String> {
    let url = raw_url.trim();
    if !url.starts_with("http://") || !url.contains("/sync?token=") {
        return Err("同步链接格式无效，请扫描 macOS 端生成的局域网同步二维码".into());
    }
    if url.starts_with("http://198.18.") || url.starts_with("http://198.19.") || url.starts_with("http://127.") {
        return Err("二维码中的地址为本机/虚拟隧道 IP，无法跨设备访问，请更新 macOS 端后重新生成二维码".into());
    }
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(6))
        .timeout_read(Duration::from_secs(15))
        .build();
    // On iOS, the very first LAN connect can fail while the system Local Network permission prompt appears;
    // retry once briefly before surfacing the error.
    let resp = match agent.get(url).call() {
        Ok(r) => r,
        Err(first_err) => {
            std::thread::sleep(Duration::from_millis(500));
            agent.get(url).call().map_err(|e| {
                format!(
                    "连接 macOS 同步服务失败（请确认两台设备在同一局域网，并在 iOS 系统设置中允许 Stranger 访问「本地网络」；同时检查 macOS 防火墙未拦截）：{e}（首次：{first_err}）"
                )
            })?
        }
    };
    let bundle: LanSyncBundle = resp
        .into_json()
        .map_err(|e| format!("解析同步数据包失败: {e}"))?;
    apply_sync_bundle(bundle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_sync_server_serves_token_authenticated_bundle() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let token = "testtoken123456".to_string();
        let bundle = LanSyncBundle {
            version: 1,
            exported_at: 1_700_000_000,
            source_platform: "macos".into(),
            active_profile_id: Some("p1".into()),
            profiles: Some(vec![]),
            overrides: Some(vec![]),
            settings: None,
        };
        let bytes = Arc::new(serde_json::to_vec(&bundle).unwrap());
        let stop = Arc::new(AtomicBool::new(false));
        let served = Arc::new(AtomicUsize::new(0));
        let exp = storage::now_secs() + 30;

        spawn_sync_server(
            listener,
            token.clone(),
            bytes,
            exp,
            Arc::clone(&stop),
            Arc::clone(&served),
        );

        // Wrong token rejected
        let bad = ureq::get(&format!("http://127.0.0.1:{port}/sync?token=wrong")).call();
        assert!(bad.is_err());

        // Valid token returns bundle
        let ok_resp = ureq::get(&format!("http://127.0.0.1:{port}/sync?token={token}"))
            .call()
            .unwrap();
        let parsed: LanSyncBundle = ok_resp.into_json().unwrap();
        assert_eq!(parsed.version, 1);
        assert_eq!(parsed.active_profile_id.as_deref(), Some("p1"));
        assert_eq!(served.load(Ordering::Relaxed), 1);

        stop.store(true, Ordering::Relaxed);
    }

    #[test]
    fn filters_out_tun_fake_ip_and_link_local_addresses() {
        assert!(!is_usable_lan_ipv4(Ipv4Addr::new(198, 18, 0, 1)));
        assert!(!is_usable_lan_ipv4(Ipv4Addr::new(198, 19, 255, 1)));
        assert!(!is_usable_lan_ipv4(Ipv4Addr::new(169, 254, 29, 220)));
        assert!(!is_usable_lan_ipv4(Ipv4Addr::new(100, 64, 0, 1)));
        assert!(!is_usable_lan_ipv4(Ipv4Addr::new(127, 0, 0, 1)));
        assert!(is_usable_lan_ipv4(Ipv4Addr::new(192, 168, 18, 185)));
        assert!(is_usable_lan_ipv4(Ipv4Addr::new(10, 0, 0, 5)));
        assert!(is_usable_lan_ipv4(Ipv4Addr::new(172, 16, 1, 2)));

        if let Some(detected) = detect_lan_ipv4() {
            let parsed: Ipv4Addr = detected.parse().unwrap();
            assert!(is_usable_lan_ipv4(parsed), "detected non-LAN IP: {detected}");
        }
    }
}