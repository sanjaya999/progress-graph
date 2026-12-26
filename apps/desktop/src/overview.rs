use super::*;
use gpui::component::chart::{AreaChart, BarChart};
#[derive(Clone)]
struct Point {
    label: String,
    value: f64,
    score: Option<f64>,
}
fn level(score: f64) -> usize {
    if score >= 80. {
        0
    } else if score >= 50. {
        1
    } else {
        2
    }
}
impl Desktop {
    pub fn overview(&self, data: &Snapshot, narrow: bool, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let summary = &data.analytics["summary"];
        let points: Vec<Point> = list(&data.analytics["points"])
            .iter()
            .filter_map(|v| {
                Some(Point {
                    label: text(&v["label"]).to_owned(),
                    value: v["index"].as_f64()?,
                    score: v["completionRate"].as_f64(),
                })
            })
            .collect();
        let mut lo = 100_f64;
        let mut hi = 100_f64;
        for q in &points {
            lo = lo.min(q.value);
            hi = hi.max(q.value)
        }
        let margin = ((hi - lo) * 0.15).max(1.);
        let delta = summary["netDelta"].as_f64().unwrap_or_default();
        let trend = if delta > 0. {
            0
        } else if delta < 0. {
            2
        } else {
            1
        };
        let mut ranges = p.rail();
        for range in ["7d", "30d", "90d", "all"] {
            ranges = ranges.child(
                p.action(
                    range,
                    if range == "all" {
                        "All".into()
                    } else {
                        range.to_uppercase()
                    },
                    self.range == range,
                )
                .on_click(cx.listener(move |s, _, _, cx| s.run(Command::Range(range), cx))),
            );
        }
        let mut modes = p.rail();
        for (score, label) in [(false, "Momentum Index"), (true, "Period Score")] {
            modes = modes.child(
                p.action(label, label, self.score == score)
                    .on_click(cx.listener(move |s, _, _, cx| {
                        s.score = score;
                        cx.notify()
                    })),
            );
        }
        let metric = if self.score {
            summary["avgCompletionRate"]
                .as_f64()
                .map(|v| format!("{v:.0}%"))
                .unwrap_or_else(|| "—".into())
        } else {
            format!("{:.1}", summary["currentIndex"].as_f64().unwrap_or(100.))
        };
        let mut chart = p
            .card()
            .w_full()
            .child(
                h_flex()
                    .flex_wrap()
                    .justify_between()
                    .gap_2()
                    .child(modes)
                    .child(ranges),
            )
            .child(
                v_flex()
                    .gap_1()
                    .child(
                        h_flex()
                            .gap_3()
                            .child(title(metric, if narrow { 40. } else { 52. }))
                            .when(!self.score, |row| {
                                row.child(
                                    h_flex()
                                        .rounded_full()
                                        .bg(p.soft[trend])
                                        .text_color(p.tone[trend])
                                        .px_3()
                                        .py_1()
                                        .gap_1()
                                        .text_size(px(13.))
                                        .font_weight(FontWeight::SEMIBOLD)
                                        .child(
                                            icon(["arrow-up", "minus", "arrow-down"][trend], 14.)
                                                .text_color(p.tone[trend]),
                                        )
                                        .child(format!(
                                            "{delta:+.1}  {}",
                                            ["Climbing", "Steady", "Slipping"][trend]
                                        )),
                                )
                            }),
                    )
                    .child(p.caption(if self.score {
                        "Average completion across scored days".to_string()
                    } else {
                        format!(
                            "Indexed to 100 at start  ·  {} day streak",
                            summary["streakDays"]
                        )
                    })),
            );
        let plot = div().w_full().h(px(if narrow { 170. } else { 188. }));
        chart = if points.is_empty() {
            chart.child(plot.child(p.caption("Check in to see your progress.")))
        } else if self.score {
            chart.child(
                plot.child(
                    BarChart::new(points.clone())
                        .name("Period Score")
                        .band(|q| q.label.clone())
                        .value(|q| q.score.unwrap_or_default())
                        .fill(move |q, _, _, _| p.marks[level(q.score.unwrap_or_default())])
                        .value_axis(true)
                        .value_tick_count(5)
                        .band_tick_count(if narrow { 4 } else { 7 })
                        .value_tick_format(|v| format!("{v:.0}%"))
                        .tooltip_value(|_, v| format!("Score  {v:.0}%").into())
                        .max_band_width(px(24.)),
                ),
            )
        } else {
            chart.child(
                plot.child(
                    AreaChart::new(points.clone())
                        .name("Momentum")
                        .x(|q| q.label.clone())
                        .y(|q| q.value)
                        .y_axis(true)
                        .y_tick_count(5)
                        .x_tick_count(if narrow { 4 } else { 7 })
                        .y_domain(lo - margin, hi + margin)
                        .stroke(p.ink)
                        .fill(p.ink.opacity(0.055))
                        .linear()
                        .tooltip_title(|q| q.label.clone().into())
                        .tooltip_value(|q, _, v| {
                            format!(
                                "Index  {v:.1}   ·   Score  {}",
                                q.score
                                    .map(|s| format!("{s:.0}%"))
                                    .unwrap_or_else(|| "—".into())
                            )
                            .into()
                        }),
                ),
            )
        };
        let goals = list(&data.plans["goals"]);
        let mut rows = p.card().flex_1().gap_0().child(
            h_flex()
                .mb_2()
                .justify_between()
                .child(title("Today’s goals", 20.))
                .child(p.caption(format!(
                    "{} of {} logged",
                    list(&data.plans["checkIns"]).len(),
                    goals.len()
                ))),
        );
        if goals.is_empty() {
            rows = rows.child(p.caption("Add your first goal with Log."))
        }
        for goal in goals {
            let cadence = text(&goal["cadence"]);
            let period = data
                .day
                .format(match cadence {
                    "weekly" => "%G-W%V",
                    "monthly" => "%Y-%m",
                    _ => "%Y-%m-%d",
                })
                .to_string();
            let status = list(&data.plans["checkIns"])
                .iter()
                .find(|c| c["goalId"] == goal["id"] && c["periodKey"] == period)
                .map(|c| text(&c["status"]));
            let mut controls = p.rail();
            for (i, (value, label)) in [
                ("done", "Done"),
                ("semi_done", "Semi"),
                ("not_done", "Miss"),
            ]
            .into_iter()
            .enumerate()
            {
                let picked = status == Some(value);
                let gid = id(goal).to_owned();
                let key = period.clone();
                controls = controls.child(
                    p.action(format!("{gid}-{i}"), "", false)
                        .h(px(28.))
                        .px_2()
                        .when(picked, |b| {
                            b.bg(p.soft[i])
                                .text_color(p.tone[i])
                                .border_1()
                                .border_color(p.marks[i].opacity(0.4))
                        })
                        .child(
                            icon(["circle-check", "minus", "circle-x"][i], 15.)
                                .text_color(p.tone[i]),
                        )
                        .child(label)
                        .on_click(cx.listener(move |s, _, _, cx| {
                            s.run(Command::Check(gid.clone(), key.clone(), value), cx)
                        })),
                );
            }
            rows = rows.child(
                h_flex()
                    .flex_wrap()
                    .gap_3()
                    .py_3()
                    .border_t_1()
                    .border_color(p.line)
                    .child(
                        h_flex()
                            .min_w(px(170.))
                            .flex_1()
                            .gap_3()
                            .child(
                                div()
                                    .rounded_full()
                                    .bg(p.track)
                                    .px_2()
                                    .py_1()
                                    .text_size(px(12.))
                                    .font_weight(FontWeight::BOLD)
                                    .child(format!("{}×", goal["weight"])),
                            )
                            .child(
                                v_flex()
                                    .min_w_0()
                                    .gap_1()
                                    .child(title(text(&goal["title"]).to_owned(), 15.))
                                    .child(p.caption(format!(
                                        "{}  ·  {cadence}",
                                        text(&goal["category"])
                                    ))),
                            ),
                    )
                    .child(controls),
            );
        }
        let latest = list(&data.analytics["points"]).last();
        let mut today = p
            .card()
            .gap_2()
            .p_4()
            .when(!narrow, |d| d.w(px(300.)))
            .when(narrow, |d| d.w_full())
            .child(title("Today’s score", 17.))
            .child(title(
                latest
                    .and_then(|q| q["completionRate"].as_f64())
                    .map(|v| format!("{v:.0}%"))
                    .unwrap_or_else(|| "—".into()),
                36.,
            ));
        let mut meter = h_flex()
            .rounded_full()
            .overflow_hidden()
            .h(px(9.))
            .bg(p.track);
        let mut legend = v_flex().gap_2();
        for (i, (label, key)) in [
            ("Done", "doneCount"),
            ("Semi", "semiDoneCount"),
            ("Miss", "notDoneCount"),
            ("Pending", "pendingCount"),
        ]
        .into_iter()
        .enumerate()
        {
            let count = latest.and_then(|q| q[key].as_u64()).unwrap_or(0);
            let color = if i == 3 { p.line } else { p.marks[i] };
            if count > 0 {
                meter = meter.child(
                    div()
                        .flex_grow(count as f32)
                        .flex_basis(px(0.))
                        .h_full()
                        .bg(color),
                )
            }
            legend = legend.child(
                h_flex()
                    .gap_2()
                    .child(div().size(px(8.)).rounded_full().bg(color))
                    .child(p.caption(label).flex_1())
                    .child(title(count.to_string(), 13.)),
            );
        }
        let mut bars = h_flex().gap_2().items_end();
        for q in points.iter().skip(points.len().saturating_sub(7)) {
            let rate = q.score.unwrap_or_default();
            bars = bars.child(
                v_flex()
                    .items_center()
                    .gap_1()
                    .flex_1()
                    .child(
                        div()
                            .w(px(15.))
                            .h(px((rate * 0.46).max(2.) as f32))
                            .rounded(px(3.))
                            .bg(p.marks[level(rate)]),
                    )
                    .child(p.caption(q.label.split_whitespace().last().unwrap_or("").to_owned())),
            );
        }
        today = today
            .child(meter)
            .child(legend)
            .child(title("Last 7 days", 14.))
            .child(bars);
        let mut content = v_flex().gap(px(GAP)).w_full().child(
            h_flex()
                .justify_between()
                .child(
                    v_flex()
                        .gap_1()
                        .child(p.caption(data.day.format("%A, %B %-d").to_string().to_uppercase()))
                        .child(title("Overview", 32.)),
                )
                .child(
                    p.action("log", "", true)
                        .px_4()
                        .h(px(40.))
                        .child(icon("plus", 16.).text_color(p.paper))
                        .child("Log")
                        .on_click(cx.listener(|s, _, _, cx| {
                            s.log = !s.log;
                            cx.notify()
                        })),
                ),
        );
        if self.log {
            content = content.child(
                p.card()
                    .child(title("New daily goal", 18.))
                    .child(Input::new(&self.ui().field))
                    .child(p.action("add", "Add goal", true).on_click(cx.listener(
                        |s, _, w, cx| {
                            let title = s.take_field(w, cx);
                            if !title.is_empty() {
                                s.run(Command::Goal(title), cx);
                                s.log = false;
                            }
                        },
                    ))),
            )
        }
        content.child(chart).child(if narrow {
            v_flex()
                .gap(px(GAP))
                .child(rows.flex_none().w_full())
                .child(today)
        } else {
            h_flex().items_start().gap(px(GAP)).child(rows).child(today)
        })
    }
}
