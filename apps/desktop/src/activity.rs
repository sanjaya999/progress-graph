use std::time::Duration;

pub fn active(visible: bool, in_call: bool, idle: Duration) -> bool {
    in_call || (visible && idle < Duration::from_secs(300))
}

#[cfg(target_os = "windows")]
pub fn idle() -> Option<Duration> {
    #[repr(C)]
    struct LastInput {
        size: u32,
        time: u32,
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetLastInputInfo(value: *mut LastInput) -> i32;
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetTickCount() -> u32;
    }
    let mut value = LastInput {
        size: std::mem::size_of::<LastInput>() as u32,
        time: 0,
    };
    // Both timestamps are 32-bit milliseconds since boot and wrap together.
    unsafe {
        (GetLastInputInfo(&mut value) != 0)
            .then(|| Duration::from_millis(GetTickCount().wrapping_sub(value.time).into()))
    }
}

#[cfg(target_os = "macos")]
pub fn idle() -> Option<Duration> {
    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
    }
    // Combined session state, any input event.
    Duration::try_from_secs_f64(unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) }).ok()
}

#[cfg(target_os = "linux")]
pub fn idle() -> Option<Duration> {
    use std::ffi::{c_int, c_ulong, c_void};
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        let result = std::process::Command::new("gdbus")
            .args([
                "call",
                "--session",
                "--timeout",
                "2",
                "--dest",
                "org.gnome.Mutter.IdleMonitor",
                "--object-path",
                "/org/gnome/Mutter/IdleMonitor/Core",
                "--method",
                "org.gnome.Mutter.IdleMonitor.GetIdletime",
            ])
            .output()
            .ok()?;
        let line = std::str::from_utf8(&result.stdout).ok()?;
        return Some(Duration::from_millis(
            line.split_whitespace()
                .nth(1)?
                .trim_end_matches(",)")
                .parse()
                .ok()?,
        ));
    }
    #[repr(C)]
    #[derive(Default)]
    struct Info {
        window: c_ulong,
        state: c_int,
        kind: c_int,
        until: c_ulong,
        idle: c_ulong,
        mask: c_ulong,
    }
    #[link(name = "X11")]
    unsafe extern "C" {
        fn XOpenDisplay(name: *const u8) -> *mut c_void;
        fn XDefaultRootWindow(d: *mut c_void) -> c_ulong;
        fn XCloseDisplay(d: *mut c_void) -> c_int;
    }
    #[link(name = "Xss")]
    unsafe extern "C" {
        fn XScreenSaverQueryInfo(d: *mut c_void, w: c_ulong, info: *mut Info) -> c_int;
    }
    let mut info = Info::default();
    // Each query owns its display. No GPUI connection crosses threads.
    unsafe {
        let d = XOpenDisplay(std::ptr::null());
        if d.is_null() {
            return None;
        }
        let ok = XScreenSaverQueryInfo(d, XDefaultRootWindow(d), &mut info);
        XCloseDisplay(d);
        (ok != 0).then(|| Duration::from_millis(info.idle))
    }
}

#[test]
fn presence_rules() {
    assert!(active(true, false, Duration::from_secs(299)));
    assert!(!active(true, false, Duration::from_secs(300)));
    assert!(!active(false, false, Duration::ZERO));
    assert!(active(false, true, Duration::from_secs(900)));
}
