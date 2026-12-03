import { appLatestQuerySchema } from '@progress-graph/core';
import { latestReleaseBody, selectRelease } from '@/lib/app-release';
import type { GithubRelease } from '@/lib/app-release';
import { api, json, preflight, readQuery } from '@/lib/http';

export const dynamic = 'force-dynamic';
export const OPTIONS = preflight;

const REPO = process.env.GITHUB_RELEASE_REPO ?? 'sanjaya999/progress-graph';

/**
 * Production reads GitHub's "latest" release, which already skips drafts and prereleases.
 * Staging builds are prereleases, so they come from the recent release list.
 */
const SOURCES = {
  production: { path: 'releases/latest', list: (data: unknown) => [data as GithubRelease] },
  staging: { path: 'releases?per_page=20', list: (data: unknown) => (Array.isArray(data) ? (data as GithubRelease[]) : []) },
};

export const GET = api(async (request) => {
  const { channel } = readQuery(request, appLatestQuerySchema);
  const source = SOURCES[channel];
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/${source.path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'progress-graph-app',
      },
      cache: 'no-store',
    });

    if (res.status === 404) return json(latestReleaseBody(channel, null));
    if (!res.ok) return json({ error: 'Unable to check latest release' }, 502);

    return json(latestReleaseBody(channel, selectRelease(channel, source.list(await res.json()))));
  } catch {
    return json({ error: 'Failed to reach release server' }, 502);
  }
});
