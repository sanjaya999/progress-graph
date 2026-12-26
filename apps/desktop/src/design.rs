use super::*;
pub const FONT: &str = "Roboto Flex";
pub const GAP: f32 = 16.;
pub const RADIUS: f32 = 20.;
pub const PAD: f32 = 22.;
pub const PILL: f32 = 999.;
#[derive(Clone, Copy)]
pub struct Palette {
    pub canvas: Hsla,
    pub paper: Hsla,
    pub track: Hsla,
    pub line: Hsla,
    pub ink: Hsla,
    pub dim: Hsla,
    pub soft: [Hsla; 3],
    pub tone: [Hsla; 3],
    pub marks: [Hsla; 3],
}
impl Palette {
    pub fn get(cx: &App) -> Self {
        let dark = cx.theme().is_dark();
        let shade = |l, d| Hsla::from(rgb(if dark { d } else { l }));
        Self {
            canvas: shade(0xfaf9f7, 0x0a0a0b),
            paper: shade(0xffffff, 0x141416),
            track: shade(0xf3f1ee, 0x1c1c1f),
            line: shade(0xeae6e1, 0x29292d),
            ink: shade(0x111111, 0xf7f7f5),
            dim: shade(0x716a62, 0xafafaa),
            soft: [
                shade(0xe8f6ef, 0x0e2a20),
                shade(0xfdf3e2, 0x2c2210),
                shade(0xfcebee, 0x2e1319),
            ],
            tone: [
                shade(0x047857, 0x34d399),
                shade(0xa24b05, 0xfbbf24),
                shade(0xbe123c, 0xfb7185),
            ],
            marks: [
                shade(0x10b981, 0x10b981),
                shade(0xf59e0b, 0xf59e0b),
                shade(0xe11d48, 0xf43f5e),
            ],
        }
    }
    pub fn card(self) -> Div {
        v_flex()
            .min_w_0()
            .p(px(PAD))
            .gap(px(GAP))
            .bg(self.paper)
            .border_1()
            .border_color(self.line)
            .rounded(px(RADIUS))
    }
    pub fn caption(self, label: impl Into<SharedString>) -> Div {
        div()
            .text_size(px(13.))
            .text_color(self.dim)
            .child(label.into())
    }
    pub fn rail(self) -> Div {
        h_flex().gap_1().p(px(4.)).rounded(px(PILL)).bg(self.track)
    }
    pub fn action(
        self,
        key: impl Into<SharedString>,
        label: impl Into<SharedString>,
        selected: bool,
    ) -> Stateful<Div> {
        let label = label.into();
        h_flex()
            .id(key.into())
            .focusable()
            .tab_stop(true)
            .focus_visible(move |d| d.border_2().border_color(self.dim))
            .cursor_pointer()
            .justify_center()
            .gap_1()
            .rounded(px(PILL))
            .px_3()
            .h(px(32.))
            .text_size(px(13.))
            .font_weight(FontWeight::SEMIBOLD)
            .bg(if selected { self.ink } else { self.track })
            .text_color(if selected { self.paper } else { self.ink })
            .hover(move |d| {
                d.bg(if selected {
                    self.ink.opacity(0.82)
                } else {
                    self.line
                })
            })
            .active(|d| d.opacity(0.72))
            .when(!label.is_empty(), |d| d.child(label))
    }
    pub fn avatar(self, label: &str) -> Div {
        let initials = label
            .split_whitespace()
            .take(2)
            .filter_map(|s| s.chars().next())
            .collect::<String>()
            .to_uppercase();
        h_flex()
            .size(px(38.))
            .flex_shrink_0()
            .rounded_full()
            .bg(self.track)
            .justify_center()
            .text_size(px(14.))
            .font_weight(FontWeight::BOLD)
            .child(initials)
    }
}
pub fn title(label: impl Into<SharedString>, size: f32) -> Div {
    div()
        .text_size(px(size))
        .line_height(px(size * 1.23))
        .font_weight(FontWeight::BOLD)
        .child(label.into())
}
pub fn icon(name: &str, size: f32) -> gpui::Svg {
    svg()
        .path(format!("icons/{name}.svg"))
        .size(px(size))
        .flex_shrink_0()
}
pub fn brand(compact: bool) -> Div {
    static LOGO: std::sync::OnceLock<Arc<gpui::Image>> = std::sync::OnceLock::new();
    let logo = LOGO.get_or_init(|| {
        Arc::new(gpui::Image::from_bytes(
            ImageFormat::Png,
            include_bytes!("../../mobile/assets/icon.png").to_vec(),
        ))
    });
    h_flex()
        .gap_2()
        .child(img(logo.clone()).size(px(34.)).rounded(px(10.)))
        .when(!compact, |d| d.child(title("Progress Graph", 18.)))
}
pub fn clock(stamp: &str) -> String {
    chrono::DateTime::parse_from_rfc3339(stamp)
        .map(|v| {
            v.with_timezone(&chrono::Local)
                .format("%-I:%M %p")
                .to_string()
        })
        .unwrap_or_default()
}
