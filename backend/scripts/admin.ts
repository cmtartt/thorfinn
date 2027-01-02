// npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | run-bots | check-samples | try-pictures | check-stats | holds | release-hold <handle> | purge
import { loadPack } from '../../packs/index.ts';
import { loadCheck, withTrial } from '../../packs/check.ts';
import { awsCall, patient } from '../src/aws.ts';
import { database, productionChecker, productionDeps } from '../src/config.ts';
import { migrate } from '../src/db.ts';
import { createInvite } from '../src/modules/invites.ts';
import { scoreDrawings } from '../src/drawings.ts';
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
    const { right, total, wrong } = await scoreDrawings(checker, pictures);
    for (const x of wrong) console.log(x);
    console.log(`Judged ${right} of ${total} drawings correctly.`);
  } else if (command === 'try-pictures') {
    // Scores the live picture rules and each version under `trials` on the same drawings. It changes nothing on the site.
    const pack = loadPack();
    const rules = loadCheck();
    const until = Date.now() + 10 * 60_000; // the server stops a command after fifteen minutes
    const waiting = patient(awsCall);
    const call: typeof awsCall = async (request) => { if (Date.now() > until) throw new Error('out of time'); return waiting(request); };
    const problem = await productionChecker(pack, call).notPrivate();
    if (problem) throw new Error(problem);
    const lines: string[] = [];
    const details: string[] = [];
    for (const [name, version] of [['Live now', rules] as const, ...rules.pictures.trials.map((x) => [x.name, withTrial(rules, x)] as const)]) {
      try {
        const { right, total, tooLow, tooHigh, hidden, wrong } = await scoreDrawings(productionChecker(pack, call, version), version.pictures);
        details.push(`\n${name}\n${wrong.join('\n') || 'All correct.'}`);
        lines.push(`${right} of ${total} right, ${tooLow} too low, ${tooHigh} too high (${hidden} hidden)   ${name}`);
      } catch (error) {
        lines.push(`not finished   ${name}: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    }
    // Scores first: AWS cuts off a command's output after 24,000 characters.
    console.log([...lines, ...details].join('\n'));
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
    console.log('Usage: npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | run-bots | check-samples | try-pictures | check-stats | holds | release-hold <handle> | purge');
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
