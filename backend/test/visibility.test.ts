import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setup } from './helpers.ts';

const t = setup();
const missing = '00000000000';

test('every combination of the visibility rules matches the spec', async (t2) => {
  // An independent, plain-language version of the nine rules, compared with the
  // database's version across every combination of circumstances.
  const people = ['active', 'banned', 'deleted'] as const;
  const blocks = ['none', 'viewer', 'author'] as const;
  const friends = ['none', 'pending', 'accepted'] as const;
  const roles = ['none', 'member', 'moderator', 'owner', 'group_banned'] as const;
  const audiences = ['everyone', 'friends', 'group'] as const;
  const [v, a, x] = [await t.join('v'), await t.join('a'), await t.join('x')];
  const g = await t.uuid('group', await t.group(x));
  await t.db.query('update group_members set role = $2 where group_id = $1', [g, 'member']); // free the owner slot
  const q = await t.db.connect();
  let checked = 0;
  let visible = 0;
  t2.after(async () => { await q.query('rollback'); q.release(); }); // even if a check fails
  await q.query('begin');
  const set = async (who: string, state: string) => {
    await q.query('update users set deleted_at = case when $2 then now() end where id = $1', [who, state === 'deleted']);
    await q.query('delete from bans where user_id = $1', [who]);
    if (state === 'banned') await q.query(`insert into bans (user_id, reason, issued_by) values ($1, 'x', $2)`, [who, x.uid]);
  };
  for (const viewer of people) for (const author of people) for (const block of blocks)
  for (const friend of friends) for (const role of roles) {
    await set(v.uid, viewer);
    await set(a.uid, author);
    await q.query('delete from blocks');
    if (block === 'viewer') await q.query('insert into blocks values ($1, $2)', [v.uid, a.uid]);
    if (block === 'author') await q.query('insert into blocks values ($1, $2)', [a.uid, v.uid]);
    await q.query('delete from friendships');
    if (friend !== 'none') await q.query(
      `insert into friendships (user_low_id, user_high_id, requested_by, status, accepted_at)
       values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $1, $3, case when $3 = 'accepted' then now() end)`, [v.uid, a.uid, friend]);
    await q.query('delete from group_members where user_id = $1', [v.uid]);
    if (role !== 'none') await q.query('insert into group_members values ($1, $2, $3)', [g, v.uid, role === 'group_banned' ? 'member' : role]);
    if (role === 'group_banned') await q.query(`insert into bans (user_id, group_id, reason, issued_by) values ($1, $2, 'x', $3)`, [v.uid, g, x.uid]);

    for (const same of [false, true]) for (const hidden of [false, true]) for (const audience of audiences) {
      const expected = (() => {
        const authorState = same ? viewer : author;
        if (viewer !== 'active') return false;                          // 1
        if (hidden) return false;                                       // 2
        if (authorState !== 'active') return false;                     // 3
        if (same) return true;                                          // 4
        const staff = audience === 'group' && (role === 'owner' || role === 'moderator');
        if (block !== 'none' && !staff) return false;                   // 5
        if (audience === 'everyone') return true;                       // 6
        if (audience === 'friends') return friend === 'accepted';       // 7
        return role !== 'none' && role !== 'group_banned';              // 8, 9
      })();
      const { rows } = await q.query('select can_view_item($1, $2, $3, $4, $5) as ok',
        [v.uid, same ? v.uid : a.uid, hidden, audience, audience === 'group' ? g : null]);
      assert.equal(rows[0].ok, expected, JSON.stringify({ viewer, author, block, friend, role, same, hidden, audience }));
      checked++;
      if (expected) visible++;
    }
  }
  assert.equal(checked, 4860);
  assert.ok(visible > 0);
});

test('a blocked person cannot find the other through any route, in either direction', async () => {
  const [a, b] = [await t.join('blocker'), await t.join('blocked')];
  await t.befriend(a, b);
  const g = await t.group(await t.join(), [[a, 'member'], [b, 'member']]);
  const posts = { [a.id]: [await t.post(a, 'everyone'), await t.post(a, 'group', g)], [b.id]: [await t.post(b, 'everyone'), await t.post(b, 'group', g)] };
  const shared = await t.post(await t.join(), 'everyone');
  const comments = { [a.id]: await t.comment(a, shared), [b.id]: await t.comment(b, shared) };
  assert.ok(await t.sees(b, posts[a.id]![0]!), 'visible before the block');
  assert.equal((await t.call(a, 'PUT', `/users/${b.id}/block`)).status, 204);

  for (const [viewer, target] of [[a, b], [b, a]] as const) {
    assert.equal((await t.call(viewer, 'GET', `/users/${target.id}`)).status, 404);
    assert.equal((await t.call(viewer, 'GET', `/users/${target.id}/posts`)).status, 404);
    assert.deepEqual((await t.call(viewer, 'GET', `/users?query=${target.handle}`)).body.items, []);
    for (const p of posts[target.id]!) assert.equal(await t.sees(viewer, p), false);
    assert.equal(await t.seesComment(viewer, comments[target.id]!), false);
    for (const list of ['friends', 'friend-requests', 'following', 'followers', 'mutes']) {
      const { text } = await t.call(viewer, 'GET', `/me/${list}`);
      assert.ok(!text.includes(target.id), `${list} mentions a blocked person`);
    }
    for (const action of ['follow', 'friend', 'mute']) {
      assert.equal((await t.call(viewer, 'PUT', `/users/${target.id}/${action}`)).status, 404);
    }
  }
  assert.ok((await t.call(a, 'GET', '/me/blocks')).text.includes(b.id), 'the blocker can find them to unblock');
  assert.ok(!(await t.call(b, 'GET', '/me/blocks')).text.includes(a.id), 'the blocked person is not told');
});

