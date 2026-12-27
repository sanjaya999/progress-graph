use super::*;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use progress_social::{identity::Identity, random_key};
use sha2::{Digest, Sha256};

const INVALID: &str = "Code expired. Get a new code.";
struct Request {
    key: Identity,
    id: String,
    secret: [u8; 32],
    created: Instant,
}

pub struct Approval {
    request: Arc<Request>,
    data: V,
}

impl Approval {
    pub fn accept(self) -> api::Result<Client<'static>> {
        let token = text(&self.data["token"]);
        let user = id(&self.data["user"]);
        if token.is_empty() || user.is_empty() { return Err(INVALID); }
        let client = Client { base: api::SERVER, token: token.to_owned() };
        if let Some(packet) = self.data["box"].as_str()
            && let Ok(me) = client.send("GET", "social/me", None)
            && let Some(account) = me["profile"]["publicKey"].as_str()
            && let Ok(seed) = self.request.key.device_seed(packet, &self.request.id, user, account)
        {
            let _ = Engine::new(client.clone(), user.to_owned()).store(seed);
        }
        Ok(client)
    }
}

impl Request {
    fn create(client: &Client) -> api::Result<Self> {
        let created = Instant::now();
        let key = Identity::link();
        let secret = random_key();
        let system = match std::env::consts::OS { "macos" => "macOS", "windows" => "Windows", _ => "Linux" };
        let host = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME"))
            .or_else(|_| std::fs::read_to_string("/etc/hostname")).unwrap_or_default();
        let host: String = host.chars().filter(|c| c.is_ascii_alphanumeric() || "-_.".contains(*c)).take(48).collect();
        let name = format!("{} ({system})", if host.is_empty() { "Computer" } else { &host });
        let response = client.send("POST","auth/device",Some(json!({
            "challenge": B64.encode(Sha256::digest(secret)), "publicKey": key.public_key(), "name": name
        })))?;
        let id = id(&response).to_owned();
        if id.len()!=32 || B64.decode(&id).is_err() || !response["expiresAt"].is_string() { return Err(INVALID); }
        Ok(Self { key, secret, id, created })
    }

    fn code(&self) -> String {
        format!("progressgraph:signin?v=1&i={}&k={}",self.id,self.key.public_key())
    }

    fn poll(&self, client: &Client) -> api::Result<V> {
        client.send("POST", &format!("auth/device/{}/token",self.id), Some(json!({"secret":B64.encode(self.secret)})))
    }
}

fn picture(data: &str) -> api::Result<Arc<gpui::Image>> {
    Ok(Arc::new(gpui::Image::from_bytes(ImageFormat::Png, png(data)?)))
}

fn png(data: &str) -> api::Result<Vec<u8>> {
    let code = qrcode::QrCode::new(data.as_bytes()).map_err(|_| INVALID)?;
    let n = code.width() as u32;
    let side = (n+8)*8;
    let pixels = ::image::GrayImage::from_fn(side,side,|x,y| {
        let (a,b) = (x/8,y/8);
        let dark = (4..n+4).contains(&a) && (4..n+4).contains(&b)
            && code[((a-4) as usize,(b-4) as usize)] == qrcode::Color::Dark;
        ::image::Luma([if dark {0} else {255}])
    });
    let mut bytes = std::io::Cursor::new(Vec::new());
    pixels.write_to(&mut bytes,::image::ImageFormat::Png).map_err(|_| INVALID)?;
    Ok(bytes.into_inner())
}

#[derive(Default)]
pub struct Login {
    pub email: bool,
    task: Option<Task<()>>,
    image: Option<Arc<gpui::Image>>,
    error: Option<&'static str>,
}

impl Login {
    pub fn stop(&mut self) {
        self.task = None;
        self.image = None;
    }
    #[cfg(debug_assertions)]
    pub fn demo(&mut self, expired: bool) {
        if expired { self.error = Some(INVALID); } else {
            self.image = picture(&format!("progressgraph:signin?v=1&i={}&k={}",B64.encode([0;24]),Identity::link().public_key())).ok();
        }
    }
}

