import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runChecks } from '../src/check.ts';
import { purge } from '../src/purge.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
const [like, other] = t.pack.reactions.map((r) => r.id) as [string, string];
const rule = t.pack.content.reportReasons[0]!.id;
const list = async (who: Person) => (await t.call(who, 'GET', '/notifications')).body as { items: any[]; next: string | null; seen: string };
const badge = async (who: Person) => (await t.call(who, 'GET', '/me')).body.waiting.notifications as number;
/** What someone's bell shows, checked against the number on it. */
const bell = async (who: Person) => {
  const { items } = await list(who);
  assert.equal(await badge(who), items.filter((n) => !n.read).length, 'the number matches the list');
  return items;
};
const read = async (who: Person) => assert.equal((await t.call(who, 'POST', '/notifications/read', { seen: (await list(who)).seen })).status, 204);
const react = (who: Person, path: string, reaction = like) => t.call(who, 'PUT', `${path}/reaction`, { reaction });
const say = (who: Person, post: string, body = 'words') => t.call(who, 'POST', `/posts/${post}/comments`, { body });

test('reactions gather into one entry with a total, and never say who', async () => {
  const [author, a, b, muted] = [await t.join(), await t.join('fan'), await t.join('fan'), await t.join('fan')];
  const p = await t.post(author, 'everyone');
  await t.call(author, 'PUT', `/users/${muted.id}/mute`);
  await react(author, `/posts/${p}`);
  assert.deepEqual(await bell(author), [], 'your own does not count');
  for (const who of [a, b, muted]) await react(who, `/posts/${p}`);
  const { text } = await t.call(author, 'GET', '/notifications');
  for (const who of [a, b, muted]) assert.ok(!text.includes(who.id) && !text.includes(who.handle));
  const [n, ...rest] = await bell(author);
  assert.deepEqual([n.kind, n.targetType, n.count, n.postId, n.excerpt, n.person, rest.length], ['reaction', 'post', 3, p, 'hello', null, 0], 'a muted person is in the total, or the gap would give them away');
  await read(author);
  assert.equal(await badge(author), 0);
  // Changing it, or taking it back and giving it again, tells nobody twice.
  await react(a, `/posts/${p}`, other);
  await t.call(a, 'DELETE', `/posts/${p}/reaction`);
  await react(a, `/posts/${p}`);
  assert.equal(await badge(author), 0);
  await react(await t.join(), `/posts/${p}`);
  assert.deepEqual((await bell(author)).map((x) => [x.count, x.read]), [[4, false]]);
  const c = await t.comment(a, p);
  await react(b, `/comments/${c}`);
  assert.deepEqual((await bell(a)).map((x) => [x.kind, x.targetType, x.postId, x.count, x.excerpt]), [['reaction', 'comment', p, 1, 'hi']]);
  await t.call(author, 'DELETE', `/posts/${p}`);
  assert.deepEqual([await bell(author), await bell(a)], [[], []], 'nothing points at a post that is gone');
});

test('comments tell the author and the others in the conversation, gathered per post', async () => {
  const [author, a, b, c] = [await t.join(), await t.join(), await t.join(), await t.join()];
  const p = await t.post(author, 'everyone');
  await say(a, p);
  await say(a, p);
  await say(b, p);
  assert.deepEqual((await bell(author)).map((n) => [n.kind, n.count, n.person.id, n.postId]), [['comment', 2, b.id, p]]);
  assert.deepEqual((await bell(a)).map((n) => [n.kind, n.count, n.person.id]), [['thread', 1, b.id]]);
  assert.deepEqual(await bell(b), []);
  await read(author);
  const made = (await say(c, p)).body.id;
  assert.deepEqual((await bell(author)).map((n) => [n.count, n.person.id, n.read]), [[1, c.id, false]], 'only what is new since last time');
  await t.call(c, 'DELETE', `/comments/${made}`);
  assert.deepEqual(await bell(author), [], 'a deleted comment takes its notice along');
  await say(author, p);
  assert.deepEqual((await bell(b)).map((n) => [n.kind, n.person.id]), [['thread', author.id]]);
  assert.deepEqual(await bell(author), []);
});

test('nothing comes from people who are blocked or muted, or about posts out of sight', async () => {
  const [author, loud, late, friend] = [await t.join(), await t.join(), await t.join(), await t.join()];
  const p = await t.post(author, 'everyone');
  await t.call(author, 'PUT', `/users/${loud.id}/mute`);
  await say(loud, p);
  await say(late, p);
  assert.deepEqual((await bell(author)).map((n) => [n.count, n.person.id]), [[1, late.id]]);
  await t.call(author, 'PUT', `/users/${late.id}/block`);
  assert.deepEqual(await bell(author), [], 'a block works backwards too');
  await t.befriend(author, friend);
  const q = await t.post(author, 'friends');
  await say(friend, q);
  await say(author, q);
  assert.equal(await badge(friend), 1);
  await t.call(author, 'DELETE', `/users/${friend.id}/friend`);
  assert.deepEqual(await bell(friend), []);
  // In a group, its staff still see comments by people they have blocked, but aren't told about them.
  const g = await t.group(author, [[loud, 'member']]);
  const r = await t.post(author, 'group', g);
  await t.call(author, 'PUT', `/users/${loud.id}/block`);
  await t.db.query('insert into comments (post_id, author_id, body) values ($1, $2, $3)', [await t.uuid('post', r), loud.uid, 'x']);
  assert.ok(!(await bell(author)).some((n) => n.postId === r));
});

