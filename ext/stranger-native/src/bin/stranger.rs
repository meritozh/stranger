#[used]
static STRANGER_CLI_MARKER: &[u8] = stranger_native::cli_install::CLI_BINARY_MARKER;

fn main() -> std::process::ExitCode {
    #[cfg(target_os = "macos")]
    {
        let code = stranger_native::cli::run_from_env();
        std::process::ExitCode::from(code.clamp(0, 255) as u8)
    }
    #[cfg(not(target_os = "macos"))]
    {
        eprintln!("stranger CLI is currently supported on macOS only.");
        std::process::ExitCode::from(1)
    }
}
