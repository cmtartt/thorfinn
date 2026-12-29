import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadPack } from '../../packs/index.ts';
import { sitePackSchema } from '../../packs/schema.ts';
import { runBots } from '../src/bots.ts';
import { setup, type Person } from './helpers.ts';

const t = setup((pack) => { pack.flags = [{ id: 'one', label: 'First', about: 'x' }, { id: 'two', label: 'Second', about: 'y' }]; });
const list = async (who: Person) => (await t.call(who, 'GET', '/admin/flags')).body.items;
const set = (who: Person | string, id: string, on: unknown) => t.call(who, 'PUT', `/admin/flags/${id}`, { on });

test('flags start off, an admin switches them, and each real change is logged once', async () => {
  const admin = await t.join('adm', 'admin');
  assert.deepEqual(await list(admin), [{ id: 'one', on: false }, { id: 'two', on: false }]);
  for (const on of [false, true, true]) assert.equal((await set(admin, 'one', on)).status, 204);
  assert.deepEqual(await list(admin), [{ id: 'one', on: true }, { id: 'two', on: false }]);
  await set(admin, 'one', false);
  assert.deepEqual(await list(admin), [{ id: 'one', on: false }, { id: 'two', on: false }]);
  const log = (await t.call(admin, 'GET', '/mod/log')).body.items.filter((l: any) => l.targetType === 'flag');
  assert.deepEqual(log.map((l: any) => [l.action, l.reason]), [['flag_off', 'First'], ['flag_on', 'First']]);
  assert.equal((await set(admin, 'three', true)).status, 404);
  assert.equal((await set(admin, 'one', 'yes')).status, 400);
});

test('nobody but an admin sees or switches a flag, not even with an API token', async () => {
  const [admin, mod, member] = [await t.join('adm', 'admin'), await t.join('mod', 'moderator'), await t.join()];
  for (const who of [mod, member]) assert.deepEqual([(await t.call(who, 'GET', '/admin/flags')).status, (await set(who, 'two', true)).status], [404, 404]);
  const { token } = (await t.call(admin, 'POST', '/admin/tokens', { name: 'x', access: 'write' })).body;
  assert.deepEqual([(await t.call(token, 'GET', '/admin/flags')).status, (await set(token, 'two', true)).status], [403, 403]);
  assert.equal((await list(admin))[1].on, false);
});

test('a bot with a flag only runs while the flag is on', async () => {
  const admin = await t.join('adm', 'admin');
  const { id } = (await t.call(admin, 'POST', '/admin/bots', { handle: 'flag_bot', displayName: 'A bot' })).body;
  const pack = { ...t.pack, bots: [{ handle: 'flag_bot', script: 'havamal.ts', flag: 'two' }] };
  const run = () => runBots(t.db, pack, new URL('../../packs/norse/bots/', import.meta.url), t.base);
  const posts = async () => (await t.call(admin, 'GET', `/users/${id}/posts`)).body.items.length;
  assert.deepEqual([await run(), await posts()], [{ ran: 0, failed: 0 }, 0]);
  await set(admin, 'two', true);
  assert.deepEqual([await run(), await posts()], [{ ran: 1, failed: 0 }, 1]);
  await t.db.query(`update posts set created_at = created_at - interval '1 day'`);
  await set(admin, 'two', false);
  assert.deepEqual([await run(), await posts()], [{ ran: 0, failed: 0 }, 1]);
});

test('a pack cannot tie a bot to a flag that does not exist', () => {
  const pack = loadPack();
  const flags = [{ id: 'real', label: 'x', about: 'x' }];
  const bot = { handle: 'some_bot', script: 'a.ts' };
  assert.ok(sitePackSchema.safeParse({ ...pack, flags, bots: [{ ...bot, flag: 'real' }] }).success);
  assert.ok(!sitePackSchema.safeParse({ ...pack, flags, bots: [{ ...bot, flag: 'typo' }] }).success);
});
