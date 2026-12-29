import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, type Person } from './helpers.ts';

const t = setup();
const make = async (owner: Person, name = 'Group') => (await t.call(owner, 'POST', '/groups', { name })).body.id as string;
const join = (who: Person, g: string) => t.call(who, 'PUT', `/groups/${g}/membership`);
const members = async (who: Person, g: string) =>
  Object.fromEntries((await t.call(who, 'GET', `/groups/${g}/members`)).body.items.map((m: any) => [m.id, m.role]));

test('create, find, join, post and leave', async () => {
  const [owner, m, outsider] = [await t.join(), await t.join(), await t.join()];
  const g = await make(owner, '100% River_Folk');
  assert.equal((await t.call(outsider, 'GET', '/groups?query=100% river_')).body.items[0].id, g);
  assert.deepEqual((await t.call(outsider, 'GET', '/groups?query=100x')).body.items, []);
  assert.equal((await t.call(outsider, 'GET', `/groups/${g}`)).body.yourRole, null);
  assert.equal((await join(m, g)).status, 200);
  assert.equal((await join(m, g)).status, 200, 'twice is harmless');
  const post = await t.call(m, 'POST', '/posts', { body: 'hi', audience: 'group', groupId: g });
  assert.equal(post.status, 201);
  assert.equal(post.body.group.name, '100% River_Folk');
  assert.equal((await t.call(owner, 'GET', `/groups/${g}/posts`)).body.items.length, 1);
  for (const path of ['members', 'posts']) assert.equal((await t.call(outsider, 'GET', `/groups/${g}/${path}`)).status, 404);
  assert.equal((await t.call(outsider, 'POST', '/posts', { body: 'hi', audience: 'group', groupId: g })).status, 404);
  assert.equal((await t.call(m, 'DELETE', `/groups/${g}/membership`)).status, 204);
  assert.equal(await t.sees(m, (await t.post(owner, 'group', g))), false);
  assert.equal((await t.call(m, 'POST', '/posts', { body: 'hi', audience: 'group', groupId: g })).status, 404);
  assert.equal((await t.call(owner, 'DELETE', `/groups/${g}/membership`)).body.error, 'owner_must_transfer');
});

test('roles: who may do what, and moderators have no powers in other groups', async () => {
  const [owner, mod, mod2, m, otherOwner] = [await t.join(), await t.join(), await t.join(), await t.join(), await t.join()];
  const [g, other] = [await make(owner), await make(otherOwner)];
  for (const p of [mod, mod2, m]) { await join(p, g); await join(p, other); }
  for (const p of [mod, mod2]) assert.equal((await t.call(owner, 'PATCH', `/groups/${g}/members/${p.id}`, { role: 'moderator' })).status, 204);
  const reason = { reason: 'x' };
  for (const [who, method, path, body, error] of [
    [m, 'PATCH', `/groups/${g}`, { name: 'z' }, 'group_staff_only'], [mod, 'PATCH', `/groups/${g}`, { name: 'z' }, 'group_staff_only'],
    [mod, 'DELETE', `/groups/${g}`, undefined, 'group_staff_only'], [m, 'GET', `/groups/${g}/bans`, undefined, 'group_staff_only'],
    [mod, 'PATCH', `/groups/${g}/members/${m.id}`, { role: 'moderator' }, 'group_staff_only'],
    [m, 'PUT', `/groups/${g}/bans/${mod.id}`, reason, 'group_staff_only'],
    [mod, 'PUT', `/groups/${g}/bans/${mod2.id}`, reason, 'group_owner_only'],
    [mod, 'PUT', `/groups/${g}/bans/${owner.id}`, reason, 'group_owner_only'],
    [mod, 'PUT', `/groups/${other}/bans/${m.id}`, reason, 'group_staff_only'],
  ] as const) assert.equal((await t.call(who, method, path, body)).body.error, error, `${method} ${path}`);

  const [here, there] = [await t.post(m, 'group', g), await t.post(m, 'group', other)];
  const publicPost = await t.post(m, 'everyone');
  assert.equal((await t.call(mod, 'DELETE', `/posts/${here}`)).status, 204);
  assert.equal((await t.call(mod, 'DELETE', `/posts/${there}`)).body.error, 'not_yours');
  assert.equal((await t.call(mod, 'DELETE', `/posts/${publicPost}`)).body.error, 'not_yours');
  assert.equal(await t.sees(m, here), false);
});

