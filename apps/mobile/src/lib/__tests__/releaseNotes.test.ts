import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatSizeMb, hasReleaseNotes, parseReleaseNotes, stripInlineMarkdown } from '../releaseNotes.ts';

const NO_MARKDOWN = /\*\*|__|`|###|\]\(|~~/;

function assertNoMarkdown(notes: ReturnType<typeof parseReleaseNotes>) {
  for (const note of [...notes.features, ...notes.fixes, ...notes.other]) {
    assert.doesNotMatch(note.title, NO_MARKDOWN);
    if (note.detail !== undefined) assert.doesNotMatch(note.detail, NO_MARKDOWN);
  }
}

test('splits a CHANGELOG release body into features and fixes with bold titles', () => {
  const notes = parseReleaseNotes(
    [
      '### Added',
      '- **Offline Read Cache (Android & iOS)**: Per-account bounded LRU cache (`40` entries / `2 MB`) in `AsyncStorage`.',
      '- **34 Mobile Offline Sync Unit Tests**: Wired into `Android CI` and `iOS CI`.',
      '### Fixed',
      '- **Timeout Duplicate Risk**: Replaying timed-out water requests can no longer create duplicate records.',
      '',
    ].join('\n'),
  );
  assert.deepEqual(notes, {
    features: [
      {
        title: 'Offline Read Cache (Android & iOS)',
        detail: 'Per-account bounded LRU cache (40 entries / 2 MB) in AsyncStorage.',
      },
      { title: '34 Mobile Offline Sync Unit Tests', detail: 'Wired into Android CI and iOS CI.' },
    ],
    fixes: [
      {
        title: 'Timeout Duplicate Risk',
        detail: 'Replaying timed-out water requests can no longer create duplicate records.',
      },
    ],
    other: [],
  });
});

test('accepts Features / Bug Fixes headings at any level, in any case, with CRLF line endings', () => {
  const notes = parseReleaseNotes('## FEATURES\r\n* Calendar picker\r\n#### bug fixes ####\r\n+ Gym input focus\r\n');
  assert.deepEqual(notes.features, [{ title: 'Calendar picker' }]);
  assert.deepEqual(notes.fixes, [{ title: 'Gym input focus' }]);
  assert.deepEqual(notes.other, []);
});

test('puts bullets under other headings, or under no heading, in other', () => {
  const notes = parseReleaseNotes(
    ['- Loose bullet before any heading', '### Changed', '1. Faster sync', '2) Smaller APK', '### Added', '- New thing'].join(
      '\n',
    ),
  );
  assert.deepEqual(
    notes.other.map((note) => note.title),
    ['Loose bullet before any heading', 'Faster sync', 'Smaller APK'],
  );
  assert.deepEqual(notes.features, [{ title: 'New thing' }]);
});

test('accepts the bold-title variants `**Title:** detail` and `__Title__ — detail`', () => {
  const notes = parseReleaseNotes('### Added\n- **Widgets:** Two home screen widgets\n- __Reminders__ — Local push reminders');
  assert.deepEqual(notes.features, [
    { title: 'Widgets', detail: 'Two home screen widgets' },
    { title: 'Reminders', detail: 'Local push reminders' },
  ]);
});

test('joins wrapped and indented continuation lines into the same note', () => {
  const notes = parseReleaseNotes(
    ['### Fixed', '- **Session expiry**: A 401 pauses the outbox', 'without wiping queued logs.', '', '  It resumes on sign-in.'].join(
      '\n',
    ),
  );
  assert.deepEqual(notes.fixes, [
    { title: 'Session expiry', detail: 'A 401 pauses the outbox without wiping queued logs. It resumes on sign-in.' },
  ]);
});

test('keeps a summary-only release as one prose note per paragraph', () => {
  const notes = parseReleaseNotes(
    'Automated Android APK build for **Progress Graph**\n(includes widgets).\n\nSecond paragraph with a [link](https://example.com).',
  );
  assert.deepEqual(notes.other, [
    { title: 'Automated Android APK build for Progress Graph (includes widgets).' },
    { title: 'Second paragraph with a link.' },
  ]);
  assert.ok(hasReleaseNotes(notes));
});

test('routes GitHub "What\'s Changed" commit titles by their feat/fix prefix and drops attribution', () => {
  const notes = parseReleaseNotes(
    [
      "## What's Changed",
      '* feat(v1.1.4): full offline read cache by @san in https://github.com/org/repo/pull/5',
      '* fix: gym input focus by @dependabot[bot] in https://github.com/org/repo/pull/6',
      '* chore(agents): keep pstack local in https://github.com/org/repo/pull/7',
      '',
      '**Full Changelog**: https://github.com/org/repo/compare/v1.1.3...v1.1.4',
    ].join('\n'),
  );
  assert.deepEqual(notes.features, [{ title: 'full offline read cache' }]);
  assert.deepEqual(notes.fixes, [{ title: 'gym input focus' }]);
  assert.deepEqual(notes.other, [{ title: 'keep pstack local in https://github.com/org/repo/pull/7' }]);
});

test('drops horizontal rules, HTML comments, images and empty bullets', () => {
  const notes = parseReleaseNotes(
    ['<!-- generated -->', '### Added', '- ![screenshot](https://x/y.png)', '-  ', '---', '- Real item', '***'].join('\n'),
  );
  assert.deepEqual(notes, { features: [{ title: 'Real item' }], fixes: [], other: [] });
});

test('never leaves raw markdown syntax in titles or details', () => {
  const notes = parseReleaseNotes(
    [
      '### Added',
      '- **iOS Install Guide (`/ios`)**: Safari *Add to Home Screen*, _Expo Go_ QR, ~~old~~ and [docs](https://x.dev/ios).',
      '- `snake_case_name` stays intact, as does 2*3*4.',
      '- Escaped \\*stars\\* and <b>html</b> and <https://example.com>',
    ].join('\n'),
  );
  assertNoMarkdown(notes);
  assert.deepEqual(notes.features, [
    { title: 'iOS Install Guide (/ios)', detail: 'Safari Add to Home Screen, Expo Go QR, old and docs.' },
    { title: 'snake_case_name stays intact, as does 2*3*4.' },
    { title: 'Escaped *stars* and html and https://example.com' },
  ]);
});

test('returns empty sections for empty or missing notes', () => {
  for (const input of ['', '   \n\n', null, undefined, '### Added\n### Fixed\n']) {
    const notes = parseReleaseNotes(input);
    assert.deepEqual(notes, { features: [], fixes: [], other: [] });
    assert.equal(hasReleaseNotes(notes), false);
  }
});

test('stripInlineMarkdown collapses whitespace and unwraps nested emphasis', () => {
  assert.equal(stripInlineMarkdown('  **bold _and italic_**   text  '), 'bold and italic text');
});

test('formatSizeMb formats APK sizes and hides unknown ones', () => {
  assert.equal(formatSizeMb(68_891_443), '65.7 MB');
  assert.equal(formatSizeMb(5 * 1024 * 1024), '5.0 MB');
  assert.equal(formatSizeMb(150 * 1024 * 1024), '150 MB');
  assert.equal(formatSizeMb(512 * 1024), '512 KB');
  assert.equal(formatSizeMb(10), '1 KB');
  for (const bytes of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, null, undefined]) {
    assert.equal(formatSizeMb(bytes), null);
  }
});
