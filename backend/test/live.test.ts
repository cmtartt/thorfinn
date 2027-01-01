import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { TOKEN_PREFIX } from '../../packs/api.ts';
import { setup, type Person } from './helpers.ts';

const t = setup(() => {}, { sweepMs: 300, quietMs: 150, perPerson: 3 });
const rule = t.pack.content.reportReasons[0]!.id;
const like = t.pack.reactions[0]!.id;
const address = () => `${t.base.replace('http', 'ws')}/v1/live`;

/** Opens a connection, and collects what it hears apart from the regular "still here". */
async function listen(who: Person | string, options: { headers?: Record<string, string>; protocols?: string[] } = {}) {
  const token = typeof who === 'string' ? who : who.token;
  const ws = new WebSocket(address(), options.protocols ?? (options.headers ? ['live'] : ['live', `bearer.${token}`]), { headers: options.headers ?? {} });
  const heard: string[] = [];
  let closed = 0;
  ws.on('message', (data) => { const { type, ...rest } = JSON.parse(String(data)); assert.deepEqual(rest, {}, 'a signal carries nothing else'); if (type !== 'still') heard.push(type); });
  ws.on('close', (code) => { closed = code; });
  const refused = await new Promise<string | null>((done) => {
    ws.on('message', () => done(null));
    ws.on('error', () => {});
    ws.on('unexpected-response', (_req, res) => { let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => done(`${res.statusCode} ${JSON.parse(body).error}`)); });
  });
  return { ws, refused, get closed() { return closed; }, take: () => heard.splice(0), close: async () => { if (ws.readyState !== WebSocket.CLOSED) { ws.close(); await once(ws, 'close'); } } };
}
type Line = Awaited<ReturnType<typeof listen>>;
const until = async (what: string, ok: () => boolean) => { for (let i = 0; i < 100; i++) { if (ok()) return; await sleep(20); } assert.fail(`never happened: ${what}`); };
/** What it hears from doing something, allowing time for anything that shouldn't come. */
const hears = async (line: Line, work: () => Promise<unknown>) => { await sleep(200); line.take(); await work(); await sleep(250); return line.take(); };
const cookies = (who: Person, refresh = `refresh-${who.token}`) => ({ cookie: `__Host-session=${who.token}; __Host-refresh=${refresh}`, origin: t.pack.identity.webOrigin });

test('only a member in good standing, from our own site, gets a connection', async () => {
  const [member, admin] = [await t.join(), await t.join('adm', 'admin')];
  const ok = await listen(member);
  assert.deepEqual([ok.refused, ok.take(), ok.ws.protocol], [null, ['ready'], 'live'], 'and the token is not repeated back');
  assert.equal((await listen(member, { headers: cookies(member) })).refused, null);
  const refused = async (...args: Parameters<typeof listen>) => (await listen(...args)).refused;
  assert.equal(await refused('nonsense'), '401 sign_in_required');
  assert.equal(await refused(member, { protocols: ['live'] }), '401 sign_in_required');
  assert.equal(await refused('t-stranger'), '403 no_account');
  // Browsers let any page open a WebSocket to us and send our cookies along.
  for (const origin of ['https://evil.example', '']) assert.equal(await refused(member, { headers: { ...cookies(member), origin } }), '403 wrong_origin');
  const { token } = (await t.call(admin, 'POST', '/admin/tokens', { name: 'x', access: 'write' })).body;
  assert.ok(token.startsWith(TOKEN_PREFIX));
  assert.equal(await refused(token), '403 not_for_tokens');
  await t.call(admin, 'PUT', `/mod/users/${member.id}/ban`, { reason: 'x' });
  assert.equal(await refused(member), '403 banned');
  const res = await fetch(`${t.base}/v1/live`, { headers: { authorization: `Bearer ${admin.token}` } });
  assert.equal(res.status, 404, 'an ordinary request finds nothing there');
});

