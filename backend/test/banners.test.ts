import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { purge } from '../src/purge.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
const picture = (color = 'red') => sharp({ create: { width: 900, height: 600, channels: 3, background: color } }).jpeg().withExif({ IFD0: { Make: 'SECRETCAM' } }).toBuffer();
const upload = async (who: Person, path: string) => {
  const res = await fetch(`${t.base}/v1${path}`, { method: 'PUT', headers: { authorization: `Bearer ${who.token}`, 'content-type': 'image/jpeg' }, body: new Uint8Array(await picture()) });
  return { status: res.status, body: await res.json() as any };
};
const open = async (who: Person, id: string) => {
  const res = await fetch(`${t.base}/v1/media/${id}`, { headers: { authorization: `Bearer ${who.token}` } });
  return { status: res.status, data: Buffer.from(await res.arrayBuffer()) };
};
const reason = t.pack.content.reportReasons[0]!.id;
const circle = async (owner: Person, joinMode = 'invite') => (await t.call(owner, 'POST', '/circles', { name: 'C', joinMode })).body.id as string;

test('a profile banner is three times as wide as it is tall, carries nothing hidden, and can be removed', async () => {
  const [me, viewer, blocked] = [await t.join(), await t.join(), await t.join()];
  assert.equal((await t.call(viewer, 'GET', `/users/${me.id}`)).body.bannerId, null);
  const { bannerId } = (await upload(me, '/me/banner')).body;
  const { data } = await open(viewer, bannerId);
  const meta = await sharp(data).metadata();
  assert.deepEqual([meta.width, meta.height, meta.exif], [1500, 500, undefined]);
  assert.ok(!data.includes('SECRETCAM'));
  assert.equal((await t.call(viewer, 'GET', `/users/${me.id}`)).body.bannerId, bannerId);
  assert.equal((await t.call(me, 'GET', '/me')).body.bannerId, bannerId);
  await t.call(me, 'PUT', `/users/${blocked.id}/block`);
  assert.equal((await open(blocked, bannerId)).status, 404);
  assert.equal((await t.call(me, 'DELETE', '/me/banner')).status, 204);
  assert.equal((await open(viewer, bannerId)).status, 404);
});

test('only the owner can set a group banner', async () => {
  const [owner, mod, member, outsider, admin] = [await t.join(), await t.join(), await t.join(), await t.join(), await t.join('adm', 'admin')];
  const g = await t.group(owner, [[mod, 'moderator'], [member, 'member']]);
  for (const who of [mod, member]) {
    assert.equal((await upload(who, `/groups/${g}/banner`)).body.error, 'group_staff_only');
    assert.equal((await t.call(who, 'DELETE', `/groups/${g}/banner`)).body.error, 'group_staff_only');
  }
  for (const who of [outsider, admin]) assert.equal((await upload(who, `/groups/${g}/banner`)).status, 404);
  const { bannerId } = (await upload(owner, `/groups/${g}/banner`)).body;
  assert.equal((await t.call(outsider, 'GET', `/groups/${g}`)).body.bannerId, bannerId);
  assert.equal((await open(outsider, bannerId)).status, 200, 'a public group\u2019s banner is public');
  assert.equal((await t.db.query('select 1 from media where owner_id = any($1)', [[mod.uid, member.uid, outsider.uid, admin.uid]])).rowCount, 0, 'refused uploads leave nothing');
});

