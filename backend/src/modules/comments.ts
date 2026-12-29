import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, idParam, notFound, page, PAGE_FETCH, parse, rateLimit, readCursor, viewerOf, type Deps } from '../http.ts';
import { writeLog } from '../modlog.ts';
import { commented, removed } from '../notify.ts';
import { person, personColumns } from '../people.ts';
import { reactionColumns, shapeReactions } from './reactions.ts';

const shape = (c: Record<string, unknown>) => ({
  id: c.id, body: c.body, createdAt: c.created_at, author: person(c, 'author_'), ...shapeReactions(c),
});
/** Columns for comment `c` by person `u`. Pair them with a can_view_ check. */
const COLUMNS = `c.public_id as id, c.body, c.created_at, ${personColumns('u', 'author_')}, ${reactionColumns('comment', 'c')}`;

export function comments({ db, pack, checking }: Deps): Router {
  const router = Router();
  const input = z.strictObject({ body: z.string().trim().min(1).max(pack.settings.limits.comment) });

  // Oldest first, so a conversation reads downwards.
  router.get('/posts/:id/comments', async (req, res) => {
    const me = viewerOf(res).id;
    const post = await idParam(db, req, 'post');
    if (!(await db.query('select 1 where can_view_post($1, $2)', [me, post])).rowCount) throw notFound();
    const cursor = readCursor(req, 'oldest');
    const { rows } = await db.query(
      `select ${COLUMNS}, c.created_at::text as cursor_at, c.public_id as cursor_id
       from comments c join users u on u.id = c.author_id
       where c.post_id = $2 and (c.created_at, c.public_id) > ($3::timestamptz, $4::text) and can_view_comment($1, c.id)
       order by c.created_at, c.public_id limit $5`, [me, post, cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, shape));
  });

  router.post('/posts/:id/comments', async (req, res) => {
    const me = viewerOf(res).id;
    const { body } = parse(input, req.body);
    await rateLimit(db, `comment:${me}`, 120, 3600);
    const post = await idParam(db, req, 'post');
    const made = await tx(db, async (q) => {
      const { rows } = await q.query(
      `with c as (insert into comments (post_id, author_id, body) select $2, $1, $3 where can_view_post($1, $2) returning *),
         queued as (insert into checks (target_type, target_id) select 'comment', c.id from c join posts p on p.id = c.post_id where $4 and p.audience = 'everyone')
       select ${COLUMNS} from c join users u on u.id = c.author_id`, [me, post, body, checking ?? false]);
      if (!rows[0]) throw notFound();
      await commented(q, post, me);
      return rows[0];
    });
    res.status(201).json(shape(made));
  });

  // Authors can always delete their own, even after losing sight of the post it's on.
  router.delete('/comments/:id', async (req, res) => {
    const { id: me, viaToken } = viewerOf(res);
    const id = await idParam(db, req, 'comment');
    await tx(db, async (q) => {
      const own = await q.query('update comments set deleted_at = now() where id = $1 and author_id = $2 and deleted_at is null and removed_at is null', [id, me]);
      if (own.rowCount) return;
      const { rows } = await q.query<{ group_id: string | null; staff: boolean }>(
        `select p.group_id, coalesce(group_role($1, p.group_id) in ('owner', 'moderator'), false) as staff
         from comments c join posts p on p.id = c.post_id where c.id = $2 and can_view_comment($1, c.id) for update of c`, [me, id]);
      if (!rows[0]) throw notFound();
      if (!rows[0].staff || viaToken) throw new ApiError(403, 'not_yours');
      await q.query('update comments set removed_at = now(), removed_by = $2 where id = $1', [id, me]);
      await writeLog(q, { actor: me, action: 'group_comment_remove', targetType: 'comment', target: id, group: rows[0].group_id });
      await removed(q, { type: 'comment', id, by: me, group: rows[0].group_id });
    });
    res.status(204).end();
  });
  return router;
}
