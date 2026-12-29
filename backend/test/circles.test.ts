import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup, type Person } from './helpers.ts';

const t = setup();
const make = async (owner: Person, joinMode?: string, name = 'Circle') => (await t.call(owner, 'POST', '/circles', { name, joinMode })).body.id as string;
const join = (who: Person, g: string, note?: string) => t.call(who, 'PUT', `/groups/${g}/membership`, note ? { note } : undefined);
const invite = (by: Person, g: string, who: Person) => t.call(by, 'PUT', `/groups/${g}/invites/${who.id}`);
const view = (who: Person, g: string) => t.call(who, 'GET', `/groups/${g}`);
const isMember = async (who: Person, g: string) => (await view(who, g)).body?.status === 'member';

test('circles are invite-only unless told otherwise, and then nobody outside can tell they exist', async () => {
  const [owner, outsider, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  await t.call(outsider, 'PUT', `/users/${owner.id}/follow`);
  const g = await make(owner, undefined, 'Hidden hearth');
  assert.equal((await view(owner, g)).body.joinMode, 'invite');
  const missing = '00000000000';
  for (const who of [outsider, mod]) {
    for (const [method, tail] of [['GET', ''], ['PUT', '/membership'], ['GET', '/members'], ['GET', '/posts'], ['GET', '/invites']] as const) {
      const [real, none] = [await t.call(who, method, `/groups/${g}${tail}`), await t.call(who, method, `/groups/${missing}${tail}`)];
      assert.deepEqual([real.status, real.text], [none.status, none.text], `${method} ${tail}`);
    }
    for (const q of ['?query=hidden', '?kind=circle', '']) assert.ok(!(await t.call(who, 'GET', `/groups${q}`)).text.includes(g));
    assert.equal((await t.call(who, 'POST', '/reports', { targetType: 'group', targetId: g, reason: t.pack.content.reportReasons[0]!.id })).status, 404);
  }
  assert.deepEqual((await t.call(outsider, 'GET', '/feed')).body.items, [], 'not announced to followers');
  assert.ok((await t.call(owner, 'GET', '/groups?kind=circle&mine=1')).text.includes(g));
  assert.ok(!(await t.call(owner, 'GET', '/groups?kind=group')).text.includes(g));
});

test('an invitation reveals the circle to one person, who can accept or decline', async () => {
  const [owner, guest, other, m] = [await t.join(), await t.join(), await t.join(), await t.join()];
  const g = await make(owner);
  assert.equal((await invite(owner, g, guest)).status, 204);
  assert.equal((await t.call(guest, 'GET', '/me')).body.waiting.groupInvites, 1);
  const [mine] = (await t.call(guest, 'GET', '/me/group-invites')).body.items;
  assert.deepEqual([mine.group.id, mine.group.status, mine.invitedBy.id], [g, 'invited', owner.id]);
  assert.equal(mine.group.rules, undefined, 'only the name and description before joining');
  assert.equal((await t.call(guest, 'GET', `/groups/${g}/members`)).status, 404, 'never who is in it');
  assert.equal((await view(other, g)).status, 404);
  assert.deepEqual((await join(guest, g)).body, { status: 'member' });
  assert.equal((await t.call(guest, 'GET', '/me')).body.waiting.groupInvites, 0);

  await invite(owner, g, m);
  assert.equal((await t.call(m, 'DELETE', `/me/group-invites/${g}`)).status, 204);
  assert.equal((await join(m, g)).status, 404, 'declining closes the door again');
  await invite(owner, g, m);
  await t.call(owner, 'DELETE', `/groups/${g}/invites/${m.id}`);
  assert.equal((await join(m, g)).status, 404, 'so does withdrawing it');
  assert.equal((await invite(guest, g, other)).body.error, 'group_staff_only');
});

test('approval: ask, wait, and be let in or turned down', async () => {
  const [owner, asks, declined, sneaky] = [await t.join(), await t.join(), await t.join(), await t.join()];
  const g = await make(owner, 'approval', 'Ask first');
  assert.ok((await t.call(asks, 'GET', '/groups?query=ask first')).text.includes(g), 'listed by name');
  assert.equal((await view(asks, g)).body.rules, undefined);
  assert.deepEqual((await join(asks, g, 'Met you at the moot')).body, { status: 'requested' });
  await join(declined, g);
  assert.equal(await isMember(asks, g), false);
  assert.equal((await t.call(asks, 'GET', `/groups/${g}/posts`)).status, 404);
  assert.equal((await t.call(sneaky, 'PUT', `/groups/${g}/requests/${sneaky.id}`)).status, 404, 'nobody lets themselves in');
  const waiting = (await t.call(owner, 'GET', `/groups/${g}/requests`)).body.items;
  assert.deepEqual(waiting.map((w: any) => [w.id, w.note]), [[asks.id, 'Met you at the moot'], [declined.id, '']]);
  assert.equal((await t.call(owner, 'PUT', `/groups/${g}/requests/${asks.id}`)).status, 204);
  assert.equal((await t.call(owner, 'DELETE', `/groups/${g}/requests/${declined.id}`)).status, 204);
  assert.equal(await isMember(asks, g), true);
  assert.equal((await view(declined, g)).body.status, 'none');
  assert.equal((await t.call(owner, 'PUT', `/groups/${g}/requests/${declined.id}`)).status, 404);
  await join(sneaky, g);
  assert.equal((await t.call(sneaky, 'DELETE', `/groups/${g}/membership`)).status, 204, 'a request can be taken back');
  assert.equal((await view(sneaky, g)).body.status, 'none');
});

test('opening a circle up does not let anyone in by itself', async () => {
  const [owner, asks, later] = [await t.join(), await t.join(), await t.join()];
  const g = await make(owner, 'approval');
  await join(asks, g);
  await t.call(owner, 'PATCH', `/circles/${g}/settings`, { joinMode: 'open' });
  assert.equal(await isMember(asks, g), false);
  assert.deepEqual((await join(later, g)).body, { status: 'member' });
  await t.call(owner, 'PATCH', `/circles/${g}/settings`, { joinMode: 'invite' });
  assert.equal((await view(asks, g)).status, 404, 'closing it hides it');
  assert.equal(await isMember(later, g), true, 'but members stay');
});

test('customization: leaders only, known options only, and older circles get defaults', async () => {
  const [owner, m] = [await t.join(), await t.join()];
  const g = await make(owner, 'open');
  await join(m, g);
  const set = (who: Person, body: object) => t.call(who, 'PATCH', `/circles/${g}/settings`, body);
  assert.equal((await set(m, { rules: 'mine now' })).body.error, 'group_staff_only');
  for (const bad of [{ features: { voice: true } }, { accent: 'neon' }, { hideReports: true }, { ownerTitle: 'x'.repeat(31) }]) assert.equal((await set(owner, bad)).status, 400);
  const accent = t.pack.look.accents.at(-1)!.id;
  await set(owner, { rules: 'Be kind', ownerTitle: 'Speaker', accent });
  await set(owner, { welcome: 'Come in' });
  const { body } = await view(m, g);
  assert.deepEqual([body.rules, body.welcome, body.ownerTitle, body.moderatorTitle, body.accent], ['Be kind', 'Come in', 'Speaker', '', accent]);
  await t.db.query(`update groups set settings = '{"accent": "retired", "somethingOld": 1}' where id = $1`, [await t.uuid('group', g)]);
  assert.deepEqual([(await view(m, g)).body.accent, (await view(m, g)).body.rules], [t.pack.look.accents[0]!.id, '']);
});

test('groups stay open and have no circle settings', async () => {
  const owner = await t.join();
  const g = (await t.call(owner, 'POST', '/groups', { name: 'Plain' })).body.id;
  assert.equal((await t.call(owner, 'PATCH', `/circles/${g}/settings`, { joinMode: 'invite' })).status, 404);
  assert.equal((await invite(owner, g, await t.join())).status, 404);
  assert.equal((await view(owner, g)).body.accent, null);
  await assert.rejects(t.db.query(`update groups set join_mode = 'invite' where id = $1`, [await t.uuid('group', g)]), /only_circles/);
});

test('blocks and bans hold around invitations and requests', async () => {
  const [owner, blocker, banned] = [await t.join(), await t.join(), await t.join()];
  const g = await make(owner);
  await t.call(blocker, 'PUT', `/users/${owner.id}/block`);
  assert.equal((await invite(owner, g, blocker)).status, 404, 'blocking someone stops their invitations');
  await invite(owner, g, banned);
  assert.equal((await t.call(owner, 'PUT', `/groups/${g}/bans/${banned.id}`, { reason: 'x' })).status, 204);
  assert.equal((await join(banned, g)).status, 404, 'a ban cancels the invitation');
  assert.equal((await invite(owner, g, banned)).body.error, 'already_banned');
});

test('a ban and an approval at the same moment never leave a banned member inside', async () => {
  const owner = await t.join();
  const g = await make(owner, 'approval');
  for (let i = 0; i < 10; i++) {
    const m = await t.join();
    await join(m, g);
    await Promise.all([t.call(owner, 'PUT', `/groups/${g}/requests/${m.id}`), t.call(owner, 'PUT', `/groups/${g}/bans/${m.id}`, { reason: 'x' })]);
    assert.equal((await t.db.query('select 1 from group_members where user_id = $1', [m.uid])).rowCount, 0);
  }
});

test('search finds any part of a handle or display name, and nobody hidden', async () => {
  const [me, them] = [await t.join(), await t.join('findable')];
  await t.call(them, 'PATCH', '/me', { displayName: 'Astrid Of The Lake' });
  const find = async (q: string) => (await t.call(me, 'GET', `/users?query=${encodeURIComponent(q)}`)).body.items.map((u: any) => u.id);
  for (const q of ['ndabl', 'FINDABLE', 'the lake', 'astrid']) assert.deepEqual(await find(q), [them.id], q);
  assert.deepEqual(await find('%'), [], 'symbols are ordinary letters');
  await t.call(them, 'PUT', `/users/${me.id}/block`);
  assert.deepEqual(await find('astrid'), []);
});
