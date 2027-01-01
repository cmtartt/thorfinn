import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, brokenRule, idParam, internalId, notFound, page, PAGE_FETCH, parse, publicId, rateLimit, readCursor, requireRole, viewerOf, type Deps } from '../http.ts';
import { writeLog } from '../modlog.ts';
import { removed, reported as tellStaff, reportsClosed } from '../notify.ts';
import { personColumns, pictureId, profileColumn, staffPerson } from '../people.ts';
import { closeGroup } from './groups.ts';
import { IN_PLACE, settle } from './pictures.ts';

const AROUND = 5;
const SAME_CHAT = (x: string) => `least(${x}.sender_id, ${x}.recipient_id) = least(m.sender_id, m.recipient_id) and greatest(${x}.sender_id, ${x}.recipient_id) = greatest(m.sender_id, m.recipient_id) and ${x}.deleted_at is null`;

// For each kind of target: who it is about, a copy of what it said, and whether the reporter ($1)
// may see it. You can only report what you can see, plus anyone you have blocked.
const targets = {
  user: `select u.id as about, jsonb_build_object('handle', u.handle, 'displayName', u.display_name, 'bio', u.bio, 'avatarId', ${pictureId('u.avatar_id')}, 'bannerId', ${pictureId('u.banner_id')}) as snapshot
         from users u where u.id = $2 and u.deleted_at is null and (can_view_profile($1, u.id)
           or (is_active(u.id) and exists (select 1 from blocks where blocker_id = $1 and blocked_id = u.id)))`,
  group: `select (select user_id from group_members where group_id = g.id and role = 'owner') as about,
                 jsonb_build_object('name', g.name, 'description', g.description, 'kind', g.kind, 'settings', g.settings, 'bannerId', ${pictureId('g.banner_id')}) as snapshot
          from groups g where g.id = $2 and can_view_group($1, g.id)`,
  post: `select p.author_id as about, jsonb_build_object('body', p.body, 'linkUrl', p.link_url, 'audience', p.audience, 'groupId', public_id_of('group', p.group_id)) as snapshot
         from posts p where p.id = $2 and can_view_post($1, p.id)`,
  comment: `select c.author_id as about, jsonb_build_object('body', c.body, 'postId', public_id_of('post', c.post_id)) as snapshot
            from comments c where c.id = $2 and can_view_comment($1, c.id)`,
  // Only whoever received it can report a message. Moderators get it with up to five messages on either side, and
  // nothing more of the conversation.
  message: `select m.sender_id as about, jsonb_build_object('body', m.body, 'around', (
              select jsonb_agg(jsonb_build_object('body', x.body, 'at', x.created_at, 'byReporter', x.sender_id = $1, 'reported', x.id = m.id) order by x.created_at, x.public_id) from (
                (select * from messages b where ${SAME_CHAT('b')} and (b.created_at, b.public_id) <= (m.created_at, m.public_id) order by b.created_at desc, b.public_id desc limit ${AROUND + 1})
                union all (select * from messages a where ${SAME_CHAT('a')} and (a.created_at, a.public_id) > (m.created_at, m.public_id) order by a.created_at, a.public_id limit ${AROUND})) x)) as snapshot
            from messages m where m.id = $2 and m.recipient_id = $1 and can_view_message($1, m.id)`,
};

