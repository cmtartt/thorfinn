import assert from 'node:assert/strict';
import { test } from 'node:test';
import { API, TOKEN_PER_MINUTE, TOKEN_PREFIX } from '../../packs/api.ts';
import { defaultMessages } from '../../packs/messages.ts';
import { purge } from '../src/purge.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
const make = async (who: Person, access = 'write', extra = {}) => (await t.call(who, 'POST', '/admin/tokens', { name: 'Test script', access, ...extra })).body as { id: string; token: string; expiresAt: string };
/** Gives someone a picture, and returns its ID. The file itself is JSON, so the API can hand it to these tests. */
async function picture(who: Person) {
  const { rows } = await t.db.query(`insert into media (owner_id, purpose, content_type, width, height, bytes) values ($1, 'avatar', 'image/webp', 1, 1, 1) returning id, public_id`, [who.uid]);
  await t.db.query('update users set avatar_id = $2 where id = $1', [who.uid, rows[0].id]);
  await t.storage.put(rows[0].id, Buffer.from('{}'));
  return rows[0].public_id as string;
}
const fresh = () => t.join('adm', 'admin');

test('admins make tokens, which are shown once and stored only as a hash', async () => {
  const [admin, other, mod, member] = [await fresh(), await fresh(), await t.join('mod', 'moderator'), await t.join()];
  for (const who of [mod, member]) for (const [method, path] of [['GET', '/admin/tokens'], ['POST', '/admin/tokens'], ['DELETE', '/admin/tokens/00000000000']] as const) {
    assert.deepEqual((await t.call(who, method, path, method === 'POST' ? { name: 'x' } : undefined)).body, { error: 'not_found' });
  }
  const { token, id, expiresAt } = await make(admin, 'read');
  assert.match(token, new RegExp(`^${TOKEN_PREFIX}[\\w-]{43}$`));
  assert.equal(Math.round((new Date(expiresAt).getTime() - Date.now()) / 86_400_000), 90, '90 days unless told otherwise');
  const list = await t.call(admin, 'GET', '/admin/tokens');
  assert.ok(!list.text.includes(token));
  assert.deepEqual(list.body.items.map((x: any) => [x.id, x.name, x.access, x.lastUsedAt, x.expired]), [[id, 'Test script', 'read', null, false]]);
  assert.ok(!JSON.stringify((await t.db.query('select * from api_tokens')).rows).includes(token));
  assert.deepEqual((await t.call(other, 'GET', '/admin/tokens')).body.items, [], 'each admin sees their own');
  assert.equal((await t.call(other, 'DELETE', `/admin/tokens/${id}`)).status, 404);
  assert.equal((await t.call(admin, 'POST', '/admin/tokens', { name: 'x', days: 5000 })).status, 400, 'none last forever');
  assert.equal((await t.call(token, 'GET', '/me')).body.id, admin.id);
  assert.ok((await t.call(admin, 'GET', '/admin/tokens')).body.items[0].lastUsedAt);
  assert.equal((await t.call(admin, 'DELETE', `/admin/tokens/${id}`)).status, 204);
  assert.deepEqual([(await t.call(token, 'GET', '/me')).status, (await t.call(token, 'GET', '/me')).body.error], [401, 'invalid_token']);
});

test('a token acts as its maker, with the same blocks and the same private posts', async () => {
  const [admin, friend, stranger, blocker] = [await fresh(), await t.join(), await t.join(), await t.join()];
  await t.befriend(admin, friend);
  await t.call(blocker, 'PUT', `/users/${admin.id}/block`);
  const { token } = await make(admin);
  const sees = async (p: string) => (await t.call(token, 'GET', `/posts/${p}`)).status;
  assert.equal(await sees(await t.post(friend, 'friends')), 200);
  assert.equal(await sees(await t.post(stranger, 'friends')), 404);
  assert.equal(await sees(await t.post(blocker, 'everyone')), 404);
  assert.equal(await sees(await t.post(stranger, 'group', await t.group(stranger))), 404);
  const { body } = await t.call(token, 'POST', '/posts', { body: 'from a script', audience: 'everyone' });
  assert.equal(body.author.id, admin.id);
  assert.equal((await t.call(token, 'PUT', `/posts/${body.id}/reaction`, { reaction: t.pack.reactions[0]!.id })).status, 204);
  assert.equal((await t.call(token, 'DELETE', `/posts/${body.id}`)).status, 204);
});

