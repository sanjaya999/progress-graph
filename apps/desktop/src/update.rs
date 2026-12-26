//! When to look for a new version and when to apply it. The updater module does the work.
use crate::background::{self, Action, startup};
use progress_update::{Source, Updater, start};
use std::{sync::OnceLock, thread::sleep, time::Duration};

const RELEASES: &str = "https://github.com/sanjaya999/progress-graph/releases/download";
/// Only release lists signed with the other half of this key count.
const KEY: &str = "P1gWSkfwWj85WT4aWx8KHK2RgbGd1NeuyQpofZrIAI0=";
static UPDATER: OnceLock<Updater> = OnceLock::new();

/// Installs, removes, updates or repairs the app when that is due, which ends the process.
pub fn begin() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    #[cfg(target_os = "linux")]
    {
        use progress_update::linux;
        let app = linux::App {
            id: "progress-graph",
            name: "Progress Graph",
            scheme: "progressgraph",
            icon: include_bytes!("../../mobile/assets/notification-large-icon.png"),
        };
        if args.iter().any(|a| a == "--remove") {
            let _ = linux::remove(app.id);
            std::process::exit(0);
        }
        linux::settle(&app, env!("CARGO_PKG_VERSION"), &args);
    }
    let Ok(dir) = startup::dir() else { return };
    let source = Source { feed: format!("{RELEASES}/desktop-feed"), files: format!("{RELEASES}/desktop-v{{version}}"), key: KEY.into() };
    let removed = || {
        #[cfg(windows)]
        startup::forget();
    };
    if let Some(updater) = start(source, &dir, &args, removed) {
        let _ = UPDATER.set(updater);
    }
}

/// Looks shortly after the start and then every few hours.
pub fn watch() {
    let Some(updater) = UPDATER.get() else { return };
    std::thread::spawn(move || {
        sleep(Duration::from_secs(20));
        updater.well();
        loop {
            let found = updater.check();
            if matches!(found, Ok(Some(_))) {
                background::dispatch(Action::Wake);
            }
            sleep(Duration::from_secs(if found.is_ok() { 4 * 3600 } else { 1800 }));
        }
    });
}

pub fn well() {
    if let Some(updater) = UPDATER.get() {
        updater.well();
    }
}

pub fn ready() -> bool {
    UPDATER.get().is_some_and(|u| u.ready().is_some())
}

/// True when the app has to quit now, so it can be replaced and started again.
pub fn apply(hidden: bool) -> bool {
    let args: &[String] = if hidden { &["--background".into()] } else { &[] };
    ready() && UPDATER.get().is_some_and(|u| u.apply(args).is_ok())
}
