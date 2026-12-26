use super::messenger::{Engine, text};
use crate::api::Client;
use serde_json::{Value, json};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use std::{
    sync::mpsc::{self, Receiver, Sender, TryRecvError},
    thread,
    time::{Duration, Instant},
};
use tungstenite::{Message, stream::MaybeTlsStream};
// UDP connect selects a local route without sending any packets.
fn route() -> Option<std::net::IpAddr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    Some(socket.local_addr().ok()?.ip())
}
pub enum Event {
    Refresh,
    Call(Value),
    Presence(String, bool),
    Typing(String, String, bool),
    Offline,
    Online,
    Expired,
}
enum Request {
    Watch(Vec<String>),
    Signal(Value),
    Typing(String, bool),
}
pub struct Live {
    pub ice: Arc<std::sync::Mutex<String>>,
    active: Arc<AtomicBool>,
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
    pub fn signal(&self, v: Value) {
        let _ = self.commands.send(Request::Signal(v));
    }
    pub fn activity(&self, value: bool) {
        self.active.store(value, Ordering::Release);
    }
    pub fn start(api: Client<'static>, device: String, initial: bool) -> Self {
        let active = Arc::new(AtomicBool::new(initial));
        let current = active.clone();
        let ice = Arc::new(std::sync::Mutex::new(String::new()));
        let relay = ice.clone();
        let (commands, rx) = mpsc::channel();
        let (tx, events) = mpsc::channel();
        let emit = move |event| {
            let sent = tx.send(event);
            crate::background::dispatch(crate::background::Action::Wake);
            sent
        };
        thread::spawn(move || {
            let mut backoff = 1;
            loop {
                let ticket = api.send("POST", "social/live", Some(json!({"deviceId":device})));
                if matches!(ticket, Err(crate::api::EXPIRED)) {
                    let _ = emit(Event::Expired);
                    return;
                }
                let mut announced = current.load(Ordering::Acquire);
                let opened = ticket.ok().and_then(|v| {
                    let address = text(&v["url"]);
                    if let Ok(mut target) = relay.lock() {
                        *target = text(&v["iceUrl"]).into();
                    }
                    if !address.starts_with("wss://")
                        && !((cfg!(test) || crate::background::probe().is_some())
                            && api.base.starts_with("http://127.0.0.1:")
                            && address.starts_with("ws://127.0.0.1:"))
                    {
                        return None;
                    }
                    let mut url = url::Url::parse(address).ok()?;
                    if !announced {
                        url.query_pairs_mut().append_pair("away", "1");
                    }
                    tungstenite::connect(url.as_str()).ok()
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
                    if emit(Event::Online).is_err() {
                        return;
                    }
                    let mut ping = Instant::now();
                    let start = ping;
                    let mut pong_due = false;
                    let mut last = std::time::SystemTime::now();
                    let address = route();
                    let mut checked = Instant::now();
                    'socket: loop {
                        if last.elapsed().unwrap_or_default() > Duration::from_secs(10)
                            || start.elapsed() > Duration::from_secs(3300)
                        {
                            backoff = 0;
                            break;
                        }
                        last = std::time::SystemTime::now();
                        if checked.elapsed() >= Duration::from_secs(3) {
                            if route() != address {
                                backoff = 0;
                                break;
                            }
                            checked = Instant::now();
                        }
                        let desired = current.load(Ordering::Acquire);
                        if desired != announced {
                            if ws
                                .send(Message::Text(
                                    json!({"t":"activity","active":desired}).to_string().into(),
                                ))
                                .is_err()
                            {
                                break;
                            }
                            announced = desired;
                        }
                        if pong_due && ping.elapsed() > Duration::from_secs(10) {
                            break;
                        }
                        loop {
                            let frame = match rx.try_recv() {
                                Ok(Request::Signal(v)) => v,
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
                            pong_due = true;
                        }
                        let raw = match ws.read() {
                            Ok(Message::Text(v)) => v,
                            Ok(Message::Close(Some(frame))) if u16::from(frame.code) == 4003 => {
                                backoff = 0;
                                break;
                            }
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
                        if raw.as_str() == "pong" {
                            pong_due = false;
                            continue;
                        }
                        let Ok(v) = serde_json::from_str::<Value>(&raw) else {
                            continue;
                        };
                        let user = text(&v["userId"]).to_owned();
                        let event = match text(&v["t"]) {
                            "signal" | "call" => Event::Call(v),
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
                        if emit(event).is_err() {
                            return;
                        }
                    }
                    if backoff == 0 {
                        backoff = 1;
                        continue;
                    }
                    if start.elapsed() > Duration::from_secs(10) {
                        backoff = 1
                    }
                }
                if emit(Event::Offline).is_err() {
                    return;
                }
                let delay = Duration::from_millis(
                    backoff * (750 + u64::from(uuid::Uuid::new_v4().as_bytes()[0]) * 2),
                );
                let address = route();
                let until = Instant::now() + delay;
                while let Some(remaining) = until.checked_duration_since(Instant::now()) {
                    if matches!(
                        rx.recv_timeout(remaining.min(Duration::from_secs(2))),
                        Err(mpsc::RecvTimeoutError::Disconnected)
                    ) {
                        return;
                    }
                    if address != route() {
                        break;
                    }
                }
                backoff = (backoff * 2).min(30);
            }
        });
        Self {
            active,
            ice,
            commands,
            events,
        }
    }
}
