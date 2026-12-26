use super::{Action, Sender};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    path::Path,
    thread,
    time::Duration,
};

pub fn claim(dir: &Path, tx: Sender, background: bool, link: &str) -> io::Result<Option<File>> {
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    let lock = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(dir.join("instance"))?;
    let port = dir.join("port");
    match lock.try_lock() {
        Ok(()) => {}
        Err(fs::TryLockError::Error(e)) => return Err(e),
        Err(fs::TryLockError::WouldBlock) => {
            if background {
                return Ok(None);
            }
            allow_front();
            for _ in 0..40 {
                if let Ok(s) = fs::read_to_string(&port)
                    && let Ok(number) = s.parse::<u16>()
                    && let Ok(mut stream) = TcpStream::connect((Ipv4Addr::LOCALHOST, number))
                    && stream
                        .write_all(format!("Open {link}\n").as_bytes())
                        .is_ok()
                {
                    return Ok(None);
                }
                thread::sleep(Duration::from_millis(50));
            }
            return Err(io::ErrorKind::TimedOut.into());
        }
    }
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    fs::write(port, listener.local_addr()?.port().to_string())?;
    // This endpoint only brings the application forward. Never accept commands or file paths.
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
            let mut line = String::new();
            if stream.take(512).read_to_string(&mut line).is_ok()
                && let Some(input) = line.trim_end_matches('\n').strip_prefix("Open ")
                && tx
                    .try_send(Action::Open(super::destination(input)))
                    .is_err()
                && tx.is_closed()
            {
                break;
            }
        }
    });
    Ok(Some(lock))
}

/// Windows lets only the program that was just started come to the front, and that is this one.
fn allow_front() {
    #[cfg(windows)]
    {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn AllowSetForegroundWindow(process: u32) -> i32;
        }
        // Any process, since the number of the running copy isn't known here.
        unsafe { AllowSetForegroundWindow(u32::MAX) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn one_copy_and_reopen() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let (tx, rx) = async_channel::bounded(4);
        let owner = claim(&dir, tx.clone(), true, "").unwrap().unwrap();
        assert!(claim(&dir, tx.clone(), true, "").unwrap().is_none());
        assert!(rx.is_empty());
        assert!(
            claim(&dir, tx.clone(), false, "progressgraph://chat/test-room")
                .unwrap()
                .is_none()
        );
        for _ in 0..250 {
            if !rx.is_empty() {
                break;
            }
            thread::sleep(Duration::from_millis(20));
        }
        assert!(matches!(rx.try_recv(),Ok(Action::Open(Some(id))) if id=="test-room"));
        owner.unlock().unwrap();
        drop(owner);
        assert!(claim(&dir, tx, false, "").unwrap().is_some());
        let _ = fs::remove_dir_all(dir);
    }
}
