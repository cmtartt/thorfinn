import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, type Person } from './helpers.ts';

const t = setup();
const reason = t.pack.content.reportReasons[0]!.id;
const report = (who: Person, targetType: string, targetId: string, note = '') => t.call(who, 'POST', '/reports', { targetType, targetId, reason, note });
const queue = async (who: Person, status = 'open') => (await t.call(who, 'GET', `/mod/reports?status=${status}`)).body.items as any[];

test('a private post opens to staff only once reported, and opening it is logged', async () => {
  const [author, friend, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  await t.befriend(author, friend);
  const p = await t.post(author, 'friends');
  assert.equal((await t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'x' })).status, 404, 'unreported: untouchable');
  assert.equal((await report(friend, 'post', p, 'please look')).status, 204);
  assert.equal((await report(friend, 'post', p)).status, 204, 'reporting twice is harmless');
  const mine = (await queue(mod)).filter((r) => r.targetId === p);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].about.id, author.id);
  assert.ok(!JSON.stringify(mine).includes('hello'), 'the list shows no content');

  const opened = (await t.call(mod, 'GET', `/mod/reports/${mine[0].id}`)).body;
  assert.deepEqual([opened.content.body, opened.note, opened.reporter.id], ['hello', 'please look', friend.id]);
  assert.equal(await t.sees(mod, p), false, 'ordinary browsing still cannot open it');
  assert.equal((await t.call(mod, 'POST', `/mod/posts/${p}/remove`, {})).status, 400, 'a reason is required');
  assert.equal((await t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'rule 1' })).status, 204);
  assert.equal(await t.sees(friend, p), false);
  assert.equal((await t.call(mod, 'PATCH', `/mod/reports/${mine[0].id}`, { status: 'actioned' })).status, 204);
  assert.equal((await t.call(mod, 'PATCH', `/mod/reports/${mine[0].id}`, { status: 'dismissed' })).body.error, 'already_handled');
  assert.equal((await queue(mod, 'actioned'))[0].id, mine[0].id);
  const actions = (await t.call(mod, 'GET', '/mod/log')).body.items.map((l: any) => l.action);
  assert.deepEqual(actions.slice(0, 3), ['report_actioned', 'post_remove', 'report_view']);
});

test('every kind of thing can be reported, and the copy survives deletion', async () => {
  const [author, reporter, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const g = (await t.call(author, 'POST', '/groups', { name: 'Reported group' })).body.id;
  const p = await t.post(author, 'everyone');
  const c = await t.comment(author, p);
  for (const [type, id] of [['user', author.id], ['group', g], ['post', p], ['comment', c]] as const) {
    assert.equal((await report(reporter, type, id)).status, 204, type);
  }
  await t.call(author, 'DELETE', `/posts/${p}`);
  const found = (await queue(mod)).filter((r) => r.about?.id === author.id);
  assert.equal(found.length, 4);
  const post = found.find((r) => r.targetType === 'post');
  assert.equal((await t.call(mod, 'GET', `/mod/reports/${post.id}`)).body.content.body, 'hello');
  assert.equal((await t.call(mod, 'POST', `/mod/comments/${c}/remove`, { reason: 'x' })).status, 204);
  assert.equal((await t.call(mod, 'POST', `/mod/groups/${g}/remove`, { reason: 'x' })).status, 204);
  assert.equal((await t.call(author, 'GET', `/groups/${g}`)).status, 404);
});

test('you can only report what you can see, or someone you blocked, and never yourself', async () => {
  const [a, b] = [await t.join(), await t.join()];
  const hidden = await t.post(a, 'friends');
  assert.equal((await report(b, 'post', hidden)).status, 404);
  assert.equal((await report(b, 'user', b.id)).body.error, 'cannot_target_self');
  assert.equal((await t.call(b, 'POST', '/reports', { targetType: 'user', targetId: a.id, reason: 'invented' })).status, 400);
  await t.call(b, 'PUT', `/users/${a.id}/block`);
  assert.equal((await report(b, 'user', a.id)).status, 204, 'after blocking someone');
  assert.equal((await report(a, 'user', b.id)).status, 404, 'the blocked person learns nothing');
});

test('staff are kept away from reports about themselves', async () => {
  const [mod, other, reporter] = [await t.join('mod', 'moderator'), await t.join('mod', 'moderator'), await t.join()];
  await report(reporter, 'user', mod.id);
  const r = (await queue(other)).find((x) => x.about?.id === mod.id);
  assert.ok(r);
  assert.ok(!(await queue(mod)).some((x) => x.id === r.id));
  assert.equal((await t.call(mod, 'GET', `/mod/reports/${r.id}`)).status, 404);
  assert.equal((await t.call(mod, 'PATCH', `/mod/reports/${r.id}`, { status: 'dismissed' })).status, 404);
});

test('members cannot reach the queue or removal tools, and only admins act on staff content', async () => {
  const [m, mod, mod2, admin] = [await t.join(), await t.join('mod', 'moderator'), await t.join('mod', 'moderator'), await t.join('adm', 'admin')];
  const p = await t.post(mod2, 'everyone');
  await report(m, 'post', p);
  const id = (await queue(mod)).find((r) => r.targetId === p).id;
  for (const [method, path, body] of [
    ['GET', '/mod/reports'], ['GET', `/mod/reports/${id}`], ['PATCH', `/mod/reports/${id}`, { status: 'dismissed' }],
    ['POST', `/mod/posts/${p}/remove`, { reason: 'x' }], ['POST', `/mod/comments/${p}/remove`, { reason: 'x' }], ['POST', `/mod/groups/${p}/remove`, { reason: 'x' }],
  ] as const) assert.deepEqual((await t.call(m, method, path, body)).body, { error: 'not_found' }, path);
  assert.equal((await t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'x' })).body.error, 'admins_only');
  assert.equal((await t.call(admin, 'POST', `/mod/posts/${p}/remove`, { reason: 'x' })).status, 204);
});
