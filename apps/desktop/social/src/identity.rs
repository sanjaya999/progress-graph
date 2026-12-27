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

pub fn recover_seed(
    user: &str,
    input: &str,
    packet: &str,
    expected_public_key: &str,
) -> Result<[u8; 32], InvalidPacket> {
    let code: String = input
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| match c.to_ascii_uppercase() {
            'O' => '0',
            'I' | 'L' => '1',
            ch => ch,
        })
        .collect();
    if code.len() != 28
        || !code
            .chars()
            .all(|c| "0123456789ABCDEFGHJKMNPQRSTVWXYZ".contains(c))
    {
        return Err(InvalidPacket);
    }
    let channel = recovery_channel(user, &code);
    let seed: [u8; 32] = channel
        .open_bytes(packet)?
        .try_into()
        .map_err(|_| InvalidPacket)?;
    if Identity::from_seed(&seed).public_key() != expected_public_key {
        return Err(InvalidPacket);
    }
    Ok(seed)
}

fn recovery_channel(user: &str, code: &str) -> Channel {
    let mut key = chacha20poly1305::Key::default();
    Hkdf::<Sha256>::new(Some(user.as_bytes()), code.as_bytes())
        .expand(b"pg-social/v1/recovery", &mut key)
        .expect("fixed key length");
    Channel {
        cipher: XChaCha20Poly1305::new(&key),
        aad: json!(["pg-social/v1/recovery", user])
            .to_string()
            .into_bytes(),
    }
}

pub fn setup(user: &str, seed: &[u8; 32]) -> Result<(String, String), InvalidPacket> {
    let alphabet = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    let code: String = random_key()[..28]
        .iter()
        .map(|v| alphabet[(v & 31) as usize] as char)
        .collect();
    let packet = recovery_channel(user, &code).seal_bytes(seed)?;
    let display = (0..7)
        .map(|i| &code[i * 4..i * 4 + 4])
        .collect::<Vec<_>>()
        .join("-");
    Ok((display, packet))
}

fn public(s: &str) -> Result<PublicKey, InvalidPacket> {
    let bytes: [u8; 32] = B64
        .decode(s)
        .map_err(|_| InvalidPacket)?
        .try_into()
        .map_err(|_| InvalidPacket)?;
    if bytes[31] > 127
        || bytes[31] == 127 && bytes[0] >= 237 && bytes[1..31].iter().all(|b| *b == 255)
    {
        return Err(InvalidPacket);
    }
    Ok(PublicKey::from(bytes))
}

pub fn link_digits(link: &str, account: &str, user: &str) -> Result<String, InvalidPacket> {
    use sha2::Digest;
    public(link)?;
    public(account)?;
    let hash = Sha256::digest(
        json!(["pg-social/v1/link-check", link, account, user])
            .to_string()
            .as_bytes(),
    );
    Ok(hash
        .chunks_exact(4)
        .take(6)
        .map(|b| format!("{:05}", u32::from_be_bytes(b.try_into().unwrap()) % 100000))
        .collect::<Vec<_>>()
        .join(" "))
}

impl Identity {
    pub fn link() -> Self {
        Self(StaticSecret::from(random_key()))
    }
    fn link_channel(&self, other: &str, salt: &str, user: &str) -> Result<Channel, InvalidPacket> {
        self.approval_channel(
            other,
            salt,
            "pg-social/v1/link",
            json!(["pg-social/v1/link", user]),
        )
    }
    fn approval_channel(
        &self,
        other: &str,
        salt: &str,
        purpose: &str,
        context: Value,
    ) -> Result<Channel, InvalidPacket> {
        let shared = self.0.diffie_hellman(&public(other)?);
        if !shared.was_contributory() {
            return Err(InvalidPacket);
        }
        let mut key = chacha20poly1305::Key::default();
        Hkdf::<Sha256>::new(Some(salt.as_bytes()), shared.as_bytes())
            .expand(purpose.as_bytes(), &mut key)
            .expect("fixed size");
        Ok(Channel {
            cipher: XChaCha20Poly1305::new(&key),
            aad: context.to_string().into_bytes(),
        })
    }
    pub fn approve(seed: &[u8; 32], link: &str, user: &str) -> Result<String, InvalidPacket> {
        let ephemeral = Self::link();
        let public = ephemeral.public_key();
        let sealed = ephemeral
            .link_channel(link, &format!("{public}.{link}"), user)?
            .seal_bytes(seed)?;
        Ok(format!("{public}.{sealed}"))
    }
    pub fn linked_seed(
        &self,
        packet: &str,
        account: &str,
        user: &str,
    ) -> Result<[u8; 32], InvalidPacket> {
        let (public, sealed) = packet.split_once('.').ok_or(InvalidPacket)?;
        let seed = self
            .link_channel(public, &format!("{public}.{}", self.public_key()), user)?
            .open_bytes(sealed)?
            .try_into()
            .map_err(|_| InvalidPacket)?;
        if Self::from_seed(&seed).public_key() != account {
            return Err(InvalidPacket);
        }
        Ok(seed)
    }

    pub fn device_seed(
        &self,
        packet: &str,
        id: &str,
        user: &str,
        account: &str,
    ) -> Result<[u8; 32], InvalidPacket> {
        let (public, sealed) = packet.split_once('.').ok_or(InvalidPacket)?;
        let purpose = "pg-social/v1/signin";
        let channel = self.approval_channel(
            public,
            &format!("{public}.{}", self.public_key()),
            purpose,
            json!([purpose, id, user]),
        )?;
        let seed = channel
            .open_bytes(sealed)?
            .try_into()
            .map_err(|_| InvalidPacket)?;
        if Self::from_seed(&seed).public_key() != account {
            return Err(InvalidPacket);
        }
        Ok(seed)
    }
}