test('a read-only token changes nothing', async () => {
  const [admin, other] = [await fresh(), await t.join()];
  const { token } = await make(admin, 'read');
  assert.equal((await t.call(token, 'GET', '/feed?view=firehose')).status, 200);
  for (const [method, path, body] of [['POST', '/posts', { body: 'x', audience: 'everyone' }], ['PATCH', '/me', { bio: 'x' }], ['PUT', `/users/${other.id}/follow`], ['DELETE', '/me/avatar']] as const) {
    assert.deepEqual((await t.call(token, method, path, body)).body, { error: 'token_read_only' }, path);
  }
});

test('no token can moderate, sign up, delete the account or make more tokens', async () => {
  const [admin, member] = [await fresh(), await t.join()];
  const g = await t.group(admin, [[member, 'member']]);
  const theirs = await t.post(member, 'group', g);
  const reply = await t.comment(member, theirs);
  await t.call(member, 'POST', '/reports', { targetType: 'user', targetId: admin.id, reason: t.pack.content.reportReasons[0]!.id });
  const { token, id } = await make(admin);
  const reason = { reason: 'x' };
  for (const [method, path, body] of [
    ['GET', '/mod/reports'], ['GET', '/MOD/reports'], ['GET', '/mod/users'], ['GET', '/mod/log'], ['GET', '/mod/checks'], ['PUT', `/mod/users/${member.id}/ban`, reason], ['POST', `/mod/posts/${theirs}/remove`, reason],
    ['POST', `/mod/users/${member.id}/banner/remove`, reason], ['PATCH', `/admin/users/${member.id}/role`, { role: 'admin' }], ['GET', '/invites'], ['POST', '/invites'],
    ['GET', '/admin/tokens'], ['POST', '/admin/tokens', { name: 'more' }], ['DELETE', `/admin/tokens/${id}`],
    ['PUT', `/groups/${g}/bans/${member.id}`, reason], ['GET', `/groups/${g}/bans`], ['PATCH', `/groups/${g}/members/${member.id}`, { role: 'moderator' }], ['PUT', `/groups/${g}/requests/${member.id}`],
    ['DELETE', '/me'], ['POST', '/session', {}], ['POST', '/me/privacy', { confirmsPrivacy: 'x' }], ['POST', '/signup', {}],
  ] as const) {
    const res = await t.call(token, method, path, body);
    assert.deepEqual([res.status, res.body.error], [403, 'not_for_tokens'], `${method} ${path}`);
  }
  for (const path of [`/posts/${theirs}`, `/comments/${reply}`]) assert.equal((await t.call(token, 'DELETE', path)).body.error, 'not_yours', 'not even in a group its maker runs');
  assert.equal((await t.call(token, 'GET', '/me')).body.waiting.reports, 0);
  assert.equal(await t.sees(member, theirs), true);
  assert.equal((await t.raw('GET', '/v1/me', { cookie: `__Host-session=${token}` })).status, 401, 'and it is no use as a cookie');
});

