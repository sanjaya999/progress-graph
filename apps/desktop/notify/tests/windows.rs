#![cfg(windows)]
use progress_notify::{App, Note, begin, clear, clear_all, show};
use std::{thread::sleep, time::Duration};
use windows::{UI::Notifications::ToastNotificationManager, core::HSTRING};

const MODEL: &str = "ProgressGraph.Test";
fn count() -> usize {
    ToastNotificationManager::History()
        .and_then(|h| h.GetHistoryWithId(&HSTRING::from(MODEL)))
        .and_then(|all| all.Size())
        .map_or(usize::MAX, |n| n as usize)
}
fn wait(want: usize) {
    for _ in 0..100 {
        if count() == want {
            return;
        }
        sleep(Duration::from_millis(100));
    }
    panic!("{want} expected, {} there", count());
}
fn note(tag: &str, body: &str) -> Note {
    Note { tag: tag.into(), title: "Mira".into(), body: body.into(), silent: true }
}

#[test]
fn one_note_for_each_chat() {
    let app = || App {
        name: "Progress Graph",
        desktop: "progress-graph",
        model: MODEL,
        scheme: "progressgraph-test",
        icon: &[],
        dir: std::env::temp_dir(),
    };
    begin(app(), |_| {});
    show(note("one", "Hi <b>there</b> & more"));
    show(note("two", "Hello"));
    wait(2);
    show(note("one", "Second"));
    show(note("three", "Third"));
    wait(3);
    clear("one");
    wait(2);
    clear_all();
    wait(0);
    let command = r"HKCU\Software\Classes\progressgraph-test\shell\open\command";
    let found = || std::process::Command::new("reg.exe").args(["query", command]).output().unwrap().status.success();
    assert!(found());
    progress_notify::forget(&app());
    assert!(!found());
}
