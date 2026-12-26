use super::*;
use std::{
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    thread,
};

#[test]
fn login_dashboard_checkin_and_logout() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = thread::spawn(move || {
        for (route, body) in [
            ("POST /auth/register", json!({"token":"fixture"})),
            ("POST /auth/login", json!({"token":"fixture"})),
            (
                "GET /auth/me",
                json!({"user":{"email":"example@example.invalid"}}),
            ),
            (
                "GET /goals?dateKey=",
                json!({"goals":[{"id":"a","title":"Walk"}]}),
            ),
            (
                "GET /analytics?dateKey=",
                json!({"points":[],"summary":{"currentIndex":100}}),
            ),
            ("POST /checkins", json!({"checkIn":{"status":"done"}})),
            ("POST /auth/logout", json!({"ok":true})),
        ] {
            let (mut socket, _) = listener.accept().unwrap();
            let mut reader = BufReader::new(&socket);
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            assert!(line.starts_with(route));
            let mut authorized = false;
            let mut len = 0;
            loop {
                line.clear();
                reader.read_line(&mut line).unwrap();
                if line.trim().is_empty() {
                    break;
                }
                let header = line.trim().to_ascii_lowercase();
                authorized |= header == "authorization: bearer fixture";
                if let Some(n) = header.strip_prefix("content-length: ") {
                    len = n.parse().unwrap()
                }
            }
            assert_eq!(
                authorized,
                !route.ends_with("login") && !route.ends_with("register")
            );
            let mut bytes = vec![0; len];
            std::io::Read::read_exact(&mut reader, &mut bytes).unwrap();
            if route.ends_with("checkins") {
                let payload: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(payload["status"], "done");
            }
            let body = body.to_string();
            write!(socket,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",body.len(),body).unwrap();
        }
    });
    let mut client = Client {
        base: &base,
        token: String::new(),
    };
    let registration = client
        .request(
            "auth/register",
            Some(json!({"email":"example@example.invalid","password":"placeholder"})),
        )
        .unwrap();
    assert!(registration["token"].is_string());
    let session = client
        .request(
            "auth/login",
            Some(json!({"email":"example@example.invalid","password":"placeholder"})),
        )
        .unwrap();
    client.token = session["token"].as_str().unwrap().into();
    let data = client.snapshot("30d").unwrap();
    assert_eq!(data.plans["goals"][0]["title"], "Walk");
    client
        .request(
            "checkins",
            Some(json!({"goalId":"a","periodKey":data.day.to_string(),"status":"done"})),
        )
        .unwrap();
    client.request("auth/logout", Some(json!({}))).unwrap();
    server.join().unwrap();
}
