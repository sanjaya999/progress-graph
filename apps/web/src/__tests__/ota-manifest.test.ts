import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/updates/manifest/route';

const repo = process.env.GITHUB_RELEASE_REPO ?? 'sanjaya999/progress-graph';
const updateId = 'f3da7070-6f7d-80d1-8a3c-151a2c02fc9c';

function otaRequest(headers: Record<string, string> = {}) {
  return new Request('https://progress-graph.vercel.app/api/updates/manifest', {
    headers: {
      'expo-platform': 'android',
      'expo-runtime-version': '1.1.8',
      'expo-channel-name': 'staging',
      'expo-protocol-version': '1',
      ...headers,
    },
  });
}

function fixtures(channel: 'staging' | 'production', platform = 'android') {
  const tag = `ota-${channel}-rt-1.1.8`;
  const prefix = `https://github.com/${repo}/releases/download/${tag}/`;
  const manifestName = `ota-manifest-${platform}.json`;
  const file = {
    hash: 'A'.repeat(43),
    key: 'b'.repeat(32),
    contentType: 'application/javascript',
    fileExtension: '.hbc',
    url: `${prefix}bundle.hbc`,
  };
  return {
    releaseUrl: `https://api.github.com/repos/${repo}/releases/tags/${tag}`,
    manifestUrl: `${prefix}${manifestName}`,
    release: {
      tag_name: tag,
      draft: false,
      prerelease: channel === 'staging',
      assets: [{ name: manifestName, browser_download_url: `${prefix}${manifestName}` }],
    },
    manifest: {
      id: updateId,
      createdAt: '2026-12-03T12:00:00.000Z',
      runtimeVersion: '1.1.8',
      launchAsset: file,
      assets: [{ ...file, contentType: 'image/png', fileExtension: '.png', url: `${prefix}image.png` }],
      metadata: {},
      extra: { expoClient: { name: 'Progress Graph' } },
    },
  };
}

function mockRelease(...responses: Response[]) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  for (const response of responses) fetch.mockResolvedValueOnce(response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('Android and iOS Expo Updates protocol v1', () => {
  it.each(['staging', 'production'] as const)('serves a manifest only from the %s runtime release', async (channel) => {
    const { release, manifest, releaseUrl, manifestUrl } = fixtures(channel);
    const fetch = mockRelease(Response.json(release), Response.json(manifest));
    const response = await GET(otaRequest({ 'expo-channel-name': channel }));

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([releaseUrl, manifestUrl]);
    expect(response.status).toBe(200);
    expect(response.headers.get('expo-protocol-version')).toBe('1');
    expect(response.headers.get('expo-sfv-version')).toBe('0');
    expect(response.headers.get('cache-control')).toBe('private, max-age=0');
    const contentType = response.headers.get('content-type');
    expect(contentType).toMatch(/^multipart\/mixed; boundary=[a-z0-9-]+$/);
    const boundary = contentType?.split('boundary=')[1];
    const [partHeaders, payload] = (await response.text()).split('\r\n\r\n');
    expect(partHeaders.split('\r\n')).toEqual([
      `--${boundary}`,
      'Content-Disposition: form-data; name="manifest"',
      'Content-Type: application/json; charset=utf-8',
    ]);
    const [manifestJson, closingDelimiter, empty] = payload.split('\r\n');
    expect(JSON.parse(manifestJson)).toEqual(manifest);
    expect(closingDelimiter).toBe(`--${boundary}--`);
    expect(empty).toBe('');
  });

  it('rejects an unknown channel before looking up a release', async () => {
    const fetch = mockRelease();
    expect((await GET(otaRequest({ 'expo-channel-name': 'preview' }))).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    { prerelease: false },
    { draft: true },
    { tag_name: 'ota-production-rt-1.1.8' },
  ])('ignores mismatched or unpublished staging release metadata (%j)', async (overrides) => {
    const { release } = fixtures('staging');
    const fetch = mockRelease(Response.json({ ...release, ...overrides }));
    expect((await GET(otaRequest())).status).toBe(204);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('ignores a prerelease on the production channel', async () => {
    const { release } = fixtures('production');
    mockRelease(Response.json({ ...release, prerelease: true }));
    expect((await GET(otaRequest({ 'expo-channel-name': 'production' }))).status).toBe(204);
  });

  it('returns no content for a missing GitHub Release', async () => {
    const { releaseUrl } = fixtures('staging');
    const fetch = mockRelease(new Response(null, { status: 404 }));
    const response = await GET(otaRequest());
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([releaseUrl]);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(response.headers.get('content-type')).toBeNull();
    expect(response.headers.get('expo-protocol-version')).toBe('1');
  });

  it('returns no update when a release has only another platform', async () => {
    const { release } = fixtures('staging');
    const fetch = mockRelease(Response.json(release));
    expect((await GET(otaRequest({ 'expo-platform': 'ios' }))).status).toBe(204);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('uses the iOS manifest when present', async () => {
    const { release, manifest, manifestUrl } = fixtures('staging', 'ios');
    const fetch = mockRelease(Response.json(release), Response.json(manifest));
    expect((await GET(otaRequest({ 'expo-platform': 'ios' }))).status).toBe(200);
    expect(fetch.mock.calls[1][0]).toBe(manifestUrl);
  });

  it('returns no update for a mismatched manifest runtime', async () => {
    const { release, manifest } = fixtures('staging');
    mockRelease(Response.json(release), Response.json({ ...manifest, runtimeVersion: '1.1.7' }));
    expect((await GET(otaRequest())).status).toBe(204);
  });

  it('returns no update when the client is already running it', async () => {
    const { release, manifest } = fixtures('staging');
    mockRelease(Response.json(release), Response.json(manifest));
    const response = await GET(otaRequest({ 'expo-current-update-id': updateId }));
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('rejects a manifest that points to a bundle from another channel', async () => {
    const { release, manifest } = fixtures('staging');
    const { launchAsset } = fixtures('production').manifest;
    mockRelease(Response.json(release), Response.json({ ...manifest, launchAsset }));
    expect((await GET(otaRequest())).status).toBe(502);
  });
});
