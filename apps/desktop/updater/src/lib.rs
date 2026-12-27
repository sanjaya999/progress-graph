//! Quiet, signed updates on top of Velopack.
//!
//! Velopack installs, replaces and restarts the app. This adds what it lacks: the release list must
//! carry our signature, a package is checked again right before it is applied, and a version that
//! does not start gives way to the last one that did.
mod feed;
#[cfg(target_os = "linux")]
pub mod linux;
mod state;

pub use feed::Source;
use sha2::{Digest, Sha256};
use state::State;
use std::{
    fs::File,
    io,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
};
use velopack::{Error, UpdateCheck, UpdateManager, UpdateOptions, VelopackApp, VelopackAsset};

pub struct Updater {
    source: Source,
    dir: PathBuf,
    version: String,
    state: Mutex<State>,
    #[cfg(test)]
    test_install: Option<velopack::locator::VelopackLocatorConfig>,
}

/// The app's identity towards Windows, for its shortcuts and notifications.
pub const APP_USER_MODEL_ID: &str = "ProgressGraph.Desktop";

/// Call first in `main`, before any window, socket or thread. Handles the installer's own starts,
/// goes back from a version that keeps failing, and applies an update that is waiting. Any of these
/// ends the process. `None` when the app was not installed, as in development.
pub fn start(
    source: Source,
    dir: &Path,
    args: &[String],
    removed: impl FnOnce(),
) -> Option<Updater> {
    let restarted = AtomicBool::new(false);
    let mut app = VelopackApp::build()
        .set_auto_apply_on_startup(false)
        .on_restarted(|_| restarted.store(true, Ordering::Relaxed));
    #[cfg(windows)]
    {
        app = app
            .set_app_user_model_id(APP_USER_MODEL_ID)
            .on_before_uninstall_fast_callback(move |_| removed());
    }
    #[cfg(not(windows))]
    let _ = removed;
    if let Some(config) = places(dir) {
        app = app.set_locator(config);
    }
    app.run();
    drop(app);

    let mut updater = Updater {
        source,
        dir: dir.into(),
        version: String::new(),
        state: Mutex::new(State::load(dir)),
        #[cfg(test)]
        test_install: None,
    };
    updater.version = updater.manager(false).ok()?.get_current_version_as_string();
    let (back, waiting) = {
        let mut state = updater.state.lock().ok()?;
        let back = state.starting(&updater.version);
        let waiting = state.ready.is_some() && !restarted.load(Ordering::Relaxed);
        let _ = state.save(dir);
        (back, waiting)
    };
    // Going back needs the network. Without it the app goes on as it is and tries again next time.
    let leaving = match back {
        Some(good) => updater.go_back(&good, args).is_ok(),
        None => waiting && updater.apply(args).is_ok(),
    };
    if leaving {
        std::process::exit(0);
    }
    Some(updater)
}

/// Velopack keeps downloads in `/var/tmp`, where another user of the computer can put a file first.
#[cfg(target_os = "linux")]
fn places(dir: &Path) -> Option<velopack::locator::VelopackLocatorConfig> {
    let bin = std::env::current_exe().ok()?.parent()?.to_path_buf();
    Some(velopack::locator::VelopackLocatorConfig {
        RootAppDir: std::env::var_os("APPIMAGE")
            .map(PathBuf::from)
            .filter(|p| p.is_file())?,
        UpdateExePath: bin.join("UpdateNix"),
        PackagesDir: dir.join("packages"),
        ManifestPath: bin.join("sq.version"),
        CurrentBinaryDir: bin,
        IsPortable: true,
    })
}
#[cfg(not(target_os = "linux"))]
fn places(_: &Path) -> Option<velopack::locator::VelopackLocatorConfig> {
    None
}