test('group staff still see a blocked member inside their own group, and nowhere else', async () => {
  const [mod, m] = [await t.join('gmod'), await t.join('gmem')];
  const g = await t.group(await t.join(), [[mod, 'moderator'], [m, 'member']]);
  const other = await t.group(await t.join(), [[mod, 'member'], [m, 'member']]);
  await t.call(m, 'PUT', `/users/${mod.id}/block`);
  const inGroup = await t.post(m, 'group', g);
  assert.equal(await t.sees(mod, inGroup), true);
  assert.equal(await t.seesComment(mod, await t.comment(m, inGroup)), true);
  assert.equal(await t.sees(mod, await t.post(m, 'group', other)), false);
  assert.equal(await t.sees(mod, await t.post(m, 'everyone')), false);
});

test('friends-only posts are hidden from followers, strangers, pending and former friends', async () => {
  const [author, friend, follower, stranger, pending] = [await t.join(), await t.join(), await t.join(), await t.join(), await t.join()];
  await t.befriend(author, friend);
  await t.call(follower, 'PUT', `/users/${author.id}/follow`);
  await t.call(pending, 'PUT', `/users/${author.id}/friend`);
  const p = await t.post(author, 'friends');
  assert.equal(await t.sees(friend, p), true);
  for (const who of [follower, stranger, pending]) assert.equal(await t.sees(who, p), false);
  assert.deepEqual((await t.call(follower, 'GET', `/users/${author.id}/posts`)).body.items, []);
  await t.call(friend, 'DELETE', `/users/${author.id}/friend`);
  assert.equal(await t.sees(friend, p), false);
});

test('group posts are hidden from outsiders, leavers, banned members and deleted groups', async () => {
  const [author, outsider, leaver, banned, stays] = [await t.join(), await t.join(), await t.join(), await t.join(), await t.join()];
  const g = await t.group(author, [[leaver, 'member'], [banned, 'member'], [stays, 'member']]);
  const p = await t.post(author, 'group', g);
  await t.db.query('delete from group_members where group_id = $1 and user_id = $2', [await t.uuid('group', g), leaver.uid]);
  await t.db.query(`insert into bans (user_id, group_id, reason, issued_by) values ($1, $2, 'x', $3)`, [banned.uid, await t.uuid('group', g), author.uid]);
  for (const who of [outsider, leaver, banned]) assert.equal(await t.sees(who, p), false);
  assert.equal(await t.sees(stays, p), true);
  await t.db.query('update groups set deleted_at = now() where id = $1', [await t.uuid('group', g)]);
  assert.equal(await t.sees(stays, p), false);
});

test('staff cannot open private posts by browsing', async () => {
  const author = await t.join();
  const p = [await t.post(author, 'friends'), await t.post(author, 'group', await t.group(author))];
  for (const role of ['moderator', 'admin']) {
    const staff = await t.join(role, role);
    for (const id of p) assert.equal(await t.sees(staff, id), false);
  }
});

test('hidden and missing things give identical answers', async () => {
  const [a, viewer] = [await t.join(), await t.join()];
  const p = await t.post(a, 'friends');
  await t.call(a, 'PUT', `/users/${viewer.id}/block`);
  for (const [method, hidden, absent] of [
    ['GET', `/posts/${p}`, `/posts/${missing}`],
    ['GET', `/posts/${p}`, '/posts/not-an-id'],
    ['GET', `/users/${a.id}`, `/users/${missing}`],
    ['GET', `/users/${a.id}/posts`, `/users/${missing}/posts`],
    ['PUT', `/users/${a.id}/follow`, `/users/${missing}/follow`],
    ['PUT', `/users/${a.id}/block`, `/users/${missing}/block`],
  ] as const) {
    const [x, y] = [await t.call(viewer, method, hidden), await t.call(viewer, method, absent)];
    assert.deepEqual([x.status, x.text], [y.status, y.text], `${method} ${hidden}`);
  }
});

test('mutes do not hide a profile or posts, and are not revealed', async () => {
  const [a, b] = [await t.join(), await t.join()];
  const p = await t.post(b, 'everyone');
  await t.call(a, 'PUT', `/users/${b.id}/mute`);
  assert.equal(await t.sees(a, p), true);
  assert.equal((await t.call(a, 'GET', `/users/${b.id}`)).body.relationship.muted, true);
  assert.equal((await t.call(b, 'GET', `/users/${a.id}`)).body.relationship.muted, false);
});
