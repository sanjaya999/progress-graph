use std::{fs, io, path::PathBuf};

pub fn dir() -> io::Result<PathBuf> {
    if let Some(dir) = super::probe() {
        return Ok(dir);
    }
    Ok(dirs::config_dir()
        .ok_or(io::ErrorKind::NotFound)?
        .join("progress-graph"))
}
pub fn enabled() -> bool {
    dir().is_ok_and(|d| !d.join("manual").exists())
}
pub fn configure(on: bool) -> io::Result<()> {
    let d = dir()?;
    fs::create_dir_all(&d)?;
    let path = program()?;
    // Opened from the disk image: this path is gone after a restart.
    if cfg!(target_os = "macos") && (path.starts_with("/Volumes") || path.to_string_lossy().contains("/AppTranslocation/")) {
        return Ok(());
    }
    register(on, path.to_str().ok_or(io::ErrorKind::InvalidInput)?)?;
    let manual = d.join("manual");
    if !on {
        fs::write(manual, [])?;
    } else if manual.exists() {
        fs::remove_file(manual)?;
    }
    Ok(())
}
/// The file that starts the app. An AppImage runs from a mount that ends with it.
pub fn program() -> io::Result<PathBuf> {
    let path = std::env::current_exe()?;
    #[cfg(target_os = "linux")]
    let path = std::env::var_os("APPIMAGE").map(PathBuf::from).unwrap_or(path);
    Ok(path)
}
/// For the uninstaller, which leaves the person's choice for a next time.
#[cfg(windows)]
pub fn forget() {
    let _ = register(false, "");
    if let Some(app) = crate::notices::app() {
        progress_notify::forget(&app);
    }
}
#[cfg(not(windows))]
fn entry(path: PathBuf, contents: String, on: bool) -> io::Result<()> {
    if on {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::write(path, contents)?;
    } else if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}
#[cfg(target_os = "linux")]
fn register(on: bool, path: &str) -> io::Result<()> {
    let path = path
        .replace('\\', "\\\\\\\\")
        .replace('"', "\\\\\"")
        .replace('`', "\\\\`")
        .replace('$', "\\\\$")
        .replace('%', "%%");
    entry(
        dirs::config_dir()
            .ok_or(io::ErrorKind::NotFound)?
            .join("autostart/progress-graph.desktop"),
        format!(
            "[Desktop Entry]\nType=Application\nName=Progress Graph\nExec=\"{path}\" --background\nIcon=progress-graph\nTerminal=false\n"
        ),
        on,
    )
}
#[cfg(target_os = "macos")]
fn register(on: bool, path: &str) -> io::Result<()> {
    let path = path
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;");
    entry(
        dirs::home_dir()
            .ok_or(io::ErrorKind::NotFound)?
            .join("Library/LaunchAgents/app.progress-graph.desktop.plist"),
        format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>Label</key><string>app.progress-graph.desktop</string>
<key>ProgramArguments</key><array><string>{path}</string><string>--background</string></array>
<key>RunAtLoad</key><true/></dict></plist>"#
        ),
        on,
    )
}
#[cfg(windows)]
fn register(on: bool, path: &str) -> io::Result<()> {
    use std::os::windows::process::CommandExt;
    let mut cmd = std::process::Command::new("reg.exe");
    cmd.creation_flags(0x08000000).args([
        if on { "add" } else { "delete" },
        r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
        "/v",
        "Progress Graph",
        "/f",
    ]);
    if on {
        cmd.args(["/t", "REG_SZ", "/d", &format!("\"{path}\" --background")]);
    }
    if cmd.output()?.status.success() {
        Ok(())
    } else {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}
