const fs = require('node:fs');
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
// While developing, serve the pack's art at the address it has on the real site.
const types = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', ico: 'image/x-icon' };
config.server.enhanceMiddleware = (next) => (req, res, done) => {
  const [, file, ending] = /^\/(art(?:-private)?\/[a-z]+\/[\w-]+\.(\w+))(?:\?|$)/.exec(req.url) ?? [];
  if (!file || !types[ending]) return next(req, res, done);
  fs.readFile(path.join(packs, site, file), (error, data) => {
    res.writeHead(error ? 404 : 200, error ? {} : { 'content-type': types[ending], 'cache-control': 'no-cache' });
    res.end(error ? undefined : data);
  });
};
module.exports = config;
