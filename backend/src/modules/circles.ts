import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, idParam, notFound, page, PAGE_FETCH, parse, rateLimit, readCursor, viewerOf, type Deps } from '../http.ts';
import { person, personColumns } from '../people.ts';
import { admit, changeGroup, circleOptions, GROUP_COLUMNS, holdMember, shapeGroup } from './groups.ts';

/**
 * What circles have beyond groups: ways to join, invitations, requests and customization.
 * Members, posts, roles and bans are shared with groups, in groups.ts.
 */
export function circles({ db, pack }: Deps): Router {
  const router = Router();
  const accents = pack.look.accents.map((a) => a.id);
  const joinMode = z.enum(['invite', 'approval', 'open']);
  const name = z.string().trim().min(1).max(80);
  const description = z.string().trim().max(2000);

  const one = async (me: string, id: string) => {
    const { rows } = await db.query(`select ${GROUP_COLUMNS} from groups g where g.id = $2 and g.kind = 'circle' and can_view_group($1, g.id)`, [me, id]);
    if (!rows[0]) throw notFound();
    return shapeGroup(rows[0], accents);
  };
  const mustBeCircle = async (id: string) => {
    if (!(await db.query(`select 1 from groups where id = $1 and kind = 'circle' and deleted_at is null`, [id])).rowCount) throw notFound();
  };

  // Not announced in the feed: that would give away an invite-only one.
  router.post('/circles', async (req, res) => {
    const me = viewerOf(res).id;
    const input = parse(z.strictObject({ name, description: description.default(''), joinMode: joinMode.default('invite') }), req.body);
    await rateLimit(db, `group:${me}`, 10, 86_400);
    const id = await tx(db, async (q) => {
      await holdMember(q, me);
      const { rows } = await q.query<{ id: string }>(
        `insert into groups (kind, name, description, join_mode, created_by) values ('circle', $1, $2, $3, $4) returning id`, [input.name, input.description, input.joinMode, me]);
      await q.query(`insert into group_members (group_id, user_id, role) values ($1, $2, 'owner')`, [rows[0]!.id, me]);
      return rows[0]!.id;
    });
    res.status(201).json(await one(me, id));
  });

  const options = circleOptions(accents).shape;
  const text = (max: number) => z.string().trim().max(max).optional();
  const edit = z.strictObject({
    joinMode: joinMode.optional(), rules: text(2000), welcome: text(1000), ownerTitle: text(30), moderatorTitle: text(30),
    accent: z.string().refine((a) => accents.includes(a)).optional(),
  } satisfies { [K in Exclude<keyof typeof options, 'features'> | 'joinMode']: z.ZodType });
  router.patch('/circles/:id/settings', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'group');
    const { joinMode: mode, ...changes } = parse(edit, req.body);
    await mustBeCircle(id);
    await changeGroup(db, id, me, ['owner'], (q) => q.query(
      'update groups set join_mode = coalesce($2, join_mode), settings = settings || $3::jsonb where id = $1', [id, mode ?? null, JSON.stringify(changes)]));
    res.json(await one(me, id));
  });

  // Invitations --------------------------------------------------------------
  router.get('/me/group-invites', async (_req, res) => {
    const { rows } = await db.query(
      `select ${GROUP_COLUMNS}, can_view_profile($1, u.id) as by_visible, ${personColumns('u', 'by_')}
       from group_invites v join groups g on g.id = v.group_id join users u on u.id = v.invited_by
       where v.user_id = $1 and can_view_group($1, g.id) order by v.created_at desc limit 100`, [viewerOf(res).id]);
    res.json({
      items: rows.map((r) => ({ id: r.id, group: shapeGroup(r, accents), invitedBy: r.by_visible ? person(r, 'by_') : null })), next: null,
    });
  });
  router.delete('/me/group-invites/:id', async (req, res) => {
    await db.query('delete from group_invites where group_id = $1 and user_id = $2', [await idParam(db, req, 'group'), viewerOf(res).id]);
    res.status(204).end();
  });

  router.put('/groups/:id/invites/:userId', async (req, res) => {
    const me = viewerOf(res).id;
    const [id, them] = [await idParam(db, req, 'group'), await idParam(db, req, 'user', 'userId')];
    await mustBeCircle(id);
    await rateLimit(db, `invite:${me}`, 60, 86_400);
    await changeGroup(db, id, me, ['moderator', 'owner'], async (q) => {
      const { rows } = await q.query<{ role: string | null; banned: boolean }>(
        `select group_role(u.id, $3) as role, exists (select 1 from bans where user_id = u.id and group_id = $3 and lifted_at is null
             and (expires_at is null or expires_at > now())) as banned
         from users u where u.id = $2 and can_view_profile($1, u.id)`, [me, them, id]);
      if (!rows[0]) throw notFound();
      if (rows[0].role) throw new ApiError(409, 'already_member');
      if (rows[0].banned) throw new ApiError(409, 'already_banned');
      // Someone already waiting for an answer is simply let in.
      if ((await q.query('select 1 from join_requests where group_id = $1 and user_id = $2', [id, them])).rowCount) await admit(q, id, them);
      else await q.query('insert into group_invites (group_id, user_id, invited_by) values ($1, $2, $3) on conflict do nothing', [id, them, me]);
    });
    res.status(204).end();
  });
  router.delete('/groups/:id/invites/:userId', async (req, res) => {
    const [id, them] = [await idParam(db, req, 'group'), await idParam(db, req, 'user', 'userId')];
    await changeGroup(db, id, viewerOf(res).id, ['moderator', 'owner'], (q) => q.query('delete from group_invites where group_id = $1 and user_id = $2', [id, them]));
    res.status(204).end();
  });

  // Requests -----------------------------------------------------------------
  router.put('/groups/:id/requests/:userId', async (req, res) => {
    const [id, them] = [await idParam(db, req, 'group'), await idParam(db, req, 'user', 'userId')];
    await changeGroup(db, id, viewerOf(res).id, ['moderator', 'owner'], async (q) => {
      const { rowCount } = await q.query(
        `select 1 from join_requests r join users u on u.id = r.user_id where r.group_id = $1 and r.user_id = $2 and u.deleted_at is null and is_active(u.id) for share of u`, [id, them]);
      if (!rowCount) throw notFound();
      await admit(q, id, them);
    });
    res.status(204).end();
  });
  router.delete('/groups/:id/requests/:userId', async (req, res) => {
    const [id, them] = [await idParam(db, req, 'group'), await idParam(db, req, 'user', 'userId')];
    await changeGroup(db, id, viewerOf(res).id, ['moderator', 'owner'], (q) => q.query('delete from join_requests where group_id = $1 and user_id = $2', [id, them]));
    res.status(204).end();
  });

  // Both waiting lists, for staff. Blocks don't hide people here, as elsewhere in a group's own space.
  for (const [path, table, extra] of [['invites', 'group_invites', `''`], ['requests', 'join_requests', 'w.note']] as const) {
    router.get(`/groups/:id/${path}`, async (req, res) => {
      const me = viewerOf(res).id;
      const id = await idParam(db, req, 'group');
      await changeGroup(db, id, me, ['moderator', 'owner'], async () => {});
      const cursor = readCursor(req, 'oldest');
      const { rows } = await db.query(
        `select ${personColumns('u')}, ${extra} as note, w.created_at::text as cursor_at, u.public_id as cursor_id
         from ${table} w join users u on u.id = w.user_id
         where w.group_id = $2 and passes_people_rules($1, u.id, false, $2) and (w.created_at, u.public_id) > ($3::timestamptz, $4::text)
         order by w.created_at, u.public_id limit $5`, [me, id, cursor.at, cursor.id, PAGE_FETCH]);
      res.json(page(rows, (r) => ({ ...person(r), note: r.note })));
    });
  }
  return router;
}