test('a circle\u2019s banner shows only to people who can see the circle', async () => {
  const [owner, guest, outsider, mod] = [await t.join(), await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const g = await circle(owner);
  const { bannerId } = (await upload(owner, `/groups/${g}/banner`)).body;
  for (const who of [outsider, guest, mod]) assert.equal((await open(who, bannerId)).status, 404);
  assert.equal((await t.call(mod, 'POST', `/mod/groups/${g}/banner/remove`, { reason: 'x' })).status, 404, 'nor can staff act on what they cannot see');
  await t.call(owner, 'PUT', `/groups/${g}/invites/${guest.id}`);
  assert.equal((await open(guest, bannerId)).status, 200, 'an invited person sees it');
  await t.call(guest, 'DELETE', `/me/group-invites/${g}`);
  assert.equal((await open(guest, bannerId)).status, 404);
});

test('a reported banner is kept for moderators, who can remove it with a reason', async () => {
  const [owner, guest, mod, member] = [await t.join(), await t.join(), await t.join('mod', 'moderator'), await t.join()];
  const g = await circle(owner);
  await t.call(owner, 'PUT', `/groups/${g}/invites/${guest.id}`);
  const banners = { user: (await upload(owner, '/me/banner')).body.bannerId, group: (await upload(owner, `/groups/${g}/banner`)).body.bannerId };
  const files = await Promise.all(Object.values(banners).map((id) => t.uuid('media', id)));
  for (const [type, id] of [['user', owner.id], ['group', g]] as const) {
    assert.equal((await t.call(guest, 'POST', '/reports', { targetType: type, targetId: id, reason })).status, 204);
    const { id: report } = (await t.call(mod, 'GET', '/mod/reports')).body.items.find((r: any) => r.targetId === id);
    const seen = (await t.call(mod, 'GET', `/mod/reports/${report}`)).body;
    assert.deepEqual([seen.content.bannerId, seen.hasBanner], [banners[type], true]);
    assert.equal((await open(mod, banners[type])).status, 200);
    const path = `/mod/${type}s/${id}/banner/remove`;
    assert.equal((await t.call(member, 'POST', path, { reason: 'x' })).status, 404);
    assert.equal((await t.call(mod, 'POST', path, {})).status, 400, 'a reason is required');
    assert.equal((await t.call(mod, 'POST', path, { reason: 'rule 2' })).status, 204);
    assert.equal((await t.call(mod, 'POST', path, { reason: 'again' })).status, 404);
    assert.equal((await open(owner, banners[type])).status, 404, 'gone, even for the owner');
    await purge(t.db, t.identity, t.storage);
    assert.equal((await open(mod, banners[type])).status, 200, 'kept while the report is open');
    assert.equal((await t.call(mod, 'GET', `/mod/reports/${report}`)).body.hasBanner, false);
    await t.call(mod, 'PATCH', `/mod/reports/${report}`, { status: 'actioned' });
  }
  const log = (await t.call(mod, 'GET', '/mod/log')).body.items;
  for (const action of ['banner_remove', 'group_banner_remove']) assert.equal(log.find((l: any) => l.action === action)?.reason, 'rule 2');
  await purge(t.db, t.identity, t.storage);
  for (const f of files) assert.equal(await t.storage.get(f), null);
});

test('only admins remove another moderator\u2019s banner', async () => {
  const [mod, staff, admin] = [await t.join('mod', 'moderator'), await t.join('mod', 'moderator'), await t.join('adm', 'admin')];
  await upload(staff, '/me/banner');
  const g = await t.group(staff);
  await upload(staff, `/groups/${g}/banner`);
  for (const path of [`/mod/users/${staff.id}/banner/remove`, `/mod/groups/${g}/banner/remove`]) {
    assert.equal((await t.call(mod, 'POST', path, { reason: 'x' })).body.error, 'admins_only');
    assert.equal((await t.call(admin, 'POST', path, { reason: 'x' })).status, 204);
  }
});

test('banners are erased with the group, or with the account of whoever uploaded them', async () => {
  const [owner, heir, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const [kept, closed, removed] = [await t.group(owner, [[heir, 'moderator']]), await t.group(owner), await t.group(owner)];
  const files: string[] = [];
  for (const path of ['/me/banner', ...[kept, closed, removed].map((g) => `/groups/${g}/banner`)]) files.push(await t.uuid('media', (await upload(owner, path)).body.bannerId));
  await t.call(owner, 'DELETE', `/groups/${closed}`);
  await t.call(mod, 'POST', `/mod/groups/${removed}/remove`, { reason: 'x' });
  assert.deepEqual(await purge(t.db, t.identity, t.storage), { purged: 0, failed: 0 });
  assert.deepEqual(await Promise.all(files.map(async (f) => !!(await t.storage.get(f)))), [true, true, false, false]);
  await t.call(owner, 'DELETE', '/me');
  assert.equal((await t.call(heir, 'GET', `/groups/${kept}`)).body.bannerId, null);
  assert.deepEqual(await purge(t.db, t.identity, t.storage), { purged: 1, failed: 0 });
  for (const f of files) assert.equal(await t.storage.get(f), null);
});
