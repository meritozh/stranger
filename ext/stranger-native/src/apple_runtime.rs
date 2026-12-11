#![cfg(any(target_os = "macos", target_os = "ios"))]

use crate::models::AppSettings;
use crate::storage;
use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int};
use std::path::PathBuf;
#[cfg(target_os = "macos")]
use std::process::Command;

unsafe extern "C" {
    fn stranger_apple_group_container_path(buf: *mut c_char, buf_len: c_int) -> c_int;
    fn stranger_apple_vpn_status() -> c_int;
    fn stranger_apple_vpn_start(
        config_path: *const c_char,
        on_demand: c_int,
        err_buf: *mut c_char,
        err_len: c_int,
    ) -> c_int;
    fn stranger_apple_vpn_stop() -> c_int;
    fn stranger_apple_vpn_send_message(
        msg: *const c_char,
        out_buf: *mut c_char,
        out_len: c_int,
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

pub fn start_tunnel(settings: &AppSettings) -> Result<(), String> {
    let _ = crate::config_merge::write_runtime_config(settings)?;
    let cfg_path = storage::runtime_config_path();
    let c_path = CString::new(cfg_path.to_string_lossy().as_ref()).map_err(|e| e.to_string())?;
    let mut err_buf = [0u8; 512];
    let rc = unsafe {
        stranger_apple_vpn_start(
            c_path.as_ptr(),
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

    #[cfg(target_os = "macos")]
    if settings.system_proxy_enabled {
        let _ = set_system_proxy(true, settings.mixed_port);
    }

    Ok(())
}

pub fn stop_tunnel() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let _ = set_system_proxy(false, 0);

    unsafe { stranger_apple_vpn_stop() };
    Ok(())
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

#[cfg(target_os = "macos")]
fn active_network_services() -> Vec<String> {
    let Ok(out) = Command::new("networksetup")
        .arg("-listallnetworkservices")
        .output()
    else {
        return vec!["Wi-Fi".into()];
    };
    let text = String::from_utf8_lossy(&out.stdout);
    let services: Vec<String> = text
        .lines()
        .skip(1)
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with('*'))
        .map(|l| l.to_string())
        .collect();
    if services.is_empty() {
        vec!["Wi-Fi".into()]
    } else {
        services
    }
}

#[cfg(target_os = "macos")]
pub fn set_system_proxy(enabled: bool, port: u16) -> Result<(), String> {
    let services = active_network_services();
    let port_str = port.to_string();
    for svc in services {
        if enabled {
            let _ = Command::new("networksetup")
                .args(["-setwebproxy", &svc, "127.0.0.1", &port_str])
                .output();
            let _ = Command::new("networksetup")
                .args(["-setsecurewebproxy", &svc, "127.0.0.1", &port_str])
                .output();
            let _ = Command::new("networksetup")
                .args(["-setsocksfirewallproxy", &svc, "127.0.0.1", &port_str])
                .output();
            let _ = Command::new("networksetup")
                .args([
                    "-setproxybypassdomains",
                    &svc,
                    "127.0.0.1",
                    "localhost",
                    "*.local",
                    "10.0.0.0/8",
                    "172.16.0.0/12",
                    "192.168.0.0/16",
                    "169.254.0.0/16",
                ])
                .output();
        } else {
            let _ = Command::new("networksetup")
                .args(["-setwebproxystate", &svc, "off"])
                .output();
            let _ = Command::new("networksetup")
                .args(["-setsecurewebproxystate", &svc, "off"])
                .output();
            let _ = Command::new("networksetup")
                .args(["-setsocksfirewallproxystate", &svc, "off"])
                .output();
        }
    }
    Ok(())
}