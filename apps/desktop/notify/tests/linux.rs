//! Runs on a private bus with a stand-in for the desktop's notification service.
#![cfg(target_os = "linux")]
use progress_notify::{App, Note, begin, clear, clear_all, show};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    thread::sleep,
    time::Duration,
};
use zbus::{blocking::connection::Builder, zvariant::OwnedValue};

#[derive(Default)]
struct Shown {
    next: u32,
    notes: HashMap<u32, (String, String, bool)>,
}
struct Desktop(Arc<Mutex<Shown>>);
#[zbus::interface(name = "org.freedesktop.Notifications")]
impl Desktop {
    fn get_capabilities(&self) -> Vec<String> {
        vec!["body-markup".into(), "actions".into()]
    }
    #[allow(clippy::too_many_arguments)]
    fn notify(
        &self,
        _app: String,
        replaces: u32,
        _icon: String,
        title: String,
        body: String,
        actions: Vec<String>,
        hints: HashMap<String, OwnedValue>,
        _timeout: i32,
    ) -> u32 {
        assert_eq!(actions, ["default", "Open"]);
        let mut shown = self.0.lock().unwrap();
        let id = if replaces == 0 { shown.next += 1; shown.next } else { replaces };
        shown.notes.insert(id, (title, body, hints.contains_key("sound-name")));
        id
    }
    fn close_notification(&self, id: u32) {
        self.0.lock().unwrap().notes.remove(&id);
    }
}

static CLICKS: Mutex<Vec<String>> = Mutex::new(vec![]);
fn wait(what: &str, done: impl Fn() -> bool) {
    for _ in 0..100 {
        if done() {
            return;
        }
        sleep(Duration::from_millis(50));
    }
    panic!("{what}");
}
fn note(tag: &str, body: &str, silent: bool) -> Note {
    Note { tag: tag.into(), title: "Mira".into(), body: body.into(), silent }
}

#[test]
fn one_note_for_each_chat() {
    let shown = Arc::new(Mutex::new(Shown::default()));
    let desktop = Builder::session()
        .unwrap()
        .name("org.freedesktop.Notifications")
        .unwrap()
        .serve_at("/org/freedesktop/Notifications", Desktop(shown.clone()))
        .unwrap()
        .build()
        .unwrap();
    let app = App {
        name: "Progress Graph",
        desktop: "progress-graph",
        model: "ProgressGraph.Desktop",
        scheme: "progressgraph",
        icon: &[],
        dir: std::env::temp_dir(),
    };
    begin(app, |tag| CLICKS.lock().unwrap().push(tag.into()));

    show(note("one", "Hi <b>there</b>", false));
    show(note("two", "Hello", true));
    show(note("one", "Second", false));
    wait("both chats", || {
        let shown = shown.lock().unwrap();
        shown.notes.len() == 2 && shown.notes[&1] == ("Mira".into(), "Second".into(), true) && !shown.notes[&2].2
    });
    show(note("two", "a < b", true));
    wait("escaped", || shown.lock().unwrap().notes[&2].1 == "a &lt; b");

    desktop
        .emit_signal(None::<&str>, "/org/freedesktop/Notifications", "org.freedesktop.Notifications", "ActionInvoked", &(2u32, "default"))
        .unwrap();
    wait("click", || *CLICKS.lock().unwrap() == ["two"]);

    clear("one");
    wait("one is gone", || !shown.lock().unwrap().notes.contains_key(&1));
    clear_all();
    wait("all gone", || shown.lock().unwrap().notes.is_empty());
}
