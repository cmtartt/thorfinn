// npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | run-bots | check-samples | check-stats | purge
import { loadPack } from '../../packs/index.ts';
import { loadCheck } from '../../packs/check.ts';
import { database, productionChecker, productionDeps } from '../src/config.ts';
import { migrate } from '../src/db.ts';
import { createInvite } from '../src/modules/invites.ts';
import { runBots } from '../src/bots.ts';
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
  } else if (command === 'check-samples') {
    // Asks the real model about made-up posts it has never been shown. Nothing here comes from a member.
    const pack = loadPack();
    const checker = productionChecker(pack);
    const problem = await checker.notPrivate();
    if (problem) throw new Error(problem);
    const { samples } = loadCheck();
    let missed = 0;
    let extra = 0;
    for (const { text, reason } of samples) {
      const flag = await checker.judge(text);
      if (reason && !flag) { missed++; console.log(`MISSED   ${text}`); }
      if (!reason && flag) { extra++; console.log(`EXTRA    ${text}\n         it said: ${flag.why}`); }
    }
    const bad = samples.filter((x) => x.reason).length;
    console.log(`Caught ${bad - missed} of ${bad} that need a person. Wrongly flagged ${extra} of ${samples.length - bad} that don't.`);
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
    console.log('Usage: npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | run-bots | check-samples | check-stats | purge');
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
