import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAMES } from '../src/modules/reactions.ts';
import { purge } from '../src/purge.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
const [first, second] = t.pack.reactions.map((r) => r.id) as [string, string];
const react = (who: Person, path: string, reaction: string) => t.call(who, 'PUT', `${path}/reaction`, { reaction });
const on = async (who: Person, post: string) => { const { reactions, yourReaction } = (await t.call(who, 'GET', `/posts/${post}`)).body; return [reactions, yourReaction]; };

test('one reaction each: set it, change it, take it back', async () => {
  const [author, a, b] = [await t.join(), await t.join(), await t.join()];
  const p = await t.post(author, 'everyone');
  assert.deepEqual(await on(a, p), [{}, null]);
  assert.equal((await react(a, `/posts/${p}`, first)).status, 204);
  assert.equal((await react(a, `/posts/${p}`, first)).status, 204, 'twice counts once');
  await react(b, `/posts/${p}`, first);
  assert.deepEqual(await on(a, p), [{ [first]: 2 }, first]);
  await react(a, `/posts/${p}`, second);
  assert.deepEqual(await on(a, p), [{ [first]: 1, [second]: 1 }, second]);
  assert.deepEqual(await on(author, p), [{ [first]: 1, [second]: 1 }, null], 'everyone sees the counts');
  assert.equal((await t.call(a, 'DELETE', `/posts/${p}/reaction`)).status, 204);
  assert.deepEqual(await on(a, p), [{ [first]: 1 }, null]);
  assert.equal((await react(a, `/posts/${p}`, 'dislike')).status, 400, 'only what the pack lists');
  const c = await t.comment(author, p);
  await react(b, `/comments/${c}`, second);
  const [shown] = (await t.call(a, 'GET', `/posts/${p}/comments`)).body.items;
  assert.deepEqual([shown.reactions, shown.yourReaction], [{ [second]: 1 }, null]);
});

const who = async (viewer: Person, path: string) => Object.fromEntries((await t.call(viewer, 'GET', `${path}/reactions`)).body.items.map((i: any) => [i.reaction, [i.people.map((p: any) => p.handle), i.others]]));

test('anyone who can see it can ask who reacted, and only by asking', async () => {
  const [author, a, b, reader] = [await t.join(), await t.join(), await t.join(), await t.join()];
  const p = await t.post(author, 'everyone');
  const c = await t.comment(author, p);
  assert.deepEqual(await who(reader, `/posts/${p}`), {});
  for (const path of [`/posts/${p}`, `/comments/${c}`]) {
    await react(a, path, first);
    await react(b, path, first);
    assert.deepEqual(await who(reader, path), { [first]: [[b.handle, a.handle], false] }, 'newest first');
    await react(b, path, second);
    assert.deepEqual(await who(reader, path), { [first]: [[a.handle], false], [second]: [[b.handle], false] });
    await t.call(b, 'DELETE', `${path}/reaction`);
    assert.deepEqual(await who(reader, path), { [first]: [[a.handle], false] });
  }
  for (const path of [`/posts/${p}`, '/feed?view=firehose', `/users/${author.id}/posts`, `/posts/${p}/comments`]) {
    const { text } = await t.call(reader, 'GET', path);
    assert.ok(!text.includes(a.id) && !text.includes(a.handle), `${path} gives only counts`);
  }
});

test('who reacted is hidden from people who cannot see the post', async () => {
  const [author, friend, outsider] = [await t.join(), await t.join(), await t.join()];
  await t.befriend(author, friend);
  const p = await t.post(author, 'friends');
  const c = await t.comment(author, p);
  await react(friend, `/posts/${p}`, first);
  for (const path of [`/posts/${p}`, `/comments/${c}`, '/posts/00000000000']) {
    assert.equal((await t.call(outsider, 'GET', `${path}/reactions`)).status, 404);
  }
  assert.deepEqual(await who(author, `/posts/${p}`), { [first]: [[friend.handle], false] });
});

