#![cfg(any(target_os = "macos", target_os = "ios"))]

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
    fn stranger_apple_generate_qr_png_base64(
        text: *const c_char,
        out_buf: *mut c_char,
        out_len: c_int,
    ) -> c_int;
    fn stranger_apple_open_path(path: *const c_char) -> c_int;
    fn stranger_apple_scan_qr(out_buf: *mut c_char, out_len: c_int) -> c_int;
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

pub fn start_tunnel(settings: &AppSettings) -> Result<(), String> {
    let _ = crate::config_merge::write_runtime_config(settings)?;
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
