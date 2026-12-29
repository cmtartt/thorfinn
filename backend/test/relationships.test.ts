import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, type Person } from './helpers.ts';

const t = setup();
const between = async (a: Person, b: Person) => (await t.call(a, 'GET', `/users/${b.id}`)).body.relationship;

test('follow is one-way, instant and reversible', async () => {
  const [a, b] = [await t.join(), await t.join()];
  assert.equal((await t.call(a, 'PUT', `/users/${b.id}/follow`)).status, 204);
  assert.equal((await t.call(a, 'PUT', `/users/${b.id}/follow`)).status, 204, 'twice is harmless');
  assert.deepEqual(await between(a, b), { following: true, followsYou: false, muted: false, friendship: 'none' });
  assert.equal((await between(b, a)).followsYou, true);
  await t.call(b, 'DELETE', `/me/followers/${a.id}`);
  assert.equal((await between(a, b)).following, false);
  assert.equal((await t.call(a, 'PUT', `/users/${a.id}/follow`)).body.error, 'cannot_target_self');
});

test('friendship needs both people, and brings follows with it', async () => {
  const [a, b] = [await t.join(), await t.join()];
  assert.equal((await t.call(a, 'PUT', `/users/${b.id}/friend`)).body.friendship, 'request_sent');
  assert.equal((await t.call(a, 'PUT', `/users/${b.id}/friend`)).body.friendship, 'request_sent', 'asking twice does not accept');
  assert.equal((await between(b, a)).friendship, 'request_received');
  assert.equal((await t.call(b, 'GET', '/me/friend-requests')).body.items[0].direction, 'received');
  assert.equal((await t.call(b, 'PUT', `/users/${a.id}/friend`)).body.friendship, 'friends');
  assert.deepEqual(await between(a, b), { following: true, followsYou: true, muted: false, friendship: 'friends' });
  await t.call(a, 'DELETE', `/users/${b.id}/follow`);
  assert.equal((await between(a, b)).friendship, 'friends', 'unfollowing keeps the friendship');
  await t.call(a, 'DELETE', `/users/${b.id}/friend`);
  assert.deepEqual(await between(b, a), { following: false, followsYou: false, muted: false, friendship: 'none' });
});

test('declining a request leaves an existing follow alone', async () => {
  const [a, b] = [await t.join(), await t.join()];
  await t.call(a, 'PUT', `/users/${b.id}/follow`);
  await t.call(a, 'PUT', `/users/${b.id}/friend`);
  await t.call(b, 'DELETE', `/users/${a.id}/friend`);
  assert.deepEqual(await between(a, b), { following: true, followsYou: false, muted: false, friendship: 'none' });
});

test('two requests sent at the same moment make a friendship', async () => {
  for (let i = 0; i < 5; i++) {
    const [a, b] = [await t.join(), await t.join()];
    await Promise.all([t.call(a, 'PUT', `/users/${b.id}/friend`), t.call(b, 'PUT', `/users/${a.id}/friend`)]);
    assert.equal((await between(a, b)).friendship, 'friends');
  }
});

test('a block always wins over a follow or request sent at the same moment', async () => {
  for (let i = 0; i < 10; i++) {
    const [a, b] = [await t.join(), await t.join()];
    await Promise.all([
      t.call(b, 'PUT', `/users/${a.id}/follow`), t.call(a, 'PUT', `/users/${b.id}/block`), t.call(b, 'PUT', `/users/${a.id}/friend`),
    ]);
    assert.equal((await t.db.query('select 1 from follows where followed_id = $1', [a.uid])).rowCount, 0);
    assert.equal((await t.db.query('select 1 from friendships where $1 in (user_low_id, user_high_id)', [a.uid])).rowCount, 0);
  }
});

test('unblocking restores sight but not the relationship', async () => {
  const [a, b] = [await t.join(), await t.join()];
  await t.befriend(a, b);
  await t.call(a, 'PUT', `/users/${b.id}/block`);
  await t.call(b, 'DELETE', `/users/${a.id}/block`);
  assert.equal((await t.call(b, 'GET', `/users/${a.id}`)).status, 404, 'the blocked person cannot undo it');
  await t.call(a, 'DELETE', `/users/${b.id}/block`);
  assert.deepEqual(await between(b, a), { following: false, followsYou: false, muted: false, friendship: 'none' });
});

test('nobody can read another person\u2019s lists', async () => {
  const [a, b, admin] = [await t.join(), await t.join(), await t.join('boss', 'admin')];
  await t.call(b, 'PUT', `/users/${a.id}/follow`);
  for (const who of [b, admin]) {
    for (const list of ['followers', 'following', 'friends', 'blocks', 'mutes']) {
      assert.equal((await t.call(who, 'GET', `/users/${a.id}/${list}`)).status, 404);
    }
  }
  assert.equal((await t.call(a, 'GET', '/me/followers')).body.items[0].id, b.id);
});

test('long lists page through everyone exactly once', async () => {
  const star = await t.join();
  const fans = [];
  for (let i = 0; i < 45; i++) fans.push(await t.join('fan'));
  // One statement gives them all the same time: the hardest case for paging.
  await t.db.query('insert into follows (follower_id, followed_id) select unnest($1::uuid[]), $2', [fans.map((f) => f.uid), star.uid]);
  const seen: string[] = [];
  let cursor: string | null = '';
  let pages = 0;
  while (cursor !== null) {
    const { body } = await t.call(star, 'GET', `/me/followers${cursor && `?cursor=${cursor}`}`);
    seen.push(...body.items.map((u: any) => u.id));
    cursor = body.next;
    pages++;
  }
  assert.equal(pages, 3);
  assert.deepEqual(seen.toSorted(), fans.map((f) => f.id).toSorted());
  assert.equal((await t.call(star, 'GET', '/me/followers?cursor=junk')).status, 400);
});
