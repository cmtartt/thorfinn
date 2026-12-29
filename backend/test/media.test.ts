import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { purge } from '../src/purge.ts';
import { setup, type Person } from './helpers.ts';

const t = setup();
/** A test picture: left half red, right half blue. */
const picture = (width = 400, height = 200) => sharp({ create: { width, height, channels: 3, background: 'blue' } })
  .composite([{ input: { create: { width: width / 2, height, channels: 3, background: 'red' } }, left: 0, top: 0 }]);
const upload = async (who: Person, body: Buffer, type = 'image/jpeg', query = '') => {
  const res = await fetch(`${t.base}/v1/me/avatar${query}`, { method: 'PUT', headers: { authorization: `Bearer ${who.token}`, 'content-type': type }, body: new Uint8Array(body) });
  return { status: res.status, body: await res.json() as any };
};
const open = async (who: Person, id: string) => {
  const res = await fetch(`${t.base}/v1/media/${id}`, { headers: { authorization: `Bearer ${who.token}` } });
  return { status: res.status, type: res.headers.get('content-type'), data: Buffer.from(await res.arrayBuffer()) };
};

test('a picture is made square, and its location and other hidden data are stripped', async () => {
  const me = await t.join();
  const original = await picture().jpeg().withExif({ IFD0: { Make: 'SECRETCAM' }, IFD3: { GPSLatitude: '64/1 8/1 0/1', GPSLatitudeRef: 'N' } }).toBuffer();
  assert.ok(original.includes('SECRETCAM'), 'the test picture really carries hidden data');
  const { body } = await upload(me, original);
  const { data, type } = await open(me, body.avatarId);
  const meta = await sharp(data).metadata();
  assert.deepEqual([type, meta.width, meta.height], ['image/webp', 512, 512]);
  assert.equal(meta.exif ?? meta.xmp ?? meta.iptc, undefined);
  assert.ok(!data.includes('SECRETCAM'));
  assert.equal((await t.call(me, 'GET', '/me')).body.avatarId, body.avatarId);
});

test('the chosen crop is the one kept, even for a sideways phone photo', async () => {
  const me = await t.join();
  const color = async (id: string) => { const { channels } = await sharp((await open(me, id)).data).stats(); return channels[0]!.mean > channels[2]!.mean ? 'red' : 'blue'; };
  const flat = await picture().png().toBuffer();
  assert.equal(await color((await upload(me, flat, 'image/png', '?x=0&y=0&w=0.5&h=1')).body.avatarId), 'red');
  assert.equal(await color((await upload(me, flat, 'image/png', '?x=0.5&y=0&w=0.5&h=1')).body.avatarId), 'blue');
  const sideways = await picture().jpeg().withMetadata({ orientation: 6 }).toBuffer(); // red ends up on top
  assert.equal(await color((await upload(me, sideways, 'image/jpeg', '?x=0&y=0&w=1&h=0.5')).body.avatarId), 'red');
});

test('things that are not pictures are refused', async () => {
  const me = await t.join();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>alert(1)</script></svg>');
  assert.equal((await upload(me, svg, 'image/png')).body.error, 'unreadable_picture');
  assert.equal((await upload(me, svg, 'image/svg+xml')).body.error, 'unreadable_picture');
  assert.equal((await upload(me, Buffer.from('nonsense'))).status, 400);
  assert.equal((await upload(me, Buffer.alloc(9 * 1024 * 1024))).status, 413);
  assert.equal((await upload(me, await picture().png().toBuffer(), 'image/png', '?x=0&y=0&w=5&h=1')).status, 400);
  assert.equal((await t.db.query('select 1 from media where owner_id = $1', [me.uid])).rowCount, 0);
});

test('a picture follows the visibility rules', async () => {
  const [me, viewer, blocked, mod] = [await t.join(), await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const { avatarId } = (await upload(me, await picture().jpeg().toBuffer())).body;
  assert.equal((await open(viewer, avatarId)).status, 200);
  assert.equal((await t.call(viewer, 'GET', `/users/${me.id}`)).body.avatarId, avatarId);
  await t.call(me, 'PUT', `/users/${blocked.id}/block`);
  assert.equal((await open(blocked, avatarId)).status, 404);
  assert.equal((await fetch(`${t.base}/v1/media/${avatarId}`)).status, 401);
  await t.call(mod, 'PUT', `/mod/users/${me.id}/ban`, { reason: 'x' });
  assert.equal((await open(viewer, avatarId)).status, 404);
});

test('replaced and removed pictures stop loading at once, and the files are erased', async () => {
  const [me, viewer] = [await t.join(), await t.join()];
  const jpg = await picture().jpeg().toBuffer();
  const first = (await upload(me, jpg)).body.avatarId;
  const second = (await upload(me, jpg)).body.avatarId;
  assert.equal((await open(viewer, first)).status, 404);
  assert.equal((await t.call(me, 'DELETE', '/me/avatar')).status, 204);
  assert.equal((await open(viewer, second)).status, 404);
  const files = await Promise.all([first, second].map((id) => t.uuid('media', id)));
  for (const f of files) assert.ok(await t.storage.get(f));
  await purge(t.db, t.identity, t.storage);
  for (const f of files) assert.equal(await t.storage.get(f), null);
  const third = await t.uuid('media', (await upload(me, jpg)).body.avatarId);
  await t.call(me, 'DELETE', '/me');
  await purge(t.db, t.identity, t.storage);
  assert.equal(await t.storage.get(third), null, 'deleting an account erases its picture');
});

test('a reported picture is kept for the moderators, then erased', async () => {
  const [me, reporter, mod] = [await t.join(), await t.join(), await t.join('mod', 'moderator')];
  const jpg = await picture().jpeg().toBuffer();
  const { avatarId } = (await upload(me, jpg)).body;
  const file = await t.uuid('media', avatarId);
  await t.call(reporter, 'POST', '/reports', { targetType: 'user', targetId: me.id, reason: t.pack.content.reportReasons[0]!.id });
  await upload(me, jpg); // swapped for an innocent one
  await purge(t.db, t.identity, t.storage);
  assert.equal((await open(mod, avatarId)).status, 200, 'staff see what was reported');
  assert.equal((await open(reporter, avatarId)).status, 404, 'nobody else does');
  const report = (await t.call(mod, 'GET', '/mod/reports')).body.items.find((r: any) => r.targetId === me.id);
  assert.equal((await t.call(reporter, 'POST', `/mod/users/${me.id}/avatar/remove`, { reason: 'x' })).status, 404);
  assert.equal((await t.call(mod, 'POST', `/mod/users/${me.id}/avatar/remove`, { reason: 'x' })).status, 204);
  assert.equal((await t.call(me, 'GET', '/me')).body.avatarId, null);
  await t.call(mod, 'PATCH', `/mod/reports/${report.id}`, { status: 'actioned' });
  await purge(t.db, t.identity, t.storage);
  assert.equal(await t.storage.get(file), null);
});
