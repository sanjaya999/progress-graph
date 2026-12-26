use crate::{App, Job, escape};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    thread,
};
use zbus::{
    MatchRule, Result,
    blocking::{Connection, MessageIterator},
    message::Type,
    zvariant::Value,
};

const SERVICE: &str = "org.freedesktop.Notifications";
const PATH: &str = "/org/freedesktop/Notifications";

pub struct System {
    bus: Connection,
    /// The numbers the service gave to the notifications that are still there.
    ids: Arc<Mutex<HashMap<String, u32>>>,
    markup: bool,
    name: &'static str,
    desktop: &'static str,
}
impl System {
    pub fn open(app: &App, clicked: fn(&str)) -> Result<Self> {
        let bus = Connection::session()?;
        let ids = Arc::new(Mutex::new(HashMap::<String, u32>::new()));
        let rule = MatchRule::builder()
            .msg_type(Type::Signal)
            .interface(SERVICE)?
            .path(PATH)?
            .build();
        let signals = MessageIterator::for_match_rule(rule, &bus, None)?;
        let known = ids.clone();
        thread::spawn(move || {
            for message in signals.flatten() {
                let header = message.header();
                let body = message.body();
                match header.member().map(|m| m.as_str()) {
                    Some("ActionInvoked") => {
                        let Ok((id, _)) = body.deserialize::<(u32, String)>() else { continue };
                        let tag = known.lock().unwrap().iter().find(|(_, n)| **n == id).map(|(tag, _)| tag.clone());
                        if let Some(tag) = tag {
                            clicked(&tag);
                        }
                    }
                    Some("NotificationClosed") => {
                        if let Ok((id, _)) = body.deserialize::<(u32, u32)>() {
                            known.lock().unwrap().retain(|_, n| *n != id);
                        }
                    }
                    _ => {}
                }
            }
        });
        let mut system = Self { bus, ids, markup: false, name: app.name, desktop: app.desktop };
        // Starts the service when nothing has used it yet.
        if let Ok(reply) = system.bus.call_method(Some(SERVICE), PATH, Some(SERVICE), "GetCapabilities", &()) {
            system.markup = reply.body().deserialize::<Vec<String>>().is_ok_and(|all| all.iter().any(|c| c == "body-markup"));
        }
        Ok(system)
    }
    pub fn run(&mut self, job: &Job) -> Result<()> {
        match job {
            Job::Ask => {}
            Job::Show(note) => {
                let mut hints = HashMap::from([
                    ("desktop-entry", Value::from(self.desktop)),
                    ("category", Value::from("im.received")),
                    ("urgency", Value::from(1u8)),
                ]);
                if note.silent {
                    hints.insert("suppress-sound", Value::from(true));
                } else {
                    hints.insert("sound-name", Value::from("message-new-instant"));
                }
                let old = self.ids.lock().unwrap().get(&note.tag).copied().unwrap_or(0);
                let body = if self.markup { escape(&note.body) } else { note.body.clone() };
                let reply = self.bus.call_method(
                    Some(SERVICE),
                    PATH,
                    Some(SERVICE),
                    "Notify",
                    &(self.name, old, self.desktop, note.title.as_str(), body, vec!["default", "Open"], hints, -1i32),
                )?;
                let id = reply.body().deserialize::<u32>()?;
                self.ids.lock().unwrap().insert(note.tag.clone(), id);
            }
            Job::Clear(tag) => {
                let id = self.ids.lock().unwrap().remove(tag);
                if let Some(id) = id {
                    self.close(id);
                }
            }
            Job::ClearAll => {
                let all = std::mem::take(&mut *self.ids.lock().unwrap());
                for id in all.into_values() {
                    self.close(id);
                }
            }
            Job::Count(unread) => {
                let state = HashMap::from([
                    ("count", Value::from(*unread as i64)),
                    ("count-visible", Value::from(*unread > 0)),
                ]);
                self.bus.emit_signal(
                    None::<&str>,
                    "/com/canonical/unity/launcherentry/1",
                    "com.canonical.Unity.LauncherEntry",
                    "Update",
                    &(format!("application://{}.desktop", self.desktop), state),
                )?;
            }
        }
        Ok(())
    }
    /// It may have been closed already, which some services answer with an error.
    fn close(&self, id: u32) {
        let _ = self.bus.call_method(Some(SERVICE), PATH, Some(SERVICE), "CloseNotification", &(id,));
    }
}
