#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]
extern crate gpui_kit as gpui;
gpui::actions!(desktop, [QuitDesktop]);
mod activity;
mod auth;
mod background;
mod calls;
mod chats;
mod chrome;
mod design;
mod device;
mod gif;
mod live;
mod media;
mod messenger;
mod notices;
mod overview;
mod update;
use design::*;
use messenger::{Engine, Inbox, Op, id, list, name, new_id, text};
use serde_json::{Value as V, json};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::{Duration, Instant},
};
#[derive(Clone, Copy, PartialEq)]
enum Page {
    Overview,
    People,
    Chats,
    Group,
    Details,
    Devices,
}

mod api;
#[cfg(debug_assertions)]
mod fixture;
use api::{Client, Command, Snapshot};
use gpui::assets::Assets;
use gpui::component::{
    button::*,
    input::{Input, InputEvent, InputState, Textarea, TextareaState},
    *,
};
use gpui::prelude::FluentBuilder;
use gpui::*;

struct Inputs {
    field: Entity<InputState>,
    compose: Entity<TextareaState>,
    secret: Entity<InputState>,
    display_name: Entity<InputState>,
    email: Entity<InputState>,
    password: Entity<InputState>,
}
struct Desktop {
    qr: device::Login,
    inputs: Option<Inputs>,
    call: Option<calls::Call>,
    declined: HashMap<String, Instant>,
    page: Page,
    menu: bool,
    gif_search: bool,
    score: bool,
    range: &'static str,
    log: bool,
    engine: Option<Engine>,
    inbox: Inbox,
    live: Option<live::Live>,
    online: HashSet<String>,
    typing: HashMap<String, Instant>,
    busy: bool,
    dirty: bool,
    offline: bool,
    focused: bool,
    visible: bool,
    muted: bool,
    board: progress_notify::Board,
    startup: bool,
    requested: Option<String>,
    cadence: Option<Task<()>>,
    idle: Duration,
    sampling: Option<Task<()>>,
    expired: bool,
    last_typing: Option<Instant>,
    draft: String,
    edited_at: Instant,
    history_scroll: ScrollHandle,
    long_history: gpui::ListState,
    rooms_list: gpui::ListState,
    compact: bool,
    history_height: Pixels,
    last_sync: Instant,
    selected: Vec<V>,
    reply: Option<V>,
    edit: Option<V>,
    retry: Option<(String, Op)>,
    actions: String,
    confirm: Option<Op>,
    recording: Option<media::Recorder>,
    pictures: HashMap<String, Arc<gpui::Image>>,
    register: bool,
    loading: bool,
    error: Option<&'static str>,
    data: Option<Snapshot>,
}

