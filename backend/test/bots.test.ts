import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { runBots } from '../src/bots.ts';
import { purge } from '../src/purge.ts';
import { cite, citedVerse, nextStanza, stanzas } from '../../packs/norse/havamal/cite.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
let n = 0;
const create = async (admin: Person, handle = `Bot_${++n}`) => (await t.call(admin, 'POST', '/admin/bots', { handle, displayName: 'A bot', bio: 'beep' })).body as { id: string; handle: string; bot: boolean };
const tokenFor = async (admin: Person, botId: string) => (await t.call(admin, 'POST', '/admin/tokens', { name: 'x', access: 'write', botId })).body as { id: string; token: string };
const works = async (token: string) => (await t.call(token, 'GET', '/me')).status === 200;

test('a bot posts as itself, is marked everywhere, and has no powers', async () => {
  const [admin, other, member] = [await t.join('adm', 'admin'), await t.join('adm', 'admin'), await t.join()];
  const bot = await create(admin);
  assert.equal(bot.bot, true);
  const { token } = await tokenFor(admin, bot.id);
  const post = (await t.call(token, 'POST', '/posts', { body: 'beep', audience: 'everyone' })).body;
  assert.deepEqual([post.author.id, post.author.bot], [bot.id, true]);
  assert.equal((await t.call(member, 'GET', `/users/${bot.id}`)).body.bot, true);
  assert.equal((await t.call(member, 'GET', `/users/${admin.id}`)).body.bot, false);
  assert.ok((await t.call(member, 'GET', '/feed?view=firehose')).body.items.find((p: any) => p.id === post.id).author.bot);
  const me = (await t.call(token, 'GET', '/me')).body;
  assert.deepEqual([me.id, me.role], [bot.id, 'member']);
  for (const path of ['/mod/reports', '/admin/bots', '/admin/tokens', '/notifications']) assert.equal((await t.call(token, 'GET', path)).status, 403);
  for (const role of ['moderator', 'admin']) assert.equal((await t.call(admin, 'PATCH', `/admin/users/${bot.id}/role`, { role })).body.error, 'is_a_bot');
  await assert.rejects(t.db.query(`update users set role = 'admin' where public_id = $1`, [bot.id]), /bots_are_never_staff/);
  // Only its own admin gets a token for it, and only for a bot.
  for (const id of [bot.id, member.id, admin.id]) assert.equal((await t.call(other, 'POST', '/admin/tokens', { name: 'x', botId: id })).status, 404);
  assert.deepEqual((await t.call(admin, 'GET', '/admin/tokens')).body.items.map((x: any) => x.bot.id), [bot.id]);
  assert.deepEqual((await t.call(other, 'GET', '/admin/tokens')).body.items, []);
  await t.call(member, 'PUT', `/posts/${post.id}/reaction`, { reaction: t.pack.reactions[0]!.id });
  assert.equal((await t.db.query('select 1 from notifications n join users u on u.id = n.user_id where u.bot_owner_id is not null')).rowCount, 0, 'a bot has no bell');
});

test('only admins see or make bots, and a bot cannot take a reserved or used handle', async () => {
  const [admin, mod, member] = [await t.join('adm', 'admin'), await t.join('mod', 'moderator'), await t.join()];
  for (const who of [mod, member]) for (const method of ['GET', 'POST']) assert.equal((await t.call(who, method, '/admin/bots', method === 'POST' ? { handle: 'abc', displayName: 'x' } : undefined)).status, 404);
  for (const handle of ['admin', t.pack.content.officialAccountHandle, member.handle.toUpperCase()]) assert.equal((await t.call(admin, 'POST', '/admin/bots', { handle, displayName: 'x' })).body.error, 'handle_unavailable');
});

test('a bot stops when its admin is banned, demoted or gone, until another admin takes it over', async () => {
  const boss = await t.join('adm', 'admin');
  const ends: ((who: Person) => Promise<unknown>)[] = [
    (who) => t.call(boss, 'PUT', `/mod/users/${who.id}/ban`, { reason: 'x' }),
    (who) => t.call(boss, 'PATCH', `/admin/users/${who.id}/role`, { role: 'member' }),
    (who) => t.call(who, 'DELETE', '/me'),
    (who) => t.db.query(`update users set role = 'member' where id = $1`, [who.uid]),
    (who) => t.db.query(`insert into bans (user_id, reason, issued_by) values ($1, 'x', $2)`, [who.uid, boss.uid]),
  ];
  for (const end of ends) {
    const admin = await t.join('adm', 'admin');
    const bot = await create(admin);
    const { token } = await tokenFor(admin, bot.id);
    assert.ok(await works(token));
    await end(admin);
    assert.equal((await t.call(token, 'GET', '/me')).status, 401);
    const row = async () => (await t.call(boss, 'GET', '/admin/bots')).body.items.find((b: any) => b.id === bot.id);
    assert.deepEqual([(await row()).responsible, (await row()).mine], [null, false]);
    assert.equal((await t.call(boss, 'PUT', `/admin/bots/${bot.id}/responsible`)).status, 204);
    assert.equal((await row()).responsible.id, boss.id);
    assert.equal(await works(token), false, 'the old token is not revived');
    assert.ok(await works((await tokenFor(boss, bot.id)).token));
  }
  const member = await t.join();
  assert.equal((await t.call(boss, 'PUT', `/admin/bots/${member.id}/responsible`)).status, 404, 'people cannot be taken over');
});

