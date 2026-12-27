import express, { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, idParam, notFound, parse, rateLimit, requireRole, viewerOf, type Deps } from '../http.ts';
import { squarePicture } from '../images.ts';
import { writeLog } from '../modlog.ts';

export const MAX_UPLOAD = 8 * 1024 * 1024;

export function media({ db, storage }: Deps): Router {
  const router = Router();
  const fraction = z.coerce.number().min(0).max(1);
  const cropShape = z.object({ x: fraction, y: fraction, w: fraction.gt(0), h: fraction.gt(0) });

  router.put('/me/avatar', async (_req, res, next) => {
    await rateLimit(db, `upload:${viewerOf(res).id}`, 30, 3600); // before reading the file
    next();
  }, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_UPLOAD }), async (req, res) => {
    const me = viewerOf(res).id;
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new ApiError(400, 'unreadable_picture');
    const crop = req.query.w === undefined ? null : parse(cropShape, req.query);
    const picture = await squarePicture(req.body, crop);
    const id = crypto.randomUUID();
    await storage.put(id, picture.data); // file first: a spare file is harmless, a missing one is not
    try {
      await tx(db, async (q) => {
        const { rows } = await q.query<{ avatar_id: string | null }>('select avatar_id from users where id = $1 and deleted_at is null for update', [me]);
        if (!rows[0]) throw new ApiError(401, 'account_deleted');
        await q.query(
          `insert into media (id, owner_id, purpose, content_type, width, height, bytes) values ($1, $2, 'avatar', $3, $4, $5, $6)`,
          [id, me, picture.contentType, picture.width, picture.height, picture.data.length]);
        await q.query('update users set avatar_id = $2 where id = $1', [me, id]);
        await q.query('update media set deleted_at = now() where id = $1', [rows[0].avatar_id]);
      });
    } catch (error) {
      await storage.remove(id);
      throw error;
    }
    res.json({ avatarId: id });
  });

  router.delete('/me/avatar', async (_req, res) => {
    await db.query(
      `with u as (select id, avatar_id from users where id = $1 for update), m as (update media set deleted_at = now() where id = (select avatar_id from u))
       update users set avatar_id = null where id = (select id from u)`, [viewerOf(res).id]);
    res.status(204).end();
  });

  router.get('/media/:id', async (req, res) => {
    const { id: me, role } = viewerOf(res);
    const id = idParam(req);
    // Staff can also open a picture that was reported, unless the report is about them.
    const { rows } = await db.query<{ content_type: string }>(
      `select content_type from media where id = $2 and (can_view_media($1, id)
         or ($3 and exists (select 1 from reports where snapshot ->> 'avatarId' = $2::text and about_user_id <> $1)))`,
      [me, id, role !== 'member']);
    const data = rows[0] ? await storage.get(id) : null;
    if (!data) throw notFound();
    res.set({ 'Content-Type': rows[0]!.content_type, 'Cache-Control': 'private, max-age=300', 'Content-Security-Policy': `default-src 'none'; sandbox` }).send(data);
  });

  router.post('/mod/users/:id/avatar/remove', requireRole('moderator'), async (req, res) => {
    const { reason } = parse(z.strictObject({ reason: z.string().trim().min(1).max(1000) }), req.body);
    const { id: me, role } = viewerOf(res);
    const them = idParam(req);
    await tx(db, async (q) => {
      const { rows } = await q.query<{ avatar_id: string; role: string }>(
        `select avatar_id, role from users u where id = $2 and avatar_id is not null and deleted_at is null
           and (can_view_profile($1, id) or exists (select 1 from reports where target_type = 'user' and target_id = u.id)) for update`, [me, them]);
      if (!rows[0]) throw notFound();
      if (rows[0].role !== 'member' && role !== 'admin') throw new ApiError(403, 'admins_only');
      await q.query('update users set avatar_id = null where id = $1', [them]);
      await q.query('update media set deleted_at = now() where id = $1', [rows[0].avatar_id]);
      await writeLog(q, { actor: me, action: 'avatar_remove', targetType: 'user', target: them, reason });
    });
    res.status(204).end();
  });
  return router;
}
