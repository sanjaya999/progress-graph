//! The signed list of releases, and the source that hands it to Velopack.
use base64::{Engine, prelude::BASE64_STANDARD};
use ed25519_dalek::{Signature, VerifyingKey};
use std::{
    fs::File,
    io::{self, Read},
    path::Path,
    sync::mpsc::Sender,
    time::Duration,
};
use velopack::{Error, VelopackAsset, VelopackAssetFeed, bundle::Manifest, sources::UpdateSource};

const MAX_FEED: u64 = 1_000_000;

#[derive(Clone)]
pub struct Source {
    /// Folder that holds `desktop-{channel}.feed`.
    pub feed: String,
    /// Folder of one release's packages. `{version}` is replaced.
    pub files: String,
    /// Ed25519 public key, base64.
    pub key: String,
}

fn other(e: impl std::fmt::Display) -> Error {
    Error::Other(e.to_string())
}

/// First line: signature. Rest: the release list. The channel is part of what is signed, so the list
/// of one system cannot be passed off as another's.
pub fn open(signed: &[u8], channel: &str, key: &str) -> Result<VelopackAssetFeed, Error> {
    let end = signed
        .iter()
        .position(|b| *b == b'\n')
        .ok_or_else(|| other("Unsigned feed"))?;
    let (signature, list) = (&signed[..end], &signed[end + 1..]);
    let key: [u8; 32] = BASE64_STANDARD
        .decode(key)
        .ok()
        .and_then(|k| k.try_into().ok())
        .ok_or_else(|| other("Bad key"))?;
    let signature = BASE64_STANDARD
        .decode(signature.trim_ascii())
        .map_err(other)?;
    let signature = Signature::from_slice(&signature).map_err(other)?;
    VerifyingKey::from_bytes(&key)
        .and_then(|k| k.verify_strict(&message(channel, list), &signature))
        .map_err(|_| other("The feed's signature is wrong"))?;
    let mut feed: VelopackAssetFeed = serde_json::from_slice(list)?;
    // Velopack falls back to SHA-1 without this, and joins the name to a folder.
    feed.Assets.retain(|a| {
        a.SHA256.len() == 64
            && !a.FileName.contains(['/', '\\'])
            && a.Type.eq_ignore_ascii_case("Full")
    });
    Ok(feed)
}

pub fn message(channel: &str, list: &[u8]) -> Vec<u8> {
    [
        format!("progress-graph desktop feed 1 {channel}\n").as_bytes(),
        list,
    ]
    .concat()
}

/// Hides the versions that did not start here, so they are not offered again.
pub struct Trusted {
    pub source: Source,
    pub refused: Vec<String>,
}

fn get(url: &str) -> Result<impl Read, Error> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .timeout_global(Some(Duration::from_secs(1_800)))
        .build()
        .into();
    Ok(agent
        .get(url)
        .call()
        .map_err(other)?
        .into_body()
        .into_reader())
}

impl UpdateSource for Trusted {
    fn get_release_feed(
        &self,
        channel: &str,
        app: &Manifest,
        _: &str,
    ) -> Result<VelopackAssetFeed, Error> {
        let mut signed = Vec::new();
        get(&format!("{}/desktop-{channel}.feed", self.source.feed))?
            .take(MAX_FEED)
            .read_to_end(&mut signed)?;
        let mut feed = open(&signed, channel, &self.source.key)?;
        feed.Assets
            .retain(|a| a.PackageId == app.id && !self.refused.contains(&a.Version));
        Ok(feed)
    }

    fn download_release_entry(
        &self,
        asset: &VelopackAsset,
        file: &Path,
        _: Option<Sender<i16>>,
    ) -> Result<(), Error> {
        let url = format!(
            "{}/{}",
            self.source.files.replace("{version}", &asset.Version),
            asset.FileName
        );
        // One byte more than announced is enough for Velopack to refuse it by size.
        io::copy(
            &mut get(&url)?.take(asset.Size + 1),
            &mut File::create(file)?,
        )?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn sign(channel: &str, list: &str) -> (Vec<u8>, String) {
        let key = SigningKey::from_bytes(&[7; 32]);
        let signature =
            BASE64_STANDARD.encode(key.sign(&message(channel, list.as_bytes())).to_bytes());
        (
            format!("{signature}\n{list}").into_bytes(),
            BASE64_STANDARD.encode(key.verifying_key().to_bytes()),
        )
    }

    fn list(sha: &str, name: &str) -> String {
        format!(
            r#"{{"Assets":[{{"PackageId":"A","Version":"1.0.0","Type":"Full","FileName":"{name}","SHA256":"{sha}","Size":3}}]}}"#
        )
    }

    #[test]
    fn accepts_only_what_the_key_signed_for_this_system() {
        let (signed, key) = sign("linux-x64", &list(&"a".repeat(64), "a.nupkg"));
        assert_eq!(open(&signed, "linux-x64", &key).unwrap().Assets.len(), 1);
        assert!(open(&signed, "win-x64", &key).is_err());
        let mut changed = signed.clone();
        *changed.last_mut().unwrap() = b' ';
        assert!(open(&changed, "linux-x64", &key).is_err());
        assert!(open(&signed, "linux-x64", &BASE64_STANDARD.encode([9; 32])).is_err());
        assert!(open(b"{\"Assets\":[]}", "linux-x64", &key).is_err());
        assert!(open(b"\n{\"Assets\":[]}", "linux-x64", &key).is_err());
    }

    #[test]
    fn drops_weak_hashes_and_paths() {
        for (sha, name) in [
            ("", "a.nupkg".into()),
            (&*"a".repeat(64), "../a.nupkg".to_string()),
        ] {
            let (signed, key) = sign("linux-x64", &list(sha, &name));
            assert!(open(&signed, "linux-x64", &key).unwrap().Assets.is_empty());
        }
    }
}
