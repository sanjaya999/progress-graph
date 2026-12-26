extern crate gpui_kit as gpui;
use gpui::assets::Assets;
use gpui::component::input::{Input, InputState};
use gpui::*;

struct Desktop {
    email: Entity<InputState>,
}

impl Render for Desktop {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .size_full()
            .p_8()
            .child("Progress Graph")
            .child(Input::new(&self.email))
    }
}

fn main() {
    gpui::application().with_assets(Assets).run(|cx| {
        gpui::init(cx);
        gpui::open_window(WindowOptions::default(), cx, |window, cx| {
            window.set_window_title("Progress Graph");
            cx.new(|cx| Desktop {
                email: cx.new(|cx| InputState::new(window, cx).placeholder("Email")),
            })
        })
        .detach_and_log_err(cx);
    });
}
