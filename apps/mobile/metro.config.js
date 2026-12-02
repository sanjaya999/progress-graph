// Metro for a pnpm workspace: watch the repo root so @progress-graph/core is
// bundled from source, and resolve modules from both node_modules folders.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// The web app's sources and build output are never part of the mobile bundle.
const escapePath = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const webRoot = new RegExp(`^${escapePath(path.resolve(workspaceRoot, 'apps/web'))}[/\\\\].*`);
config.resolver.blockList = [config.resolver.blockList, webRoot].flat().filter(Boolean);

module.exports = config;
