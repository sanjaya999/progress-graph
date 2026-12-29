/**
 * Checks a final merged AndroidManifest.xml (from Gradle or `bundletool dump manifest`)
 * against the Google Play permission allowlist, forbidden `<queries>` actions,
 * excluded native components, and OTA enabled metadata.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PlayManifestAllowlist {
  allowedPermissions: string[];
  forbiddenQueryActions: string[];
  forbiddenComponents: string[];
}

export interface ParsedMergedManifest {
  packageName: string | null;
  versionCode: string | null;
  versionName: string | null;
  compileSdkVersion: number | null;
  minSdkVersion: number | null;
  targetSdkVersion: number | null;
  permissions: string[];
  queryActions: string[];
  components: string[];
  updatesEnabled: string | null;
}

export interface PlayManifestCheckResult {
  ok: boolean;
  unexpectedPermissions: string[];
  forbiddenQueries: string[];
  forbiddenComponents: string[];
  errors: string[];
}

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ALLOWLIST_PATH = join(SCRIPT_DIR, 'play-permissions-allowlist.json');

function readAttr(tag: string, name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`\\b${escaped}="([^"]*)"`).exec(tag);
  return match ? match[1] : null;
}

/** Parses permissions, metadata, query actions, components, and SDK versions from a merged AndroidManifest.xml. */
export function parseMergedManifestXml(source: string): ParsedMergedManifest {
  // Gradle's copy keeps the comments of every library, some with permissions switched off that way.
  const xml = source.replace(/<!--[\s\S]*?-->/g, '');
  const manifestTag = /<manifest\b[^>]*>/.exec(xml)?.[0] ?? '';
  const packageName = readAttr(manifestTag, 'package');
  const versionCode = readAttr(manifestTag, 'android:versionCode');
  const versionName = readAttr(manifestTag, 'android:versionName');
  const compileSdkVersion = readAttr(manifestTag, 'android:compileSdkVersion');

  const usesSdkTag = /<uses-sdk\b[^>]*\/?>/.exec(xml)?.[0] ?? '';
  const minSdkVersion = readAttr(usesSdkTag, 'android:minSdkVersion');
  const targetSdkVersion = readAttr(usesSdkTag, 'android:targetSdkVersion');

  const permissions = new Set<string>();
  for (const match of xml.matchAll(/<uses-permission(?:-sdk-23)?\b[^>]*>/g)) {
    const tag = match[0];
    if (readAttr(tag, 'tools:node') === 'remove') continue;
    const name = readAttr(tag, 'android:name');
    if (name) permissions.add(name);
  }

  const queryActions = new Set<string>();
  for (const block of xml.matchAll(/<queries\b[^>]*>([\s\S]*?)<\/queries>/g)) {
    for (const action of block[1].matchAll(/<action\b[^>]*>/g)) {
      const name = readAttr(action[0], 'android:name');
      if (name) queryActions.add(name);
    }
  }

  const components = new Set<string>();
  for (const comp of xml.matchAll(/<(?:service|receiver|activity|provider)\b[^>]*>/g)) {
    const name = readAttr(comp[0], 'android:name');
    if (name) components.add(name);
  }

  let updatesEnabled: string | null = null;
  for (const meta of xml.matchAll(/<meta-data\b[^>]*>/g)) {
    if (readAttr(meta[0], 'android:name') === 'expo.modules.updates.ENABLED') {
      updatesEnabled = readAttr(meta[0], 'android:value');
    }
  }

  return {
    packageName,
    versionCode,
    versionName,
    compileSdkVersion: compileSdkVersion ? Number(compileSdkVersion) : null,
    minSdkVersion: minSdkVersion ? Number(minSdkVersion) : null,
    targetSdkVersion: targetSdkVersion ? Number(targetSdkVersion) : null,
    permissions: [...permissions].sort(),
    queryActions: [...queryActions].sort(),
    components: [...components].sort(),
    updatesEnabled,
  };
}

export function checkPlayManifest(
  parsed: ParsedMergedManifest,
  allowlist: PlayManifestAllowlist,
): PlayManifestCheckResult {
  const errors: string[] = [];
  const allowed = new Set(
    allowlist.allowedPermissions.map((entry) =>
      parsed.packageName ? entry.replace('{package}', parsed.packageName) : entry,
    ),
  );

  const unexpectedPermissions = parsed.permissions.filter((perm) => !allowed.has(perm));
  if (unexpectedPermissions.length > 0) {
    errors.push(`Unexpected permissions in Play merged manifest:\n  - ${unexpectedPermissions.join('\n  - ')}`);
  }

  const forbiddenQueries = parsed.queryActions.filter((action) => allowlist.forbiddenQueryActions.includes(action));
  if (forbiddenQueries.length > 0) {
    errors.push(`Forbidden <queries> actions in Play merged manifest:\n  - ${forbiddenQueries.join('\n  - ')}`);
  }

  const forbiddenComponents = parsed.components.filter((comp) => allowlist.forbiddenComponents.includes(comp));
  if (forbiddenComponents.length > 0) {
    errors.push(`Forbidden excluded components in Play merged manifest:\n  - ${forbiddenComponents.join('\n  - ')}`);
  }

  if (parsed.updatesEnabled === 'true') {
    errors.push('expo.modules.updates.ENABLED must not be "true" in the Play build.');
  }

  return {
    ok: errors.length === 0,
    unexpectedPermissions,
    forbiddenQueries,
    forbiddenComponents,
    errors,
  };
}

const isMain = Boolean(process.argv[1]) && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  const [manifestPath, allowlistPath = DEFAULT_ALLOWLIST_PATH] = process.argv.slice(2);
  if (!manifestPath) {
    console.error(
      'Usage: node --experimental-strip-types scripts/check-play-manifest.ts <merged-AndroidManifest.xml> [allowlist.json]',
    );
    process.exit(2);
  }
  const xml = readFileSync(manifestPath, 'utf8');
  const allowlist = JSON.parse(readFileSync(allowlistPath, 'utf8')) as PlayManifestAllowlist;
  const parsed = parseMergedManifestXml(xml);
  const result = checkPlayManifest(parsed, allowlist);

  console.log(`Package: ${parsed.packageName ?? '(unknown)'}`);
  console.log(
    `SDK: min=${parsed.minSdkVersion ?? '?'} target=${parsed.targetSdkVersion ?? '?'} compile=${parsed.compileSdkVersion ?? '?'}`,
  );
  console.log(`Version: ${parsed.versionName ?? '?'} (${parsed.versionCode ?? '?'})`);
  console.log(`expo.modules.updates.ENABLED: ${parsed.updatesEnabled ?? '(absent)'}`);
  console.log(`Merged permissions (${parsed.permissions.length}):`);
  for (const perm of parsed.permissions) console.log(`  ${perm}`);

  if (!result.ok) {
    console.error('\nPlay manifest check FAILED:');
    for (const err of result.errors) console.error(err);
    process.exit(1);
  }
  console.log('\nPlay manifest check PASSED (all merged permissions are allowlisted).');
}
