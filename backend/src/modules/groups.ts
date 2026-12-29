import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { lockGroup, tx, type Db, type Queryable } from '../db.ts';
import { ApiError, idParam, notFound, page, PAGE_FETCH, parse, rateLimit, readCursor, viewerOf, type Deps } from '../http.ts';
import { writeLog } from '../modlog.ts';
import { groupBanned, groupUnbanned } from '../notify.ts';
import { person, personColumns, pictureId } from '../people.ts';
import { POST_COLUMNS, POST_HIDDEN, POST_JOINS, shapePost } from './posts.ts';

export type GroupRole = 'member' | 'moderator' | 'owner';

/**
 * How a circle can be customized. To add an option, add a line with a default: older circles
 * simply get the default. Nothing here can touch blocks, bans, reports or who sees what.
 */
export const circleOptions = (accents: string[]) => z.object({
  rules: z.string().trim().max(2000).default(''),
  welcome: z.string().trim().max(1000).default(''),
  accent: z.string().refine((a) => accents.includes(a)).catch(accents[0]!).default(accents[0]!),
  ownerTitle: z.string().trim().max(30).default(''),
  moderatorTitle: z.string().trim().max(30).default(''),
  // Switches for features that don't exist yet. Leaders can't see or change them.
  features: z.object({ voice: z.boolean().default(false), gatherings: z.boolean().default(false) }).default({ voice: false, gatherings: false }),
});

/** What viewer $1 may know about group `g`. Pair it with can_view_group. */
export const GROUP_COLUMNS = `g.public_id as id, g.kind, g.name, g.description, g.join_mode, ${pictureId('g.banner_id')} as banner, g.settings, g.created_at, group_role($1, g.id) as your_role,
  (select m.created_at from group_members m where m.group_id = g.id and m.user_id = $1) as joined_at,
  exists (select 1 from group_invites i where i.group_id = g.id and i.user_id = $1) as invited,
  exists (select 1 from join_requests r where r.group_id = g.id and r.user_id = $1) as requested`;
export function shapeGroup(g: Record<string, unknown>, accents: string[]) {
  const o = circleOptions(accents).parse(g.settings ?? {});
  const inside = g.your_role !== null;
  return {
    id: g.id, kind: g.kind, name: g.name, description: g.description, createdAt: g.created_at, joinMode: g.join_mode, bannerId: g.banner, yourRole: g.your_role,
    status: inside ? 'member' : g.invited ? 'invited' : g.requested ? 'requested' : 'none',
    accent: g.kind === 'circle' ? o.accent : null,
    ...(inside ? { joinedAt: g.joined_at, rules: o.rules, welcome: o.welcome, ownerTitle: o.ownerTitle, moderatorTitle: o.moderatorTitle } : {}),
  };
}

export const roleIn = async (q: Queryable, user: string, group: string) =>
  (await q.query<{ role: GroupRole | null }>('select group_role($1, $2) as role', [user, group])).rows[0]!.role;
/** Runs a change to a group, one at a time, after checking the viewer's role inside the lock. */
export const changeGroup = <T>(db: Db, group: string, me: string, allowed: GroupRole[], work: (q: pg.PoolClient, role: GroupRole) => Promise<T>) =>
  tx(db, async (q) => {
    await lockGroup(q, group);
    const role = await roleIn(q, me, group);
    if (role === null) throw notFound();
    if (!allowed.includes(role)) throw new ApiError(403, 'group_staff_only');
    return work(q, role);
  });
/** Confirms the account still exists and holds it there, so a deletion can't cross with this. */
export const holdMember = async (q: pg.PoolClient, me: string) => {
  if (!(await q.query('select 1 from users where id = $1 and deleted_at is null for share', [me])).rowCount) {
    throw new ApiError(401, 'account_deleted');
  }
};

