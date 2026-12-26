import { describe, expect, it } from 'vitest';
import {
  addRecentEmoji, emojiCategories, emojiOnly, emojiRowAt, emojiRows, findEmoji, insertEmoji, parseRecentEmoji, parseSkinTone,
  QUICK_REACTIONS, RECENT_EMOJI_MAX, replaceShortcodes, searchEmoji, shortcodeAt, SKIN_TONES, withSkinTone,
} from '../social';

const all = emojiCategories().flatMap((category) => category.emoji);
const names = (query: string, limit?: number) => searchEmoji(query, limit).map((entry) => entry.name);

describe('emoji table', () => {
  it('holds every category and every emoji once', () => {
    expect(emojiCategories().map((category) => category.id)).toEqual([
      'smileys', 'people', 'nature', 'food', 'travel', 'activities', 'objects', 'symbols', 'flags',
    ]);
    // Emoji 18 lists 1,923 fully-qualified emoji before skin tones.
    expect(all).toHaveLength(1923);
    expect(new Set(all.map((entry) => entry.char)).size).toBe(all.length);
  });

  it('never gives two emoji the same shortcode', () => {
    const codes = all.flatMap((entry) => [entry.name, ...entry.aliases]);
    expect(codes.filter((code, index) => codes.indexOf(code) !== index)).toEqual([]);
    expect(codes.filter((code) => !/^[a-z0-9_+-]+$/.test(code))).toEqual([]);
  });

  it('uses the names people type', () => {
    const expected = {
      '🔥': 'fire', '😭': 'sob', '😂': 'joy', '👍': 'thumbsup', '❤️': 'heart', '💀': 'skull', '🙏': 'pray', '🎉': 'tada', '💯': '100', '🇳🇵': 'flag_np',
    };
    for (const [char, name] of Object.entries(expected)) expect(findEmoji(char)?.name).toBe(name);
  });

  it('marks what takes a skin tone and what older phones lack', () => {
    expect(findEmoji('👍')).toMatchObject({ tones: true, version: 0, category: 'people' });
    expect(findEmoji('🔥')?.tones).toBe(false);
    expect(findEmoji('👨‍👩‍👧')?.tones).toBe(false);
    expect(findEmoji('🍋‍🟩')?.version).toBe(15.1);
  });

  it('offers six quick reactions it knows', () => {
    expect(new Set(QUICK_REACTIONS).size).toBe(6);
    expect(QUICK_REACTIONS.every((emoji) => findEmoji(emoji)?.char === emoji)).toBe(true);
  });
});

describe('search', () => {
  it('ranks an exact shortcode, then a prefix, then a word', () => {
    const found = names('fire', 40);
    expect(found[0]).toBe('fire');
    expect(found.indexOf('fire_engine')).toBeLessThan(found.indexOf('heart_on_fire'));
    expect(names('heart')[0]).toBe('heart');
    expect(names('cat')[0]).toBe('cat');
  });

  it('finds aliases, words and several words at once', () => {
    expect(names('+1')[0]).toBe('thumbsup');
    expect(names('nepal')).toEqual(['flag_np']);
    expect(names('lmao')).toContain('joy');
    expect(names('red heart')[0]).toBe('heart');
    expect(names(':FIR')[0]).toBe('fire');
  });

  it('puts common emoji first among equal matches', () => {
    expect(names('he')[0]).toBe('heart');
    expect(names('jo')[0]).toBe('joy');
  });

  it('respects the limit and finds nothing for nothing', () => {
    expect(searchEmoji('s', 5)).toHaveLength(5);
    expect(searchEmoji('  ')).toEqual([]);
    expect(searchEmoji(':')).toEqual([]);
    expect(searchEmoji('zzzq')).toEqual([]);
  });
});

describe('replaceShortcodes', () => {
  it.each([
    [':fire:', '🔥'],
    ['so :fire::joy: :FIRE:', 'so 🔥😂 🔥'],
    ['nice:fire:one', 'nice🔥one'],
    [':+1: :flag_np: :100:', '👍 🇳🇵 💯'],
    [':nope:fire:', ':nope🔥'],
    [':nope::fire:', ':nope:🔥'],
  ])('%s', (text, expected) => expect(replaceShortcodes(text)).toBe(expected));

  it.each([
    'no colons', ':nope:', ':)', '10:30:45', 'at 6:30: go', '1:100:2', 'a:b:c', 'std::cat::x', '`:fire:`', '```\n:fire:\n```',
    'https://a.com/:fire:/x', 'www.a.com/:fire:',
  ])('leaves %s alone', (text) => expect(replaceShortcodes(text)).toBe(text));

  it('converts around code and links', () => {
    expect(replaceShortcodes(':fire: `:fire:` https://a.com/:fire: :fire:')).toBe('🔥 `:fire:` https://a.com/:fire: 🔥');
  });

  it('applies a skin tone where one fits', () => {
    expect(replaceShortcodes(':thumbsup: :fire:', 5)).toBe('👍🏿 🔥');
  });
});