export function reports({ db, pack, checking }: Deps): Router {
  const router = Router();
  const input = z.strictObject({
    targetType: z.enum(['user', 'group', 'post', 'comment', 'message']),
    targetId: publicId,
    reason: z.enum(pack.content.reportReasons.map((r) => r.id)),
    note: z.string().trim().max(2000).default(''),
  });

  router.post('/reports', async (req, res) => {
    const me = viewerOf(res).id;
    const r = parse(input, req.body);
    await rateLimit(db, `report:${me}`, 30, 3600);
    const targetId = await internalId(db, r.targetType, r.targetId);
    const { rows } = await db.query<{ about: string | null; snapshot: unknown }>(targets[r.targetType], [me, targetId]);
    const target = rows[0];
    if (!target) throw notFound();
    if (target.about === me && r.targetType !== 'group') throw new ApiError(400, 'cannot_target_self');
    await tx(db, async (q) => {
      const made = await q.query(
      `insert into reports (reporter_id, target_type, target_id, about_user_id, reason, note, snapshot) values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (reporter_id, target_type, target_id) where status = 'open' do nothing`,
      [me, r.targetType, targetId, target.about, r.reason, r.note, target.snapshot]);
      if (made.rowCount) await tellStaff(q, target.about, me);
    });
    res.status(204).end();
  });

  router.use('/mod', requireRole('moderator'));
  // Nobody handles, or is shown, a report about themselves.
  const notMine = 'r.about_user_id is distinct from $1';
  // Suspected child sexual abuse material is for admins alone.
  const forRole = (role: string) => `(not r.admins_only or ${role} = 'admin')`;

  // So a check that has quietly stopped doesn't look like a quiet day.
  router.get('/mod/checks', async (_req, res) => {
    // An old picture can be waiting because the check was only just turned on, so for those it's how long since the last one.
    const { rows: [r] } = await db.query<{ waiting: number; stalled: boolean }>(
      `select t.n + p.n as waiting, coalesce(t.oldest < now() - interval '15 minutes', false) or (coalesce(p.oldest < now() - interval '15 minutes', false)
                and not exists (select 1 from picture_checks where checked_at > now() - interval '15 minutes')) as stalled
       from (select count(*)::int as n, min(created_at) as oldest from checks where state = 'waiting') t, (select count(*)::int as n, min(created_at) as oldest from pictures_to_check) p`);
    res.json({ on: checking ?? false, waiting: r!.waiting, stalled: r!.stalled });
  });

  // The list shows no content. Open reports come oldest first, so none is forgotten, and several
  // reports of the same thing show once, with a count.
  router.get('/mod/reports', async (req, res) => {
    const status = parse(z.enum(['open', 'actioned', 'dismissed']).default('open'), req.query.status);
    const [order, compare] = status === 'open' ? ['asc', '>'] : ['desc', '<'];
    const cursor = readCursor(req, status === 'open' ? 'oldest' : 'newest');
    const { rows } = await db.query(
      `select r.*, public_id_of(r.target_type, r.target_id) as target, ${personColumns('a', 'about_')}, ${profileColumn('$1', 'a', 'about_')},
              (select count(*)::int from reports s where s.target_type = r.target_type and s.target_id = r.target_id and s.status = r.status) as times, r.created_at::text as cursor_at, r.public_id as cursor_id
       from reports r left join users a on a.id = r.about_user_id
       where r.status = $2 and ${notMine} and ${forRole('$6')}
         and (r.status <> 'open' or not exists (select 1 from reports s where s.status = 'open' and s.target_type = r.target_type
              and s.target_id = r.target_id and (s.created_at, s.id) < (r.created_at, r.id)))
         and (r.created_at, r.public_id) ${compare} ($3::timestamptz, $4::text)
       order by r.created_at ${order}, r.public_id ${order} limit $5`, [viewerOf(res).id, status, cursor.at, cursor.id, PAGE_FETCH, viewerOf(res).role]);
    res.json(page(rows, (r) => ({ ...summary(r), times: r.times })));
  });
  const summary = (r: Record<string, unknown>) => ({
    id: r.public_id, status: r.status, reason: r.reason, targetType: r.target_type, targetId: r.target, createdAt: r.created_at, sealed: r.admins_only,
    about: r.about_id ? staffPerson(r, 'about_') : null,
  });

  // Opening one shows the content, so it leaves a record.
  router.get('/mod/reports/:id', async (req, res) => {
    const { id: me, role } = viewerOf(res);
    const id = await idParam(db, req, 'report');
    const report = await tx(db, async (q) => {
      const { rows } = await q.query(
        `select r.*, public_id_of(r.target_type, r.target_id) as target, ${personColumns('a', 'about_')}, ${profileColumn('$1', 'a', 'about_')}, ${personColumns('p', 'by_')}, ${profileColumn('$1', 'p', 'by_')}
         from reports r left join users a on a.id = r.about_user_id left join users p on p.id = r.reporter_id
         where r.id = $2 and ${notMine} and ${forRole('$3')}`, [me, id, role]);
      const row = rows[0];
      if (!row) throw notFound();
      // One entry an hour is record enough; refreshing the page shouldn't bury the log.
      const seen = await q.query(
        `select 1 from moderation_log where actor_id = $1 and action = 'report_view' and target_id = $2 and created_at > now() - interval '1 hour'`, [me, id]);
      if (!seen.rowCount) await writeLog(q, { actor: me, action: 'report_view', targetType: 'report', target: id });
      const others = await q.query(
        `select r.public_id as id, r.reason, r.note, r.created_at, ${personColumns('p', 'by_')}, ${profileColumn('$5', 'p', 'by_')} from reports r left join users p on p.id = r.reporter_id
         where r.target_type = $1 and r.target_id = $2 and r.status = $3 and r.id <> $4 and r.about_user_id is distinct from $5 order by r.created_at limit 50`, [row.target_type, row.target_id, row.status, id, me]);
      const live = await q.query<{ live: boolean; banner?: boolean; hidden?: boolean }>(
        row.target_type === 'user' ? 'select deleted_at is null as live, banner_id is not null as banner from users where id = $1'
          : row.target_type === 'group' ? 'select deleted_at is null as live, banner_id is not null as banner from groups where id = $1'
          : row.target_type === 'picture' ? `select ${IN_PLACE} as live, held = 'hidden' as hidden from media m where id = $1`
          : row.target_type === 'message' ? 'select deleted_at is null as live from messages where id = $1'
          : `select deleted_at is null and removed_at is null as live from ${row.target_type === 'post' ? 'posts' : 'comments'} where id = $1`, [row.target_id]);
      const about = await q.query(
        `select role, deleted_at is not null as deleted, not is_active(id) and deleted_at is null as banned from users where id = $1`, [row.about_user_id]);
      return { ...row, others: others.rows, live: live.rows[0]?.live ?? false, banner: live.rows[0]?.banner ?? false, hidden: (live.rows[0]?.live && live.rows[0].hidden) ?? false, standing: about.rows[0] ?? null };
    });
    res.json({
      ...summary(report), note: report.note, content: report.snapshot, handledAt: report.handled_at,
      stillThere: report.live, hasBanner: report.banner, hidden: report.hidden,
      aboutStanding: report.standing && { role: report.standing.role, banned: report.standing.banned, deleted: report.standing.deleted },
      others: report.others.map((o: Record<string, unknown>) => ({ id: o.id, reason: o.reason, note: o.note, createdAt: o.created_at, reporter: o.by_id ? staffPerson(o, 'by_') : null })),
      // Nobody: the automatic check raised it.
      reporter: report.by_id ? staffPerson(report, 'by_') : null,
    });
  });

  // Closes every open report about the same thing: one decision answers them all.
  router.patch('/mod/reports/:id', async (req, res) => {
    const { status } = parse(z.strictObject({ status: z.enum(['actioned', 'dismissed']) }), req.body);
    const { id: me, role } = viewerOf(res);
    const id = await idParam(db, req, 'report');
    await tx(db, async (q) => {
      const { rows } = await q.query<{ status: string; target_type: string; target_id: string; admins_only: boolean }>(
        `select r.status, r.target_type, r.target_id, r.admins_only from reports r where r.id = $2 and ${notMine} and ${forRole('$3')} for update`, [me, id, role]);
      if (!rows[0]) throw notFound();
      if (rows[0].status !== 'open') throw new ApiError(409, 'already_handled');
      if (rows[0].target_type === 'picture') await settle(q, rows[0].target_id, rows[0].admins_only, status, me);
      const closed = await q.query<{ id: string }>(
        `update reports set status = $3, handled_by = $4, handled_at = now() where target_type = $1 and target_id = $2 and status = 'open' and about_user_id is distinct from $4 returning id`,
        [rows[0].target_type, rows[0].target_id, status, me]);
      await reportsClosed(q, closed.rows.map((r) => r.id), me);
      await writeLog(q, { actor: me, action: `report_${status}`, targetType: 'report', target: id });
    });
    res.status(204).end();
  });

  // Removing content. Staff can act on what they can see anyway or what was reported, never on
  // private posts they were not shown. Only admins act on other staff, as with bans.
  // `reason` is for the log. `rule`, one of the report reasons, is what the person is told.
  const reason = z.strictObject({ reason: z.string().trim().min(1).max(1000), rule: brokenRule(pack) });
  const reported = (type: string) => `exists (select 1 from reports where target_type = '${type}' and target_id = x.id)`;
  const removable = {
    post: { table: 'posts', visible: 'can_view_post($1, x.id)', live: 'x.deleted_at is null and x.removed_at is null' },
    comment: { table: 'comments', visible: 'can_view_comment($1, x.id)', live: 'x.deleted_at is null and x.removed_at is null' },
  };
  const checkRank = (row: { author_role: string } | undefined, role: string) => {
    if (!row) throw notFound();
    if (row.author_role !== 'member' && role !== 'admin') throw new ApiError(403, 'admins_only');
  };
  for (const [type, t] of Object.entries(removable) as ['post' | 'comment', typeof removable.post][]) {
    router.post(`/mod/${t.table}/:id/remove`, async (req, res) => {
      const input = parse(reason, req.body);
      const { id: me, role } = viewerOf(res);
      const id = await idParam(db, req, type);
      await tx(db, async (q: pg.PoolClient) => {
        const { rows } = await q.query(
          `select a.role as author_role from ${t.table} x join users a on a.id = x.author_id
           where x.id = $2 and ${t.live} and (${t.visible} or ${reported(type)}) for update of x`, [me, id]);
        checkRank(rows[0], role);
        await q.query(`update ${t.table} set removed_at = now(), removed_by = $2 where id = $1`, [id, me]);
        await writeLog(q, { actor: me, action: `${type}_remove`, targetType: type, target: id, reason: input.reason });
        await removed(q, { type, id, by: me, rule: input.rule });
      });
      res.status(204).end();
    });
  }
  router.post('/mod/groups/:id/remove', async (req, res) => {
    const input = parse(reason, req.body);
    const { id: me, role } = viewerOf(res);
    const id = await idParam(db, req, 'group');
    await tx(db, async (q) => {
      const { rows } = await q.query(
        `select coalesce((select u.role from group_members m join users u on u.id = m.user_id where m.group_id = x.id and m.role = 'owner'), 'member') as author_role
         from groups x where x.id = $1 and x.deleted_at is null for update`, [id]);
      checkRank(rows[0], role);
      await removed(q, { type: 'group', id, by: me, rule: input.rule });
      await closeGroup(q, id);
      await writeLog(q, { actor: me, action: 'group_remove', targetType: 'group', target: id, reason: input.reason, group: id });
    });
    res.status(204).end();
  });
  return router;
}
