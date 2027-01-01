import assert from 'node:assert/strict';
import { test } from 'node:test';
import { purge } from '../src/purge.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
const reason = t.pack.content.reportReasons[0]!.id;
const send = (from: Person, to: Person, body = 'hello') => t.call(from, 'POST', `/conversations/${to.id}`, { body });
const chat = async (who: Person, other: Person) => (await t.call(who, 'GET', `/conversations/${other.id}`)).body;
const bodies = async (who: Person, other: Person) => (await chat(who, other)).items.map((m: any) => m.body);
const list = async (who: Person) => (await t.call(who, 'GET', '/conversations')).body.items as any[];
const waiting = async (who: Person) => (await t.call(who, 'GET', '/me')).body.waiting.messages;
const friends = async () => { const [a, b] = [await t.join(), await t.join()]; await t.befriend(a, b); return [a, b] as const; };
const stored = async (a: Person) => (await t.db.query('select count(*)::int as n from messages where $1 in (sender_id, recipient_id)', [a.uid])).rows[0].n;

test('two friends write to each other, newest first, with unread counts', async () => {
  const [a, b] = await friends();
  const c = await t.join();
  await t.befriend(c, b);
  const made = await send(a, b, '  first  ');
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.body, made.body.mine], ['first', true]);
  await send(a, b, 'second');
  await send(c, b, 'from c');
  assert.equal(await waiting(b), 2, 'two people, not three messages');
  assert.equal(await waiting(a), 0);
  assert.deepEqual((await list(b)).map((x) => [x.id, x.person.handle, x.excerpt, x.mine, x.unread]), [[c.id, c.handle, 'from c', false, 1], [a.id, a.handle, 'second', false, 2]]);
  assert.deepEqual((await list(a)).map((x) => [x.id, x.excerpt, x.mine, x.unread]), [[b.id, 'second', true, 0]]);
  const seen = await chat(b, a);
  assert.deepEqual([seen.items.map((m: any) => [m.body, m.mine]), seen.canSend, seen.person.id, seen.next], [[['second', false], ['first', false]], true, a.id, null]);
  const sender = async () => JSON.stringify([await chat(a, b), await list(a), await waiting(a)]);
  const before = await sender();
  // Reading up to the first leaves the second unread.
  await t.call(b, 'POST', `/conversations/${a.id}/read`, { upTo: seen.items[1].id });
  assert.equal((await list(b))[1].unread, 1);
  await t.call(b, 'POST', `/conversations/${a.id}/read`, { upTo: seen.items[0].id });
  assert.equal(await waiting(b), 1);
  assert.equal(await sender(), before, 'the sender can\u2019t tell that it was read');
  await send(b, a, 'reply');
  assert.deepEqual(await bodies(a, b), ['reply', 'second', 'first']);
  assert.equal((await list(b))[0].id, a.id, 'the busiest moves up');
});

test('a long conversation comes a page at a time, without gaps or repeats', async () => {
  const [a, b] = await friends();
  await t.db.query(`insert into messages (sender_id, recipient_id, body, created_at) select $1, $2, 'm' || n, now() - interval '1 hour' + (n / 3) * interval '1 second' from generate_series(1, 45) n`, [a.uid, b.uid]);
  const all: string[] = [];
  let next: string | null = null;
  do { const page: any = (await t.call(b, 'GET', `/conversations/${a.id}${next ? `?cursor=${next}` : ''}`)).body; all.push(...page.items.map((m: any) => m.id)); next = page.next; } while (next);
  assert.equal(all.length, 45);
  assert.equal(new Set(all).size, 45);
});

test('only accepted friends can write, and unfriending stops it both ways but keeps what was said', async () => {
  const [a, b] = [await t.join(), await t.join()];
  const refused = async (x: Person, y: Person) => { const r = await send(x, y); return [r.status, r.body?.error]; };
  assert.deepEqual(await refused(a, b), [403, 'friends_only']);
  await t.call(a, 'PUT', `/users/${b.id}/follow`);
  await t.call(a, 'PUT', `/users/${b.id}/friend`);
  assert.deepEqual([await refused(a, b), await refused(b, a)], [[403, 'friends_only'], [403, 'friends_only']], 'a request is not enough');
  await t.call(b, 'PUT', `/users/${a.id}/friend`);
  await send(a, b, 'kept');
  await t.call(b, 'DELETE', `/users/${a.id}/friend`);
  assert.deepEqual([await refused(a, b), await refused(b, a)], [[403, 'friends_only'], [403, 'friends_only']]);
  for (const [x, y] of [[a, b], [b, a]] as const) { const c = await chat(x, y); assert.deepEqual([c.items.length, c.canSend], [1, false]); }
  assert.equal(await stored(a), 1);
  assert.deepEqual(await refused(a, a), [400, 'cannot_target_self']);
  for (const body of ['', '   ', 'x'.repeat(t.pack.settings.limits.message + 1)]) assert.equal((await send(a, b, body)).status, 400);
});