test('reactions and comments can be turned off, moderation cannot', async () => {
  const [author, fan, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const p = await t.post(author, 'everyone');
  await react(fan, `/posts/${p}`);
  await say(fan, p);
  assert.equal(await badge(author), 2);
  const set = (reactions: boolean, comments: boolean) => t.call(author, 'PUT', '/me/notify', { reactions, comments });
  await set(false, true);
  assert.deepEqual((await bell(author)).map((n) => n.kind), ['comment']);
  await set(false, false);
  assert.deepEqual((await t.call(author, 'GET', '/me')).body.notify, { reactions: false, comments: false });
  await say(fan, p);
  await t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'x', rule });
  assert.deepEqual((await bell(author)).map((n) => n.kind), ['removed']);
  assert.equal((await t.call(author, 'PUT', '/me/notify', { reactions: true, comments: true, removals: false })).status, 400);
});

test('a removal names the rule, but not the moderator or the note for the log', async () => {
  const [author, mod, reporter] = [await t.join(), await t.join('mod', 'moderator'), await t.join('teller')];
  const p = await t.post(author, 'everyone');
  const c = await t.comment(author, p);
  await t.db.query(`with m as (insert into media (owner_id, purpose, content_type, width, height, bytes) values ($1, 'avatar', 'image/webp', 1, 1, 1) returning id) update users set avatar_id = (select id from m) where id = $1`, [author.uid]);
  await t.call(reporter, 'POST', '/reports', { targetType: 'post', targetId: p, reason: rule });
  assert.equal((await t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'private log words', rule: 'made_up' })).status, 400);
  await t.call(mod, 'POST', `/mod/comments/${c}/remove`, { reason: 'private log words' });
  await t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'private log words', rule });
  await t.call(mod, 'POST', `/mod/users/${author.id}/avatar/remove`, { reason: 'private log words', rule });
  const res = await t.call(author, 'GET', '/notifications');
  assert.deepEqual((await bell(author)).map((n: any) => [n.kind, n.targetType, n.rule, n.excerpt, n.postId, n.person]),
    [['removed', 'avatar', rule, '', null, null], ['removed', 'post', rule, 'hello', null, null], ['removed', 'comment', null, 'hi', null, null]]);
  for (const secret of [mod.id, mod.handle, reporter.id, reporter.handle, 'private log words']) assert.ok(!res.text.includes(secret));
  const own = await t.post(mod, 'everyone');
  await t.call(await t.join('adm', 'admin'), 'POST', `/mod/posts/${own}/remove`, { reason: 'x', rule });
  assert.ok((await bell(mod)).some((n) => n.kind === 'removed'), 'staff are told like anyone else');
});

test('group staff: a removal and a ban are told, and a ban never reveals a hidden circle', async () => {
  const [owner, member, stranger] = [await t.join('boss'), await t.join(), await t.join()];
  const g = (await t.call(owner, 'POST', '/circles', { name: 'Hidden Hill', joinMode: 'invite' })).body.id;
  await t.call(owner, 'PUT', `/groups/${g}/invites/${member.id}`);
  await t.call(member, 'PUT', `/groups/${g}/membership`);
  const p = await t.post(member, 'group', g);
  await t.call(owner, 'DELETE', `/posts/${p}`);
  await t.call(owner, 'PUT', `/groups/${g}/bans/${member.id}`, { reason: 'too loud' });
  await t.call(owner, 'PUT', `/groups/${g}/bans/${stranger.id}`, { reason: 'just in case' });
  const items = await bell(member);
  assert.deepEqual(items.map((n) => [n.kind, n.group.name, n.group.id, n.note]), [['group_ban', 'Hidden Hill', null, 'too loud'], ['removed', 'Hidden Hill', null, '']]);
  assert.ok(!JSON.stringify(items).includes(owner.handle));
  for (const who of [member, stranger]) await t.call(owner, 'DELETE', `/groups/${g}/bans/${who.id}`);
  assert.equal((await bell(member))[0].kind, 'group_unban');
  assert.deepEqual(await bell(stranger), []);
});

test('site staff closing a group tell its owner', async () => {
  const [owner, mod] = [await t.join(), await t.join('mod', 'moderator')];
  const g = await t.group(owner);
  await t.call(mod, 'POST', `/mod/groups/${g}/remove`, { reason: 'x', rule });
  assert.deepEqual((await bell(owner)).map((n) => [n.kind, n.targetType, n.group.name, n.rule]), [['removed', 'group', 'g', rule]]);
});

