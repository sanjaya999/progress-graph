import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import mime from 'mime';

const [exportDir, repository] = process.argv.slice(2);
if (!exportDir || !/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) {
  throw new Error('Usage: node scripts/package-ota-update.mjs <expo-export-directory> <owner/repo>');
}

const readJson = async (name) => JSON.parse(await readFile(join(exportDir, name), 'utf8'));
const [metadata, expoClient] = await Promise.all([readJson('metadata.json'), readJson('expo-config.json')]);
const android = metadata.fileMetadata?.android;
if (!android?.bundle?.endsWith('.hbc') || !Array.isArray(android.assets)) {
  throw new Error('Expected an Android Hermes export. Run expo export --platform android.');
}

const { runtimeVersion } = expoClient;
const channel = expoClient.updates?.requestHeaders?.['expo-channel-name'];
if (typeof runtimeVersion !== 'string' || !/^[a-z0-9][a-z0-9.+_-]{0,127}$/i.test(runtimeVersion) ||
    !['production', 'staging'].includes(channel)) {
  throw new Error('The public Expo config must specify a runtime version and release channel.');
}

const tag = `ota-${channel}-rt-${runtimeVersion}`;
const downloadPrefix = `https://github.com/${repository}/releases/download/${encodeURIComponent(tag)}/`;
const releaseDir = join(exportDir, 'release');
await mkdir(releaseDir, { recursive: true });

async function packageAsset(path, extension, contentType) {
  if (!contentType || !/^[a-z0-9]+$/i.test(extension)) throw new Error(`Unsupported export asset: ${path}`);
  const data = await readFile(join(exportDir, path));
  const digest = createHash('sha256').update(data).digest();
  const fileExtension = `.${extension}`;
  const name = `${digest.toString('hex')}${fileExtension}`;
  await writeFile(join(releaseDir, name), data);
  return {
    hash: digest.toString('base64url'),
    key: createHash('md5').update(data).digest('hex'),
    contentType,
    fileExtension,
    url: `${downloadPrefix}${name}`,
  };
}

const [launchAsset, assets] = await Promise.all([
  packageAsset(android.bundle, 'hbc', 'application/javascript'),
  Promise.all(android.assets.map(({ path, ext }) => packageAsset(path, ext, mime.getType(ext)))),
]);
assets.sort((a, b) => a.url.localeCompare(b.url));

const update = { runtimeVersion, launchAsset, assets, extra: { expoClient } };
const idBytes = createHash('sha256').update(JSON.stringify(update)).digest().subarray(0, 16);
// RFC 9562 version 8 leaves the UUID payload available for the content digest.
idBytes[6] = (idBytes[6] & 0x0f) | 0x80;
idBytes[8] = (idBytes[8] & 0x3f) | 0x80;
const id = idBytes.toString('hex').replace(/^(\w{8})(\w{4})(\w{4})(\w{4})(\w{12})$/, '$1-$2-$3-$4-$5');

const manifest = {
  id,
  createdAt: new Date().toISOString(),
  ...update,
  metadata: process.env.GITHUB_RUN_NUMBER ? { githubRunNumber: process.env.GITHUB_RUN_NUMBER } : {},
};
await writeFile(join(releaseDir, 'ota-manifest-android.json'), JSON.stringify(manifest));
console.log(tag);
