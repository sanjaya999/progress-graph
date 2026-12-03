import { json, preflight } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

const REPO = process.env.GITHUB_RELEASE_REPO ?? 'sanjaya999/progress-graph';

interface GithubAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GithubRelease {
  tag_name: string;
  name?: string;
  body?: string;
  html_url: string;
  published_at?: string;
  assets?: GithubAsset[];
}

function normalizeVersion(tag: string): string {
  const match = tag.match(/(\d+\.\d+\.\d+)/);
  return match ? match[1] : tag.replace(/^[^0-9]*/, '');
}

export async function GET() {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'progress-graph-app',
      },
      cache: 'no-store',
    });

    if (res.status === 404) {
      return json({ available: false, version: null, tagName: null, apkUrl: null });
    }

    if (!res.ok) {
      return json({ error: 'Unable to check latest release' }, 502);
    }

    const release = (await res.json()) as GithubRelease;
    const assets = release.assets ?? [];
    const apkAsset =
      assets.find((a) => a.name.endsWith('.apk') && !a.name.includes('latest')) ??
      assets.find((a) => a.name.endsWith('.apk')) ??
      null;

    return json({
      available: Boolean(apkAsset),
      version: normalizeVersion(release.tag_name),
      tagName: release.tag_name,
      name: release.name ?? release.tag_name,
      releaseNotes: release.body ?? '',
      apkUrl: apkAsset?.browser_download_url ?? null,
      apkSizeBytes: apkAsset?.size ?? null,
      publishedAt: release.published_at ?? null,
      releaseUrl: release.html_url,
    });
  } catch {
    return json({ error: 'Failed to reach release server' }, 502);
  }
}
