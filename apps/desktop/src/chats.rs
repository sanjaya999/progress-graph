use super::*;

fn op_button(
    key: impl Into<SharedString>,
    label: &'static str,
    action: Op,
    primary: bool,
    cx: &mut Context<Desktop>,
) -> Stateful<Div> {
    Palette::get(cx)
        .action(key, label, primary)
        .on_click(cx.listener(move |s, _, _, cx| {
            if matches!(
                action,
                Op::Block(_)
                    | Op::Leave
                    | Op::Delete(_)
                    | Op::Friend(_, false)
                    | Op::Member(_, false)
                    | Op::Role(..)
                    | Op::Trust(_)
                    | Op::Report(..)
                    | Op::Approve(_, true)
            ) {
                s.confirm = Some(action.clone());
                cx.notify()
            } else {
                s.social(action.clone(), cx)
            }
        }))
}
fn go(label: &'static str, page: Page, cx: &mut Context<Desktop>) -> Stateful<Div> {
    Palette::get(cx)
        .action(label, label, false)
        .on_click(cx.listener(move |s, _, w, cx| s.nav(page, w, cx)))
}
fn active_members(room: &V) -> impl Iterator<Item = &V> {
    list(&room["members"]).iter().map(|m| &m["person"])
}
fn sender(room: &V, user: &str) -> String {
    active_members(room)
        .find(|p| id(p) == user)
        .map(name)
        .unwrap_or_else(|| "Former member".into())
}

