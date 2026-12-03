import { otaManifestSchema, otaReleaseSchema } from '@progress-graph/core';
import { otaManifestAsset, otaManifestResponse, otaReleaseTag, otaStatus, readOtaRequest } from '@/lib/ota-manifest';

const repo = process.env.GITHUB_RELEASE_REPO ?? 'sanjaya999/progress-graph';

export async function GET(request: Request) {
  const updateRequest = readOtaRequest(request.headers);
  if (!updateRequest.success) return otaStatus(400);

  const protocol = request.headers.get('expo-protocol-version');
  if (protocol && protocol !== '1') return otaStatus(406);

  const tag = encodeURIComponent(otaReleaseTag(updateRequest.data));
  const downloadPrefix = `https://github.com/${repo}/releases/download/${tag}/`;
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'progress-graph-app' },
      next: { revalidate: 15 },
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404) return otaStatus(204);
    if (!response.ok) return otaStatus(502);

    const release = otaReleaseSchema.safeParse(await response.json());
    if (!release.success) return otaStatus(502);
    const asset = otaManifestAsset(release.data, updateRequest.data);
    if (!asset) return otaStatus(204);
    if (asset.browser_download_url !== `${downloadPrefix}${asset.name}`) return otaStatus(502);

    const remote = await fetch(asset.browser_download_url, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (remote.status === 404) return otaStatus(204);
    if (!remote.ok) return otaStatus(502);

    const manifest = otaManifestSchema.safeParse(await remote.json());
    if (!manifest.success) return otaStatus(502);
    return otaManifestResponse(manifest.data, updateRequest.data, downloadPrefix);
  } catch {
    return otaStatus(502);
  }
}
