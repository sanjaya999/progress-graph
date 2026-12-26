use super::*;
use x25519_dalek::{PublicKey, StaticSecret};

pub struct Identity(StaticSecret);

pub struct Envelope<'a> {
    pub conversation: &'a str,
    pub epoch: u32,
    pub sender: &'a str,
    pub sender_key: &'a str,
    pub recipient: &'a str,
    pub recipient_key: &'a str,
}

impl Identity {
    pub fn from_seed(seed: &[u8; 32]) -> Self {
        let mut private = [0u8; 32];
        Hkdf::<Sha256>::new(None, seed)
            .expand(b"pg-social/v1/identity", &mut private)
            .expect("fixed key length");
        Self(StaticSecret::from(private))
    }
    pub fn public_key(&self) -> String {
        B64.encode(PublicKey::from(&self.0).as_bytes())
    }
    fn channel(&self, other: &str, e: &Envelope<'_>) -> Result<Channel, InvalidPacket> {
        let bytes: [u8; 32] = B64
            .decode(other)
            .map_err(|_| InvalidPacket)?
            .try_into()
            .map_err(|_| InvalidPacket)?;
        let shared = self.0.diffie_hellman(&PublicKey::from(bytes));
        if !shared.was_contributory() {
            return Err(InvalidPacket);
        }
        Ok(Channel::derive(
            shared.as_bytes(),
            "pg-social/v1/envelope",
            json!([
                "pg-social/v1/envelope",
                e.conversation,
                e.epoch,
                e.sender,
                e.sender_key,
                e.recipient,
                e.recipient_key
            ]),
        ))
    }
    pub fn wrap(&self, key: &[u8; 32], e: &Envelope<'_>) -> Result<String, InvalidPacket> {
        if self.public_key() != e.sender_key {
            return Err(InvalidPacket);
        }
        self.channel(e.recipient_key, e)?.seal_bytes(key)
    }
    pub fn unwrap_key(&self, packet: &str, e: &Envelope<'_>) -> Result<[u8; 32], InvalidPacket> {
        if self.public_key() != e.recipient_key {
            return Err(InvalidPacket);
        }
        self.channel(e.sender_key, e)?
            .open_bytes(packet)?
            .try_into()
            .map_err(|_| InvalidPacket)
    }
}
