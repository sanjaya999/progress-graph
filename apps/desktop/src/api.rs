pub const EXPIRED: &str = "Session expired. Sign out and sign in again.";
use chrono::Local;
use serde_json::{Value, json};
use std::time::Duration;

// Only the authenticated server clock is used for call age. Leave local goal dates alone.
static SKEW: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);
pub fn server_now() -> chrono::DateTime<chrono::Utc> {
    chrono::Utc::now() + chrono::Duration::seconds(SKEW.load(std::sync::atomic::Ordering::Relaxed))
}
fn offset(date: &str, now: chrono::DateTime<chrono::Utc>) -> Option<i64> {
    let server = chrono::DateTime::parse_from_rfc2822(date).ok()?;
    let difference = server.timestamp() - now.timestamp();
    (difference.abs() <= 172800).then_some(difference)
}

pub const SERVER: &str = "https://progress-graph.vercel.app/api";
pub const STORE: &str = "Unlock your system keychain and try again.";
pub type Result<T> = std::result::Result<T, &'static str>;

pub enum Command {
    Device(Box<crate::device::Approval>),
    Restore,
    Login {
        name: String,
        email: String,
        password: String,
        register: bool,
    },
    Refresh,
    Range(&'static str),
    Goal(String),
    Check(String, String, &'static str),
    Logout,
}

pub struct Snapshot {
    pub profile: Value,
    pub plans: Value,
    pub analytics: Value,
    pub day: chrono::NaiveDate,
}

#[derive(Clone)]
pub struct Client<'a> {
    pub base: &'a str,
    pub token: String,
}

impl Client<'_> {
    fn request(&self, path: &str, body: Option<Value>) -> Result<Value> {
        let method = if body.is_some() { "POST" } else { "GET" };
        self.send(method, path, body)
    }
    pub fn session() -> Result<Self> {
        let token = keyring::Entry::new("app.progress-graph.desktop", "session")
            .map_err(|_| STORE)?
            .get_password()
            .map_err(|_| STORE)?;
        Ok(Self {
            base: SERVER,
            token,
        })
    }
    pub fn send(&self, method: &str, path: &str, body: Option<Value>) -> Result<Value> {
        let url = format!("{}/{path}", self.base);
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(15)))
            .max_redirects(0)
            .user_agent("Desktop/1.0")
            .build()
            .into();
        let auth = format!("Bearer {}", self.token);
        let response = match method {
            "GET" if self.token.is_empty() => agent.get(url).call(),
            "GET" => agent.get(url).header("Authorization", &auth).call(),
            "DELETE" if body.is_none() => agent.delete(url).header("Authorization", &auth).call(),
            _ => {
                let mut req = match method {
                    "POST" => agent.post(url),
                    "PUT" => agent.put(url),
                    "PATCH" => agent.patch(url),
                    "DELETE" => agent.delete(url).force_send_body(),
                    _ => return Err("Unsupported request."),
                };
                if !self.token.is_empty() {
                    req = req.header("Authorization", &auth)
                }
                req.send_json(body.unwrap_or_else(|| json!({})))
            }
        };
        let mut response = response.map_err(|err| match err {
            ureq::Error::StatusCode(401) if self.token.is_empty() => {
                "Check your email and password."
            }
            ureq::Error::StatusCode(401) => EXPIRED,
            ureq::Error::StatusCode(404) => "No match found.",
            ureq::Error::StatusCode(409) if path.starts_with("social/") => {
                "The conversation changed. Refresh and retry."
            }
            ureq::Error::StatusCode(409) => "Account already exists. Try signing in.",
            ureq::Error::StatusCode(400) => "Check your details and try again.",
            ureq::Error::StatusCode(_) => "Server unavailable. Try again later.",
            _ => "Could not connect. Check your connection and retry.",
        })?;
        if self.base == SERVER
            && path == "social/live"
            && let Some(value) = response.headers().get("date")
            && let Ok(date) = value.to_str()
            && let Some(seconds) = offset(date, chrono::Utc::now())
        {
            SKEW.store(seconds, std::sync::atomic::Ordering::Relaxed);
        }
        response
            .body_mut()
            .with_config()
            .limit(16_000_000)
            .read_json()
            .map_err(|_| "Unexpected server response.")
    }
    fn snapshot(&self, range: &str) -> Result<Snapshot> {
        let day = Local::now().date_naive();
        let profile = self.request("auth/me", None)?;
        let plans = self.request(&format!("goals?dateKey={day}"), None)?;
        let analytics = self.request(
            &format!("analytics?dateKey={day}&range={range}&cadence=all"),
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

pub fn execute(cmd: Command, mut range: &str) -> Result<Option<Snapshot>> {
    let entry = keyring::Entry::new("app.progress-graph.desktop", "session").map_err(|_| STORE)?;
    let mut client = Client {
        base: SERVER,
        token: String::new(),
    };

    if let Command::Login {
        name,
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
        let mut body = json!({"email":email,"password":password});
        if register && !name.is_empty() {
            body["name"] = json!(name)
        }
        let data = client.request(path, Some(body))?;
        client.token = data["token"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Missing session.")?
            .to_owned();
        entry.set_password(&client.token).map_err(|_| STORE)?;
    } else if let Command::Device(approval) = cmd {
        client = approval.accept()?;
        entry.set_password(&client.token).map_err(|_| STORE)?;
    } else {
        client.token = match entry.get_password() {
            Ok(value) => value,
            Err(keyring::Error::NoEntry) => return Ok(None),
            Err(_) => return Err(STORE),
        };
        match cmd {
            Command::Range(value) => range = value,
            Command::Goal(title) => {
                client.request(
                    "goals",
                    Some(json!({"title":title,"category":"Personal","weight":5,"cadence":"daily"})),
                )?;
            }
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
    client.snapshot(range).map(Some)
}

#[cfg(test)]
#[path = "mock.rs"]
mod mock;
