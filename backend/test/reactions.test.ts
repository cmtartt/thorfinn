import assert from 'node:assert/strict';
import { test } from 'node:test';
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

test('nobody is told who reacted, and blocking someone does not give it away', async () => {
  const [author, fan, mod] = [await t.join(), await t.join('fan'), await t.join('mod', 'moderator')];
  const p = await t.post(author, 'everyone');
  await react(fan, `/posts/${p}`, first);
  for (const who of [author, mod]) for (const path of [`/posts/${p}`, `/feed?view=firehose`, `/users/${author.id}/posts`]) {
    const { text } = await t.call(who, 'GET', path);
    assert.ok(!text.includes(fan.id) && !text.includes(fan.handle), path);
  }
  for (const path of [`/posts/${p}/reaction`, `/posts/${p}/reactions`]) assert.equal((await t.call(author, 'GET', path)).status, 404);
  await t.call(author, 'PUT', `/users/${fan.id}/block`);
  assert.deepEqual(await on(author, p), [{ [first]: 1 }, null], 'the number must not move');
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
