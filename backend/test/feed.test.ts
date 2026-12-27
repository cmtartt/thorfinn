import assert from 'node:assert/strict';
import { test } from 'node:test';
import { purge } from '../src/purge.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
const say = async (who: Person, body: string, extra: object = { audience: 'everyone' }) => (await t.call(who, 'POST', '/posts', { body, ...extra })).body.id as string;
const feed = async (who: Person) => (await t.call(who, 'GET', '/feed')).body.items as any[];
const bodies = async (who: Person) => (await feed(who)).filter((i) => i.type === 'post').map((i) => i.post.body);
const follow = (a: Person, b: Person) => t.call(a, 'PUT', `/users/${b.id}/follow`);

test('posts need text or a safe link, within limits', async () => {
  const me = await t.join();
  const post = (body: object) => t.call(me, 'POST', '/posts', body).then((r) => r.status);
  assert.equal(await post({ body: 'x', audience: 'everyone' }), 201);
  assert.equal(await post({ linkUrl: 'https://example.com/a', audience: 'friends' }), 201);
  assert.equal(await post({ body: '   ', audience: 'everyone' }), 400);
  assert.equal(await post({ linkUrl: 'javascript:alert(1)', audience: 'everyone' }), 400);
  assert.equal(await post({ body: 'x'.repeat(t.pack.settings.limits.post + 1), audience: 'everyone' }), 400);
  assert.equal(await post({ body: 'x', audience: 'group' }), 400);
  assert.equal(await post({ body: 'x', audience: 'everyone', groupId: me.id }), 400, 'a group post cannot be made public by mistake');
});

test('the feed holds you, people you follow and your groups, newest first', async () => {
  const [me, followed, friend, stranger, groupie] = [await t.join(), await t.join(), await t.join(), await t.join(), await t.join()];
  await follow(me, followed);
  await t.befriend(me, friend);
  const g = (await t.call(followed, 'POST', '/groups', { name: 'New place' })).body.id;
  for (const p of [me, groupie]) await t.call(p, 'PUT', `/groups/${g}/membership`);
  await say(me, 'mine');
  await say(followed, 'followed');
  await say(followed, 'not for me', { audience: 'friends' });
  await say(friend, 'for friends', { audience: 'friends' });
  await say(stranger, 'stranger');
  await say(groupie, 'in group', { audience: 'group', groupId: g });
  await say(groupie, 'outside group');
  assert.deepEqual(await bodies(me), ['in group', 'for friends', 'followed', 'mine']);
  const created = (await feed(me)).find((i) => i.type === 'group_created');
  assert.deepEqual([created.group.name, created.actor.id], ['New place', followed.id]);
  assert.equal((await feed(stranger)).some((i) => i.type === 'group_created'), false);
});

test('mutes, blocks, bans, deletions and unfollows all reach the feed', async () => {
  const mod = await t.join('mod', 'moderator');
  const cases: [string, (me: Person, them: Person, post: string) => Promise<unknown>][] = [
    ['mute', (me, them) => t.call(me, 'PUT', `/users/${them.id}/mute`)],
    ['block', (me, them) => t.call(me, 'PUT', `/users/${them.id}/block`)],
    ['blocked by them', (me, them) => t.call(them, 'PUT', `/users/${me.id}/block`)],
    ['ban', (_me, them) => t.call(mod, 'PUT', `/mod/users/${them.id}/ban`, { reason: 'x' })],
    ['post deleted', (_me, them, p) => t.call(them, 'DELETE', `/posts/${p}`)],
    ['post removed', (_me, _them, p) => t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'x' })],
    ['account deleted', (_me, them) => t.call(them, 'DELETE', '/me')],
    ['unfollow', (me, them) => t.call(me, 'DELETE', `/users/${them.id}/follow`)],
    ['removed as a follower', (me, them) => t.call(them, 'DELETE', `/me/followers/${me.id}`)],
  ];
  for (const [name, act] of cases) {
    const [me, them] = [await t.join(), await t.join()];
    await follow(me, them);
    const p = await say(them, name);
    assert.deepEqual(await bodies(me), [name]);
    await act(me, them, p);
    assert.deepEqual(await bodies(me), [], name);
  }
});