impl Desktop {
    pub fn social_page(&self, narrow: bool, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let mut root = v_flex().w_full().gap_3();
        if self.inbox.me.is_null() {
            return root;
        }
        if let Some(confirm) = &self.confirm {
            let label = match confirm {
                Op::Leave => "Leave this conversation?",
                Op::Block(_) => "Block this person?",
                Op::Delete(_) => "Delete this message for everyone?",
                Op::Trust(_) => "Have you verified the new key with this person?",
                Op::Report(..) => "Send this report?",
                Op::Approve(..) => "Do all 30 digits match on both devices?",
                Op::Member(..) => "Remove this member and rotate the group key?",
                Op::Role(_, true) => "Allow this person to manage group members?",
                Op::Role(_, false) => "Remove admin access?",
                _ => "Remove this friend or request?",
            };
            return root.child(
                p.card().child(title(label, 20.)).child(
                    h_flex()
                        .gap_2()
                        .child(p.action("cancel", "Cancel", false).on_click(cx.listener(
                            |s, _, _, cx| {
                                s.confirm = None;
                                cx.notify()
                            },
                        )))
                        .child(p.action("confirm", "Confirm", true).on_click(cx.listener(
                            |s, _, _, cx| {
                                if let Some(action) = s.confirm.take() {
                                    s.social(action, cx)
                                }
                            },
                        ))),
                ),
            );
        }
        if !self.inbox.code.is_empty() || !self.inbox.unlocked || self.page == Page::Devices {
            return root.items_center().child(self.devices(cx));
        }
        if !self.inbox.requests.is_empty() {
            root = root.child(go("Review device requests", Page::Devices, cx))
        }
        if !self.inbox.note.is_empty() {
            root = root.child(p.caption(self.inbox.note.clone()))
        }
        for person in &self.inbox.changed {
            root = root.child(
                p.card()
                    .child(title(
                        format!("{}’s security key changed", name(person)),
                        18.,
                    ))
                    .child(p.caption("Compare this key outside the chat before trusting it."))
                    .child(text(&person["publicKey"]).to_owned())
                    .child(op_button(
                        format!("trust-{}", id(person)),
                        "Trust new key",
                        Op::Trust(person.clone()),
                        true,
                        cx,
                    )),
            );
        }
        root.child(match self.page {
            Page::People => self.people(cx),
            Page::Group | Page::Details => self.members(cx),
            _ => self.chats(narrow, cx),
        })
    }
    fn devices(&self, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let inbox = &self.inbox;
        let mut panel = p
            .card()
            .mt_8()
            .w_full()
            .max_w(px(520.))
            .p_8()
            .child(brand(false));
        if !inbox.code.is_empty() {
            return panel
                .child(title("Save your recovery code", 26.))
                .child(p.caption(
                    "Keep this code somewhere private. You’ll need it if you lose this device.",
                ))
                .child(
                    div()
                        .p_4()
                        .rounded(px(14.))
                        .bg(p.track)
                        .child(title(inbox.code.clone(), 19.)),
                )
                .child(op_button("saved", "I saved my code", Op::Saved, true, cx));
        }
        if !inbox.unlocked {
            if !inbox.me["profile"]["publicKey"].is_string() {
                panel = panel
                    .child(title("Set up messages", 26.))
                    .child(p.caption("Only members of a chat can read its messages."));
                if inbox.me["profile"].is_null() {
                    panel = panel
                        .child("Choose a username")
                        .child(Input::new(&self.ui().field))
                }
                return panel.child(p.action("setup", "Create recovery code", true).on_click(
                    cx.listener(|s, _, w, cx| {
                        let username = s.take_field(w, cx);
                        s.social(Op::Setup(username), cx)
                    }),
                ));
            }
            if !inbox.digits.is_empty() {
                panel = panel.child(title("Check your phone",26.))
                    .child(p.caption("Approve only if your phone shows the same numbers."));
                let groups: Vec<_> = inbox.digits.split_whitespace().collect();
                for line in groups.chunks(3) {
                    panel = panel.child(title(line.join("  "),22.));
                }
            } else {
                panel = panel.child(title("Unlock messages",26.));
                if inbox.refused {
                    panel = panel.child(p.caption("Request refused or expired."));
                }
                panel = panel.child(op_button("link", if inbox.refused {"Try again"} else {"Approve on your phone"}, Op::Link, true, cx));
            }
            return panel.child(p.caption("Use recovery code"))
                .child(Input::new(&self.ui().secret))
                .child(
                    p.action("unlock", "Unlock", true)
                        .on_click(cx.listener(|s, _, w, cx| {
                            let code = s.ui().secret.read(cx).value().to_string();
                            s.ui().secret.update(cx, |f, cx| f.set_value("", w, cx));
                            s.social(Op::Unlock(code), cx)
                        })),
                );
        }
        panel = panel
            .child(title("Linked devices", 24.))
            .child(p.caption("Only approve a request if these digits match on your other device."));
        if inbox.requests.is_empty() {
            panel = panel.child("No pending requests.")
        }
        for r in &inbox.requests {
            panel = panel
                .child(title(text(&r["digits"]).to_owned(), 17.))
                .child(
                    h_flex()
                        .gap_2()
                        .child(op_button(
                            format!("allow{}", id(r)),
                            "Approve",
                            Op::Approve(id(r).into(), true),
                            true,
                            cx,
                        ))
                        .child(op_button(
                            format!("deny{}", id(r)),
                            "Decline",
                            Op::Approve(id(r).into(), false),
                            false,
                            cx,
                        )),
                );
        }
        panel
            .child(p.caption("Your public key"))
            .child(text(&inbox.me["profile"]["publicKey"]).to_owned())
            .child(go("Back to chats", Page::Chats, cx))
    }
    fn person(&self, person: &V) -> Div {
        let p_name = name(person);
        let on = self.online.contains(id(person));
        h_flex().gap_3().min_w(px(150.)).flex_1().child(
            v_flex().gap_1().child(title(p_name, 15.)).child(
                div().text_size(px(13.)).opacity(0.68).child(format!(
                    "@{}{}",
                    text(&person["username"]),
                    if on { "  ·  Online" } else { "" }
                )),
            ),
        )
    }
    fn people(&self, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let mut view = v_flex().gap_4().child(title("People", 32.));
        let mut search = p.card().child(title("Find a friend", 18.)).child(
            h_flex()
                .gap_2()
                .child(div().flex_1().child(Input::new(&self.ui().field)))
                .child(
                    p.action("search", "Find username", true)
                        .on_click(cx.listener(|s, _, w, cx| {
                            let user = s.take_field(w, cx);
                            s.social(Op::Search(user), cx)
                        })),
                ),
        );
        let found = &self.inbox.found;
        if !found.is_null() {
            let person = &found["person"];
            let row = h_flex().gap_2().child(self.person(person));
            search = search.child(if found["state"] == "none" {
                row.child(op_button(
                    "add",
                    "Add friend",
                    Op::Request(id(person).into()),
                    true,
                    cx,
                ))
            } else {
                row.child(p.caption(text(&found["state"]).to_owned()))
            });
        }
        view = view.child(search);
        for (section, label) in [
            ("incoming", "Friend requests"),
            ("outgoing", "Sent requests"),
            ("friends", "Friends"),
        ] {
            let people = list(&self.inbox.people[section]);
            if people.is_empty() && section != "friends" {
                continue;
            }
            let mut panel = p
                .card()
                .child(title(format!("{label}  ·  {}", people.len()), 19.));
            if people.is_empty() {
                panel = panel.child(p.caption("Find a friend by their exact username."))
            }
            for person in people {
                let uid = id(person).to_owned();
                let mut row = h_flex()
                    .flex_wrap()
                    .gap_2()
                    .border_t_1()
                    .border_color(p.line)
                    .pt_3()
                    .child(p.avatar(&name(person)))
                    .child(self.person(person));
                if section == "incoming" {
                    row = row.child(op_button(
                        format!("accept{uid}"),
                        "Accept",
                        Op::Friend(uid.clone(), true),
                        true,
                        cx,
                    ));
                }
                if section == "friends" {
                    let dm = self
                        .inbox
                        .rooms
                        .iter()
                        .find(|c| c["kind"] == "dm" && active_members(c).any(|f| id(f) == uid));
                    if let Some(chat) = dm {
                        row = row.child(op_button(
                            format!("dm{uid}"),
                            "Message",
                            Op::Open(id(chat).into()),
                            true,
                            cx,
                        ))
                    } else if person["publicKey"].is_string() {
                        row = row.child(op_button(
                            format!("dm{uid}"),
                            "Message",
                            Op::Create(vec![person.clone()], String::new(), false),
                            true,
                            cx,
                        ))
                    } else {
                        row = row.child(p.caption("Messages not set up"))
                    }
                }
                row = row
                    .child(op_button(
                        format!("remove{uid}"),
                        match section {
                            "incoming" => "Decline",
                            "outgoing" => "Cancel",
                            _ => "Remove",
                        },
                        Op::Friend(uid.clone(), false),
                        false,
                        cx,
                    ))
                    .child(
                        p.action(format!("more{uid}"), "More", false)
                            .on_click(cx.listener(move |s, _, _, cx| {
                                if s.actions == uid {
                                    s.actions.clear();
                                } else {
                                    s.actions = uid.clone();
                                }
                                cx.notify()
                            })),
                    );
                panel = panel.child(row);
                if self.actions == id(person) {
                    let uid = id(person).to_owned();
                    let block = Op::Block(uid.clone());
                    let report = p.action(format!("report{uid}"), "Report", false);
                    panel = panel.child(
                        h_flex()
                            .justify_end()
                            .gap_2()
                            .child(op_button(format!("block{uid}"), "Block", block, false, cx))
                            .child(report.on_click(cx.listener(move |s, _, _, cx| {
                                s.actions = format!("report-{uid}");
                                cx.notify()
                            }))),
                    );
                }
                if self.actions == format!("report-{}", id(person)) {
                    let mut options = h_flex().flex_wrap().gap_2();
                    for reason in [
                        "spam",
                        "harassment",
                        "inappropriate",
                        "impersonation",
                        "other",
                    ] {
                        options = options.child(op_button(
                            reason,
                            reason,
                            Op::Report(id(person).into(), reason.into()),
                            false,
                            cx,
                        ))
                    }
                    panel = panel.child(options)
                }
            }
            view = view.child(panel);
        }
        view
    }
    fn members(&self, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let creating = self.page == Page::Group;
        let room = self.inbox.room().unwrap_or(&V::Null);
        let mut panel = p.card().child(
            h_flex()
                .justify_between()
                .child(title(
                    if creating {
                        "New group"
                    } else {
                        "Conversation"
                    },
                    24.,
                ))
                .child(go("Back to chats", Page::Chats, cx)),
        );
        let me = id(&self.inbox.me["profile"]);
        let admin = list(&room["members"])
            .iter()
            .any(|m| id(&m["person"]) == me && m["role"] == "admin");
        if creating || room["kind"] == "group" {
            panel = panel
                .child(p.caption("Group name"))
                .child(Input::new(&self.ui().field));
            if !creating {
                panel = panel.child(p.action("rename", "Save name", false).on_click(cx.listener(
                    |s, _, w, cx| {
                        let t = s.take_field(w, cx);
                        if !t.is_empty() {
                            s.social(Op::Rename(t), cx)
                        }
                    },
                )))
            }
        }
        if !creating {
            let muted = room["muted"] == true;
            panel = panel
                .child(
                    h_flex()
                        .gap_2()
                        .child(op_button(
                            "mute",
                            if muted { "Unmute" } else { "Mute" },
                            Op::Mute(!muted),
                            false,
                            cx,
                        ))
                        .child(op_button("leave", "Leave chat", Op::Leave, false, cx)),
                )
                .child(title("Members", 18.));
            for member in list(&room["members"]) {
                let person = &member["person"];
                let mut row = h_flex()
                    .flex_wrap()
                    .gap_2()
                    .child(p.avatar(&name(person)))
                    .child(self.person(person));
                if admin && id(person) != me && room["kind"] == "group" {
                    let grant = member["role"] != "admin";
                    let label = if grant { "Make admin" } else { "Remove admin" };
                    row = row.child(op_button(
                        format!("role{}", id(person)),
                        label,
                        Op::Role(id(person).into(), grant),
                        false,
                        cx,
                    ));
                    row = row.child(op_button(
                        format!("remove{}", id(person)),
                        "Remove",
                        Op::Member(person.clone(), false),
                        false,
                        cx,
                    ))
                }
                panel = panel.child(row);
            }
            if !admin || room["kind"] != "group" {
                return panel;
            }
        }
        panel = panel.child(title("Add friends", 18.));
        for person in list(&self.inbox.people["friends"]) {
            if !person["publicKey"].is_string()
                || !creating && active_members(room).any(|p| id(p) == id(person))
            {
                continue;
            }
            let mut row = h_flex()
                .gap_2()
                .child(p.avatar(&name(person)))
                .child(self.person(person));
            let k = format!("member{}", id(person));
            if creating {
                let picked = self.selected.iter().any(|p| id(p) == id(person));
                let person = person.clone();
                row = row.child(
                    p.action(k, if picked { "Selected" } else { "Select" }, picked)
                        .on_click(cx.listener(move |s, _, _, cx| {
                            if picked {
                                s.selected.retain(|p| id(p) != id(&person))
                            } else {
                                s.selected.push(person.clone())
                            }
                            cx.notify()
                        })),
                );
            } else {
                row = row.child(op_button(
                    k,
                    "Add",
                    Op::Member(person.clone(), true),
                    true,
                    cx,
                ))
            }
            panel = panel.child(row);
        }
        if creating {
            panel = panel.child(
                p.action(
                    "create",
                    format!("Create group  ·  {}", self.selected.len()),
                    true,
                )
                .on_click(cx.listener(|s, _, w, cx| {
                    if s.selected.is_empty() {
                        s.error = Some("Choose at least one friend.");
                        cx.notify();
                        return;
                    }
                    let title = s.take_field(w, cx);
                    s.social(Op::Create(s.selected.clone(), title, true), cx)
                })),
            )
        }
        panel
    }
    fn room_row(&self, room: &V, cx: &mut Context<Self>) -> Stateful<Div> {
        let p = Palette::get(cx);
        let r = id(room).to_owned();
        let label = text(&room["label"]).to_owned();
        let count = room["unread"].as_u64().unwrap_or(0);
        let selected = r == self.inbox.active;
        h_flex()
            .id(SharedString::from(r.clone()))
            .gap_3()
            .rounded(px(14.))
            .p_3()
            .cursor_pointer()
            .when(selected, |d| d.bg(p.track))
            .hover(move |d| d.bg(p.track))
            .child(p.avatar(&label).when(
                room["kind"] == "dm"
                    && active_members(room).any(|person| self.online.contains(id(person))),
                |a| {
                    a.relative().child(
                        div()
                            .absolute()
                            .bottom_0()
                            .right_0()
                            .size(px(11.))
                            .rounded_full()
                            .bg(p.marks[0])
                            .border_2()
                            .border_color(p.paper),
                    )
                },
            ))
            .child(
                v_flex()
                    .min_w_0()
                    .flex_1()
                    .gap_1()
                    .child(title(label, 15.).truncate())
                    .child(p.caption(text(&room["preview"]).to_owned()).truncate()),
            )
            .when(count > 0, |row| {
                row.child(
                    div()
                        .bg(p.ink)
                        .text_color(p.paper)
                        .px_2()
                        .py_1()
                        .rounded_full()
                        .text_size(px(12.))
                        .child(count.to_string()),
                )
            })
            .on_click(cx.listener(move |s, _, w, cx| {
                s.clear_compose(w, cx);
                s.social(Op::Open(r.clone()), cx)
            }))
    }
    fn chats(&self, narrow: bool, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let mut sidebar = p
            .card()
            .p_4()
            .gap_2()
            .when(!narrow, |d| d.w(px(316.)))
            .when(narrow, |d| d.w_full())
            .child(
                h_flex()
                    .mb_2()
                    .justify_between()
                    .child(title("Chats", 24.))
                    .child(go("New group", Page::Group, cx)),
            );
        if self.inbox.rooms.is_empty() {
            sidebar = sidebar.child(p.caption("No conversations yet.")).child(go(
                "Find friends",
                Page::People,
                cx,
            ))
        }
        if self.inbox.rooms.len() > 8 {
            if self.rooms_list.item_count() != self.inbox.rooms.len() {
                self.rooms_list
                    .reset_with_uniform_height(self.inbox.rooms.len(), px(74.));
            }
            sidebar = sidebar.child(
                gpui::list(
                    self.rooms_list.clone(),
                    cx.processor(|s, i: usize, _, cx| {
                        div()
                            .pb_2()
                            .child(s.room_row(&s.inbox.rooms[i], cx))
                            .into_any_element()
                    }),
                )
                .w_full()
                .h(self.history_height),
            );
        } else {
            for room in &self.inbox.rooms {
                sidebar = sidebar.child(self.room_row(room, cx));
            }
        }
        let Some(room) = self.inbox.room() else {
            return h_flex()
                .items_start()
                .gap_4()
                .child(sidebar)
                .when(!narrow, |d| {
                    d.child(
                        p.card()
                            .flex_1()
                            .h(px(410.))
                            .items_center()
                            .justify_center()
                            .child(title("Choose a conversation", 22.))
                            .child(p.caption("Your messages are end-to-end encrypted.")),
                    )
                });
        };
        let label = text(&room["label"]);
        let status = if !self.typing.is_empty() {
            "Typing…".into()
        } else if room["kind"] == "group" {
            format!("{} members", list(&room["members"]).len())
        } else if active_members(room).any(|person| self.online.contains(id(person))) {
            "Online".into()
        } else {
            "End-to-end encrypted".into()
        };
        let mut chat = p
            .card()
            .flex_1()
            .min_w_0()
            .gap_3()
            .when(self.compact, |d| d.p_3())
            .child(
                h_flex()
                    .gap_3()
                    .when(self.compact, |row| row.gap_1().flex_wrap())
                    .when(narrow, |row| {
                        row.child(p.action("back", "Chats", false).on_click(cx.listener(
                            |s, _, w, cx| {
                                s.clear_compose(w, cx);
                                s.social(Op::Open(String::new()), cx)
                            },
                        )))
                    })
                    .when(!self.compact, |row| row.child(p.avatar(label)))
                    .child(
                        v_flex()
                            .flex_1()
                            .min_w_0()
                            .when(self.compact, |d| d.min_w(px(165.)))
                            .child(title(label.to_owned(), 19.).truncate())
                            .child(p.caption(status)),
                    )
                    .when(
                        self.call.is_none() && room["needsRotation"] != true,
                        |row| {
                            row.child(
                                p.action(
                                    "voice-call",
                                    if room["call"].is_object() {
                                        "Join"
                                    } else {
                                        "Call"
                                    },
                                    false,
                                )
                                .on_click(cx.listener(|s, _, _, cx| s.dial(false, cx))),
                            )
                        },
                    )
                    .when(
                        self.call.is_none()
                            && room["needsRotation"] != true
                            && !room["call"].is_object(),
                        |row| {
                            row.child(
                                p.action("video", "Video", false)
                                    .on_click(cx.listener(|s, _, _, cx| s.dial(true, cx))),
                            )
                        },
                    )
                    .child(go("Details", Page::Details, cx)),
            );
        if self.inbox.messages.len() > 50 {
            let count = self.inbox.messages.len() + usize::from(self.inbox.older);
            let previous = self.long_history.item_count();
            if previous == 0 || previous > count {
                self.long_history.reset_with_uniform_height(count, px(84.));
                self.long_history.set_follow_mode(gpui::FollowMode::Tail);
            } else if previous < count {
                self.long_history
                    .splice(previous..previous, count - previous);
            }
            chat = chat.child(
                gpui::list(
                    self.long_history.clone(),
                    cx.processor(|s, i: usize, _, cx| {
                        if i == 0 && s.inbox.older {
                            return op_button("older", "Earlier messages", Op::Older, false, cx)
                                .into_any_element();
                        }
                        let Some(room) = s.inbox.room() else {
                            return div().into_any_element();
                        };
                        let m = &s.inbox.messages[i - usize::from(s.inbox.older)];
                        div().py_1().child(s.bubble(m, room, cx)).into_any_element()
                    }),
                )
                .w_full()
                .h(self.history_height),
            );
        } else {
            let mut messages = v_flex()
                .id("history")
                .h(self.history_height)
                .overflow_y_scroll()
                .track_scroll(&self.history_scroll)
                .gap_3()
                .py_3()
                .border_y_1()
                .border_color(p.line);
            if self.inbox.older {
                messages =
                    messages.child(op_button("older", "Earlier messages", Op::Older, false, cx))
            }
            if self.inbox.messages.is_empty() {
                messages = messages.child(p.caption("Send the first message."))
            }
            for m in &self.inbox.messages {
                messages = messages.child(self.bubble(m, room, cx).flex_shrink_0())
            }
            chat = chat.child(messages);
        }
        if self.gif_search {
            let mut choices = h_flex().flex_wrap().gap_2();
            for item in &self.inbox.gifs {
                if let Some(image) = self.pictures.get(text(&item["previewUrl"])) {
                    let url = text(&item["url"]).to_owned();
                    choices = choices.child(
                        div()
                            .id(SharedString::from(url.clone()))
                            .cursor_pointer()
                            .child(
                                img(image.clone())
                                    .w(px(100.))
                                    .h(px(82.))
                                    .object_fit(ObjectFit::Contain),
                            )
                            .on_click(cx.listener(move |s, _, w, cx| {
                                if s.busy {
                                    return;
                                }
                                s.ui()
                                    .compose
                                    .update(cx, |f, cx| f.set_value(url.clone(), w, cx));
                                s.submit(w, cx)
                            })),
                    )
                }
            }
            chat = chat
                .child(
                    h_flex()
                        .gap_2()
                        .child(p.caption("GIPHY"))
                        .child(div().flex_1().child(Input::new(&self.ui().field)))
                        .child(p.action("gif-query", "Search", true).on_click(cx.listener(
                            |s, _, _, cx| {
                                s.social(Op::Gifs(s.ui().field.read(cx).value().to_string()), cx)
                            },
                        ))),
                )
                .child(choices);
        }
        if let Some(m) = self.edit.as_ref().or(self.reply.as_ref()) {
            chat = chat.child(
                h_flex()
                    .gap_2()
                    .child(
                        p.caption(format!(
                            "{} · {}",
                            if self.edit.is_some() {
                                "Editing"
                            } else {
                                "Replying to"
                            },
                            messenger::preview(&m["body"])
                        ))
                        .flex_1()
                        .truncate(),
                    )
                    .child(
                        p.action("clear", "Cancel", false)
                            .on_click(cx.listener(|s, _, w, cx| s.clear_compose(w, cx))),
                    ),
            );
        }
        chat = chat.child(
            h_flex()
                .gap_2()
                .child(
                    p.action("gif-search", "GIF", self.gif_search)
                        .on_click(cx.listener(|s, _, w, cx| {
                            s.gif_search = !s.gif_search;
                            s.take_field(w, cx);
                            if s.gif_search {
                                s.social(Op::Gifs(String::new()), cx)
                            }
                            cx.notify()
                        })),
                )
                .child(
                    p.action("file", "", false)
                        .child(icon("plus", 16.).text_color(p.ink))
                        .on_click(cx.listener(|s, _, _, cx| s.pick(cx))),
                )
                .child(
                    p.action(
                        "mic",
                        if self.recording.is_some() { "Stop" } else { "" },
                        self.recording.is_some(),
                    )
                    .child(icon("mic", 16.).text_color(if self.recording.is_some() {
                        p.paper
                    } else {
                        p.ink
                    }))
                    .on_click(cx.listener(|s, _, _, cx| s.record(cx))),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .child(Textarea::new(&self.ui().compose)),
                )
                .child(
                    p.action("send", "Send", true)
                        .on_click(cx.listener(|s, _, w, cx| s.submit(w, cx))),
                ),
        );
        h_flex()
            .items_start()
            .gap_4()
            .when(!narrow, |row| row.child(sidebar))
            .child(chat)
    }
    pub(super) fn clear_compose(&mut self, w: &mut Window, cx: &mut Context<Self>) {
        self.gif_search = false;
        self.last_typing = None;
        self.draft.clear();
        self.reply = None;
        self.edit = None;
        self.actions.clear();
        self.recording = None;
        self.ui().compose.update(cx, |f, cx| f.set_value("", w, cx));
        cx.notify()
    }
    pub fn submit(&mut self, w: &mut Window, cx: &mut Context<Self>) {
        let t = self.ui().compose.read(cx).value().trim().to_owned();
        if self.busy || t.is_empty() {
            return;
        }
        if t.encode_utf16().count() > 4000 {
            self.error = Some("Keep messages under 4,000 characters.");
            cx.notify();
            return;
        }
        let op = if let Some(m) = self.edit.clone() {
            Op::Edit(m, t)
        } else {
            let mut body = json!({"v":1,"text":t});
            if let Some(m) = &self.reply {
                body["replyTo"] = json!({"id":id(m),"senderId":m["senderId"],"text":messenger::preview(&m["body"]).chars().take(96).collect::<String>()});
            }
            Op::Send {
                message: new_id(),
                body,
            }
        };
        self.clear_compose(w, cx);
        self.social(op, cx);
    }
    fn bubble(&self, m: &V, room: &V, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let user = text(&m["senderId"]);
        let mine = user == id(&self.inbox.me["profile"]);
        let msg = id(m).to_owned();
        let mut column = v_flex()
            .max_w(relative(0.9))
            .gap_1()
            .when(mine, |c| c.items_end());
        if !mine && room["kind"] == "group" {
            column = column.child(p.caption(sender(room, user)))
        }
        let body = &m["body"];
        let mut bubble = v_flex()
            .id(SharedString::from(format!("bubble{msg}")))
            .rounded(px(18.))
            .px_4()
            .py_2()
            .gap_1()
            .cursor_pointer()
            .bg(if mine { p.ink } else { p.track })
            .text_color(if mine { p.paper } else { p.ink })
            .hover(|d| d.opacity(0.9));
        if let Some(reply) = body["replyTo"]["text"].as_str() {
            bubble = bubble.child(
                div()
                    .pl_2()
                    .border_l_2()
                    .border_color(p.dim)
                    .opacity(0.75)
                    .text_size(px(13.))
                    .child(if gif::link(reply).is_some() {
                        "GIF".to_owned()
                    } else {
                        reply.to_string()
                    }),
            )
        }
        for media in list(&body["media"]) {
            if media["kind"] == "voice" {
                let clip = media.clone();
                bubble = bubble.child(
                    p.action(
                        format!("play{}", id(media)),
                        format!("Play voice note  ·  {} s", media["seconds"]),
                        false,
                    )
                    .on_click(cx.listener(move |s, _, _, cx| s.play(clip.clone(), cx))),
                );
            } else if let Some(image) = self.pictures.get(id(media)) {
                bubble = bubble.child(
                    img(image.clone())
                        .w(px(220.))
                        .h(px(140.))
                        .rounded(px(12.))
                        .object_fit(ObjectFit::Contain),
                )
            } else {
                let photo = media.clone();
                bubble = bubble.child(
                    p.action(format!("photo{}", id(media)), "View picture", false)
                        .on_click(cx.listener(move |s, _, _, cx| s.photo(photo.clone(), cx))),
                )
            }
        }
        if body.is_null() {
            bubble = bubble.child("Cannot decrypt this message.")
        }
        let line = text(&body["text"]);
        let gif = gif::link(line);
        if let Some(url) = &gif {
            if let Some(pic) = self.pictures.get(url) {
                bubble = bubble.child(
                    img(pic.clone())
                        .w(px(220.))
                        .h(px(160.))
                        .object_fit(ObjectFit::Contain),
                )
            } else {
                let meta = json!({"id":url,"link":url});
                bubble = bubble.child(
                    p.action(format!("gif{msg}"), "View GIF", false)
                        .on_click(cx.listener(move |s, _, _, cx| s.photo(meta.clone(), cx))),
                )
            }
        }
        let line = if gif.is_some() { "" } else { line };
        if !line.is_empty() {
            bubble = bubble.child(line.to_string())
        }
        for (i, word) in line.split_whitespace().enumerate() {
            if let Ok(url) = url::Url::parse(word)
                && matches!(url.scheme(), "http" | "https")
                && url.username().is_empty()
                && url.password().is_none()
                && let Some(domain) = url.host_str()
            {
                let link = url.to_string();
                bubble = bubble.child(
                    p.action(format!("url{msg}-{i}"), format!("Open {domain}"), false)
                        .on_click(move |_, _, cx| {
                            cx.stop_propagation();
                            if open::that_detached(&link).is_err() {
                                cx.open_url(&link);
                            }
                        }),
                )
            }
        }
        let key = msg.clone();
        column = column.child(bubble.on_click(cx.listener(move |s, _, _, cx| {
            s.actions = if s.actions == key {
                String::new()
            } else {
                key.clone()
            };
            cx.notify()
        })));
        let mut meta = h_flex().gap_2();
        for reaction in list(&body["reactions"]) {
            meta = meta.child(text(&reaction["emoji"]).to_owned())
        }
        let mut stamp = clock(text(&m["createdAt"]));
        if m["editedAt"].is_string() {
            stamp.push_str("  ·  Edited")
        }
        if mine {
            let others: Vec<_> = list(&room["members"])
                .iter()
                .filter(|other| id(&other["person"]) != user)
                .collect();
            let seq = m["seq"].as_u64().unwrap_or(u64::MAX);
            let all = |key: &str| {
                !others.is_empty() && others.iter().all(|o| o[key].as_u64().unwrap_or(0) >= seq)
            };
            stamp.push_str(if all("seenSeq") {
                "  ·  Seen"
            } else if all("deliveredSeq") {
                "  ·  Delivered"
            } else {
                "  ·  Sent"
            });
        }
        column = column.child(meta.child(p.caption(stamp)));
        if self.actions == msg
            && m["deletedAt"].is_null()
            && m["system"].is_null()
            && !body.is_null()
        {
            let mut menu = h_flex().flex_wrap().gap_1();
            for emoji in ["👍", "❤️", "😂", "🎉", "😮", "😢"] {
                menu = menu.child(op_button(
                    emoji,
                    emoji,
                    Op::React(m.clone(), emoji.into()),
                    false,
                    cx,
                ))
            }
            let original = m.clone();
            menu = menu.child(p.action("reply", "Reply", false).on_click(cx.listener(
                move |s, _, w, cx| {
                    s.edit = None;
                    s.actions.clear();
                    s.reply = Some(original.clone());
                    s.ui().compose.read(cx).focus_handle(cx).focus(w, cx);
                    cx.notify();
                },
            )));
            if mine {
                let original = m.clone();
                menu = menu
                    .child(p.action("edit", "Edit", false).on_click(cx.listener(
                        move |s, _, w, cx| {
                            s.clear_compose(w, cx);
                            s.edit = Some(original.clone());
                            s.ui().compose.update(cx, |f, cx| {
                                f.set_value(text(&original["body"]["text"]).to_owned(), w, cx)
                            })
                        },
                    )))
                    .child(op_button("delete", "Delete", Op::Delete(msg), false, cx));
            }
            column = column.child(menu);
        }
        h_flex()
            .w_full()
            .when(mine, |row| row.justify_end())
            .child(column)
    }
}
