mod camera;
use libwebrtc::{video_source::native::NativeVideoSource, video_stream::native::NativeVideoStream};
// Private stdin and stdout belong to the parent. Never print SDP or ICE to diagnostics.
use futures_util::StreamExt;
use libwebrtc::{
    audio_source::native::NativeAudioSource, audio_stream::native::NativeAudioStream,
    peer_connection_factory::native::PeerConnectionFactoryExt, prelude::*,
};
use serde_json::{Value as V, json};
use std::{
    collections::HashMap,
    io::{self, BufRead, Write},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
fn emit(v: V) {
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{v}");
    let _ = out.flush();
}
fn string(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
/// An offer without an answer may have been lost on the way: a phone that answers from its lock
/// screen is not connected yet when the offer comes. The app and the website repeat it too.
const RESEND: Duration = Duration::from_secs(5);
/// A signal from before the other side started over may still arrive after it did.
const REOPEN_GAP: Duration = Duration::from_secs(2);
type Found = Arc<Mutex<Vec<(usize, String)>>>;
struct Peer {
    pc: PeerConnection,
    polite: bool,
    remote: bool,
    queue: Vec<IceCandidate>,
    /// The offer that has no answer yet, and when it was last sent.
    offer: Option<(Instant, String)>,
    /// This side's addresses, to repeat them with the offer.
    found: Found,
    /// They offered sound alone, and an answer cannot add the picture. This side offers it once
    /// the call is up, because an answer that got lost would leave both waiting.
    lacks_picture: bool,
    /// Names their connection. Another one means that their app started over.
    origin: Option<String>,
    reopened: Option<Instant>,
}
impl Drop for Peer {
    fn drop(&mut self) {
        self.pc.on_ice_candidate(None);
        self.pc.on_connection_state_change(None);
        self.pc.close();
    }
}
fn origin(sdp: &str) -> Option<String> {
    sdp.lines()
        .find_map(|line| line.strip_prefix("o="))
        .and_then(|line| line.split(' ').nth(1))
        .map(str::to_owned)
}
/// Puts the addresses into their part of the description, as a browser does.
fn complete(sdp: &str, found: &[(usize, String)]) -> String {
    let mut parts: Vec<String> = sdp.trim_end().split("\r\nm=").map(str::to_owned).collect();
    for (line, candidate) in found {
        if let Some(part) = parts.get_mut(line + 1) {
            part.push_str("\r\na=");
            part.push_str(candidate);
        }
    }
    parts.join("\r\nm=") + "\r\n"
}
impl Peer {
    async fn negotiate(&mut self, id: &str, restart: bool) -> Result<(), ()> {
        let offer = self
            .pc
            .create_offer(OfferOptions {
                offer_to_receive_audio: None,
                offer_to_receive_video: None,
                ice_restart: restart,
            })
            .await
            .map_err(|_| ())?;
        self.local(id, offer, "offer").await
    }
    async fn local(&mut self, id: &str, sdp: SessionDescription, kind: &str) -> Result<(), ()> {
        let data = sdp.to_string();
        if let Ok(mut found) = self.found.lock() {
            found.clear();
        }
        // On a Mac the library may refuse a further offer, and stays halfway in it.
        self.pc.set_local_description(sdp).await.map_err(|e| {
            if cfg!(debug_assertions) {
                emit(json!({"debug":e.message}));
            }
        })?;
        self.offer = (kind == "offer").then(|| (Instant::now(), data.clone()));
        emit(
            json!({"peer":id,"signal":{"type":"description","description":{"type":kind,"sdp":data}}}),
        );
        Ok(())
    }
    fn resend(&mut self, id: &str) {
        let Some((sent, sdp)) = &mut self.offer else {
            return;
        };
        if sent.elapsed() < RESEND {
            return;
        }
        *sent = Instant::now();
        let data = self
            .found
            .lock()
            .map_or_else(|_| sdp.clone(), |found| complete(sdp, &found));
        emit(
            json!({"peer":id,"signal":{"type":"description","description":{"type":"offer","sdp":data}}}),
        );
    }
    /// Whether this description comes from a new connection of theirs, so this one has to go as well.
    fn is_stale(&self, d: &V) -> bool {
        let offering = self.pc.signaling_state() == SignalingState::HaveLocalOffer;
        let heeded = match string(&d["type"]) {
            "offer" => self.polite || !offering,
            "answer" => offering,
            _ => false,
        };
        heeded && self.origin.is_some() && origin(string(&d["sdp"])) != self.origin
    }
    async fn receive(&mut self, id: &str, msg: &V) -> Result<(), ()> {
        match string(&msg["type"]) {
            "candidate" if msg["candidate"].is_object() => {
                let c = &msg["candidate"];
                let candidate = IceCandidate::parse(
                    string(&c["sdpMid"]),
                    c["sdpMLineIndex"].as_i64().unwrap_or(0) as i32,
                    string(&c["candidate"]),
                )
                .map_err(|_| ())?;
                if self.remote {
                    let _ = self.pc.add_ice_candidate(candidate).await;
                } else if self.queue.len() < 128 {
                    self.queue.push(candidate);
                }
            }
            "description" => {
                let d = &msg["description"];
                let offer = match string(&d["type"]) {
                    "offer" => true,
                    "answer" => false,
                    _ => return Ok(()),
                };
                if offer && self.pc.signaling_state() != SignalingState::Stable {
                    if !self.polite {
                        return Ok(());
                    }
                    let rollback =
                        SessionDescription::parse("", SdpType::Rollback).map_err(|_| ())?;
                    self.pc
                        .set_local_description(rollback)
                        .await
                        .map_err(|_| ())?;
                    self.offer = None;
                }
                if !offer && self.pc.signaling_state() != SignalingState::HaveLocalOffer {
                    return Ok(());
                }
                let sdp = SessionDescription::parse(
                    string(&d["sdp"]),
                    if offer {
                        SdpType::Offer
                    } else {
                        SdpType::Answer
                    },
                )
                .map_err(|_| ())?;
                self.pc.set_remote_description(sdp).await.map_err(|_| ())?;
                self.remote = true;
                self.offer = None;
                self.origin = origin(string(&d["sdp"]));
                for c in self.queue.drain(..) {
                    let _ = self.pc.add_ice_candidate(c).await;
                }
                if offer {
                    let answer = self
                        .pc
                        .create_answer(Default::default())
                        .await
                        .map_err(|_| ())?;
                    self.local(id, answer, "answer").await?;
                    self.lacks_picture = !string(&d["sdp"]).contains("\nm=video");
                }
            }
            _ => {}
        }
        Ok(())
    }
}
/// What every connection of this call shares.
struct Line {
    factory: PeerConnectionFactory,
    config: RtcConfiguration,
    track: RtcAudioTrack,
    video: RtcVideoTrack,
    fixture: bool,
}
impl Line {
    /// Begins again with one person. Their app sees a new connection and does the same.
    async fn reopen(&self, peers: &mut HashMap<String, Peer>, id: &str, asks: bool) {
        let Some(polite) = peers.remove(id).map(|old| old.polite) else {
            return;
        };
        let Ok(mut p) = self.connect(id, polite) else {
            emit(json!({"error":"peer"}));
            return;
        };
        p.reopened = Some(Instant::now());
        if asks && p.negotiate(id, false).await.is_err() {
            emit(json!({"error":"offer"}));
        }
        peers.insert(id.into(), p);
    }
    fn connect(&self, id: &str, polite: bool) -> Result<Peer, &'static str> {
let fixture = self.fixture;
                let Ok(pc) = self.factory.create_peer_connection(self.config.clone()) else {
                    return Err("peer");
                };
                let key = id.to_owned();
                let found: Found = Found::default();
                let list = found.clone();
                pc.on_ice_candidate(Some(Box::new(move |c| {
                    if let Ok(mut list) = list.lock() {
                        list.push((c.sdp_mline_index().max(0) as usize, c.to_string()));
                    }
                    emit(json!({"peer":key,"signal":{"type":"candidate","candidate":{"candidate":c.to_string(),"sdpMid":c.sdp_mid(),"sdpMLineIndex":c.sdp_mline_index()}}}));
                })));
                let key = id.to_owned();
                pc.on_connection_state_change(Some(Box::new(move |state| {
                    emit(json!({"peer":key,"state":format!("{state:?}")}))
                })));
                let key = id.to_owned();
                let runtime = tokio::runtime::Handle::current();
                pc.on_track(Some(Box::new(move |e| {
                    if let MediaStreamTrack::Video(t) = e.track {
                        let key = key.clone();
                        runtime.spawn(async move {
                            let mut stream = NativeVideoStream::new(t);
                            let mut last = std::time::Instant::now();
                            let mut range = (255u8, 0u8);
                            while let Some(frame) = stream.next().await {
                                if last.elapsed() < Duration::from_millis(42) {
                                    continue;
                                }
                                last = std::time::Instant::now();
                                let mut buffer = frame.buffer.to_i420();
                                if fixture {
                                    let y = buffer.data().0[0];
                                    range = (range.0.min(y), range.1.max(y));
                                    if range.1 - range.0 > 80 {
                                        emit(json!({"moving":key}));
                                        break;
                                    }
                                } else {
                                    camera::output(&key, &mut buffer);
                                }
                            }
                        });
                    } else if fixture && let MediaStreamTrack::Audio(t) = e.track {
                        let key = key.clone();
                        runtime.spawn(async move {
                            let mut stream = NativeAudioStream::new(t, 48000, 1);
                            let mut count = 0;
                            while let Some(frame) = stream.next().await {
                                if frame.data.iter().any(|s| s.unsigned_abs() > 500) {
                                    count += 1;
                                }
                                if count >= 10 {
                                    emit(json!({"audible":key}));
                                    break;
                                }
                            }
                        });
                    }
                })));
                if pc
                    .add_track(
                        MediaStreamTrack::Audio(self.track.clone()),
                        &["stream".to_owned()],
                    )
                    .is_err()
                { return Err("device"); }
                let _ = pc.set_bitrate(BitrateSettings {
                    max_bitrate_bps: Some(2500000),
                    ..Default::default()
                });
                if pc
                    .add_track(
                        MediaStreamTrack::Video(self.video.clone()),
                        &["stream".to_owned()],
                    )
                    .is_err()
                { return Err("camera"); }
                Ok(Peer {
                    pc,
                    remote: false,
                    polite,
                    queue: Vec::new(),
 offer: None,
 found,
 origin: None,
 lacks_picture: false,
 reopened: None,
                })

    }
}
fn audio(f: &PeerConnectionFactory, fixture: bool) -> RtcAudioTrack {
    if !fixture {
        f.set_adm_playout_enabled(true);
        f.set_adm_recording_enabled(true);
        return f.create_device_audio_track("microphone");
    }
    let src = NativeAudioSource::new(Default::default(), 48000, 1, 0);
    let track = f.create_audio_track("tone", src.clone());
    tokio::spawn(async move {
        let mut clock = tokio::time::interval(Duration::from_millis(10));
        loop {
            clock.tick().await;
            let frame = AudioFrame {
                sample_rate: 48000,
                num_channels: 1,
                samples_per_channel: 480,
                data: (0..480)
                    .map(|i| ((i as f32 * std::f32::consts::TAU / 48.).sin() * 8000.) as i16)
                    .collect::<Vec<_>>()
                    .into(),
            };
            if src.capture_frame(&frame).await.is_err() {
                break;
            }
        }
    });
    track
}
fn devices(f: &PeerConnectionFactory) -> (Vec<String>, Vec<String>) {
    (
        (0..f.recording_devices())
            .map(|i| f.recording_device_name(i as u16))
            .collect(),
        (0..f.playout_devices())
            .map(|i| f.playout_device_name(i as u16))
            .collect(),
    )
}
#[tokio::main(worker_threads = 2)]
async fn main() {
    if std::env::args().any(|a| a == "--probe") {
        return;
    }
    std::panic::set_hook(Box::new(|_| {}));
    let fixture = cfg!(debug_assertions) && std::env::args().any(|s| s == "--tone");
    let factory = PeerConnectionFactory::default();
    if !fixture && !factory.acquire_platform_adm() {
        emit(json!({"error":"device"}));
        return;
    }
    let mut hardware = devices(&factory);
    if !fixture {
        emit(json!({"inputs":hardware.0,"outputs":hardware.1}));
    }
    let track = audio(&factory, fixture);
    let video = NativeVideoSource::new(
        VideoResolution {
            width: 1280,
            height: 720,
        },
        false,
    );
    let video_track = factory.create_video_track("camera", video.clone());
    video_track.set_enabled(false);
    let mut capture: Option<camera::Camera> = None;
    let mut index = 0;
    let mut count = 2;
    let mut choices = Vec::<String>::new();
    emit(json!({"cameras":choices}));
    if fixture {
        video_track.set_enabled(true);
        let source = video.clone();
        tokio::spawn(async move {
            let mut clock = tokio::time::interval(Duration::from_millis(40));
            for i in 0..1200 {
                clock.tick().await;
                let mut buffer = I420Buffer::new_black(320, 180);
                buffer.data_mut().0.fill(if i % 20 < 10 { 32 } else { 216 });
                source.capture_frame(&VideoFrame::new(VideoRotation::VideoRotation0, buffer));
            }
        });
    }
    let mut peers = HashMap::<String, Peer>::new();
    let mut line = Line {
        factory: factory.clone(),
        config: RtcConfiguration::default(),
        track: track.clone(),
        video: video_track.clone(),
        fixture,
    };
    let (tx, mut rx) = tokio::sync::mpsc::channel(128);
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            if let Ok(msg) = serde_json::from_str::<V>(&line)
                && tx.blocking_send(msg).is_err()
            {
                break;
            }
        }
    });
    let mut timer = tokio::time::interval(Duration::from_secs(3));
    let mut upkeep = tokio::time::interval(Duration::from_millis(500));
    loop {
        let v = tokio::select! {
            v = rx.recv() => match v { Some(v) => v, None => break },
            _ = upkeep.tick() => {
                let mut stuck = Vec::new();
                for (id, p) in &mut peers {
                    p.resend(id);
                    if p.lacks_picture
                        && p.pc.connection_state() == PeerConnectionState::Connected
                        && p.pc.signaling_state() == SignalingState::Stable
                    {
                        p.lacks_picture = false;
                        if p.negotiate(id, false).await.is_err() {
                            stuck.push(id.clone());
                        }
                    }
                }
                for id in stuck {
                    line.reopen(&mut peers, &id, true).await;
                }
                continue;
            }
            _ = timer.tick(), if !fixture => {
                if capture.as_mut().is_some_and(camera::Camera::ended) {
                    capture = None;
                    video_track.set_enabled(false);
                    emit(json!({"camera":false,"error":"camera"}));
                }
                let current = devices(&factory);
                if current != hardware {
                    hardware = current;
                    emit(json!({"inputs":hardware.0,"outputs":hardware.1}));
                }
                continue;
            }
        };
        let id = string(&v["peer"]);
        match string(&v["op"]) {
            "stop" => break,
            "devices" => {
                choices = camera::cameras();
                emit(json!({"cameras":choices}));
            }
            "camera" | "layout" => {
                let next = v["count"].as_u64().unwrap_or(2) as usize;
                if v["op"] == "layout" && (count == next || capture.is_none()) {
                    count = next;
                    continue;
                }
                count = next;
                index = v["index"].as_u64().map_or(index, |n| n as usize);
                drop(capture.take());
                if v["enabled"] != false {
                    capture = camera::Camera::start(video.clone(), index, count);
                    if capture.is_none() {
                        choices = camera::cameras();
                        emit(json!({"cameras":choices,"error":"camera"}));
                    }
                }
                video_track.set_enabled(capture.is_some());
                emit(json!({"camera":capture.is_some()}));
            }
            "init" => {
                line.config.ice_servers = v["ice"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|s| IceServer {
                        urls: s["urls"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .map(|x| string(x).to_owned())
                            .collect(),
                        username: string(&s["username"]).into(),
                        password: string(&s["credential"]).into(),
                    })
                    .collect();
            }
            "mute" => {
                track.set_enabled(v["muted"] != true);
            }
            "input" | "output" => {
                let index = v["index"].as_u64().unwrap_or_default() as u16;
                let ok = if v["op"] == "input" {
                    factory.stop_recording();
                    factory.set_recording_device(index)
                        && factory.init_recording()
                        && factory.start_recording()
                } else {
                    factory.stop_playout();
                    factory.set_playout_device(index)
                        && factory.init_playout()
                        && factory.start_playout()
                };
                if !ok {
                    emit(json!({"error":"device"}));
                }
            }
            "remove" => {
                peers.remove(id);
            }
            "add" if !peers.contains_key(id) && peers.len() < 5 => {
                let mut p = match line.connect(id, v["polite"] == true) {
                    Ok(p) => p,
                    Err(what) => {
                        emit(json!({"error":what}));
                        continue;
                    }
                };
                if !p.polite && p.negotiate(id, false).await.is_err() {
                    emit(json!({"error":"offer"}));
                }
                peers.insert(id.into(), p);
            }
            "receive" => {
                let d = &v["signal"]["description"];
                if let Some(old) = peers.get(id)
                    && old.is_stale(d)
                {
                    if old.reopened.is_some_and(|at| at.elapsed() < REOPEN_GAP) {
                        continue;
                    }
                    // Their answer was meant for the connection that is gone, so ask again.
                    let asks = d["type"] == "answer";
                    line.reopen(&mut peers, id, asks).await;
                    if asks {
                        continue;
                    }
                }
                if let Some(p) = peers.get_mut(id)
                    && p.receive(id, &v["signal"]).await.is_err()
                {
                    emit(json!({"error":"signal"}));
                }
            }
            "debug" if fixture => {
                for p in peers.values() {
                    emit(json!({"debug":[format!("{:?}", p.pc.signaling_state()), p.offer.is_some(), p.polite, p.queue.len()]}));
                }
            }
            "restart" => {
                let mut stuck = Vec::new();
                for (id, p) in &mut peers {
                    if p.pc.signaling_state() == SignalingState::Stable
                        && p.negotiate(id, true).await.is_err()
                    {
                        stuck.push(id.clone());
                    }
                }
                for id in stuck {
                    line.reopen(&mut peers, &id, true).await;
                }
            }
            _ => {}
        }
    }
    drop(capture);
    drop(peers);
    drop(line);
    drop(track);
    if !fixture {
        factory.release_platform_adm();
    }
}

#[cfg(test)]
mod tests {
    use super::{complete, origin};
    #[test]
    fn repeats_the_offer_with_its_addresses() {
        let sdp = "v=0\r\no=- 77 2 IN IP4 127.0.0.1\r\ns=-\r\nm=audio 9 X 111\r\na=mid:0\r\nm=video 9 X 96\r\na=mid:1\r\n";
        assert_eq!(origin(sdp).as_deref(), Some("77"));
        let whole = complete(sdp, &[(0, "candidate:1".into()), (1, "candidate:2".into()), (9, "x".into())]);
        assert_eq!(
            whole,
            "v=0\r\no=- 77 2 IN IP4 127.0.0.1\r\ns=-\r\nm=audio 9 X 111\r\na=mid:0\r\na=candidate:1\r\nm=video 9 X 96\r\na=mid:1\r\na=candidate:2\r\n"
        );
        assert_eq!(complete(sdp, &[]), sdp);
    }
}
