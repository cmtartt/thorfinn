import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { connect, migrate } from '../src/db.ts';
import { adminUrl } from './helpers.ts';

test('a live site from before short IDs keeps everything when it is upgraded', async (t) => {
  const all = new URL('../migrations/', import.meta.url);
  const old = pathToFileURL(`${await mkdtemp(`${tmpdir()}/old-`)}/`);
  for (const f of await readdir(all)) if (f < '007') await cp(new URL(f, all), new URL(f, old));
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const root = connect(adminUrl, 1);
  await root.query(`create database ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const db = connect(url.href, 2);
  t.after(async () => { await db.end(); await root.query(`drop database ${name} with (force)`); await root.end(); });
  assert.equal((await migrate(db, old)).length, 6);

  const add = async (sql: string, values: unknown[] = []) => (await db.query(`${sql} returning id`, values)).rows[0].id as string;
  const [a, b] = [await add(`insert into users (auth_provider_id, handle, display_name) values ('p-a', 'ann', 'Ann')`), await add(`insert into users (auth_provider_id, handle) values ('p-b', 'ben')`)];
  const face = await add(`insert into media (owner_id, purpose, content_type, width, height, bytes) values ($1, 'avatar', 'image/webp', 1, 1, 1)`, [a]);
  await db.query('update users set avatar_id = $2 where id = $1', [a, face]);
  const g = await add(`insert into groups (name, created_by) values ('G', $1)`, [a]);
  const p = await add(`insert into posts (author_id, body, audience, group_id) values ($1, 'old words', 'group', $2)`, [a, g]);
  await db.query(`insert into feed_items (type, actor_id, subject_id, audience, group_id) values ('post', $1, $2, 'group', $3)`, [a, p, g]);
  const c = await add(`insert into comments (post_id, author_id, body) values ($1, $2, 'old reply')`, [p, b]);
  await add(`insert into posts (author_id, body, audience) select $1, 'post ' || n, 'everyone' from generate_series(1, 300) n`, [b]);
  const report = (type: string, target: string, snapshot: object | null) => add(`insert into reports (reporter_id, target_type, target_id, reason, snapshot) values ($1, $2, $3, 'other', $4)`, [b, type, target, snapshot]);
  await report('user', a, { handle: 'ann', avatarId: face });
  await report('post', p, { body: 'old words', linkUrl: null, groupId: g });
  await report('comment', c, { body: 'old reply', postId: p });
  await report('group', g, null);
  await add(`insert into moderation_log (actor_id, action, target_type, target_id) values ($1, 'site_ban', 'user', $2)`, [a, b]);
  const counts = async () => Object.fromEntries(await Promise.all(['users', 'groups', 'posts', 'comments', 'media', 'reports', 'moderation_log', 'feed_items'].map(async (x) => [x, (await db.query(`select count(*)::int as n from ${x}`)).rows[0].n])));
  const before = await counts();

  assert.ok((await migrate(db, all)).length >= 4);
  assert.deepEqual(await counts(), before);
  assert.deepEqual((await db.query('select handle, display_name, avatar_id from users where id = $1', [a])).rows[0], { handle: 'ann', display_name: 'Ann', avatar_id: face });
  const ids: string[] = [];
  for (const x of ['users', 'groups', 'posts', 'comments', 'media', 'reports', 'moderation_log']) ids.push(...(await db.query(`select public_id from ${x}`)).rows.map((r) => r.public_id));
  assert.equal(new Set(ids).size, ids.length, 'every row has its own');
  for (const id of ids) assert.match(id, /^[0-9A-Za-z]{11}$/);
  assert.ok(new Set(ids.join('')).size === 62, 'and every letter and digit gets used');
  const short = async (table: string, id: string) => (await db.query(`select public_id from ${table} where id = $1`, [id])).rows[0].public_id;
  const { rows } = await db.query('select target_type, snapshot from reports order by target_type');
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.target_type, r.snapshot])), {
    user: { handle: 'ann', avatarId: await short('media', face) }, post: { body: 'old words', linkUrl: null, groupId: await short('groups', g) },
    comment: { body: 'old reply', postId: await short('posts', p) }, group: null,
  }, 'copies kept with reports lose their UUIDs too');
  assert.deepEqual(await migrate(db, all), [], 'and running it again does nothing');
});

test('reactions from before names were shown stay unnamed after the upgrade', async (t) => {
  const all = new URL('../migrations/', import.meta.url);
  const old = pathToFileURL(`${await mkdtemp(`${tmpdir()}/old-`)}/`);
  for (const f of await readdir(all)) if (f < '016') await cp(new URL(f, all), new URL(f, old));
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const root = connect(adminUrl, 1);
  await root.query(`create database ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const db = connect(url.href, 2);
  t.after(async () => { await db.end(); await root.query(`drop database ${name} with (force)`); await root.end(); });
  await migrate(db, old);
  const { rows: [a] } = await db.query(`insert into users (auth_provider_id, handle) values ('p-a', 'ann') returning id`);
  const add = async (reaction: string) => {
    const { rows: [p] } = await db.query(`insert into posts (author_id, body, audience) values ($1, 'x', 'everyone') returning id`, [a.id]);
    const { rows: [c] } = await db.query(`insert into comments (post_id, author_id, body) values ($1, $2, 'x') returning id`, [p.id, a.id]);
    await db.query('insert into post_reactions (post_id, user_id, reaction) values ($1, $2, $3)', [p.id, a.id, reaction]);
    await db.query('insert into comment_reactions (comment_id, user_id, reaction) values ($1, $2, $3)', [c.id, a.id, reaction]);
  };
  await add('before');
  await migrate(db, all);
  await add('after');
  for (const table of ['post_reactions', 'comment_reactions']) {
    assert.deepEqual((await db.query(`select reaction, named from ${table} order by named`)).rows, [{ reaction: 'before', named: false }, { reaction: 'after', named: true }]);
  }
});
