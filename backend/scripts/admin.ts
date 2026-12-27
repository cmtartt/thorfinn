// npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | purge
import { loadPack } from '../../packs/index.ts';
import { database, productionDeps } from '../src/config.ts';
import { migrate } from '../src/db.ts';
import { createInvite } from '../src/modules/invites.ts';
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
    const { rowCount } = await db.query(`update users set role = 'admin' where lower(handle) = lower($1) and is_active(id)`, [argument]);
    console.log(rowCount ? `${argument} is now an admin` : `No active member called ${argument}`);
    if (!rowCount) process.exitCode = 1;
  } else if (command === 'make-official' && argument) {
    // New members follow the account with this handle. Nobody can pick it when joining, so it's handed over here.
    const official = loadPack().content.officialAccountHandle;
    const { rowCount } = await db.query('update users set handle = $2 where lower(handle) = lower($1) and is_active(id)', [argument, official]);
    console.log(rowCount ? `${argument} is now @${official}, the official account` : `No active member called ${argument}`);
    if (!rowCount) process.exitCode = 1;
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
    console.log('Usage: npm run admin -- migrate | invite | make-admin <handle> | make-official <handle> | purge');
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
