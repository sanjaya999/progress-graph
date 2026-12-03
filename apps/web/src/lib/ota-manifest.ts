import { otaRequestSchema } from '@progress-graph/core';
import type { otaManifestSchema, otaReleaseSchema } from '@progress-graph/core';
import type { z } from 'zod';

type OtaRequest = z.infer<typeof otaRequestSchema>;
type OtaManifest = z.infer<typeof otaManifestSchema>;
type OtaRelease = z.infer<typeof otaReleaseSchema>;

const protocolHeaders = {
  'expo-protocol-version': '1',
  'expo-sfv-version': '0',
  'cache-control': 'private, max-age=0',
};

export function readOtaRequest(headers: Headers) {
  return otaRequestSchema.safeParse({
    platform: headers.get('expo-platform'),
    runtimeVersion: headers.get('expo-runtime-version'),
    channel: headers.get('expo-channel-name'),
    currentUpdateId: headers.get('expo-current-update-id'),
  });
}

export function otaReleaseTag({ channel, runtimeVersion }: OtaRequest) {
  return `ota-${channel}-rt-${runtimeVersion}`;
}

export function otaManifestAsset(release: OtaRelease, request: OtaRequest) {
  if (release.tag_name !== otaReleaseTag(request) || release.draft || release.prerelease !== (request.channel === 'staging')) {
    return undefined;
  }
  return release.assets.find(({ name }) => name === `ota-manifest-${request.platform}.json`);
}

export function otaStatus(status: number) {
  return new Response(null, { status, headers: protocolHeaders });
}

export function otaManifestResponse(manifest: OtaManifest, request: OtaRequest, downloadPrefix: string) {
  if (manifest.runtimeVersion !== request.runtimeVersion || manifest.id.toLowerCase() === request.currentUpdateId?.toLowerCase()) {
    return otaStatus(204);
  }

  if ([manifest.launchAsset, ...manifest.assets].some(({ url }) =>
    !url.startsWith(downloadPrefix) || !/^[a-z0-9][\w.-]*$/i.test(url.slice(downloadPrefix.length)),
  )) {
    return otaStatus(502);
  }

  const boundary = `progress-graph-${manifest.id}`;
  const body = [
    `--${boundary}`,
    'Content-Disposition: form-data; name="manifest"',
    'Content-Type: application/json; charset=utf-8',
    '',
    JSON.stringify(manifest),
    `--${boundary}--`,
    '',
  ].join('\r\n');

  return new Response(body, {
    headers: { ...protocolHeaders, 'content-type': `multipart/mixed; boundary=${boundary}` },
  });
}
