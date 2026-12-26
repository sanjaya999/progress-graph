// A pipe closes even on a native crash. Only an orderly shutdown writes Quit.
use super::startup;
use std::{
    fs::{self,File},
    io::{Read,Write},
    process::{ChildStdin,Command,Stdio},
    sync::{Mutex,OnceLock},
    time::{Duration,SystemTime},
};

static PIPE:OnceLock<Mutex<ChildStdin>>=OnceLock::new();

pub fn state(byte:u8) {
    if let Some(pipe)=PIPE.get() && let Ok(mut writer)=pipe.lock(){
        let _=writer.write_all(&[byte]);
    }
}

pub fn start(){
    if super::fixture()||super::probe().is_some(){return;}
    std::panic::set_hook(Box::new(|_|log("component stopped")));
    let Ok(exe)=std::env::current_exe() else{return;};
    // Only the small monitor waits on stdin. It owns no keychain or socket.
    if let Ok(mut child)=Command::new(exe).arg("--monitor").stdin(Stdio::piped())
        .stdout(Stdio::null()).stderr(Stdio::null()).spawn()
        && let Some(input)=child.stdin.take() {
        let _=PIPE.set(Mutex::new(input));
        state(if super::hidden(){b'H'}else{b'V'});
        std::thread::spawn(move ||{let _=child.wait();});
    }
}

pub fn monitor(){
    let mut byte=[0];
    let mut hidden=None;
    while std::io::stdin().read_exact(&mut byte).is_ok(){
        match byte[0]{
            b'H'=>hidden=Some(true),
            b'V'=>hidden=Some(false),
            _=>return,
        }
    }
    let Some(hidden)=hidden else{return;};
    let Ok(dir)=startup::dir() else{return;};
    let marker=dir.join("restarted");
    if !allow_restart(fs::metadata(&marker).and_then(|m|m.modified()).ok(),SystemTime::now()){
        log("restart suppressed");
        return;
    }
    if fs::write(marker,[]).is_err(){return;}
    log("restarting");
    if let Ok(exe)=std::env::current_exe(){
        let mut cmd=Command::new(exe);
        if hidden{cmd.arg("--background");}
        let _=cmd.stdin(Stdio::null()).spawn();
    }
}

fn allow_restart(previous:Option<SystemTime>,now:SystemTime)->bool{
    previous.is_none_or(|p|now.duration_since(p).unwrap_or_default()>=Duration::from_secs(300))
}
fn log(label:&'static str){
    let Ok(dir)=startup::dir() else{return;};
    let path=dir.join("events.log");
    if fs::metadata(&path).is_ok_and(|m|m.len()>=32768){
        let backup=dir.join("events.old");
        let _=fs::remove_file(&backup);
        if fs::rename(&path,backup).is_err(){return;}
    }
    if let Ok(mut file)=File::options().create(true).append(true).open(path){
        let _=writeln!(file,"{} {label}",chrono::Utc::now().timestamp());
    }
}
#[test]
fn suppress_crash_loop(){
    let now=SystemTime::now();
    assert!(allow_restart(None,now));
    assert!(!allow_restart(Some(now),now+Duration::from_secs(299)));
    assert!(allow_restart(Some(now),now+Duration::from_secs(300)));
}
