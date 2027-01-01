// Fills a LOCAL database with made-up members for trying out the screens.
// Needs `npm run dev` running. Sign in as: wren, tamsin, otto, imogen, felix, marlow or rowan.
import { connect } from '../src/db.ts';
import { env } from '../src/config.ts';
import { loadPack } from '../../packs/index.ts';
import { privacyVersion } from '../../packs/privacy.ts';
import { createInvite } from '../src/modules/invites.ts';

const base = 'http://127.0.0.1:3000/v1';
const db = connect(env('DATABASE_URL'));
const pack = loadPack();
const ids: Record<string, string> = {};
async function call(who: string, method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(base + path, {
    method, headers: { authorization: `Bearer ${who}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`${who} ${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? undefined : res.json();
}
const people: [string, string, string][] = [
  ['wren', 'Wren Test', 'Test member. Keeps bees, reads too much.'], ['tamsin', 'Tamsin Test', 'Test member. New here.'],
  ['otto', 'Otto Test', 'Test member. Woodwork and long walks.'], ['imogen', 'Imogen Test', ''], ['felix', 'Felix Test', ''],
  ['marlow', 'Marlow Test', ''], ['rowan', 'Rowan Test', 'Test admin.'],
];
for (const [who, displayName, bio] of people) {
  const invite = pack.settings.inviteOnly ? { inviteCode: (await createInvite(db, null, 1)).code } : {};
  ids[who] = (await call(who, 'POST', '/signup', { handle: `${who}_test`, displayName, confirmsMinimumAge: true, confirmsPrivacy: privacyVersion(pack.content.privacyNote), ...invite })).id;
  if (bio) await call(who, 'PATCH', '/me', { bio });
}
await db.query(`update users set role = 'admin' where handle = 'rowan_test'`);
for (const [a, b] of [['wren', 'tamsin'], ['wren', 'otto']] as const) {
  await call(a, 'PUT', `/users/${ids[b]}/friend`);
  await call(b, 'PUT', `/users/${ids[a]}/friend`);
}
for (const [who, to, body] of [['tamsin', 'wren', 'Test message. Thanks for adding me!'], ['wren', 'tamsin', 'Glad you\u2019re here. Did you find the reading list?'], ['tamsin', 'wren', 'Not yet. Is it in Lore and reading?']] as const) await call(who, 'POST', `/conversations/${ids[to]}`, { body });
for (const who of ['imogen', 'felix']) await call(who, 'PUT', `/users/${ids.wren}/friend`);
await call('wren', 'PUT', `/users/${ids.marlow}/follow`);
await call('imogen', 'PUT', `/users/${ids.wren}/follow`);
if (pack.settings.features.groups) {
  for (const g of pack.content.starterGroups) {
    const { id } = await call('otto', 'POST', '/groups', g);
    await call('wren', 'PUT', `/groups/${id}/membership`);
    if (g === pack.content.starterGroups[0]) await call('otto', 'POST', '/posts', { body: 'Test post. Introduce yourself here: who you are and what brought you.', audience: 'group', groupId: id });
  }
}
if (pack.settings.features.circles) {
  const mine = await call('otto', 'POST', '/circles', { name: 'Test River Circle', description: 'Made-up circle for testing. Meets outdoors, whatever the weather.', joinMode: 'invite' });
  await call('otto', 'PATCH', `/circles/${mine.id}/settings`, { rules: 'Test rules. Speak for yourself, not for others.', welcome: 'Welcome in. Introduce yourself when you feel ready.', accent: pack.look.accents.at(-1)!.id });
  await call('otto', 'PUT', `/groups/${mine.id}/invites/${ids.wren}`);
  await call('marlow', 'POST', '/circles', { name: 'Test Hill Circle', description: 'Made-up circle that takes requests.', joinMode: 'approval' });
}
await call('marlow', 'POST', '/posts', { body: 'Test post. First frost this morning, so I moved the outdoor table under cover and lit the stove early.', audience: 'everyone' });
const talk = await call('tamsin', 'POST', '/posts', { body: 'Test post. I\u2019m just starting out and there\u2019s a lot to read. What helped you most in your first year?', audience: 'everyone' });
await call('otto', 'POST', `/posts/${talk.id}/comments`, { body: 'Going slowly. One book, then talk about it with someone.' });
await call('marlow', 'POST', `/posts/${talk.id}/comments`, { body: 'Meeting people in person, once I felt ready.' });
await call('otto', 'POST', '/posts', { body: 'Test post for friends. Anyone free to help carry benches on Saturday?', audience: 'friends' });
await call('marlow', 'POST', '/posts', { body: 'Test post with a link.', linkUrl: 'https://www.gutenberg.org/', audience: 'everyone' });
await call('tamsin', 'POST', '/posts', { body: `Test post, a long one. ${'The path goes on past the river and into the trees, and nobody was in a hurry to turn back. '.repeat(12)}`, audience: 'everyone' });
const bad = await call('marlow', 'POST', '/posts', { body: 'Test post. Pretend this one breaks the rules, so there is something to moderate.', audience: 'everyone' });
const reasons = pack.content.reportReasons.map((r) => r.id);
await call('felix', 'POST', '/reports', { targetType: 'post', targetId: bad.id, reason: reasons[0], note: 'Test report. Please take a look.' });
await call('imogen', 'POST', '/reports', { targetType: 'post', targetId: bad.id, reason: reasons[1] });
await call('tamsin', 'POST', '/reports', { targetType: 'user', targetId: ids.felix, reason: reasons.at(-1), note: 'Test report about a profile.' });
console.log(`Added ${people.length} test members`);
await db.end();
