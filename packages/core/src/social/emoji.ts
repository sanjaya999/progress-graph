/**
 * Emoji for chat: shortcodes, search, skin tones and the picker's layout. Pure, and without
 * `Intl.Segmenter` or `\p{Emoji}`, which Hermes lacks. The table is parsed on first use.
 */
import { EMOJI_DATA } from './emoji-data';

export type EmojiCategoryId =
  | 'smileys' | 'people' | 'nature' | 'food' | 'travel' | 'activities' | 'objects' | 'symbols' | 'flags';

/** 0 is the plain yellow emoji; 1 is the lightest skin and 5 the darkest. */
export type SkinTone = 0 | 1 | 2 | 3 | 4 | 5;
export const SKIN_TONES: readonly SkinTone[] = [0, 1, 2, 3, 4, 5];
export const SKIN_TONE_LABELS: Record<SkinTone, string> = {
  0: 'Default', 1: 'Light', 2: 'Medium light', 3: 'Medium', 4: 'Medium dark', 5: 'Dark',
};

export interface Emoji {
  char: string;
  /** The main shortcode, without colons. */
  name: string;
  aliases: readonly string[];
  /** Lowercase, including the parts of every shortcode. */
  words: readonly string[];
  category: EmojiCategoryId;
  /** The Emoji version that added it, or 0 when it is older than 12 and every phone draws it. */
  version: number;
  tones: boolean;
}

export interface EmojiCategory {
  id: EmojiCategoryId;
  label: string;
  emoji: readonly Emoji[];
}

export const QUICK_REACTIONS: readonly string[] = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** A longer message draws its emoji at text size. */
export const EMOJI_ONLY_MAX = 27;
/** Letters needed after the colon before suggestions open, so `:D` and `:p` stay quiet. */
const SUGGEST_FROM = 2;
export const RECENT_EMOJI_MAX = 24;

const LABELS: Record<EmojiCategoryId, string> = {
  smileys: 'Smileys',
  people: 'People',
  nature: 'Nature',
  food: 'Food',
  travel: 'Travel',
  activities: 'Activities',
  objects: 'Objects',
  symbols: 'Symbols',
  flags: 'Flags',
};

/** First among equal matches, so `:he` offers ❤️ before 🙉. */
const POPULAR =
  'joy sob heart fire thumbsup rofl pray heart_eyes smile skull eyes tada 100 blush thinking clap muscle ok_hand wave '
  + 'sunglasses weary cry broken_heart rage partying_face rocket star sparkles white_check_mark x warning thumbsdown';

const VS16 = 0xfe0f;
const ZWJ = 0x200d;
const KEYCAP = 0x20e3;

const isTone = (point: number) => point >= 0x1f3fb && point <= 0x1f3ff;
const isRegional = (point: number) => point >= 0x1f1e6 && point <= 0x1f1ff;
const isTag = (point: number) => point >= 0xe0020 && point <= 0xe007f;
const isKeycapBase = (point: number) => (point >= 0x30 && point <= 0x39) || point === 0x23 || point === 0x2a;
const isPerson = (point: number) => point === 0x1f468 || point === 0x1f469 || point === 0x1f9d1;

const pointsOf = (text: string) => Array.from(text, (char) => char.codePointAt(0) ?? 0);

/** Without skin tones and presentation selectors: one key for every way of writing an emoji. */
const bare = (emoji: string) => emoji.replace(/\ufe0f|\ud83c[\udffb-\udfff]/g, '');

interface EmojiTable {
  categories: readonly EmojiCategory[];
  all: readonly Emoji[];
  byCode: ReadonlyMap<string, Emoji>;
  byChar: ReadonlyMap<string, Emoji>;
  popularity: ReadonlyMap<string, number>;
}

let cached: EmojiTable | null = null;

function table(): EmojiTable {
  if (cached) return cached;
  const all: Emoji[] = [];
  const byCode = new Map<string, Emoji>();
  const byChar = new Map<string, Emoji>();
  const categories = EMOJI_DATA.map(([id, chars, text]): EmojiCategory => {
    const lines = text.split('\n');
    const emoji = chars.split(' ').map((char, index): Emoji => {
      const [codes, words = '', support = ''] = lines[index].split('|');
      const [name, ...aliases] = codes.split(' ');
      const tones = support.startsWith('*');
      const parts = codes.split(/[ _]/);
      return {
        char,
        name,
        aliases,
        words: words ? parts.concat(words.split(' ')) : parts,
        category: id,
        version: Number(tones ? support.slice(1) : support),
        tones,
      };
    });
    for (const entry of emoji) {
      all.push(entry);
      byCode.set(entry.name, entry);
      for (const alias of entry.aliases) byCode.set(alias, entry);
      byChar.set(bare(entry.char), entry);
    }
    return { id, label: LABELS[id], emoji };
  });
  const popularity = new Map(POPULAR.split(' ').map((name, index) => [name, index]));
  cached = { categories, all, byCode, byChar, popularity };
  return cached;
}