test('a block hides the conversation from both, and looks like any other missing page', async () => {
  const [a, b] = await friends();
  await send(a, b);
  const id = (await chat(b, a)).items[0].id;
  await t.call(b, 'PUT', `/users/${a.id}/block`);
  for (const [x, y] of [[a, b], [b, a]] as const) {
    assert.deepEqual([(await send(x, y)).status, (await t.call(x, 'GET', `/conversations/${y.id}`)).status, (await list(x)).length, await waiting(x)], [404, 404, 0, 0]);
  }
  assert.equal((await t.call(b, 'POST', '/reports', { targetType: 'message', targetId: id, reason })).status, 404);
  await t.call(b, 'DELETE', `/users/${a.id}/block`);
  assert.equal((await chat(b, a)).items.length, 1, 'it comes back with the block lifted');
  assert.equal((await send(a, b)).status, 403, 'but not the friendship');
});

test('a ban hides someone\u2019s conversations, and a muted friend adds nothing to the count', async () => {
  const [a, b] = await friends();
  const admin = await t.join('adm', 'admin');
  await send(a, b);
  await t.call(b, 'PUT', `/users/${a.id}/mute`);
  assert.deepEqual([await waiting(b), (await list(b))[0].unread], [0, 1]);
  await t.call(admin, 'PUT', `/mod/users/${a.id}/ban`, { reason: 'x' });
  assert.deepEqual([(await list(b)).length, (await send(b, a)).status], [0, 404]);
  await t.call(admin, 'DELETE', `/mod/users/${a.id}/ban`);
  assert.equal((await list(b)).length, 1);
});

test('nobody else can read, mark, delete or report, staff included', async () => {
  const [a, b] = await friends();
  await send(a, b, 'between us');
  const [theirs] = (await chat(b, a)).items;
  for (const other of [await t.join(), await t.join('mod', 'moderator'), await t.join('adm', 'admin')]) {
    assert.equal((await list(other)).length, 0);
    for (const person of [a, b]) assert.equal((await chat(other, person)).items.length, 0);
    assert.equal((await t.call(other, 'DELETE', `/messages/${theirs.id}`)).status, 404);
    assert.equal((await t.call(other, 'POST', '/reports', { targetType: 'message', targetId: theirs.id, reason })).status, 404);
    await t.call(other, 'POST', `/conversations/${a.id}/read`, { upTo: theirs.id });
    for (const path of [`/mod/messages/${theirs.id}`, `/messages/${theirs.id}`, '/mod/messages']) assert.equal((await t.call(other, 'GET', path)).status, 404);
  }
  assert.equal(await waiting(b), 1);
});

test('deleting takes it away from both, and only your own', async () => {
  const [a, b] = await friends();
  await send(a, b, 'one');
  await send(a, b, 'two');
  const [two] = (await chat(a, b)).items;
  assert.deepEqual([(await t.call(b, 'DELETE', `/messages/${two.id}`)).body.error], ['not_yours']);
  assert.equal((await t.call(a, 'DELETE', `/messages/${two.id}`)).status, 204);
  assert.equal((await t.call(a, 'DELETE', `/messages/${two.id}`)).status, 404);
  for (const [x, y] of [[a, b], [b, a]] as const) { assert.deepEqual(await bodies(x, y), ['one']); assert.equal((await list(x))[0].excerpt, 'one'); }
  await t.call(a, 'DELETE', `/users/${b.id}/friend`);
  const [one] = (await chat(a, b)).items;
  assert.equal((await t.call(a, 'DELETE', `/messages/${one.id}`)).status, 204, 'after the friendship too');
  assert.deepEqual([(await list(b)).length, await waiting(b)], [0, 0]);
});

