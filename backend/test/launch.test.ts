import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { loadPack } from '../../packs/index.ts';
import { launchProblems } from '../scripts/launch-check.ts';

test('the launch check catches test art, missing credits, missing files and placeholder text', async () => {
  const folder = await mkdtemp(`${tmpdir()}/art-`);
  const url = pathToFileURL(`${folder}/`);
  const pack = loadPack('placeholder');
  pack.identity = { ...pack.identity, webOrigin: 'https://real.site', emailSender: 'hi@real.site' };
  pack.content = { ...pack.content, appealContact: 'appeals@real.site', privacyNote: 'What we keep.' };
  assert.deepEqual(await launchProblems(pack, url), [], 'no art at all is fine');
  const credit = { alt: 'Logo', madeBy: 'A Person', source: 'Commissioned', license: 'Full rights', humanMade: true as const };
  pack.art = { logo: { file: 'art/logo/logo.svg', ...credit, test: true }, tabIcon: null };
  assert.deepEqual(await launchProblems(pack, url), ['art.logo is test art', "art.logo points to art/logo/logo.svg, which isn't there"]);
  for (const file of ['art/README.md', 'art/logo/.gitkeep', 'art/logo/logo.svg', 'art/banners/my stery.png', 'art-private/banners/licensed.jpg']) {
    await mkdir(dirname(`${folder}/${file}`), { recursive: true });
    await writeFile(`${folder}/${file}`, '');
  }
  pack.art.logo!.test = false;
  assert.deepEqual(await launchProblems(pack, url), ['art/banners/my stery.png has no credit in the pack or CREDITS.md']);
  assert.deepEqual(await launchProblems(pack, url, null, '| art/banners/my stery.png | A Person |'), []);
  pack.content.privacyNote = 'DRAFT: replace me';
  pack.content.appealContact = 'x@example.com';
  assert.equal((await launchProblems(pack, url)).length, 3);
});

test('with the automatic check on, the note must mention it and a person must have approved its rules', async () => {
  const url = pathToFileURL(`${await mkdtemp(`${tmpdir()}/art-`)}/`);
  const pack = loadPack('placeholder');
  pack.identity = { ...pack.identity, webOrigin: 'https://real.site', emailSender: 'hi@real.site' };
  pack.content = { ...pack.content, appealContact: 'appeals@real.site', privacyNote: 'What we keep.' };
  assert.equal((await launchProblems(pack, url, { reviewed: false })).length, 2);
  pack.content.privacyNote = 'An automated check reads public posts.';
  assert.equal((await launchProblems(pack, url, { reviewed: true })).length, 1, 'pictures too');
  pack.content.privacyNote = 'An automated check reads public posts and looks at public pictures.';
  assert.deepEqual(await launchProblems(pack, url, { reviewed: true }), []);
});