test('ownership moves to exactly one person', async () => {
  const [a, b] = [await t.join(), await t.join()];
  const g = await make(a);
  assert.equal((await t.call(a, 'PATCH', `/groups/${g}/members/${b.id}`, { role: 'owner' })).status, 404, 'members only');
  await join(b, g);
  assert.equal((await t.call(a, 'PATCH', `/groups/${g}/members/${b.id}`, { role: 'owner' })).status, 204);
  assert.deepEqual(await members(a, g), { [a.id]: 'moderator', [b.id]: 'owner' });
});

test('a group ban removes, keeps out, is explained, and can be lifted', async () => {
  const [owner, m, friend] = [await t.join(), await t.join(), await t.join()];
  const g = await make(owner);
  await join(m, g);
  await t.befriend(m, friend);
  assert.equal((await t.call(owner, 'PUT', `/groups/${g}/bans/${m.id}`, { reason: 'Spam' })).status, 204);
  assert.deepEqual([(await join(m, g)).status, (await join(m, g)).body], [403, { error: 'group_banned', reason: 'Spam' }]);
  assert.equal((await t.call(friend, 'GET', `/users/${m.id}`)).status, 200, 'the rest of the site is unaffected');
  assert.equal((await t.call(owner, 'GET', `/groups/${g}/bans`)).body.items[0].id, m.id);
  assert.equal((await t.call(owner, 'DELETE', `/groups/${g}/bans/${m.id}`)).status, 204);
  assert.deepEqual(await members(owner, g), { [owner.id]: 'owner' }, 'lifting a ban does not rejoin them');
  assert.equal((await join(m, g)).status, 200);
});

test('joining and being banned at the same moment never leaves a banned member inside', async () => {
  const owner = await t.join();
  const g = await make(owner);
  for (let i = 0; i < 12; i++) {
    const m = await t.join();
    await Promise.all([join(m, g), t.call(owner, 'PUT', `/groups/${g}/bans/${m.id}`, { reason: 'x' }), join(m, g)]);
    assert.equal((await t.db.query('select 1 from group_members where user_id = $1', [m.uid])).rowCount, 0);
  }
});

test('handing over a group while the new owner deletes their account never strands it', async () => {
  for (let i = 0; i < 8; i++) {
    const [a, b] = [await t.join(), await t.join()];
    const g = await make(a);
    await join(b, g);
    await Promise.all([t.call(a, 'PATCH', `/groups/${g}/members/${b.id}`, { role: 'owner' }), t.call(b, 'DELETE', '/me')]);
    assert.deepEqual(await members(a, g), { [a.id]: 'owner' });
  }
});

test('blocked people are missing from member lists, except to the group\u2019s staff', async () => {
  const [owner, a, b] = [await t.join(), await t.join(), await t.join()];
  const g = await make(owner);
  await join(a, g); await join(b, g);
  await t.call(a, 'PUT', `/users/${b.id}/block`);
  await t.call(a, 'PUT', `/users/${owner.id}/block`);
  assert.equal((await members(b, g))[a.id], undefined);
  assert.equal((await members(a, g))[b.id], undefined);
  assert.equal((await members(owner, g))[a.id], 'member');
  assert.equal((await t.call(owner, 'PUT', `/groups/${g}/bans/${a.id}`, { reason: 'x' })).status, 204, 'blocking staff is no shield');
});

test('a deleted group disappears along with its posts', async () => {
  const [owner, m] = [await t.join(), await t.join()];
  const g = await make(owner, 'Doomed');
  await join(m, g);
  const p = await t.post(m, 'group', g);
  assert.equal((await t.call(owner, 'DELETE', `/groups/${g}`)).status, 204);
  for (const path of [`/groups/${g}`, `/groups/${g}/posts`, `/posts/${p}`]) assert.equal((await t.call(owner, 'GET', path)).status, 404);
  assert.deepEqual((await t.call(m, 'GET', '/groups?query=doomed')).body.items, []);
  assert.equal((await join(m, g)).status, 404);
});
