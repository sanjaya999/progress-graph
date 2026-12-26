//! The icon in the tray, with a dot when something waits.
use super::{Action, Sender};
const SIZE: u32 = 32;
fn pixels(waiting: bool) -> Vec<u8> {
    let mut icon = image::load_from_memory(include_bytes!("../../../mobile/assets/icon.png"))
        .expect("Bundled icon")
        .thumbnail(SIZE, SIZE)
        .to_rgba8();
    if waiting {
        for (x, y, pixel) in icon.enumerate_pixels_mut() {
            let away = (x as f32 - 23.5).hypot(y as f32 - 23.5);
            if away < 6.5 {
                *pixel = image::Rgba([229, 72, 77, 255]);
            } else if away < 8.5 {
                // A gap keeps the dot apart from the icon on any background.
                *pixel = image::Rgba([0, 0, 0, 0]);
            }
        }
    }
    icon.into_raw()
}
fn title(unread: u64) -> String {
    if unread == 0 { "Progress Graph".into() } else { format!("Progress Graph · {unread} unread") }
}
#[cfg(target_os = "linux")]
pub struct Status {
    tx: Sender,
    muted: bool,
    unread: u64,
}
#[cfg(target_os = "linux")]
impl ksni::Tray for Status {
    fn id(&self) -> String {
        "progress-graph".into()
    }
    fn title(&self) -> String {
        title(self.unread)
    }
    fn tool_tip(&self) -> ksni::ToolTip {
        ksni::ToolTip { title: title(self.unread), ..Default::default() }
    }
    fn icon_pixmap(&self) -> Vec<ksni::Icon> {
        let mut data = pixels(self.unread > 0);
        for pixel in data.as_chunks_mut::<4>().0 {
            pixel.rotate_right(1);
        }
        vec![ksni::Icon {
            width: 32,
            height: 32,
            data,
        }]
    }
    fn activate(&mut self, _: i32, _: i32, _: Option<String>) {
        let _ = self.tx.try_send(Action::Open(None));
    }
    fn menu(&self) -> Vec<ksni::MenuItem<Self>> {
        use ksni::menu::{CheckmarkItem, StandardItem};
        vec![
            StandardItem {
                label: "Open".into(),
                activate: Box::new(|s: &mut Self, _| {
                    let _ = s.tx.try_send(Action::Open(None));
                }),
                ..Default::default()
            }
            .into(),
            CheckmarkItem {
                label: "Mute notifications".into(),
                checked: self.muted,
                activate: Box::new(|s: &mut Self, _| {
                    s.muted = !s.muted;
                    let _ = s.tx.try_send(Action::Mute);
                }),
                ..Default::default()
            }
            .into(),
            StandardItem {
                label: "Quit".into(),
                activate: Box::new(|s: &mut Self, _| {
                    let _ = s.tx.try_send(Action::Quit);
                }),
                ..Default::default()
            }
            .into(),
        ]
    }
}
#[cfg(target_os = "linux")]
pub struct Tray(ksni::blocking::Handle<Status>);
#[cfg(target_os = "linux")]
pub fn create(tx: Sender, muted: bool) -> Option<Tray> {
    use ksni::blocking::TrayMethods;
    Status { tx, muted, unread: 0 }.assume_sni_available(true).spawn().ok().map(Tray)
}
#[cfg(target_os = "linux")]
impl Tray {
    pub fn show(&self, unread: u64, muted: bool) {
        self.0.update(|s| (s.unread, s.muted) = (unread, muted));
    }
}
#[cfg(not(target_os = "linux"))]
pub struct Tray {
    icon: tray_icon::TrayIcon,
    mute: tray_icon::menu::CheckMenuItem,
}
#[cfg(not(target_os = "linux"))]
impl Tray {
    pub fn show(&self, unread: u64, muted: bool) {
        let _ = self.icon.set_icon(tray_icon::Icon::from_rgba(pixels(unread > 0), SIZE, SIZE).ok());
        let _ = self.icon.set_tooltip(Some(title(unread)));
        self.mute.set_checked(muted);
    }
}
#[cfg(not(target_os = "linux"))]
pub fn create(tx: Sender, muted: bool) -> Option<Tray> {
    use tray_icon::{
        Icon, MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
        menu::{CheckMenuItem, Menu, MenuEvent, MenuItem},
    };
    let menu = Menu::new();
    let open = MenuItem::new("Open", true, None);
    let mute = CheckMenuItem::new("Mute notifications", true, muted, None);
    let quit = MenuItem::new("Quit", true, None);
    menu.append_items(&[&open, &mute, &quit]).ok()?;
    let (a, b, c) = (open.id().clone(), mute.id().clone(), quit.id().clone());
    let clicks = tx.clone();
    MenuEvent::set_event_handler(Some(move |e: MenuEvent| {
        let action = if e.id == a {
            Action::Open(None)
        } else if e.id == b {
            Action::Mute
        } else if e.id == c {
            Action::Quit
        } else {
            return;
        };
        let _ = tx.try_send(action);
    }));
    // On Windows a left click opens the app and a right click the menu.
    TrayIconEvent::set_event_handler(Some(move |e: TrayIconEvent| {
        if cfg!(windows)
            && matches!(e, TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. })
        {
            let _ = clicks.try_send(Action::Open(None));
        }
    }));
    let icon = TrayIconBuilder::new()
        .with_icon(Icon::from_rgba(pixels(false), SIZE, SIZE).ok()?)
        .with_tooltip(title(0))
        .with_menu(Box::new(menu))
        .with_menu_on_left_click(cfg!(target_os = "macos"))
        .build()
        .ok()?;
    Some(Tray { icon, mute })
}

#[test]
fn a_dot_when_something_waits() {
    let at = |pixels: &[u8]| pixels[(23 * SIZE as usize + 23) * 4..][..4].to_vec();
    assert_eq!(at(&pixels(true)), [229, 72, 77, 255]);
    assert_ne!(at(&pixels(false)), [229, 72, 77, 255]);
}
