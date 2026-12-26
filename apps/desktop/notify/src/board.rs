use std::collections::HashMap;

/// Something that waits for the person, such as a chat with unread messages.
pub struct Item {
    pub tag: String,
    pub title: String,
    pub body: String,
    /// Grows when something new happens under the same tag.
    pub mark: u64,
}

/// Remembers what was waiting, to tell what is new and what has been dealt with.
#[derive(Default)]
pub struct Board {
    waiting: Option<HashMap<String, u64>>,
}
impl Board {
    /// What to show and which tags to take away. The first list is old news and shows nothing.
    /// `looking` is the tag the person has open in front of them.
    pub fn update<'a>(&mut self, items: &'a [Item], looking: Option<&str>) -> (Vec<&'a Item>, Vec<String>) {
        let now = items.iter().map(|i| (i.tag.clone(), i.mark)).collect::<HashMap<_, _>>();
        let Some(before) = self.waiting.replace(now) else {
            return (vec![], vec![]);
        };
        let open = |tag: &str| looking == Some(tag);
        let new = items
            .iter()
            .filter(|i| !open(&i.tag) && before.get(&i.tag).is_none_or(|mark| *mark < i.mark))
            .collect();
        let done = before
            .into_keys()
            .filter(|tag| open(tag) || items.iter().all(|i| i.tag != *tag))
            .collect();
        (new, done)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn item(tag: &str, mark: u64) -> Item {
        Item { tag: tag.into(), title: tag.into(), body: String::new(), mark }
    }
    fn tags(result: (Vec<&Item>, Vec<String>)) -> (Vec<String>, Vec<String>) {
        (result.0.iter().map(|i| i.tag.clone()).collect(), result.1)
    }
    fn names(names: &[&str]) -> Vec<String> {
        names.iter().map(|n| n.to_string()).collect()
    }

    #[test]
    fn shows_what_is_new_and_clears_what_is_done() {
        let mut board = Board::default();
        assert_eq!(tags(board.update(&[item("a", 3)], None)), (vec![], vec![]), "waiting before the start");
        assert_eq!(tags(board.update(&[item("a", 3)], None)), (vec![], vec![]), "nothing happened");
        assert_eq!(tags(board.update(&[item("a", 4), item("b", 1)], None)), (names(&["a", "b"]), vec![]));
        assert_eq!(tags(board.update(&[item("b", 1)], None)), (vec![], names(&["a"])), "read somewhere");
        assert_eq!(tags(board.update(&[item("a", 5), item("b", 1)], None)), (names(&["a"]), vec![]));
    }

    #[test]
    fn the_open_chat_stays_quiet() {
        let mut board = Board::default();
        board.update(&[], None);
        assert_eq!(tags(board.update(&[item("a", 1)], Some("a"))), (vec![], vec![]));
        assert_eq!(tags(board.update(&[item("a", 1)], None)), (vec![], vec![]), "already seen it arrive");
        assert_eq!(tags(board.update(&[item("a", 1)], Some("a"))), (vec![], names(&["a"])));
    }
}
