//! Unified native Rust runtime module for Stranger (macOS Apple Silicon + iOS).
//! Both platforms drive mihomo exclusively via Apple's NEPacketTunnelProvider extension
//! linked with LibMihomo.xcframework (matching Stash's architecture).

mod api;
#[cfg(any(target_os = "macos", target_os = "ios"))]
mod apple_runtime;
mod config_merge;
mod custom_bases;
mod custom_groups;
mod custom_nodes;
mod custom_providers;
mod custom_rule_providers;
mod custom_rules;
mod log_store;
mod mihomo_client;
mod models;
mod storage;
mod toolbox;
mod traffic_stats;

use nsh_core::prelude::*;

/// Exports StrangerCore to TSX (`import { StrangerCore } from "stranger-native"`).
#[native_module("stranger-native")]
fn native(registry: &mut Registry) {
    registry.module::<StrangerCore>();
}

/// Asynchronous native bridge to PacketTunnel, mihomo controller, config store, and diagnostics.
#[module]
pub struct StrangerCore;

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
        { "macos".to_owned() }
        #[cfg(target_os = "ios")]
        { "ios".to_owned() }
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        { "other".to_owned() }
    }
}