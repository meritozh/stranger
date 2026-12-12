//! Unified native Rust runtime module for Stranger (macOS Apple Silicon + iOS).
//! Bridges PacketTunnel, mihomo controller, config overrides, telemetry, diagnostics,
//! and native Apple Liquid Glass UI controls (NSSwitch/UISwitch, NSSegmentedControl/UISegmentedControl).

mod api;
#[cfg(any(target_os = "macos", target_os = "ios"))]
mod apple_runtime;
mod config_merge;
mod mihomo_client;
mod models;
#[cfg(any(target_os = "macos", target_os = "ios"))]
mod native_views;
mod storage;
mod toolbox;

use nsh_core::prelude::*;

/// Exports StrangerCore to TSX (`import { StrangerCore } from "stranger-native"`).
#[native_module("stranger-native")]
fn native(registry: &mut Registry) {
    registry.module::<StrangerCore>();
}

#[cfg(target_os = "macos")]
#[native_components(macos)]
fn macos_components(components: &nsh_platform_macos::Components) {
    native_views::macos_impl::register(components);
}

#[cfg(target_os = "ios")]
#[native_components(ios)]
fn ios_components(components: &nsh_platform_ios::Components) {
    native_views::ios_impl::register(components);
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

    /// True when the host registered Apple native AppKit/UIKit controls (false in headless tests).
    pub fn has_native_controls() -> bool {
        #[cfg(any(target_os = "macos", target_os = "ios"))]
        {
            native_views::NATIVE_CONTROLS_REGISTERED.load(std::sync::atomic::Ordering::Relaxed)
        }
        #[cfg(not(any(target_os = "macos", target_os = "ios")))]
        {
            false
        }
    }
}