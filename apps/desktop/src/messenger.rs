use crate::api::{Client, Result, STORE};
use progress_social::{
    Channel, Context as Seal,
    identity::{self, Envelope, Identity},
    random_key, reaction_id,
};
use serde_json::{Value as V, json};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

type Key = [u8; 32];
const LOCKED: &str = "Unlock messages on this device.";
const CHANGED: &str = "A security key changed. Verify it before sending.";
const INVALID: &str = "This conversation could not be verified.";
pub fn text(v: &V) -> &str {
    v.as_str().unwrap_or_default()
}
pub fn list(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
pub fn id(v: &V) -> &str {
    text(&v["id"])
}
pub fn name(v: &V) -> String {
    let n = text(&v["name"]);
    if n.is_empty() {
        format!("@{}", text(&v["username"]))
    } else {
        n.to_owned()
    }
}
fn path(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect()
}
fn number(v: &V) -> u32 {
    v.as_u64().unwrap_or(0) as u32
}
pub fn new_id() -> String {
    Uuid::new_v4().to_string()
}
#[derive(Clone, Default)]
pub struct Inbox {
    pub me: V,
    pub people: V,
    pub rooms: Vec<V>,
    pub active: String,
    pub messages: Vec<V>,
    pub older: bool,
    pub code: String,
    pub digits: String,
    pub refused: bool,
    pub requests: Vec<V>,
    pub unlocked: bool,
    pub changed: Vec<V>,
    pub found: V,
    pub gifs: Vec<V>,
    pub note: String,
}
impl Inbox {
    pub fn room(&self) -> Option<&V> {
        self.rooms.iter().find(|c| id(c) == self.active)
    }
}

#[derive(Clone)]
pub enum Op {
    Refresh,
    Setup(String),
    Saved,
    Unlock(String),
    Link,
    Approve(String, bool),
    Trust(V),
    Search(String),
    Gifs(String),
    Request(String),
    Friend(String, bool),
    Block(String),
    Report(String, String),
    Open(String),
    Create(Vec<V>, String, bool),
    Mute(bool),
    Leave,
    Rename(String),
    Member(V, bool),
    Role(String, bool),
    Older,
    Send { message: String, body: V },
    Edit(V, String),
    Delete(String),
    React(V, String),
}

pub struct Engine {
    pub api: Client<'static>,
    pub user: String,
    pub state: Inbox,
    seed: Option<Key>,
    link: Option<(String, Identity)>,
    keys: HashMap<(String, u32), Key>,
    pins: HashMap<String, String>,
    history_revision: Option<u64>,
    pub passes: HashMap<String, String>,
    pub device: String,
    #[cfg(test)]
    pub memory: bool,
}
impl Engine {
    pub fn new(api: Client<'static>, user: String) -> Self {
        Self {
            api,
            user,
            state: Inbox::default(),
            seed: None,
            link: None,
            keys: HashMap::new(),
            pins: HashMap::new(),
            history_revision: None,
            passes: HashMap::new(),
            device: new_id(),
            #[cfg(test)]
            memory: false,
        }
    }
    fn entry(&self, what: &str) -> Result<keyring::Entry> {
        keyring::Entry::new(
            "app.progress-graph.social",
            &format!("{}-{what}", self.user),
        )
        .map_err(|_| STORE)
    }
    fn read(&self, what: &str) -> Result<Option<String>> {
        #[cfg(test)]
        if self.memory {
            return Ok(None);
        }
        match self.entry(what)?.get_password() {
            Ok(s) => Ok(Some(s)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(STORE),
        }
    }
    fn save(&self, what: &str, value: &str) -> Result<()> {
        #[cfg(test)]
        if self.memory {
            return Ok(());
        }
        self.entry(what)?.set_password(value).map_err(|_| STORE)
    }
    pub(crate) fn store(&mut self, seed: Key) -> Result<()> {
        use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
        self.save("seed", &B64.encode(seed))?;
        self.seed = Some(seed);
        Ok(())
    }
    fn load(&mut self) -> Result<()> {
        use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
        if self.seed.is_none()
            && let Some(s) = self.read("seed")?
        {
            self.seed = Some(
                B64.decode(s)
                    .map_err(|_| STORE)?
                    .try_into()
                    .map_err(|_| STORE)?,
            );
        }
        let account = text(&self.state.me["profile"]["publicKey"]);
        self.state.unlocked = self
            .seed
            .as_ref()
            .is_some_and(|seed| Identity::from_seed(seed).public_key() == account);
        if self.state.unlocked
            && self.state.code.is_empty()
            && let Some(code) = self.read(&format!("pending-{account}"))?
            && code != "saved"
        {
            self.state.code = code;
        }
        if !self.state.unlocked {
            self.state.code.clear();
            self.keys.clear();
            self.state.messages.clear();
            self.state.rooms.clear();
        }
        Ok(())
    }
    fn pin(&mut self, p: &V, confirm: bool) -> Result<()> {
        let user = id(p);
        let value = text(&p["publicKey"]);
        if user.is_empty() || value.is_empty() {
            return Ok(());
        }
        if user == self.user {
            return if value == self.state.me["profile"]["publicKey"] {
                Ok(())
            } else {
                Err(INVALID)
            };
        }
        let slot = format!("pin-{user}");
        let old = match self.pins.get(user) {
            Some(k) => Some(k.clone()),
            None => self.read(&slot)?,
        };
        if old.as_deref().is_some_and(|k| k != value) && !confirm {
            if !self.state.changed.iter().any(|c| id(c) == user) {
                self.state.changed.push(p.clone());
            }
            return Ok(());
        }
        if old.as_deref() != Some(value) {
            self.save(&slot, value)?;
        }
        self.pins.insert(user.into(), value.into());
        Ok(())
    }
    fn get(&self, path: &str) -> Result<V> {
        self.api.send("GET", &format!("social/{path}"), None)
    }
    fn write(&self, method: &str, path: &str, body: V) -> Result<V> {
        self.api.send(
            method,
            &format!("social/{path}"),
            (!body.is_null()).then_some(body),
        )
    }
    pub(crate) fn key(&self, room: &str, epoch: u32) -> Result<&Key> {
        self.keys.get(&(room.to_owned(), epoch)).ok_or(LOCKED)
    }
    fn decrypt(&self, m: &V) -> V {
        if !m["deletedAt"].is_null() {
            return json!({"text":"Message deleted"});
        }
        if !m["system"].is_null() {
            return json!({"text":text(&m["system"]["type"])});
        }
        let room = text(&m["conversationId"]);
        let epoch = number(&m["epoch"]);
        let Ok(key) = self.key(room, epoch) else {
            return V::Null;
        };
        let channel = Channel::new(
            key,
            Seal::Message {
                conversation: room,
                epoch,
                sender: text(&m["senderId"]),
                id: id(m),
            },
        );
        let Ok(mut body) = channel.open(text(&m["ciphertext"])) else {
            return V::Null;
        };
        if body["v"] != 1
            || !body["text"].is_string()
            || text(&body["text"]).encode_utf16().count() > 4000
        {
            return V::Null;
        }
        if let Some(items) = body.get_mut("media").and_then(V::as_array_mut) {
            if items.len() > 8 {
                return V::Null;
            }
            for item in items {
                let Some(obj) = item.as_object_mut() else {
                    return V::Null;
                };
                obj.remove("link");
            }
        }
        let mut reactions = Vec::new();
        for r in list(&m["reactions"]) {
            let by = text(&r["userId"]);
            if let Ok(k) = self.key(room, number(&r["epoch"]))
                && let Ok(V::String(emoji)) =
                    Channel::reaction(k, id(m), by).open(text(&r["ciphertext"]))
                && emoji.encode_utf16().count() <= 32
                && reaction_id(k, id(m), by, &emoji) == id(r)
            {
                reactions.push(json!({"emoji":emoji,"by":by}));
            }
        }
        body["reactions"] = json!(reactions);
        body
    }
    fn keys(&mut self, c: &V, oldest: u32) -> Result<()> {
        let room = id(c);
        let mut before = String::new();
        let identity = Identity::from_seed(self.seed.as_ref().ok_or(LOCKED)?);
        loop {
            let page = self.get(&format!("conversations/{}/keys{before}", path(room)))?;
            let mut first = u32::MAX;
            for e in list(&page["keys"]) {
                let epoch = number(&e["epoch"]);
                first = first.min(epoch);
                let envelope = Envelope {
                    conversation: room,
                    epoch,
                    sender: text(&e["senderId"]),
                    sender_key: text(&e["senderPublicKey"]),
                    recipient: &self.user,
                    recipient_key: text(&e["recipientPublicKey"]),
                };
                if epoch == number(&c["epoch"]) {
                    let expected = if envelope.sender == self.user {
                        Some(text(&self.state.me["profile"]["publicKey"]))
                    } else {
                        self.pins.get(envelope.sender).map(String::as_str)
                    };
                    if expected.is_some_and(|pin| pin != envelope.sender_key)
                        || self.state.changed.iter().any(|p| id(p) == envelope.sender)
                    {
                        continue;
                    }
                }
                if let Ok(key) = identity.unwrap_key(text(&e["sealed"]), &envelope) {
                    self.keys.insert((room.into(), epoch), key);
                }
            }
            if first <= oldest || first == u32::MAX || page["hasMore"] != true {
                break;
            }
            let next = format!("?before={first}");
            if next == before {
                return Err(INVALID);
            }
            before = next;
        }
        Ok(())
    }
    fn room(&self) -> Result<&V> {
        self.state.room().ok_or("Choose a conversation.")
    }
    fn history(&mut self, older: bool, seen: bool) -> Result<()> {
        let room = self.state.active.clone();
        let Some(c) = self.state.room().cloned() else {
            self.state.messages.clear();
            return Ok(());
        };
        let first = self.state.messages.first().and_then(|m| m["seq"].as_u64());
        let mut since = if !older && first.is_some() {
            self.history_revision
        } else {
            None
        };
        let incremental = since.is_some();
        let mut rows = Vec::new();
        let mut revision = self.history_revision;
        let mut has_older = self.state.older;
        loop {
            let query = match (older, first, since) {
                (true, Some(seq), _) => format!("?before={seq}"),
                (_, _, Some(rev)) => format!("?sinceRev={rev}"),
                _ => String::new(),
            };
            let page = self.get(&format!("conversations/{}/messages{query}", path(&room)))?;
            let slice = list(&page["messages"]);
            // A change below the oldest loaded row belongs to a future history page.
            rows.extend(
                slice
                    .iter()
                    .filter(|m| !incremental || m["seq"].as_u64() >= first)
                    .cloned(),
            );
            if !older {
                revision = page["rev"].as_u64();
            }
            if !incremental {
                has_older = page["hasMore"] == true;
                break;
            }
            if page["hasMore"] != true {
                break;
            }
            // The page revision includes unseen rows. Advance only through actual changes.
            let next = slice.iter().filter_map(|m| m["rev"].as_u64()).max();
            if next <= since {
                return Err(INVALID);
            }
            since = next;
        }
        if let Some(min) = rows.iter().map(|m| number(&m["epoch"])).min()
            && self.key(&room, min).is_err()
        {
            self.keys(&c, min)?;
        }
        for m in &mut rows {
            if m["conversationId"] != room {
                return Err(INVALID);
            }
            m["body"] = self.decrypt(m);
        }
        self.history_revision = revision;
        self.state.older = has_older;
        if incremental {
            for row in rows {
                let seq = number(&row["seq"]);
                match self
                    .state
                    .messages
                    .binary_search_by_key(&seq, |m| number(&m["seq"]))
                {
                    Ok(i) => self.state.messages[i] = row,
                    Err(i) => self.state.messages.insert(i, row),
                }
            }
        } else {
            if older {
                rows.append(&mut self.state.messages);
            }
            rows.sort_by_key(|m| number(&m["seq"]));
            rows.dedup_by_key(|m| number(&m["seq"]));
            self.state.messages = rows;
        }
        if seen
            && let Some(m) = self.state.messages.last()
            && !m["body"].is_null()
            && list(&c["members"])
                .iter()
                .any(|p| id(&p["person"]) == self.user && number(&p["seenSeq"]) < number(&m["seq"]))
        {
            let seq = &m["seq"];
            self.write(
                "POST",
                "receipts",
                json!({"receipts":[{"conversationId":room,"deliveredSeq":seq,"seenSeq":seq}]}),
            )?;
        }
        Ok(())
    }
    fn sync(&mut self, seen: bool) -> Result<()> {
        self.state.me = self.get("me")?;
        self.load()?;
        let account = text(&self.state.me["profile"]["publicKey"]).to_owned();
        if let Some((request, link)) = &self.link {
            let data = match self.get(&format!("links/{}", path(request))) {
                Err("No match found.") => {
                    self.link = None;
                    self.state.digits.clear();
                    self.state.refused = true;
                    return Ok(());
                }
                other => other?,
            };
            if let Some(packet) = data["box"].as_str() {
                let seed = link
                    .linked_seed(packet, &account, &self.user)
                    .map_err(|_| INVALID)?;
                self.store(seed)?;
                self.link = None;
                self.state.digits.clear();
                self.load()?;
            }
        }
        if !self.state.unlocked {
            return Ok(());
        }
        self.state.requests = list(&self.get("links")?["links"]).to_vec();
        for r in &mut self.state.requests {
            r["digits"] = json!(
                identity::link_digits(text(&r["publicKey"]), &account, &self.user)
                    .map_err(|_| INVALID)?
            )
        }
        self.state.people = self.get("friends")?;
        self.state.changed.clear();
        for p in list(&self.state.people["friends"]).to_vec() {
            self.pin(&p, false)?;
        }
        let mut rooms = Vec::new();
        let mut page = self.get("conversations")?;
        loop {
            rooms.extend_from_slice(list(&page["conversations"]));
            if page["hasMore"] != true {
                break;
            }
            let next = path(text(&page["next"]));
            if next.is_empty() {
                return Err(INVALID);
            }
            page = self.get(&format!("conversations?before={next}"))?;
        }
        self.passes.retain(|k, _| rooms.iter().any(|r| id(r) == k));
        self.keys
            .retain(|(k, _), _| rooms.iter().any(|r| id(r) == k));
        let mut receipts = vec![];
        for c in &mut rooms {
            let room = id(c).to_owned();
            let epoch = number(&c["epoch"]);
            for m in list(&c["members"]) {
                self.pin(&m["person"], false)?;
            }
            if self.key(&room, epoch).is_err() {
                self.keys(c, epoch)?;
            }
            if !self.passes.contains_key(&room)
                && let Ok(p) = self.get(&format!("conversations/{}/pass", path(&room)))
                && let Some(pass) = p["pass"].as_str()
            {
                self.passes.insert(room.clone(), pass.into());
            }
            let mut title = list(&c["members"])
                .iter()
                .map(|m| &m["person"])
                .filter(|p| id(p) != self.user)
                .map(name)
                .collect::<Vec<_>>()
                .join(", ");
            if let Ok(k) = self.key(&room, number(&c["titleEpoch"]))
                && let Ok(V::String(t)) = Channel::title(k, &room, number(&c["titleEpoch"]))
                    .open(text(&c["titleCiphertext"]))
            {
                title = t;
            }
            c["label"] = json!(title);
            let mut last = c["lastMessage"].clone();
            if !last.is_null()
                && last["ciphertext"].is_null()
                && last["deletedAt"].is_null()
                && last["system"].is_null()
            {
                last=self.get(&format!("conversations/{}/messages?limit=1",path(&room)))?["messages"][0].clone();
            }
            let body = self.decrypt(&last);
            c["preview"] = json!(preview(&body));
            if !body.is_null()
                && last["senderId"] != self.user
                && c["unread"].as_u64().unwrap_or(0) > 0
                && list(&c["members"]).iter().any(|m| {
                    id(&m["person"]) == self.user
                        && number(&m["deliveredSeq"]) < number(&last["seq"])
                })
            {
                receipts.push(json!({"conversationId":room,"deliveredSeq":last["seq"]}));
            }
        }
        for chunk in receipts.chunks(100) {
            self.write("POST", "receipts", json!({"receipts":chunk}))?;
        }
        self.state.rooms = rooms;
        if !self.state.active.is_empty() {
            self.history(false, seen)?;
        }
        Ok(())
    }
    fn epoch(&self, room: &str, epoch: u32, people: &[V], title: &str) -> Result<V> {
        let key = random_key();
        let identity = Identity::from_seed(self.seed.as_ref().ok_or(LOCKED)?);
        let mut envelopes = vec![];
        let mut added = HashSet::new();
        for p in people
            .iter()
            .chain(std::iter::once(&self.state.me["profile"]))
        {
            if !added.insert(id(p)) {
                continue;
            }
            let recipient_key = text(&p["publicKey"]);
            if id(p) != self.user && self.pins.get(id(p)).map(String::as_str) != Some(recipient_key)
            {
                return Err(CHANGED);
            }
            let e = Envelope {
                conversation: room,
                epoch,
                sender: &self.user,
                sender_key: &identity.public_key(),
                recipient: id(p),
                recipient_key,
            };
            let sealed = identity.wrap(&key, &e).map_err(|_| INVALID)?;
            envelopes
                .push(json!({"userId":id(p),"recipientPublicKey":recipient_key,"sealed":sealed}));
        }
        let title = if title.trim().is_empty() {
            None
        } else {
            Some(
                Channel::title(&key, room, epoch)
                    .seal(&json!(title))
                    .map_err(|_| INVALID)?,
            )
        };
        Ok(json!({"epoch":epoch,"envelopes":envelopes,"titleCiphertext":title}))
    }
    fn safe(&self) -> Result<()> {
        if !self.state.unlocked {
            return Err(LOCKED);
        }
        if list(&self.room()?["members"])
            .iter()
            .any(|m| self.state.changed.iter().any(|p| id(p) == id(&m["person"])))
        {
            return Err(CHANGED);
        }
        Ok(())
    }
    fn rotate(&mut self, change: Option<(V, bool)>) -> Result<()> {
        self.safe()?;
        let c = self.room()?;
        let room = id(c);
        let mut people: Vec<_> = list(&c["members"])
            .iter()
            .map(|m| m["person"].clone())
            .collect();
        let base = format!("conversations/{}", path(room));
        let (method, uri, mut body) = if let Some((p, add)) = change {
            if add {
                people.push(p.clone());
                (
                    "POST",
                    format!("{base}/members"),
                    json!({"userIds":[id(&p)]}),
                )
            } else {
                people.retain(|person| id(person) != id(&p));
                (
                    "DELETE",
                    format!("{base}/members/{}", path(id(&p))),
                    json!({}),
                )
            }
        } else {
            ("POST", format!("{base}/keys"), V::Null)
        };
        let title = if c["titleCiphertext"].is_string() {
            text(&c["label"])
        } else {
            ""
        };
        let keys = self.epoch(room, number(&c["epoch"]) + 1, &people, title)?;
        if body.is_null() {
            body = keys
        } else {
            body["keys"] = keys
        }
        self.write(method, &uri, body)?;
        self.passes.remove(&self.state.active);
        self.sync(false)
    }
    pub fn perform(&mut self, op: Op, seen: bool) -> Result<()> {
        self.state.note.clear();
        let room = self.state.active.clone();
        let base = format!("conversations/{}", path(&room));
        let account = text(&self.state.me["profile"]["publicKey"]).to_owned();
        match op {
            Op::Refresh => {}
            Op::Setup(username) => {
                if !account.is_empty() {
                    return Err(LOCKED);
                }
                if self.state.me["profile"].is_null() {
                    self.write("PUT", "me", json!({"username":username}))?;
                }
                let seed = random_key();
                let pk = Identity::from_seed(&seed).public_key();
                let (code, packet) = identity::setup(&self.user, &seed).map_err(|_| INVALID)?;
                self.save(&format!("pending-{pk}"), &code)?;
                self.store(seed)?;
                self.write(
                    "PUT",
                    "keys",
                    json!({"publicKey":pk,"recovery":packet,"replacesVersion":0}),
                )?;
                self.state.code = code;
            }
            Op::Saved => {
                self.state.code.clear();
                self.save(&format!("pending-{account}"), "saved")?;
            }
            Op::Unlock(code) => {
                let packet = self.get("keys/recovery")?;
                let seed =
                    identity::recover_seed(&self.user, &code, text(&packet["recovery"]), &account)
                        .map_err(|_| "Check the recovery code.")?;
                self.store(seed)?;
                if let Some((request,_)) = self.link.take() {
                    self.state.digits.clear();
                    let _ = self.write("DELETE", &format!("links/{}", path(&request)), V::Null);
                }
            }
            Op::Link => {
                let link = Identity::link();
                let pk = link.public_key();
                let device = match std::env::consts::OS { "windows" => "Windows desktop", "macos" => "Mac desktop", _ => "Linux desktop" };
                let req = self.write("POST", "links", json!({"publicKey":pk, "name":device}))?;
                self.state.refused=false;
                self.state.digits =
                    identity::link_digits(&pk, &account, &self.user).map_err(|_| INVALID)?;
                self.link = Some((id(&req).into(), link));
                return Ok(());
            }
            Op::Approve(request, approve) => {
                let uri = format!("links/{}", path(&request));
                if approve {
                    let p = self
                        .state
                        .requests
                        .iter()
                        .find(|p| id(p) == request)
                        .ok_or(INVALID)?;
                    let packet = Identity::approve(
                        self.seed.as_ref().ok_or(LOCKED)?,
                        text(&p["publicKey"]),
                        &self.user,
                    )
                    .map_err(|_| INVALID)?;
                    self.write("PUT", &uri, json!({"box":packet}))?;
                } else {
                    self.write("DELETE", &uri, V::Null)?;
                }
            }
            Op::Trust(p) => {
                self.pin(&p, true)?;
                self.history_revision = None;
            }
            Op::Gifs(query) => {
                self.state.gifs.clear();
                let data = self
                    .get(&format!("gifs?q={}", path(query.trim())))
                    .map_err(|_| "GIF search unavailable. Paste a GIPHY or Tenor link instead.")?;
                self.state.gifs = list(&data["gifs"])
                    .iter()
                    .filter(|item| {
                        ["url", "previewUrl"]
                            .iter()
                            .all(|&k| crate::gif::link(text(&item[k])).is_some())
                    })
                    .take(12)
                    .cloned()
                    .collect();
                if self.state.gifs.is_empty() {
                    self.state.note = "No matching GIFs".into()
                }
                return Ok(());
            }
            Op::Search(query) => {
                self.state.found = V::Null;
                self.state.found = self.get(&format!(
                    "people?username={}",
                    path(query.trim().trim_start_matches('@'))
                ))?;
                return Ok(());
            }
            Op::Request(u) => {
                self.write("POST", "friends", json!({"userId":u}))?;
                self.state.found = V::Null;
            }
            Op::Friend(u, accept) => {
                self.write(
                    if accept { "PUT" } else { "DELETE" },
                    &format!("friends/{}", path(&u)),
                    V::Null,
                )?;
            }
            Op::Block(u) => {
                self.write("PUT", &format!("blocks/{}", path(&u)), V::Null)?;
                self.state.found = V::Null;
            }
            Op::Report(u, reason) => {
                self.write("POST", "reports", json!({"userId":u,"reason":reason}))?;
                self.state.note = "Report submitted".into();
                return Ok(());
            }
            Op::Open(r) => {
                self.state.active = r;
                self.state.messages.clear();
            }
            Op::Older => return self.history(true, false),
            Op::Create(people, title, group) => {
                let r = new_id();
                let keys = self.epoch(&r, 1, &people, &title)?;
                let members = people.iter().map(id).collect::<Vec<_>>();
                let c=self.write("POST","conversations",json!({"id":r,"kind":if group{"group"}else{"dm"},"memberIds":members,"keys":keys}))?;
                self.state.active = id(&c["conversation"]).to_owned();
                self.state.messages.clear();
            }
            Op::Mute(muted) => {
                self.write("PATCH", &base, json!({"muted":muted}))?;
            }
            Op::Leave => {
                self.write("DELETE", &base, V::Null)?;
                self.state.active.clear();
                self.state.messages.clear();
            }
            Op::Role(user, grant) => {
                let uri = format!("{base}/members/{}", path(&user));
                let role = if grant { "admin" } else { "member" };
                self.write("PUT", &uri, json!({"role":role}))?;
            }
            Op::Member(p, add) => return self.rotate(Some((p, add))),
            Op::Rename(title) => {
                self.safe()?;
                let epoch = number(&self.room()?["epoch"]);
                let packet = Channel::title(self.key(&room, epoch)?, &room, epoch)
                    .seal(&json!(title))
                    .map_err(|_| INVALID)?;
                self.write(
                    "PATCH",
                    &base,
                    json!({"title":{"epoch":epoch,"ciphertext":packet}}),
                )?;
            }
            Op::Delete(mid) => {
                self.write("DELETE", &format!("messages/{}", path(&mid)), V::Null)?;
            }
            Op::React(m, emoji) => {
                self.safe()?;
                let epoch = number(&self.room()?["epoch"]);
                let key = self.key(&room, epoch)?;
                let rid = reaction_id(key, id(&m), &self.user, &emoji);
                let uri = format!("messages/{}/reactions/{rid}", path(id(&m)));
                if list(&m["reactions"]).iter().any(|r| id(r) == rid) {
                    self.write("DELETE", &uri, V::Null)?;
                } else {
                    let packet = Channel::reaction(key, id(&m), &self.user)
                        .seal(&json!(emoji))
                        .map_err(|_| INVALID)?;
                    self.write("PUT", &uri, json!({"epoch":epoch,"ciphertext":packet}))?;
                }
            }
            Op::Edit(m, t) => {
                let mut body = m["body"].clone();
                body["text"] = json!(t);
                self.send(id(&m), body, true)?;
            }
            Op::Send { message, body } => self.send(&message, body, false)?,
        }
        self.sync(seen)
    }
    fn send(&mut self, message: &str, mut body: V, edit: bool) -> Result<()> {
        self.safe()?;
        if self.room()?["needsRotation"] == true {
            self.rotate(None)?;
        }
        let room = &self.state.active;
        let line = text(&body["text"]);
        if let Some(page) = crate::gif::page(line) {
            if let Ok(data) = self.get(&format!("gifs/page?url={}", path(&page)))
                && let Some(url) = crate::gif::link(text(&data["url"]))
            {
                body["text"] = json!(url);
            }
        } else if !edit
            && list(&body["media"]).is_empty()
            && let Some(url) = crate::gif::elsewhere(line)
            && let Ok(file) = crate::media::outgoing_gif(&self.api, room, url)
        {
            body["text"] = json!("");
            body["media"] = json!([file]);
        }
        let epoch = number(&self.room()?["epoch"]);
        let channel = Channel::new(
            self.key(room, epoch)?,
            Seal::Message {
                conversation: room,
                epoch,
                sender: &self.user,
                id: message,
            },
        );
        let packet = channel.seal(&body).map_err(|_| INVALID)?;
        if edit {
            self.write(
                "PATCH",
                &format!("messages/{}", path(message)),
                json!({"epoch":epoch,"ciphertext":packet}),
            )?;
        } else {
            let ids = list(&body["media"]).iter().map(id).collect::<Vec<_>>();
            self.write(
                "POST",
                &format!("conversations/{}/messages", path(room)),
                json!({"epoch":epoch,"ciphertext":packet,"id":message,"mediaIds":ids}),
            )?;
        }
        Ok(())
    }
}
pub fn preview(body: &V) -> String {
    if body.is_null() {
        return "Encrypted message".into();
    }
    let line = text(&body["text"]).trim();
    if crate::gif::link(line).is_some() {
        return "GIF".into();
    }
    if !line.is_empty() {
        return line.chars().take(100).collect();
    }
    match text(&body["media"][0]["kind"]) {
        "voice" => "Voice note",
        "gif" => "GIF",
        _ => "Photo",
    }
    .into()
}

#[cfg(test)]
#[path = "contract.rs"]
mod contract;
