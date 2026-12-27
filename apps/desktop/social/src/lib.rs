pub mod identity;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use chacha20poly1305::{
    AeadCore, KeyInit, XChaCha20Poly1305, XNonce,
    aead::{Aead, OsRng, Payload},
};
use hkdf::Hkdf;
use serde_json::{Value, json};
use sha2::Sha256;

pub enum Context<'a> {
    Message {
        conversation: &'a str,
        epoch: u32,
        sender: &'a str,
        id: &'a str,
    },
    Call {
        conversation: &'a str,
        epoch: u32,
        id: &'a str,
        sender: &'a str,
        device: &'a str,
        recipient: &'a str,
    },
}

#[derive(Debug)]
pub struct InvalidPacket;

pub struct Channel {
    cipher: XChaCha20Poly1305,
    aad: Vec<u8>,
}

impl Channel {
    pub fn new(key: &[u8; 32], context: Context<'_>) -> Self {
        let (purpose, aad) = match context {
            Context::Message {
                conversation,
                epoch,
                sender,
                id,
            } => (
                "pg-social/v1/message",
                json!(["pg-social/v1/message", conversation, epoch, sender, id]),
            ),
            Context::Call {
                conversation,
                epoch,
                id,
                sender,
                device,
                recipient,
            } => (
                "pg-social/v1/call",
                json!([
                    "pg-social/v1/call",
                    conversation,
                    epoch,
                    id,
                    sender,
                    device,
                    recipient
                ]),
            ),
        };
        Self::derive(key, purpose, aad)
    }
    fn derive(key: &[u8; 32], purpose: &str, aad: Value) -> Self {
        let mut subkey = chacha20poly1305::Key::default();
        Hkdf::<Sha256>::new(None, key)
            .expand(purpose.as_bytes(), &mut subkey)
            .expect("fixed key length");
        Self {
            cipher: XChaCha20Poly1305::new(&subkey),
            aad: aad.to_string().into_bytes(),
        }
    }

    pub fn seal(&self, value: &Value) -> Result<String, InvalidPacket> {
        let bytes = value.to_string().into_bytes();
        let len = u32::try_from(bytes.len()).map_err(|_| InvalidPacket)?;
        let mut padded = len.to_be_bytes().to_vec();
        padded.extend_from_slice(&bytes);
        padded.resize(padded.len().next_multiple_of(64), 0);
        self.seal_bytes(&padded)
    }
    fn seal_bytes(&self, padded: &[u8]) -> Result<String, InvalidPacket> {
        let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
        let mut out = vec![1];
        out.extend_from_slice(&nonce);
        out.extend(
            self.cipher
                .encrypt(
                    &nonce,
                    Payload {
                        aad: &self.aad,
                        msg: padded,
                    },
                )
                .map_err(|_| InvalidPacket)?,
        );
        Ok(B64.encode(out))
    }