impl Desktop {
    fn new(cx: &mut Context<Self>) -> Self {
        let mut app = Self {
            qr: device::Login::default(),
            call: None,
            declined: HashMap::new(),
            page: Page::Overview,
            menu: false,
            gif_search: false,
            score: false,
            range: "30d",
            log: false,
            inputs: None,
            engine: None,
            inbox: Inbox::default(),
            live: None,
            online: HashSet::new(),
            typing: HashMap::new(),
            busy: false,
            dirty: false,
            offline: false,
            focused: false,
            visible: false,
            muted: background::muted(),
            board: Default::default(),
            startup: background::startup::enabled(),
            requested: None,
            cadence: None,
            idle: Duration::MAX,
            sampling: None,
            expired: false,
            last_typing: None,
            draft: String::new(),
            edited_at: Instant::now(),
            history_scroll: ScrollHandle::new(),
            long_history: gpui::ListState::new(0, gpui::ListAlignment::Top, px(240.)),
            rooms_list: gpui::ListState::new(0, gpui::ListAlignment::Top, px(100.)),
            compact: false,
            history_height: px(520.),
            last_sync: Instant::now(),
            selected: vec![],
            reply: None,
            edit: None,
            retry: None,
            actions: String::new(),
            confirm: None,
            recording: None,
            pictures: HashMap::new(),
            register: false,
            loading: false,
            error: None,
            data: None,
        };
        #[cfg(debug_assertions)]
        if background::probe().is_some() {
            if std::env::var_os("PG_SIGNED_OUT").is_some() {
                return app;
            }
            fixture::configure(
                &mut app,
                if std::env::var_os("PG_STRESS").is_some() {
                    "stress"
                } else {
                    "dm"
                },
            );
            app.draft = "fixture draft".into();
            if let Some(port) = std::env::var("PG_RESIDENT_PORT")
                .ok()
                .and_then(|s| s.parse::<u16>().ok())
            {
                let base = Box::leak(format!("http://127.0.0.1:{port}").into_boxed_str());
                app.live = Some(live::Live::start(
                    Client {
                        base,
                        token: String::new(),
                    },
                    new_id(),
                    false,
                ));
            }
            return app;
        }
        app.run(Command::Restore, cx);
        app
    }
    fn ui(&self) -> &Inputs {
        self.inputs.as_ref().expect("window controls")
    }
    fn bind(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        #[cfg(debug_assertions)]
        if background::probe().is_some() && std::env::var_os("PG_SIGNED_OUT").is_some() { self.qr.demo(false); }
        background::recovery::state(b'V');
        self.inputs = Some(Inputs {
            field: cx.new(|cx| InputState::new(window, cx).placeholder("Enter a name")),
            compose: cx.new(|cx| {
                TextareaState::new(window, cx)
                    .auto_grow(1, 3)
                    .submit_on_enter(true)
                    .placeholder("Write a message")
            }),
            secret: cx.new(|cx| {
                InputState::new(window, cx)
                    .masked(true)
                    .placeholder("Recovery code")
            }),
            display_name: cx.new(|cx| InputState::new(window, cx).placeholder("Name (optional)")),
            email: cx.new(|cx| InputState::new(window, cx).placeholder("Email")),
            password: cx.new(|cx| {
                InputState::new(window, cx)
                    .masked(true)
                    .placeholder("Password")
            }),
        });
        cx.subscribe_in(
            &self.ui().compose,
            window,
            |s, _, event: &InputEvent, w, cx| {
                if matches!(event, InputEvent::PressEnter { shift: false, .. })
                    && s.page == Page::Chats
                    && s.inbox.unlocked
                    && !s.inbox.active.is_empty()
                {
                    s.submit(w, cx);
                }
            },
        )
        .detach();
        self.visible = true;
        self.focused = true;
        self.idle = Duration::ZERO;
        self.ui()
            .compose
            .update(cx, |f, cx| f.set_value(self.draft.clone(), window, cx));
        #[cfg(debug_assertions)]
        if let Ok(screen) = std::env::var("PG_SCREENSHOT") {
            let mode = if screen.ends_with("-dark") {
                ThemeMode::Dark
            } else {
                ThemeMode::Light
            };
            Theme::change(mode, Some(window), cx);
            self.register = screen.starts_with("register");
            fixture::configure(self, &screen);
            return;
        }
        #[cfg(debug_assertions)]
        if background::probe().is_some()
            && let Ok(theme) = std::env::var("PG_KEYS")
        {
            Theme::change(
                if theme == "dark" {
                    ThemeMode::Dark
                } else {
                    ThemeMode::Light
                },
                Some(window),
                cx,
            );
        }
        self.observe(window, cx);
        if self.engine.is_some() {
            self.dirty = true;
            self.tick(cx);
        }
    }
    fn observe(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        cx.observe_window_activation(window, |s, w, _| s.focused = w.is_window_active())
            .detach();
        cx.observe_window_visibility(window, |s, _, w, cx| {
            s.visible = w.is_visible();
            s.sample_activity(cx);
        })
        .detach();
        self.sample_activity(cx);
    }
    fn sample_activity(&mut self, cx: &mut Context<Self>) {
        self.sampling = None;
        self.cadence = None;
        if !self.visible {
            self.qr.stop();
            self.idle = Duration::MAX;
            self.announce();
            return;
        }
        self.start_code(cx);
        self.cadence = Some(cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor()
                    .timer(Duration::from_millis(350))
                    .await;
                if this.update(cx, |s, cx| s.tick(cx)).is_err() {
                    break;
                }
            }
        }));
        self.sampling = Some(cx.spawn(async move |this, cx| {
            loop {
                let idle = cx.background_spawn(async { activity::idle() }).await;
                if !this
                    .update(cx, |s, _| {
                        s.idle =
                            idle.unwrap_or_else(|| s.idle.saturating_add(Duration::from_secs(5)));
                        s.announce();
                        s.visible
                    })
                    .unwrap_or(false)
                {
                    break;
                }
                cx.background_executor().timer(Duration::from_secs(5)).await;
            }
        }));
    }
    fn announce(&self) {
        if let Some(live) = &self.live {
            live.activity(activity::active(
                self.visible,
                self.call.as_ref().is_some_and(|c| c.joined()),
                self.idle,
            ));
        }
    }
    fn run(&mut self, cmd: Command, cx: &mut Context<Self>) {
        #[cfg(debug_assertions)]
        if std::env::var_os("PG_SCREENSHOT").is_some() || background::probe().is_some() {
            return;
        }
        if self.loading {
            return;
        }
        if self.busy && matches!(cmd, Command::Logout) {
            self.error = Some("Wait for the current action to finish.");
            cx.notify();
            return;
        }
        let range = if let Command::Range(value) = &cmd {
            *value
        } else {
            self.range
        };
        self.loading = true;
        self.error = None;
        cx.notify();
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_spawn(async move { api::execute(cmd, range) })
                .await;
            let _ = this.update(cx, |this, cx| {
                this.loading = false;
                match result {
                    Ok(data) => {
                        let entering = this.data.is_none() && data.is_some();
                        this.expired = false;
                        this.qr = device::Login::default();
                        this.data = data;
                        this.range = range;
                        if entering && !background::fixture() && this.startup {
                            std::thread::spawn(|| {
                                let _ = background::startup::configure(true);
                            });
                        }
                        if entering {
                            progress_notify::ask();
                            this.social(Op::Refresh, cx)
                        }
                        if this.data.is_none() {
                            this.reset(cx);
                        }

                        this.register = false;
                    }
                    Err(api::EXPIRED) => this.expire(cx),
                    Err(e) => this.error = Some(e),
                }
                this.start_code(cx);
                cx.notify();
            });
        })
        .detach();
    }
}
fn main() {
    if std::env::args_os().nth(1).is_some_and(|a| a == "--monitor") {
        background::recovery::monitor();
        return;
    }
    update::begin();
    let Some((owner, tx, rx)) = background::begin() else {
        return;
    };
    background::recovery::start();
    notices::begin();
    update::watch();
    let app = gpui::application()
        .with_assets(Assets)
        .with_quit_mode(QuitMode::Explicit);
    app.on_reopen(|_| background::dispatch(background::Action::Open(None)));
    app.on_open_urls(|urls| {
        for url in urls {
            background::dispatch(background::Action::Open(background::destination(&url)))
        }
    });
    app.run(move |cx| {
        cx.text_system()
            .add_fonts(vec![
                std::borrow::Cow::Borrowed(
                    include_bytes!("../assets/RobotoFlex-400.ttf").as_slice(),
                ),
                std::borrow::Cow::Borrowed(
                    include_bytes!("../assets/RobotoFlex-600.ttf").as_slice(),
                ),
                std::borrow::Cow::Borrowed(
                    include_bytes!("../assets/RobotoFlex-700.ttf").as_slice(),
                ),
            ])
            .expect("Bundled Roboto Flex font");
        gpui::init(cx);
        cx.bind_keys([KeyBinding::new(if cfg!(target_os="macos") { "cmd-q" } else { "ctrl-q" }, QuitDesktop, None)]);
        cx.on_action(|_: &QuitDesktop, cx| cx.quit());
        cx.on_app_quit(|_| {
            background::recovery::state(b'Q');
            update::well();
            async {}
        })
        .detach();
        let tray = if background::fixture() {
            None
        } else {
            background::tray::create(tx, background::muted())
        };
        let hidden = background::hidden();
        let view = cx.new(Desktop::new);
        cx.spawn(async move |cx| {
            let _owner = owner;
            let mut main = None;
            let mut shown = (0, background::muted());
            if !hidden {
                let Ok((handle, _)) = cx.update(|cx| open_main(cx, view.clone())).await else {
                    cx.update(|cx| cx.quit());
                    return;
                };
                main = Some(handle);
            } else {
                background::mark("hidden");
            }
            while let Ok(action) = rx.recv().await {
                use background::Action;
                match action {
                    Action::Quit => {
                        cx.update(|cx| cx.quit());
                        break;
                    }
                    Action::Mute => cx.update(|cx| {
                        view.update(cx, |s, cx| {
                            s.mute();
                            cx.notify();
                        })
                    }),
                    Action::Wake => cx.update(|cx| {
                        view.update(cx, |s, cx| {
                            s.tick(cx);
                            s.renew(cx);
                        })
                    }),
                    Action::Open(room) => {
                        let shown = cx.update(|cx| {
                            cx.activate(true);
                            if let Some(tag) = room.as_deref()
                                && let Some(handle) =
                                    view.read(cx).call.as_ref().and_then(|c| c.target(tag))
                                && handle.update(cx, |_, w, _| w.activate_window()).is_ok()
                            {
                                return true;
                            }
                            if room.is_some() {
                                view.update(cx, |s, cx| {
                                    s.requested = room;
                                    s.tick(cx);
                                });
                            }
                            main.is_some_and(|handle| {
                                handle
                                    .update(cx, |_, window, _| window.activate_window())
                                    .is_ok()
                            })
                        });
                        if shown {
                            background::mark("activated");
                        } else if let Ok((handle, _)) =
                            cx.update(|cx| open_main(cx, view.clone())).await
                        {
                            background::mark("visible");
                            main = Some(handle);
                        }
                    }
                }
                let status = cx.update(|cx| view.read(cx).status());
                if status != shown {
                    shown = status;
                    progress_notify::count(status.0);
                    if let Some(tray) = &tray {
                        tray.show(status.0, status.1);
                    }
                }
            }
        })
        .detach();
    });
}
fn open_main(
    cx: &mut App,
    view: Entity<Desktop>,
) -> Task<gpui::Result<(AnyWindowHandle, Entity<Desktop>)>> {
    #[cfg(debug_assertions)]
    if let Ok(screen) = std::env::var("PG_SCREENSHOT")
        && (screen.starts_with("ringing-")
            || screen.starts_with("voice-")
            || screen.starts_with("video-")
            || screen.starts_with("devices-call-"))
    {
        return calls::capture(cx, view, screen);
    }
    let options = {
        let narrow = cfg!(debug_assertions)
            && std::env::var("PG_SCREENSHOT")
                .unwrap_or_default()
                .contains("narrow");
        // Room for the title bar on a small screen.
        let height = cx.primary_display().map_or(px(920.), |d| {
            (d.visible_bounds().size.height - px(48.)).min(px(920.))
        });
        let width = cx.primary_display().map_or(px(1280.), |d| {
            (d.visible_bounds().size.width - px(32.)).clamp(px(420.), px(1280.))
        });
        WindowOptions {
            window_bounds: Some(WindowBounds::centered(
                None,
                size(if narrow { width.min(px(590.)) } else { width }, height),
                cx,
            )),
            window_min_size: Some(size(px(420.), px(480.))),
            app_id: Some("progress-graph".into()),
            ..Default::default()
        }
    };
    gpui::open_window(options, cx, move |window, cx| {
        window.set_window_title("Progress Graph");
        view.update(cx, |s, cx| s.bind(window, cx));
        let weak = view.downgrade();
        window.on_window_should_close(cx, move |_, cx| {
            let _ = weak.update(cx, |s, cx| {
                s.conceal(cx);
                background::inform();
            });
            true
        });
        view
    })
}

