import express, { Router, type Request, type RequestHandler } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, brokenRule, idParam, notFound, parse, rateLimit, requireRole, viewerOf, type Deps } from '../http.ts';
import { remakePicture } from '../images.ts';
import { writeLog } from '../modlog.ts';
import { removed } from '../notify.ts';
import { changeGroup } from './groups.ts';

export const MAX_UPLOAD = 8 * 1024 * 1024;

/** Where a picture goes: a column on someone's account or on a group. */
export interface Place { table: 'users' | 'groups'; column: 'avatar_id' | 'banner_id'; purpose: string; width: number; height: number }
export const AVATAR: Place = { table: 'users', column: 'avatar_id', purpose: 'avatar', width: 512, height: 512 };
export const BANNER: Place = { table: 'users', column: 'banner_id', purpose: 'user_banner', width: 1500, height: 500 };
export const GROUP_BANNER: Place = { ...BANNER, table: 'groups', purpose: 'group_banner' };

/** Puts a picture in place, or takes it away, and marks the one that was there to be erased. */
export async function place(q: pg.PoolClient, { table, column }: Place, id: string, picture: string | null): Promise<void> {
  const { rows } = await q.query<{ old: string | null }>(`select ${column} as old from ${table} where id = $1 and deleted_at is null for update`, [id]);
  if (!rows[0]) throw notFound();
  await q.query(`update ${table} set ${column} = $2 where id = $1`, [id, picture]);
  await q.query('update media set deleted_at = now() where id = $1', [rows[0].old]);
}

/**
 * May viewer $1, who is staff if $3, open picture `m`? What they can see anyway, and what was reported unless the report
 * is about them. Suspected child sexual abuse material (`sealed`) is never shown to anyone.
 */
export const CAN_OPEN = `(can_view_media($1, m.id) or ($3 and m.held is distinct from 'sealed' and exists (select 1 from reports r
  where m.public_id in (r.snapshot ->> 'avatarId', r.snapshot ->> 'bannerId', r.snapshot ->> 'pictureId') and r.about_user_id is distinct from $1)))`;

