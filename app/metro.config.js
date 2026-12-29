const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const packs = path.resolve(__dirname, '../packs');
const site = process.env.SITE_PACK;
if (!site || !/^[a-z0-9-]+$/.test(site)) throw new Error('Set SITE_PACK, for example SITE_PACK=placeholder');

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), packs];
// Only the chosen site's pack goes into the app, so no site reveals that others exist.
const files = {
  '@site-pack': path.join(packs, site, 'pack.ts'),
  '@site-toys': path.join(packs, site, 'toys/index.ts'),
  '@toy-kit': path.join(__dirname, 'src/ui/toy-kit.ts'),
  '@site-themes': path.join(packs, site, 'themes/index.ts'),
};
// Toys live outside this folder but use its React.
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')];
config.resolver.resolveRequest = (context, name, platform) =>
  files[name] ? { type: 'sourceFile', filePath: files[name] } : context.resolveRequest(context, name, platform);
// Switching packs must not reuse the previous site's cached files.
config.cacheVersion = `site-${site}`;
module.exports = config;
