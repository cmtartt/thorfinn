// Records what people should be told, in the same transaction as the thing itself. Sending something to a phone
// later would start here too, from the rows this writes.
// Two promises hold everywhere: nobody learns who reported them or which moderator acted. Reactions are told as a total:
// who they came from is on the post itself, where blocks and older reactions are taken care of.
import type { SitePack } from '../../packs/index.ts';
import type { Queryable } from './db.ts';
import type { Viewer } from './http.ts';

// Adds to an entry that is already waiting, or brings back one that was read, starting a new count.
const GATHER = `on conflict (user_id, kind, target_id) where kind in ('reaction', 'comment', 'thread', 'new_reports') do update
  set at = now(), read_at = null, since = case when notifications.read_at is null then least(notifications.since, excluded.since) else excluded.since end`;
const quiet = (them: string, me: string) => `not is_blocked_pair(${them}, ${me}) and not exists (select 1 from mutes where muter_id = ${them} and muted_id = ${me})`;

/**
 * Someone reacted for the first time. A muted person's reaction counts too: the total on the post includes it, so
 * leaving it out here would show who it came from. Taking a reaction back and giving it again tells nobody twice.
 */
export async function reacted(q: Queryable, type: 'post' | 'comment', id: string, by: string): Promise<void> {
  await q.query(
    `insert into notifications (user_id, kind, target_type, target_id)
     select x.author_id, 'reaction', '${type}', x.id from ${type}s x join users u on u.id = x.author_id
     where x.id = $1 and x.author_id <> $2 and u.notify_reactions and u.bot_owner_id is null
     ${GATHER} where (select count(*) from ${type}_reactions r where r.${type}_id = $1 and r.user_id <> notifications.user_id and is_active(r.user_id)) > notifications.seen_count`, [id, by]);
}

/** Tells the post's author, and everyone else who has commented on it: comments have no replies of their own yet. */
export async function commented(q: Queryable, post: string, by: string): Promise<void> {
  await q.query(
    `insert into notifications (user_id, kind, target_type, target_id)
     select u.id, case when u.id = p.author_id then 'comment' else 'thread' end, 'post', p.id from posts p join users u
       on u.id = p.author_id or u.id in (select c.author_id from comments c where c.post_id = p.id and c.deleted_at is null and c.removed_at is null)
     where p.id = $1 and u.id <> $2 and u.notify_comments and u.bot_owner_id is null and u.deleted_at is null and ${quiet('u.id', '$2')}
     order by u.id ${GATHER}`, [post, by]);
}

type Removable = 'post' | 'comment' | 'group' | 'avatar' | 'banner' | 'group_banner';
/** Staff took something down. Call it before a group is closed. `group` is set when a group's own staff did it. */
export async function removed(q: Queryable, what: { type: Removable; id: string; by: string; rule?: string; group?: string | null }): Promise<void> {
  const owner = {
    post: 'select author_id from posts where id = $1', comment: 'select author_id from comments where id = $1',
    avatar: 'select $1::uuid', banner: 'select $1::uuid',
    group: `select user_id from group_members where group_id = $1 and role = 'owner'`, group_banner: `select user_id from group_members where group_id = $1 and role = 'owner'`,
  }[what.type];
  await q.query(
    `insert into notifications (user_id, kind, target_type, target_id, rule, group_id)
     select u.id, 'removed', $2, $1, $3, $4 from users u where u.id = (${owner}) and u.id <> $5 and u.bot_owner_id is null and u.deleted_at is null`,
    [what.id, what.type, what.rule ?? null, what.group ?? (what.type.startsWith('group') ? what.id : null), what.by]);
}

/** Only for someone who could see the group anyway: a ban must not reveal one that is hidden from them. */
export async function groupBanned(q: Queryable, user: string, group: string, reason: string): Promise<void> {
  await q.query(
    `insert into notifications (user_id, kind, target_type, target_id, group_id, note)
     select u.id, 'group_ban', 'group', $2, $2, $3 from users u where u.id = $1 and u.bot_owner_id is null and can_view_group(u.id, $2)`, [user, group, reason]);
}
export async function groupUnbanned(q: Queryable, user: string, group: string): Promise<void> {
  await q.query(
    `insert into notifications (user_id, kind, target_type, target_id, group_id)
     select u.id, 'group_unban', 'group', $2, $2 from users u where u.id = $1 and u.bot_owner_id is null and u.deleted_at is null
       and (can_view_group(u.id, $2) or exists (select 1 from notifications n where n.user_id = u.id and n.kind = 'group_ban' and n.group_id = $2))`, [user, group]);
}

