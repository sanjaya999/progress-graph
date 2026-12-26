#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
extern crate gpui_kit as gpui;
mod messenger;
mod api;
#[cfg(debug_assertions)]
mod fixture;
use api::{Command, Snapshot};
use gpui::assets::Assets;
use gpui::component::{
    button::*,
    chart::LineChart,
    input::{Input, InputState},
    *,
};
use gpui::prelude::FluentBuilder;
use gpui::*;

struct Desktop {
    email: Entity<InputState>,
    password: Entity<InputState>,
    register: bool,
    loading: bool,
    error: Option<&'static str>,
    data: Option<Snapshot>,
}

impl Desktop {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let mut app = Self {
            email: cx.new(|cx| InputState::new(window, cx).placeholder("Email")),
            password: cx.new(|cx| {
                InputState::new(window, cx)
                    .masked(true)
                    .placeholder("Password")
            }),
            register: false,
            loading: false,
            error: None,
            data: None,
        };
        #[cfg(debug_assertions)]
        if let Ok(screen) = std::env::var("PG_SCREENSHOT") {
            let mode = if screen.ends_with("-dark") {
                ThemeMode::Dark
            } else {
                ThemeMode::Light
            };
            Theme::change(mode, Some(window), cx);
            app.register = screen.starts_with("register");
            if screen.starts_with("overview") {
                app.data = Some(fixture::overview());
            }
            return app;
        }
        app.run(Command::Restore, cx);
        app
    }
    fn run(&mut self, cmd: Command, cx: &mut Context<Self>) {
        #[cfg(debug_assertions)]
        if std::env::var_os("PG_SCREENSHOT").is_some() {
            return;
        }
        if self.loading {
            return;
        }
        self.loading = true;
        self.error = None;
        cx.notify();
        cx.spawn(async move |this, cx| {
            let result = cx.background_spawn(async move { api::execute(cmd) }).await;
            let _ = this.update(cx, |this, cx| {
                this.loading = false;
                match result {
                    Ok(data) => {
                        this.data = data;
                        this.register = false;
                    }
                    Err(e) => this.error = Some(e),
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn login(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.loading {
            return;
        }
        let email = self.email.read(cx).value().trim().to_string();
        let password = self.password.read(cx).value().to_string();
        if email.is_empty() || password.is_empty() || self.register && password.chars().count() < 8
        {
            self.error =
                Some("Enter an email and password. New accounts need at least 8 characters.");
            cx.notify();
            return;
        }
        self.password
            .update(cx, |s, cx| s.set_value("", window, cx));
        self.run(
            Command::Login {
                email,
                password,
                register: self.register,
            },
            cx,
        );
    }

    fn form(&self, cx: &mut Context<Self>) -> impl IntoElement {
        v_flex()
            .w(px(350.))
            .gap_4()
            .mt_16()
            .child(
                div()
                    .text_3xl()
                    .font_weight(FontWeight::BOLD)
                    .child(if self.register {
                        "Create account"
                    } else {
                        "Sign in"
                    }),
            )
            .child(Input::new(&self.email))
            .child(Input::new(&self.password))
            .child(
                Button::new("submit")
                    .primary()
                    .rounded(px(20.))
                    .disabled(self.loading)
                    .label(if self.register {
                        "Create account"
                    } else {
                        "Sign in"
                    })
                    .on_click(cx.listener(|s, _, w, cx| s.login(w, cx))),
            )
            .child(
                Button::new("mode")
                    .ghost()
                    .disabled(self.loading)
                    .label(if self.register {
                        "Back to sign in"
                    } else {
                        "Create account"
                    })
                    .on_click(cx.listener(|s, _, _, cx| {
                        s.register = !s.register;
                        s.error = None;
                        cx.notify()
                    })),
            )
    }

    fn overview(&self, data: &Snapshot, cx: &mut Context<Self>) -> impl IntoElement {
        let points: Vec<_> = data.analytics["points"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| Some((p["label"].as_str()?.to_owned(), p["index"].as_f64()?)))
            .collect();
        let mut low = 100_f64;
        let mut high = 100_f64;
        for (_, value) in &points {
            low = low.min(*value);
            high = high.max(*value);
        }
        let margin = ((high - low) * 0.15).max(1.);
        let summary = &data.analytics["summary"];
        let mut content = v_flex()
            .w_full()
            .gap_4()
            .child(
                div()
                    .text_sm()
                    .text_color(cx.theme().muted_foreground)
                    .child(data.day.format("%A, %B %-d").to_string()),
            )
            .child(
                div()
                    .text_3xl()
                    .font_weight(FontWeight::BOLD)
                    .child("Overview"),
            )
            .child(
                v_flex()
                    .border_1()
                    .border_color(cx.theme().border)
                    .rounded(px(16.))
                    .p_5()
                    .gap_2()
                    .child("Momentum Index   ·   30 days")
                    .child(
                        div()
                            .text_3xl()
                            .font_weight(FontWeight::BOLD)
                            .child(format!(
                                "{:.1}",
                                summary["currentIndex"].as_f64().unwrap_or(100.)
                            )),
                    )
                    .child(format!(
                        "100 = start of period    ·    {} day streak",
                        summary["streakDays"]
                    ))
                    .when(!points.is_empty(), |v| {
                        v.child(
                            div().w_full().h(px(180.)).child(
                                LineChart::new(points)
                                    .x(|p| p.0.clone())
                                    .y(|p| p.1)
                                    .x_tick_count(6)
                                    .y_domain(low - margin, high + margin)
                                    .stroke(cx.theme().foreground)
                                    .linear(),
                            ),
                        )
                    }),
            )
            .child(
                div()
                    .text_xl()
                    .font_weight(FontWeight::BOLD)
                    .child("Today’s goals"),
            );
        let goals = data.plans["goals"].as_array().unwrap();
        if goals.is_empty() {
            content = content.child("No goals yet.")
        }
        for (i, goal) in goals.iter().enumerate() {
            let Some(id) = goal["id"].as_str() else {
                continue;
            };
            let cadence = goal["cadence"].as_str().unwrap_or("daily");
            let period = data
                .day
                .format(match cadence {
                    "weekly" => "%G-W%V",
                    "monthly" => "%Y-%m",
                    _ => "%Y-%m-%d",
                })
                .to_string();
            let status = data.plans["checkIns"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|c| c["goalId"] == id && c["periodKey"] == period)
                .and_then(|c| c["status"].as_str());
            let mut row = h_flex()
                .gap_2()
                .py_3()
                .border_b_1()
                .border_color(cx.theme().border)
                .child(
                    v_flex()
                        .flex_1()
                        .child(goal["title"].as_str().unwrap_or_default().to_owned())
                        .child(
                            div()
                                .text_sm()
                                .text_color(cx.theme().muted_foreground)
                                .child(cadence.to_owned()),
                        ),
                );
            for (label, value) in [
                ("Done", "done"),
                ("Semi", "semi_done"),
                ("Miss", "not_done"),
            ] {
                let id = id.to_owned();
                let key = period.clone();
                row = row.child(
                    Button::new((value, i))
                        .label(label)
                        .rounded(px(20.))
                        .disabled(self.loading)
                        .when(status == Some(value), |b| b.primary())
                        .on_click(cx.listener(move |s, _, _, cx| {
                            s.run(Command::Check(id.clone(), key.clone(), value), cx)
                        })),
                );
            }
            content = content.child(row);
        }
        content
    }
}

impl Render for Desktop {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let dark = cx.theme().is_dark();
        let mut header = h_flex()
            .gap_3()
            .w_full()
            .pb_4()
            .border_b_1()
            .border_color(cx.theme().border)
            .child(
                div()
                    .flex_1()
                    .font_weight(FontWeight::BOLD)
                    .child("Progress Graph"),
            )
            .child(
                Button::new("theme")
                    .ghost()
                    .label(if dark { "Light mode" } else { "Dark mode" })
                    .on_click(move |_, w, cx| {
                        Theme::change(
                            if dark {
                                ThemeMode::Light
                            } else {
                                ThemeMode::Dark
                            },
                            Some(w),
                            cx,
                        )
                    }),
            );
        if let Some(data) = &self.data {
            header = header.child(
                data.profile["user"]["email"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned(),
            );
        }
        if self.data.is_some() {
            header = header
                .child(
                    Button::new("refresh")
                        .label("Refresh")
                        .disabled(self.loading)
                        .on_click(cx.listener(|s, _, _, cx| s.run(Command::Refresh, cx))),
                )
                .child(
                    Button::new("logout")
                        .label("Sign out")
                        .disabled(self.loading)
                        .on_click(cx.listener(|s, _, _, cx| s.run(Command::Logout, cx))),
                );
        }
        if self.data.is_none() && self.error.is_some() {
            header = header.child(
                Button::new("retry")
                    .label("Retry")
                    .disabled(self.loading)
                    .on_click(cx.listener(|s, _, _, cx| s.run(Command::Restore, cx))),
            );
        }
        let mut body = v_flex()
            .w_full()
            .max_w(px(1080.))
            .p_6()
            .gap_5()
            .items_center()
            .child(header);
        if self.loading {
            body = body.child("Loading…")
        }
        if let Some(error) = self.error {
            body = body.child(error)
        }
        if let Some(data) = &self.data {
            body = body.child(self.overview(data, cx))
        } else if !self.loading {
            body = body.child(self.form(cx))
        }
        div()
            .id("page")
            .size_full()
            .overflow_y_scroll()
            .bg(cx.theme().background)
            .text_color(cx.theme().foreground)
            .on_key_down(cx.listener(|s, e: &KeyDownEvent, w, cx| {
                if e.keystroke.key == "enter" && s.data.is_none() {
                    s.login(w, cx)
                }
                if e.keystroke.key == "r"
                    && (e.keystroke.modifiers.control || e.keystroke.modifiers.platform)
                {
                    s.run(Command::Refresh, cx)
                }
            }))
            .child(div().flex().justify_center().child(body))
    }
}

fn main() {
    gpui::application().with_assets(Assets).run(|cx| {
        gpui::init(cx);
        let options = WindowOptions {
            window_bounds: Some(WindowBounds::centered(None, size(px(1100.), px(780.)), cx)),
            window_min_size: Some(size(px(720.), px(500.))),
            ..Default::default()
        };
        gpui::open_window(options, cx, |window, cx| {
            window.set_window_title("Progress Graph");
            cx.new(|cx| Desktop::new(window, cx))
        })
        .detach_and_log_err(cx);
    });
}
