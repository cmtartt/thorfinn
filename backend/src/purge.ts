import type { IdentityProvider } from './auth.ts';
import { tx, type Db } from './db.ts';
import type { Storage } from './storage.ts';

/**
 * Erases what deleted accounts left behind. Run daily, which keeps the
 * promise of "within 30 days" with plenty of room for a failed run.
 * Bans and moderation log entries stay, pointing at an ID with no profile.
 */
export async function purge(db: Db, identity: IdentityProvider, storage: Storage): Promise<{ purged: number; failed: number }> {
  let purged = 0;
  let failed = 0;
  const { rows } = await db.query<{ id: string; auth_provider_id: string; bot: boolean }>(
    'select id, auth_provider_id, bot_owner_id is not null as bot from users where deleted_at is not null and purged_at is null order by deleted_at');
  for (const user of rows) {
    try {
      if (!user.bot) await identity.deleteIdentity(user.auth_provider_id); // bots never had a sign-in
      await tx(db, async (q) => {
        // Normally gone already; this catches a follow or request that landed mid-deletion.
        for (const [table, a, b] of [
          ['friendships', 'user_low_id', 'user_high_id'], ['follows', 'follower_id', 'followed_id'],
          ['blocks', 'blocker_id', 'blocked_id'], ['mutes', 'muter_id', 'muted_id'],
        ]) await q.query(`delete from ${table} where ${a} = $1 or ${b} = $1`, [user.id]);
        await q.query('delete from group_members where user_id = $1', [user.id]);
        await q.query('delete from group_invites where user_id = $1 or invited_by = $1', [user.id]);
        await q.query('delete from join_requests where user_id = $1', [user.id]);
        await q.query('delete from privacy_confirmations where user_id = $1', [user.id]);
        for (const type of ['post', 'comment']) await q.query(`delete from ${type}_reactions where user_id = $1`, [user.id]);
        await q.query('delete from api_tokens where user_id = $1', [user.id]);
        await q.query('delete from notifications where user_id = $1', [user.id]);
        await q.query('delete from comments where author_id = $1', [user.id]);
        await q.query('delete from feed_items where actor_id = $1', [user.id]);
        await q.query('delete from posts where author_id = $1', [user.id]); // and the comments on them
        await q.query('delete from rate_limits where key = $1 or key like $2', [`signup:${user.auth_provider_id}`, `%:${user.id}`]);
        await q.query(
          `update users set handle = null, auth_provider_id = null, display_name = '', bio = '',
             age_confirmed_at = null, privacy_version = null, privacy_confirmed_at = null, purged_at = now() where id = $1`, [user.id]);
      });
      purged++;
    } catch (error) {
      failed++; // stays in the queue for the next run
      console.error('purge failed', user.id, error);
    }
  }
  // Posts and comments that members deleted themselves are erased after 30 days too.
  await db.query(`delete from comments where deleted_at < now() - interval '30 days'`);
  await db.query(`delete from feed_items f using posts p where f.type = 'post' and f.subject_id = p.id and p.deleted_at < now() - interval '30 days'`);
  await db.query(`delete from posts where deleted_at < now() - interval '30 days'`);
  await db.query(`delete from api_tokens where expires_at < now() - interval '30 days'`);
  await db.query(`delete from notifications where at < now() - interval '90 days'`);
  await db.query(`delete from checks where created_at < now() - interval '90 days'`);
  await db.query(`update reports set snapshot = null, note = '' where handled_at < now() - interval '90 days' and (snapshot is not null or note <> '')`);
  // Replaced, removed and deleted pictures. One in an open report is kept until staff have dealt with it.
  const gone = await db.query<{ id: string }>(
    `select id from media m where deleted_at is not null
       and not exists (select 1 from reports r where r.status = 'open' and m.public_id in (r.snapshot ->> 'avatarId', r.snapshot ->> 'bannerId'))`);
  for (const { id } of gone.rows) {
    try {
      await storage.remove(id);
      await db.query('delete from media where id = $1', [id]);
    } catch (error) {
      failed++;
      console.error('picture purge failed', id, error);
    }
  }
  await db.query(`delete from rate_limits where window_start < now() - interval '1 day'`);
  return { purged, failed };
}
