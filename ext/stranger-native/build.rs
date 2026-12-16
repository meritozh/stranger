use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn read_nsh_app_version(manifest_dir: &Path) -> String {
    let nsh_json = manifest_dir.join("../../nsh.json");
    println!("cargo:rerun-if-changed={}", nsh_json.display());
    if let Ok(raw) = fs::read_to_string(&nsh_json) {
        // Lightweight extraction of `"version": "x.y.z"` without build-dependencies
        for line in raw.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("\"version\"") {
                if let Some((_, val)) = rest.split_once(':') {
                    let v = val.trim().trim_end_matches(',').trim().trim_matches('"');
                    if !v.is_empty() {
                        return v.to_string();
                    }
                }
            }
        }
    }
    env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "1.0.0".to_string())
}

fn main() {
    println!("cargo:rustc-check-cfg=cfg(stranger_cli_embedded)");

    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".into()));
    let app_version = read_nsh_app_version(&manifest_dir);
    println!("cargo:rustc-env=STRANGER_APP_VERSION={app_version}");

    let nsh_enabled = env::var("CARGO_FEATURE_NSH").is_ok();
    let target_os = env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();

    // Embed prebuilt macOS CLI binary into the NSH macOS app when present.
    if nsh_enabled && target_os == "macos" {
        let cli_bin = manifest_dir.join("../../apple/build/macos/stranger-cli");
        println!("cargo:rerun-if-changed={}", cli_bin.display());
        if let Ok(meta) = fs::metadata(&cli_bin) {
            if meta.is_file() && meta.len() > 0 {
                if let Ok(abs) = cli_bin.canonicalize() {
                    println!("cargo:rustc-cfg=stranger_cli_embedded");
                    println!("cargo:rustc-env=STRANGER_CLI_BIN_PATH={}", abs.display());
                }
            }
        }
    }

    if !nsh_enabled || (target_os != "macos" && target_os != "ios") {
        return;
    }

    println!("cargo:rerun-if-changed=src/apple_bridge.swift");

    let target = env::var("TARGET").unwrap_or_default();
    let arch = env::var("CARGO_CFG_TARGET_ARCH").unwrap_or_else(|_| "aarch64".into());
    let swift_arch = if arch == "aarch64" { "arm64" } else { "x86_64" };

    let (sdk, swift_target) = if target_os == "macos" {
        ("macosx", format!("{swift_arch}-apple-macos15.0"))
    } else if target.contains("sim") || swift_arch == "x86_64" {
        ("iphonesimulator", format!("{swift_arch}-apple-ios15.0-simulator"))
    } else {
        ("iphoneos", format!("{swift_arch}-apple-ios15.0"))
    };

    let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
    let lib_path = out_dir.join("libstranger_apple_bridge.a");

    let status = Command::new("xcrun")
        .args([
            "-sdk",
            sdk,
            "swiftc",
            "-target",
            &swift_target,
            "-parse-as-library",
            "-emit-library",
            "-static",
            "-O",
            "-module-name",
            "StrangerAppleBridge",
            "src/apple_bridge.swift",
            "-o",
            lib_path.to_str().expect("valid utf8 lib path"),
        ])
        .status()
        .expect("failed to invoke xcrun swiftc");

    if !status.success() {
        panic!("swiftc failed building src/apple_bridge.swift for {swift_target}");
    }

    println!("cargo:rustc-link-search=native={}", out_dir.display());

    if let Ok(out) = Command::new("xcrun")
        .args(["--sdk", sdk, "--show-sdk-path"])
        .output()
    {
        if out.status.success() {
            let sdk_path = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let swift_dir = Path::new(&sdk_path).join("usr/lib/swift");
            if swift_dir.is_dir() {
                println!("cargo:rustc-link-search=native={}", swift_dir.display());
            }
        }
    }

    if let Ok(out) = Command::new("xcrun").args(["--find", "swiftc"]).output() {
        if out.status.success() {
            let swiftc_path = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if let Some(toolchain_usr) = Path::new(&swiftc_path).parent().and_then(|p| p.parent()) {
                let swift_lib = toolchain_usr.join("lib/swift").join(sdk);
                if swift_lib.is_dir() {
                    println!("cargo:rustc-link-search=native={}", swift_lib.display());
                }
            }
        }
    }

    if target_os == "ios" {
        if let Ok(out) = Command::new("xcrun")
            .args(["--sdk", sdk, "clang", "--print-resource-dir"])
            .output()
        {
            if out.status.success() {
                let res_dir = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let darwin_rt = Path::new(&res_dir).join("lib/darwin");
                if darwin_rt.is_dir() {
                    println!("cargo:rustc-link-search=native={}", darwin_rt.display());
                    let rt_name = if sdk == "iphonesimulator" {
                        "clang_rt.iossim"
                    } else {
                        "clang_rt.ios"
                    };
                    println!("cargo:rustc-link-lib={rt_name}");
                }
            }
        }
    }

    println!("cargo:rustc-link-lib=static=stranger_apple_bridge");
    println!("cargo:rustc-link-lib=framework=Foundation");
    println!("cargo:rustc-link-lib=framework=NetworkExtension");
    println!("cargo:rustc-link-lib=framework=CoreImage");
    println!("cargo:rustc-link-lib=framework=CoreGraphics");
    println!("cargo:rustc-link-lib=framework=ImageIO");
    if target_os == "macos" {
        println!("cargo:rustc-link-lib=framework=AppKit");
    } else if target_os == "ios" {
        println!("cargo:rustc-link-lib=framework=UIKit");
        println!("cargo:rustc-link-lib=framework=AVFoundation");
    }
}
