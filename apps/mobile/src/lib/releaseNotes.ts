/** GitHub Release markdown → plain structured notes for the native What's New sheet. Pure, no React. */

export interface ReleaseNote {
  title: string;
  detail?: string;
}

export interface ReleaseNotes {
  features: ReleaseNote[];
  fixes: ReleaseNote[];
  other: ReleaseNote[];
}

type SectionKey = keyof ReleaseNotes;

const SECTION_BY_HEADING: Record<string, SectionKey> = {
  added: 'features',
  features: 'features',
  'new features': 'features',
  new: 'features',
  "what's new": 'features',
  fixed: 'fixes',
  fixes: 'fixes',
  'bug fixes': 'fixes',
  bugfixes: 'fixes',
};

const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
/** A leading bold run used as the item's title: `**Title**: detail`, `**Title:** detail`, `__Title__ — detail`. */
const BOLD_LEAD = /^(\*\*|__)(.+?)\1\s*(?:[:–—-]\s*)?(.*)$/;
/** GitHub's generated "… by @user in https://github.com/…/pull/1". */
const GITHUB_ATTRIBUTION = /\s+by @[\w-]+(?:\[bot\])? in https?:\/\/\S+\s*$/;
const CONVENTIONAL_COMMIT = /^(feat|fix|perf|refactor|chore|docs|style|test|build|ci|revert)(?:\([^)]*\))?!?:\s+/i;
const COMMIT_SECTION: Record<string, SectionKey> = { feat: 'features', fix: 'fixes' };
const FULL_CHANGELOG = /^\W*full changelog\W*:/i;

const ESCAPE_BASE = 0xe000;

/** Removes inline markdown so no `**`, backticks, or link syntax reaches the UI. */
export function stripInlineMarkdown(text: string): string {
  return text
    // Park escaped characters in the private-use range so emphasis rules skip them.
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, (_, char: string) => String.fromCharCode(ESCAPE_BASE + char.charCodeAt(0)))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/`+([^`]+?)`+/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/(^|[^\w*])\*(?!\s)([^*]+?)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_(?!\s)([^_]+?)_(?!\w)/g, '$1$2')
    .replace(/[\uE000-\uE07F]/g, (char) => String.fromCharCode(char.charCodeAt(0) - ESCAPE_BASE))
    .replace(/\s+/g, ' ')
    .trim();
}

function toNote(raw: string): ReleaseNote | null {
  const text = raw.replace(GITHUB_ATTRIBUTION, '').trim();
  if (!text || FULL_CHANGELOG.test(text)) return null;
  const bold = BOLD_LEAD.exec(text);
  const title = stripInlineMarkdown(bold ? bold[2] : text).replace(/\s*:$/, '');
  const detail = bold ? stripInlineMarkdown(bold[3]) : '';
  if (!title) return detail ? { title: detail } : null;
  return /\w/.test(detail) ? { title, detail } : { title };
}

/**
 * Bullets land in the section of the heading above them: Added/Features → features,
 * Fixed/Bug Fixes → fixes, anything else (or no heading) → other. Prose paragraphs
 * become one note each in the same section, so a summary-only release still shows.
 */
export function parseReleaseNotes(markdown: string | null | undefined): ReleaseNotes {
  const notes: ReleaseNotes = { features: [], fixes: [], other: [] };
  if (!markdown) return notes;

  let section: SectionKey = 'other';
  /** The note being collected. `gap` marks a blank line seen after a bullet. */
  let pending: { section: SectionKey; text: string; bullet: boolean; gap: boolean } | null = null;

  const flush = () => {
    if (!pending) return;
    let { section: target, text } = pending;
    // Generated "What's Changed" lists are commit titles: `feat(scope): …`, `fix: …`.
    const commit = CONVENTIONAL_COMMIT.exec(text);
    if (commit) {
      text = text.slice(commit[0].length);
      if (target === 'other') target = COMMIT_SECTION[commit[1].toLowerCase()] ?? 'other';
    }
    const note = toNote(text);
    if (note) notes[target].push(note);
    pending = null;
  };

  for (const line of markdown.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n')) {
    if (RULE.test(line)) {
      flush();
      continue;
    }
    if (!line.trim()) {
      // A blank line ends a paragraph; a bullet's indented continuation may still follow.
      if (pending?.bullet) pending.gap = true;
      else flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      section = SECTION_BY_HEADING[stripInlineMarkdown(heading[1]).toLowerCase()] ?? 'other';
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      flush();
      pending = { section, text: bullet[1], bullet: true, gap: false };
      continue;
    }
    if (pending && (!pending.gap || /^\s/.test(line))) {
      pending.text += ` ${line.trim()}`;
      continue;
    }
    flush();
    pending = { section, text: line.trim(), bullet: false, gap: false };
  }
  flush();
  return notes;
}

export function hasReleaseNotes(notes: ReleaseNotes): boolean {
  return notes.features.length + notes.fixes.length + notes.other.length > 0;
}

const MB = 1024 * 1024;

/** "65.7 MB", "120 MB", "512 KB". Null when the size is unknown. */
export function formatSizeMb(bytes: number | null | undefined): string | null {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / MB;
  return `${mb >= 100 ? Math.round(mb) : (Math.round(mb * 10) / 10).toFixed(1)} MB`;
}
