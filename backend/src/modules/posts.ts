import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, idParam, notFound, page, PAGE_FETCH, parse, rateLimit, readCursor, viewerOf, type Deps } from '../http.ts';
import { writeLog } from '../modlog.ts';
import { person } from './accounts.ts';

/** Columns and joins for showing post `p` to viewer $1. Pair it with a can_view_ check. */
export const POST_COLUMNS = `p.id, p.body, p.link_url, p.audience, p.group_id, p.created_at,
  p.author_id, pu.handle as author_handle, pu.display_name as author_name, pu.avatar_id as author_avatar, pg.name as group_name, group_role($1, p.group_id) as group_your_role,
  (select count(*)::int from comments c where c.post_id = p.id
     and passes_people_rules($1, c.author_id, c.deleted_at is not null or c.removed_at is not null, p.group_id)) as comment_count`;
export const POST_JOINS = 'left join users pu on pu.id = p.author_id left join groups pg on pg.id = p.group_id';
export const POST_HIDDEN = '(p.deleted_at is not null or p.removed_at is not null)';

export const shapePost = (p: Record<string, unknown>) => ({
  id: p.id, body: p.body, linkUrl: p.link_url, audience: p.audience, createdAt: p.created_at, commentCount: p.comment_count,
  author: person({ id: p.author_id, handle: p.author_handle, display_name: p.author_name, avatar_id: p.author_avatar }),
  group: p.group_id ? { id: p.group_id, name: p.group_name, yourRole: p.group_your_role } : null,
});

const webLink = z.url({ protocol: /^https?$/ }).max(2000);

export function posts({ db, pack, checking }: Deps): Router {
  const router = Router();
  const common = { body: z.string().trim().max(pack.settings.limits.post).default(''), linkUrl: webLink.nullish() };
  const open = z.strictObject({ ...common, audience: z.enum(['everyone', 'friends']) });
  const inGroup = z.strictObject({ ...common, audience: z.literal('group'), groupId: z.guid() });
  const input = z.union(pack.settings.features.groups || pack.settings.features.circles ? [open, inGroup] : [open])
    .refine((p) => p.body !== '' || p.linkUrl, 'needs text or a link');

  router.post('/posts', async (req, res) => {
    const me = viewerOf(res).id;
    const post = parse(input, req.body);
    const groupId = 'groupId' in post ? post.groupId : null;
    await rateLimit(db, `post:${me}`, 60, 3600);
    const id = await tx(db, async (q) => {
      const { rows } = await q.query<{ id: string }>(
        `insert into posts (author_id, body, link_url, audience, group_id)
         select $1, $2, $3, $4, $5::uuid where $5::uuid is null or group_role($1, $5::uuid) is not null returning id`,
        [me, post.body, post.linkUrl ?? null, post.audience, groupId]);
      if (!rows[0]) throw notFound(); // not a member of that group, or no such group
      await q.query(
        `insert into feed_items (type, actor_id, subject_id, audience, group_id, created_at)
         select 'post', author_id, id, audience, group_id, created_at from posts where id = $1`, [rows[0].id]);
      // Only what every member can see is ever checked automatically.
      if (checking && post.audience === 'everyone') await q.query(`insert into checks (target_type, target_id) values ('post', $1)`, [rows[0].id]);
      return rows[0].id;
    });
    const { rows } = await db.query(`select ${POST_COLUMNS} from posts p ${POST_JOINS} where p.id = $2 and can_view_post($1, p.id)`, [me, id]);
    if (!rows[0]) throw notFound();
    res.status(201).json(shapePost(rows[0]));
  });

  router.get('/posts/:id', async (req, res) => {
    const { rows } = await db.query(
      `select ${POST_COLUMNS} from posts p ${POST_JOINS} where p.id = $2 and can_view_post($1, p.id)`, [viewerOf(res).id, idParam(req)]);
    if (!rows[0]) throw notFound();
    res.json(shapePost(rows[0]));
  });

  router.get('/users/:id/posts', async (req, res) => {
    const me = viewerOf(res).id;
    const author = idParam(req);
    if (!(await db.query('select 1 where can_view_profile($1, $2)', [me, author])).rowCount) throw notFound();
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `select ${POST_COLUMNS}, p.created_at::text as cursor_at, p.id as cursor_id from posts p ${POST_JOINS}
       where p.author_id = $2 and (p.created_at, p.id) < ($3::timestamptz, $4::uuid)
         and can_view_item($1, p.author_id, ${POST_HIDDEN}, p.audience, p.group_id)
       order by p.created_at desc, p.id desc limit $5`, [me, author, cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, shapePost));
  });

  // Authors delete their own, always. A group's staff remove others' posts in that group.
  router.delete('/posts/:id', async (req, res) => {
    const me = viewerOf(res).id;
    const id = idParam(req);
    await tx(db, async (q) => {
      const own = await q.query('update posts set deleted_at = now() where id = $1 and author_id = $2 and deleted_at is null and removed_at is null', [id, me]);
      if (own.rowCount) return;
      const { rows } = await q.query<{ group_id: string | null; staff: boolean }>(
        `select group_id, coalesce(group_role($1, group_id) in ('owner', 'moderator'), false) as staff
         from posts where id = $2 and can_view_post($1, id) for update`, [me, id]);
      if (!rows[0]) throw notFound();
      if (!rows[0].staff) throw new ApiError(403, 'not_yours');
      await q.query('update posts set removed_at = now(), removed_by = $2 where id = $1', [id, me]);
      await writeLog(q, { actor: me, action: 'group_post_remove', targetType: 'post', target: id, group: rows[0].group_id });
    });
    res.status(204).end();
  });
  return router;
}
