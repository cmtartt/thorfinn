import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { SitePack } from '../../packs/index.ts';
import { TOKEN_PREFIX } from '../../packs/api.ts';
import type { Db } from './db.ts';
import { flagIsOn } from './modules/flags.ts';

/**
 * Runs each of the pack's bots once. A bot is a separate program that only gets the site's address and a token for its
 * own account, so it can do what any program using the API can, and nothing else. The token is made for this run,
 * lasts ten minutes and is deleted afterwards, so there is no key to store, leak or renew.
 */
export async function runBots(db: Db, pack: SitePack, folder: URL, site: string): Promise<{ ran: number; failed: number }> {
  const out = { ran: 0, failed: 0 };
  for (const { handle, script, flag } of pack.bots) {
    if (flag && !(await flagIsOn(db, flag))) { console.log(`@${handle} was skipped: it is switched off under Moderation, Features`); continue; }
    const token = TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const { rows } = await db.query<{ id: string }>(
      `insert into api_tokens (user_id, name, token_hash, can_write, expires_at)
       select u.id, 'Daily run', $2, true, now() + interval '10 minutes' from users u join users a on a.id = u.bot_owner_id
       where lower(u.handle) = lower($1) and is_active(u.id) and a.role = 'admin' and is_active(a.id) returning id`,
      [handle, createHash('sha256').update(token).digest()]);
    if (!rows[0]) { console.log(`@${handle} was skipped: there is no such bot, it is banned, or no admin is responsible for it`); continue; }
    try {
      const code = await new Promise<number | null>((done, fail) => {
        const child = spawn(process.execPath, [fileURLToPath(new URL(script, folder))], {
          env: { PATH: process.env.PATH, SITE_URL: site, BOT_TOKEN: token }, stdio: 'inherit', timeout: 5 * 60_000,
        });
        child.once('error', fail);
        child.once('exit', done);
      });
      if (code !== 0) throw new Error(`it ended with ${code ?? 'a timeout'}`);
      out.ran++;
    } catch (error) {
      out.failed++;
      console.error(`@${handle} failed:`, error instanceof Error ? error.message : error);
    } finally {
      await db.query('delete from api_tokens where id = $1', [rows[0].id]);
    }
  }
  return out;
}
