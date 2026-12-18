#![cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]

use crate::models::AppSettings;
use crate::storage;
use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int};
use std::path::PathBuf;

unsafe extern "C" {
    fn stranger_apple_group_container_path(buf: *mut c_char, buf_len: c_int) -> c_int;
    fn stranger_apple_vpn_status() -> c_int;
    fn stranger_apple_vpn_start(
        config_path: *const c_char,
        controller_addr: *const c_char,
        controller_secret: *const c_char,
        ipv6_enabled: c_int,
        on_demand: c_int,
        err_buf: *mut c_char,
        err_len: c_int,
    ) -> c_int;
    fn stranger_apple_vpn_stop() -> c_int;
    fn stranger_apple_vpn_set_on_demand(enabled: c_int) -> c_int;
    fn stranger_apple_vpn_send_message(
        msg: *const c_char,
        out_buf: *mut c_char,
        out_len: c_int,
    ) -> c_int;
    fn stranger_apple_lan_ipv4(out_buf: *mut c_char, out_len: c_int) -> c_int;
    fn stranger_apple_generate_qr_png_base64(
        text: *const c_char,
        out_buf: *mut c_char,
        out_len: c_int,
    ) -> c_int;
    fn stranger_apple_open_path(path: *const c_char) -> c_int;
    fn stranger_apple_scan_qr(out_buf: *mut c_char, out_len: c_int) -> c_int;
    #[cfg(target_os = "macos")]
    fn stranger_apple_app_executable_path(out_buf: *mut c_char, out_len: c_int) -> c_int;
    #[cfg(target_os = "macos")]
    fn stranger_apple_pick_and_link_cli(
        target_exec: *const c_char,
        default_dir: *const c_char,
        prompt: *const c_char,
        button_title: *const c_char,
        out_json_buf: *mut c_char,
        out_json_len: c_int,
        err_buf: *mut c_char,
        err_len: c_int,
    ) -> c_int;
    #[cfg(target_os = "macos")]
    fn stranger_apple_link_cli_with_bookmark(
        bookmark_b64: *const c_char,
        target_exec: *const c_char,
        err_buf: *mut c_char,
        err_len: c_int,
    ) -> c_int;
    #[cfg(target_os = "macos")]
    fn stranger_apple_check_cli_with_bookmark(
        bookmark_b64: *const c_char,
        install_path: *const c_char,
        out_target_buf: *mut c_char,
        out_target_len: c_int,
    ) -> c_int;
    #[cfg(target_os = "macos")]
    fn stranger_apple_uninstall_cli_with_bookmark(
        bookmark_b64: *const c_char,
        expected_target: *const c_char,
        expected_sha: *const c_char,
        install_path: *const c_char,
        dir_path: *const c_char,
        err_buf: *mut c_char,
        err_len: c_int,
    ) -> c_int;
}

pub fn app_group_container() -> Option<PathBuf> {
    let mut buf = [0u8; 1024];
    let rc = unsafe {
        stranger_apple_group_container_path(buf.as_mut_ptr() as *mut c_char, buf.len() as c_int)
    };
    if rc > 0 {
        let cstr = unsafe { CStr::from_ptr(buf.as_ptr() as *const c_char) };
        if let Ok(s) = cstr.to_str() {
            return Some(PathBuf::from(s));
        }
    }
    None
}

pub fn vpn_status_label() -> &'static str {
    let code = unsafe { stranger_apple_vpn_status() };
    match code {
        1 => "disconnected",
        2 => "connecting",
        3 => "connected",
        4 => "reasserting",
        5 => "disconnecting",
        _ => "unconfigured",
    }
}

pub fn is_vpn_running() -> bool {
    matches!(unsafe { stranger_apple_vpn_status() }, 2 | 3 | 4)
}

