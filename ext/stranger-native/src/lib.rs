//! Unified native Rust runtime module for Stranger (macOS Apple Silicon + iOS)
//! and shared core library for the standalone `stranger` CLI binary.

pub mod api;
#[cfg(all(feature = "nsh", any(target_os = "macos", target_os = "ios")))]
pub mod apple_runtime;
pub mod cli_install;
pub mod config_merge;
pub mod lan_sync;
pub mod log_store;
pub mod mihomo_client;
pub mod models;
pub mod service_classifier;
pub mod storage;
pub mod toolbox;
pub mod traffic_monitor;
pub mod traffic_stats;

#[cfg(feature = "nsh")]
use nsh_core::prelude::*;

/// Exports StrangerCore to TSX (`import { StrangerCore } from "stranger-native"`).
#[cfg(feature = "nsh")]
#[native_module("stranger-native")]
fn native(registry: &mut Registry) {
    registry.module::<StrangerCore>();
}

/// Asynchronous native bridge to PacketTunnel, mihomo controller, config store, and diagnostics.
#[cfg(feature = "nsh")]
#[module]
pub struct StrangerCore;

#[cfg(feature = "nsh")]
#[module]
impl StrangerCore {
    /// Dispatches a native command by route with a JSON body and returns a JSON response.
    pub async fn request(route: String, body: String) -> Result<String, String> {
        blocking(move || api::dispatch(&route, &body))
            .await
            .map_err(|e| format!("后台任务异常: {e}"))?
    }

    /// Returns the compiled native platform identifier ("macos" | "ios" | "other").
    pub fn platform() -> String {
        #[cfg(target_os = "macos")]
        {
            "macos".to_owned()
        }
        #[cfg(target_os = "ios")]
        {
            "ios".to_owned()
        }
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        {
            "other".to_owned()
        }
    }
}