test('a token dies with a ban, a demotion, its expiry date or its account', async () => {
  const boss = await fresh();
  const ends: [string, (who: Person, id: string) => Promise<unknown>, ((who: Person) => Promise<unknown>)?][] = [
    ['ban', (who) => t.call(boss, 'PUT', `/mod/users/${who.id}/ban`, { reason: 'x' }), (who) => t.call(boss, 'DELETE', `/mod/users/${who.id}/ban`)],
    ['demotion', (who) => t.call(boss, 'PATCH', `/admin/users/${who.id}/role`, { role: 'moderator' }), (who) => t.call(boss, 'PATCH', `/admin/users/${who.id}/role`, { role: 'admin' })],
    ['demotion by hand', (who) => t.db.query(`update users set role = 'member' where id = $1`, [who.uid])],
    ['expiry', async (_who, id) => t.db.query(`update api_tokens set expires_at = now() where id = $1`, [await t.uuid('token', id)])],
    ['deleted account', (who) => t.call(who, 'DELETE', '/me')],
  ];
  for (const [name, end, undo] of ends) {
    const admin = await fresh();
    const { token, id } = await make(admin);
    assert.equal((await t.call(token, 'GET', '/me')).status, 200);
    await end(admin, id);
    assert.equal((await t.call(token, 'GET', '/me')).status, 401, name);
    if (!undo) continue;
    await undo(admin);
    assert.equal((await t.call(admin, 'GET', '/admin/tokens')).status, 200);
    assert.equal((await t.call(token, 'GET', '/me')).status, 401, `${name}, even once undone`);
  }
  // A ban made straight in the database is noticed too.
  const admin = await fresh();
  const { token } = await make(admin);
  await t.db.query(`insert into bans (user_id, reason, issued_by) values ($1, 'x', $2)`, [admin.uid, boss.uid]);
  assert.equal((await t.call(token, 'GET', '/me')).body.error, 'banned');
  await t.db.query(`update api_tokens set expires_at = now() - interval '31 days'`);
  await purge(t.db, t.identity, t.storage);
  assert.equal((await t.db.query('select 1 from api_tokens')).rowCount, 0, 'long-expired ones are cleared away');
});

test('making a token while being demoted never leaves one behind', async () => {
  const boss = await fresh();
  for (let i = 0; i < 8; i++) {
    const admin = await fresh();
    await Promise.all([make(admin), t.call(boss, 'PATCH', `/admin/users/${admin.id}/role`, { role: 'member' })]);
    assert.equal((await t.db.query('select 1 from api_tokens where user_id = $1', [admin.uid])).rowCount, 0);
  }
});

test('each token has its own request limit', async () => {
  const admin = await fresh();
  const [busy, quiet] = [await make(admin, 'read'), await make(admin, 'read')];
  await new Promise((done) => setTimeout(done, Math.max(0, 5000 - (60_000 - Date.now() % 60_000)))); // not across the turn of a minute
  const statuses = (await Promise.all(Array.from({ length: TOKEN_PER_MINUTE + 5 }, () => t.call(busy.token, 'GET', '/me')))).map((r) => r.status);
  assert.deepEqual([statuses.filter((s) => s === 200).length, statuses.filter((s) => s === 429).length], [TOKEN_PER_MINUTE, 5]);
  assert.equal((await t.call(quiet.token, 'GET', '/me')).status, 200);
  assert.equal((await t.call(admin, 'GET', '/me')).status, 200);
});

test('everything on the API page exists, and is really open to tokens', async () => {
  const [admin, other] = [await fresh(), await t.join()];
  const { token } = await make(admin);
  const all = API.flatMap((s) => s.endpoints);
  assert.equal(new Set(all.map((e) => e.method + e.path)).size, all.length);
  for (const { method, path, what } of all) {
    assert.ok(what in defaultMessages, what);
    await t.db.query('delete from rate_limits');
    // Real things to point at, so "not found" can only mean the address doesn't exist.
    const post = await t.post(admin, 'everyone');
    const real: Record<string, string> = { posts: post, comments: await t.comment(admin, post), users: other.id, followers: other.id, invites: other.id, 'group-invites': other.id };
    if (path.includes('/:id') && /groups|circles/.test(path)) real.groups = real.circles = (await t.call(admin, 'POST', '/circles', { name: 'C' })).body.id;
    if (path.startsWith('/media')) real.media = await picture(admin);
    const res = await t.call(token, method, path.replace(/(?<=\/([\w-]+)\/):id/g, (_all, of: string) => real[of]!).replace('query=', 'query=x'), method === 'GET' || method === 'DELETE' ? undefined : {});
    assert.ok(res.status < 300 || [400, 409].includes(res.status), `${method} ${path}: ${res.status} ${res.text}`);
  }
});