fn prefetch_mmdb_if_needed(settings: &AppSettings, runtime_yaml: &str) {
    let mmdb_path = storage::data_dir().join("Country.mmdb");
    if mmdb_path.metadata().map(|m| m.len() > 16 * 1024).unwrap_or(false) {
        return;
    }
    let upper = runtime_yaml.to_ascii_uppercase();
    let needs_mmdb = upper.contains("GEOIP,") || runtime_yaml.contains("fallback:");
    if !needs_mmdb {
        return;
    }

    let mut candidates: Vec<String> = Vec::new();
    let custom = settings.geox_url.mmdb.trim();
    if !custom.is_empty() {
        candidates.push(custom.to_string());
    }
    candidates.push(
        "https://testingcf.jsdelivr.net/gh/MetaCubeX/meta-rules-dat@release/country.mmdb".into(),
    );
    candidates.push(
        "https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/country.mmdb".into(),
    );

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(std::time::Duration::from_secs(5))
        .timeout_read(std::time::Duration::from_secs(12))
        .build();

    use std::io::Read;
    for url in candidates {
        let Ok(resp) = agent.get(&url).set("User-Agent", "mihomo/1.19.35").call() else {
            continue;
        };
        let mut bytes = Vec::new();
        if resp
            .into_reader()
            .take(24 * 1024 * 1024)
            .read_to_end(&mut bytes)
            .is_ok()
            && bytes.len() > 16 * 1024
            && storage::write_atomic(&mmdb_path, &bytes).is_ok()
        {
            break;
        }
    }
}

pub fn start_tunnel(settings: &AppSettings) -> Result<(), String> {
    storage::clear_tunnel_last_error();
    let preview = crate::config_merge::write_runtime_config(settings)?;
    // Ensure Country.mmdb exists BEFORE PacketTunnel hijacks system DNS to 198.18.0.2,
    // avoiding a startup deadlock when mihomo parses GEOIP / fallback-filter rules on fresh installs.
    prefetch_mmdb_if_needed(settings, &preview.yaml);
    let cfg_path = storage::runtime_config_path();
    let c_path = CString::new(cfg_path.to_string_lossy().as_ref()).map_err(|e| e.to_string())?;
    let c_ctrl_addr = CString::new(settings.local_controller_addr()).map_err(|e| e.to_string())?;
    let c_ctrl_secret =
        CString::new(settings.controller_secret.trim()).map_err(|e| e.to_string())?;
    let mut err_buf = [0u8; 512];
    let rc = unsafe {
        stranger_apple_vpn_start(
            c_path.as_ptr(),
            c_ctrl_addr.as_ptr(),
            c_ctrl_secret.as_ptr(),
            if settings.ipv6 { 1 } else { 0 },
            if settings.vpn_on_demand { 1 } else { 0 },
            err_buf.as_mut_ptr() as *mut c_char,
            err_buf.len() as c_int,
        )
    };
    if rc != 0 {
        let msg = unsafe { CStr::from_ptr(err_buf.as_ptr() as *const c_char) }
            .to_string_lossy()
            .to_string();
        return Err(if msg.is_empty() {
            "启动 PacketTunnel 扩展失败，请确认应用已使用含 NetworkExtension 权限的签名证书打包".into()
        } else {
            msg
        });
    }
    Ok(())
}

pub fn stop_tunnel() -> Result<(), String> {
    unsafe { stranger_apple_vpn_stop() };
    Ok(())
}

pub fn sync_on_demand(enabled: bool) {
    // Only push `isOnDemandEnabled = true` when the tunnel is already running;
    // enabling On-Demand while intentionally stopped would immediately auto-start iOS VPN.
    if !enabled || is_vpn_running() {
        unsafe {
            stranger_apple_vpn_set_on_demand(if enabled { 1 } else { 0 });
        }
    }
}

pub fn send_reload_message() -> Result<String, String> {
    let msg = CString::new("reload").unwrap();
    let mut out = [0u8; 512];
    let rc = unsafe {
        stranger_apple_vpn_send_message(
            msg.as_ptr(),
            out.as_mut_ptr() as *mut c_char,
            out.len() as c_int,
        )
    };
    if rc < 0 {
        return Err("发送重载指令到 PacketTunnel 失败".into());
    }
    let resp = unsafe { CStr::from_ptr(out.as_ptr() as *const c_char) }
        .to_string_lossy()
        .to_string();
    Ok(resp)
}

