use crate::models::CliInstallStatus;
use crate::storage;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

/// Unique byte marker embedded into the standalone `stranger` CLI binary so uninstall
/// can verify ownership and never delete an unrelated file.
pub const CLI_BINARY_MARKER: &[u8] = b"STRANGER_CLI_BINARY_V1";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliInstallReceipt {
    pub install_path: String,
    pub dir_path: String,
    pub version: String,
    pub sha256: String,
    pub installed_at: u64,
    #[serde(default)]
    pub bookmark_base64: String,
}

pub fn bundled_version() -> &'static str {
    env!("STRANGER_APP_VERSION")
}

pub fn bundled_cli_bytes() -> Option<&'static [u8]> {
    #[cfg(all(feature = "nsh", target_os = "macos", stranger_cli_embedded))]
    {
        Some(include_bytes!(env!("STRANGER_CLI_BIN_PATH")))
    }
    #[cfg(not(all(feature = "nsh", target_os = "macos", stranger_cli_embedded)))]
    {
        None
    }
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

pub fn sha256_hex(data: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];

    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ];

    let bit_len = (data.len() as u64) * 8;
    let mut padded = Vec::with_capacity(((data.len() + 9 + 63) / 64) * 64);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[i * 4],
                chunk[i * 4 + 1],
                chunk[i * 4 + 2],
                chunk[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = String::with_capacity(64);
    for word in h {
        out.push_str(&format!("{word:08x}"));
    }
    out
}

pub fn has_cli_marker(bytes: &[u8]) -> bool {
    bytes
        .windows(CLI_BINARY_MARKER.len())
        .any(|w| w == CLI_BINARY_MARKER)
}

pub fn suggested_install_dir() -> String {
    if Path::new("/opt/homebrew/bin").is_dir() {
        return "/opt/homebrew/bin".to_string();
    }
    if Path::new("/usr/local/bin").is_dir() {
        return "/usr/local/bin".to_string();
    }
    if let Ok(home) = std::env::var("HOME") {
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
    let bundled_bytes = bundled_cli_bytes();
    let bundled = bundled_bytes.is_some();
    let bundled_sha = bundled_bytes.map(sha256_hex);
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
    let probe = crate::apple_runtime::check_cli_with_bookmark(
        &receipt.bookmark_base64,
        &receipt.install_path,
    );
    #[cfg(not(all(feature = "nsh", target_os = "macos")))]
    let probe: Option<Option<String>> = {
        let p = Path::new(&receipt.install_path);
        if p.is_file() {
            Some(fs::read(p).ok().map(|b| sha256_hex(&b)))
        } else {
            None
        }
    };

    match probe {
        // Binary confirmed missing on disk -> clean up stale receipt so zero residue remains
        None => {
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
        Some(disk_sha) => {
            let effective_sha = disk_sha.as_deref().unwrap_or(receipt.sha256.as_str());
            let needs_update = bundled_sha
                .as_deref()
                .map(|b| b != effective_sha)
                .unwrap_or(false);
            let path_in_env = is_dir_in_standard_path(&receipt.dir_path);
            CliInstallStatus {
                supported,
                bundled,
                installed: true,
                needs_update,
                install_path: Some(receipt.install_path),
                dir_path: Some(receipt.dir_path),
                installed_version: Some(receipt.version),
                bundled_version: bundled_version().to_string(),
                path_in_env,
                suggested_dir,
            }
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
        let bytes = bundled_cli_bytes().ok_or_else(|| {
            "当前构建未内置 stranger CLI，请先执行 ./scripts/build-cli.sh 后重新构建应用".to_string()
        })?;
        let sha = sha256_hex(bytes);

        // If already installed with a valid bookmark, update in-place without prompting again.
        if let Some(existing) = load_receipt() {
            if !existing.bookmark_base64.is_empty()
                && crate::apple_runtime::write_cli_with_bookmark(&existing.bookmark_base64, bytes)
                    .is_ok()
            {
                let updated = CliInstallReceipt {
                    version: bundled_version().to_string(),
                    sha256: sha,
                    installed_at: storage::now_secs(),
                    ..existing
                };
                save_receipt(&updated)?;
                return Ok(status());
            }
        }

        let default_dir = suggested_install_dir();
        let (dir_path, install_path, bookmark_base64) = crate::apple_runtime::pick_and_write_cli(
            bytes,
            &default_dir,
            "请选择安装 stranger CLI 的目录（推荐使用 PATH 中的 /opt/homebrew/bin 或 /usr/local/bin；卸载时可一键彻底清除）",
            "安装到此目录",
        )?;

        let receipt = CliInstallReceipt {
            install_path,
            dir_path,
            version: bundled_version().to_string(),
            sha256: sha,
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
    fn sha256_matches_standard_vectors() {
        assert_eq!(
            sha256_hex(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn detects_cli_marker_bytes() {
        let mut blob = vec![0u8; 64];
        blob.extend_from_slice(CLI_BINARY_MARKER);
        blob.extend_from_slice(b"tail");
        assert!(has_cli_marker(&blob));
        assert!(!has_cli_marker(b"unrelated binary"));
    }
}
