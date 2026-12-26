pub mod recovery;
pub mod startup;
pub mod tray;
pub mod instance;
pub enum Action { Open(Option<String>), Mute, Quit, Wake }
pub type Sender=async_channel::Sender<Action>;
pub fn destination(link:&str)->Option<String>{
    tag(link.strip_prefix("progressgraph://chat/")?.trim_end_matches('/'))
}
/// A chat or request to open, from a link or a notification.
pub fn tag(tag:&str)->Option<String>{
    (!tag.is_empty() && tag.len()<=128 && tag.bytes().all(|b|b.is_ascii_alphanumeric() || b==b'-'||b==b'_')).then(||tag.to_string())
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
pub fn muted()->bool{choice("muted")}
/// Something the person switched on. It lasts, because it is a file.
pub fn choice(what:&str)->bool{!fixture()&&startup::dir().is_ok_and(|d|d.join(what).exists())}
pub fn choose(what:&str,on:bool){
    if let Ok(d)=startup::dir(){
        let f=d.join(what);
        if on {let _=std::fs::write(f,[]);}else{let _=std::fs::remove_file(f);}
    }
}
pub fn inform(){
    if fixture(){return;}
    if let Ok(d)=startup::dir() && std::fs::File::create_new(d.join("explained")).is_ok(){
        crate::notices::tell("Still running, so messages reach you. Quit from the icon in the tray.");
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
