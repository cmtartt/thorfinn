// npm run admin -- migrate | invite | make-admin <handle> | purge
import { loadPack } from '../../packs/index.ts';
import { env, productionDeps } from '../src/config.ts';
import { connect, migrate } from '../src/db.ts';
import { createInvite } from '../src/modules/invites.ts';
import { purge } from '../src/purge.ts';

const [command, argument] = process.argv.slice(2);
const db = connect(env('DATABASE_URL'));
try {
  if (command === 'migrate') {
    const applied = await migrate(db, new URL('../migrations/', import.meta.url));
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Already up to date');
  } else if (command === 'invite') {
    const invite = await createInvite(db, null, loadPack().settings.inviteValidDays);
    console.log(`${invite.code}  (works once, until ${invite.expiresAt.toISOString()})`);
  } else if (command === 'make-admin' && argument) {
    const { rowCount } = await db.query(`update users set role = 'admin' where lower(handle) = lower($1) and is_active(id)`, [argument]);
    console.log(rowCount ? `${argument} is now an admin` : `No active member called ${argument}`);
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
    console.log('Usage: npm run admin -- migrate | invite | make-admin <handle> | purge');
    process.exitCode = 1;
  }
} finally {
  await db.end();
}