test('its admin can set its picture and delete it; others cannot; its tokens end and the purge clears it', async () => {
  const [admin, other, member] = [await t.join('adm', 'admin'), await t.join('adm', 'admin'), await t.join()];
  const bot = await create(admin);
  const { token } = await tokenFor(admin, bot.id);
  const picture = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'red' } }).png().toBuffer();
  const put = (who: Person, id = bot.id) => fetch(`${t.base}/v1/admin/bots/${id}/avatar`, { method: 'PUT', headers: { authorization: `Bearer ${who.token}`, 'content-type': 'image/png' }, body: new Uint8Array(picture) }).then((r) => r.status);
  assert.deepEqual([await put(admin), await put(other), await put(member), await put(admin, member.id)], [200, 404, 404, 404]);
  assert.ok((await t.call(member, 'GET', `/users/${bot.id}`)).body.avatarId);
  for (const [who, id] of [[other, bot.id], [admin, member.id], [admin, other.id]] as const) assert.equal((await t.call(who, 'DELETE', `/admin/bots/${id}`)).status, 404);
  assert.equal((await t.call(admin, 'DELETE', `/admin/bots/${bot.id}`)).status, 204);
  assert.equal(await works(token), false);
  assert.equal((await t.call(member, 'GET', `/users/${bot.id}`)).status, 404);
  t.erasedIdentities.length = 0;
  assert.equal((await purge(t.db, t.identity, t.storage)).failed, 0);
  assert.ok(!t.erasedIdentities.some((id) => id.startsWith('bot:')), 'there is no sign-in to erase');
});

test('the daily run: a stanza a day, in order, once, with a token that does not outlive it', async () => {
  const [admin, member] = [await t.join('adm', 'admin'), await t.join()];
  const pack = { ...t.pack, bots: [{ handle: 'verse_bot', script: 'havamal.ts' }] };
  const folder = new URL('../../packs/norse/bots/', import.meta.url);
  const run = () => runBots(t.db, pack, folder, t.base);
  assert.deepEqual(await run(), { ran: 0, failed: 0 }, 'nothing until the bot exists');
  await create(admin, 'Verse_Bot');
  const posts = async () => (await t.call(member, 'GET', `/users/${(await t.call(member, 'GET', '/users?query=verse_bot')).body.items[0].id}/posts`)).body.items as any[];
  const ago = (days: number) => t.db.query(`update posts set created_at = created_at - make_interval(days => $1) where author_id = (select id from users where handle = 'Verse_Bot')`, [days]);
  assert.deepEqual([await run(), await run()], [{ ran: 1, failed: 0 }, { ran: 1, failed: 0 }]);
  assert.deepEqual((await posts()).map((p) => p.body), [cite(stanzas[0]!, 'bellows')], 'twice in a day posts once');
  await ago(1);
  await run();
  assert.deepEqual((await posts()).map((p) => citedVerse(p.body)), [2, 1]);
  assert.equal((await t.db.query(`select 1 from api_tokens where name = 'Daily run'`)).rowCount, 0);
  await t.call(admin, 'PUT', `/mod/users/${(await posts())[0].author.id}/ban`, { reason: 'x' });
  assert.deepEqual(await run(), { ran: 0, failed: 0 }, 'a banned bot stays quiet');
});

test('a bot program gets no secrets from the server, and one that fails is reported', async () => {
  const admin = await t.join('adm', 'admin');
  await create(admin, 'spy_bot');
  const folder = pathToFileURL(`${await mkdtemp(`${tmpdir()}/bots-`)}/`);
  await writeFile(new URL('spy.ts', folder), `if (Object.keys(process.env).sort().join() !== 'BOT_TOKEN,PATH,SITE_URL') { console.error(Object.keys(process.env)); process.exit(3); }`);
  await writeFile(new URL('bad.ts', folder), 'process.exit(1)');
  process.env.DATABASE_SECRET = 'x';
  assert.deepEqual(await runBots(t.db, { ...t.pack, bots: [{ handle: 'spy_bot', script: 'spy.ts' }, { handle: 'spy_bot', script: 'bad.ts' }] }, folder, t.base), { ran: 1, failed: 1 });
  assert.equal((await t.db.query(`select 1 from api_tokens where name = 'Daily run'`)).rowCount, 0);
});

test('the citation format, and every stanza in both translations', () => {
  assert.equal(cite(stanzas[76]!, 'bellows'), '\u201cCattle die, and kinsmen die,\nAnd so one dies one\u2019s self;\nOne thing now that never dies,\nThe fame of a dead man\u2019s deeds.\u201d - Havamal Stanza 77 (Bellows)');
  assert.deepEqual(stanzas.map((s) => s.verse), Array.from({ length: 164 }, (_, i) => i + 1));
  for (const s of stanzas) for (const tr of ['bellows', 'bray'] as const) {
    const text = cite(s, tr);
    assert.equal(citedVerse(text), s.verse);
    assert.doesNotMatch(text, /["']/);
    assert.equal(text.split('\u201c').length, text.split('\u201d').length, `quotes in ${s.verse} ${tr}`);
    assert.match(text, /^\u201c[\p{L}\u2019\u201c(.]/u, `${s.verse} ${tr}`);
  }
  // Pairs that the source file has the other way round.
  for (const [verse, word] of [[39, 'free'], [40, 'foe'], [79, 'conceit'], [80, 'runes'], [88, 'harvest'], [89, 'slayer'], [105, 'Gunnloth'], [106, 'Rati']] as const) assert.ok(stanzas[verse - 1]!.bellows.includes(word), String(verse));
  assert.equal(nextStanza(164).verse, 1);
});