/** Every category in picker order. */
export function emojiCategories(): readonly EmojiCategory[] {
  return table().categories;
}

/** The entry for an emoji in any skin tone. */
export function findEmoji(emoji: string): Emoji | undefined {
  return table().byChar.get(bare(emoji));
}

// ------------------------------------------------------------------ Skin tones

/** Everyone in the emoji gets the same tone. An emoji that takes none comes back plain. */
export function withSkinTone(emoji: string, tone: SkinTone): string {
  const entry = findEmoji(emoji);
  if (!entry) return emoji;
  if (tone === 0 || !entry.tones) return entry.char;
  return pointsOf(entry.char)
    .flatMap((point, index) => {
      if (index === 0 || isPerson(point)) return [point, 0x1f3fa + tone];
      // A tone already asks for the colour form, so it replaces the selector after the first symbol.
      return point === VS16 && index === 1 ? [] : [point];
    })
    .map((point) => String.fromCodePoint(point))
    .join('');
}

// ------------------------------------------------------------------ Search

/** Lower is better; null is no match. */
function rank(entry: Emoji, code: string, tokens: readonly string[]): number | null {
  if (entry.name === code) return 0;
  if (entry.aliases.includes(code)) return 1;
  if (entry.name.startsWith(code)) return 2;
  if (entry.aliases.some((alias) => alias.startsWith(code))) return 3;
  if (tokens.length === 0) return null;
  let whole = true;
  for (const token of tokens) {
    if (entry.words.includes(token)) continue;
    if (!entry.words.some((word) => word.startsWith(token))) return null;
    whole = false;
  }
  return whole ? 4 : 5;
}

/** Exact shortcodes, then shortcodes that start with the query, then words; common emoji first. */
export function searchEmoji(query: string, limit = 24): Emoji[] {
  const text = query.toLowerCase().replace(/:/g, ' ').trim();
  if (!text) return [];
  const { all, popularity } = table();
  const code = text.replace(/\s+/g, '_');
  const tokens = text.split(/[\s_]+/).filter(Boolean);
  const ranks: Emoji[][] = [[], [], [], [], [], []];
  for (const entry of all) {
    const place = rank(entry, code, tokens);
    if (place !== null) ranks[place].push(entry);
  }
  const popular = (entry: Emoji) => popularity.get(entry.name) ?? popularity.size;
  return ranks.flatMap((entries) => entries.sort((a, b) => popular(a) - popular(b))).slice(0, limit);
}

// ------------------------------------------------------------------ Shortcodes

/** Code and links pass through untouched; the last branch is a shortcode. */
const SHORTCODE_OR_SKIP =
  /```[\s\S]*?```|`[^`\n]+`|\b[a-z][a-z0-9+.-]{0,20}:\/\/\S+|\bwww\.\S+|:([a-z0-9_+-]+):/gi;

/** Turns `:fire:` into 🔥. Unknown codes, times, links and code stay as written. */
export function replaceShortcodes(text: string, tone: SkinTone = 0): string {
  if (!text.includes(':')) return text;
  const pattern = new RegExp(SHORTCODE_OR_SKIP);
  let out = '';
  /** Everything before this is already in `out`. */
  let copied = 0;
  /** Just past the last colon that closed something, so `::` there is two codes side by side. */
  let closed = -1;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    const code = match[1]?.toLowerCase();
    if (code === undefined) continue;
    const start = match.index;
    const end = pattern.lastIndex;
    const before = text.charAt(start - 1);
    // `std::cat::x` is a scope; `1:100:2` and `a:b:c` are ratios, not 💯 and 🅱️.
    const scope = before === ':' && closed !== start;
    const ratio = (code.length < 3 || /^\d+$/.test(code)) && /[a-z0-9]/i.test(before + text.charAt(end));
    const entry = scope || ratio ? undefined : table().byCode.get(code);
    if (entry) {
      out += text.slice(copied, start) + (tone ? withSkinTone(entry.char, tone) : entry.char);
      copied = end;
      closed = end;
    } else if (text.charAt(end) === ':') {
      closed = end;
    } else {
      // The closing colon may open the next code: `:nope:fire:`.
      pattern.lastIndex = end - 1;
    }
  }
  return out + text.slice(copied);
}

export interface ShortcodeRange {
  /** What follows the colon, in lowercase. */
  query: string;
  /** The colon. */
  start: number;
  /** The caret. */
  end: number;
}

/** The unfinished shortcode the caret is in, such as `:fir`, or null. */
export function shortcodeAt(text: string, caret: number): ShortcodeRange | null {
  const before = text.slice(0, caret);
  const match = /(?:^|[^a-z0-9:]|:[a-z0-9_+-]+:):([a-z0-9_+-]+)$/i.exec(before.slice(-120));
  if (!match || match[1].length < SUGGEST_FROM) return null;
  const word = /\S*$/.exec(before)?.[0] ?? '';
  if (word.includes('://') || word.startsWith('www.')) return null;
  // An odd number of fences or backticks leaves the caret inside code.
  if (before.split('```').length % 2 === 0) return null;
  const line = before.slice(before.lastIndexOf('\n') + 1).replace(/```/g, '');
  if (line.split('`').length % 2 === 0) return null;
  return { query: match[1].toLowerCase(), start: caret - match[1].length - 1, end: caret };
}

