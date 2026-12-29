import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './helpers.ts';

const t = setup();
const ban = { reason: 'Broke the rules', internalNote: 'SECRET-NOTE' };

test('members cannot reach any staff endpoint', async () => {
  const [m, target, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  for (const [method, path, body] of [
    ['PUT', `/mod/users/${target.id}/ban`, ban], ['DELETE', `/mod/users/${target.id}/ban`], ['GET', '/mod/log'],
    ['GET', '/invites'], ['POST', '/invites'], ['DELETE', `/invites/${target.id}`],
    ['PATCH', `/admin/users/${m.id}/role`, { role: 'admin' }],
  ] as const) {
    assert.deepEqual((await t.call(m, method, path, body)).body, { error: 'not_found' }, `${method} ${path}`);
  }
  assert.equal((await t.call(mod, 'PATCH', `/admin/users/${target.id}/role`, { role: 'moderator' })).status, 404);
  assert.equal((await t.db.query(`select 1 from bans`)).rowCount, 0);
});

test('a ban stops an open session, hides everything, and lifting it restores everything', async () => {
  const [mod, target, viewer] = [await t.join('mod', 'moderator'), await t.join(), await t.join()];
  await t.befriend(target, viewer);
  const p = await t.post(target, 'everyone');
  const c = await t.comment(target, await t.post(viewer, 'everyone'));
  assert.equal((await t.call(target, 'GET', '/me')).status, 200);
  assert.equal((await t.call(mod, 'PUT', `/mod/users/${target.id}/ban`, {})).status, 400, 'a reason is required');
  assert.equal((await t.call(mod, 'PUT', `/mod/users/${target.id}/ban`, ban)).status, 204);

  for (const [method, path] of [['GET', '/me'], ['PATCH', '/me'], ['GET', '/me/friends'], ['PUT', `/users/${viewer.id}/follow`]] as const) {
    const res = await t.call(target, method, path, method === 'PATCH' ? { bio: 'x' } : undefined);
    assert.deepEqual([res.status, res.body.error, res.body.reason], [403, 'banned', ban.reason]);
    assert.equal(res.body.appealTo, t.pack.content.appealContact);
    assert.ok(!res.text.includes('SECRET-NOTE'));
  }
  assert.equal(await t.sees(viewer, p), false);
  assert.equal(await t.seesComment(viewer, c), false);
  assert.equal((await t.call(viewer, 'GET', `/users/${target.id}`)).status, 404);
  assert.deepEqual((await t.call(viewer, 'GET', '/me/friends')).body.items, []);
  assert.equal((await t.call(mod, 'PUT', `/mod/users/${target.id}/ban`, ban)).body.error, 'already_banned');

  assert.equal((await t.call(mod, 'DELETE', `/mod/users/${target.id}/ban`)).status, 204);
  assert.equal((await t.call(target, 'GET', '/me')).status, 200);
  assert.equal(await t.sees(viewer, p), true);
  assert.equal(await t.seesComment(viewer, c), true);
  assert.equal((await t.call(viewer, 'GET', '/me/friends')).body.items.length, 1);
  const actions = (await t.call(mod, 'GET', '/mod/log')).body.items.filter((l: any) => l.targetId === target.id).map((l: any) => l.action);
  assert.deepEqual(actions, ['site_unban', 'site_ban']);
});

test('a banned person can still delete their account', async () => {
  const [mod, target] = [await t.join('mod', 'moderator'), await t.join()];
  await t.call(mod, 'PUT', `/mod/users/${target.id}/ban`, ban);
  assert.equal((await t.call(target, 'DELETE', '/me')).status, 204);
  assert.equal((await t.db.query('select 1 from bans where user_id = $1', [target.uid])).rowCount, 1, 'the record stays');
});

test('a ban with an end date runs out, and does not block a new one', async () => {
  const [mod, target] = [await t.join('mod', 'moderator'), await t.join()];
  await t.db.query(`insert into bans (user_id, reason, issued_by, expires_at) values ($1, 'x', $2, now() - interval '1 minute')`, [target.uid, mod.uid]);
  assert.equal((await t.call(target, 'GET', '/me')).status, 200);
  assert.equal((await t.call(mod, 'PUT', `/mod/users/${target.id}/ban`, ban)).status, 204);
  assert.equal((await t.call(target, 'GET', '/me')).status, 403);
});

test('only admins can act on staff', async () => {
  const [admin, mod, mod2] = [await t.join('adm', 'admin'), await t.join('mod', 'moderator'), await t.join('mod', 'moderator')];
  assert.equal((await t.call(mod, 'PUT', `/mod/users/${mod2.id}/ban`, ban)).body.error, 'admins_only');
  assert.equal((await t.call(mod, 'PUT', `/mod/users/${admin.id}/ban`, ban)).body.error, 'admins_only');
  assert.equal((await t.call(mod, 'PUT', `/mod/users/${mod.id}/ban`, ban)).body.error, 'cannot_target_self');
  assert.equal((await t.call(admin, 'PUT', `/mod/users/${mod2.id}/ban`, ban)).status, 204);
  assert.equal((await t.call(admin, 'PATCH', `/admin/users/${mod.id}/role`, { role: 'member' })).status, 204);
  assert.equal((await t.call(mod, 'GET', '/mod/log')).status, 404, 'a removed moderator loses access at once');
});

test('the site can never lose its last admin', async () => {
  await t.db.query(`update users set role = 'member' where role = 'admin'`);
  const a = await t.join('last', 'admin');
  assert.equal((await t.call(a, 'DELETE', '/me')).body.error, 'last_admin');
  for (let i = 0; i < 24; i++) {
    await t.db.query(`update bans set lifted_at = now() where lifted_at is null`);
    await t.db.query(`update users set role = 'member' where role = 'admin'`);
    const [x, y] = [await t.join('duel', 'admin'), await t.join('duel', 'admin')];
    const banEach = (p: typeof x, q: typeof x) => t.call(p, 'PUT', `/mod/users/${q.id}/ban`, ban);
    const demote = (p: typeof x, q: typeof x) => t.call(p, 'PATCH', `/admin/users/${q.id}/role`, { role: 'member' });
    const leave = (p: typeof x) => t.call(p, 'DELETE', '/me');
    await Promise.all([
      () => [banEach(x, y), banEach(y, x)], () => [demote(x, y), demote(y, x)],
      () => [leave(x), leave(y)], () => [banEach(x, y), leave(x)],
    ][i % 4]!());
    const { rows } = await t.db.query(`select count(*)::int as n from users where role = 'admin' and is_active(id)`);
    assert.equal(rows[0].n, 1);
  }
});

test('the moderation log cannot be rewritten', async () => {
  const [mod, target] = [await t.join('mod', 'moderator'), await t.join()];
  await t.call(mod, 'PUT', `/mod/users/${target.id}/ban`, ban);
  await assert.rejects(t.db.query(`update moderation_log set reason = 'nothing to see'`), /cannot be changed/);
  await assert.rejects(t.db.query('delete from moderation_log'), /cannot be changed/);
});
