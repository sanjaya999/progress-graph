use super::*;
impl Desktop {
    pub fn login(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.loading {
            return;
        }
        let name = self.ui().display_name.read(cx).value().trim().to_owned();
        if self.register && name.encode_utf16().count() > 120 {
            self.error = Some("Use 120 characters or fewer for your name.");
            cx.notify();
            return;
        }
        let email = self.ui().email.read(cx).value().trim().to_string();
        let password = self.ui().password.read(cx).value().to_string();
        if email.is_empty() || password.is_empty() || self.register && password.chars().count() < 8
        {
            self.error =
                Some("Enter an email and password. New accounts need at least 8 characters.");
            cx.notify();
            return;
        }
        self.ui()
            .password
            .update(cx, |s, cx| s.set_value("", window, cx));
        self.run(
            Command::Login {
                name,
                email,
                password,
                register: self.register,
            },
            cx,
        );
    }

    pub fn form(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let p = Palette::get(cx);
        p.card()
            .w_full()
            .max_w(px(440.))
            .rounded(px(28.))
            .p_8()
            .gap_4()
            .mt_16()
            .child(
                div()
                    .text_3xl()
                    .font_weight(FontWeight::BOLD)
                    .child(if self.register {
                        "Create your account"
                    } else {
                        "Welcome back"
                    }),
            )
            .child(p.caption(if self.register {
                "Track your goals and share progress with friends."
            } else {
                "Sign in to see how your momentum is moving."
            }))
            .when(self.register, |panel| {
                panel.child(Input::new(&self.ui().display_name))
            })
            .child(Input::new(&self.ui().email))
            .child(Input::new(&self.ui().password))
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
                    .rounded(px(PILL))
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
            .child(
                p.action("phone", "Use a QR code", false)
                    .on_click(cx.listener(|s, _, _, cx| {
                        s.qr = device::Login::default();
                        s.register = false;
                        s.error = None;
                        s.start_code(cx);
                        cx.notify();
                    })),
            )
    }
}
