const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const packs = path.resolve(__dirname, '../packs');
const site = process.env.SITE_PACK;
if (!site || !/^[a-z0-9-]+$/.test(site)) throw new Error('Set SITE_PACK, for example SITE_PACK=placeholder');

const config = getDefaultConfig(__dirname);
config.watchFolders = [...(config.watchFolders ?? []), packs];
// Only the chosen site's pack goes into the app, so no site reveals that others exist.
// The theme switcher is for test builds; a real build gets an empty list and ships one theme.
const testing = process.env.EXPO_PUBLIC_TEST_SIGN_IN === '1';
const files = {
  '@site-pack': path.join(packs, site, 'pack.ts'),
  '@site-themes': testing ? path.join(packs, site, 'themes/index.ts') : path.join(packs, 'no-themes.ts'),
};
config.resolver.resolveRequest = (context, name, platform) =>
  files[name] ? { type: 'sourceFile', filePath: files[name] } : context.resolveRequest(context, name, platform);
// Switching packs must not reuse the previous site's cached files.
config.cacheVersion = `site-${site}-${testing}`;
module.exports = config;
