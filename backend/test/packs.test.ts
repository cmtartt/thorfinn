import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { loadPack, packNames } from '../../packs/index.ts';
import norseThemes from '../../packs/norse/themes/index.ts';
import placeholderThemes from '../../packs/placeholder/themes/index.ts';
import { lookSchema, sitePackSchema } from '../../packs/schema.ts';

test('every pack is valid', () => {
  for (const name of packNames) assert.ok(loadPack(name).identity.name);
  assert.throws(() => loadPack('nonexistent'), /Unknown site pack/);
});

test('every theme is readable, and themes can be swapped without breaking saved choices', () => {
  for (const [name, themes] of [['norse', norseThemes], ['placeholder', placeholderThemes]] as const) {
    assert.ok(themes.some((x) => x.id && JSON.stringify(x.look) === JSON.stringify(loadPack(name).look)), 'the default theme must be on the list');
    assert.equal(new Set(themes.map((x) => x.id)).size, themes.length);
    for (const { id, look } of themes) {
      const result = lookSchema.safeParse(look);
      assert.ok(result.success, `${id}: ${result.error?.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
      // Circles save an accent by its id, so every theme needs the same set.
      assert.deepEqual(look.accents.map((a) => a.id), themes[0]!.look.accents.map((a) => a.id), id);
    }
  }
});

test('a pack cannot weaken safety, miss a word or use unreadable colors', () => {
  const change = (edit: (p: any) => void) => { const p = structuredClone(loadPack('placeholder')); edit(p); return sitePackSchema.safeParse(p).success; };
  assert.equal(change(() => {}), true);
  assert.equal(change((p) => { p.settings.features.blocks = false; }), false);
  assert.equal(change((p) => { p.settings.disableReports = true; }), false);
  assert.equal(change((p) => { p.settings.minimumAge = 13; }), false);
  assert.equal(change((p) => { delete p.words.group; }), false);
  assert.equal(change((p) => { p.look.light.text = '#dddddd'; }), false);
  assert.equal(change((p) => { p.look.light.inputBorder = '#dddddd'; }), false);
  assert.equal(change((p) => { p.look.accents[0].dark = '#222222'; }), false);
});

test('a guideline can link some of its words, and only to a secure address', () => {
  const allowed = (guideline: unknown) => {
    const p: any = structuredClone(loadPack('placeholder'));
    p.content.guidelines.push(guideline);
    return sitePackSchema.safeParse(p).success;
  };
  const text = 'We follow the Example Charter.';
  const url = 'https://example.com/charter';
  assert.equal(allowed(text), true);
  assert.equal(allowed({ text, link: { words: 'Example Charter', url } }), true);
  assert.equal(allowed({ text, link: { words: 'example charter', url } }), false, 'the words must match the text');
  for (const bad of ['http://example.com', 'javascript:alert(1)', 'example.com']) assert.equal(allowed({ text, link: { words: 'Example Charter', url: bad } }), false, bad);
});

test('the core code contains no community\u2019s terms and no fixed colors', async () => {
  const terms = /\b(norse|thorfinn|pagan|heathen|kindreds?|asatru|ásatrú|odin|thor|freyja|rune|runic|bl[oó]t|sumbel|goth?i|coven|viking|edda)\b/i;
  const color = /#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|\brgba?\(/i;
  const root = new URL('../', import.meta.url);
  let scanned = 0;
  for (const dir of ['src', 'migrations', 'scripts']) {
    for (const file of await readdir(new URL(dir, root), { recursive: true })) {
      if (!/\.(ts|tsx|sql)$/.test(file)) continue;
      const text = await readFile(new URL(`${dir}/${file}`, root), 'utf8');
      assert.doesNotMatch(text, terms, `${dir}/${file}`);
      assert.doesNotMatch(text, color, `${dir}/${file}`);
      scanned++;
    }
  }
  assert.ok(scanned >= 15);

  // The app too, and there a sentence typed straight into a screen also fails.
  const app = new URL('../../app/src/', import.meta.url);
  let screens = 0;
  for (const file of await readdir(app, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;
    const text = await readFile(new URL(file, app), 'utf8');
    assert.doesNotMatch(text, terms, file);
    assert.doesNotMatch(text, color, file);
    assert.doesNotMatch(text, /(?<![=\w)])>\s*[A-Z][a-z]+[^<>{}();=]*<\/|\b(label|title|body|hint|placeholder|aria-label)="[^"]*[a-z]/, `loose text in ${file}`);
    screens++;
  }
  assert.ok(screens >= 12);
  assert.doesNotMatch(await readFile(new URL('../../packs/messages.ts', import.meta.url), 'utf8'), terms);
});
