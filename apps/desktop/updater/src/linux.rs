//! An AppImage is one file that someone opens from Downloads. Opening it installs it for this person:
//! the file moves to a fixed place, where updates can replace it, and the app appears in the menu.
use std::{
    fs, io,
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::Command,
};

pub struct App<'a> {
    /// Name of its folder, menu entry and icon.
    pub id: &'a str,
    pub name: &'a str,
    /// Link scheme it opens.
    pub scheme: &'a str,
    /// PNG, 256 by 256.
    pub icon: &'a [u8],
}

struct Places {
    app: PathBuf,
    version: PathBuf,
    entry: PathBuf,
    icon: PathBuf,
}

impl Places {
    fn of(data: &Path, id: &str) -> Self {
        Self {
            app: data.join(id).join(format!("{id}.AppImage")),
            version: data.join(id).join("version"),
            entry: data.join(format!("applications/{id}.desktop")),
            icon: data.join(format!("icons/hicolor/256x256/apps/{id}.png")),
        }
    }
}

/// Call before `start`. Ends the process when the installed copy takes over. Does nothing outside an
/// AppImage, and goes on from where it is when the home folder cannot be written.
pub fn settle(app: &App, version: &str, args: &[String]) {
    let (Some(from), Some(data)) = (
        std::env::var_os("APPIMAGE").map(PathBuf::from),
        dirs::data_dir(),
    ) else {
        return;
    };
    let places = Places::of(&data, app.id);
    match install(app, &places, &from, version) {
        Ok(true) => {
            let mut next = Command::new(&places.app);
            // What the first AppImage set would point the second one at the wrong file.
            next.args(args)
                .env_remove("APPIMAGE")
                .env_remove("APPDIR")
                .env_remove("ARGV0")
                .env_remove("OWD");
            if next.spawn().is_ok() {
                std::process::exit(0);
            }
        }
        Ok(false) => {}
        Err(e) => eprintln!("Could not install: {e}"),
    }
}

/// True when another file than the installed one was opened.
fn install(app: &App, places: &Places, from: &Path, version: &str) -> io::Result<bool> {
    let elsewhere = from.canonicalize()? != places.app.canonicalize().unwrap_or_default();
    let installed = fs::read_to_string(&places.version)
        .ok()
        .filter(|_| places.app.exists())
        .and_then(|v| semver::Version::parse(v.trim()).ok());
    let ours = semver::Version::parse(version).map_err(io::Error::other)?;
    // An old download that is opened again starts the newer app that is already here.
    let newer = installed.is_none_or(|v| v < ours);
    if elsewhere && newer {
        let dir = places.app.parent().ok_or(io::ErrorKind::NotFound)?;
        fs::create_dir_all(dir)?;
        let part = dir.join("part");
        fs::copy(from, &part)?;
        fs::set_permissions(&part, fs::Permissions::from_mode(0o755))?;
        fs::rename(part, &places.app)?;
    }
    if !elsewhere || newer {
        write(&places.version, version.as_bytes())?;
    }
    write(&places.icon, app.icon)?;
    if write(&places.entry, entry(app, &places.app).as_bytes())? {
        let dir = places.entry.parent().unwrap_or(Path::new("/"));
        // Not every desktop has them, and each finds the entry without them after a while.
        let _ = Command::new("update-desktop-database").arg(dir).status();
        let _ = Command::new("xdg-mime")
            .args([
                "default",
                &format!("{}.desktop", app.id),
                &format!("x-scheme-handler/{}", app.scheme),
            ])
            .status();
    }
    Ok(elsewhere)
}

/// Removes the app of this person. Their settings and sign-in stay.
pub fn remove(id: &str) -> io::Result<()> {
    let places = Places::of(&dirs::data_dir().ok_or(io::ErrorKind::NotFound)?, id);
    let autostart = dirs::config_dir().map(|d| d.join(format!("autostart/{id}.desktop")));
    for file in [
        Some(places.entry),
        Some(places.icon),
        autostart,
        Some(places.version),
        Some(places.app),
    ]
    .into_iter()
    .flatten()
    {
        if file.exists() {
            fs::remove_file(file)?;
        }
    }
    Ok(())
}

fn write(file: &Path, content: &[u8]) -> io::Result<bool> {
    if fs::read(file).is_ok_and(|old| old == content) {
        return Ok(false);
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(file, content)?;
    Ok(true)
}

fn entry(
    App {
        id, name, scheme, ..
    }: &App,
    file: &Path,
) -> String {
    // Quoting rules of the desktop entry specification, on top of those for strings.
    let file = file
        .to_string_lossy()
        .replace('\\', r"\\\\")
        .replace('"', r#"\\""#)
        .replace('`', r"\\`")
        .replace('$', r"\\$")
        .replace('%', "%%");
    format!(
        "[Desktop Entry]\nType=Application\nName={name}\nExec=\"{file}\" %u\nIcon={id}\nTerminal=false\n\
         Categories=Network;InstantMessaging;\nMimeType=x-scheme-handler/{scheme};\nStartupWMClass={id}\nActions=remove;\n\n\
         [Desktop Action remove]\nName=Remove {name}\nExec=\"{file}\" --remove\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    const APP: App = App {
        id: "test-app",
        name: "Test",
        scheme: "testapp",
        icon: b"png",
    };

    #[test]
    fn installs_once_updates_from_a_newer_file_and_ignores_an_older_one() {
        let dir = tempfile::tempdir().unwrap();
        let places = Places::of(&dir.path().join("data"), APP.id);
        let download = dir.path().join("Test one.AppImage");
        fs::write(&download, "one").unwrap();
        assert!(install(&APP, &places, &download, "1.0.0").unwrap());
        assert_eq!(fs::read_to_string(&places.app).unwrap(), "one");
        assert_eq!(
            fs::metadata(&places.app).unwrap().permissions().mode() & 0o777,
            0o755
        );
        assert!(
            fs::read_to_string(&places.entry)
                .unwrap()
                .contains("test-app.AppImage\" %u")
        );
        // The installed copy runs in place.
        assert!(!install(&APP, &places, &places.app, "1.0.0").unwrap());

        fs::write(&download, "two").unwrap();
        assert!(install(&APP, &places, &download, "1.1.0").unwrap());
        assert_eq!(fs::read_to_string(&places.app).unwrap(), "two");

        fs::write(&download, "old").unwrap();
        assert!(install(&APP, &places, &download, "1.0.5").unwrap());
        assert_eq!(fs::read_to_string(&places.app).unwrap(), "two");
        assert_eq!(fs::read_to_string(&places.version).unwrap(), "1.1.0");
    }

    #[test]
    fn quotes_the_path() {
        let text = entry(&APP, Path::new("/home/a $b/100%/x.AppImage"));
        assert!(
            text.contains(r#"Exec="/home/a \\$b/100%%/x.AppImage" %u"#),
            "{text}"
        );
    }
}
