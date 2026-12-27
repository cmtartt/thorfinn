import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './helpers.ts';

const t = setup((pack) => { pack.settings.features.groups = false; pack.settings.features.circles = false; pack.settings.features.comments = false; });

test('a site with groups and comments switched off has no trace of them', async () => {
  const me = await t.join();
  const g = await t.group(me);
  await t.db.query(`insert into feed_items (type, actor_id, subject_id, audience) values ('group_created', $1, $2, 'everyone')`, [me.id, g]);
  const p = (await t.call(me, 'POST', '/posts', { body: 'still works', audience: 'everyone' })).body.id;
  for (const [method, path] of [['GET', '/groups'], ['POST', '/groups'], ['GET', `/groups/${g}`], ['GET', `/posts/${p}/comments`], ['POST', `/posts/${p}/comments`]] as const) {
    assert.deepEqual([(await t.call(me, method, path, method === 'POST' ? {} : undefined)).body], [{ error: 'not_found' }]);
  }
  assert.equal((await t.call(me, 'POST', '/posts', { body: 'x', audience: 'group', groupId: g })).status, 400);
  assert.deepEqual((await t.call(me, 'GET', '/feed')).body.items.map((i: any) => i.type), ['post']);
});
