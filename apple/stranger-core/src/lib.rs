mod engine;
mod tun;

use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_void};
use std::sync::OnceLock;
use tokio::runtime::Runtime;

pub use tun::WritePacketFn;

/// Dedicated runtime for meow-rs routing, proxy relays, DNS, and MixedListener.
pub(crate) fn engine_runtime() -> &'static Runtime {
    static RT: OnceLock<Runtime> = OnceLock::new();
    RT.get_or_init(|| {
        let workers = if cfg!(target_os = "ios") { 2 } else { 4 };
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(workers)
            .thread_name("stranger-engine")
            .enable_all()
            .build()
            .expect("failed to build stranger engine runtime")
    })
}

/// Dedicated runtime for the single-owner lwIP userspace stack and TUN packet I/O.
pub(crate) fn tun_runtime() -> &'static Runtime {
    static RT: OnceLock<Runtime> = OnceLock::new();
    RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("stranger-tun")
            .enable_all()
            .build()
            .expect("failed to build stranger tun runtime")
    })
}

/// Dedicated runtime for the REST Controller API so UI polling never starves traffic.
pub(crate) fn api_runtime() -> &'static Runtime {
    static RT: OnceLock<Runtime> = OnceLock::new();
    RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .thread_name("stranger-api")
            .enable_all()
            .build()
            .expect("failed to build stranger api runtime")
    })
}

unsafe fn cstr_to_string(ptr: *const c_char) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    CStr::from_ptr(ptr).to_str().ok().map(|s| s.to_owned())
}

unsafe fn write_c_string(buf: *mut c_char, buf_len: usize, text: &str) -> i32 {
    if buf.is_null() || buf_len == 0 {
        return -1;
    }
    let bytes = text.as_bytes();
    let max_copy = buf_len.saturating_sub(1);
    let mut copy_len = bytes.len().min(max_copy);
    // Avoid splitting a multi-byte UTF-8 sequence.
    while copy_len > 0 && !text.is_char_boundary(copy_len) {
        copy_len -= 1;
    }
    std::ptr::copy_nonoverlapping(bytes.as_ptr(), buf as *mut u8, copy_len);
    *buf.add(copy_len) = 0;
    copy_len as i32
}

unsafe fn write_err(err_buf: *mut c_char, err_len: usize, msg: &str) {
    if !err_buf.is_null() && err_len > 0 {
        let _ = write_c_string(err_buf, err_len, msg);
    }
}

#[no_mangle]
pub unsafe extern "C" fn stranger_core_start(
    home_dir: *const c_char,
    config_path: *const c_char,
    controller_addr: *const c_char,
    controller_secret: *const c_char,
    write_ctx: *mut c_void,
    write_cb: Option<WritePacketFn>,
    err_buf: *mut c_char,
    err_len: usize,
) -> i32 {
    let Some(home) = cstr_to_string(home_dir).filter(|s| !s.is_empty()) else {
        write_err(err_buf, err_len, "home_dir is null or empty");
        return -1;
    };
    let Some(cfg_path) = cstr_to_string(config_path).filter(|s| !s.is_empty()) else {
        write_err(err_buf, err_len, "config_path is null or empty");
        return -1;
    };
    let ctrl_addr = cstr_to_string(controller_addr).unwrap_or_default();
    let ctrl_secret = cstr_to_string(controller_secret).unwrap_or_default();

    let Some(cb) = write_cb else {
        write_err(err_buf, err_len, "write_cb is null");
        return -1;
    };

    // Ensure any previous generation is completely torn down before starting.
    tun::stop_blocking();
    engine::stop();

    if let Err(e) = engine::start(&home, &cfg_path, &ctrl_addr, &ctrl_secret) {
        write_err(err_buf, err_len, &format!("{e:#}"));
        return -2;
    }

    let Some(tunnel) = engine::tunnel() else {
        engine::stop();
        write_err(err_buf, err_len, "engine started without tunnel handle");
        return -3;
    };
    let sniffer = engine::sniffer_slot();

    if let Err(e) = tun::start(tunnel, sniffer, write_ctx, cb) {
        engine::stop();
        write_err(err_buf, err_len, &format!("tun start failed: {e}"));
        return -4;
    }

    0
}

#[no_mangle]
pub unsafe extern "C" fn stranger_core_reload(
    config_path: *const c_char,
    controller_addr: *const c_char,
    controller_secret: *const c_char,
    err_buf: *mut c_char,
    err_len: usize,
) -> i32 {
    let Some(cfg_path) = cstr_to_string(config_path).filter(|s| !s.is_empty()) else {
        write_err(err_buf, err_len, "config_path is null or empty");
        return -1;
    };
    let ctrl_addr = cstr_to_string(controller_addr).unwrap_or_default();
    let ctrl_secret = cstr_to_string(controller_secret).unwrap_or_default();

    match engine::reload(&cfg_path, &ctrl_addr, &ctrl_secret) {
        Ok(()) => 0,
        Err(e) => {
            write_err(err_buf, err_len, &format!("{e:#}"));
            -2
        }
    }
}

#[no_mangle]
pub extern "C" fn stranger_core_stop() {
    tun::stop_blocking();
    engine::stop();
}

#[no_mangle]
pub unsafe extern "C" fn stranger_core_tun_ingest(data: *const u8, len: usize) -> i32 {
    if data.is_null() || len == 0 {
        return -1;
    }
    let slice = std::slice::from_raw_parts(data, len);
    if tun::ingest(slice) {
        0
    } else {
        -1
    }
}

#[no_mangle]
pub extern "C" fn stranger_core_is_running() -> i32 {
    if engine::is_running() && tun::is_running() {
        1
    } else {
        0
    }
}

#[no_mangle]
pub unsafe extern "C" fn stranger_core_traffic_json(out_buf: *mut c_char, out_len: usize) -> i32 {
    let json = engine::traffic_json();
    write_c_string(out_buf, out_len, &json)
}

#[no_mangle]
pub unsafe extern "C" fn stranger_core_version(out_buf: *mut c_char, out_len: usize) -> i32 {
    let ver = engine::core_version();
    write_c_string(out_buf, out_len, &ver)
}

#[no_mangle]
pub extern "C" fn stranger_core_memory_bytes() -> u64 {
    engine::resident_memory_bytes()
}

// Keep unused CString import out of warnings if only used in tests.
#[allow(dead_code)]
fn _keep_cstring(_: CString) {}
