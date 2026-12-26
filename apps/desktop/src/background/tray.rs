use super::{Action, Sender};
fn pixels() -> Vec<u8> {
    image::load_from_memory(include_bytes!("../../../mobile/assets/icon.png"))
        .expect("Bundled icon")
        .thumbnail(32, 32)
        .to_rgba8()
        .into_raw()
}
#[cfg(target_os = "linux")]
pub struct Status {
    tx: Sender,
    muted: bool,
}
#[cfg(target_os = "linux")]
impl ksni::Tray for Status {
    fn id(&self) -> String {
        "progress-graph".into()
    }
    fn title(&self) -> String {
        "Progress Graph".into()
    }
    fn icon_pixmap(&self) -> Vec<ksni::Icon> {
        let mut data = pixels();
        for pixel in data.chunks_exact_mut(4) {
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
pub fn create(tx: Sender, muted: bool) -> Option<ksni::blocking::Handle<Status>> {
    use ksni::blocking::TrayMethods;
    Status { tx, muted }.assume_sni_available(true).spawn().ok()
}
#[cfg(not(target_os = "linux"))]
pub fn create(tx: Sender, muted: bool) -> Option<tray_icon::TrayIcon> {
    use tray_icon::{
        Icon, TrayIconBuilder,
        menu::{CheckMenuItem, Menu, MenuEvent, MenuItem},
    };
    let menu = Menu::new();
    let open = MenuItem::new("Open", true, None);
    let mute = CheckMenuItem::new("Mute notifications", true, muted, None);
    let quit = MenuItem::new("Quit", true, None);
    menu.append_items(&[&open, &mute, &quit]).ok()?;
    let (a, b, c) = (open.id().clone(), mute.id().clone(), quit.id().clone());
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
    TrayIconBuilder::new()
        .with_icon(Icon::from_rgba(pixels(), 32, 32).ok()?)
        .with_tooltip("Progress Graph")
        .with_menu(Box::new(menu))
        .with_menu_on_left_click(true)
        .build()
        .ok()
}
