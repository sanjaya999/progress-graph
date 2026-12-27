use super::*;
use progress_social::{Channel, Context as Seal};
use std::{
    io::{BufRead, BufReader, Read, Write},
    process::{Child, Stdio},
    sync::mpsc::{self, Receiver, Sender},
    thread,
};

struct Bell(std::sync::mpsc::Sender<()>);
impl Bell {
    fn start() -> Self {
        let (stop, rx) = mpsc::channel();
        thread::spawn(move || {
            use rodio::Source;
            let Ok((_out, device)) = rodio::OutputStream::try_default() else {
                return;
            };
            let Ok(sink) = rodio::Sink::try_new(&device) else {
                return;
            };
            for _ in 0..15 {
                for hz in [523.25, 659.25, 783.99] {
                    sink.append(
                        rodio::source::SineWave::new(hz)
                            .take_duration(Duration::from_millis(135))
                            .fade_in(Duration::from_millis(12))
                            .amplify(0.10),
                    );
                }
                if !matches!(
                    rx.recv_timeout(Duration::from_secs(3)),
                    Err(mpsc::RecvTimeoutError::Timeout)
                ) {
                    break;
                }
            }
        });
        Self(stop)
    }
}
impl Drop for Bell {
    fn drop(&mut self) {
        let _ = self.0.send(());
    }
}
struct Process {
    child: Option<Child>,
    pipe: Sender<V>,
    frames: Arc<std::sync::Mutex<HashMap<String, Arc<RenderImage>>>>,
}
impl Drop for Process {
    fn drop(&mut self) {
        let _ = self.pipe.send(json!({"op":"stop"}));
        if let Some(mut child) = self.child.take() {
            thread::spawn(move || {
                for _ in 0..20 {
                    if child.try_wait().ok().flatten().is_some() {
                        return;
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                let _ = child.kill();
                let _ = child.wait();
            });
        }
    }
}
fn wake() {
    background::dispatch(background::Action::Wake);
}
fn post(tx: &Sender<V>, msg: V) {
    if tx.send(msg).is_ok() {
        wake();
    }
}
impl Process {
    fn launch(tx: Sender<V>) -> Option<Self> {
        let mut exe = background::startup::program().ok()?;
        if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_some() {
            exe = std::env::current_exe().ok()?;
        }
        exe.set_file_name(format!("progress-media{}", std::env::consts::EXE_SUFFIX));
        let mut cmd = std::process::Command::new(exe);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let mut input = child.stdin.take()?;
        let output = child.stdout.take()?;
        let (pipe, rx) = mpsc::channel();
        thread::spawn(move || {
            for msg in rx {
                if writeln!(input, "{msg}").is_err() {
                    break;
                }
            }
        });
        let frames = Arc::new(std::sync::Mutex::new(HashMap::new()));
        let output_frames = frames.clone();
        thread::spawn(move || {
            let mut reader = BufReader::new(output);
            let mut line = String::new();
            loop {
                line.clear();
                if !matches!(reader.read_line(&mut line), Ok(1..)) {
                    break;
                }
                let Ok(v) = serde_json::from_str::<V>(&line) else {
                    continue;
                };
                if let Some(key) = v["frame"].as_str() {
                    let (Some(w @ 1..=960), Some(h @ 1..=960)) =
                        (v["width"].as_u64(), v["height"].as_u64())
                    else {
                        break;
                    };
                    let mut bytes = vec![0; (w * h * 4) as usize];
                    if reader.read_exact(&mut bytes).is_err() {
                        break;
                    }
                    if let Some(buffer) = ::image::RgbaImage::from_raw(w as u32, h as u32, bytes)
                        && let Ok(mut images) = output_frames.lock()
                    {
                        let frame = ::image::Frame::new(buffer);
                        images.insert(key.to_owned(), Arc::new(RenderImage::new(vec![frame])));
                        wake();
                    }
                } else {
                    post(&tx, v);
                }
            }
            post(&tx, json!({"failed":true}));
        });
        Some(Self {
            child: Some(child),
            pipe,
            frames,
        })
    }
}
pub struct Call {
    bell: Option<Bell>,
    summary: V,
    label: String,
    api: Client<'static>,
    user: String,
    device: String,
    epoch: u32,
    key: [u8; 32],
    pass: String,
    tx: Sender<V>,
    rx: Receiver<V>,
    media: Option<Process>,
    ringing: bool,
    checking: bool,
    muted: bool,
    started: Instant,
    beat: Instant,
    frames: HashMap<String, Arc<RenderImage>>,
    silent: HashSet<String>,
    no_video: HashSet<String>,
    camera: bool,
    start_video: bool,
    choices: Vec<String>,
    camera_index: usize,
    devices: bool,
    inputs: Vec<String>,
    outputs: Vec<String>,
    peers: HashMap<String, String>,
    states: HashMap<String, String>,
    pending: Vec<V>,
    newest: HashMap<(String, String), u64>,
    stamp: u64,
    info: &'static str,
    window: Option<AnyWindowHandle>,
    ice: String,
}
impl Drop for Call {
    fn drop(&mut self) {
        progress_notify::clear(&self.tag());
        if self.joined() && self.summary["status"] != "ended" && !background::fixture() {
            self.request("leave");
        }
    }
}
pub(crate) fn endpoint(api: &Client<'_>, action: &str, call: &V, device: &str) -> api::Result<V> {
    let (url, body) = if action == "start" {
        (
            "social/calls".into(),
            json!({"id":id(call),"deviceId":device,"conversationId":call["conversationId"],"video":call["video"]==true}),
        )
    } else {
        (
            format!("social/calls/{}/{action}", id(call)),
            json!({"deviceId":device}),
        )
    };
    api.send("POST", &url, Some(body))
        .map(|v| v["call"].clone())
}
pub(crate) fn relay_servers(api: &Client<'_>, ice: &str) -> Option<V> {
    let relay = Client {
        base: api.base,
        token: String::new(),
    };
    let path = ice.strip_prefix(api.base)?.strip_prefix('/')?;
    if !path.starts_with("social/ice?ticket=") {
        return None;
    }
    let mut media = relay.send("GET", path, None).ok()?;
    media["iceServers"]
        .is_array()
        .then(|| media["iceServers"].take())
}
fn can_ring(room: &V, summary: &V, me: &str, declined: bool) -> bool {
    room["muted"] != true
        && !declined
        && summary["status"] == "ringing"
        && summary["startedBy"] != me
        && !list(&summary["participants"])
            .iter()
            .any(|p| p["userId"] == me)
        && chrono::DateTime::parse_from_rfc3339(text(&summary["startedAt"]))
            .is_ok_and(|ts| (api::server_now() - ts.to_utc()).num_seconds() < 45)
}
impl Call {
    fn camera_request(&self, on: bool) {
        self.send(json!({"op":"camera","enabled":on,"index":self.camera_index,"count":self.peers.len()+1}));
    }
    pub fn target(&self, tag: &str) -> Option<AnyWindowHandle> {
        self.window.filter(|_| tag == self.tag())
    }
    fn tag(&self) -> String {
        format!("call-{}", id(&self.summary))
    }
    pub fn joined(&self) -> bool {
        !self.ringing && !self.checking
    }
    fn send(&self, v: V) {
        if let Some(p) = &self.media {
            let _ = p.pipe.send(v);
        }
    }
    pub fn reconnect(&mut self) {
        if self.media.is_some() {
            self.beat = Instant::now();
            self.request("here");
            self.send(json!({"op":"restart"}));
        }
    }
    fn request(&self, action: &'static str) {
        let (api, device, call, tx, ice) = (
            self.api.clone(),
            self.device.clone(),
            self.summary.clone(),
            self.tx.clone(),
            self.ice.clone(),
        );
        thread::spawn(move || {
            if action == "check" {
                let blocked = api.send("GET", "social/blocks", None);
                if blocked.as_ref().is_ok_and(|b| {
                    !list(&b["blocked"])
                        .iter()
                        .any(|p| p["id"] == call["startedBy"])
                }) {
                    post(&tx, json!({"ring":true}));
                } else {
                    post(&tx, json!({"dismiss":true}));
                }
                return;
            }
            let result = endpoint(&api, action, &call, &device);
            if matches!(action, "decline" | "leave") {
                return;
            }
            let Ok(summary) = result else {
                if action == "here"
                    && result.err().is_some_and(|s| {
                        s.starts_with("Could not connect") || s.starts_with("Server unavailable")
                    })
                {
                    post(&tx, json!({"retry":true}));
                } else {
                    post(&tx, json!({"failed":true}));
                }
                return;
            };
            if action == "here" {
                post(&tx, json!({"summary":summary}));
                return;
            }
            let Some(media) = relay_servers(&api, &ice) else {
                let _ = endpoint(&api, "leave", &summary, &device);
                post(&tx, json!({"failed":true}));
                return;
            };
            if tx.send(json!({"joined":summary,"servers":media})).is_err() {
                let _ = endpoint(&api, "leave", &summary, &device);
            }
            wake();
        });
    }
    fn sync(&mut self) -> bool {
        let participants = list(&self.summary["participants"]);
        if self.summary["status"] == "ended" || participants.len() > 6 {
            return false;
        }
        if self.ringing {
            return self.summary["status"] == "ringing"
                && !participants.iter().any(|p| p["userId"] == self.user);
        }
        if self.media.is_none() {
            return true;
        }
        if !participants
            .iter()
            .any(|p| p["userId"] == self.user && p["deviceId"] == self.device)
        {
            return false;
        }
        let next: HashMap<String, String> = participants
            .iter()
            .filter(|p| p["userId"] != self.user)
            .map(|p| {
                (
                    text(&p["deviceId"]).to_owned(),
                    text(&p["userId"]).to_owned(),
                )
            })
            .collect();
        for d in self.peers.keys() {
            if !next.contains_key(d) {
                self.send(json!({"op":"remove","peer":d}));
                self.states.remove(d);
                self.no_video.remove(d);
                self.silent.remove(d);
            }
        }
        for (d, u) in &next {
            if !self.peers.contains_key(d) {
                self.send(json!({"op":"add","peer":d,"polite":self.user>*u}));
            }
        }
        self.send(json!({"op":"layout","count":participants.len()}));
        self.peers = next;
        for msg in std::mem::take(&mut self.pending) {
            self.receive(msg);
        }
        true
    }
    fn channel(&self, user: &str, device: &str, to: &str) -> Channel {
        Channel::new(
            &self.key,
            Seal::Call {
                conversation: text(&self.summary["conversationId"]),
                epoch: self.epoch,
                id: id(&self.summary),
                sender: user,
                device,
                recipient: to,
            },
        )
    }
    fn receive(&mut self, v: V) {
        if v["callId"] != self.summary["id"]
            || v["conversationId"] != self.summary["conversationId"]
            || v["epoch"] != self.epoch
        {
            return;
        }
        let (user, device) = (text(&v["fromUserId"]), text(&v["fromDeviceId"]));
        if self.peers.get(device).map(String::as_str) != Some(user) {
            if self.pending.len() < 128 {
                self.pending.push(v);
            }
            return;
        }
        let Ok(signal) = self
            .channel(user, device, &self.user)
            .open(text(&v["data"]))
        else {
            return;
        };
        let kind = text(&signal["type"]);
        if signal["toDeviceId"] != self.device
            || !matches!(kind, "description" | "candidate" | "media")
        {
            return;
        }
        let n = signal["n"].as_u64().unwrap_or(0);
        let last = self.newest.entry((device.into(), kind.into())).or_default();
        if n <= *last || n > 9007199254740991 {
            return;
        }
        *last = n;
        if kind == "media" {
            if signal["audio"] == false {
                self.silent.insert(device.into());
            } else {
                self.silent.remove(device);
            }
            if signal["video"] == false {
                self.no_video.insert(device.into());
            } else {
                self.no_video.remove(device);
            }
            return;
        }
        self.send(json!({"op":"receive","peer":device,"signal":signal}));
    }
    fn broadcast(&mut self, live: &live::Live) {
        for peer in self.peers.keys().cloned().collect::<Vec<_>>() {
            self.transmit(
                live,
                &peer,
                json!({"type":"media","audio":!self.muted,"video":self.camera}),
            );
        }
    }
    fn transmit(&mut self, live: &live::Live, device: &str, mut signal: V) {
        let Some(user) = self.peers.get(device) else {
            return;
        };
        self.stamp = (self.stamp + 1).max(api::server_now().timestamp_millis() as u64);
        signal["n"] = json!(self.stamp);
        signal["toDeviceId"] = json!(device);
        if let Ok(data) = self.channel(&self.user, &self.device, user).seal(&signal) {
            live.signal(json!({"t":"signal","callId":id(&self.summary),"pass":self.pass,"epoch":self.epoch,"toUserId":user,"toDeviceId":device,"data":data}));
        }
    }
}
impl Desktop {
    pub fn dial(&mut self, video: bool, cx: &mut Context<Self>) {
        let Some(room) = self.inbox.room() else {
            return;
        };
        let summary = if room["call"].is_object() {
            room["call"].clone()
        } else {
            json!({"id":new_id(),"conversationId":id(room),"status":"starting","video":video})
        };
        self.begin_call(summary, false, cx);
    }
    fn begin_call(&mut self, summary: V, incoming: bool, cx: &mut Context<Self>) {
        if self.call.is_some() || !self.inbox.unlocked || self.offline || background::fixture() {
            if !incoming && !background::fixture() {
                self.error = Some(if self.call.is_some() {
                    "End your current call first."
                } else if self.offline {
                    "Connect to the internet to call."
                } else {
                    "Unlock messages before calling."
                });
                cx.notify();
            }
            return;
        }
        let target = text(&summary["conversationId"]);
        let Some(room) = self.inbox.rooms.iter().find(|r| id(r) == target) else {
            return;
        };
        if incoming {
            self.declined
                .retain(|_, at| at.elapsed() < Duration::from_secs(60));
            let me = id(&self.inbox.me["profile"]);
            if self.muted
                || !can_ring(
                    room,
                    &summary,
                    me,
                    self.declined.contains_key(text(&summary["startedBy"])),
                )
            {
                return;
            }
        }
        if room["needsRotation"] == true
            || list(&room["members"]).iter().any(|m| {
                self.inbox
                    .changed
                    .iter()
                    .any(|p| p["id"] == m["person"]["id"])
            })
        {
            if !incoming {
                self.error = Some("Verify member keys before calling.");
                cx.notify();
            }
            return;
        }
        let Some(e) = &self.engine else {
            if !incoming {
                self.error = Some("Messages are syncing. Try again in a moment.");
                cx.notify();
            }
            self.dirty = true;
            return;
        };
        let epoch = room["epoch"].as_u64().unwrap_or(0) as u32;
        let ice = self
            .live
            .as_ref()
            .and_then(|live| live.ice.lock().ok().map(|i| i.clone()))
            .unwrap_or_default();
        let (Ok(key), Some(pass)) = (e.key(target, epoch), e.passes.get(target)) else {
            self.error = Some("Refresh messages before calling.");
            cx.notify();
            return;
        };
        let (tx, rx) = mpsc::channel();
        let action = if incoming {
            "check"
        } else if summary["status"] == "starting" {
            "start"
        } else {
            "join"
        };
        let call = Call {
            bell: None,
            start_video: !incoming && summary["status"] == "starting" && summary["video"] == true,
            summary,
            label: text(&room["label"]).into(),
            api: e.api.clone(),
            user: e.user.clone(),
            device: e.device.clone(),
            epoch,
            key: *key,
            pass: pass.clone(),
            tx,
            rx,
            media: None,
            ringing: incoming,
            checking: incoming,
            muted: false,
            started: Instant::now(),
            beat: Instant::now(),
            frames: HashMap::new(),
            silent: HashSet::new(),
            no_video: HashSet::new(),
            camera: false,
            choices: vec![],
            camera_index: 0,
            devices: false,
            inputs: vec![],
            outputs: vec![],
            peers: HashMap::new(),
            states: HashMap::new(),
            pending: vec![],
            newest: HashMap::new(),
            stamp: 0,
            info: "Connecting…",
            window: None,
            ice,
        };
        call.request(action);
        self.call = Some(call);
        self.announce();
        if !incoming {
            self.call_window(cx);
        }
        let key = self.call.as_ref().unwrap().started;
        cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(Duration::from_secs(1)).await;
                if !this
                    .update(cx, |s, cx| {
                        if s.call.as_ref().is_none_or(|c| c.started != key) {
                            return false;
                        }
                        s.poll_call(cx);
                        cx.notify();
                        true
                    })
                    .unwrap_or(false)
                {
                    break;
                }
            }
        })
        .detach();
        cx.notify();
    }
    pub fn catch_calls(&mut self, cx: &mut Context<Self>) {
        if let Some(c) = &mut self.call {
            let room = text(&c.summary["conversationId"]);
            if let Some(e) = &self.engine
                && let Some(pass) = e.passes.get(room)
            {
                c.pass = pass.clone();
            }
            if let Some(row) = self.inbox.rooms.iter().find(|r| id(r) == room) {
                if (c.ringing && row["muted"] == true)
                    || row["epoch"] != c.epoch
                    || row["needsRotation"] == true
                    || list(&row["members"]).iter().any(|m| {
                        self.inbox
                            .changed
                            .iter()
                            .any(|p| p["id"] == m["person"]["id"])
                    })
                {
                    self.finish_call(cx);
                    return;
                }
                if row["call"]["id"] == c.summary["id"] {
                    c.summary = row["call"].clone();
                    if !c.sync() {
                        self.finish_call(cx);
                    }
                }
            } else {
                self.finish_call(cx);
            }
        } else {
            for summary in self
                .inbox
                .rooms
                .iter()
                .map(|r| r["call"].clone())
                .filter(|v| v["status"] == "ringing")
                .collect::<Vec<_>>()
            {
                self.begin_call(summary, true, cx);
            }
        }
    }
    pub fn call_event(&mut self, v: V, cx: &mut Context<Self>) {
        if v["t"] == "signal" {
            if let Some(c) = &mut self.call {
                c.receive(v);
            }
            return;
        }
        let summary = &v["call"];
        if let Some(c) = &mut self.call {
            if c.summary["id"] == summary["id"] {
                c.summary = summary.clone();
                if !c.sync() {
                    self.finish_call(cx);
                }
            }
        } else {
            self.begin_call(summary.clone(), true, cx);
        }
        self.dirty = true;
    }
    fn close_panel(&mut self, cx: &mut Context<Self>) {
        if let Some(c) = &mut self.call {
            c.window = None;
            if c.ringing {
                self.declined
                    .insert(text(&c.summary["startedBy"]).into(), Instant::now());
                c.request("decline");
            }
        }
        self.finish_call(cx);
    }
    pub(super) fn finish_call(&mut self, cx: &mut Context<Self>) {
        if let Some(mut c) = self.call.take() {
            for (_, frame) in c.frames.drain() {
                cx.drop_image(frame, None);
            }
            if let Some(handle) = c.window {
                cx.defer(move |cx| {
                    let _ = handle.update(cx, |_, w, _| w.remove_window());
                });
            }
        }
        self.announce();
        self.dirty = true;
        cx.notify();
    }
    pub fn poll_call(&mut self, cx: &mut Context<Self>) {
        let Some(c) = &mut self.call else { return };
        if c.summary["status"] == "ringing"
            && c.joined()
            && chrono::DateTime::parse_from_rfc3339(text(&c.summary["startedAt"]))
                .is_ok_and(|ts| (api::server_now() - ts.to_utc()).num_seconds() >= 45)
        {
            self.error = Some("No answer.");
            self.finish_call(cx);
            return;
        }
        if c.ringing
            && (self.muted
                || c.started.elapsed().as_secs() >= 45
                || chrono::DateTime::parse_from_rfc3339(text(&c.summary["startedAt"]))
                    .is_ok_and(|ts| (api::server_now() - ts.to_utc()).num_seconds() >= 45))
        {
            self.finish_call(cx);
            return;
        }
        if c.media.is_some() && c.beat.elapsed().as_secs() >= 55 {
            c.request("here");
            c.beat = Instant::now();
        }
        c.frames.retain(|key, image| {
            if key == "local" || c.peers.contains_key(key) && !c.no_video.contains(key) {
                return true;
            }
            cx.drop_image(image.clone(), None);
            cx.notify();
            false
        });
        if let Some(media) = &c.media
            && let Ok(mut images) = media.frames.lock()
            && !images.is_empty()
        {
            for (key, image) in images.drain() {
                if (key == "local" && c.camera
                    || c.peers.contains_key(&key) && !c.no_video.contains(&key))
                    && let Some(previous) = c.frames.insert(key, image)
                {
                    cx.drop_image(previous, None);
                }
            }
            cx.notify();
        }
        while let Ok(v) = c.rx.try_recv() {
            if v["failed"] == true || v["dismiss"] == true {
                if v["failed"] == true {
                    self.error = Some("Call unavailable. Check your connection and audio devices.");
                }
                self.finish_call(cx);
                return;
            }
            if v["ring"] == true {
                c.checking = false;
                if !background::choice(notices::QUIET) {
                    c.bell = Some(Bell::start());
                }
                progress_notify::show(progress_notify::Note {
                    tag: c.tag(),
                    title: c.label.clone(),
                    body: "Incoming call".into(),
                    silent: true,
                });
                self.call_window(cx);
                return;
            }
            if v["retry"] == true {
                c.info = "Reconnecting…";
                c.beat = Instant::now() - Duration::from_secs(45);
            }
            if v["summary"].is_object() {
                c.summary = v["summary"].clone();
                if !c.sync() {
                    self.finish_call(cx);
                    return;
                }
            }
            if v["joined"].is_object() {
                c.summary = v["joined"].clone();
                c.media = Process::launch(c.tx.clone());
                if c.media.is_none() {
                    self.error = Some("Call helper missing. Repair the installation.");
                    self.finish_call(cx);
                    return;
                }
                c.send(json!({"op":"init","ice":v["servers"]}));
                c.send(json!({"op":"mute","muted":c.muted}));
                if c.start_video {
                    c.camera_request(true);
                }
                if !c.sync() {
                    self.finish_call(cx);
                    return;
                }
            }
            if let Some(items) = v["cameras"].as_array() {
                c.choices = items.iter().map(|x| text(x).to_string()).collect();
            }
            if let Some(on) = v["camera"].as_bool() {
                c.camera = on;
                if on && c.info.starts_with("Camera") {
                    c.info = "Connecting…";
                }
                if !on && let Some(img) = c.frames.remove("local") {
                    cx.drop_image(img, None);
                }
                if let Some(live) = &self.live {
                    c.broadcast(live);
                }
            }
            if v["inputs"].is_array() {
                c.inputs = list(&v["inputs"])
                    .iter()
                    .map(|x| text(x).to_owned())
                    .collect();
                c.outputs = list(&v["outputs"])
                    .iter()
                    .map(|x| text(x).to_owned())
                    .collect();
                c.info = if c.inputs.is_empty() {
                    "Microphone unavailable. Check permissions."
                } else if c.outputs.is_empty() {
                    "No speaker available."
                } else {
                    "Waiting for audio…"
                };
            }
            if v["error"].is_string() {
                c.info = if v["error"] == "camera" {
                    "Camera unavailable. Check permissions."
                } else {
                    "Audio unavailable. Check device permissions."
                };
            }
            if let Some(state) = v["state"].as_str() {
                if state == "Connected"
                    && let Some(live) = &self.live
                {
                    c.broadcast(live);
                }
                c.states.insert(text(&v["peer"]).into(), state.into());
                if state == "Failed" {
                    c.send(json!({"op":"restart"}));
                }
            }
            if v["signal"].is_object()
                && let Some(live) = &self.live
            {
                c.transmit(live, text(&v["peer"]), v["signal"].clone());
            }
            cx.notify();
        }
    }
    fn call_window(&mut self, cx: &mut Context<Self>) {
        let view = cx.entity();
        let size = size(px(440.), px(430.));
        let bounds = cx.primary_display().map(|d| {
            let r = d.visible_bounds();
            WindowBounds::Windowed(Bounds::new(
                point(r.right() - size.width - px(18.), r.top() + px(18.)),
                size,
            ))
        });
        let options = WindowOptions {
            kind: WindowKind::Floating,
            window_bounds: bounds,
            focus: true,
            ..Default::default()
        };
        cx.activate(true);
        let call_id = id(&self.call.as_ref().unwrap().summary).to_owned();
        cx.defer(move |cx| {
            gpui::open_window(options, cx, move |window, cx| {
                window.set_window_title("Progress Graph call");
                let handle = window.window_handle();
                view.update(cx, |s, _| {
                    if let Some(c) = &mut s.call
                        && id(&c.summary) == call_id
                    {
                        c.window = Some(handle);
                    } else {
                        window.remove_window();
                    }
                });
                let weak = view.downgrade();
                window.on_window_should_close(cx, move |_, cx| {
                    let _ = weak.update(cx, |s, cx| {
                        s.close_panel(cx);
                    });
                    true
                });
                cx.new(|cx| {
                    cx.observe(&view, |_, _, cx| cx.notify()).detach();
                    Panel(view)
                })
            })
            .detach();
        });
    }
}
struct Panel(Entity<Desktop>);
impl Render for Panel {
    fn render(&mut self, w: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let p = Palette::get(cx);
        let Some(c) = &self.0.read(cx).call else {
            return div();
        };
        let mut body = div()
            .size_full()
            .bg(p.canvas)
            .text_color(p.ink)
            .font_family(FONT)
            .flex()
            .flex_col()
            .items_center()
            .justify_center()
            .gap_3()
            .p_3();
        let connected = c.states.values().filter(|s| *s == "Connected").count();
        let status: String = if c.ringing {
            if c.summary["video"] == true {
                "Incoming video call".into()
            } else {
                "Incoming voice call".into()
            }
        } else if connected > 0
            && !c.inputs.is_empty()
            && !c.outputs.is_empty()
            && !c.info.contains("unavailable")
        {
            let elapsed = chrono::DateTime::parse_from_rfc3339(text(&c.summary["answeredAt"]))
                .map(|t| (api::server_now() - t.to_utc()).num_seconds().max(0))
                .unwrap_or_default();
            let muted = if !c.silent.is_empty() {
                " · Muted"
            } else {
                ""
            };
            format!(
                "{} in call · {}:{:02}{muted}",
                connected + 1,
                elapsed / 60,
                elapsed % 60
            )
        } else {
            c.info.into()
        };
        body = body.child(
            h_flex()
                .w_full()
                .gap_3()
                .child(p.avatar(&c.label))
                .child(
                    v_flex()
                        .min_w_0()
                        .flex_1()
                        .child(title(c.label.clone(), 18.).truncate())
                        .child(p.caption(status)),
                )
                .when(!c.ringing, |header| {
                    header.child(
                        p.action("full", "Full screen", false)
                            .on_click(|_, w, _| w.toggle_fullscreen()),
                    )
                }),
        );
        if !c.frames.is_empty() {
            let mut keys = c
                .frames
                .keys()
                .filter(|key| *key == "local" || c.peers.contains_key(*key))
                .collect::<Vec<_>>();
            keys.sort_by(|a, b| (**a == "local").cmp(&(**b == "local")).then(a.cmp(b)));
            let inset = keys.len() == 2 && c.frames.contains_key("local");
            if inset {
                keys.pop();
            }
            let columns = if keys.len() > 1 { 2 } else { 1 };
            let mut tiles = v_flex()
                .relative()
                .flex_1()
                .min_h_0()
                .w_full()
                .gap_1()
                .rounded(px(16.))
                .overflow_hidden()
                .bg(rgb(0x000000));
            for group in keys.chunks(columns) {
                let mut row = h_flex().flex_1().min_h_0().w_full().gap_1();
                for key in group {
                    row = row.child(
                        img(c.frames[*key].clone())
                            .flex_1()
                            .min_w_0()
                            .h_full()
                            .object_fit(ObjectFit::Contain),
                    );
                }
                tiles = tiles.child(row);
            }
            if inset {
                tiles = tiles.child(
                    img(c.frames["local"].clone())
                        .absolute()
                        .bottom_2()
                        .right_2()
                        .w(px(104.))
                        .h(px(60.))
                        .rounded(px(10.))
                        .object_fit(ObjectFit::Contain),
                );
            }
            body = body.child(tiles);
        } else {
            body = body.child(
                h_flex()
                    .w_full()
                    .flex_1()
                    .min_h_0()
                    .justify_center()
                    .bg(p.paper)
                    .rounded(px(20.))
                    .child(p.avatar(&c.label).size(px(88.)).text_size(px(32.))),
            );
        }
        let mut bar = h_flex().gap_1().flex_wrap().justify_center();
        if c.ringing {
            let video = c.summary["video"] == true;
            for camera in [video, false].into_iter().take(if video { 2 } else { 1 }) {
                let label = if camera {
                    "Answer with video"
                } else if video {
                    "Audio only"
                } else {
                    "Answer"
                };
                bar = bar.child(
                    p.action(label, label, camera || !video)
                        .on_click(cx.listener(move |panel, _, _, cx| {
                            panel.0.update(cx, |s, cx| {
                                if let Some(c) = &mut s.call
                                    && c.ringing
                                {
                                    progress_notify::clear(&c.tag());
                                    c.bell = None;
                                    c.ringing = false;
                                    c.start_video = camera;
                                    c.request("join");
                                    s.announce();
                                    cx.notify();
                                }
                            })
                        })),
                );
            }
        } else {
            bar = bar
                .child(
                    p.action("mic", if c.muted { "Unmute" } else { "Mute" }, false)
                        .on_click(cx.listener(|panel, _, _, cx| {
                            panel.0.update(cx, |s, cx| {
                                if let Some(c) = &mut s.call {
                                    c.muted = !c.muted;
                                    c.send(json!({"op":"mute","muted":c.muted}));
                                    if let Some(live) = &s.live {
                                        c.broadcast(live);
                                    }
                                    cx.notify();
                                }
                            })
                        })),
                )
                .child(
                    p.action(
                        "cam",
                        if c.camera { "Stop video" } else { "Video" },
                        c.camera,
                    )
                    .on_click(cx.listener(|panel, _, _, cx| {
                        if let Some(c) = &panel.0.read(cx).call {
                            c.camera_request(!c.camera);
                        }
                    })),
                )
                .child(
                    p.action("devices", "Devices", c.devices)
                        .on_click(cx.listener(|panel, _, _, cx| {
                            panel.0.update(cx, |s, cx| {
                                if let Some(c) = &mut s.call {
                                    c.devices = !c.devices;
                                    if c.devices {
                                        c.send(json!({"op":"devices"}));
                                    }
                                    cx.notify();
                                }
                            });
                        })),
                );
            if c.devices {
                let mut panel = v_flex()
                    .id("sources")
                    .max_h(px(130.))
                    .overflow_y_scroll()
                    .gap_1();
                for (key, label, items) in [
                    ("input", "Mic", &c.inputs),
                    ("output", "Speaker", &c.outputs),
                    ("camera", "Camera", &c.choices),
                ] {
                    for (i, name) in items.iter().enumerate() {
                        panel = panel.child(
                            p.action(
                                format!("{key}-{i}"),
                                format!("{label} · {}", name.chars().take(32).collect::<String>()),
                                false,
                            )
                            .on_click(cx.listener(
                                move |panel, _, _, cx| {
                                    panel.0.update(cx, |s, cx| {
                                        if let Some(c) = &mut s.call {
                                            if key == "camera" {
                                                c.camera_index = i;
                                                c.camera_request(true);
                                            } else {
                                                c.send(json!({"op":key,"index":i}));
                                            }
                                            c.devices = false;
                                            cx.notify();
                                        }
                                    })
                                },
                            )),
                        );
                    }
                }
                body = body.child(panel);
            }
        }
        bar = bar.child(
            p.action("end", if c.ringing { "Decline" } else { "End" }, false)
                .bg(p.soft[2])
                .text_color(p.tone[2])
                .on_click(cx.listener(|panel, _, _, cx| {
                    panel.0.update(cx, |s, cx| {
                        if let Some(c) = &s.call
                            && c.ringing
                        {
                            s.declined
                                .insert(text(&c.summary["startedBy"]).into(), Instant::now());
                            c.request("decline");
                        }
                        s.finish_call(cx);
                    })
                })),
        );
        v_flex()
            .size_full()
            .capture_key_down(chrome::quit)
            .when(chrome::shown(w), |root| {
                root.child(chrome::bar(
                    w,
                    p,
                    "Progress Graph call",
                    cx.listener(|panel, _, w, cx| {
                        panel.0.update(cx, |s, cx| s.close_panel(cx));
                        w.remove_window();
                    }),
                ))
            })
            .child(body.flex_1().min_h_0().child(bar))
    }
}
#[cfg(debug_assertions)]
pub fn capture(
    cx: &mut App,
    view: Entity<Desktop>,
    screen: String,
) -> Task<gpui::Result<(AnyWindowHandle, Entity<Desktop>)>> {
    let bounds = WindowBounds::centered(
        None,
        size(
            px(if screen.contains("narrow") {
                380.
            } else {
                480.
            }),
            px(430.),
        ),
        cx,
    );
    let copy = view.clone();
    let task = gpui::open_window(
        WindowOptions {
            window_bounds: Some(bounds),
            ..Default::default()
        },
        cx,
        move |w, cx| {
            w.set_window_title("Progress Graph");
            Theme::change(
                if screen.ends_with("dark") {
                    ThemeMode::Dark
                } else {
                    ThemeMode::Light
                },
                Some(w),
                cx,
            );
            let ringing = screen.starts_with("ringing");
            let mut frames = HashMap::new();
            if screen.starts_with("video-") {
                let bars = [
                    [200, 200, 200, 255],
                    [10, 200, 200, 255],
                    [190, 180, 20, 255],
                    [0, 164, 8, 255],
                    [165, 16, 190, 255],
                    [16, 34, 198, 255],
                    [165, 52, 22, 255],
                ];
                let pixels = ::image::RgbaImage::from_fn(640, 360, |x, y| {
                    let mut c = bars[(x * 7 / 640) as usize];
                    if y > 278 {
                        c = [32, 32, 32, 255];
                    }
                    ::image::Rgba(c)
                });
                frames.insert(
                    "demo".into(),
                    Arc::new(RenderImage::new(vec![::image::Frame::new(pixels)])),
                );
            }
            let (tx, rx) = mpsc::channel();
            copy.update(cx, |s, _| {
                s.call = Some(Call {
                    summary: json!({"id":"sample","status":"ended","video":screen.starts_with("ringing-video-")}),
                    label: "Fern".into(),
                    api: Client {
                        base: "http://127.0.0.1:1",
                        token: String::new(),
                    },
                    user: String::new(),
                    device: String::new(),
                    epoch: 1,
                    key: progress_social::random_key(),
                    pass: String::new(),
                    tx,
                    rx,
                    media: None,
                    ringing,
                    checking: false,
                    muted: false,
                    started: Instant::now(),
                    beat: Instant::now(),
                    frames,
                    silent: HashSet::new(),
            no_video: HashSet::new(),
                    start_video: false,
                    camera: screen.starts_with("video-"),
                    choices: vec!["Built-in camera".into()],
                    camera_index: 0,
                    devices: screen.starts_with("devices-call-"),
                    inputs: vec!["Built-in microphone".into()],
                    outputs: vec!["Headphones".into()],
                    peers: HashMap::from([("demo".into(), "remote".into())]),
                    states: HashMap::from([("demo".into(), "Connected".into())]),
                    pending: vec![],
                    newest: HashMap::new(),
                    stamp: 0,
                    info: "Connecting…",
                    window: None,
                    ice: String::new(),
                    bell: None,
                })
            });
            cx.new(|_| Panel(copy))
        },
    );
    cx.spawn(async move |_| task.await.map(|(handle, _)| (handle, view)))
}

#[cfg(test)]
mod tests {
    use super::{can_ring, json};
    #[test]
    fn ringing_policy() {
        let room = json!({"muted":false});
        let call = json!({"status":"ringing","startedBy":"peer","participants":[{"userId":"peer"}],"startedAt":chrono::Utc::now().to_rfc3339()});
        assert!(can_ring(&room, &call, "me", false));
        assert!(!can_ring(&room, &call, "peer", false));
        assert!(!can_ring(&room, &call, "me", true));
        assert!(!can_ring(&json!({"muted":true}), &call, "me", false));
        let mut changed = call.clone();
        changed["participants"] = json!([{"userId":"me","deviceId":"elsewhere"}]);
        assert!(!can_ring(&room, &changed, "me", false));
        changed = call.clone();
        changed["startedAt"] =
            json!((chrono::Utc::now() - chrono::Duration::seconds(46)).to_rfc3339());
        assert!(!can_ring(&room, &changed, "me", false));
        changed = call;
        changed["status"] = json!("ended");
        assert!(!can_ring(&room, &changed, "me", false));
    }
}