impl Desktop {
    pub fn start_code(&mut self, cx: &mut Context<Self>) {
        if !self.visible || self.data.is_some() || self.loading || self.qr.email || self.qr.task.is_some() || self.qr.error.is_some() || background::fixture() || background::probe().is_some() { return; }
        self.qr.task = Some(cx.spawn(async move |this,cx| {
            let client = || Client { base: api::SERVER, token: String::new() };
            let result: api::Result<Approval> = async {
                let mut requests: Vec<Arc<Request>> = Vec::new();
                let mut count = 0;
                let mut delay = 2;
                loop {
                    requests.retain(|r| r.created.elapsed().as_secs() < 150);
                    let mut failed = false;
                    if requests.last().is_none_or(|r| r.created.elapsed().as_secs() >= 110) {
                        this.update(cx, |s,cx| {s.qr.image=None; cx.notify();}).map_err(|_| INVALID)?;
                        if count == 5 {
                            if requests.is_empty() { return Err(INVALID); }
                            this.update(cx, |s,cx| {s.qr.error=Some(INVALID);cx.notify();}).map_err(|_| INVALID)?;
                        }
                        if count < 5 {
                            match cx.background_spawn(async move { Request::create(&client()) }).await {
                                Ok(request) => {
                                    let image = picture(&request.code())?;
                                    requests.push(Arc::new(request));
                                    count += 1;
                                    this.update(cx, |s,cx| { s.qr.image=Some(image); cx.notify(); }).map_err(|_| INVALID)?;
                                }
                                Err(_) => failed = true,
                            }
                        }
                    }
                    for index in (0..requests.len()).rev() {
                        let request = requests[index].clone();
                        let r = request.clone();
                        match cx.background_spawn(async move { r.poll(&client()) }).await {
                            Ok(data) if data["status"] != "waiting" => return Ok(Approval { request, data }),
                            Ok(_) => {}
                            Err("No match found.") => {
                                if index + 1 == requests.len() && request.created.elapsed().as_secs() < 110 {
                                    return Err(INVALID);
                                }
                                requests.remove(index);
                            }
                            Err(_) => failed=true,
                        }
                    }
                    delay = if failed { (delay*2).min(16) } else { 2 };
                    cx.background_executor().timer(Duration::from_secs(delay)).await;
                }
            }.await;
            let _ = this.update(cx, |s,cx| {
                s.qr.image=None;
                match result {
                    Ok(approval) => { s.qr=Login::default(); s.run(Command::Device(Box::new(approval)),cx); },
                    Err(e) => s.qr.error=Some(if e=="No match found." {INVALID} else {e}),
                }
                cx.notify();
            });
        }));
    }

    pub fn code_form(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let p = Palette::get(cx);
        let mut card = p.card().w_full().max_w(px(420.)).mt_4().p_6().gap_4().items_center()
            .child(title("Sign in with your phone",24.));
        if let Some(image) = &self.qr.image {
            card=card.child(img(image.clone()).size(px(228.)));
        } else if let Some(error) = self.qr.error {
            card=card.child(p.caption(error)).child(p.action("new-code","Show a new code",true).on_click(cx.listener(|s,_,_,cx| {
                s.qr=Login::default();
                s.start_code(cx);
                cx.notify();
            })));
        } else {
            card=card.child(p.caption("Getting a code…"));
        }
        card.child(v_flex().gap_2()
            .child("1. Open Progress Graph on your phone")
            .child("2. Profile, Sign in on a computer")
            .child("3. Scan this code"))
            .child(p.action("email","Use email instead",false).on_click(cx.listener(|s,_,_,cx| {
                s.qr.stop();
                s.qr.email=true;
                s.error=None;
                cx.notify();
            })))
    }
}

#[core::prelude::v1::test]
#[ignore = "needs the web route harness on a loopback port"]
fn device_web_pair() {
    use progress_social::{Channel, Context as Seal, identity::Envelope};
    let port: u16 = std::env::var("PAIR_PORT").unwrap().parse().unwrap();
    let base = format!("http://127.0.0.1:{port}/api");
    let mut client = Client { base: &base, token: String::new() };
    let request = Request::create(&client).unwrap();
    assert!(request.poll(&client).unwrap()["status"]=="waiting");
    let photo = png(&request.code()).unwrap();
    let chat = client.send("POST", "scan", Some(json!({"png": B64.encode(photo)}))).unwrap();
    let data = request.poll(&client).unwrap();
    client.token = text(&data["token"]).to_owned();
    assert!(id(&client.send("GET","auth/me",None).unwrap()["user"])=="phone");
    let account = text(&chat["account"]);
    let packet = text(&data["box"]);
    assert!(request.key.device_seed(packet, "other", "phone", account).is_err());
    assert!(request.key.linked_seed(packet, account, "phone").is_err());
    let seed = request.key.device_seed(packet, &request.id, "phone", account).unwrap();
    let identity = Identity::from_seed(&seed);
    let key = identity.unwrap_key(text(&chat["sealed"]), &Envelope {
        conversation:"chat", epoch:1, sender:"phone", sender_key:account, recipient:"phone", recipient_key:account,
    }).unwrap();
    let channel = Channel::new(&key,Seal::Message{ conversation:"chat",epoch:1,sender:"phone",id:"one" });
    assert!(channel.open(text(&chat["message"])).unwrap()["text"] == "fixture");
    client.token.clear();
    assert!(request.poll(&client).is_err());
}
