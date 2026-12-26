use regex::Regex;
use std::sync::LazyLock;
pub fn link(text: &str) -> Option<String> {
    static FILE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?-u)^https://(?:(?:i|media\d?)\.giphy\.com|(?:c|media\d?)\.tenor\.com|static\d?\.klipy\.com)/[\w%./=~-]+\.(?:gif|webp)(?:\?[\w%.&=~-]*)?$").unwrap()
    });
    static PAGE: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?-u)^https://(?:www\.)?giphy\.com/(?:gifs|stickers)/(?:[\w%-]*-)?([A-Za-z0-9]{6,64})/?(?:\?[\w%.&=~-]*)?$").unwrap()
    });
    let s = text.trim_matches(|c: char| c == '\u{feff}' || c.is_whitespace() && c != '\u{85}');
    if s.len() > 1000 {
        return None;
    }
    if FILE.is_match(s) {
        return Some(s.to_owned());
    }
    PAGE.captures(s)
        .map(|m| format!("https://media.giphy.com/media/{}/giphy.gif", &m[1]))
}
#[test]
fn whole_message_only() {
    for url in [
        "https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif",
        "https://i.giphy.com/JIX9t2j0ZTN9S.webp",
        "https://media4.giphy.com/media/v1.Y2lkPTc5MGI3/JIX9t2j0ZTN9S/200w.gif?cid=79&ep=v1_gifs_search&rid=200w.gif&ct=g",
        "https://media.tenor.com/VV3AonXYy7wAAAAC/hello-wave.gif",
        "https://media1.tenor.com/m/VV3AonXYy7wAAAAC/hello%20wave.gif",
        "https://c.tenor.com/VV3AonXYy7wAAAAC/tenor.gif",
        "https://static2.klipy.com/ii/4493325008d34b7bf8cd6813cd5c1619/c4/95/8nqWzVvAM6d0SzIlv.gif",
    ] {
        assert_eq!(link(&format!(" {url}\n")).as_deref(), Some(url));
    }
    for url in [
        "https://giphy.com/gifs/cat-typing-JIX9t2j0ZTN9S",
        "https://www.giphy.com/gifs/JIX9t2j0ZTN9S?utm_source=copy",
    ] {
        assert_eq!(
            link(url).as_deref(),
            Some("https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif")
        );
    }
    for text in [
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
        "https://media.giphy.com/media/a/giphy.mp4",
        "https://tenor.com/view/hello-gif-123",
        "https://klipy.com/gifs/hello-1",
        "https://static.klipy.com.example.com/a.gif",
    ] {
        assert!(link(text).is_none());
    }
    assert!(link(&format!("https://i.giphy.com/{}.gif", "a".repeat(1000))).is_none());
    let start = std::time::Instant::now();
    assert!(link(&format!("https://giphy.com/gifs/{}!", "a-".repeat(480))).is_none());
    assert!(link(&format!("https://i.giphy.com/{}!", ".gif".repeat(240))).is_none());
    assert!(start.elapsed().as_millis() < 50);
}
