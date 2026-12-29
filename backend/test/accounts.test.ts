import assert from 'node:assert/strict';
import { test } from 'node:test';
import { privacyVersion } from '../../packs/privacy.ts';
import { tx } from '../src/db.ts';
import { holdInvite, spendInvite } from '../src/modules/invites.ts';
import { purge } from '../src/purge.ts';
import { setup } from './helpers.ts';

const t = setup((pack) => { pack.settings.inviteOnly = true; }); // open sign-up has its own file
const form = (handle: string, inviteCode?: string) => ({ handle, displayName: handle, confirmsMinimumAge: true, confirmsPrivacy: privacyVersion(t.pack.content.privacyNote), inviteCode });

test('sign-up needs a valid sign-in, a confirmed age and a usable invite', async () => {
  assert.equal((await t.raw('POST', '/v1/signup', {}, form('nobody', await t.invite()))).status, 401);
  assert.equal((await t.call('forged', 'POST', '/signup', form('nobody', await t.invite()))).status, 401);
  assert.equal((await t.call('t-n1', 'POST', '/signup', { ...form('nobody', await t.invite()), confirmsMinimumAge: false })).status, 400);
  assert.equal((await t.call('t-n1', 'POST', '/signup', form('nobody'))).status, 400);
  assert.equal((await t.call('t-n1', 'GET', '/me')).body.error, 'no_account');
});

test('nobody joins without confirming the current privacy note, and the exact wording is kept', async () => {
  const code = await t.invite();
  const { confirmsPrivacy, ...without } = form('reader_one', code);
  assert.equal((await t.call('t-reader', 'POST', '/signup', without)).status, 400);
  assert.equal((await t.call('t-reader', 'POST', '/signup', { ...without, confirmsPrivacy: privacyVersion('an older note') })).body.error, 'privacy_changed');
  assert.equal((await t.call('t-reader', 'POST', '/signup', { ...without, confirmsPrivacy })).status, 201);
  const { rows } = await t.db.query(
    `select n.body, u.privacy_confirmed_at from users u join privacy_notes n on n.version = u.privacy_version where handle = 'reader_one'`);
  assert.equal(rows[0].body, t.pack.content.privacyNote);
  assert.ok(Date.now() - rows[0].privacy_confirmed_at < 60_000);
  assert.notEqual(privacyVersion('Kept 30 days.'), privacyVersion('Kept 31 days.'));
});

test('used, expired, revoked and made-up invites are refused', async () => {
  const admin = await t.join('inviter', 'admin');
  const used = await t.invite();
  assert.equal((await t.call('t-first', 'POST', '/signup', form('first_in', used))).status, 201);
  const expired = await t.invite();
  await t.db.query(`update invites set expires_at = now() - interval '1 second' where used_at is null and revoked_at is null`);
  const revoked = (await t.call(admin, 'POST', '/invites')).body;
  assert.equal((await t.call(admin, 'DELETE', `/invites/${revoked.id}`)).status, 204);
  for (const code of [used, expired, revoked.code, 'made-up']) {
    const res = await t.call('t-second', 'POST', '/signup', form('second_in', code));
    assert.deepEqual([res.status, res.body], [403, { error: 'invalid_invite' }]);
  }
});

test('one invite used by many people at once admits exactly one', async () => {
  const code = await t.invite();
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => t.call(`t-race${i}`, 'POST', '/signup', form(`race_${i}`, code))));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal((await t.db.query(`select 1 from users where handle like 'race%'`)).rowCount, 1, 'losers leave nothing behind');
});

test('a second person waits for the first to finish with an invite, then is refused', async () => {
  const [code, winner] = [await t.invite(), await t.join()];
  let second: Promise<unknown> | undefined;
  let settled = false;
  await tx(t.db, async (q) => {
    const { id } = await holdInvite(q, code);
    second = tx(t.db, (other) => holdInvite(other, code)).then(() => 'let in', (e) => e.code).finally(() => { settled = true; });
    await new Promise((done) => setTimeout(done, 150));
    assert.equal(settled, false, 'the second person should be waiting');
    await spendInvite(q, id, winner.uid);
    await assert.rejects(spendInvite(q, id, winner.uid), /invalid_invite/);
  });
  assert.equal(await second, 'invalid_invite');
});

test('handles are unique whatever the case, some are reserved, and a failed try keeps the invite', async () => {
  const taken = await t.join('Taken');
  const admin = await t.join('handles', 'admin');
  const { code } = (await t.call(admin, 'POST', '/invites')).body;
  for (const h of [taken.handle.toUpperCase(), 'Admin', t.pack.content.officialAccountHandle]) {
    assert.equal((await t.call('t-dup', 'POST', '/signup', form(h, code))).body.error, 'handle_unavailable');
  }
  assert.equal((await t.call('t-dup', 'POST', '/signup', form('fresh_name', code))).status, 201);
});

test('new members follow the official account', async () => {
  const handle = t.pack.content.officialAccountHandle;
  const { body } = await t.call('t-official', 'POST', '/signup', form(handle, await t.invite()));
  const newcomer = await t.join();
  assert.deepEqual((await t.call(newcomer, 'GET', '/me/following')).body.items.map((u: any) => u.id), [body.id]);
});

test('sign-up attempts are rate-limited', async () => {
  const codes = [];
  for (let i = 0; i < 12; i++) codes.push((await t.call('t-guesser', 'POST', '/signup', form('guesser', 'wrong'))).status);
  assert.deepEqual([codes[9], codes[10]], [403, 429]);
});

