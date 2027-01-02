// npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | run-bots | check-samples | check-stats | holds | release-hold <handle> | purge
import { loadPack } from '../../packs/index.ts';
import sharp from 'sharp';
import { loadCheck, rank } from '../../packs/check.ts';
import { awsCall, patient } from '../src/aws.ts';
import { database, productionChecker, productionDeps } from '../src/config.ts';
import { migrate } from '../src/db.ts';
import { createInvite } from '../src/modules/invites.ts';
import { runBots } from '../src/bots.ts';
import { listHolds, releaseHold } from '../src/evidence.ts';
import { purge } from '../src/purge.ts';

const [command, argument] = process.argv.slice(2);
const db = database(2);
try {
  if (command === 'migrate') {
    const applied = await migrate(db, new URL('../migrations/', import.meta.url));
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Already up to date');
  } else if (command === 'invite' && !loadPack().settings.inviteOnly) {
    console.log('Anyone can join this site, so it has no invites. To change that, set inviteOnly to true in its pack.');
    process.exitCode = 1;
  } else if (command === 'invite') {
    const invite = await createInvite(db, null, loadPack().settings.inviteValidDays);
    console.log(`${invite.code}  (works once, until ${invite.expiresAt.toISOString()})`);
  } else if (command === 'make-admin' && argument) {
    const { rowCount } = await db.query(`update users set role = 'admin' where lower(handle) = lower($1) and is_active(id) and bot_owner_id is null`, [argument]);
    console.log(rowCount ? `${argument} is now an admin` : `No active member called ${argument}`);
    if (!rowCount) process.exitCode = 1;
  } else if (command === 'make-official' && argument) {
    // New members follow the account with this handle. Nobody can pick it when joining, so it's handed over here.
    const official = loadPack().content.officialAccountHandle;
    const { rowCount } = await db.query('update users set handle = $2 where lower(handle) = lower($1) and is_active(id)', [argument, official]);
    console.log(rowCount ? `${argument} is now @${official}, the official account` : `No active member called ${argument}`);
    if (!rowCount) process.exitCode = 1;
  } else if (command === 'check-stats') {
    const { rows: [c] } = await db.query(
      `select count(*) filter (where state <> 'waiting') as checked, count(*) filter (where state = 'flagged') as flagged, count(*) filter (where state = 'waiting') as waiting from checks`);
    const { rows: [m] } = await db.query(
      `select count(*) filter (where status = 'actioned') as acted, count(*) filter (where status = 'dismissed') as fine from reports where reporter_id is null and created_at > now() - interval '90 days'`);
    console.log(`Last 90 days: ${c.checked} checked, ${c.flagged} flagged, ${c.waiting} waiting.\nOf the flags moderators have closed: ${m.acted} needed action, ${m.fine} did not.`);
    const { rows: levels } = await db.query(
      `select f ->> 'id' as concern, f ->> 'level' as level, count(*)::int as n, count(c.wrong_at)::int as wrong from picture_checks c, jsonb_array_elements(c.found) f
       where f ->> 'level' <> 'none' group by 1, 2 order by 1, array_position(array['low', 'medium', 'high'], f ->> 'level')`);
    const { rows: [p] } = await db.query(`select count(*) filter (where state = 'done') as checked, count(wrong_at) as wrong from picture_checks`);
    console.log(`Pictures still on the site or in a report: ${p.checked} checked, ${p.wrong} marked wrong by a moderator.`);
    for (const x of levels) console.log(`  ${x.concern}, ${x.level}: ${x.n}${x.wrong ? `, of which ${x.wrong} marked wrong` : ''}`);
  } else if (command === 'check-samples') {
    // Asks the real model about made-up posts it has never been shown. Nothing here comes from a member.
    const pack = loadPack();
    const checker = productionChecker(pack, patient(awsCall));
    const problem = await checker.notPrivate();
    if (problem) throw new Error(problem);
    const { samples, pictures } = loadCheck();
    let missed = 0;
    let extra = 0;
    for (const { text, reason } of samples) {
      const flag = await checker.judge(text);
      if (reason && !flag) { missed++; console.log(`MISSED   ${text}`); }
      if (!reason && flag) { extra++; console.log(`EXTRA    ${text}\n         it said: ${flag.why}`); }
    }
    const bad = samples.filter((x) => x.reason).length;
    console.log(`Caught ${bad - missed} of ${bad} that need a person. Wrongly flagged ${extra} of ${samples.length - bad} that don't.`);
    let off = 0;
    for (const { name, path, concern, from, to } of pictures.samples) {
      const drawn = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100"><rect width="100" height="100" fill="white"/><path d="${path}" fill="none" stroke="black" stroke-width="5"/></svg>`)).webp().toBuffer();
      const { child, found } = await checker.look(drawn);
      const got = found.find((f) => f.id === concern);
      if (child || !got || rank(got.level) < rank(from) || rank(got.level) > rank(to)) {
        off++;
        console.log(`WRONG    ${name}: ${child ? 'called it a child' : got?.level}, expected ${from === to ? from : `${from} to ${to}`}${got?.saw ? `\n         it said: ${got.saw}` : ''}`);
      }
    }
    console.log(`Judged ${pictures.samples.length - off} of ${pictures.samples.length} drawings correctly.`);
  } else if (command === 'holds') {
    const holds = await listHolds(db);
    for (const h of holds) console.log(`@${h.handle}, kept since ${h.since.toISOString()}${h.deleted ? ', account deleted by its owner' : ''}\n  sign-in: ${h.sign_in}\n${h.pictures.map((p) => `  picture: media/${p.file}, uploaded ${p.uploaded}`).join('\n')}`);
    if (!holds.length) console.log('Nothing is being kept as evidence.');
  } else if (command === 'release-hold' && argument) {
    const done = await releaseHold(db, argument);
    console.log(done ? `${argument} is no longer kept. The picture is erased tonight. The account stays banned until someone lifts that.` : `Nothing is being kept for ${argument}`);
    if (!done) process.exitCode = 1;
  } else if (command === 'run-bots') {
    // Run daily by a timer on the server.
    const { ran, failed } = await runBots(db, loadPack(), new URL(`../../packs/${process.env.SITE_PACK}/bots/`, import.meta.url), process.env.BOT_SITE_URL ?? 'http://127.0.0.1:8080');
    console.log(`Ran ${ran} bot(s), ${failed} failed`);
    if (failed) process.exitCode = 1;
  } else if (command === 'purge') {
    // Run daily by a timer on the server. A failure exits with 1, so an alarm can fire.
    const deps = productionDeps();
    try {
      const { purged, failed } = await purge(deps.db, deps.identity, deps.storage);
      console.log(`Erased ${purged} account(s), ${failed} failed`);
      if (failed) process.exitCode = 1;
    } finally {
      await deps.db.end();
    }
  } else {
    console.log('Usage: npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | run-bots | check-samples | check-stats | holds | release-hold <handle> | purge');
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