    fn open_bytes(&self, packet: &str) -> Result<Vec<u8>, InvalidPacket> {
        let raw = B64.decode(packet).map_err(|_| InvalidPacket)?;
        if raw.len() < 41 || raw[0] != 1 {
            return Err(InvalidPacket);
        }
        let clear = self
            .cipher
            .decrypt(
                XNonce::from_slice(&raw[1..25]),
                Payload {
                    aad: &self.aad,
                    msg: &raw[25..],
                },
            )
            .map_err(|_| InvalidPacket)?;
        Ok(clear)
    }
    pub fn open(&self, packet: &str) -> Result<Value, InvalidPacket> {
        let clear = self.open_bytes(packet)?;
        let (size, body) = clear.split_at_checked(4).ok_or(InvalidPacket)?;
        let size = u32::from_be_bytes(size.try_into().map_err(|_| InvalidPacket)?) as usize;
        serde_json::from_slice(body.get(..size).ok_or(InvalidPacket)?).map_err(|_| InvalidPacket)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_vectors() {
        let input: Value = serde_json::from_slice(&std::fs::read("input.json").unwrap()).unwrap();
        let key: [u8; 32] = B64
            .decode(input["key"].as_str().unwrap())
            .unwrap()
            .try_into()
            .ok()
            .unwrap();
        let identity = |name: &str| {
            let bytes: [u8; 32] = B64
                .decode(input[name].as_str().unwrap())
                .unwrap()
                .try_into()
                .ok()
                .unwrap();
            identity::Identity::from_seed(&bytes)
        };
        let a = identity("a");
        let b = identity("b");
        let recovery = input["recovery"].as_str().unwrap();
        let code = input["code"].as_str().unwrap().to_lowercase();
        let seed = identity::recover_seed("b", &code, recovery, &b.public_key()).unwrap();
        assert!(identity::Identity::from_seed(&seed).public_key() == b.public_key());
        assert!(identity::recover_seed("a", &code, recovery, &b.public_key()).is_err());
        assert!(identity::recover_seed("b", &code, recovery, &a.public_key()).is_err());
        let envelope = identity::Envelope {
            conversation: "room",
            epoch: 3,
            sender: "a",
            sender_key: &a.public_key(),
            recipient: "b",
            recipient_key: &b.public_key(),
        };
        let packet = input["envelope"].as_str().unwrap();
        assert!(b.unwrap_key(packet, &envelope).unwrap() == key);
        assert!(a.unwrap_key(packet, &envelope).is_err());
        let mut output = Vec::new();
        for (i, ctx) in [
            Context::Message {
                conversation: "room",
                epoch: 3,
                sender: "a",
                id: "msg",
            },
            Context::Call {
                conversation: "room",
                epoch: 3,
                id: "ring",
                sender: "a",
                device: "one",
                recipient: "b",
            },
        ]
        .into_iter()
        .enumerate()
        {
            let channel = Channel::new(&key, ctx);
            let packet = input["packets"][i].as_str().unwrap();
            let clear = channel.open(packet).unwrap();
            assert!(clear == input["values"][i]);
            assert!(
                channel
                    .open(input["packets"][1 - i].as_str().unwrap())
                    .is_err()
            );
            let mut altered = B64.decode(packet).unwrap();
            altered[25] ^= 1;
            assert!(channel.open(&B64.encode(altered)).is_err());
            output.push(channel.seal(&clear).unwrap());
        }
        output.push(a.wrap(&key, &envelope).unwrap());
        let digits = identity::link_digits(&a.public_key(), &b.public_key(), "b").unwrap();
        assert!(input["digits"] == digits);
        let packet = input["device"].as_str().unwrap();
        let account = b.public_key();
        let wrong = a.public_key();
        assert!(a.device_seed(packet, "request", "b", &account).unwrap() == seed);
        assert!(a.device_seed(packet, "other", "b", &account).is_err());
        assert!(a.device_seed(packet, "request", "b", &wrong).is_err());
        let link = input["box"].as_str().unwrap();
        assert!(a.linked_seed(link, &b.public_key(), "b").unwrap() == seed);
        assert!(a.linked_seed(link, &b.public_key(), "a").is_err());
        output.push(identity::Identity::approve(&seed, &a.public_key(), "b").unwrap());
        let (code, recovery) = identity::setup("b", &seed).unwrap();
        output.push(code);
        output.push(recovery);
        std::fs::write("output.json", serde_json::to_vec(&output).unwrap()).unwrap();
    }
}

pub fn random_key() -> [u8; 32] {
    use chacha20poly1305::aead::rand_core::RngCore;
    let mut key = [0; 32];
    OsRng.fill_bytes(&mut key);
    key
}

pub fn reaction_id(key: &[u8; 32], message: &str, user: &str, emoji: &str) -> String {
    let salt = json!(["pg-social/v1/reaction-id", message, user, emoji]).to_string();
    let mut id = [0; 18];
    Hkdf::<Sha256>::new(Some(salt.as_bytes()), key)
        .expand(b"pg-social/v1/reaction-id", &mut id)
        .expect("fixed size");
    B64.encode(id)
}

impl Channel {
    pub fn reaction(key: &[u8; 32], message: &str, user: &str) -> Self {
        Self::derive(
            key,
            "pg-social/v1/reaction",
            json!(["pg-social/v1/reaction", message, user]),
        )
    }
    pub fn title(key: &[u8; 32], conversation: &str, epoch: u32) -> Self {
        Self::derive(
            key,
            "pg-social/v1/title",
            json!(["pg-social/v1/title", conversation, epoch]),
        )
    }
    fn media(key: &[u8; 32]) -> Self {
        Self {
            cipher: XChaCha20Poly1305::new(key.into()),
            aad: json!(["pg-social/v1/media"]).to_string().into_bytes(),
        }
    }
}
pub fn encrypt_media(bytes: &[u8]) -> Result<(String, Vec<u8>), InvalidPacket> {
    let key = random_key();
    let packet = Channel::media(&key).seal_bytes(bytes)?;
    Ok((
        B64.encode(key),
        B64.decode(packet).map_err(|_| InvalidPacket)?,
    ))
}
pub fn decrypt_media(key: &str, bytes: &[u8]) -> Result<Vec<u8>, InvalidPacket> {
    let key = B64
        .decode(key)
        .map_err(|_| InvalidPacket)?
        .try_into()
        .map_err(|_| InvalidPacket)?;
    Channel::media(&key).open_bytes(&B64.encode(bytes))
}