fn hash(file: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut File::open(file)?, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

impl Updater {
    pub fn version(&self) -> &str {
        &self.version
    }

    /// The version that waits to be applied.
    pub fn ready(&self) -> Option<String> {
        self.state
            .lock()
            .ok()?
            .ready
            .as_ref()
            .map(|r| r.Version.clone())
    }

    /// The app works: call after it has run for a while, and on an orderly quit.
    pub fn well(&self) {
        if let Ok(mut state) = self.state.lock()
            && state.good.as_deref() != Some(&self.version)
        {
            state.well();
            let _ = state.save(&self.dir);
        }
    }

    /// Looks for a newer version and downloads it. Blocks, so call it from a thread. Returns the
    /// version that is ready to apply.
    pub fn check(&self) -> Result<Option<String>, Error> {
        let UpdateCheck::UpdateAvailable(update) = self.manager(false)?.check_for_updates()? else {
            return Ok(self.ready());
        };
        let asset = update.TargetFullRelease.clone();
        if self.ready().as_deref() == Some(&asset.Version) {
            return Ok(Some(asset.Version));
        }
        self.manager(false)?.download_updates(&update, None)?;
        self.keep(asset.clone())?;
        Ok(Some(asset.Version))
    }

    /// Starts the installer, which waits for this process to end, replaces the app and starts it with
    /// `args`. Quit right after `Ok`: it waits a minute.
    pub fn apply(&self, args: &[String]) -> Result<(), Error> {
        let manager = self.manager(false)?;
        let mut state = self
            .state
            .lock()
            .map_err(|_| Error::Other("Updater stopped".into()))?;
        let asset = state
            .ready
            .clone()
            .ok_or_else(|| Error::Other("Nothing to apply".into()))?;
        state.attempts += 1;
        // A package that changed on disk, or that the installer cannot apply, is downloaded again.
        let intact = hash(&self.packages().join(&asset.FileName))
            .is_ok_and(|h| h.eq_ignore_ascii_case(&asset.SHA256));
        if !intact || state.attempts > 2 {
            let _ = std::fs::remove_file(self.packages().join(&asset.FileName));
            state.ready = None;
            state.attempts = 0;
            state.save(&self.dir)?;
            return Err(Error::Other("The downloaded update was not usable".into()));
        }
        state.save(&self.dir)?;
        manager.wait_exit_then_apply_updates(&asset, true, true, args)
    }

    fn go_back(&self, version: &str, args: &[String]) -> Result<(), Error> {
        let manager = self.manager(true)?;
        let asset = manager
            .get_release_feed()?
            .Assets
            .into_iter()
            .find(|a| a.Version == version)
            .ok_or_else(|| Error::Other("The last good version is gone".into()))?;
        let update = velopack::UpdateInfo {
            TargetFullRelease: asset.clone(),
            IsDowngrade: true,
            ..Default::default()
        };
        manager.download_updates(&update, None)?;
        self.keep(asset)?;
        self.apply(args)
    }

    fn keep(&self, asset: VelopackAsset) -> Result<(), Error> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| Error::Other("Updater stopped".into()))?;
        state.ready = Some(asset);
        state.attempts = 0;
        Ok(state.save(&self.dir)?)
    }

    fn manager(&self, downgrade: bool) -> Result<UpdateManager, Error> {
        let refused = self
            .state
            .lock()
            .map(|s| s.refused.clone())
            .unwrap_or_default();
        let options = UpdateOptions {
            AllowVersionDowngrade: downgrade,
            MaximumDeltasBeforeFallback: -1,
            ..Default::default()
        };
        let location = places(&self.dir);
        #[cfg(test)]
        let location = self.test_install.clone().or(location);
        UpdateManager::new(
            feed::Trusted {
                source: self.source.clone(),
                refused,
            },
            Some(options),
            location,
        )
    }

    fn packages(&self) -> PathBuf {
        use velopack::locator::{LocationContext, auto_locate_app_manifest};
        places(&self.dir)
            .map(|c| c.PackagesDir)
            .or_else(|| {
                auto_locate_app_manifest(LocationContext::FromCurrentExe)
                    .ok()
                    .map(|l| l.get_packages_dir())
            })
            .unwrap_or_default()
    }
}

/// The public build only checks its production URL. Exercise the same check and
/// download code with an ephemeral key, then let the untouched app handle restart.
#[test]
#[ignore = "runs inside packaging/upgrade.py on a disposable runner"]
fn released_install() {
    use velopack::locator::{LocationContext, VelopackLocatorConfig, auto_locate_app_manifest};
    let port: u16 = std::env::var("PG_TEST_PORT").unwrap().parse().unwrap();
    let url = format!("http://127.0.0.1:{port}");
    let dir = PathBuf::from(std::env::var_os("PG_TEST_STATE").unwrap());
    let exe = PathBuf::from(std::env::var_os("PG_TEST_BINARY").unwrap());
    let installed =
        auto_locate_app_manifest(LocationContext::FromSpecifiedAppExecutable(exe)).unwrap();
    assert_eq!(installed.get_manifest_version().to_string(), "0.1.0");
    let bin = installed.get_current_bin_dir();
    #[cfg(target_os = "linux")]
    let root = installed.get_appimage_path();
    #[cfg(not(target_os = "linux"))]
    let root = installed.get_root_dir();
    let mut manifest = bin.join("sq.version");
    if cfg!(target_os = "macos") && !manifest.exists() {
        manifest = root.join("Contents/Resources/sq.version");
    }
    let config = VelopackLocatorConfig {
        RootAppDir: root,
        UpdateExePath: installed.get_update_path(),
        PackagesDir: if cfg!(target_os = "linux") {
            dir.join("packages")
        } else {
            installed.get_packages_dir()
        },
        ManifestPath: manifest,
        CurrentBinaryDir: bin,
        IsPortable: installed.get_is_portable(),
    };
    let updater = Updater {
        state: Mutex::new(State::load(&dir)),
        dir,
        version: "0.1.0".into(),
        test_install: Some(config),
        source: Source {
            feed: url.clone(),
            files: url,
            key: std::env::var("PG_TEST_VERIFY").unwrap(),
        },
    };
    assert_eq!(updater.check().unwrap().as_deref(), Some("0.1.1"));
}
