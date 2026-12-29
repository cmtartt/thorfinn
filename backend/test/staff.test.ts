import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, type Person } from './helpers.ts';

const t = setup();
const reason = t.pack.content.reportReasons[0]!.id;
const report = (who: Person, targetType: string, targetId: string, note = '') => t.call(who, 'POST', '/reports', { targetType, targetId, reason, note });

test('several reports of one thing show once, open together and close together', async () => {
  const [author, a, b, c, mod] = [await t.join(), await t.join(), await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const [p, other] = [await t.post(author, 'everyone'), await t.post(author, 'everyone')];
  await report(a, 'post', p, 'first'); await report(b, 'post', p, 'second'); await report(c, 'post', p); await report(a, 'post', other);
  assert.equal((await t.call(mod, 'GET', '/me')).body.waiting.reports, 2);
  assert.equal((await t.call(a, 'GET', '/me')).body.waiting.reports, 0);
  const list = (await t.call(mod, 'GET', '/mod/reports')).body.items;
  assert.deepEqual(list.map((r: any) => [r.targetId, r.times]), [[p, 3], [other, 1]]);
  const open = async () => (await t.call(mod, 'GET', `/mod/reports/${list[0].id}`)).body;
  const full = await open();
  assert.deepEqual([full.note, full.others.map((o: any) => o.note), full.stillThere], ['first', ['second', ''], true]);
  assert.deepEqual(full.aboutStanding, { role: 'member', banned: false, deleted: false });
  await t.call(mod, 'POST', `/mod/posts/${p}/remove`, { reason: 'x' });
  await t.call(mod, 'PUT', `/mod/users/${author.id}/ban`, { reason: 'x' });
  const after = await open();
  assert.deepEqual([after.stillThere, after.aboutStanding.banned], [false, true]);
  await t.call(mod, 'PATCH', `/mod/reports/${list[0].id}`, { status: 'actioned' });
  assert.deepEqual((await t.call(mod, 'GET', '/mod/reports')).body.items.map((r: any) => r.targetId), [other], 'unrelated reports stay open');
  const views = (await t.call(mod, 'GET', '/mod/log')).body.items.filter((l: any) => l.action === 'report_view');
  assert.equal(views.length, 1, 'refreshing does not flood the log');
});

test('staff can look up anyone, banned or blocking them; members cannot', async () => {
  const [mod, m, banned] = [await t.join('mod', 'moderator'), await t.join('lookme'), await t.join('lookbanned')];
  await t.call(m, 'PUT', `/users/${mod.id}/block`);
  await t.call(mod, 'PUT', `/mod/users/${banned.id}/ban`, { reason: 'Spam', internalNote: 'third time' });
  const find = async (q: string) => (await t.call(mod, 'GET', `/mod/users?${q}`)).body.items;
  assert.deepEqual((await find('query=look')).map((u: any) => [u.id, u.banned]).sort(), [[m.id, false], [banned.id, true]].sort());
  assert.ok((await find('show=banned')).some((u: any) => u.id === banned.id));
  assert.ok(!(await find('show=banned')).some((u: any) => u.id === m.id));
  assert.ok((await find('show=staff')).every((u: any) => u.role !== 'member'));
  const { body } = await t.call(mod, 'GET', `/mod/users/${banned.id}`);
  assert.deepEqual([body.banned, body.bans[0].reason, body.bans[0].internalNote, body.bans[0].by], [true, 'Spam', 'third time', mod.handle]);
  for (const path of ['/mod/users?query=look', `/mod/users/${banned.id}`]) assert.equal((await t.call(m, 'GET', path)).status, 404);
});

test('staff are never told about reports about themselves', async () => {
  const [mod, other, m] = [await t.join('mod', 'moderator'), await t.join('mod', 'moderator'), await t.join()];
  const before = (await t.call(mod, 'GET', '/me')).body.waiting.reports;
  await report(m, 'user', mod.id);
  assert.equal((await t.call(mod, 'GET', '/me')).body.waiting.reports, before);
  assert.equal((await t.call(mod, 'GET', `/mod/users/${mod.id}`)).body.reports, null);
  assert.equal((await t.call(other, 'GET', `/mod/users/${mod.id}`)).body.reports.open, 1);
});

test('the site log says nothing about what happens inside a hidden circle', async () => {
  const [mod, owner, m] = [await t.join('mod', 'moderator'), await t.join(), await t.join()];
  const log = async () => (await t.call(mod, 'GET', '/mod/log')).text;
  const make = async (path: string, body: object) => (await t.call(owner, 'POST', path, body)).body.id as string;
  const [hidden, listed, plain] = [await make('/circles', { name: 'h' }), await make('/circles', { name: 'l', joinMode: 'open' }), await make('/groups', { name: 'p' })];
  for (const g of [hidden, listed, plain]) await t.call(owner, 'PUT', `/groups/${g}/bans/${m.id}`, { reason: `reason-${g}` });
  const text = await log();
  assert.ok(!text.includes(hidden));
  assert.ok(text.includes(listed) && text.includes(plain));
  await t.call(owner, 'DELETE', `/groups/${hidden}`);
  assert.ok(!(await log()).includes(hidden), 'not after it is deleted either');
});

test('group staff can tell which posts they may remove', async () => {
  const [owner, m] = [await t.join(), await t.join()];
  const g = await t.group(owner, [[m, 'member']]);
  const p = await t.post(m, 'group', g);
  assert.equal((await t.call(owner, 'GET', `/posts/${p}`)).body.group.yourRole, 'owner');
  assert.equal((await t.call(m, 'GET', `/posts/${p}`)).body.group.yourRole, 'member');
});

test('staff pages say whose profile would open, matching what the profile page does', async () => {
  const [mod, other, fine, banned, gone, blocker] = [await t.join('mod', 'moderator'), await t.join('mod', 'moderator'), await t.join(), await t.join(), await t.join(), await t.join()];
  for (const p of [fine, banned, gone, blocker]) await report(p === fine ? banned : fine, 'user', p.id);
  for (const p of [fine, banned, gone, blocker]) await t.call(other, 'PUT', `/mod/users/${p.id}/ban`, { reason: 'x' });
  for (const p of [fine, gone, blocker]) await t.call(other, 'DELETE', `/mod/users/${p.id}/ban`);
  await t.call(gone, 'DELETE', '/me');
  await t.call(blocker, 'PUT', `/users/${mod.id}/block`);

  const queue = (await t.call(mod, 'GET', '/mod/reports')).body.items;
  const log = (await t.call(mod, 'GET', '/mod/log')).body.items;
  for (const [p, opens] of [[fine, true], [banned, false], [gone, false], [blocker, false]] as const) {
    assert.equal((await t.call(mod, 'GET', `/users/${p.id}`)).status === 200, opens);
    const listed = queue.find((r: any) => r.about?.id === p.id);
    assert.equal(listed.about.hasProfile, opens);
    const opened = (await t.call(mod, 'GET', `/mod/reports/${listed.id}`)).body;
    assert.deepEqual([opened.about.hasProfile, opened.reporter.hasProfile], [opens, p !== fine], 'the reporter too');
    const entries = log.filter((l: any) => l.targetId === p.id);
    assert.ok(entries.length && entries.every((l: any) => l.targetHasProfile === opens && l.actorHasProfile));
    if (p === gone) continue; // no moderator page either
    const page = (await t.call(mod, 'GET', `/mod/users/${p.id}`)).body;
    assert.deepEqual([page.hasProfile, page.bans[0].byId, page.bans[0].byHasProfile], [opens, other.id, true]);
  }
  await t.call(other, 'DELETE', '/me');
  assert.equal((await t.call(mod, 'GET', `/mod/users/${fine.id}`)).body.bans[0].byHasProfile, false);
  assert.ok((await t.call(mod, 'GET', '/mod/log')).body.items.filter((l: any) => l.actorId === other.id).every((l: any) => !l.actorHasProfile));
});