test('the bell hears of reactions, comments and removals, and other devices hear when it is read', async () => {
  const [author, fan, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const [a, b, f] = [await listen(author), await listen(author), await listen(fan)];
  const p = await t.post(author, 'everyone');
  assert.deepEqual(await hears(a, () => t.call(fan, 'PUT', `/posts/${p}/reaction`, { reaction: like })), ['news']);
  assert.deepEqual(b.take().at(-1), 'news', 'on every device');
  assert.deepEqual(await hears(a, () => t.call(fan, 'POST', `/posts/${p}/comments`, { body: 'hi' })), ['news']);
  assert.deepEqual(await hears(b, async () => t.call(author, 'POST', '/notifications/read', { seen: (await t.call(author, 'GET', '/notifications')).body.seen })), ['counts']);
  assert.deepEqual(await hears(a, () => t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'x', rule })), ['news']);
  assert.deepEqual(f.take(), ['ready'], 'nobody hears about someone else');
  assert.deepEqual(await hears(f, () => t.call(author, 'PUT', `/users/${fan.id}/friend`)), ['counts']);
  assert.deepEqual(await hears(a, () => t.call(fan, 'PUT', `/users/${author.id}/friend`)), []);
  const g = (await t.call(author, 'POST', '/circles', { name: 'Hill', joinMode: 'invite' })).body.id;
  assert.deepEqual(await hears(f, () => t.call(author, 'PUT', `/groups/${g}/invites/${fan.id}`)), ['counts']);
});

test('silence where a signal would give something away', async () => {
  const [author, loud, mod, other] = [await t.join(), await t.join(), await t.join('mod', 'moderator'), await t.join('mod', 'moderator')];
  const [a, m, o] = [await listen(author), await listen(mod), await listen(other)];
  const p = await t.post(author, 'everyone');
  await t.call(author, 'PUT', `/users/${loud.id}/mute`);
  assert.deepEqual(await hears(a, () => t.call(loud, 'POST', `/posts/${p}/comments`, { body: 'x' })), [], 'someone muted');
  assert.deepEqual(await hears(a, async () => { await t.call(loud, 'PUT', `/users/${author.id}/block`); await t.call(loud, 'DELETE', `/users/${author.id}/block`); }), [], 'being blocked');
  assert.deepEqual(await hears(a, () => t.call(loud, 'POST', '/reports', { targetType: 'post', targetId: p, reason: rule })), [], 'being reported');
  o.take();
  // A moderator who is reported must not notice, neither when it comes in nor when it is handled.
  assert.deepEqual(await hears(m, () => t.call(loud, 'POST', '/reports', { targetType: 'user', targetId: mod.id, reason: rule })), []);
  assert.deepEqual(o.take(), ['news'], 'the others do');
  const report = (await t.call(other, 'GET', '/mod/reports')).body.items.find((r: any) => r.targetId === mod.id);
  assert.deepEqual(await hears(m, () => t.call(other, 'PATCH', `/mod/reports/${report.id}`, { status: 'dismissed' })), []);
  assert.deepEqual(o.take(), ['counts']);
  const g = (await t.call(loud, 'POST', '/circles', { name: 'Hidden', joinMode: 'invite' })).body.id;
  assert.deepEqual(await hears(a, () => t.call(loud, 'PUT', `/groups/${g}/bans/${author.id}`, { reason: 'x' })), [], 'a ban from a circle they never knew of');
  assert.equal(a.closed, 0, 'and it does not disconnect them');
});

test('messages: both people hear, a reader\u2019s own devices hear, and nobody learns they were read', async () => {
  const [a, b, c] = [await t.join(), await t.join(), await t.join()];
  await t.befriend(a, b);
  const [la, lb, lc] = [await listen(a), await listen(b), await listen(c)];
  lc.take();
  assert.deepEqual(await hears(lb, () => t.call(a, 'POST', `/conversations/${b.id}`, { body: 'hi' })), ['chat']);
  assert.deepEqual(la.take().at(-1), 'chat', 'for the sender\u2019s other devices');
  const id = (await t.call(b, 'GET', `/conversations/${a.id}`)).body.items[0].id;
  assert.deepEqual(await hears(lb, () => t.call(b, 'POST', `/conversations/${a.id}/read`, { upTo: id })), ['chat']);
  assert.deepEqual(la.take(), []);
  assert.deepEqual(await hears(lb, () => t.call(a, 'DELETE', `/messages/${id}`)), ['chat']);
  // A message and a reaction at the same moment are two different things to look at.
  const p = await t.post(b, 'everyone');
  const both = await hears(lb, async () => { for (let i = 0; i < 2; i++) await Promise.all([t.call(a, 'POST', `/conversations/${b.id}`, { body: 'x' }), t.call(c, i ? 'DELETE' : 'PUT', `/posts/${p}/reaction`, i ? undefined : { reaction: like })]); });
  assert.ok(both.includes('chat') && both.includes('news'), both.join());
  await t.call(b, 'PUT', `/users/${a.id}/block`);
  const own = await t.db.query('select public_id from messages where sender_id = $1 and deleted_at is null limit 1', [a.uid]);
  assert.deepEqual(await hears(lb, () => t.call(a, 'DELETE', `/messages/${own.rows[0].public_id}`)), [], 'nothing across a block');
  assert.deepEqual(lc.take(), [], 'and nobody else hears a thing');
});

