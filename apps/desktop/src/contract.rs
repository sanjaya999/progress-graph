use super::*;
use crate::{
    live::{Event, Live},
    media,
};
use std::{
    io::{BufRead, BufReader, Cursor},
    process::{Child, Command, Stdio},
    time::Duration,
};

struct Mock(Child);
impl Drop for Mock {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
fn client(base: &'static str, user: &str) -> Engine {
    let mut e = Engine::new(
        Client {
            base,
            token: user.into(),
        },
        user.into(),
    );
    e.memory = true;
    e.perform(Op::Refresh, false).unwrap();
    e.perform(Op::Setup(user.into()), false).unwrap();
    assert!(e.state.unlocked && !e.state.code.is_empty());
    let code = e.state.code.clone();
    e.perform(Op::Saved, false).unwrap();
    let mut other = Engine::new(e.api.clone(), user.into());
    other.memory = true;
    other.perform(Op::Refresh, false).unwrap();
    assert!(!other.state.unlocked);
    other.perform(Op::Unlock(code), false).unwrap();
    assert!(other.seed == e.seed);
    let mut device = Engine::new(e.api.clone(), user.into());
    device.memory = true;
    device.perform(Op::Refresh, false).unwrap();
    device.perform(Op::Link, false).unwrap();
    e.perform(Op::Refresh, false).unwrap();
    let request = &e.state.requests[0];
    assert!(
        request["digits"] == device.state.digits
            && device
                .state
                .digits
                .chars()
                .filter(char::is_ascii_digit)
                .count()
                == 30
    );
    e.perform(Op::Approve(id(request).into(), true), false)
        .unwrap();
    device.perform(Op::Refresh, false).unwrap();
    assert!(device.state.unlocked && device.seed == e.seed);
    e
}
fn online(live: &Live) {
    // Three rapid forced drops reach 4 * 1.26 seconds of jittered backoff.
    // Bound the entire wait, including events queued before the disconnect.
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while let Some(left) = deadline.checked_duration_since(std::time::Instant::now()) {
        match live.events.recv_timeout(left) {
            Ok(Event::Online) => return,
            Ok(Event::Expired) | Err(_) => break,
            _ => {}
        }
    }
    panic!("No reconnect")
}
#[test]
fn exchange() {
    let mut server = Mock(
        Command::new("node")
            .args(["--import", "tsx", "server.mjs"])
            .current_dir("contract")
            .stdout(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut line = String::new();
    BufReader::new(server.0.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    assert!(line.starts_with("http://127.0.0.1:"));
    let base: &'static str = Box::leak(line.trim().to_owned().into_boxed_str());
    let mut a = client(base, "alpha");
    let mut b = client(base, "beta");
    a.perform(Op::Refresh, false).unwrap();
    a.perform(Op::Search("@beta".into()), false).unwrap();
    assert!(id(&a.state.found["person"]) == "beta");
    for accept in [false, true] {
        a.perform(Op::Request("beta".into()), false).unwrap();
        assert!(id(&a.state.people["outgoing"][0]) == "beta");
        b.perform(Op::Refresh, false).unwrap();
        assert!(id(&b.state.people["incoming"][0]) == "alpha");
        b.perform(Op::Friend("alpha".into(), accept), false)
            .unwrap();
        a.perform(Op::Refresh, false).unwrap();
        assert!(list(&a.state.people["outgoing"]).is_empty());
    }
    let people = list(&a.state.people["friends"]);
    let beta = people.iter().find(|p| id(p) == "beta").unwrap().clone();
    let core = people.iter().find(|p| id(p) == "core").unwrap().clone();
    let live = Live::start(a.api.clone(), a.device.clone(), false);
    online(&live);
    assert!(a.get("activity").unwrap()["away"] == true);
    live.activity(true);
    let wait_for = |active: bool| {
        for _ in 0..60 {
            if a.api.send("GET", "social/activity", None).unwrap()["active"] == active {
                return;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("activity not updated")
    };
    wait_for(true);
    live.activity(false);
    wait_for(false);
    let second = Live::start(b.api.clone(), b.device.clone(), true);
    online(&second);
    let mut png = Cursor::new(vec![]);
    image::DynamicImage::new_rgb8(32, 32)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    let (meta, bytes) = media::picture(png.get_ref()).unwrap();
    for (members, group, has_beta, has_core) in [
        (vec![beta.clone()], false, true, false),
        (vec![core.clone()], false, false, true),
        (vec![core.clone(), beta.clone()], true, true, true),
    ] {
        a.perform(
            Op::Create(
                members,
                if group {
                    "Studio".into()
                } else {
                    String::new()
                },
                group,
            ),
            false,
        )
        .unwrap();
        let room = a.state.active.clone();
        live.watch(&a);
        if has_beta && !group {
            assert!(
                matches!(live.events.recv_timeout(Duration::from_secs(5)),Ok(Event::Presence(uid,true)) if uid=="beta")
            );
            live.typing(a.passes[&room].clone(), true);
            assert!(
                matches!(second.events.recv_timeout(Duration::from_secs(5)),Ok(Event::Typing(r,uid,true)) if uid=="alpha"&&r==room)
            );
        }
        if has_beta {
            b.perform(Op::Refresh, false).unwrap();
            let receive = |socket: &Live| {
                for _ in 0..48 {
                    if let Event::Call(v) =
                        socket.events.recv_timeout(Duration::from_secs(5)).unwrap()
                    {
                        return v;
                    }
                }
                panic!("missing call event")
            };
            let cid = new_id();
            let call = crate::calls::endpoint(
                &a.api,
                "start",
                &json!({"id":cid,"conversationId":room}),
                &a.device,
            )
            .unwrap();
            for socket in [&live, &second] {
                assert!(receive(socket)["call"]["status"] == "ringing");
            }
            crate::calls::endpoint(&b.api, "join", &call, &b.device).unwrap();
            let ice = second.ice.lock().unwrap().clone();
            assert!(crate::calls::relay_servers(&b.api, &ice).is_some());
            assert!(
                crate::calls::relay_servers(&b.api, "https://example.invalid/social/ice?ticket=x")
                    .is_none()
            );
            for socket in [&live, &second] {
                assert!(receive(socket)["call"]["status"] == "active");
            }
            let context = || Seal::Call {
                conversation: &room,
                epoch: 1,
                id: &cid,
                sender: "alpha",
                device: &a.device,
                recipient: "beta",
            };
            let signal =
                json!({"type":"media","audio":true,"video":false,"n":1,"toDeviceId":b.device});
            let data = Channel::new(a.key(&room, 1).unwrap(), context())
                .seal(&signal)
                .unwrap();
            live.signal(json!({"t":"signal","pass":a.passes[&room],"callId":cid,"epoch":1,"toUserId":"beta","toDeviceId":b.device,"data":data}));
            let event = receive(&second);
            assert!(event["fromDeviceId"] == a.device);
            assert!(
                Channel::new(b.key(&room, 1).unwrap(), context())
                    .open(text(&event["data"]))
                    .unwrap()
                    == signal
            );
            crate::calls::endpoint(&b.api, "here", &call, &b.device).unwrap();
            crate::calls::endpoint(&a.api, "leave", &call, &a.device).unwrap();
            for socket in [&live, &second] {
                assert!(receive(socket)["call"]["status"] == "ended");
            }
        }
        let api = a.api.clone();
        let check = |action: &str| {
            api.send(
                "POST",
                &format!("social/conversations/{room}/core/{action}"),
                Some(json!({})),
            )
            .unwrap()
        };
        let photo = media::upload(&a.api, &room, meta.clone(), &bytes).unwrap();
        let op = || Op::Send {
            message: new_id(),
            body: json!({"v":1,"text":"private-fixture-original","media":[photo]}),
        };
        let first = op();
        a.perform(first.clone(), true).unwrap();
        a.perform(first, true).unwrap();
        assert!(a.state.messages.len() == 1);
        let msg = a.state.messages[0].clone();
        a.perform(Op::React(msg.clone(), "👍".into()), true)
            .unwrap();
        if has_beta {
            if !group {
                assert!(matches!(
                    second.events.recv_timeout(Duration::from_secs(5)),
                    Ok(Event::Refresh)
                ));
            }
            b.perform(Op::Open(room.clone()), true).unwrap();
            let receipt = a.get(&format!("conversations/{room}/messages")).unwrap();
            assert!(!receipt["messages"][0]["ciphertext"].is_null());
            a.perform(Op::Refresh, false).unwrap();
            assert!(
                list(&a.room().unwrap()["members"])
                    .iter()
                    .any(|m| id(&m["person"]) == "beta"
                        && m["seenSeq"] == 1
                        && m["deliveredSeq"] == 1)
            );
            let body = &b.state.messages[0]["body"];
            assert!(body["text"] == "private-fixture-original");
            assert!(media::load(&b.api, &body["media"][0]).unwrap() == bytes);
            assert!(!list(&body["reactions"]).is_empty());
        }
        if has_core {
            check("inspect");
        }
        a.perform(Op::Edit(msg.clone(), "private-fixture-edited".into()), true)
            .unwrap();
        if has_beta {
            b.perform(Op::Refresh, true).unwrap();
            assert!(b.state.messages[0]["body"]["text"] == "private-fixture-edited");
        }
        if has_core {
            check("edited");
        }
        a.perform(Op::Delete(id(&msg).into()), true).unwrap();
        if has_core {
            check("deleted");
        }
        if has_beta {
            b.perform(Op::Refresh, true).unwrap();
            assert!(!b.state.messages[0]["deletedAt"].is_null());
        }
        a.perform(op(), true).unwrap();
        a.write("POST", "drop", json!({})).unwrap();
        if has_core {
            check("reply");
        } else {
            b.perform(op(), true).unwrap();
        }
        online(&live);
        assert!(a.get("activity").unwrap()["away"] == true);
        a.perform(Op::Refresh, true).unwrap();
        let reply = &a.state.messages.last().unwrap()["body"];
        assert!(
            reply["text"]
                == if has_core {
                    "private-fixture-reply"
                } else {
                    "private-fixture-original"
                }
        );
        assert!(media::load(&a.api, &reply["media"][0]).unwrap() == bytes);
        if has_core {
            assert!(reply["reactions"][0]["emoji"] == "👍");
            check("change");
            a.perform(Op::Refresh, true).unwrap();
            assert!(a.state.messages.last().unwrap()["body"]["text"] == "private-fixture-changed");
            check("remove");
            a.perform(Op::Refresh, true).unwrap();
            assert!(!a.state.messages.last().unwrap()["deletedAt"].is_null());
        }
        if has_core {
            let url = "https://tenor.com/view/hello-gif-2071601017406156725";
            let gif = Op::Send {
                message: new_id(),
                body: json!({"v":1,"text":url}),
            };
            a.perform(gif, true).unwrap();
            check("gif");
            assert!(a.room().unwrap()["preview"] == "GIF");
            a.perform(Op::Open(room.clone()), false).unwrap();
            assert!(a.state.older && a.state.messages.len() == 2);
            a.perform(Op::Older, false).unwrap();
            assert!(a.state.messages.len() == 4);
            let file = Op::Send {
                message: new_id(),
                body: json!({"v":1,"text":"https://example.invalid/test.gif"}),
            };
            a.perform(file, true).unwrap();
            check("file");
            assert_eq!(a.state.messages.len(), 5);
            a.perform(Op::Refresh, true).unwrap();
            assert_eq!(a.state.messages.len(), 5);
            assert!(a.room().unwrap()["preview"] == "GIF");
        }
        if group {
            a.perform(Op::Mute(true), false).unwrap();
            assert!(a.room().unwrap()["muted"] == true);
            a.perform(Op::Rename("Summit".into()), true).unwrap();
            b.perform(Op::Refresh, true).unwrap();
            assert!(b.room().unwrap()["label"] == "Summit");
            for grant in [true, false] {
                let role = Op::Role("beta".into(), grant);
                a.perform(role, false).unwrap();
                b.perform(Op::Refresh, false).unwrap();
                let members = list(&b.room().unwrap()["members"]);
                let peer = members.iter().find(|m| id(&m["person"]) == "beta").unwrap();
                assert!((peer["role"] == "admin") == grant);
            }
            let mut changed = beta.clone();
            changed["publicKey"] = core["publicKey"].clone();
            a.pin(&changed, false).unwrap();
            assert!(a.safe().is_err());
            a.perform(Op::Refresh, true).unwrap();
            let old = *b.key(&room, 1).unwrap();
            a.perform(Op::Member(beta.clone(), false), true).unwrap();
            a.perform(op(), true).unwrap();
            let last = a.state.messages.last().unwrap();
            assert!(last["epoch"] == 2);
            assert!(
                Channel::new(
                    &old,
                    Seal::Message {
                        conversation: &room,
                        epoch: 2,
                        sender: "alpha",
                        id: id(last)
                    }
                )
                .open(text(&last["ciphertext"]))
                .is_err()
            );
            assert!(b.get(&format!("conversations/{room}/keys")).is_err());
            b.perform(Op::Refresh, true).unwrap();
            assert!(
                b.state.room().is_none() && b.state.messages.is_empty() && b.key(&room, 1).is_err()
            );
            check("reply");
            a.perform(Op::Refresh, true).unwrap();
            assert!(a.state.messages.last().unwrap()["body"]["text"] == "private-fixture-reply");
            a.perform(Op::Member(beta.clone(), true), true).unwrap();
            a.perform(op(), true).unwrap();
            b.perform(Op::Open(room.clone()), true).unwrap();
            assert!(b.key(&room, 2).is_err() && b.key(&room, 3).is_ok());
            assert!(b.state.messages.last().unwrap()["body"]["text"] == "private-fixture-original");
            b.perform(Op::Leave, false).unwrap();
            assert!(b.state.room().is_none());
        }
    }
    a.perform(Op::Friend("beta".into(), false), false).unwrap();
    a.perform(Op::Report("beta".into(), "spam".into()), false)
        .unwrap();
    a.perform(Op::Block("beta".into()), false).unwrap();
    assert!(a.perform(Op::Search("beta".into()), false).is_err());
    a.write("POST", "expire", json!({})).unwrap();
    loop {
        if matches!(
            live.events.recv_timeout(Duration::from_secs(6)).unwrap(),
            Event::Expired
        ) {
            break;
        }
    }
    assert!(matches!(
        live.events.recv_timeout(Duration::from_secs(2)),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected)
    ));
    assert!(a.get("refused").unwrap()["refused"] == 1);
}
