import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findLinks, shortAddress } from '../../packs/links.ts';

const links = (text: string) => findLinks(text).filter((p) => p.url).map((p) => [p.text, p.url]);
const none = (text: string) => assert.deepEqual(findLinks(text), [{ text }], text);

test('web addresses become links, with or without http, and the text around them is untouched', () => {
  assert.deepEqual(findLinks('See https://example.com/a?b=1#c, then rest.'), [{ text: 'See ' }, { text: 'https://example.com/a?b=1#c', url: 'https://example.com/a?b=1#c' }, { text: ', then rest.' }]);
  assert.deepEqual(links('example.com/page and www.thing.museum and HTTP://EXAMPLE.org'), [['example.com/page', 'https://example.com/page'], ['www.thing.museum', 'https://www.thing.museum/'], ['HTTP://EXAMPLE.org', 'http://example.org/']]);
  assert.deepEqual(links('(https://en.wikipedia.org/wiki/Saga_(disambiguation))'), [['https://en.wikipedia.org/wiki/Saga_(disambiguation)', 'https://en.wikipedia.org/wiki/Saga_(disambiguation)']]);
  assert.deepEqual(links('one.com\ntwo.co.uk:8080/x!').map(([a]) => a), ['one.com', 'two.co.uk:8080/x']);
  assert.deepEqual(links('\u201chttps://example.com\u201d'), [['https://example.com', 'https://example.com/']]);
  assert.equal(links('https://\u00feing.is/')[0]![0], 'https://\u00feing.is/');
  for (const text of ['a https://x.com b', '', 'plain', 'x.com', ' x.com. ']) assert.equal(findLinks(text).map((p) => p.text).join(''), text);
});

test('ordinary writing, emails and file names are left alone', () => {
  for (const text of ['e.g. this', 'the end.Then more', 'me@example.com', 'notes.md', 'run main.py', 'v1.2.3', '3.14', 'wait...what', 'http://localhost', 'https://', 'example.com@evil', 'javascript:alert(1)', 'ftp://example.com/x']) none(text);
});

test('a link cannot disguise where it goes', () => {
  none('https://bank.com@evil.com/');
  none('https://g\u043e\u043egle.com/'); // two Cyrillic letters
  assert.equal(links('https://example.com/\u202egro.knab')[0]![0], 'https://example.com/');
  const long = `https://bank.com.${'a'.repeat(50)}.${'b'.repeat(50)}.evil.com/login`;
  assert.ok(shortAddress(long).includes('evil.com'), 'the whole site name always shows');
  assert.equal(shortAddress(`https://example.com/${'x'.repeat(200)}`).length, 61);
  assert.equal(shortAddress('https://example.com/short'), 'https://example.com/short');
});

test('a long post full of near-misses is still quick', () => {
  const start = performance.now();
  for (const bit of ['a.', 'a-', 'https://', '(((', '))))', 'a.b@', '.']) findLinks(bit.repeat(Math.ceil(5000 / bit.length)));
  findLinks(`https://x.com/${')'.repeat(4900)}`);
  assert.ok(performance.now() - start < 1500);
});
