use crate::api::Snapshot;
use serde_json::json;

pub fn overview() -> Snapshot {
    let day = chrono::Local::now().date_naive();
    let points: Vec<_> = [
        100, 102, 103, 101, 102, 99, 100, 103, 104, 101, 98, 96, 97, 99, 101, 100, 103, 105, 108,
        107, 106, 108, 110, 111, 109, 112, 113, 110, 111, 112,
    ]
    .into_iter()
    .enumerate()
    .map(|(i, index)| {
        let date = day - chrono::Duration::days(29 - i as i64);
        json!({"index":index,"completionRate":([80,58,35,83,91,70,84][i%7]),"doneCount":1,"semiDoneCount":1,"notDoneCount":0,"pendingCount":1,"label":date.format("%b %-d").to_string()})
    })
    .collect();
    Snapshot {
        profile: json!({"user":{"id":"self","name":"River","email":"demo@example.invalid"}}),
        plans: json!({
            "goals":[
                {"id":"walk","title":"Morning walk","category":"Fitness","weight":8,"cadence":"daily"},
                {"id":"read","title":"Read 20 pages","category":"Learning","weight":6,"cadence":"daily"},
                {"id":"swim","title":"Swim twice","category":"Fitness","weight":5,"cadence":"weekly"}
            ],
            "checkIns":[{"goalId":"walk","periodKey":day.to_string(),"status":"done"},{"goalId":"read","periodKey":day.to_string(),"status":"semi_done"}]
        }),
        analytics: json!({"points":points,"summary":{"netDelta":12,"avgCompletionRate":73,"currentIndex":112,"streakDays":6}}),
        day,
    }
}

use super::{Desktop, Page};
pub fn configure(s: &mut Desktop, screen: &str) {
    let route = screen.split('-').next().unwrap();
    if matches!(route, "login" | "expired") {
        s.qr.demo(route == "expired");
        return;
    }
    if matches!(route, "email" | "register") {
        s.qr.email = true;
        return;
    }
    s.data = Some(overview());
    let people:Vec<_>=["River","Fern","Pine","Cloud","Ash","Clay"].into_iter().map(|n|json!({"id":n,"name":n,"username":format!("{}_runs",n.to_lowercase()),"publicKey":"demo"})).collect();
    let state = &mut s.inbox;
    state.me = json!({"profile":people[0]});
    state.unlocked = true;
    state.people = json!({"friends":people[1..4],"incoming":people[4..],"outgoing":[]});
    s.online.insert("Fern".into());
    s.page = match route {
        "overview" => Page::Overview,
        "settings" => {
            s.menu = true;
            Page::Overview
        }
        "period" => {
            s.score = true;
            Page::Overview
        }
        "friends" => Page::People,
        "more" => {
            s.actions = "Ash".into();
            Page::People
        }
        "report" => {
            s.actions = "report-Ash".into();
            Page::People
        }
        "newgroup" => {
            s.selected = people[1..3].to_vec();
            Page::Group
        }
        "recovery" => {
            state.code = "DEMO-CODE-ONLY-NOT-A-REAL-KEY".into();
            Page::Devices
        }
        "waiting" => {
            state.unlocked=false;
            state.digits="12345 23456 34567 45678 56789 67890".into();
            Page::Devices
        }
        "unlock" => {
            state.unlocked = false;
            Page::Devices
        }
        "setup" => {
            state.me = json!({"profile":null});
            state.unlocked = false;
            Page::Devices
        }
        "devices" => {
            state
                .requests
                .push(json!({"id":"demo","digits":"12345 23456 34567 45678 56789 67890"}));
            Page::Devices
        }
        "details" => Page::Details,
        "empty" => {
            s.page = Page::Chats;
            return;
        }
        "offline" => {
            s.offline = true;
            Page::Chats
        }
        _ => Page::Chats,
    };
    let members:Vec<_>=people.iter().take(4).enumerate().map(|(i,p)|json!({"person":p,"role":if i==0{"admin"}else{"member"},"seenSeq":4,"deliveredSeq":4})).collect();
    state.rooms = vec![
        json!({"id":"dm","kind":"dm","label":"Fern","members":members[..2],"preview":"Meet at the trailhead at 7?","unread":0}),
        json!({"id":"group","kind":"group","label":"Weekend hikers","members":members,"preview":"The ridge looks beautiful.","unread":2}),
        json!({"id":"other","kind":"dm","label":"Cloud","members":[members[0],members[3]],"preview":"See you on Saturday!","unread":0}),
    ];
    if route == "list" {
        return;
    }
    let group = matches!(route, "group" | "details" | "stress");
    state.active = if group { "group" } else { "dm" }.into();
    for (i, (by, line)) in [
        ("Fern", "Are we still on for Saturday?"),
        ("River", "Yes! I finished the short loop this morning."),
        ("Fern", "Meet at the trailhead at 7?"),
    ]
    .into_iter()
    .enumerate()
    {
        state.messages.push(json!({"id":i.to_string(),"senderId":by,"seq":i+1,"createdAt":format!("2026-06-01T08:1{i}:00Z"),"body":{"text":line,"v":1}}));
    }
    if group {
        let art=br##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 440 280" width="440" height="280"><rect width="440" height="280" rx="22" fill="#d5e5eb"/><circle cx="320" cy="88" r="41" fill="#f8ce8b"/><path fill="#8094a6" d="M0 160L84 60L150 132L210 48L440 210V280H0Z"/><path fill="#fff" d="M165 111L210 48L277 96L212 77L206 93L196 83Z"/><path fill="#527e6a" d="M0 128Q248 259 440 113V280H0Z"/><path fill="#163f36" d="M0 264Q130 159 440 210V280H0Z"/><path fill="#f1d4a5" d="M135 280Q278 244 210 196Q337 250 209 280Z"/></svg>"##;
        s.pictures.insert(
            "ridge".into(),
            std::sync::Arc::new(gpui::Image::from_bytes(
                gpui::ImageFormat::Svg,
                art.to_vec(),
            )),
        );
        state.messages[0]["body"] = json!({"text":"View from the summit","media":[{"id":"ridge","kind":"photo"}],"reactions":[{"emoji":"❤️"},{"emoji":"👍"}]});
        state.messages[1]["body"] =
            json!({"text":"The ridge looks beautiful.","replyTo":{"text":"View from the summit"}});
        state.messages[2]["senderId"] = json!("Pine");
    }

    if route == "stress" {
        let gif = "https://media.giphy.com/media/fixture/giphy.gif";
        s.pictures.insert(gif.into(), s.pictures["ridge"].clone());
        for i in 3..100 {
            state.rooms.push(json!({"id":format!("room-{i}"),"label":format!("Hiking team {i}"),"kind":"group","preview":"Meet at the trailhead?"}));
        }
        let sample = state.messages[0].clone();
        for i in 3..5000 {
            let mut row = sample.clone();
            row["id"] = json!(format!("sample-{i}"));
            row["seq"] = json!(i + 1);
            if i % 10 != 0 {
                row["body"] = if i % 10 == 1 {
                    json!({"text":gif})
                } else {
                    json!({"text":format!("Trail report {i}. The lake is clear this morning.")})
                };
            }
            state.messages.push(row);
        }
    }
}
