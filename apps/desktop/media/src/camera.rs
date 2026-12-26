use super::*;
use libwebrtc::video_source::native::NativeVideoSource;
use std::{
    io::Read,
    process::{Child, Command, Stdio},
    thread,
};

fn camera_command() -> Option<Command> {
    let path = std::env::current_exe()
        .ok()?
        .with_file_name(format!("pg-voice{}", std::env::consts::EXE_SUFFIX));
    let mut c = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c.args(["-hide_banner", "-nostdin"]).stdin(Stdio::null());
    Some(c)
}
pub fn cameras() -> Vec<String> {
    #[cfg(target_os = "linux")]
    {
        (0..32)
            .map(|i| format!("/dev/video{i}"))
            .filter(|s| std::path::Path::new(s).exists())
            .collect()
    }
    #[cfg(not(target_os = "linux"))]
    {
        let Some(mut c) = camera_command() else {
            return vec![];
        };
        let args = if cfg!(windows) {
            ["-f", "dshow", "-list_devices", "true", "-i", "dummy"]
        } else {
            ["-f", "avfoundation", "-list_devices", "true", "-i", ""]
        };
        let Ok(out) = c.args(args).output() else {
            return vec![];
        };
        let data = String::from_utf8_lossy(&out.stderr);
        if cfg!(windows) {
            data.lines()
                .filter(|s| s.contains("(video)"))
                .filter_map(|s| s.split('"').nth(1).map(str::to_owned))
                .collect()
        } else {
            data.lines()
                .take_while(|s| !s.contains("audio devices"))
                .filter_map(|s| {
                    let (_, tail) = s.split_once("] [")?;
                    let (number, name) = tail.split_once("] ")?;
                    number.parse::<usize>().ok()?;
                    (!name.starts_with("Capture screen")).then(|| name.to_owned())
                })
                .collect()
        }
    }
}
pub struct Camera(Child);
impl Drop for Camera {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
impl Camera {
    pub fn start(source: NativeVideoSource, index: usize, count: usize) -> Option<Self> {
        let mut camera = camera_command()?;
        let names = cameras();
        let name = names.get(index)?;
        let (w, h) = match count {
            0..=2 => (1280, 720),
            3 => (854, 480),
            _ => (640, 360),
        };
        let input = if cfg!(windows) {
            camera.args(["-f", "dshow"]);
            format!("video={name}")
        } else if cfg!(target_os = "macos") {
            camera.args(["-f", "avfoundation", "-framerate", "30"]);
            format!("{index}:none")
        } else {
            camera.args(["-f", "v4l2"]);
            name.clone()
        };
        let filter = format!(
            "scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2,fps=30"
        );
        let mut child = camera
            .args([
                "-v", "error", "-i", &input, "-an", "-vf", &filter, "-pix_fmt", "yuv420p", "-f",
                "rawvideo", "pipe:1",
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let mut pipe = child.stdout.take()?;
        thread::spawn(move || {
            let mut frame = 0_u32;
            loop {
                let mut pixels = I420Buffer::new(w, h);
                let (y, u, v) = pixels.data_mut();
                if pipe
                    .read_exact(y)
                    .and_then(|_| pipe.read_exact(u))
                    .and_then(|_| pipe.read_exact(v))
                    .is_err()
                {
                    break;
                }
                if frame.is_multiple_of(3) {
                    output("local", &mut pixels);
                }
                source.capture_frame(&VideoFrame::new(VideoRotation::VideoRotation0, pixels));
                frame = frame.wrapping_add(1);
            }
        });
        Some(Self(child))
    }
    pub fn ended(&mut self) -> bool {
        self.0.try_wait().ok().flatten().is_some()
    }
}
pub fn output(key: &str, pixels: &mut I420Buffer) {
    use libwebrtc::video_frame::native::VideoFrameBufferExt;
    let (w, h) = (pixels.width(), pixels.height());
    if w == 0 || h == 0 || w > 4096 || h > 4096 {
        return;
    }
    let ratio = (if key == "local" { 320. } else { 960. }) / w.max(h) as f32;
    let width = ((w as f32 * ratio.min(1.)) as i32).max(1);
    let height = ((h as f32 * ratio.min(1.)) as i32).max(1);
    let b = pixels.scale(width, height);
    let mut bytes = vec![0; (width * height * 4) as usize];
    b.to_argb(
        VideoFormatType::ARGB,
        &mut bytes,
        width as u32 * 4,
        width,
        height,
    );
    let mut out = io::stdout().lock();
    let _ = writeln!(
        out,
        "{}",
        json!({"frame":key,"width":width,"height":height})
    );
    let _ = out.write_all(&bytes);
    let _ = out.flush();
}
