use super::*;

// GPUI negotiates server decorations first. Its Linux backend reports Client
// when the compositor has no decoration protocol. Root supplies resize edges.
pub fn shown(w: &Window) -> bool {
    cfg!(target_os = "linux")
        && matches!(w.window_decorations(), Decorations::Client { .. })
        && !w.is_fullscreen()
}

pub fn quit(e: &KeyDownEvent, _: &mut Window, cx: &mut App) {
    let m = &e.keystroke.modifiers;
    if e.keystroke.key == "q" && (m.platform || m.control) && !m.alt && !m.shift {
        cx.stop_propagation();
        cx.quit();
    }
}

pub fn bar(
    w: &Window,
    p: Palette,
    title: &'static str,
    close: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> TitleBar {
    let button = move |label: &'static str, icon: IconName| {
        h_flex()
            .id(label)
            .role(Role::Button)
            .aria_label(label)
            .size(px(28.))
            .rounded_full()
            .justify_center()
            .hover(move |d| d.bg(p.track))
            .on_mouse_down(MouseButton::Left, |_, w, cx| {
                w.prevent_default();
                cx.stop_propagation();
            })
            .child(Icon::new(icon).small())
    };
    let zoom = if w.is_maximized() {
        button("Restore", IconName::WindowRestore)
    } else {
        button("Maximize", IconName::WindowMaximize)
    };
    TitleBar::new()
        .window_controls(false)
        .bg(p.paper)
        .text_color(p.ink)
        .child(div().pl_3().text_size(px(13.)).child(title))
        .child(
            h_flex()
                .gap_1()
                .pr_2()
                .child(
                    button("Minimize", IconName::WindowMinimize)
                        .on_click(|_, w, _| w.minimize_window()),
                )
                .child(zoom.on_click(|_, w, _| w.zoom_window()))
                .child(button("Close", IconName::WindowClose).on_click(close)),
        )
}
