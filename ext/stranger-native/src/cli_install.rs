use crate::models::CliInstallStatus;
use crate::storage;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

/// Unique byte marker embedded into standalone dev `stranger` CLI binaries (also used
/// for safe migration/removal of legacy copied binaries).
pub const CLI_BINARY_MARKER: &[u8] = b"STRANGER_CLI_BINARY_V1";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliInstallReceipt {
    pub install_path: String,
    pub dir_path: String,
    #[serde(default)]
    pub target_path: String,
    pub version: String,
    #[serde(default)]
    pub sha256: String,
    pub installed_at: u64,
    #[serde(default)]
    pub bookmark_base64: String,
}

pub fn bundled_version() -> &'static str {
    env!("STRANGER_APP_VERSION")
}

/// Resolves the signed Stranger macOS executable path that the `stranger` symlink points to.
pub fn current_cli_target_path() -> Option<String> {
    #[cfg(all(feature = "nsh", target_os = "macos"))]
    {
        if let Some(exec) = crate::apple_runtime::app_executable_path() {
            if Path::new(&exec).is_file() {
                return Some(exec);
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(exe) = std::env::current_exe() {
            if exe.is_file() {
                return Some(exe.to_string_lossy().to_string());
            }
        }
    }
    None
}

pub fn load_receipt() -> Option<CliInstallReceipt> {
    let raw = fs::read_to_string(storage::cli_install_receipt_path()).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn save_receipt(receipt: &CliInstallReceipt) -> Result<(), String> {
    let raw = serde_json::to_string_pretty(receipt).map_err(|e| e.to_string())?;
    storage::write_atomic(&storage::cli_install_receipt_path(), raw.as_bytes())
}

pub fn clean_receipt_and_lock() {
    storage::remove_file_if_exists(&storage::cli_install_receipt_path());
    storage::remove_file_if_exists(&storage::lock_file_path());
}

pub fn has_cli_marker(bytes: &[u8]) -> bool {
    bytes
        .windows(CLI_BINARY_MARKER.len())
        .any(|w| w == CLI_BINARY_MARKER)
}

fn strip_sandbox_container(home: &str) -> &str {
    if let Some((prefix, _)) = home.split_once("/Library/Containers/") {
        if !prefix.is_empty() {
            return prefix;
        }
    }
    home
}

fn real_home_dir() -> Option<String> {
    let home = std::env::var("HOME").ok()?;
    let trimmed = strip_sandbox_container(home.trim()).trim_end_matches('/');
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

pub fn suggested_install_dir() -> String {
    if let Some(home) = real_home_dir() {
        return format!("{home}/.local/bin");
    }
    "/usr/local/bin".to_string()
}

pub fn is_dir_in_standard_path(dir: &str) -> bool {
    let trimmed = dir.trim_end_matches('/');
    if matches!(
        trimmed,
        "/opt/homebrew/bin" | "/usr/local/bin" | "/usr/bin" | "/bin"
    ) {
        return true;
    }
    if let Ok(path_env) = std::env::var("PATH") {
        return path_env
            .split(':')
            .any(|p| p.trim_end_matches('/') == trimmed);
    }
    false
}

pub fn status() -> CliInstallStatus {
    let supported = cfg!(target_os = "macos");
    let current_target = current_cli_target_path();
    let bundled = supported && current_target.is_some();
    let suggested_dir = suggested_install_dir();

    if !supported {
        return CliInstallStatus {
            supported: false,
            bundled: false,
            installed: false,
            needs_update: false,
            install_path: None,
            dir_path: None,
            installed_version: None,
            bundled_version: bundled_version().to_string(),
            path_in_env: false,
            suggested_dir,
        };
    }

    let Some(receipt) = load_receipt() else {
        return CliInstallStatus {
            supported,
            bundled,
            installed: false,
            needs_update: false,
            install_path: None,
            dir_path: None,
            installed_version: None,
            bundled_version: bundled_version().to_string(),
            path_in_env: false,
            suggested_dir,
        };
    };

    #[cfg(all(feature = "nsh", target_os = "macos"))]
    {
        use crate::apple_runtime::CliProbeResult;
        match crate::apple_runtime::check_cli_with_bookmark(
            &receipt.bookmark_base64,
            &receipt.install_path,
        ) {
            CliProbeResult::Missing => {
                clean_receipt_and_lock();
                CliInstallStatus {
                    supported,
                    bundled,
                    installed: false,
                    needs_update: false,
                    install_path: None,
                    dir_path: None,
                    installed_version: None,
                    bundled_version: bundled_version().to_string(),
                    path_in_env: false,
                    suggested_dir,
                }
            }
            CliProbeResult::Symlink(dest) => {
                let needs_update = current_target
                    .as_deref()
                    .map(|cur| !dest.is_empty() && dest != cur)
                    .unwrap_or(false);
                CliInstallStatus {
                    supported,
                    bundled,
                    installed: true,
                    needs_update,
                    install_path: Some(receipt.install_path),
                    dir_path: Some(receipt.dir_path.clone()),
                    installed_version: Some(bundled_version().to_string()),
                    bundled_version: bundled_version().to_string(),
                    path_in_env: is_dir_in_standard_path(&receipt.dir_path),
                    suggested_dir,
                }
            }
            // Legacy copied binary -> flag needs_update so user can migrate to signed symlink in 1 click
            CliProbeResult::LegacyBinary => CliInstallStatus {
                supported,
                bundled,
                installed: true,
                needs_update: true,
                install_path: Some(receipt.install_path),
                dir_path: Some(receipt.dir_path.clone()),
                installed_version: Some(receipt.version),
                bundled_version: bundled_version().to_string(),
                path_in_env: is_dir_in_standard_path(&receipt.dir_path),
                suggested_dir,
            },
            CliProbeResult::Unknown => CliInstallStatus {
                supported,
                bundled,
                installed: true,
                needs_update: false,
                install_path: Some(receipt.install_path),
                dir_path: Some(receipt.dir_path.clone()),
                installed_version: Some(receipt.version),
                bundled_version: bundled_version().to_string(),
                path_in_env: is_dir_in_standard_path(&receipt.dir_path),
                suggested_dir,
            },
        }
    }

    #[cfg(not(all(feature = "nsh", target_os = "macos")))]
    {
        let p = Path::new(&receipt.install_path);
        if fs::symlink_metadata(p).is_err() {
            clean_receipt_and_lock();
            return CliInstallStatus {
                supported,
                bundled,
                installed: false,
                needs_update: false,
                install_path: None,
                dir_path: None,
                installed_version: None,
                bundled_version: bundled_version().to_string(),
                path_in_env: false,
                suggested_dir,
            };
        }
        CliInstallStatus {
            supported,
            bundled,
            installed: true,
            needs_update: false,
            install_path: Some(receipt.install_path),
            dir_path: Some(receipt.dir_path.clone()),
            installed_version: Some(receipt.version),
            bundled_version: bundled_version().to_string(),
            path_in_env: is_dir_in_standard_path(&receipt.dir_path),
            suggested_dir,
        }
    }
}

pub fn install() -> Result<CliInstallStatus, String> {
    #[cfg(not(all(feature = "nsh", target_os = "macos")))]
    {
        return Err("一键安装 CLI 仅支持 macOS 桌面应用".into());
    }

    #[cfg(all(feature = "nsh", target_os = "macos"))]
    {
        let target_exec = current_cli_target_path()
            .ok_or_else(|| "无法定位 Stranger 应用可执行文件路径".to_string())?;

        // If already installed with a valid bookmark, update symlink in-place without prompting again.
        if let Some(existing) = load_receipt() {
            if !existing.bookmark_base64.is_empty()
                && crate::apple_runtime::link_cli_with_bookmark(
                    &existing.bookmark_base64,
                    &target_exec,
                )
                .is_ok()
            {
                let updated = CliInstallReceipt {
                    target_path: target_exec,
                    version: bundled_version().to_string(),
                    sha256: String::new(),
                    installed_at: storage::now_secs(),
                    ..existing
                };
                save_receipt(&updated)?;
                return Ok(status());
            }
        }

        let default_dir = suggested_install_dir();
        let (dir_path, install_path, target_path, bookmark_base64) =
            crate::apple_runtime::pick_and_link_cli(
                &target_exec,
                &default_dir,
                "请选择安装 stranger CLI 链接的目录（推荐 ~/.local/bin；直接链接已签名的 Stranger.app，无隐私拦截且卸载零残留）",
                "安装到此目录",
            )?;

        let receipt = CliInstallReceipt {
            install_path,
            dir_path,
            target_path,
            version: bundled_version().to_string(),
            sha256: String::new(),
            installed_at: storage::now_secs(),
            bookmark_base64,
        };
        save_receipt(&receipt)?;
        Ok(status())
    }
}

pub fn uninstall() -> Result<CliInstallStatus, String> {
    #[cfg(not(all(feature = "nsh", target_os = "macos")))]
    {
        clean_receipt_and_lock();
        return Ok(status());
    }

    #[cfg(all(feature = "nsh", target_os = "macos"))]
    {
        if let Some(receipt) = load_receipt() {
            crate::apple_runtime::uninstall_cli_with_bookmark(
                &receipt.bookmark_base64,
                &receipt.target_path,
                &receipt.sha256,
                &receipt.install_path,
                &receipt.dir_path,
            )?;
        }
        clean_receipt_and_lock();
        Ok(status())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_cli_marker_bytes() {
        let mut blob = vec![0u8; 64];
        blob.extend_from_slice(CLI_BINARY_MARKER);
        blob.extend_from_slice(b"tail");
        assert!(has_cli_marker(&blob));
        assert!(!has_cli_marker(b"unrelated binary"));
    }

    #[test]
    fn suggested_install_dir_prefers_local_bin_and_strips_sandbox_home() {
        assert_eq!(
            strip_sandbox_container("/Users/alice/Library/Containers/io.augite.stranger/Data"),
            "/Users/alice"
        );
        assert_eq!(strip_sandbox_container("/Users/alice"), "/Users/alice");
        assert!(suggested_install_dir().ends_with("/.local/bin"));
    }
}
