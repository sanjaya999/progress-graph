//! What this computer remembers about versions: which one last ran well, which one is being tried,
//! which ones failed, and what is downloaded.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};
use velopack::VelopackAsset;

/// Starts a new version gets before the last good one comes back.
const TRIES: u32 = 3;

#[derive(Serialize, Deserialize, Default, Debug)]
#[serde(default)]
pub struct State {
    pub good: Option<String>,
    pub running: String,
    /// Starts of `running` that never reported being well.
    pub starts: u32,
    pub refused: Vec<String>,
    /// Downloaded, with the hash from the signed list.
    pub ready: Option<VelopackAsset>,
    /// How often `ready` was handed to the installer.
    pub attempts: u32,
}

impl State {
    pub fn load(dir: &Path) -> Self {
        fs::read(dir.join("updates.json"))
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, dir: &Path) -> io::Result<()> {
        fs::create_dir_all(dir)?;
        let part = dir.join("updates.part");
        fs::write(&part, serde_json::to_vec(self)?)?;
        fs::rename(part, dir.join("updates.json"))
    }

    /// Counts a start of `version`. Returns the version to go back to when this one keeps failing.
    pub fn starting(&mut self, version: &str) -> Option<String> {
        if self.running != version {
            self.running = version.into();
            self.starts = 0;
        }
        if self.ready.as_ref().is_some_and(|r| r.Version == version) {
            self.ready = None;
            self.attempts = 0;
        }
        if self.good.as_deref() == Some(version) {
            return None;
        }
        self.starts += 1;
        if self.starts <= TRIES {
            return None;
        }
        let good = self.good.clone()?;
        if !self.refused.iter().any(|v| v == version) {
            self.refused.push(version.into());
        }
        Some(good)
    }

    pub fn well(&mut self) {
        self.good = Some(self.running.clone());
        self.starts = 0;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn goes_back_after_three_failed_starts_and_refuses_that_version() {
        let mut state = State::default();
        assert_eq!(state.starting("1.0.0"), None);
        state.well();
        for _ in 0..TRIES {
            assert_eq!(state.starting("1.1.0"), None);
        }
        assert_eq!(state.starting("1.1.0"), Some("1.0.0".into()));
        assert_eq!(state.refused, ["1.1.0"]);
        assert_eq!(state.starting("1.0.0"), None);
        assert_eq!(state.starting("1.2.0"), None);
    }

    #[test]
    fn a_version_that_ran_well_is_never_taken_back() {
        let mut state = State::default();
        state.starting("1.0.0");
        state.well();
        for _ in 0..20 {
            assert_eq!(state.starting("1.0.0"), None);
        }
    }

    #[test]
    fn a_first_version_has_nothing_to_go_back_to() {
        let mut state = State::default();
        for _ in 0..20 {
            assert_eq!(state.starting("1.0.0"), None);
        }
        assert!(state.refused.is_empty());
    }

    #[test]
    fn survives_a_restart_and_a_broken_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut state = State::default();
        state.starting("1.0.0");
        state.well();
        state.save(dir.path()).unwrap();
        assert_eq!(State::load(dir.path()).good.as_deref(), Some("1.0.0"));
        fs::write(dir.path().join("updates.json"), "{").unwrap();
        assert_eq!(State::load(dir.path()).good, None);
    }
}
