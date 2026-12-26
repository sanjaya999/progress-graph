use crate::{App, Job, escape};
use windows::{
    Data::Xml::Dom::XmlDocument,
    UI::Notifications::{ToastNotification, ToastNotificationManager, ToastNotifier},
    Win32::System::Registry::{HKEY_CURRENT_USER, REG_SZ, RegDeleteTreeW, RegSetKeyValueW},
    core::{HSTRING, Result},
};

const GROUP: &str = "app";

pub struct System {
    toasts: ToastNotifier,
    model: HSTRING,
    scheme: &'static str,
}
impl System {
    /// A click starts the app with a link, which reaches the running copy. That also works when the
    /// app has been closed since, so `clicked` isn't needed.
    pub fn open(app: &App, _clicked: fn(&str)) -> Result<Self> {
        register(app)?;
        let model = HSTRING::from(app.model);
        Ok(Self {
            toasts: ToastNotificationManager::CreateToastNotifierWithId(&model)?,
            model,
            scheme: app.scheme,
        })
    }
    pub fn run(&mut self, job: &Job) -> Result<()> {
        match job {
            Job::Ask | Job::Count(_) => {}
            Job::Show(note) => {
                let toast = XmlDocument::new()?;
                toast.LoadXml(&HSTRING::from(format!(
                    r#"<toast activationType="protocol" launch="{}://chat/{}"><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual><audio silent="{}"/></toast>"#,
                    self.scheme,
                    escape(&note.tag),
                    escape(&note.title),
                    escape(&note.body),
                    note.silent,
                )))?;
                let toast = ToastNotification::CreateToastNotification(&toast)?;
                toast.SetTag(&HSTRING::from(&note.tag))?;
                toast.SetGroup(&HSTRING::from(GROUP))?;
                self.toasts.Show(&toast)?;
            }
            Job::Clear(tag) => ToastNotificationManager::History()?.RemoveGroupedTagWithId(
                &HSTRING::from(tag),
                &HSTRING::from(GROUP),
                &self.model,
            )?,
            Job::ClearAll => ToastNotificationManager::History()?.ClearWithId(&self.model)?,
        }
        Ok(())
    }
}

/// Tells Windows the app's name and icon for its notifications, and what opens its links.
fn register(app: &App) -> Result<()> {
    let exe = std::env::current_exe().map_err(|_| windows::core::Error::empty())?;
    let link = format!(r"Software\Classes\{}", app.scheme);
    set(&link, "", &format!("URL:{}", app.name))?;
    set(&link, "URL Protocol", "")?;
    set(&format!(r"{link}\shell\open\command"), "", &format!("\"{}\" \"%1\"", exe.display()))?;
    let identity = format!(r"Software\Classes\AppUserModelId\{}", app.model);
    set(&identity, "DisplayName", app.name)?;
    let icon = app.dir.join("notify.png");
    if icon.exists() || std::fs::write(&icon, app.icon).is_ok() {
        set(&identity, "IconUri", &icon.to_string_lossy())?;
    }
    Ok(())
}
fn set(key: &str, name: &str, value: &str) -> Result<()> {
    let data = value.encode_utf16().chain([0]).collect::<Vec<_>>();
    // The data is a terminated UTF-16 string and the size counts its bytes.
    unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            &HSTRING::from(key),
            &HSTRING::from(name),
            REG_SZ.0,
            Some(data.as_ptr().cast()),
            (data.len() * 2) as u32,
        )
    }
    .ok()
}
/// For the uninstaller.
pub fn forget(app: &App) {
    for key in [app.scheme.to_owned(), format!(r"AppUserModelId\{}", app.model)] {
        let _ = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(format!(r"Software\Classes\{key}"))) };
    }
}