export function media({ db, storage, pack }: Deps): Router {
  const router = Router();
  const fraction = z.coerce.number().min(0).max(1);
  const cropShape = z.object({ x: fraction, y: fraction, w: fraction.gt(0), h: fraction.gt(0) });
  const receive: RequestHandler[] = [async (_req, res, next) => {
    await rateLimit(db, `upload:${viewerOf(res).id}`, 30, 3600); // before reading the file
    next();
  }, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_UPLOAD })];

  type Run = (work: (q: pg.PoolClient) => Promise<string>) => Promise<string>;
  /** Cleans, stores and places an uploaded picture. `run` is the transaction, with whatever permission check it needs. */
  const upload = async (req: Request, me: string, where: Place, id: string, run: Run): Promise<string> => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new ApiError(400, 'unreadable_picture');
    const picture = await remakePicture(req.body, req.query.w === undefined ? null : parse(cropShape, req.query), where);
    const file = crypto.randomUUID();
    await storage.put(file, picture.data); // file first: a spare file is harmless, a missing one is not
    try {
      return await run(async (q) => {
        const { rows } = await q.query<{ public_id: string }>(
          'insert into media (id, owner_id, purpose, content_type, width, height, bytes) values ($1, $2, $3, $4, $5, $6, $7) returning public_id',
          [file, me, where.purpose, picture.contentType, picture.width, picture.height, picture.data.length]);
        await place(q, where, id, file);
        return rows[0]!.public_id;
      });
    } catch (error) {
      await storage.remove(file);
      throw error;
    }
  };

  for (const [name, where] of [['avatar', AVATAR], ['banner', BANNER]] as const) {
    router.put(`/me/${name}`, ...receive, async (req, res) => {
      const me = viewerOf(res).id;
      res.json({ [`${name}Id`]: await upload(req, me, where, me, (work) => tx(db, work)) });
    });
    router.delete(`/me/${name}`, async (_req, res) => {
      const me = viewerOf(res).id;
      await tx(db, (q) => place(q, where, me, null));
      res.status(204).end();
    });
  }
  // A bot's picture, set by the admin responsible for it.
  const myBot = (id: string, me: string): Run => (work) => tx(db, async (q) => {
    if (!(await q.query(`select 1 from users b join users a on a.id = b.bot_owner_id where b.id = $1 and a.id = $2 and a.role = 'admin' and b.deleted_at is null for share of a`, [id, me])).rowCount) throw notFound();
    return work(q);
  });
  router.put('/admin/bots/:id/avatar', requireRole('admin'), ...receive, async (req, res) => {
    const id = await idParam(db, req, 'user');
    res.json({ avatarId: await upload(req, id, AVATAR, id, myBot(id, viewerOf(res).id)) });
  });
  router.delete('/admin/bots/:id/avatar', requireRole('admin'), async (req, res) => {
    const id = await idParam(db, req, 'user');
    await myBot(id, viewerOf(res).id)(async (q) => { await place(q, AVATAR, id, null); return ''; });
    res.status(204).end();
  });
  if (pack.settings.features.groups || pack.settings.features.circles) {
    router.put('/groups/:id/banner', ...receive, async (req, res) => {
      const me = viewerOf(res).id;
      const id = await idParam(db, req, 'group');
      res.json({ bannerId: await upload(req, me, GROUP_BANNER, id, (work) => changeGroup(db, id, me, ['owner'], work)) });
    });
    router.delete('/groups/:id/banner', async (req, res) => {
      const id = await idParam(db, req, 'group');
      await changeGroup(db, id, viewerOf(res).id, ['owner'], (q) => place(q, GROUP_BANNER, id, null));
      res.status(204).end();
    });
  }

  router.get('/media/:id', async (req, res) => {
    const { id: me, role } = viewerOf(res);
    const id = await idParam(db, req, 'media');
    const { rows } = await db.query<{ content_type: string }>(`select content_type from media m where id = $2 and ${CAN_OPEN}`, [me, id, role !== 'member']);
    const data = rows[0] ? await storage.get(id) : null;
    if (!data) throw notFound();
    res.set({ 'Content-Type': rows[0]!.content_type, 'Cache-Control': 'private, max-age=300', 'Content-Security-Policy': `default-src 'none'; sandbox` }).send(data);
  });

  // Moderators can take down a picture they can see anyway, or one that was reported. Only admins act on other staff.
  const reason = z.strictObject({ reason: z.string().trim().min(1).max(1000), rule: brokenRule(pack) });
  const removals = [
    { path: '/mod/users/:id/avatar/remove', what: 'avatar', kind: 'user', where: AVATAR, action: 'avatar_remove' },
    { path: '/mod/users/:id/banner/remove', what: 'banner', kind: 'user', where: BANNER, action: 'banner_remove' },
    { path: '/mod/groups/:id/banner/remove', what: 'group_banner', kind: 'group', where: GROUP_BANNER, action: 'group_banner_remove' },
  ] as const;
  for (const { path, what, kind, where, action } of removals) {
    router.post(path, requireRole('moderator'), async (req, res) => {
      const input = parse(reason, req.body);
      const { id: me, role } = viewerOf(res);
      const id = await idParam(db, req, kind);
      const inCharge = kind === 'user' ? 'x.role' : `coalesce((select u.role from group_members m join users u on u.id = m.user_id where m.group_id = x.id and m.role = 'owner'), 'member')`;
      await tx(db, async (q) => {
        const { rows } = await q.query<{ role: string }>(
          `select ${inCharge} as role from ${where.table} x where x.id = $2 and x.${where.column} is not null and x.deleted_at is null
             and (${kind === 'user' ? 'can_view_profile' : 'can_view_group'}($1, x.id) or exists (select 1 from reports where target_type = '${kind}' and target_id = x.id)) for update`, [me, id]);
        if (!rows[0]) throw notFound();
        if (rows[0].role !== 'member' && role !== 'admin') throw new ApiError(403, 'admins_only');
        await place(q, where, id, null);
        await writeLog(q, { actor: me, action, targetType: kind, target: id, reason: input.reason, group: kind === 'group' ? id : null });
        await removed(q, { type: what, id, by: me, rule: input.rule });
      });
      res.status(204).end();
    });
  }
  return router;
}
