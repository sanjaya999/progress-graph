use super::messenger::{Engine, text};
use crate::api::Client;
use serde_json::{Value, json};
use std::{
    sync::mpsc::{self, Receiver, Sender, TryRecvError},
    thread,
    time::{Duration, Instant},
};
use tungstenite::{Message, stream::MaybeTlsStream};
pub enum Event {
    Refresh,
    Presence(String, bool),
    Typing(String, String, bool),
    Offline,
    Online,
}
enum Request {
    Watch(Vec<String>),
    Typing(String, bool),
}
pub struct Live {
    commands: Sender<Request>,
    pub events: Receiver<Event>,
}
impl Live {
    pub fn watch(&self, engine: &Engine) {
        let _ = self
            .commands
            .send(Request::Watch(engine.passes.values().cloned().collect()));
    }
    pub fn typing(&self, pass: String, on: bool) {
        let _ = self.commands.send(Request::Typing(pass, on));
    }
    pub fn start(api: Client<'static>, device: String) -> Self {
        let (commands, rx) = mpsc::channel();
        let (tx, events) = mpsc::channel();
        thread::spawn(move || {
            let mut backoff = 1;
            loop {
                let opened = api
                    .send("POST", "social/live", Some(json!({"deviceId":device})))
                    .ok()
                    .and_then(|v| {
                        let address = text(&v["url"]);
                        if !address.starts_with("wss://")
                            && !(cfg!(test) && address.starts_with("ws://127.0.0.1:"))
                        {
                            return None;
                        }
                        tungstenite::connect(address).ok()
                    });
                if let Some((mut ws, _)) = opened {
                    let tcp = match ws.get_mut() {
                        MaybeTlsStream::Plain(t) => t,
                        MaybeTlsStream::NativeTls(t) => t.get_ref(),
                        _ => return,
                    };
                    if tcp
                        .set_read_timeout(Some(Duration::from_millis(200)))
                        .is_err()
                    {
                        return;
                    }
                    let _ = tcp.set_write_timeout(Some(Duration::from_secs(5)));
                    if tx.send(Event::Online).is_err() {
                        return;
                    }
                    let mut ping = Instant::now();
                    let start = ping;
                    'socket: loop {
                        if start.elapsed() > Duration::from_secs(3300) {
                            break;
                        }
                        loop {
                            let frame = match rx.try_recv() {
                                Ok(Request::Watch(passes)) => {
                                    for group in passes.chunks(100) {
                                        if ws
                                            .send(Message::Text(
                                                json!({"t":"watch","passes":group})
                                                    .to_string()
                                                    .into(),
                                            ))
                                            .is_err()
                                        {
                                            break 'socket;
                                        }
                                    }
                                    continue;
                                }
                                Ok(Request::Typing(pass, on)) => {
                                    json!({"t":"typing","pass":pass,"on":on})
                                }
                                Err(TryRecvError::Disconnected) => {
                                    let _ = ws.close(None);
                                    return;
                                }
                                Err(TryRecvError::Empty) => break,
                            };
                            if ws.send(Message::Text(frame.to_string().into())).is_err() {
                                break 'socket;
                            }
                        }
                        if ping.elapsed() > Duration::from_secs(25) {
                            if ws.send(Message::Text("ping".into())).is_err() {
                                break;
                            }
                            ping = Instant::now();
                        }
                        let raw = match ws.read() {
                            Ok(Message::Text(v)) => v,
                            Ok(Message::Close(_)) => break,
                            Ok(_) => continue,
                            Err(tungstenite::Error::Io(e))
                                if matches!(
                                    e.kind(),
                                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                                ) =>
                            {
                                continue;
                            }
                            Err(_) => break,
                        };
                        let Ok(v) = serde_json::from_str::<Value>(&raw) else {
                            continue;
                        };
                        let user = text(&v["userId"]).to_owned();
                        let event = match text(&v["t"]) {
                            "typing" => Event::Typing(
                                text(&v["conversationId"]).into(),
                                user,
                                v["on"] == true,
                            ),
                            "presence" => Event::Presence(user, v["online"] == true),
                            "message" | "receipt" | "people" | "conversation" | "link" => {
                                Event::Refresh
                            }
                            _ => continue,
                        };
                        if tx.send(event).is_err() {
                            return;
                        }
                    }
                    if start.elapsed() > Duration::from_secs(10) {
                        backoff = 1
                    }
                }
                if tx.send(Event::Offline).is_err() {
                    return;
                }
                if matches!(
                    rx.recv_timeout(Duration::from_secs(backoff)),
                    Err(mpsc::RecvTimeoutError::Disconnected)
                ) {
                    return;
                }
                backoff = (backoff * 2).min(30);
            }
        });
        Self { commands, events }
    }
}