export function groups({ db, pack }: Deps): Router {
  const router = Router();
  const name = z.string().trim().min(1).max(80);
  const description = z.string().trim().max(2000);
  const accents = pack.look.accents.map((a) => a.id);
  const shape = (g: Record<string, unknown>) => shapeGroup(g, accents);
  const { features } = pack.settings;
  const kinds = [...(features.groups ? ['group'] : []), ...(features.circles ? ['circle'] : [])];
  const change = <T>(group: string, me: string, allowed: GroupRole[], work: (q: pg.PoolClient, role: GroupRole) => Promise<T>) => changeGroup(db, group, me, allowed, work);

  // ?kind= narrows to one kind, ?mine=1 to the viewer's own.
  router.get('/groups', async (req, res) => {
    const query = parse(z.string().trim().max(80).default(''), req.query.query);
    const kind = parse(z.enum(['group', 'circle']).optional(), req.query.kind);
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `select ${GROUP_COLUMNS}, g.created_at::text as cursor_at, g.public_id as cursor_id from groups g
       where g.deleted_at is null and g.kind = any($6) and position(lower($2) in lower(g.name)) > 0 and (g.created_at, g.public_id) < ($3::timestamptz, $4::text)
         and ($7 = false or group_role($1, g.id) is not null) and can_view_group($1, g.id)
       order by g.created_at desc, g.public_id desc limit $5`,
      [viewerOf(res).id, query, cursor.at, cursor.id, PAGE_FETCH, kinds.filter((k) => !kind || k === kind), req.query.mine === '1']);
    res.json(page(rows, shape));
  });

  const one = async (me: string, id: string) => {
    const { rows } = await db.query(`select ${GROUP_COLUMNS} from groups g where g.id = $2 and g.kind = any($3) and can_view_group($1, g.id)`, [me, id, kinds]);
    if (!rows[0]) throw notFound();
    return shape(rows[0]);
  };

  if (features.groups) router.post('/groups', async (req, res) => {
    const me = viewerOf(res).id;
    const input = parse(z.strictObject({ name, description: description.default('') }), req.body);
    await rateLimit(db, `group:${me}`, 10, 86_400);
    const group = await tx(db, async (q) => {
      await holdMember(q, me);
      const { rows } = await q.query('insert into groups (name, description, created_by) values ($1, $2, $3) returning *', [input.name, input.description, me]);
      await q.query(`insert into group_members (group_id, user_id, role) values ($1, $2, 'owner')`, [rows[0].id, me]);
      return rows[0];
    });
    res.status(201).json(await one(me, group.id));
  });

  router.get('/groups/:id', async (req, res) => { res.json(await one(viewerOf(res).id, await idParam(db, req, 'group'))); });

  router.patch('/groups/:id', async (req, res) => {
    const input = parse(z.strictObject({ name: name.optional(), description: description.optional() }), req.body);
    const id = await idParam(db, req, 'group');
    const me = viewerOf(res).id;
    await change(id, me, ['owner'], (q) =>
      q.query('update groups set name = coalesce($2, name), description = coalesce($3, description) where id = $1', [id, input.name ?? null, input.description ?? null]));
    res.json(await one(me, id));
  });

  router.delete('/groups/:id', async (req, res) => {
    const id = await idParam(db, req, 'group');
    await change(id, viewerOf(res).id, ['owner'], (q) => closeGroup(q, id));
    res.status(204).end();
  });

  // Joins, accepts an invitation, or asks to join, whichever this group's setting calls for.
  router.put('/groups/:id/membership', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'group');
    const { note } = parse(z.strictObject({ note: z.string().trim().max(300).default('') }), req.body ?? {});
    const status = await tx(db, async (q) => {
      await holdMember(q, me);
      await lockGroup(q, id);
      const { rows } = await q.query<{ join_mode: string; invited: boolean; role: string | null }>(
        `select join_mode, group_role($1, id) as role, exists (select 1 from group_invites where group_id = g.id and user_id = $1) as invited
         from groups g where id = $2 and kind = any($3) and can_view_group($1, id)`, [me, id, kinds]);
      const group = rows[0];
      if (!group) throw notFound();
      if (group.role) return 'member';
      const ban = await q.query(
        `select reason from bans where user_id = $1 and group_id = $2 and lifted_at is null and (expires_at is null or expires_at > now())`, [me, id]);
      if (ban.rows[0]) throw new ApiError(403, 'group_banned', { reason: ban.rows[0].reason });
      if (group.join_mode === 'approval' && !group.invited) {
        await q.query('insert into join_requests (group_id, user_id, note) values ($1, $2, $3) on conflict do nothing', [id, me, note]);
        return 'requested';
      }
      await admit(q, id, me);
      return 'member';
    });
    res.json({ status });
  });
  // Leaves, or takes back a request.
  router.delete('/groups/:id/membership', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'group');
    const { rowCount } = await db.query('delete from join_requests where group_id = $1 and user_id = $2', [id, me]);
    if (!rowCount) await change(id, me, ['member', 'moderator', 'owner'], async (q, role) => {
      if (role === 'owner') throw new ApiError(409, 'owner_must_transfer');
      await q.query('delete from group_members where group_id = $1 and user_id = $2', [id, me]);
    });
    res.status(204).end();
  });

  router.get('/groups/:id/members', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'group');
    if (await roleIn(db, me, id) === null) throw notFound();
    const cursor = readCursor(req, 'oldest');
    const { rows } = await db.query(
      `select ${personColumns('u')}, m.role, m.created_at::text as cursor_at, u.public_id as cursor_id
       from group_members m join users u on u.id = m.user_id
       where m.group_id = $2 and (m.created_at, u.public_id) > ($3::timestamptz, $4::text) and passes_people_rules($1, u.id, false, $2)
       order by m.created_at, u.public_id limit $5`, [me, id, cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, (r) => ({ ...person(r), role: r.role })));
  });

  router.get('/groups/:id/posts', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'group');
    if (await roleIn(db, me, id) === null) throw notFound();
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `select ${POST_COLUMNS}, p.created_at::text as cursor_at, p.public_id as cursor_id from posts p ${POST_JOINS}
       where p.group_id = $2 and (p.created_at, p.public_id) < ($3::timestamptz, $4::text)
         and can_view_item($1, p.author_id, ${POST_HIDDEN}, p.audience, p.group_id)
       order by p.created_at desc, p.public_id desc limit $5`, [me, id, cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, shapePost));
  });

  // Making someone else the owner turns the old owner into a moderator.
  router.patch('/groups/:id/members/:userId', async (req, res) => {
    const { role } = parse(z.strictObject({ role: z.enum(['member', 'moderator', 'owner']) }), req.body);
    const me = viewerOf(res).id;
    const [id, them] = [await idParam(db, req, 'group'), await idParam(db, req, 'user', 'userId')];
    if (me === them) throw new ApiError(400, 'cannot_target_self');
    await change(id, me, ['owner'], async (q) => {
      if (await roleIn(q, them, id) === null || !(await q.query('select 1 where is_active($1)', [them])).rowCount) throw notFound();
      if (role === 'owner') await q.query(`update group_members set role = 'moderator' where group_id = $1 and user_id = $2`, [id, me]);
      await q.query('update group_members set role = $3 where group_id = $1 and user_id = $2', [id, them, role]);
      await writeLog(q, { actor: me, action: 'group_role_change', targetType: 'user', target: them, reason: role, group: id });
    });
    res.status(204).end();
  });

  router.get('/groups/:id/bans', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'group');
    const role = await roleIn(db, me, id);
    if (role === null) throw notFound();
    if (role === 'member') throw new ApiError(403, 'group_staff_only');
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `select ${personColumns('u')}, b.reason, b.created_at::text as cursor_at, u.public_id as cursor_id
       from bans b join users u on u.id = b.user_id
       where b.group_id = $1 and b.lifted_at is null and u.deleted_at is null and (b.created_at, u.public_id) < ($2::timestamptz, $3::text)
       order by b.created_at desc, u.public_id desc limit $4`, [id, cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, (r) => ({ ...person(r), reason: r.reason })));
  });

  router.put('/groups/:id/bans/:userId', async (req, res) => {
    const { reason } = parse(z.strictObject({ reason: z.string().trim().min(1).max(1000) }), req.body);
    const me = viewerOf(res).id;
    const [id, them] = [await idParam(db, req, 'group'), await idParam(db, req, 'user', 'userId')];
    if (me === them) throw new ApiError(400, 'cannot_target_self');
    await change(id, me, ['moderator', 'owner'], async (q, myRole) => {
      const { rows } = await q.query<{ role: GroupRole | null }>(
        `select (select role from group_members where group_id = $3 and user_id = u.id) as role from users u
         where u.id = $2 and u.deleted_at is null and passes_people_rules($1, u.id, false, $3)`, [me, them, id]);
      if (!rows[0]) throw notFound();
      if (rows[0].role === 'owner' || (rows[0].role === 'moderator' && myRole !== 'owner')) throw new ApiError(403, 'group_owner_only');
      await groupBanned(q, them, id, reason); // first, while they can still see it
      await q.query('update bans set lifted_at = expires_at where user_id = $1 and group_id = $2 and lifted_at is null and expires_at <= now()', [them, id]);
      const { rowCount } = await q.query(
        `insert into bans (user_id, group_id, reason, issued_by) values ($1, $2, $3, $4)
         on conflict (user_id, group_id) where group_id is not null and lifted_at is null do nothing`, [them, id, reason, me]);
      if (!rowCount) throw new ApiError(409, 'already_banned');
      for (const table of ['group_members', 'group_invites', 'join_requests']) await q.query(`delete from ${table} where group_id = $1 and user_id = $2`, [id, them]);
      await writeLog(q, { actor: me, action: 'group_ban', targetType: 'user', target: them, reason, group: id });
    });
    res.status(204).end();
  });
  router.delete('/groups/:id/bans/:userId', async (req, res) => {
    const me = viewerOf(res).id;
    const [id, them] = [await idParam(db, req, 'group'), await idParam(db, req, 'user', 'userId')];
    await change(id, me, ['moderator', 'owner'], async (q) => {
      const { rowCount } = await q.query(
        'update bans set lifted_at = now(), lifted_by = $3 where user_id = $1 and group_id = $2 and lifted_at is null', [them, id, me]);
      if (!rowCount) throw new ApiError(409, 'not_banned');
      await groupUnbanned(q, them, id);
      await writeLog(q, { actor: me, action: 'group_unban', targetType: 'user', target: them, group: id });
    });
    res.status(204).end();
  });
  return router;
}

/** Hides a group for good, and hands its banner to the nightly purge to erase. */
export async function closeGroup(q: Queryable, id: string): Promise<void> {
  await q.query('update media set deleted_at = now() where deleted_at is null and id = (select banner_id from groups where id = $1)', [id]);
  await q.query('update groups set deleted_at = now(), banner_id = null where id = $1', [id]);
}

/** Makes someone a member and clears whatever got them here. Call it inside the group's lock. */
export async function admit(q: pg.PoolClient, group: string, user: string): Promise<void> {
  await q.query('insert into group_members (group_id, user_id) values ($1, $2) on conflict do nothing', [group, user]);
  await q.query('delete from group_invites where group_id = $1 and user_id = $2', [group, user]);
  await q.query('delete from join_requests where group_id = $1 and user_id = $2', [group, user]);
}