test('a block hides the name both ways, but never moves the number', async () => {
  const [author, a, b, reader] = [await t.join(), await t.join(), await t.join(), await t.join()];
  const p = await t.post(author, 'everyone');
  for (const x of [a, b]) await react(x, `/posts/${p}`, first);
  await t.call(a, 'PUT', `/users/${b.id}/block`);
  assert.deepEqual(await who(a, `/posts/${p}`), { [first]: [[a.handle], true] });
  assert.deepEqual(await who(b, `/posts/${p}`), { [first]: [[b.handle], true] });
  assert.deepEqual(await who(reader, `/posts/${p}`), { [first]: [[b.handle, a.handle], false] });
  for (const x of [a, b]) assert.deepEqual((await on(x, p))[0], { [first]: 2 });
});

test('reactions from before names were shown stay unnamed until they are changed', async () => {
  const [author, old, fresh] = [await t.join(), await t.join(), await t.join()];
  const p = await t.post(author, 'everyone');
  await react(old, `/posts/${p}`, first);
  await t.db.query('update post_reactions set named = false where user_id = $1', [old.uid]);
  assert.deepEqual(await who(author, `/posts/${p}`), { [first]: [[], true] });
  await react(fresh, `/posts/${p}`, first);
  assert.deepEqual(await who(author, `/posts/${p}`), { [first]: [[fresh.handle], true] });
  await react(old, `/posts/${p}`, second);
  assert.deepEqual(await who(author, `/posts/${p}`), { [first]: [[fresh.handle], false], [second]: [[old.handle], false] });
});

test('a long list of names is cut short', async () => {
  const author = await t.join();
  const p = await t.post(author, 'everyone');
  for (let i = 0; i < NAMES; i++) await react(await t.join(), `/posts/${p}`, first);
  const [names, others] = (await who(author, `/posts/${p}`))[first] as [string[], boolean];
  assert.deepEqual([names.length, others], [NAMES, false]);
  await react(await t.join(), `/posts/${p}`, first);
  const [more, cut] = (await who(author, `/posts/${p}`))[first] as [string[], boolean];
  assert.deepEqual([more.length, cut], [NAMES, true]);
});

test('you can only react to what you can see, but can always take yours back', async () => {
  const [author, friend, outsider] = [await t.join(), await t.join(), await t.join()];
  await t.befriend(author, friend);
  const p = await t.post(author, 'friends');
  const c = await t.comment(author, p);
  for (const path of [`/posts/${p}`, `/comments/${c}`, '/posts/00000000000']) assert.equal((await react(outsider, path, first)).status, 404);
  await react(friend, `/posts/${p}`, first);
  await t.call(friend, 'DELETE', `/users/${author.id}/friend`);
  assert.equal((await react(friend, `/posts/${p}`, second)).status, 404);
  assert.equal((await t.call(friend, 'DELETE', `/posts/${p}/reaction`)).status, 204);
  assert.deepEqual(await on(author, p), [{}, null]);
});

test('reactions from banned and deleted people stop counting, then go for good', async () => {
  const [author, banned, gone, mod] = [await t.join(), await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const p = await t.post(author, 'everyone');
  const c = await t.comment(author, p);
  for (const who of [banned, gone]) { await react(who, `/posts/${p}`, first); await react(who, `/comments/${c}`, first); }
  await t.call(mod, 'PUT', `/mod/users/${banned.id}/ban`, { reason: 'x' });
  assert.deepEqual(await on(author, p), [{ [first]: 1 }, null]);
  assert.deepEqual(await who(author, `/posts/${p}`), { [first]: [[gone.handle], false] }, 'nor are they named');
  await t.call(gone, 'DELETE', '/me');
  assert.deepEqual(await on(author, p), [{}, null]);
  await purge(t.db, t.identity, t.storage);
  for (const table of ['post_reactions', 'comment_reactions']) assert.equal((await t.db.query(`select 1 from ${table} where user_id = $1`, [gone.uid])).rowCount, 0);
  await t.call(mod, 'DELETE', `/mod/users/${banned.id}/ban`);
  assert.deepEqual(await on(author, p), [{ [first]: 1 }, null], 'lifting a ban brings theirs back');
});

test('reactions never change the order of a feed', async () => {
  const [author, fan] = [await t.join(), await t.join()];
  const [older, newer] = [await t.post(author, 'everyone'), await t.post(author, 'everyone')];
  await react(fan, `/posts/${older}`, first);
  assert.deepEqual((await t.call(author, 'GET', '/feed')).body.items.map((p: any) => p.id), [newer, older]);
});
