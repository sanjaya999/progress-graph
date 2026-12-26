pub mod recovery;
pub mod startup;
pub mod tray;
pub mod instance;
pub enum Action { Open(Option<String>), Mute, Quit, Wake }
pub type Sender=async_channel::Sender<Action>;
pub fn destination(link:&str)->Option<String>{
    let room=link.strip_prefix("progressgraph://chat/")?;
    (!room.is_empty() && room.len()<=128 && room.bytes().all(|b|b.is_ascii_alphanumeric() || b==b'-'||b==b'_')).then(||room.to_string())
}
static CHANNEL:std::sync::OnceLock<Sender>=std::sync::OnceLock::new();
pub fn dispatch(action:Action){
    if let Some(tx)=CHANNEL.get(){let _=tx.try_send(action);}
}
pub fn begin()->Option<(Option<std::fs::File>,Sender,async_channel::Receiver<Action>)>{
    let (tx,rx)=async_channel::bounded(128);
    let _=CHANNEL.set(tx.clone());
    if fixture(){return Some((None,tx,rx));}
    let dir=startup::dir().ok()?;
    let link=std::env::args().find(|s|s.starts_with("progressgraph://")).unwrap_or_default();
    let owner=instance::claim(&dir,tx.clone(),hidden(),&link).ok()??;
    if !link.is_empty(){dispatch(Action::Open(destination(&link)));}
    Some((Some(owner),tx,rx))
}
pub fn fixture()->bool{cfg!(debug_assertions)&&std::env::var_os("PG_SCREENSHOT").is_some()}
pub fn hidden()->bool{std::env::args_os().any(|a|a=="--background")}
pub fn muted()->bool{!fixture()&&startup::dir().is_ok_and(|d|d.join("muted").exists())}
pub fn toggle(muted:bool){
    if let Ok(d)=startup::dir(){
        let f=d.join("muted");
        if muted {let _=std::fs::write(f,[]);}else{let _=std::fs::remove_file(f);}
    }
}
pub fn inform(){
    if fixture(){return;}
    if let Ok(d)=startup::dir() && std::fs::File::create_new(d.join("explained")).is_ok(){
        std::thread::spawn(||{
            let _=notify_rust::Notification::new().summary("Progress Graph").body("Running in the background. Open Progress Graph and choose Quit to stop.").show();
        });
    }
}
pub fn probe()->Option<std::path::PathBuf>{
    if cfg!(debug_assertions){std::env::var_os("PG_RESIDENT_FIXTURE").map(Into::into)}else{None}
}
pub fn mark(label:&str){
    if let Some(dir)=probe(){
        let _=std::fs::write(dir.join(label),std::process::id().to_string());
    }
}