impl Desktop {
    fn conceal(&mut self, cx: &mut Context<Self>) {
        background::mark("concealed");
        background::recovery::state(b'H');
        if let Some(ui) = self.inputs.take() {
            self.draft = ui.compose.read(cx).value().to_string();
        }
        self.focused = false;
        self.visible = false;
        self.recording = None;
        self.pictures.clear();
        self.sample_activity(cx);
        background::dispatch(background::Action::Wake);
    }
    /// Applies a waiting update while nobody is looking.
    fn renew(&mut self, cx: &mut Context<Self>) {
        if self.call.is_some() {
            return;
        }
        if self.visible {
            cx.notify();
        } else if !self.busy
            && self.draft.is_empty()
            && self.recording.is_none()
            && update::apply(true)
        {
            cx.quit();
        }
    }
    fn take_field(&self, w: &mut Window, cx: &mut Context<Self>) -> String {
        let result = self.ui().field.read(cx).value().trim().to_owned();
        self.ui().field.update(cx, |f, cx| f.set_value("", w, cx));
        result
    }
    fn reset(&mut self, cx: &mut Context<Self>) {
        if self.call.is_some() {
            self.finish_call(cx);
        }
        self.declined.clear();
        self.page = Page::Overview;
        self.range = "30d";
        self.gif_search = false;
        self.last_typing = None;
        self.draft.clear();
        self.actions.clear();
        self.engine = None;
        self.inbox = Inbox::default();
        self.live = None;
        self.online.clear();
        self.typing.clear();
        self.retry = None;
        self.edit = None;
        self.reply = None;
        self.recording = None;
        self.pictures.clear();
        self.confirm = None;
        self.selected.clear();
        self.offline = false;
        self.expired = false;
        self.requested = None;
        self.menu = false;
        self.dirty = false;
        self.board = Default::default();
        progress_notify::clear_all();
    }
    /// Shows what is new since the last look and takes away what has been read, here or elsewhere.
    fn notice(&mut self, user: &str) {
        if self.inbox.me.is_null() {
            return;
        }
        if !self.inbox.unlocked {
            self.board = Default::default();
            progress_notify::clear_all();
            return;
        }
        let looking =
            (self.focused && self.page == Page::Chats).then_some(self.inbox.active.as_str());
        let items = notices::waiting(&self.inbox, user, background::choice(notices::PRIVATE));
        let (new, done) = self.board.update(&items, looking);
        for tag in done {
            progress_notify::clear(&tag);
        }
        if !self.muted {
            new.into_iter().take(5).for_each(notices::show);
        }
    }
    /// For the tray and the app's icon.
    fn status(&self) -> (u64, bool) {
        (notices::count(&self.inbox), self.muted)
    }
    fn mute(&mut self) {
        self.muted = !self.muted;
        background::choose("muted", self.muted);
        if self.muted {
            progress_notify::clear_all();
        }
    }
    fn expire(&mut self, cx: &mut Context<Self>) {
        if self.expired {
            return;
        }
        self.reset(cx);
        self.data = None;
        self.expired = true;
        self.error = Some("Session expired. Sign in again.");
        self.start_code(cx);
        if !self.visible && !self.muted {
            notices::tell("Session expired. Sign in again.");
        }
        cx.notify();
    }
    fn tick(&mut self, cx: &mut Context<Self>) {
        if self.expired || self.data.is_none() {
            return;
        }
        let now = Instant::now();
        let was = self.typing.len();
        self.typing
            .retain(|_, at| at.elapsed() < Duration::from_secs(5));
        if was != self.typing.len() {
            cx.notify()
        }
        let mut events = Vec::new();
        if let Some(live) = &self.live {
            while let Ok(event) = live.events.try_recv() {
                match event {
                    live::Event::Presence(user, on) => {
                        if on {
                            self.online.insert(user);
                        } else {
                            self.online.remove(&user);
                        }
                    }
                    live::Event::Typing(room, user, on) => {
                        if room == self.inbox.active {
                            if on {
                                self.typing.insert(user, now);
                            } else {
                                self.typing.remove(&user);
                            }
                        }
                    }
                    live::Event::Call(event) => events.push(event),
                    live::Event::Refresh => self.dirty = true,
                    live::Event::Offline => {
                        self.offline = true;
                        self.online.clear();
                        self.typing.clear();
                    }
                    live::Event::Expired => {
                        self.expire(cx);
                        return;
                    }
                    live::Event::Online => {
                        #[cfg(debug_assertions)]
                        if background::probe().is_some()
                            && self.visible
                            && self.ui().compose.read(cx).value().as_bytes() == b"fixture draft"
                        {
                            background::mark("draft-preserved");
                        }
                        if let Some(c) = &mut self.call {
                            c.reconnect();
                        }
                        self.offline = false;
                        self.dirty = true;
                        if let Some(engine) = &mut self.engine {
                            engine.passes.clear();
                        }
                    }
                }
                cx.notify();
            }
            if self.visible
                && self.page == Page::Chats
                && let Some(engine) = &self.engine
                && let Some(pass) = engine.passes.get(&self.inbox.active)
            {
                let current = self.ui().compose.read(cx).value();
                if self.draft.as_str() != current.as_ref() {
                    self.draft = current.to_string();
                    self.edited_at = now;
                }
                let writing = self.focused
                    && !self.draft.is_empty()
                    && self.edited_at.elapsed() < Duration::from_secs(5);
                if writing
                    && self
                        .last_typing
                        .is_none_or(|at| at.elapsed() > Duration::from_secs(3))
                {
                    live.typing(pass.clone(), true);
                    self.last_typing = Some(now);
                } else if !writing && self.last_typing.take().is_some() {
                    live.typing(pass.clone(), false);
                }
            }
        }
        for v in events {
            self.call_event(v, cx);
        }
        self.poll_call(cx);
        if let Some(tag) = &self.requested
            && let Some(page) = if tag.starts_with(notices::FRIEND) {
                Some(Page::People)
            } else if tag.starts_with(notices::DEVICE) {
                Some(Page::Devices)
            } else {
                None
            }
        {
            self.page = page;
            self.requested = None;
            cx.notify();
        }
        if !self.busy
            && !self.loading
            && self.engine.is_some()
            && let Some(room) = self.requested.take()
            && self.inbox.rooms.iter().any(|r| id(r) == room)
        {
            self.social(Op::Open(room), cx);
            return;
        }
        if !self.busy
            && !self.loading
            && (self.dirty
                || self.last_sync.elapsed()
                    > Duration::from_secs(if self.inbox.digits.is_empty() { 60 } else { 3 }))
        {
            self.dirty = false;
            self.social(Op::Refresh, cx);
        }
    }
    fn social(&mut self, op: Op, cx: &mut Context<Self>) {
        if self.busy {
            if !matches!(op, Op::Refresh) {
                self.error = Some("Still syncing. Try again in a moment.");
                cx.notify();
            }
            return;
        }
        let Some(data) = &self.data else { return };
        let user = id(&data.profile["user"]).to_owned();
        #[cfg(debug_assertions)]
        if background::probe().is_some()
            && let Op::Send { body, .. } = &op
        {
            background::mark(if body["text"] == "first\nsecond" {
                "multiline"
            } else {
                "unexpected-send"
            });
        }
        let mut previous = self.engine.take();
        if previous.is_none()
            && cfg!(debug_assertions)
            && (std::env::var_os("PG_SCREENSHOT").is_some() || background::probe().is_some())
        {
            return;
        }
        self.busy = true;
        self.last_sync = Instant::now();
        let seen = self.focused && self.page == Page::Chats;
        let refresh = matches!(op, Op::Refresh);
        let sending = matches!(op, Op::Send { .. });
        let trigger = op.clone();
        if !refresh {
            self.error = None
        }
        cx.notify();
        cx.spawn(async move |this, cx| {
            let (engine, result) = cx
                .background_spawn(async move {
                    if previous.is_none()
                        && let Ok(api) = Client::session()
                    {
                        previous = Some(Engine::new(api, user));
                    }
                    let result = previous.as_mut().ok_or(api::STORE).and_then(|e| {
                        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                            e.perform(op, seen)
                        }))
                        .unwrap_or(Err("Could not process this message."))
                    });
                    (previous, result)
                })
                .await;
            let _ = this.update(cx, |s, cx| {
                s.busy = false;
                if s.data.is_none() {
                    return;
                }
                if matches!(result, Err(api::EXPIRED)) {
                    s.expire(cx);
                    return;
                }
                if let Some(e) = engine {
                    if s.live.is_none() {
                        s.live = Some(live::Live::start(
                            e.api.clone(),
                            e.device.clone(),
                            activity::active(s.visible, false, s.idle),
                        ))
                    }
                    if let Some(live) = &s.live {
                        live.watch(&e)
                    }
                    if e.state.active != s.inbox.active
                        || sending
                        || (s.history_scroll.offset().y + s.history_scroll.max_offset().y < px(48.)
                            && e.state.messages.last().map(id) != s.inbox.messages.last().map(id))
                    {
                        s.history_scroll.scroll_to_bottom();
                    }
                    if e.state.active != s.inbox.active {
                        s.long_history.reset(0);
                    } else if matches!(trigger, Op::Older) && s.long_history.item_count() > 0 {
                        let before = s.inbox.messages.len() + usize::from(s.inbox.older);
                        let after = e.state.messages.len() + usize::from(e.state.older);
                        if after > before {
                            s.long_history.splice(0..0, after - before);
                        }
                    } else if sending {
                        s.long_history.scroll_to_end();
                    }
                    s.inbox = e.state.clone();
                    s.notice(&e.user);
                    s.engine = Some(e);
                    s.catch_calls(cx);
                    if matches!(trigger, Op::Gifs(_)) {
                        for item in &s.inbox.gifs {
                            let url = &item["previewUrl"];
                            if !s.pictures.contains_key(text(url)) {
                                s.photo(json!({"id":url,"link":url}), cx)
                            }
                        }
                    }
                    for msg in s
                        .inbox
                        .messages
                        .iter()
                        .rev()
                        .take(if s.visible { 40 } else { 0 })
                    {
                        if let Some(url) = gif::link(text(&msg["body"]["text"]))
                            && !s.pictures.contains_key(&url)
                        {
                            s.photo(json!({"id":url,"link":url}), cx)
                        }
                    }
                }
                // Also brings the tray up to date.
                background::dispatch(background::Action::Wake);
                match result {
                    Ok(()) => {
                        if sending {
                            s.retry = None;
                        }
                        if matches!(trigger, Op::Create(..) | Op::Open(_)) {
                            s.page = Page::Chats;
                            s.selected.clear();
                            s.typing.clear();
                            s.reply = None;
                            s.edit = None;
                            s.actions.clear();
                        }
                        if matches!(trigger, Op::Leave) {
                            s.page = Page::Chats;
                        }
                        if !refresh
                            || s.retry.is_none()
                                && s.error == Some("Still syncing. Try again in a moment.")
                        {
                            s.error = None
                        }
                    }
                    Err(err) => {
                        if sending {
                            s.retry = Some((s.inbox.active.clone(), trigger));
                        }
                        if !refresh || s.page != Page::Overview {
                            s.error = Some(err);
                        }
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }
    fn nav(&mut self, page: Page, w: &mut Window, cx: &mut Context<Self>) {
        if page != Page::Chats {
            self.recording = None;
            self.gif_search = false;
        }
        self.page = page;
        self.menu = false;
        self.error = None;
        self.confirm = None;
        self.actions.clear();
        self.log = false;
        self.ui().field.update(cx, |f, cx| f.set_value("", w, cx));
        if page != Page::Overview {
            self.dirty = true
        }
        cx.notify()
    }
    fn header(&self, narrow: bool, cx: &mut Context<Self>) -> Div {
        let p = Palette::get(cx);
        let mut bar = h_flex()
            .w_full()
            .justify_between()
            .gap_2()
            .when(!self.compact || self.data.is_none(), |row| {
                row.child(div().flex_1().child(brand(narrow && self.data.is_some())))
            });
        if let Some(data) = &self.data {
            let mut rail = p.rail();
            for (label, page) in [
                ("Overview", Page::Overview),
                ("Chats", Page::Chats),
                ("People", Page::People),
            ] {
                let on = self.page == page
                    || page == Page::Chats && matches!(self.page, Page::Group | Page::Details);
                rail = rail.child(
                    p.action(label, label, on && cx.theme().is_dark())
                        .when(on && !cx.theme().is_dark(), |b| b.bg(p.paper).shadow_sm())
                        .on_click(cx.listener(move |s, _, w, cx| s.nav(page, w, cx))),
                );
            }
            bar = bar.child(rail).child(
                h_flex()
                    .flex_1()
                    .justify_end()
                    .gap_2()
                    .when(update::ready() && self.call.is_none(), |row| {
                        row.child(
                            p.action(
                                "update",
                                if narrow {
                                    "Update"
                                } else {
                                    "Restart to update"
                                },
                                false,
                            )
                            .on_click(cx.listener(|s, _, _, cx| {
                                if s.call.is_none() && update::apply(false) {
                                    cx.quit()
                                }
                            })),
                        )
                    })
                    .child(
                        div()
                            .id("profile")
                            .focusable()
                            .tab_stop(true)
                            .rounded_full()
                            .focus_visible(move |d| d.border_2().border_color(p.ink))
                            .cursor_pointer()
                            .child(p.avatar(&name(&data.profile["user"])))
                            .on_click(cx.listener(|s, _, _, cx| {
                                s.menu = !s.menu;
                                cx.notify()
                            })),
                    ),
            );
        } else {
            bar = bar.child(Self::theme_button(cx))
        }
        bar
    }
    fn option(
        key: &'static str,
        labels: [&'static str; 2],
        file: &'static str,
        cx: &mut Context<Self>,
    ) -> impl IntoElement + use<> {
        let on = background::choice(file);
        Palette::get(cx)
            .action(key, labels[on as usize], false)
            .on_click(cx.listener(move |_, _, _, cx| {
                background::choose(file, !on);
                cx.notify();
            }))
    }
    fn theme_button(cx: &App) -> impl IntoElement {
        let dark = cx.theme().is_dark();
        Palette::get(cx)
            .action("theme", "", false)
            .child(icon(if dark { "sun" } else { "moon" }, 17.).text_color(Palette::get(cx).ink))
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
            })
    }
}
impl Render for Desktop {
    fn render(&mut self, w: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let narrow = w.viewport_size().width < px(960.);
        self.compact = w.viewport_size().width < px(540.);
        self.focused = w.is_window_active();
        let extra_lines = self
            .ui()
            .compose
            .read(cx)
            .value()
            .lines()
            .count()
            .saturating_sub(1)
            .min(2);
        self.history_height = (w.viewport_size().height
            - px(if chrome::shown(w) { 34. } else { 0. })
            - px(extra_lines as f32 * 22.)
            - px(if self.gif_search { 570. } else { 288. })
            - px(if self.reply.is_some() || self.edit.is_some() {
                44.
            } else {
                0.
            })
            - px(if self.compact { 42. } else { 0. }))
        .max(px(170.));
        let p = Palette::get(cx);
        let mut body = v_flex()
            .w_full()
            .max_w(px(1140.))
            .px(px(if narrow { 16. } else { 28. }))
            .py_6()
            .gap(px(GAP))
            .items_center();
        if self.menu {
            body = body.child(
                h_flex()
                    .flex_wrap()
                    .gap_2()
                    .justify_end()
                    .w_full()
                    .child(Self::theme_button(cx))
                    .child(
                        p.action("devices", "Devices", false)
                            .on_click(cx.listener(|s, _, w, cx| s.nav(Page::Devices, w, cx))),
                    )
                    .child(
                        p.action("refresh", "Refresh", false)
                            .on_click(cx.listener(|s, _, _, cx| s.run(Command::Refresh, cx))),
                    )
                    .child(
                        p.action(
                            "startup",
                            if self.startup {
                                "Start at login · On"
                            } else {
                                "Start at login · Off"
                            },
                            false,
                        )
                        .on_click(cx.listener(|s, _, _, cx| {
                            if background::startup::configure(!s.startup).is_ok() {
                                s.startup = !s.startup;
                            } else {
                                s.error = Some("Could not change startup settings.");
                            }
                            cx.notify();
                        })),
                    )
                    .child(
                        p.action(
                            "notify",
                            if self.muted {
                                "Notifications · Off"
                            } else {
                                "Notifications · On"
                            },
                            false,
                        )
                        .on_click(cx.listener(|s, _, _, cx| {
                            s.mute();
                            background::dispatch(background::Action::Wake);
                            cx.notify();
                        })),
                    )
                    .when(!self.muted, |row| {
                        row.child(Self::option(
                            "sound",
                            ["Sound · On", "Sound · Off"],
                            notices::QUIET,
                            cx,
                        ))
                        .child(Self::option(
                            "text",
                            ["Message text · Shown", "Message text · Hidden"],
                            notices::PRIVATE,
                            cx,
                        ))
                    })
                    .child(
                        p.action("quit", "Quit", false)
                            .on_click(|_, _, cx| cx.quit()),
                    )
                    .child(p.action("signout", "Sign out", true).on_click(cx.listener(
                        |s, _, w, cx| {
                            s.ui().compose.update(cx, |f, cx| f.set_value("", w, cx));
                            s.ui().secret.update(cx, |f, cx| f.set_value("", w, cx));
                            s.take_field(w, cx);
                            s.run(Command::Logout, cx)
                        },
                    ))),
            );
        }
        if self.offline {
            body = body.child(p.caption("Offline · Reconnecting to messages…"))
        }
        if self.loading || self.busy && self.page != Page::Overview && self.inbox.me.is_null() {
            body = body.child(p.caption("Loading…"))
        }
        if let Some(error) = self.error {
            body = body.child(
                h_flex().gap_3().child(p.caption(error)).child(
                    p.action("retry", "Retry", false)
                        .on_click(cx.listener(|s, _, _, cx| {
                            if s.data.is_some() && s.page != Page::Overview {
                                if let Some((room, op)) = s.retry.clone()
                                    && room == s.inbox.active
                                {
                                    s.social(op, cx)
                                } else {
                                    s.social(Op::Refresh, cx)
                                }
                            } else {
                                s.run(Command::Restore, cx)
                            }
                        })),
                ),
            )
        }
        if let Some(data) = &self.data {
            if self.page == Page::Overview {
                body = body.child(self.overview(data, narrow, cx))
            } else {
                body = body.child(self.social_page(narrow, cx))
            }
        } else if !self.loading {
            body = if self.qr.email { body.child(self.form(cx)) } else { body.child(self.code_form(cx)) }
        }
        v_flex()
            .size_full()
            .font_family(FONT)
            .text_size(px(15.))
            .bg(p.canvas)
            .text_color(p.ink)
            .when(chrome::shown(w), |root| root.child(chrome::bar(w, p, "Progress Graph", cx.listener(|s, _, w, cx| {
                s.conceal(cx);
                background::inform();
                w.remove_window();
            }))))
            .child(
                h_flex()
                    .flex_shrink_0()
                    .w_full()
                    .justify_center()
                    .py_3()
                    .px_4()
                    .bg(p.paper)
                    .border_b_1()
                    .border_color(p.line)
                    .child(self.header(narrow, cx).max_w(px(1084.))),
            )
            .child(
                div()
                    .id("scroll")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .child(div().flex().justify_center().child(body)),
            )
            .on_mouse_move(cx.listener(|s, _, _, _| {
                s.idle = Duration::ZERO;
                s.announce();
            }))
            .capture_key_down(cx.listener(|s, e: &KeyDownEvent, w, cx| {
                if e.keystroke.key == "tab" {
                    if e.keystroke.modifiers.shift {
                        w.focus_prev(cx);
                    } else {
                        w.focus_next(cx);
                    }
                    cx.stop_propagation();
                } else if e.keystroke.key == "escape" {
                    if s.confirm.is_some() {
                        s.confirm = None;
                    } else if s.menu {
                        s.menu = false;
                        #[cfg(debug_assertions)]
                        background::mark("dismissed");
                    } else if s.gif_search {
                        s.gif_search = false;
                    } else if !s.actions.is_empty() {
                        s.actions.clear();
                    } else if s.log {
                        s.log = false;
                    } else if s.reply.is_some() {
                        s.reply = None;
                    } else if s.edit.is_some() {
                        s.clear_compose(w, cx);
                    } else if matches!(s.page, Page::Details | Page::Devices | Page::Group) {
                        s.nav(Page::Chats, w, cx);
                    } else {
                        return;
                    }
                    cx.stop_propagation();
                    cx.notify();
                }
            }))
            .on_key_down(cx.listener(|s, e: &KeyDownEvent, w, cx| {
                s.idle = Duration::ZERO;
                s.announce();
                if e.keystroke.key == "enter" {
                    if s.data.is_none()
                        && [&s.ui().email, &s.ui().display_name, &s.ui().password]
                            .iter()
                            .any(|field| field.read(cx).focus_handle(cx).is_focused(w))
                    {
                        s.login(w, cx)
                    } else if s.page == Page::Chats
                        && s.gif_search
                        && s.ui().field.read(cx).focus_handle(cx).is_focused(w)
                    {
                        s.social(Op::Gifs(s.ui().field.read(cx).value().to_string()), cx)
                    }
                }
                if e.keystroke.modifiers.control || e.keystroke.modifiers.platform {
                    match e.keystroke.key.as_str() {
                        "1" => s.nav(Page::Overview, w, cx),
                        "2" => s.nav(Page::Chats, w, cx),
                        "3" => s.nav(Page::People, w, cx),
                        "r" => {
                            if s.page == Page::Overview {
                                s.run(Command::Range(s.range), cx)
                            } else {
                                s.social(Op::Refresh, cx)
                            }
                        }
                        _ => {}
                    }
                }
            }))
    }
}