test('reports: staff hear of new ones except about themselves, and whoever reported hears the outcome', async () => {
  await t.db.query(`update users set role = 'member' where role <> 'member'`);
  const [mod, bad, a, b, member] = [await t.join('mod', 'moderator'), await t.join('mod', 'moderator'), await t.join('teller'), await t.join('teller'), await t.join()];
  const p = await t.post(bad, 'everyone');
  for (const who of [a, a, b]) await t.call(who, 'POST', '/reports', { targetType: 'post', targetId: p, reason: rule });
  await t.call(a, 'POST', '/reports', { targetType: 'user', targetId: bad.id, reason: rule });
  const staff = await t.call(mod, 'GET', '/notifications');
  assert.deepEqual((await bell(mod)).map((n) => [n.kind, n.count]), [['new_reports', 2]], 'two things, however many reports');
  for (const who of [a, b, bad]) assert.ok(!staff.text.includes(who.id) && !staff.text.includes(who.handle));
  assert.deepEqual([await bell(bad), await bell(member)], [[], []]);
  const { items } = (await t.call(mod, 'GET', '/mod/reports')).body;
  await t.call(mod, 'PATCH', `/mod/reports/${items.find((r: any) => r.targetId === p).id}`, { status: 'actioned' });
  await t.call(mod, 'PATCH', `/mod/reports/${items.find((r: any) => r.targetId === bad.id).id}`, { status: 'dismissed' });
  assert.deepEqual((await bell(a)).map((n) => [n.kind, n.targetType, n.status, n.rule]), [['report_closed', 'user', 'dismissed', rule], ['report_closed', 'post', 'actioned', rule]]);
  assert.deepEqual((await bell(b)).map((n) => [n.targetType, n.status]), [['post', 'actioned']]);
  assert.ok(!(await t.call(a, 'GET', '/notifications')).text.includes(mod.handle));
  assert.deepEqual(await bell(mod), [], 'nothing left to look at');
  // The automatic check tells them too.
  await t.db.query('delete from checks');
  await t.call(member, 'POST', '/posts', { body: 'flag me', audience: 'everyone' });
  await runChecks(t.db, { notPrivate: async () => null, judge: async () => ({ reason: rule, why: 'w' }) }, { dailyLimit: 1000, fallbackReason: rule });
  assert.deepEqual((await bell(mod)).map((n) => n.count), [1]);
  await t.db.query(`update users set role = 'member' where id = $1`, [mod.uid]);
  assert.deepEqual(await bell(mod), [], 'not once they have left the team');
});

test('what arrives after the list was loaded stays unread, and the list pages', async () => {
  const [author, fan] = [await t.join(), await t.join()];
  const posts = [];
  for (let i = 0; i < 23; i++) { posts.push(await t.post(author, 'everyone')); await react(fan, `/posts/${posts[i]}`); }
  const { items, next, seen } = await list(author);
  assert.equal(items.length, 20);
  assert.equal((await t.call(author, 'GET', `/notifications?cursor=${next}`)).body.items.length, 3);
  await say(fan, posts[0]!);
  await t.call(author, 'POST', '/notifications/read', { seen });
  assert.deepEqual((await bell(author)).filter((n) => !n.read).map((n) => n.kind), ['comment']);
  for (const bad of ['yesterday', '2026-13-45T00:00:00Z', 5]) assert.equal((await t.call(author, 'POST', '/notifications/read', { seen: bad })).status, 400);
});

test('many people at once cause no errors and one entry', async () => {
  const author = await t.join();
  const crowd = await Promise.all(Array.from({ length: 12 }, () => t.join()));
  const p = await t.post(author, 'everyone');
  const all = await Promise.all(crowd.flatMap((who) => [say(who, p), react(who, `/posts/${p}`), say(who, p)]));
  assert.ok(all.every((r) => r.status < 300));
  assert.deepEqual((await bell(author)).map((n) => [n.kind, n.count]).sort(), [['comment', 12], ['reaction', 12]]);
});

test('they are closed to API tokens, and go with the account or after 90 days', async () => {
  const [admin, fan] = [await t.join('adm', 'admin'), await t.join()];
  const { token } = (await t.call(admin, 'POST', '/admin/tokens', { name: 'x', access: 'write' })).body;
  for (const [method, path] of [['GET', '/notifications'], ['POST', '/notifications/read'], ['PUT', '/me/notify']] as const) assert.equal((await t.call(token, method, path, method === 'GET' ? undefined : {})).body.error, 'not_for_tokens');
  const p = await t.post(fan, 'everyone');
  await react(admin, `/posts/${p}`);
  await t.db.query(`update notifications set at = now() - interval '91 days' where user_id <> $1`, [fan.uid]);
  await purge(t.db, t.identity, t.storage);
  assert.deepEqual((await t.db.query('select distinct user_id from notifications')).rows, [{ user_id: fan.uid }]);
  await t.call(fan, 'DELETE', '/me');
  assert.equal((await t.db.query('select 1 from notifications')).rowCount, 0);
});
