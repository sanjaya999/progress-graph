use super::*;
impl Desktop {
    pub fn login(&mut self, window: &mut Window, cx: &mut Context<Self>) {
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

    pub fn form(&self, cx: &mut Context<Self>) -> impl IntoElement {
        Palette::get(cx)
            .card()
            .w(px(392.))
            .p_8()
            .child(brand(false))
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
    }
}
