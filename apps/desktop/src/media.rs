use super::*;
use crate::api::Result;
use ::image;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::{
    io::{Cursor, Write},
    process::{Command as Process, Stdio},
    sync::Mutex,
};
const FAILED: &str = "Could not open this attachment.";
const DEVICE: &str = "Microphone unavailable. Check your device and permissions.";
const CODEC: &str = "Voice helper unavailable. Repair the installation.";
const LIMIT: &str = "This file is too large.";
fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(25)))
        .user_agent("Desktop/1.0")
        .build()
        .into()
}
fn download(url: &str, limit: u64) -> Result<Vec<u8>> {
    if !url.starts_with("https://") && !(cfg!(test) && url.starts_with("http://127.0.0.1:")) {
        return Err(FAILED);
    }
    let mut response = agent().get(url).call().map_err(|_| FAILED)?;
    if !response.status().is_success() {
        return Err(FAILED);
    }
    response
        .body_mut()
        .with_config()
        .limit(limit)
        .read_to_vec()
        .map_err(|_| FAILED)
}
pub fn picture(src: &[u8]) -> Result<(V, Vec<u8>)> {
    if src.len() > 32_000_000 {
        return Err(LIMIT);
    }
    let mut reader = image::ImageReader::new(Cursor::new(src))
        .with_guessed_format()
        .map_err(|_| FAILED)?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(128_000_000);
    limits.max_image_width = Some(12000);
    limits.max_image_height = Some(12000);
    reader.limits(limits);
    let image = reader.decode().map_err(|_| FAILED)?;
    let preview = image.thumbnail(24, 24).blur(1.4).to_rgba8();
    let small = webp::Encoder::from_rgba(&preview, preview.width(), preview.height()).encode(48.);
    for edge in [1280, 960, 720, 480, 320] {
        let frame = image.thumbnail(edge, edge).to_rgba8();
        for q in [72., 60., 50., 40.] {
            let data = webp::Encoder::from_rgba(&frame, frame.width(), frame.height()).encode(q);
            if data.len() <= 120000 || edge == 320 && data.len() <= 300000 {
                return Ok((
                    json!({"kind":"photo","width":frame.width(),"height":frame.height(),"mime":"image/webp","blur":format!("data:image/webp;base64,{}",STANDARD.encode(&*small))}),
                    data.to_vec(),
                ));
            }
        }
    }
    Err(LIMIT)
}
fn gif_file(bytes: Vec<u8>) -> Result<(V, Vec<u8>)> {
    if !bytes.starts_with(b"GIF89a") && !bytes.starts_with(b"GIF87a") {
        return Err(FAILED);
    }
    if bytes.len() > 1500000 {
        return Err(LIMIT);
    }
    let (w, h) = image::ImageReader::new(Cursor::new(&bytes))
        .with_guessed_format()
        .map_err(|_| FAILED)?
        .into_dimensions()
        .map_err(|_| FAILED)?;
    if w.max(h) > 480 {
        return Err(LIMIT);
    }
    Ok((
        json!({"kind":"gif","width":w,"height":h,"mime":"image/gif"}),
        bytes,
    ))
}
pub fn outgoing_gif(api: &Client, room: &str, url: &str) -> Result<V> {
    let url = url::Url::parse(url).map_err(|_| FAILED)?;
    #[cfg(test)]
    let url =
        if api.base.starts_with("http://127.0.0.1:") && url.host_str() == Some("example.invalid") {
            url::Url::parse(&format!("{}/test.gif", api.base)).map_err(|_| FAILED)?
        } else {
            return Err(FAILED);
        };
    let (meta, bytes) = gif_file(download(url.as_str(), 1_500_000)?)?;
    upload(api, room, meta, &bytes)
}
pub fn upload(api: &Client, room: &str, mut meta: V, bytes: &[u8]) -> Result<V> {
    let (key, packet) = progress_social::encrypt_media(bytes).map_err(|_| FAILED)?;
    let ticket = api.send(
        "POST",
        "social/media",
        Some(json!({"conversationId":room,"sizeBytes":packet.len()})),
    )?;
    let dest = text(&ticket["uploadUrl"]);
    if !dest.starts_with("https://") && !(cfg!(test) && dest.starts_with("http://127.0.0.1:")) {
        return Err(FAILED);
    }
    agent()
        .put(dest)
        .header("Content-Type", "application/octet-stream")
        .send(packet.as_slice())
        .map_err(|_| FAILED)?;
    meta["key"] = json!(key);
    meta["id"] = ticket["id"].clone();
    meta["bytes"] = json!(bytes.len());
    Ok(meta)
}
pub fn load(api: &Client, meta: &V) -> Result<Vec<u8>> {
    if let Some(link) = meta["link"].as_str() {
        return download(&gif::link(link).ok_or(FAILED)?, 12_000_000);
    }
    let token = api.send(
        "GET",
        &format!(
            "social/media/{}",
            url::form_urlencoded::byte_serialize(id(meta).as_bytes()).collect::<String>()
        ),
        None,
    )?;
    let bytes = download(text(&token["url"]), 1_600_000)?;
    progress_social::decrypt_media(text(&meta["key"]), &bytes).map_err(|_| FAILED)
}
fn transcode(data: Vec<u8>, args: &[&str]) -> Result<Vec<u8>> {
    let mut helper = std::env::current_exe().map_err(|_| CODEC)?;
    // Cargo runs unit tests from the deps subdirectory of the application build.
    #[cfg(test)]
    helper.pop();
    helper.set_file_name(format!("pg-voice{}", std::env::consts::EXE_SUFFIX));
    #[cfg(test)]
    assert!(helper.is_file());
    let mut command = Process::new(helper);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    #[cfg(test)]
    command.stderr(Stdio::inherit());
    #[cfg(not(test))]
    command.stderr(Stdio::null());
    let mut child = command
        .args(["-v", "error", "-nostdin", "-protocol_whitelist", "pipe"])
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|_| CODEC)?;
    let mut input = child.stdin.take().ok_or(CODEC)?;
    std::thread::spawn(move || {
        let _ = input.write_all(&data);
    });
    let output = child.wait_with_output().map_err(|_| CODEC)?;
    #[cfg(test)]
    assert!(output.status.success());
    if !output.status.success() || output.stdout.is_empty() {
        return Err(CODEC);
    }
    Ok(output.stdout)
}
fn encode_voice(samples: Vec<u8>, rate: &str) -> Result<Vec<u8>> {
    transcode(
        samples,
        &[
            "-f",
            "s16le",
            "-ar",
            rate,
            "-ch_layout",
            "mono",
            "-i",
            "pipe:0",
            "-c:a",
            "libopus",
            "-b:a",
            "24k",
            "-f",
            "webm",
            "pipe:1",
        ],
    )
}
fn decode_voice(packet: Vec<u8>) -> Result<Vec<u8>> {
    transcode(
        packet,
        &[
            "-i", "pipe:0", "-t", "300", "-ar", "48000", "-ac", "1", "-f", "s16le", "pipe:1",
        ],
    )
}
pub struct Recorder {
    stream: cpal::Stream,
    samples: Arc<Mutex<Vec<i16>>>,
    rate: u32,
}
impl Recorder {
    fn start() -> Result<Self> {
        let device = cpal::default_host().default_input_device().ok_or(DEVICE)?;
        let config = device.default_input_config().map_err(|_| DEVICE)?;
        let rate = config.sample_rate().0;
        let samples = Arc::new(Mutex::new(Vec::new()));
        fn capture<T: cpal::SizedSample>(
            device: &cpal::Device,
            config: &cpal::StreamConfig,
            out: Arc<Mutex<Vec<i16>>>,
        ) -> Result<cpal::Stream>
        where
            i16: cpal::FromSample<T>,
        {
            let channels = config.channels as usize;
            let cap = config.sample_rate.0 as usize * 300;
            device
                .build_input_stream(
                    config,
                    move |v: &[T], _| {
                        if let Ok(mut buf) = out.lock() {
                            let left = cap.saturating_sub(buf.len());
                            buf.extend(
                                v.iter()
                                    .step_by(channels)
                                    .take(left)
                                    .map(|sample| cpal::Sample::to_sample::<i16>(*sample)),
                            );
                        }
                    },
                    |_| {},
                    None,
                )
                .map_err(|_| DEVICE)
        }
        let stream = match config.sample_format() {
            cpal::SampleFormat::F32 => capture::<f32>(&device, &config.config(), samples.clone()),
            cpal::SampleFormat::I16 => capture::<i16>(&device, &config.config(), samples.clone()),
            cpal::SampleFormat::U16 => capture::<u16>(&device, &config.config(), samples.clone()),
            _ => Err(DEVICE),
        }?;
        stream.play().map_err(|_| DEVICE)?;
        Ok(Self {
            stream,
            samples,
            rate,
        })
    }
}
impl Desktop {
    pub fn record(&mut self, cx: &mut Context<Self>) {
        if let Some(rec) = self.recording.take() {
            drop(rec.stream);
            let Ok(buf) = rec.samples.lock() else { return };
            let seconds = buf.len() as f64 / rec.rate as f64;
            let samples = buf.iter().flat_map(|n| n.to_le_bytes()).collect();
            let rate = rec.rate.to_string();
            self.attach(
                move || {
                    let bytes = encode_voice(samples, &rate)?;
                    if bytes.len() > 1200000 {
                        return Err(LIMIT);
                    }
                    Ok((
                        json!({"mime":"audio/webm","kind":"voice","seconds":seconds.round()}),
                        bytes,
                    ))
                },
                cx,
            )
        } else {
            match Recorder::start() {
                Ok(rec) => self.recording = Some(rec),
                Err(e) => self.error = Some(e),
            }
        }
        cx.notify()
    }
    pub fn pick(&mut self, cx: &mut Context<Self>) {
        self.attach(
            || {
                let file = rfd::FileDialog::new()
                    .add_filter("Picture", &["jpg", "jpeg", "webp", "png", "gif"])
                    .pick_file()
                    .ok_or("No file chosen.")?;
                if file.metadata().map_err(|_| FAILED)?.len() > 32_000_000 {
                    return Err(LIMIT);
                }
                let bytes = std::fs::read(file).map_err(|_| FAILED)?;
                if bytes.starts_with(b"GIF8") {
                    return gif_file(bytes);
                }
                picture(&bytes)
            },
            cx,
        )
    }
    fn attach(
        &mut self,
        prepare: impl FnOnce() -> Result<(V, Vec<u8>)> + Send + 'static,
        cx: &mut Context<Self>,
    ) {
        let Some(engine) = &self.engine else { return };
        let api = engine.api.clone();
        let room = self.inbox.active.clone();
        self.busy = true;
        cx.notify();
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(async move {
                    let (meta, data) = prepare()?;
                    upload(&api, &room, meta, &data)
                })
                .await;
            let _ = this.update(cx, |s, cx| {
                s.busy = false;
                match result {
                    Ok(file) => s.social(
                        Op::Send {
                            message: new_id(),
                            body: json!({"v":1,"text":"","media":[file]}),
                        },
                        cx,
                    ),
                    Err(e) => s.error = Some(e),
                }
                cx.notify()
            });
        })
        .detach()
    }
    pub fn play(&self, meta: V, cx: &mut Context<Self>) {
        let Some(engine) = &self.engine else { return };
        let api = engine.api.clone();
        cx.spawn(async move |this, cx| {
            let result: Result<()> = cx
                .background_spawn(async move {
                    let bytes = decode_voice(load(&api, &meta)?)?;
                    let samples = bytes
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .copied()
                        .map(i16::from_le_bytes)
                        .collect::<Vec<_>>();
                    let (_stream, handle) =
                        rodio::OutputStream::try_default().map_err(|_| FAILED)?;
                    let sink = rodio::Sink::try_new(&handle).map_err(|_| FAILED)?;
                    sink.append(rodio::buffer::SamplesBuffer::new(1, 48000, samples));
                    sink.sleep_until_end();
                    Ok(())
                })
                .await;
            if let Err(e) = result {
                let _ = this.update(cx, |s, cx| {
                    s.error = Some(e);
                    cx.notify()
                });
            }
        })
        .detach()
    }
    pub fn photo(&self, meta: V, cx: &mut Context<Self>) {
        let Some(engine) = &self.engine else { return };
        let api = engine.api.clone();
        let user = engine.user.clone();
        let key = id(&meta).to_owned();
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(async move {
                    let bytes = load(&api, &meta)?;
                    let format = match image::guess_format(&bytes).map_err(|_| FAILED)? {
                        image::ImageFormat::Gif => ImageFormat::Gif,
                        image::ImageFormat::WebP => ImageFormat::Webp,
                        image::ImageFormat::Png => ImageFormat::Png,
                        image::ImageFormat::Jpeg => ImageFormat::Jpeg,
                        _ => return Err(FAILED),
                    };
                    Ok(Arc::new(gpui::Image::from_bytes(format, bytes)))
                })
                .await;
            let _ = this.update(cx, |s, cx| {
                if id(&s.inbox.me["profile"]) != user {
                    return;
                }
                match result {
                    Ok(pic) => {
                        if s.pictures.len() >= 60 {
                            s.pictures.clear()
                        }
                        s.pictures.insert(key, pic);
                    }
                    Err(e) => s.error = Some(e),
                }
                cx.notify()
            });
        })
        .detach()
    }
}

#[cfg(test)]
mod tests {
    use super::{decode_voice, encode_voice};
    #[test]
    fn voice_round_trip() {
        let tone = (0..48000)
            .map(|n| ((n as f64 * 440. * std::f64::consts::TAU / 48000.).sin() * 8000.) as i16)
            .flat_map(i16::to_le_bytes)
            .collect();
        let packet = encode_voice(tone, "48000").unwrap();
        let (key, sealed) = progress_social::encrypt_media(&packet).unwrap();
        let decoded = decode_voice(progress_social::decrypt_media(&key, &sealed).unwrap()).unwrap();
        let samples = decoded.as_chunks::<2>().0;
        assert!((47000..49000).contains(&samples.len()));
        let crossings = samples
            .windows(2)
            .filter(|w| i16::from_le_bytes(w[0]) <= 0 && i16::from_le_bytes(w[1]) > 0)
            .count();
        assert!((425..455).contains(&crossings));
    }
}