test('a busy moment is a few signals, not a flood', async () => {
  const author = await t.join();
  const line = await listen(author);
  const crowd = await Promise.all(Array.from({ length: 12 }, () => t.join()));
  const p = await t.post(author, 'everyone');
  const heard = await hears(line, () => Promise.all(crowd.map((who) => t.call(who, 'PUT', `/posts/${p}/reaction`, { reaction: like }))));
  assert.ok(heard.length >= 1 && heard.length <= 4, `${heard.length} signals`);
  assert.equal(heard.at(-1), 'news', 'the last one is never lost');
});

test('a ban, a deleted account and signing out cut it off at once', async () => {
  const [admin, bad, leaver, person] = [await t.join('adm', 'admin'), await t.join(), await t.join(), await t.join()];
  const quickly = async (line: Line, work: () => Promise<unknown>) => { await work(); const from = Date.now(); await until('closed', () => line.closed !== 0); assert.equal(line.closed, 4001); assert.ok(Date.now() - from < 250, 'not left to the next sweep'); };
  await quickly(await listen(bad), () => t.call(admin, 'PUT', `/mod/users/${bad.id}/ban`, { reason: 'x' }));
  await quickly(await listen(leaver), () => t.call(leaver, 'DELETE', '/me'));
  // Two tabs in one browser and a phone. The browser's sign-in was renewed between opening the tabs.
  const [tab, older, phone] = [await listen(person, { headers: cookies(person) }), await listen(person, { headers: { ...cookies(person), cookie: `__Host-session=${person.token}; __Host-refresh=refresh-${person.token}` } }), await listen(person)];
  await quickly(tab, () => t.raw('DELETE', '/v1/session', { ...cookies(person), cookie: `__Host-session=t-renewed; __Host-refresh=refresh-${person.token}` }));
  await until('the other tab', () => older.closed === 4001);
  assert.equal(phone.closed, 0, 'other devices stay signed in');
  await phone.close();
});

test('a ban at the very moment of connecting still counts', async () => {
  const [admin, ...many] = [await t.join('adm', 'admin'), ...await Promise.all(Array.from({ length: 10 }, () => t.join()))];
  const lines = await Promise.all(many.map(async (who, i) => {
    const banned = sleep(i).then(() => t.call(admin!, 'PUT', `/mod/users/${who.id}/ban`, { reason: 'x' }));
    const line = await listen(who);
    await banned;
    return line;
  }));
  await until('all out', () => lines.every((l) => l.refused || l.closed === 4001));
});

test('a missed signal is caught by the regular check', async () => {
  const bad = await t.join();
  const line = await listen(bad);
  await t.db.query('alter table bans disable trigger live_ban');
  await t.db.query(`insert into bans (user_id, reason, issued_by) values ($1, 'x', $1)`, [bad.uid]);
  await t.db.query('alter table bans enable trigger live_ban');
  await until('closed', () => line.closed === 4001);
});

test('connections are limited per person, listen only, and dropped when dead', async () => {
  const who = await t.join();
  const lines = [await listen(who), await listen(who), await listen(who)];
  assert.equal((await listen(who)).refused, '429 too_many_requests');
  lines[0]!.ws.send('hello');
  await until('closed for talking', () => lines[0]!.closed === 1008);
  lines[1]!.ws.pause(); // like a phone that lost its signal: the line is open, but nobody answers
  await sleep(900);
  assert.equal(lines[2]!.closed, 0, 'one that answers stays');
  assert.equal((await listen(who)).refused, null, 'there is room again');
  assert.equal((await listen(who)).refused, null);
  lines[1]!.ws.terminate();
});

test('when the database drops, apps are told to come back, and it recovers by itself', async () => {
  const who = await t.join();
  const line = await listen(who);
  await t.db.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and query = 'listen live' or (datname = current_database() and query like 'select id from users where id = any%')`);
  await until('closed', () => line.closed === 1013);
  assert.equal((await listen(who)).refused, '503 unavailable');
  await sleep(5_200);
  assert.equal((await listen(who)).refused, null);
});

test('a restart closes them quickly', async () => {
  const line = await listen(await t.join());
  const from = Date.now();
  await t.stopLive();
  await until('closed', () => line.closed === 1012);
  assert.ok(Date.now() - from < 1000);
});