pub fn detect_lan_ipv4() -> Option<String> {
    let mut out = [0u8; 64];
    let rc = unsafe {
        stranger_apple_lan_ipv4(out.as_mut_ptr() as *mut c_char, out.len() as c_int)
    };
    if rc <= 0 {
        return None;
    }
    let ip = unsafe { CStr::from_ptr(out.as_ptr() as *const c_char) }
        .to_string_lossy()
        .trim()
        .to_string();
    if ip.is_empty() { None } else { Some(ip) }
}

pub fn generate_qr_png_base64(text: &str) -> Result<String, String> {
    let c_text = CString::new(text).map_err(|e| e.to_string())?;
    let mut out = vec![0u8; 256 * 1024];
    let rc = unsafe {
        stranger_apple_generate_qr_png_base64(
            c_text.as_ptr(),
            out.as_mut_ptr() as *mut c_char,
            out.len() as c_int,
        )
    };
    if rc <= 0 {
        return Err(format!("生成二维码图像失败 (code={rc})"));
    }
    let b64 = unsafe { CStr::from_ptr(out.as_ptr() as *const c_char) }
        .to_string_lossy()
        .to_string();
    Ok(b64)
}

pub fn open_local_path(path: &str) -> Result<(), String> {
    let c_path = CString::new(path).map_err(|e| e.to_string())?;
    let rc = unsafe { stranger_apple_open_path(c_path.as_ptr()) };
    if rc != 0 {
        return Err("打开本地目录失败".into());
    }
    Ok(())
}

#[allow(dead_code)]
pub fn scan_qr_code() -> Result<String, String> {
    let mut out = vec![0u8; 4096];
    let rc = unsafe { stranger_apple_scan_qr(out.as_mut_ptr() as *mut c_char, out.len() as c_int) };
    if rc == -2 {
        return Err("未获得相机权限，请在系统设置中允许 Stranger 访问相机".into());
    }
    if rc == -4 {
        return Err("已取消扫码".into());
    }
    if rc <= 0 {
        return Err("当前设备不支持相机扫码，请手动粘贴同步链接".into());
    }
    let val = unsafe { CStr::from_ptr(out.as_ptr() as *const c_char) }
        .to_string_lossy()
        .to_string();
    Ok(val)
}

#[cfg(target_os = "macos")]
pub fn app_executable_path() -> Option<String> {
    let mut buf = [0u8; 2048];
    let rc = unsafe {
        stranger_apple_app_executable_path(buf.as_mut_ptr() as *mut c_char, buf.len() as c_int)
    };
    if rc <= 0 {
        return None;
    }
    let s = unsafe { CStr::from_ptr(buf.as_ptr() as *const c_char) }
        .to_string_lossy()
        .to_string();
    if s.is_empty() { None } else { Some(s) }
}

#[cfg(target_os = "macos")]
pub fn pick_and_link_cli(
    target_exec: &str,
    default_dir: &str,
    prompt: &str,
    button_title: &str,
) -> Result<(String, String, String, String), String> {
    let c_target = CString::new(target_exec).map_err(|e| e.to_string())?;
    let c_dir = CString::new(default_dir).map_err(|e| e.to_string())?;
    let c_prompt = CString::new(prompt).map_err(|e| e.to_string())?;
    let c_button = CString::new(button_title).map_err(|e| e.to_string())?;
    let mut out_json = vec![0u8; 64 * 1024];
    let mut err_buf = [0u8; 1024];
    let rc = unsafe {
        stranger_apple_pick_and_link_cli(
            c_target.as_ptr(),
            c_dir.as_ptr(),
            c_prompt.as_ptr(),
            c_button.as_ptr(),
            out_json.as_mut_ptr() as *mut c_char,
            out_json.len() as c_int,
            err_buf.as_mut_ptr() as *mut c_char,
            err_buf.len() as c_int,
        )
    };
    if rc != 0 {
        let msg = unsafe { CStr::from_ptr(err_buf.as_ptr() as *const c_char) }
            .to_string_lossy()
            .to_string();
        return Err(if msg.is_empty() {
            format!("安装 CLI 失败 (code={rc})")
        } else {
            msg
        });
    }
    let raw = unsafe { CStr::from_ptr(out_json.as_ptr() as *const c_char) }
        .to_string_lossy()
        .to_string();
    let v: serde_json::Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let dir_path = v
        .get("dirPath")
        .and_then(|x| x.as_str())
        .unwrap_or_default()
        .to_string();
    let install_path = v
        .get("installPath")
        .and_then(|x| x.as_str())
        .unwrap_or_default()
        .to_string();
    let target_path = v
        .get("targetPath")
        .and_then(|x| x.as_str())
        .unwrap_or_default()
        .to_string();
    let bookmark = v
        .get("bookmarkBase64")
        .and_then(|x| x.as_str())
        .unwrap_or_default()
        .to_string();
    Ok((dir_path, install_path, target_path, bookmark))
}