/** Puts an emoji at the caret, in place of the shortcode being typed there. */
export function insertEmoji(text: string, caret: number, emoji: string): { text: string; caret: number } {
  const start = shortcodeAt(text, caret)?.start ?? caret;
  return { text: text.slice(0, start) + emoji + text.slice(caret), caret: start + emoji.length };
}

// ------------------------------------------------------------------ Emoji-only messages

/** The length of the emoji that starts at `from`, or 0 when plain text does. */
function emojiLength(text: string, from: number): number {
  const { byChar } = table();
  const at = (index: number) => text.codePointAt(index) ?? 0;
  const width = (point: number) => (point > 0xffff ? 2 : 1);

  if (isRegional(at(from))) return byChar.has(text.slice(from, from + 4)) ? 4 : 0;
  if (isKeycapBase(at(from))) {
    const end = at(from + 1) === VS16 ? from + 2 : from + 1;
    return at(end) === KEYCAP ? end + 1 - from : 0;
  }

  let end = from;
  let parts = 0;
  let known = true;
  /** Symbols such as © and ❤ are text until a selector or a skin tone says otherwise. */
  let asText = false;
  for (;;) {
    const start = end;
    end += width(at(end));
    const plain = end;
    if (at(end) === VS16) end += 1;
    if (isTone(at(end))) end += 2;
    const styled = end > plain;
    while (isTag(at(end))) end += 2;
    const entry = byChar.get(bare(text.slice(start, end)));
    parts += 1;
    known = known && Boolean(entry);
    asText = !styled && Boolean(entry) && entry?.char.charCodeAt(plain - start) === VS16;
    if (at(end) !== ZWJ) break;
    end += 1;
  }
  if (parts === 1) return known && !asText ? end - from : 0;
  // Two people in different tones are not listed whole, but each of them is.
  return known || byChar.has(bare(text.slice(from, end))) ? end - from : 0;
}

/** How many emoji a message holds when it holds nothing else and at most 27 of them; otherwise 0. */
export function emojiOnly(text: string): number {
  // Every emoji has a character past Latin; 40 units is longer than any one of them.
  if (text.length > EMOJI_ONLY_MAX * 40 || !/[\u00a9-\uffff]/.test(text)) return 0;
  let count = 0;
  let index = 0;
  while (index < text.length) {
    if (/\s/.test(text.charAt(index))) {
      index += 1;
      continue;
    }
    const length = emojiLength(text, index);
    if (!length || count === EMOJI_ONLY_MAX) return 0;
    count += 1;
    index += length;
  }
  return count;
}

// ------------------------------------------------------------------ Recents

/** The picked emoji goes first, once, without its tone: the current tone is applied when drawn. */
export function addRecentEmoji(recents: readonly string[], emoji: string): string[] {
  const plain = withSkinTone(emoji, 0);
  return [plain, ...recents.filter((other) => other !== plain)].slice(0, RECENT_EMOJI_MAX);
}

/** Recents as stored on the device, dropping anything this version does not know. */
export function parseRecentEmoji(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && findEmoji(item) !== undefined).slice(0, RECENT_EMOJI_MAX);
}

export function parseSkinTone(raw: unknown): SkinTone {
  return SKIN_TONES.find((tone) => tone === raw) ?? 0;
}

// ------------------------------------------------------------------ Picker layout

export interface EmojiSection {
  id: string;
  label: string;
  emoji: readonly Emoji[];
}

export interface EmojiRow {
  key: string;
  section: string;
  /** Set on a section's title row, which has no emoji. */
  title: string | null;
  emoji: readonly Emoji[];
  top: number;
  height: number;
}

/** Titles and rows of `columns` emoji, each with its place, so a list can jump and draw only what shows. */
export function emojiRows(
  sections: readonly EmojiSection[],
  columns: number,
  size: { title: number; cell: number },
): EmojiRow[] {
  const rows: EmojiRow[] = [];
  let top = 0;
  const push = (row: Omit<EmojiRow, 'top'>) => {
    rows.push({ ...row, top });
    top += row.height;
  };
  for (const { id, label, emoji } of sections) {
    if (emoji.length === 0) continue;
    if (label) push({ key: id, section: id, title: label, emoji: [], height: size.title });
    for (let start = 0; start < emoji.length; start += columns) {
      push({ key: `${id}:${start}`, section: id, title: null, emoji: emoji.slice(start, start + columns), height: size.cell });
    }
  }
  return rows;
}

/** The index of the row at `offset`, clamped to the list. */
export function emojiRowAt(rows: readonly EmojiRow[], offset: number): number {
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (rows[middle].top <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}
