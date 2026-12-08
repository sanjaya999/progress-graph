import { expect, test } from 'vitest';
import { ASSISTANT_MAX_IMAGE_BYTES, sendAssistantMessageSchema } from '../assistant';

const context = { dateKey: '2026-12-05', time: '09:30', utcOffsetMinutes: 330 };
const base64 = (bytes: number[]) => Buffer.from(bytes).toString('base64');
const JPEG = base64([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PNG = base64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const WEBP = base64([...Buffer.from('RIFF'), 0x24, 0, 0, 0, ...Buffer.from('WEBPVP8 ')]);
const jpegOf = (bytes: number) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(bytes - 3, 7)]).toString('base64');

const parse = (body: object) => sendAssistantMessageSchema.safeParse({ context, ...body });
const issues = (body: object) => {
  const result = parse(body);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

test('accepts text alone, photos alone, and both', () => {
  expect(parse({ text: 'Hi' }).success).toBe(true);
  expect(parse({ text: '', images: [{ mediaType: 'image/jpeg', data: JPEG }] }).success).toBe(true);
  expect(parse({ text: 'Log this', images: [{ mediaType: 'image/png', data: PNG }, { mediaType: 'image/webp', data: WEBP }] }).success).toBe(true);
  expect(parse({ text: 'Big', images: [{ mediaType: 'image/jpeg', data: jpegOf(ASSISTANT_MAX_IMAGE_BYTES) }] }).success).toBe(true);
});

test('rejects a message with neither text nor photos', () => {
  expect(issues({ text: '   ' })).toEqual(['text']);
  expect(issues({ text: '', images: [] })).toEqual(['text']);
});

test('rejects other media types, a mismatched signature, more than two photos, oversize and non-base64 data', () => {
  const jpeg = { mediaType: 'image/jpeg', data: JPEG };
  expect(issues({ text: 'x', images: [{ mediaType: 'image/gif', data: JPEG }] })).toEqual(['images.0.mediaType']);
  expect(issues({ text: 'x', images: [{ mediaType: 'image/png', data: JPEG }] })).toEqual(['images.0.data']);
  expect(issues({ text: 'x', images: [jpeg, jpeg, jpeg] })).toEqual(['images']);
  expect(issues({ text: 'x', images: [{ mediaType: 'image/jpeg', data: jpegOf(ASSISTANT_MAX_IMAGE_BYTES + 1) }] })).toContain('images.0.data');
  expect(issues({ text: 'x', images: [{ mediaType: 'image/jpeg', data: `${JPEG}!` }] })).toContain('images.0.data');
  expect(issues({ text: 'x', images: [{ mediaType: 'image/jpeg', data: `${JPEG.slice(0, -1)}` }] })).toContain('images.0.data');
  expect(issues({ text: 'x', images: [{ mediaType: 'image/jpeg', data: `data:image/jpeg;base64,${JPEG}` }] })).toContain('images.0.data');
  expect(issues({ text: 'x', images: [{ ...jpeg, url: 'https://evil.example/x.jpg' }] })).toEqual(['images.0']);
});