#[cfg(target_os = "macos")]
pub fn link_cli_with_bookmark(bookmark_b64: &str, target_exec: &str) -> Result<(), String> {
    let c_bm = CString::new(bookmark_b64).map_err(|e| e.to_string())?;
    let c_target = CString::new(target_exec).map_err(|e| e.to_string())?;
    let mut err_buf = [0u8; 1024];
    let rc = unsafe {
        stranger_apple_link_cli_with_bookmark(
            c_bm.as_ptr(),
            c_target.as_ptr(),
            err_buf.as_mut_ptr() as *mut c_char,
            err_buf.len() as c_int,
        )
    };
    if rc != 0 {
        let msg = unsafe { CStr::from_ptr(err_buf.as_ptr() as *const c_char) }
            .to_string_lossy()
            .to_string();
        return Err(if msg.is_empty() {
            format!("更新 CLI 链接失败 (code={rc})")
        } else {
            msg
        });
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub enum CliProbeResult {
    Missing,
    Symlink(String),
    LegacyBinary,
    Unknown,
}

#[cfg(target_os = "macos")]
pub fn check_cli_with_bookmark(bookmark_b64: &str, install_path: &str) -> CliProbeResult {
    let Ok(c_bm) = CString::new(bookmark_b64) else {
        return CliProbeResult::Unknown;
    };
    let Ok(c_path) = CString::new(install_path) else {
        return CliProbeResult::Unknown;
    };
    let mut target_buf = [0u8; 2048];
    let rc = unsafe {
        stranger_apple_check_cli_with_bookmark(
            c_bm.as_ptr(),
            c_path.as_ptr(),
            target_buf.as_mut_ptr() as *mut c_char,
            target_buf.len() as c_int,
        )
    };
    match rc {
        0 => CliProbeResult::Missing,
        1 => {
            let dest = unsafe { CStr::from_ptr(target_buf.as_ptr() as *const c_char) }
                .to_string_lossy()
                .to_string();
            CliProbeResult::Symlink(dest)
        }
        2 => CliProbeResult::LegacyBinary,
        _ => CliProbeResult::Unknown,
    }
}

#[cfg(target_os = "macos")]
pub fn uninstall_cli_with_bookmark(
    bookmark_b64: &str,
    expected_target: &str,
    expected_sha: &str,
    install_path: &str,
    dir_path: &str,
) -> Result<(), String> {
    let c_bm = CString::new(bookmark_b64).map_err(|e| e.to_string())?;
    let c_target = CString::new(expected_target).map_err(|e| e.to_string())?;
    let c_sha = CString::new(expected_sha).map_err(|e| e.to_string())?;
    let c_path = CString::new(install_path).map_err(|e| e.to_string())?;
    let c_dir = CString::new(dir_path).map_err(|e| e.to_string())?;
    let mut err_buf = [0u8; 1024];
    let rc = unsafe {
        stranger_apple_uninstall_cli_with_bookmark(
            c_bm.as_ptr(),
            c_target.as_ptr(),
            c_sha.as_ptr(),
            c_path.as_ptr(),
            c_dir.as_ptr(),
            err_buf.as_mut_ptr() as *mut c_char,
            err_buf.len() as c_int,
        )
    };
    if rc != 0 {
        let msg = unsafe { CStr::from_ptr(err_buf.as_ptr() as *const c_char) }
            .to_string_lossy()
            .to_string();
        return Err(if msg.is_empty() {
            format!("卸载 CLI 失败 (code={rc})")
        } else {
            msg
        });
    }
    Ok(())
}
