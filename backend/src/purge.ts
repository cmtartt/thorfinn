import type { IdentityProvider } from './auth.ts';
import { tx, type Db, type Queryable } from './db.ts';
import type { Storage } from './storage.ts';

// A comment that is kept as evidence can be on someone else's post. That post is emptied instead of deleted, which would
// take the comment with it.
const NO_EVIDENCE = 'not exists (select 1 from comments c where c.post_id = p.id and is_preserved(c.author_id))';
const keepEvidence = (q: Queryable, which: string, values: unknown[] = []) =>
  q.query(`update posts p set body = '', link_url = null, deleted_at = coalesce(deleted_at, now()) where ${which} and not (${NO_EVIDENCE})`, values);

// A conversation is evidence on both sides, so neither side's messages go while either person is kept.
const NO_KEPT_CHAT = 'not is_preserved(sender_id) and not is_preserved(recipient_id)';

/**
 * Erases what deleted accounts left behind. Run daily, which keeps the
 * promise of "within 30 days" with plenty of room for a failed run.
 * Bans and moderation log entries stay, pointing at an ID with no profile.
 * Nothing of an account that is kept as evidence is erased, until someone releases it.
 */
export async function purge(db: Db, identity: IdentityProvider, storage: Storage): Promise<{ purged: number; failed: number }> {
  let purged = 0;
  // An account that was deleted while it was being kept still has its pictures in place. Once released, they go like any other.
  await db.query('update media m set deleted_at = now() from users u where u.id = m.owner_id and u.deleted_at is not null and m.deleted_at is null and not is_preserved(u.id)');
  await db.query('update users set avatar_id = null, banner_id = null where deleted_at is not null and (avatar_id is not null or banner_id is not null) and not is_preserved(id)');
  let failed = 0;
  const { rows } = await db.query<{ id: string; auth_provider_id: string; bot: boolean }>(
    'select id, auth_provider_id, bot_owner_id is not null as bot from users where deleted_at is not null and purged_at is null and not is_preserved(id) order by deleted_at');
  for (const user of rows) {
    try {
      // Asked again right before, in case an admin stepped in since the list was made.
      if ((await db.query<{ kept: boolean }>('select is_preserved($1) as kept', [user.id])).rows[0]!.kept) continue;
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
        await q.query(`delete from messages where $1 in (sender_id, recipient_id) and ${NO_KEPT_CHAT}`, [user.id]);
        await q.query('delete from feed_items where actor_id = $1', [user.id]);
        await keepEvidence(q, 'p.author_id = $1', [user.id]);
        await q.query(`delete from posts p where author_id = $1 and ${NO_EVIDENCE}`, [user.id]); // and the comments on them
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
  await db.query(`delete from comments where deleted_at < now() - interval '30 days' and not is_preserved(author_id)`);
  await db.query(`delete from messages where deleted_at < now() - interval '30 days' and ${NO_KEPT_CHAT}`);
  // And those that were kept until now because of the other person.
  await db.query(`delete from messages where exists (select 1 from users where id in (sender_id, recipient_id) and purged_at is not null) and ${NO_KEPT_CHAT}`);
  await db.query(`delete from feed_items f using posts p where f.type = 'post' and f.subject_id = p.id and p.deleted_at < now() - interval '30 days' and not is_preserved(p.author_id)`);
  await keepEvidence(db, `p.deleted_at < now() - interval '30 days' and not is_preserved(p.author_id)`);
  await db.query(`delete from posts p where deleted_at < now() - interval '30 days' and not is_preserved(author_id) and ${NO_EVIDENCE}`);
  await db.query(`delete from api_tokens where expires_at < now() - interval '30 days'`);
  await db.query(`delete from notifications where at < now() - interval '90 days'`);
  await db.query(`delete from checks where created_at < now() - interval '90 days'`);
  await db.query(`update reports set snapshot = null, note = '' where handled_at < now() - interval '90 days' and (about_user_id is null or not is_preserved(about_user_id)) and (snapshot is not null or note <> '')`);
  // Replaced, removed and deleted pictures. One in an open report is kept until staff have dealt with it.
  const gone = await db.query<{ id: string }>(
    `select id from media m where deleted_at is not null and preserved_at is null and not is_preserved(owner_id)
       and not exists (select 1 from reports r where r.status = 'open' and m.public_id in (r.snapshot ->> 'avatarId', r.snapshot ->> 'bannerId', r.snapshot ->> 'pictureId'))`);
  for (const { id } of gone.rows) {
    try {
      if (!(await db.query('select 1 from media where id = $1 and preserved_at is null and not is_preserved(owner_id)', [id])).rowCount) continue;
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