test('a report shows moderators that message and a few around it, and logs that they looked', async () => {
  const [bad, victim] = await friends();
  const [mod, other] = [await t.join('mod', 'moderator'), await t.join()];
  await t.befriend(bad, other);
  await send(bad, other, 'to someone else');
  for (let i = 1; i <= 16; i++) await send(i % 2 ? bad : victim, i % 2 ? victim : bad, `m${i}`);
  const all = (await chat(victim, bad)).items;
  const id = all.find((m: any) => m.body === 'm9').id;
  const gone = (await chat(victim, bad)).items.find((m: any) => m.body === 'm8').id;
  await t.call(victim, 'DELETE', `/messages/${gone}`);
  assert.equal((await t.call(bad, 'POST', '/reports', { targetType: 'message', targetId: id, reason })).status, 404, 'not one of your own');
  assert.equal((await t.call(victim, 'POST', '/reports', { targetType: 'message', targetId: id, reason, note: 'please look' })).status, 204);
  const item = (await t.call(mod, 'GET', '/mod/reports')).body.items.find((r: any) => r.targetId === id);
  assert.equal(item.targetType, 'message');
  assert.doesNotMatch(JSON.stringify(item), /m9/, 'the list shows no content');
  // The sender can't take it back from the report.
  await t.call(bad, 'DELETE', `/messages/${id}`);
  const report = (await t.call(mod, 'GET', `/mod/reports/${item.id}`)).body;
  assert.deepEqual(report.content.around.map((m: any) => [m.body, m.byReporter, m.reported]),
    ['m3', 'm4', 'm5', 'm6', 'm7', 'm9', 'm10', 'm11', 'm12', 'm13', 'm14'].map((b) => [b, Number(b.slice(1)) % 2 === 0, b === 'm9']));
  assert.deepEqual([report.content.body, report.about.id, report.reporter.id, report.stillThere], ['m9', bad.id, victim.id, false]);
  const log = (await t.call(mod, 'GET', '/mod/log')).body.items;
  assert.ok(log.some((l: any) => l.action === 'report_view' && l.targetId === item.id));
  assert.equal((await t.call(mod, 'PATCH', `/mod/reports/${item.id}`, { status: 'actioned' })).status, 204);
  const told = (await t.call(victim, 'GET', '/notifications')).body.items[0];
  assert.deepEqual([told.kind, told.targetType], ['report_closed', 'message']);
  assert.deepEqual((await t.call(bad, 'GET', '/notifications')).body.items, [], 'the sender hears nothing');
});

test('API tokens and bots are kept out', async () => {
  const admin = await t.join('adm', 'admin');
  const friend = await t.join();
  await t.befriend(admin, friend);
  const { token } = (await t.call(admin, 'POST', '/admin/tokens', { name: 'x', access: 'write' })).body;
  for (const [method, path] of [['GET', '/conversations'], ['GET', `/conversations/${friend.id}`], ['POST', `/conversations/${friend.id}`]] as const) {
    assert.equal((await t.call(token, method, path, method === 'POST' ? { body: 'x' } : undefined)).status, 403);
  }
  await t.db.query('update users set bot_owner_id = $2 where id = $1', [friend.uid, admin.uid]);
  assert.equal((await send(admin, friend)).status, 403);
});

test('erasing: deleted messages after 30 days, a deleted account\u2019s right away, and nothing of someone kept as evidence', async () => {
  const run = () => purge(t.db, t.identity, t.storage);
  const [a, b] = await friends();
  for (const body of ['old', 'recent', 'kept']) await send(a, b, body);
  await t.db.query(`update messages set deleted_at = now() - case body when 'old' then interval '31 days' else interval '29 days' end where sender_id = $1 and body <> 'kept'`, [a.uid]);
  await run();
  assert.equal(await stored(a), 2);
  await send(b, a, 'reply');
  await t.call(a, 'DELETE', '/me');
  assert.equal((await list(b)).length, 0, 'gone at once');
  await run();
  assert.equal(await stored(b), 0, 'both halves');

  const [kept, leaver] = await friends();
  await send(kept, leaver, 'evidence');
  await send(leaver, kept, 'context');
  await t.db.query(`update messages set deleted_at = now() - interval '40 days' where sender_id = $1`, [kept.uid]);
  await t.db.query('update users set preserved_at = now() where id = $1', [kept.uid]);
  await t.call(leaver, 'DELETE', '/me');
  await run();
  assert.equal(await stored(kept), 2);
  await t.db.query('update users set preserved_at = null where id = $1', [kept.uid]);
  await run();
  assert.equal(await stored(kept), 0, 'and it goes once released');
});

test('a flood is stopped', async () => {
  const [a, b] = await friends();
  await t.db.query(`insert into rate_limits (key, window_start, count) select $1, to_timestamp(floor(extract(epoch from now()) / 60) * 60 + s), 60 from unnest(array[0, 60]) s`, [`message:${a.uid}`]);
  assert.equal((await send(a, b)).status, 429);
});
