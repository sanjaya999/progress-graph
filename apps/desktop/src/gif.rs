use regex::Regex;
use std::sync::LazyLock;

// Match core's ASCII word classes, while retaining Unicode in Tenor slugs.
macro_rules! pattern {
    ($name:ident,$expr:literal) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| {
            Regex::new(concat!(r"^https://", $expr, r"(?:\?[A-Za-z0-9_%.&=~-]*)?$")).unwrap()
        });
    };
}
pattern!(
    ANIMATED,
    r"(?-u:(?:(?:i|media\d?)\.giphy\.com|(?:c|media\d?)\.tenor\.com|static\d?\.klipy\.com)/[\w%./=~()+,-]+\.(?:gif|webp))"
);
pattern!(
    FILE,
    r"(?-u:(?:i\.imgur\.com|i\.redd\.it|i\.pinimg\.com|\d{1,3}\.media\.tumblr\.com|upload\.wikimedia\.org)/[\w%./=~()+,-]+\.gif)"
);
pattern!(IMGUR, r"i\.imgur\.com/([A-Za-z0-9]{5,10})\.(?:gifv|mp4)");
pattern!(
    GIPHY,
    r"(?-u:(?:www\.)?giphy\.com/(?:gifs|stickers|clips|embed)/(?:[\w%-]*-)?([A-Za-z0-9]{6,64})/?)"
);
pattern!(
    VIDEO,
    r"(?-u:(?:i|media\d?)\.giphy\.com/(?:media/)?(?:v1\.[\w-]+/)?([A-Za-z0-9]{6,64})(?:/[\w-]+)?\.mp4)"
);
pattern!(
    TENOR,
    r"(?-u:media\d?\.tenor\.com/(?:m/)?([\w-]{6,24})AAA\w{2}/([\w%.~-]+)\.(?:mp4|webm|png))"
);
pattern!(
    VIEW,
    r"(?:www\.)?tenor\.com/(?:[A-Za-z]{2}(?:-[A-Za-z]{2,4})?/)?view/(?:[^\s?#/\u{feff}]*-)?([0-9]{4,24})/?"
);
pattern!(
    SHORT,
    r"(?:www\.)?(tenor\.com/[A-Za-z0-9]{4,20}\.gif|gph\.is/(?:g/|st/|c/)?[A-Za-z0-9]{4,20})/?"
);
fn trimmed(text: &str) -> Option<&str> {
    let s = text.trim_matches(|c: char| c == '\u{feff}' || c.is_whitespace() && c != '\u{85}');
    (s.encode_utf16().count() <= 1000).then_some(s)
}
pub fn link(text: &str) -> Option<String> {
    let s = trimmed(text)?;
    if ANIMATED.is_match(s) || FILE.is_match(s) {
        return Some(s.into());
    }
    if let Some(m) = GIPHY.captures(s).or_else(|| VIDEO.captures(s)) {
        return Some(format!("https://media.giphy.com/media/{}/giphy.gif", &m[1]));
    }
    if let Some(m) = IMGUR.captures(s) {
        return Some(format!("https://i.imgur.com/{}.gif", &m[1]));
    }
    TENOR
        .captures(s)
        .map(|m| format!("https://media.tenor.com/{}AAAAC/{}.gif", &m[1], &m[2]))
}
pub fn page(text: &str) -> Option<String> {
    let s = trimmed(text)?;
    if let Some(m) = VIEW.captures(s) {
        return Some(format!("https://tenor.com/view/{}", &m[1]));
    }
    SHORT.captures(s).map(|m| format!("https://{}", &m[1]))
}
pub fn elsewhere(text: &str) -> Option<&str> {
    static ANY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?i-u:https://[a-z0-9.-]+\.[a-z]{2,})/[^\s#?\u{feff}]*\.(?i-u:gif)(?:\?[^\s#\u{feff}]*)?$").unwrap()
    });
    let s = trimmed(text)?;
    (ANY.is_match(s) && link(s).is_none() && page(s).is_none()).then_some(s)
}
#[test]
fn core_cases() {
    let giphy = "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif";
    for s in [
        "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif",
        "https://i.giphy.com/JIX9t2j0ZTN9S.webp",
        "https://media4.giphy.com/media/v1.Y2lkPTc5MGI3/JIX9t2j0ZTN9S/200w.gif?cid=79&ep=v1_gifs_search&rid=200w.gif&ct=g",
        "https://media.tenor.com/VV3AonXYy7wAAAAC/hello-wave.gif",
        "https://media1.tenor.com/m/VV3AonXYy7wAAAAC/hello%20wave.gif",
        "https://c.tenor.com/VV3AonXYy7wAAAAC/tenor.gif",
        "https://static.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/8nqWzVvAM6d0SzIlv.gif",
        "https://static2.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/91EVwuvo86RQ.webp",
        "https://i.imgur.com/5gc7E.gif",
        "https://i.redd.it/abc123def456.gif",
        "https://i.pinimg.com/originals/0f/6c/3b/0f6c3b0b1d5f8a4a3b9f9e0f3d0f5b8f.gif",
        "https://64.media.tumblr.com/002c3aa60d62/739c20f70fa5e454-15/s540x810/8c1fdeae6e8d.gif",
        "https://upload.wikimedia.org/wikipedia/commons/2/2c/Rotating_earth_(large).gif",
    ] {
        assert!(link(&format!(" {s}\n")).as_deref() == Some(s));
    }
    for s in [
        "https://giphy.com/gifs/cat-typing-JIX9t2j0ZTN9S",
        "https://www.giphy.com/gifs/JIX9t2j0ZTN9S?utm_source=copy",
        "https://giphy.com/embed/JIX9t2j0ZTN9S",
        "https://giphy.com/clips/cat-JIX9t2j0ZTN9S",
        "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.mp4",
        "https://i.giphy.com/JIX9t2j0ZTN9S.mp4",
        "https://media2.giphy.com/media/v1.Y2lkPTc5MGI3/JIX9t2j0ZTN9S/giphy-loop.mp4?cid=79",
    ] {
        assert!(link(s).as_deref() == Some(giphy));
    }
    for s in [
        "",
        "hello",
        "look https://i.giphy.com/JIX9t2j0ZTN9S.gif",
        "https://i.giphy.com/JIX9t2j0ZTN9S.gif haha",
        "http://i.giphy.com/JIX9t2j0ZTN9S.gif",
        "https://example.com/a.gif",
        "https://giphy.com.example.com/media/a.gif",
        "https://i.giphy.com@example.com/a.gif",
        "https://example.com/?https://i.giphy.com/a.gif",
        "https://i.giphy.com:8443/a.gif",
        "https://xgiphy.com/a.gif",
        "https://media.giphy.com\\@example.com/a.gif",
        "https://klipy.com/gifs/hello-1",
        "https://static.klipy.com.example.com/a.gif",
        "https://static2.klipy.com/ii/a/b/c.mp4",
        "https://xstatic.klipy.com/a.gif",
        "https://i.imgur.com/5gc7E.png",
        "https://imgur.com/5gc7E",
        "https://a.media.tumblr.com/a.gif",
        "https://i.redd.it.example.com/a.gif",
    ] {
        assert!(link(s).is_none());
    }
    for s in [
        "https://tenor.com/view/hello-you-there-gif-2071601017406156725",
        "https://tenor.com/en-GB/view/hello-gif-2071601017406156725?utm_source=x",
        "https://www.tenor.com/view/2071601017406156725",
    ] {
        assert!(page(s).as_deref() == Some("https://tenor.com/view/2071601017406156725"));
    }
    for s in [
        "hello",
        "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif",
        "https://tenor.com/",
        "https://tenor.com/search/hi-gifs",
        "https://tenor.com.example.com/view/a-1234",
        "https://tenor.com@example.com/abcd.gif",
        "https://gph.is/../a",
        "http://gph.is/1LjlEFE",
        "see https://gph.is/1LjlEFE",
    ] {
        assert!(page(s).is_none());
    }
    for s in [
        "https://example.com/a/b.gif",
        "https://cdn.discordapp.com/attachments/1/2/cat.gif?ex=1&hm=2",
    ] {
        assert!(elsewhere(s) == Some(s));
    }
    for s in [
        "hi",
        "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif",
        "https://tenor.com/cDb7lM5k2q9.gif",
        "https://example.com/a.png",
        "http://example.com/a.gif",
        "https://localhost/a.gif",
        "https://u:p@example.com/a.gif",
        "https://example.com/a.gif ok",
    ] {
        assert!(elsewhere(s).is_none());
    }
    assert_eq!(
        link("https://media.tenor.com/HL_OJkbU77UAAAPo/hello-you-there.mp4").as_deref(),
        Some("https://media.tenor.com/HL_OJkbU77UAAAAC/hello-you-there.gif")
    );
    assert_eq!(
        link("https://i.imgur.com/5gc7E.gifv").as_deref(),
        Some("https://i.imgur.com/5gc7E.gif")
    );
    for url in [
        "https://tenor.com/cDb7lM5k2q9.gif",
        "https://gph.is/1LjlEFE",
    ] {
        assert_eq!(page(url).as_deref(), Some(url));
    }
    assert!(link(&format!("https://i.giphy.com/{}.gif", "a".repeat(1000))).is_none());
    let start = std::time::Instant::now();
    for (prefix, unit, n, end) in [
        ("giphy.com/gifs/", "a-", 480, "!"),
        ("i.giphy.com/", ".gif", 240, "!"),
        ("tenor.com/view/", "1-", 480, "!"),
        ("media.tenor.com/", "AAAAA", 190, "!"),
        ("", "a.", 480, "!"),
        ("a.com/", ".gif?", 190, " !"),
    ] {
        let s = format!("https://{prefix}{}{end}", unit.repeat(n));
        let _ = (link(&s), page(&s), elsewhere(&s));
    }
    assert!(start.elapsed().as_millis() < 50);
}