test('profiles can be edited within the pack\u2019s limits, and only known fields are accepted', async () => {
  const me = await t.join();
  assert.equal((await t.call(me, 'PATCH', '/me', { bio: 'Hi' })).body.bio, 'Hi');
  assert.equal((await t.call(me, 'PATCH', '/me', { bio: 'x'.repeat(t.pack.settings.limits.bio + 1) })).status, 400);
  assert.equal((await t.call(me, 'PATCH', '/me', { role: 'admin' })).status, 400);
  assert.equal((await t.raw('PATCH', '/v1/me', { authorization: `Bearer ${me.token}` }, '{broken')).status, 400);
});

test('web sessions use a protected cookie and refuse changes from other sites', async () => {
  const me = await t.join();
  const res = await t.raw('POST', '/v1/session', { authorization: `Bearer ${me.token}` });
  const set = res.headers.get('set-cookie')!;
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax']) assert.ok(set.includes(flag));
  const cookie = set.split(';')[0]!;
  assert.equal((await t.raw('GET', '/v1/me', { cookie })).status, 200);
  assert.equal((await t.raw('PATCH', '/v1/me', { cookie }, { bio: 'x' })).body.error, 'wrong_origin');
  assert.equal((await t.raw('PATCH', '/v1/me', { cookie, origin: 'https://evil.example' }, { bio: 'x' })).body.error, 'wrong_origin');
  assert.equal((await t.raw('DELETE', '/v1/me', { cookie })).body.error, 'wrong_origin');
  assert.equal((await t.raw('PATCH', '/v1/me', { cookie, origin: t.pack.identity.webOrigin }, { bio: 'x' })).status, 200);
  assert.equal((await t.raw('GET', '/v1/me', { origin: 'https://evil.example' })).headers.get('access-control-allow-origin'), null);
});

test('a web session renews itself, only for our own site, and ends for good at sign-out', async () => {
  const me = await t.join();
  const origin = t.pack.identity.webOrigin;
  const start = await t.raw('POST', '/v1/session', { authorization: `Bearer ${me.token}` }, { refreshToken: `refresh-${me.token}` });
  const [session, refresh] = start.headers.getSetCookie().map((c) => c.split(';')[0]!);
  assert.ok(start.headers.getSetCookie().every((c) => /HttpOnly/.test(c) && /Secure/.test(c)));
  assert.equal((await t.raw('POST', '/v1/session/refresh', { cookie: refresh! })).body.error, 'wrong_origin');
  assert.equal((await t.raw('POST', '/v1/session/refresh', { cookie: refresh!, origin: 'https://evil.example' })).body.error, 'wrong_origin');
  const renewed = await t.raw('POST', '/v1/session/refresh', { cookie: refresh!, origin });
  assert.equal(renewed.headers.getSetCookie()[0]!.split(';')[0], session);
  assert.equal((await t.raw('DELETE', '/v1/session', { cookie: refresh! })).body.error, 'wrong_origin', 'nobody else can sign you out');
  assert.equal((await t.raw('DELETE', '/v1/session', { cookie: refresh!, origin })).status, 204);
  assert.equal((await t.raw('POST', '/v1/session/refresh', { cookie: refresh!, origin })).status, 401);
  assert.equal((await t.raw('POST', '/v1/session/refresh', { origin })).status, 401);
});

test('deleting an account hides it at once, then erases it', async () => {
  const [gone, friend, heir, newer] = [await t.join('gone'), await t.join(), await t.join(), await t.join()];
  await t.call(gone, 'PATCH', '/me', { bio: 'private words' });
  await t.befriend(gone, friend);
  const g = await t.group(gone, [[newer, 'member'], [heir, 'moderator']]);
  const lonely = await t.group(gone);
  const p = await t.post(gone, 'everyone');
  const theirs = await t.post(friend, 'everyone');
  const c = await t.comment(gone, theirs);
  await t.comment(friend, p);
  assert.equal(await t.sees(friend, p), true);

  assert.equal((await t.call(gone, 'DELETE', '/me')).status, 204);
  assert.equal((await t.call(gone, 'GET', '/me')).body.error, 'account_deleted');
  assert.equal(await t.sees(friend, p), false);
  assert.equal(await t.seesComment(friend, c), false);
  assert.equal((await t.call(friend, 'GET', `/users/${gone.id}`)).status, 404);
  assert.deepEqual((await t.call(friend, 'GET', '/me/friends')).body.items, []);
  const roles = await t.db.query('select user_id, role from group_members where group_id = $1', [await t.uuid('group', g)]);
  assert.equal(roles.rows.find((r) => r.role === 'owner').user_id, heir.uid, 'the moderator inherits before a member');
  assert.ok((await t.db.query('select deleted_at from groups where id = $1', [await t.uuid('group', lonely)])).rows[0].deleted_at);

  assert.deepEqual(await purge(t.db, t.identity, t.storage), { purged: 1, failed: 0 });
  assert.ok(t.erasedIdentities.includes(gone.token));
  const left = (await t.db.query('select * from users where id = $1', [gone.uid])).rows[0];
  assert.deepEqual([left.handle, left.auth_provider_id, left.display_name, left.bio], [null, null, '', '']);
  for (const table of ['posts', 'comments']) {
    assert.equal((await t.db.query(`select 1 from ${table} where author_id = $1`, [gone.uid])).rowCount, 0);
  }
  assert.deepEqual(await purge(t.db, t.identity, t.storage), { purged: 0, failed: 0 });
});

test('an erasure that fails is retried, not forgotten', async () => {
  const stuck = await t.join('stuck');
  await t.call(stuck, 'DELETE', '/me');
  const log = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await purge(t.db, t.identity, t.storage), { purged: 0, failed: 1 });
    assert.deepEqual(await purge(t.db, t.identity, t.storage), { purged: 0, failed: 1 });
  } finally { console.error = log; }
});
