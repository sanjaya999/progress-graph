use chrono::Local;
use serde_json::{Value, json};
use std::time::Duration;

const SERVER: &str = "https://progress-graph.vercel.app/api";
const STORE: &str = "Unlock your system keychain and try again.";
type Result<T> = std::result::Result<T, &'static str>;

pub enum Command {
    Restore,
    Login {
        email: String,
        password: String,
        register: bool,
    },
    Refresh,
    Check(String, String, &'static str),
    Logout,
}

pub struct Snapshot {
    pub profile: Value,
    pub plans: Value,
    pub analytics: Value,
    pub day: chrono::NaiveDate,
}

struct Client<'a> {
    base: &'a str,
    token: String,
}

impl Client<'_> {
    fn request(&self, path: &str, body: Option<Value>) -> Result<Value> {
        let url = format!("{}/{path}", self.base);
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(15)))
            .max_redirects(0)
            .user_agent("Desktop/1.0")
            .build()
            .into();
        let auth = format!("Bearer {}", self.token);
        let response = match body {
            Some(data) => {
                let mut req = agent.post(url);
                if !self.token.is_empty() {
                    req = req.header("Authorization", &auth)
                }
                req.send_json(data)
            }
            None => agent.get(url).header("Authorization", &auth).call(),
        };
        let mut response = response.map_err(|err| match err {
            ureq::Error::StatusCode(401) if self.token.is_empty() => {
                "Check your email and password."
            }
            ureq::Error::StatusCode(401) => "Session expired. Sign out and sign in again.",
            ureq::Error::StatusCode(409) => "Account already exists. Try signing in.",
            ureq::Error::StatusCode(400) => "Check your details and try again.",
            ureq::Error::StatusCode(_) => "Server unavailable. Try again later.",
            _ => "Could not connect. Check your connection and retry.",
        })?;
        response
            .body_mut()
            .read_json()
            .map_err(|_| "Unexpected server response.")
    }
    fn snapshot(&self) -> Result<Snapshot> {
        let day = Local::now().date_naive();
        let profile = self.request("auth/me", None)?;
        let plans = self.request(&format!("goals?dateKey={day}"), None)?;
        let analytics = self.request(
            &format!("analytics?dateKey={day}&range=30d&cadence=all"),
            None,
        )?;
        if !profile["user"]["email"].is_string()
            || !plans["goals"].is_array()
            || !analytics["points"].is_array()
        {
            return Err("Could not read progress data.");
        }
        Ok(Snapshot {
            profile,
            plans,
            analytics,
            day,
        })
    }
}

pub fn execute(cmd: Command) -> Result<Option<Snapshot>> {
    let entry = keyring::Entry::new("app.progress-graph.desktop", "session").map_err(|_| STORE)?;
    let mut client = Client {
        base: SERVER,
        token: String::new(),
    };
    if let Command::Login {
        email,
        password,
        register,
    } = cmd
    {
        let path = if register {
            "auth/register"
        } else {
            "auth/login"
        };
        let data = client.request(path, Some(json!({"email":email,"password":password})))?;
        client.token = data["token"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Missing session.")?
            .to_owned();
        entry.set_password(&client.token).map_err(|_| STORE)?;
    } else {
        client.token = match entry.get_password() {
            Ok(value) => value,
            Err(keyring::Error::NoEntry) => return Ok(None),
            Err(_) => return Err(STORE),
        };
        match cmd {
            Command::Logout => {
                entry.delete_credential().map_err(|_| STORE)?;
                let _ = client.request("auth/logout", Some(json!({})));
                return Ok(None);
            }
            Command::Check(goal, period, status) => {
                client.request(
                    "checkins",
                    Some(json!({"goalId":goal,"periodKey":period,"status":status})),
                )?;
            }
            _ => {}
        }
    }
    client.snapshot().map(Some)
}

#[cfg(test)]
#[path = "mock.rs"]
mod mock;