test('a mute also covers shared groups', async () => {
  const [me, them] = [await t.join(), await t.join()];
  const g = (await t.call(me, 'POST', '/groups', { name: 'g' })).body.id;
  await t.call(them, 'PUT', `/groups/${g}/membership`);
  await say(them, 'loud', { audience: 'group', groupId: g });
  assert.deepEqual(await bodies(me), ['loud']);
  await t.call(me, 'PUT', `/users/${them.id}/mute`);
  assert.deepEqual(await bodies(me), []);
  assert.equal((await t.call(me, 'GET', `/groups/${g}/posts`)).body.items.length, 1, 'but not the group page');
});

test('an entry type the server does not know stays out of the feed', async () => {
  const me = await t.join();
  await t.db.query(`insert into feed_items (type, actor_id, subject_id, audience) values ('mystery', $1, $1, 'everyone')`, [me.id]);
  assert.deepEqual(await feed(me), []);
});

test('a long feed pages without gaps or repeats while new posts arrive', async () => {
  const me = await t.join();
  for (let i = 0; i < 45; i++) await say(me, String(i));
  const seen: string[] = [];
  let cursor = '';
  for (;;) {
    const { body } = await t.call(me, 'GET', `/feed${cursor && `?cursor=${cursor}`}`);
    seen.push(...body.items.map((i: any) => i.post.body));
    await say(me, 'late');
    if (!body.next) break;
    cursor = body.next;
  }
  assert.deepEqual(seen, Array.from({ length: 45 }, (_, i) => String(44 - i)));
});

test('comments: order, counts, permission and hidden people', async () => {
  const [author, a, b, outsider] = [await t.join(), await t.join(), await t.join(), await t.join()];
  await t.befriend(author, a); await t.befriend(author, b);
  const p = await say(author, 'talk', { audience: 'friends' });
  const comment = (who: Person, body: string) => t.call(who, 'POST', `/posts/${p}/comments`, { body });
  const first = (await comment(a, 'first')).body.id;
  await comment(b, 'second');
  assert.equal((await comment(outsider, 'nope')).status, 404);
  assert.equal((await t.call(outsider, 'GET', `/posts/${p}/comments`)).status, 404);
  assert.equal((await comment(a, ' ')).status, 400);
  const read = async (who: Person) => (await t.call(who, 'GET', `/posts/${p}/comments`)).body.items.map((c: any) => c.body);
  assert.deepEqual(await read(author), ['first', 'second']);
  await t.call(a, 'PUT', `/users/${b.id}/block`);
  assert.deepEqual(await read(b), ['second']);
  assert.equal((await t.call(b, 'GET', `/posts/${p}`)).body.commentCount, 1, 'the count does not give away a hidden comment');
  assert.equal((await t.call(author, 'GET', `/posts/${p}`)).body.commentCount, 2);
  assert.equal((await t.call(author, 'DELETE', `/comments/${first}`)).body.error, 'not_yours');
  await t.call(author, 'PUT', `/users/${a.id}/block`);
  assert.equal((await t.call(a, 'DELETE', `/comments/${first}`)).status, 204, 'you can delete your own words even when blocked');
});

test('deleted posts and comments are erased after 30 days', async () => {
  const me = await t.join();
  const [old, recent] = [await say(me, 'old'), await say(me, 'recent')];
  for (const p of [old, recent]) await t.call(me, 'DELETE', `/posts/${p}`);
  await t.db.query(`update posts set deleted_at = now() - interval '31 days' where id = $1`, [old]);
  await purge(t.db, t.identity, t.storage);
  const left = await t.db.query('select id from posts where author_id = $1', [me.id]);
  assert.deepEqual(left.rows.map((r) => r.id), [recent]);
});
