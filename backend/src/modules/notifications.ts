import { Router } from 'express';
import { z } from 'zod';
import { page, PAGE_FETCH, parse, readCursor, viewerOf, type Deps } from '../http.ts';
import { SHOWN, shownValues } from '../notify.ts';
import { person, personColumns } from '../people.ts';

/** What the bell shows. Everything here is the viewer's own, and closed to API tokens. */
export function notifications({ db, pack }: Deps): Router {
  const router = Router();

  router.get('/notifications', async (req, res) => {
    const cursor = readCursor(req);
    const { rows: [now] } = await db.query<{ seen: string }>(`select to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as seen`);
    const { rows } = await db.query(
      `select n.public_id as id, n.kind, n.target_type, n.rule, n.note, n.at, n.read_at is not null as read,
              coalesce(likes.total, talk.total, queue.total) as total,
              public_id_of('post', coalesce(p.id, c.post_id)) as post_id, left(coalesce(p.body, c.body), 140) as excerpt,
              g.name as group_name, case when can_view_group($1, g.id) then g.public_id end as group_id,
              r.status, r.reason, r.target_type as reported, ${personColumns('w', 'by_')},
              n.at::text as cursor_at, n.public_id as cursor_id
       from ${SHOWN.replace('\n  where n.user_id', '\n  left join users w on w.id = talk.latest\n  where n.user_id')}
         and (n.at, n.public_id) < ($4::timestamptz, $5::text)
       order by n.at desc, n.public_id desc limit $6`, [...shownValues(viewerOf(res), pack), cursor.at, cursor.id, PAGE_FETCH]);
    // `seen` goes back with /notifications/read, so anything that arrives in between stays unread.
    res.json({ ...page(rows, shape), seen: now!.seen });
  });
  const shape = (n: Record<string, unknown>) => ({
    id: n.id, kind: n.kind, at: n.at, read: n.read, targetType: n.kind === 'report_closed' ? n.reported : n.target_type,
    count: n.total ?? null, person: n.by_id ? person(n, 'by_') : null,
    // Something that was removed has no page to go to any more.
    postId: n.kind === 'removed' ? null : n.post_id, excerpt: n.excerpt ?? '',
    group: n.group_name ? { id: n.group_id, name: n.group_name } : null,
    rule: n.rule ?? n.reason ?? null, note: n.note, status: n.status ?? null,
  });

  router.post('/notifications/read', async (req, res) => {
    const { seen } = parse(z.strictObject({ seen: z.iso.datetime() }), req.body);
    await db.query(
      `update notifications n set read_at = now(), seen_count = case when n.kind <> 'reaction' then 0 else (
         select count(*) from (select user_id from post_reactions where n.target_type = 'post' and post_id = n.target_id
           union all select user_id from comment_reactions where n.target_type = 'comment' and comment_id = n.target_id) x where x.user_id <> n.user_id and is_active(x.user_id)) end
       where n.user_id = $1 and n.read_at is null and n.at <= $2::timestamptz`, [viewerOf(res).id, seen]);
    res.status(204).end();
  });

  // There is deliberately no switch for what moderators do: people are always told.
  router.put('/me/notify', async (req, res) => {
    const input = parse(z.strictObject({ reactions: z.boolean(), comments: z.boolean() }), req.body);
    await db.query('update users set notify_reactions = $2, notify_comments = $3 where id = $1', [viewerOf(res).id, input.reactions, input.comments]);
    res.status(204).end();
  });
  return router;
}
