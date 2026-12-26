//! A stand-in for the app that is quick to build: packed, installed and updated for real by
//! packaging/prove.py. Writes one line per start to the file in PROBE_LOG.
use progress_update::{Source, start};
use std::{fs::File, io::Write, path::PathBuf, time::Duration};

fn log(line: &str) {
    if let Some(path) = std::env::var_os("PROBE_LOG") {
        let _ = File::options()
            .create(true)
            .append(true)
            .open(path)
            .and_then(|mut f| writeln!(f, "{line}"));
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let dir = PathBuf::from(
        std::env::var_os("PROBE_DIR").unwrap_or_else(|| std::env::temp_dir().join("probe").into()),
    );
    let source = Source {
        feed: std::env::var("PROBE_FEED").unwrap_or_default(),
        files: format!(
            "{}/{{version}}",
            std::env::var("PROBE_FEED").unwrap_or_default()
        ),
        key: std::env::var("PROBE_KEY").unwrap_or_default(),
    };
    #[cfg(target_os = "linux")]
    {
        let app = progress_update::linux::App {
            id: "progress-probe",
            name: "Probe",
            scheme: "progressprobe",
            icon: include_bytes!("../../../mobile/assets/notification-icon.png"),
        };
        if args.iter().any(|a| a == "--remove") {
            progress_update::linux::remove(app.id).unwrap();
            return log("removed");
        }
        progress_update::linux::settle(
            &app,
            option_env!("PROBE_VERSION").unwrap_or("0.0.0"),
            &args,
        );
    }
    let Some(updater) = start(source, &dir, &args, || log("uninstalled")) else {
        return log("not installed");
    };
    log(&format!("{} {}", updater.version(), args.join(" ")));
    if option_env!("PROBE_BROKEN").is_some() {
        log("crashed");
        std::process::abort();
    }
    updater.well();
    match updater.check() {
        Ok(Some(version)) => {
            log(&format!("ready {version}"));
            if args.iter().any(|a| a == "--now") {
                updater.apply(&["--background".into()]).unwrap();
                return;
            }
        }
        Ok(None) => log("current"),
        Err(e) => log(&format!("refused {e}")),
    }
    std::thread::sleep(Duration::from_millis(500));
}
