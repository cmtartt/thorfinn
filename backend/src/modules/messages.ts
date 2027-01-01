// Private messages between two friends. Only the two of them can read a conversation here. Staff have no way in: they
// see what someone reports, copied into the report (modules/reports.ts). Messages are not end-to-end encrypted, so
// whoever can open the database can read them, and the app says so. Everything here is closed to API tokens.
import { Router } from 'express';
import { z } from 'zod';
import { lockPair, tx } from '../db.ts';
import { ApiError, idParam, internalId, notFound, page, PAGE_FETCH, parse, publicId, rateLimit, readCursor, viewerOf, type Deps } from '../http.ts';
import { person, personColumns } from '../people.ts';

/** The conversation between $1 and $2, in a form that the index on pairs can use. */
const PAIR = 'least(m.sender_id, m.recipient_id) = least($1::uuid, $2::uuid) and greatest(m.sender_id, m.recipient_id) = greatest($1::uuid, $2::uuid)';
const UNREAD = 'm.read_at is null and m.deleted_at is null';
/** How many conversations have something new for person $1. Someone they muted doesn't count. */
export const UNREAD_CHATS = `(select count(distinct m.sender_id)::int from messages m where m.recipient_id = $1 and ${UNREAD} and can_view_profile($1, m.sender_id)
  and not exists (select 1 from mutes where muter_id = $1 and muted_id = m.sender_id))`;

const shape = (m: Record<string, unknown>) => ({ id: m.id, body: m.body, mine: m.mine, createdAt: m.created_at });
const COLUMNS = 'm.public_id as id, m.body, m.created_at, m.sender_id = $1 as mine';

export function messages({ db, pack }: Deps): Router {
  const router = Router();
  const input = z.strictObject({ body: z.string().trim().min(1).max(pack.settings.limits.message) });

  // One entry for each person, under their ID, with the newest message.
  router.get('/conversations', async (req, res) => {
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `select ${personColumns('u')}, left(m.body, 140) as excerpt, m.mine, m.created_at, m.created_at::text as cursor_at, u.public_id as cursor_id,
              (select count(*)::int from messages m where m.recipient_id = $1 and m.sender_id = u.id and ${UNREAD}) as unread
       from (select distinct on (m.other) m.* from (
               select m.body, m.created_at, m.public_id, true as mine, m.recipient_id as other from messages m where m.sender_id = $1 and m.deleted_at is null
               union all select m.body, m.created_at, m.public_id, false, m.sender_id from messages m where m.recipient_id = $1 and m.deleted_at is null) m
             order by m.other, m.created_at desc, m.public_id desc) m
       join users u on u.id = m.other
       where can_view_profile($1, u.id) and (m.created_at, u.public_id) < ($2::timestamptz, $3::text)
       order by m.created_at desc, u.public_id desc limit $4`, [viewerOf(res).id, cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, (r) => ({ id: r.id, person: person(r), excerpt: r.excerpt, mine: r.mine, at: r.created_at, unread: r.unread })));
  });

  // Newest first, so the first page is the end of the conversation. It stays readable after a friendship ends.
  router.get('/conversations/:id', async (req, res) => {
    const me = viewerOf(res).id;
    const them = await idParam(db, req, 'user');
    if (me === them) throw new ApiError(400, 'cannot_target_self');
    const cursor = readCursor(req);
    const { rows: [u] } = await db.query(
      `select ${personColumns('u')}, can_message($1, u.id) as can_send from users u where u.id = $2 and can_view_profile($1, u.id)`, [me, them]);
    if (!u) throw notFound();
    const { rows } = await db.query(
      `select ${COLUMNS}, m.created_at::text as cursor_at, m.public_id as cursor_id from messages m
       where ${PAIR} and can_view_message($1, m.id) and (m.created_at, m.public_id) < ($3::timestamptz, $4::text)
       order by m.created_at desc, m.public_id desc limit $5`, [me, them, cursor.at, cursor.id, PAGE_FETCH]);
    res.json({ ...page(rows, shape), person: person(u), canSend: u.can_send });
  });

  router.post('/conversations/:id', async (req, res) => {
    const me = viewerOf(res).id;
    const { body } = parse(input, req.body);
    await rateLimit(db, `message:${me}`, 60, 60);
    const them = await idParam(db, req, 'user');
    if (me === them) throw new ApiError(400, 'cannot_target_self');
    const made = await tx(db, async (q) => {
      await lockPair(q, me, them); // so nothing slips in after a block or the end of a friendship
      const { rows: [may] } = await q.query<{ see: boolean; send: boolean }>('select can_view_profile($1, $2) as see, can_message($1, $2) as send', [me, them]);
      if (!may!.see) throw notFound();
      if (!may!.send) throw new ApiError(403, 'friends_only');
      const { rows } = await q.query(`insert into messages as m (sender_id, recipient_id, body) values ($1, $2, $3) returning ${COLUMNS}`, [me, them, body]);
      return rows[0];
    });
    res.status(201).json(shape(made));
  });

  // Everything they wrote up to this message has been seen. The sender isn't told.
  router.post('/conversations/:id/read', async (req, res) => {
    const me = viewerOf(res).id;
    const { upTo } = parse(z.strictObject({ upTo: publicId }), req.body);
    const them = await idParam(db, req, 'user');
    await db.query(
      `update messages m set read_at = now() where m.sender_id = $2 and m.recipient_id = $1 and m.read_at is null
         and m.created_at <= (select m.created_at from messages m where m.id = $3 and ${PAIR})`, [me, them, await internalId(db, 'message', upTo)]);
    res.status(204).end();
  });

  // Gone for both people at once, whatever has become of the friendship. Erased after 30 days (purge.ts).
  router.delete('/messages/:id', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'message');
    const { rowCount } = await db.query('update messages set deleted_at = now() where id = $1 and sender_id = $2 and deleted_at is null', [id, me]);
    if (!rowCount) throw (await db.query('select 1 where can_view_message($1, $2)', [me, id])).rowCount ? new ApiError(403, 'not_yours') : notFound();
    res.status(204).end();
  });
  return router;
}
