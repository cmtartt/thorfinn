import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadPack } from '../../packs/index.ts';
import { sitePackSchema } from '../../packs/schema.ts';
import { copyArt } from '../scripts/copy-art.ts';

const credit = { alt: 'A ship', madeBy: 'A Person', source: 'A shop', license: 'Standard', humanMade: true as const, test: false };
const repo = fileURLToPath(new URL('../../', import.meta.url));

test('only the art a pack names reaches the web folder, and a missing file is reported, not fatal', async () => {
  const from = await mkdtemp(`${tmpdir()}/pack-`); const to = await mkdtemp(`${tmpdir()}/web-`);
  await mkdir(`${from}/art-private/misc`, { recursive: true });
  await writeFile(`${from}/art-private/misc/used.jpg`, 'x'); await writeFile(`${from}/art-private/misc/original.jpg`, 'x');
  const art = { logo: { file: 'art-private/misc/used.jpg', ...credit }, tabIcon: { file: 'art/logo/gone.ico', ...credit } };
  assert.deepEqual(await copyArt({ art }, pathToFileURL(`${from}/`), pathToFileURL(`${to}/`)), ['art/logo/gone.ico']);
  assert.deepEqual((await readdir(to, { recursive: true })).sort(), ['art-private', 'art-private/misc', 'art-private/misc/used.jpg']);
});

test('a pack can only name art inside its sorted folders', () => {
  const accepts = (file: string) => sitePackSchema.safeParse({ ...loadPack('placeholder'), art: { logo: { file, ...credit }, tabIcon: null } }).success;
  for (const good of ['art/logo/raven.svg', 'art-private/banners/shutterstock_123.jpg']) assert.ok(accepts(good), good);
  for (const bad of ['raven.svg', 'art/raven.svg', 'art/../pack.png', 'art/logo/../../x.png', 'art-secret/logo/x.png', 'art/logo/x.ts']) assert.ok(!accepts(bad), bad);
});

test('git never holds licensed art, only the empty folders', (t) => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  try { git('rev-parse', '--git-dir'); } catch { return t.skip('not a git copy'); }
  const tracked = git('ls-files', '-z', '--', 'packs').split('\0').filter((f) => f.includes('/art-private/'));
  assert.deepEqual(tracked.filter((f) => !f.endsWith('/.gitkeep')), [], 'take these out of git, history included');
  const paths = ['x.jpg', 'banners/x.jpg', 'banners/deeper/x.jpg', 'new/x.mp4', '.hidden'].map((f) => `packs/norse/art-private/${f}`);
  assert.deepEqual(git('check-ignore', '--no-index', ...paths).trim().split('\n'), paths);
});