describe('shortcodeAt', () => {
  const at = (text: string) => shortcodeAt(text, text.length);

  it('finds the shortcode being typed', () => {
    expect(at(':fir')).toEqual({ query: 'fir', start: 0, end: 4 });
    expect(at('hi :Fir')).toEqual({ query: 'fir', start: 3, end: 7 });
    expect(at('🔥:fi')).toEqual({ query: 'fi', start: 2, end: 5 });
    expect(at(':fire::jo')).toEqual({ query: 'jo', start: 6, end: 9 });
    expect(shortcodeAt(':fire and more', 3)).toEqual({ query: 'fi', start: 0, end: 3 });
  });

  it.each(['fir', ':', ':D', ':fire:', ':fir ', '10:30', '10:30:45', 'a:fir', 'std::cat', 'https://a.com/:fir', '`:fir', '```\n:fir'])(
    'stays quiet for %s',
    (text) => expect(at(text)).toBeNull(),
  );

  it('opens again after closed code', () => {
    expect(at('`a` :fir')?.query).toBe('fir');
    expect(at('```\na\n```\n:fir')?.query).toBe('fir');
  });

  it('inserts over the typed shortcode or at the caret', () => {
    expect(insertEmoji('hi :fir!', 7, '🔥')).toEqual({ text: 'hi 🔥!', caret: 5 });
    expect(insertEmoji('hi !', 3, '🔥')).toEqual({ text: 'hi 🔥!', caret: 5 });
  });
});

describe('emojiOnly', () => {
  it.each([
    ['🔥', 1],
    [' 🔥🔥 😂\n', 3],
    ['👨‍👩‍👧', 1],
    ['🧑‍🧑‍🧒‍🧒', 1],
    ['👍🏽', 1],
    ['🕵🏽‍♂️', 1],
    ['👩🏽‍🦰', 1],
    // Two tones in one emoji.
    ['👨🏻‍🤝‍👨🏿', 1],
    ['🫱🏻‍🫲🏿', 1],
    ['🇳🇵', 1],
    ['🇳🇵🇺🇸', 2],
    ['🏴󠁧󠁢󠁥󠁮󠁧󠁿', 1],
    ['#️⃣', 1],
    ['1️⃣2️⃣', 2],
    ['❤️', 1],
    ['©️', 1],
    // Some keyboards leave the selector out inside a joined emoji.
    ['❤‍🔥', 1],
  ])('counts %s as %i', (text, count) => expect(emojiOnly(text)).toBe(count));

  it.each([
    '', '  ', 'hi 🔥', '🔥!', '1', '12', '#', '©', '❤', '☎', '❤\uFE0E', '🇳', '🏻', '🔥\u200D', '\uFE0F', 'नमस्ते',
  ])('is 0 for %j', (text) => expect(emojiOnly(text)).toBe(0));

  it('stops at 27', () => {
    expect(emojiOnly('🔥'.repeat(27))).toBe(27);
    expect(emojiOnly('🔥'.repeat(28))).toBe(0);
    expect(emojiOnly('👩🏽‍❤️‍💋‍👨🏽'.repeat(27))).toBe(27);
  });
});

describe('withSkinTone', () => {
  it.each([
    ['👍', 3, '👍🏽'],
    ['👍🏿', 1, '👍🏻'],
    ['👍🏿', 0, '👍'],
    ['✌️', 2, '✌🏼'],
    ['🕵️‍♂️', 5, '🕵🏿‍♂️'],
    ['👩‍❤️‍👨', 4, '👩🏾‍❤️‍👨🏾'],
    ['🧑‍🤝‍🧑', 1, '🧑🏻‍🤝‍🧑🏻'],
    ['🏃‍♀️‍➡️', 3, '🏃🏽‍♀️‍➡️'],
    ['🔥', 3, '🔥'],
    ['👨‍👩‍👧', 3, '👨‍👩‍👧'],
    ['hi', 3, 'hi'],
  ] as const)('%s with tone %i', (emoji, tone, expected) => expect(withSkinTone(emoji, tone)).toBe(expected));

  it('gives every emoji in every tone one drawing and a way back', () => {
    for (const entry of all) {
      for (const tone of SKIN_TONES) {
        const toned = withSkinTone(entry.char, tone);
        expect([entry.name, tone, emojiOnly(toned), withSkinTone(toned, 0)]).toEqual([entry.name, tone, 1, entry.char]);
      }
    }
  });
});

describe('recents', () => {
  it('moves a repeat to the front and drops its tone', () => {
    expect(addRecentEmoji(['🔥', '👍'], '👍🏽')).toEqual(['👍', '🔥']);
    const many = all.slice(0, 60).reduce<string[]>((recents, entry) => addRecentEmoji(recents, entry.char), []);
    expect(many).toHaveLength(RECENT_EMOJI_MAX);
    expect(many[0]).toBe(all[59].char);
  });

  it('reads back only what it knows', () => {
    expect(parseRecentEmoji(['🔥', 'x', 4, null])).toEqual(['🔥']);
    expect(parseRecentEmoji('🔥')).toEqual([]);
    expect(parseSkinTone(4)).toBe(4);
    expect(parseSkinTone('4')).toBe(0);
    expect(parseSkinTone(9)).toBe(0);
  });
});

describe('picker rows', () => {
  const sections = [
    { id: 'recent', label: 'Recent', emoji: [] },
    { id: 'a', label: 'A', emoji: all.slice(0, 10) },
    { id: 'b', label: 'B', emoji: all.slice(10, 12) },
  ];
  const rows = emojiRows(sections, 8, { title: 30, cell: 40 });

  it('skips empty sections and places every row', () => {
    expect(rows.map((row) => [row.key, row.title, row.emoji.length, row.top])).toEqual([
      ['a', 'A', 0, 0], ['a:0', null, 8, 30], ['a:8', null, 2, 70], ['b', 'B', 0, 110], ['b:0', null, 2, 140],
    ]);
    expect(emojiRows([{ id: 'found', label: '', emoji: all.slice(0, 3) }], 8, { title: 30, cell: 40 })).toHaveLength(1);
  });

  it('finds the row at an offset', () => {
    expect([-5, 0, 29, 30, 69, 110, 9999].map((offset) => emojiRowAt(rows, offset))).toEqual([0, 0, 0, 1, 1, 3, 4]);
  });
});