/** A new report, from a member or the automatic check. Never told to staff it is about, nor to moderators when only admins may see it. */
export async function reported(q: Queryable, about: string | null, by: string | null, adminsOnly = false): Promise<void> {
  await q.query(
    `insert into notifications (user_id, kind, target_type, target_id)
     select u.id, 'new_reports', 'queue', u.id from users u
     where u.role <> 'member' and (u.role = 'admin' or not $3) and is_active(u.id) and u.id is distinct from $1::uuid and u.id is distinct from $2::uuid order by u.id ${GATHER}`, [about, by, adminsOnly]);
}
export async function reportsClosed(q: Queryable, ids: string[], by: string): Promise<void> {
  await q.query(
    `insert into notifications (user_id, kind, target_type, target_id)
     select u.id, 'report_closed', 'report', r.id from reports r join users u on u.id = r.reporter_id
     where r.id = any($1::uuid[]) and u.id <> $2 and u.bot_owner_id is null and u.deleted_at is null`, [ids, by]);
}

/**
 * The entries that viewer $1 (with role $2, on a site with reactions $3) may see right now, as `n`, with what they need
 * to be shown. The list and the unread count both use this, so the bell never promises something that isn't there.
 */
export const SHOWN = `notifications n
  join users me on me.id = n.user_id
  left join posts p on n.target_type = 'post' and p.id = n.target_id
  left join comments c on n.target_type = 'comment' and c.id = n.target_id
  left join groups g on g.id = n.group_id
  left join reports r on n.kind = 'report_closed' and r.id = n.target_id
  left join lateral (
    select count(*)::int as total from (
      select user_id, reaction from post_reactions where n.target_type = 'post' and post_id = n.target_id
      union all select user_id, reaction from comment_reactions where n.target_type = 'comment' and comment_id = n.target_id) x
    where x.user_id <> $1 and x.reaction = any($3::text[]) and is_active(x.user_id)) likes on n.kind = 'reaction'
  left join lateral (
    select count(distinct x.author_id)::int as total, (array_agg(x.author_id order by x.created_at desc))[1] as latest from comments x
    where x.post_id = n.target_id and x.created_at >= n.since and x.author_id <> $1
      and ${quiet('$1', 'x.author_id')} and can_view_comment($1, x.id)) talk on n.kind in ('comment', 'thread')
  left join lateral (
    select count(distinct (x.target_type, x.target_id))::int as total from reports x
    where x.status = 'open' and x.created_at >= n.since and x.about_user_id is distinct from $1 and x.reporter_id is distinct from $1 and (not x.admins_only or $2 = 'admin')) queue on n.kind = 'new_reports'
  where n.user_id = $1 and case n.kind
    when 'reaction' then me.notify_reactions and likes.total > 0 and case n.target_type when 'post' then can_view_post($1, n.target_id) else can_view_comment($1, n.target_id) end
    when 'comment' then me.notify_comments and talk.total > 0 and can_view_post($1, n.target_id)
    when 'thread' then me.notify_comments and talk.total > 0 and can_view_post($1, n.target_id)
    when 'new_reports' then $2 <> 'member' and queue.total > 0
    when 'report_closed' then r.id is not null
    else true end`;
export const shownValues = (viewer: Viewer, pack: SitePack) => [viewer.id, viewer.role, pack.reactions.map((r) => r.id)];

export async function unread(q: Queryable, viewer: Viewer, pack: SitePack): Promise<number> {
  const { rows } = await q.query<{ n: number }>(`select count(*)::int as n from ${SHOWN} and n.read_at is null`, shownValues(viewer, pack));
  return rows[0]!.n;
}
