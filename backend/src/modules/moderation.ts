import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, idParam, notFound, page, PAGE_FETCH, parse, readCursor, requireRole, viewerOf, type Deps, type Role } from '../http.ts';
import { writeLog } from '../modlog.ts';
import { isLastAdmin, lockAdmins } from './accounts.ts';

const log = (q: pg.PoolClient, actor: string, action: string, target: string, reason = '') =>
  writeLog(q, { actor, action, targetType: 'user', target, reason });

/**
 * Locks both people's rows and re-reads their roles, so a decision never rests on
 * a role that changed a moment ago. Moderators act on members; admins on anyone.
 */
async function authorize(q: pg.PoolClient, actorId: string, targetId: string): Promise<{ role: Role }> {
  if (actorId === targetId) throw new ApiError(400, 'cannot_target_self');
  await lockAdmins(q);
  const { rows } = await q.query<{ id: string; role: Role; active: boolean; deleted: boolean }>(
    `select id, role, is_active(id) as active, deleted_at is not null as deleted from users
     where id = any($1::uuid[]) order by id for update`, [[actorId, targetId]]);
  const actor = rows.find((r) => r.id === actorId);
  const target = rows.find((r) => r.id === targetId);
  if (!actor?.active || actor.role === 'member') throw notFound();
  if (!target || target.deleted) throw notFound();
  if (target.role !== 'member' && actor.role !== 'admin') throw new ApiError(403, 'admins_only');
  return target;
}

export function moderation({ db }: Deps): Router {
  const router = Router();
  router.use('/mod', requireRole('moderator'));
  router.use('/admin', requireRole('admin'));

  const ban = z.strictObject({
    reason: z.string().trim().min(1).max(1000),            // shown to the banned person
    internalNote: z.string().trim().max(2000).default(''), // moderators only
  });
  router.put('/mod/users/:id/ban', async (req, res) => {
    const input = parse(ban, req.body);
    const actor = viewerOf(res).id;
    const target = idParam(req);
    await tx(db, async (q) => {
      await authorize(q, actor, target);
      if (await isLastAdmin(q, target)) throw new ApiError(409, 'last_admin');
      // Close a ban that has run out, so it doesn't stand in the way of a new one.
      await q.query('update bans set lifted_at = expires_at where user_id = $1 and group_id is null and lifted_at is null and expires_at <= now()', [target]);
      const { rowCount } = await q.query(
        `insert into bans (user_id, reason, internal_note, issued_by) values ($1, $2, $3, $4)
         on conflict (user_id) where group_id is null and lifted_at is null do nothing`,
        [target, input.reason, input.internalNote, actor]);
      if (!rowCount) throw new ApiError(409, 'already_banned');
      await log(q, actor, 'site_ban', target, input.reason);
    });
    res.status(204).end();
  });

  router.delete('/mod/users/:id/ban', async (req, res) => {
    const actor = viewerOf(res).id;
    const target = idParam(req);
    await tx(db, async (q) => {
      await authorize(q, actor, target);
      const { rowCount } = await q.query(
        'update bans set lifted_at = now(), lifted_by = $2 where user_id = $1 and group_id is null and lifted_at is null', [target, actor]);
      if (!rowCount) throw new ApiError(409, 'not_banned');
      await log(q, actor, 'site_unban', target);
    });
    res.status(204).end();
  });

  router.get('/mod/log', async (req, res) => {
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `select l.*, u.handle, l.created_at::text as cursor_at, l.id as cursor_id
       from moderation_log l join users u on u.id = l.actor_id
       where (l.created_at, l.id) < ($1::timestamptz, $2::uuid) order by l.created_at desc, l.id desc limit $3`,
      [cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, (r) => ({
      id: r.id, actorId: r.actor_id, actorHandle: r.handle, action: r.action,
      targetType: r.target_type, targetId: r.target_id, groupId: r.group_id, reason: r.reason, at: r.created_at,
    })));
  });

  router.patch('/admin/users/:id/role', async (req, res) => {
    const { role } = parse(z.strictObject({ role: z.enum(['member', 'moderator', 'admin']) }), req.body);
    const actor = viewerOf(res).id;
    const target = idParam(req);
    await tx(db, async (q) => {
      const { role: before } = await authorize(q, actor, target);
      const stillAdmin = await q.query(`select 1 from users where id = $1 and role = 'admin'`, [actor]);
      if (!stillAdmin.rowCount) throw notFound();
      await q.query('update users set role = $2 where id = $1', [target, role]);
      await log(q, actor, 'role_change', target, `${before} -> ${role}`);
    });
    res.status(204).end();
  });
  return router;
}
