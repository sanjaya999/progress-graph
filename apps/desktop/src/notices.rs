//! Which chats and requests are worth a notification, and the person's choices about them.
use crate::{
    background::{self, Action, choice},
    messenger::{Inbox, id, list, name, text},
};
use progress_notify::{App, Item, Note};
use serde_json::Value as V;

pub const FRIEND: &str = "friend-";
pub const DEVICE: &str = "device-";
/// Files in the app's folder. Each one exists when the choice was made.
pub const QUIET: &str = "quiet";
pub const PRIVATE: &str = "private";

pub fn begin() {
    if background::fixture() || background::probe().is_some() {
        return;
    }
    if let Some(app) = app() {
        progress_notify::begin(app, |tag| background::dispatch(Action::Open(background::tag(tag))));
    }
}
/// How the app is known to the system.
pub fn app() -> Option<App> {
    Some(App {
        name: "Progress Graph",
        desktop: "progress-graph",
        model: "ProgressGraph.Desktop",
        scheme: "progressgraph",
        icon: include_bytes!("../assets/icon.png"),
        dir: background::startup::dir().ok()?,
    })
}
/// A message from the app itself, which has no chat to open.
pub fn tell(body: &str) {
    progress_notify::show(Note {
        tag: "app".into(),
        title: "Progress Graph".into(),
        body: body.into(),
        silent: true,
    });
}
pub fn show(item: &Item) {
    progress_notify::show(Note {
        tag: item.tag.clone(),
        title: item.title.clone(),
        body: item.body.clone(),
        silent: choice(QUIET),
    });
}

fn unread(room: &V) -> u64 {
    if room["muted"] == true { 0 } else { room["unread"].as_u64().unwrap_or(0) }
}
/// The number for the tray and the app's icon.
pub fn count(inbox: &Inbox) -> u64 {
    inbox.rooms.iter().map(unread).sum::<u64>() + list(&inbox.people["incoming"]).len() as u64
}
/// Everything that waits for the person right now.
pub fn waiting(inbox: &Inbox, user: &str, private: bool) -> Vec<Item> {
    let mut items = vec![];
    for room in &inbox.rooms {
        let last = &room["lastMessage"];
        if unread(room) == 0 || last["senderId"] == user || !last["system"].is_null() || !last["deletedAt"].is_null() {
            continue;
        }
        let line = text(&room["preview"]);
        let mut body = if private || line.is_empty() || line == "Encrypted message" { "New message" } else { line }.to_owned();
        if room["kind"] == "group"
            && let Some(sender) = list(&room["members"]).iter().map(|m| &m["person"]).find(|p| id(p) == text(&last["senderId"]))
        {
            body = format!("{}: {body}", name(sender));
        }
        items.push(Item {
            tag: id(room).into(),
            title: text(&room["label"]).into(),
            body,
            mark: room["lastSeq"].as_u64().unwrap_or(0),
        });
    }
    for person in list(&inbox.people["incoming"]) {
        items.push(Item { tag: format!("{FRIEND}{}", id(person)), title: name(person), body: "Friend request".into(), mark: 1 });
    }
    for request in &inbox.requests {
        items.push(Item {
            tag: format!("{DEVICE}{}", id(request)),
            title: "New device".into(),
            body: "Check the number before you approve it.".into(),
            mark: 1,
        });
    }
    items
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn room(change: V) -> V {
        let mut room = json!({
            "id":"r","kind":"dm","label":"Mira","unread":2,"muted":false,"lastSeq":7,"preview":"Hello",
            "lastMessage":{"senderId":"mira","system":null,"deletedAt":null},
            "members":[{"person":{"id":"me","name":"Me"}},{"person":{"id":"mira","name":"Mira"}}],
        });
        for (key, value) in change.as_object().unwrap() {
            room[key] = value.clone();
        }
        room
    }
    fn body(change: V, private: bool) -> Option<String> {
        let inbox = Inbox { rooms: vec![room(change)], ..Default::default() };
        waiting(&inbox, "me", private).pop().map(|i| i.body)
    }

    #[test]
    fn chats_worth_a_notification() {
        assert_eq!(body(json!({}), false).as_deref(), Some("Hello"));
        assert_eq!(body(json!({}), true).as_deref(), Some("New message"));
        assert_eq!(body(json!({"preview":"Encrypted message"}), false).as_deref(), Some("New message"));
        assert_eq!(body(json!({"kind":"group"}), false).as_deref(), Some("Mira: Hello"));
        assert_eq!(body(json!({"muted":true}), false), None);
        assert_eq!(body(json!({"unread":0}), false), None);
        assert_eq!(body(json!({"lastMessage":{"senderId":"me"}}), false), None);
        assert_eq!(body(json!({"lastMessage":{"senderId":"mira","system":{"type":"left"}}}), false), None);
        assert_eq!(body(json!({"lastMessage":{"senderId":"mira","deletedAt":"now"}}), false), None);
    }

    #[test]
    fn the_number_counts_messages_and_requests() {
        let inbox = Inbox {
            rooms: vec![room(json!({})), room(json!({"muted":true}))],
            people: json!({"incoming":[{"id":"ana","name":"Ana"}]}),
            ..Default::default()
        };
        assert_eq!(count(&inbox), 3);
        assert_eq!(waiting(&inbox, "me", false).last().unwrap().tag, "friend-ana");
    }
}
