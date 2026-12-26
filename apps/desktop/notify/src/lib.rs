//! System notifications: one per tag, replaced in place, taken away again, and clickable.
mod board;
#[cfg_attr(target_os = "linux", path = "linux.rs")]
#[cfg_attr(target_os = "macos", path = "macos.rs")]
#[cfg_attr(windows, path = "windows.rs")]
mod system;

pub use board::{Board, Item};
#[cfg(windows)]
pub use system::forget;
use std::{
    path::PathBuf,
    sync::{
        OnceLock,
        mpsc::{Sender, channel},
    },
    thread,
};

/// Who the notifications come from.
pub struct App {
    pub name: &'static str,
    /// The name of the desktop file on Linux.
    pub desktop: &'static str,
    /// The identity towards Windows.
    pub model: &'static str,
    /// Clicks come back as `scheme://chat/tag` on Windows.
    pub scheme: &'static str,
    pub icon: &'static [u8],
    pub dir: PathBuf,
}
pub struct Note {
    pub tag: String,
    pub title: String,
    pub body: String,
    pub silent: bool,
}
enum Job {
    Ask,
    Show(Note),
    Clear(String),
    ClearAll,
    // The tray shows it on Windows.
    #[cfg_attr(windows, expect(dead_code))]
    Count(u64),
}
static JOBS: OnceLock<Sender<Job>> = OnceLock::new();

/// Everything else does nothing until this has been called. `clicked` gets the tag.
pub fn begin(app: App, clicked: fn(&str)) {
    let (tx, rx) = channel();
    if JOBS.set(tx).is_err() {
        return;
    }
    // The system services may be slow or missing, and nobody should wait for them.
    thread::spawn(move || {
        let mut system = system::System::open(&app, clicked).ok();
        for job in rx {
            if system.as_mut().is_none_or(|s| s.run(&job).is_err()) {
                // The service may have been started or restarted since.
                system = system::System::open(&app, clicked).ok();
                if let Some(system) = &mut system {
                    let _ = system.run(&job);
                }
            }
        }
    });
}
fn job(job: Job) {
    if let Some(jobs) = JOBS.get() {
        let _ = jobs.send(job);
    }
}
/// Asks the person for permission where the system wants that, once.
pub fn ask() {
    job(Job::Ask);
}
pub fn show(note: Note) {
    job(Job::Show(note));
}
pub fn clear(tag: &str) {
    job(Job::Clear(tag.into()));
}
pub fn clear_all() {
    job(Job::ClearAll);
}
/// The number on the app's icon.
pub fn count(unread: u64) {
    job(Job::Count(unread));
}

/// Text from other people, safe inside markup.
#[cfg(not(target_os = "macos"))]
fn escape(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(not(target_os = "macos"))]
#[test]
fn markup_is_text() {
    assert_eq!(escape("<b>a & \"b\"\u{1}</b>"), "&lt;b&gt;a &amp; &quot;b&quot;&lt;/b&gt;");
}
