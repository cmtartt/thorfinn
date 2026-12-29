import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db.ts';
import { ApiError, idParam, notFound, parse, rateLimit, requireRole, viewerOf, type Deps } from '../http.ts';
import { person, personColumns } from '../people.ts';
import { writeLog } from '../modlog.ts';
import { deleteAccount, displayName, handle, isUniqueViolation, RESERVED } from './accounts.ts';
import { dropTokens } from './tokens.ts';

/**
 * Accounts for programs. A bot has a profile like anyone's, always marked as a bot, and can only be used through an
 * API token made by the admin responsible for it. It can never sign in or be staff.
 */
export function bots({ db, pack }: Deps): Router {
  const router = Router();
  router.use('/admin/bots', requireRole('admin'));
  const COLUMNS = `${personColumns('u')}, u.bio, u.created_at, u.bot_owner_id = $1 as mine, ${personColumns('o', 'owner_')},
    (o.role = 'admin' and is_active(o.id)) as answered_for`;
  const shape = (u: Record<string, unknown>) => ({ ...person(u), bio: u.bio, createdAt: u.created_at, mine: u.mine, responsible: u.answered_for ? person(u, 'owner_') : null });

  router.get('/admin/bots', async (_req, res) => {
    const { rows } = await db.query(
      `select ${COLUMNS} from users u join users o on o.id = u.bot_owner_id where u.deleted_at is null order by u.created_at limit 100`, [viewerOf(res).id]);
    res.json({ items: rows.map(shape), next: null });
  });

  const input = z.strictObject({ handle, displayName, bio: z.string().trim().max(pack.settings.limits.bio).default('') });
  router.post('/admin/bots', async (req, res) => {
    const me = viewerOf(res).id;
    const bot = parse(input, req.body);
    const wanted = bot.handle.toLowerCase();
    if (RESERVED.has(wanted) || wanted === pack.content.officialAccountHandle.toLowerCase()) throw new ApiError(409, 'handle_unavailable');
    await rateLimit(db, `new-bot:${me}`, 10, 86_400);
    const made = await tx(db, async (q) => {
      await stillAdmin(q, me);
      // The stand-in for a sign-in ID can't match a real one, so nobody can ever sign in as a bot.
      const { rows } = await q.query<{ id: string }>(
        `insert into users (auth_provider_id, handle, display_name, bio, bot_owner_id) values ('bot:' || gen_random_uuid(), $2, $3, $4, $1) returning id`, [me, bot.handle, bot.displayName, bot.bio]);
      await writeLog(q, { actor: me, action: 'bot_create', targetType: 'user', target: rows[0]!.id });
      return (await q.query(`select ${COLUMNS} from users u join users o on o.id = u.bot_owner_id where u.id = $2`, [me, rows[0]!.id])).rows[0];
    }).catch((error: unknown) => { throw isUniqueViolation(error, 'users_handle_key') ? new ApiError(409, 'handle_unavailable') : error; });
    res.status(201).json(shape(made));
  });

  // Any admin can take a bot over, for when the one responsible has left. Tokens the last one made stop working.
  router.put('/admin/bots/:id/responsible', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'user');
    await tx(db, async (q) => {
      await stillAdmin(q, me);
      const { rowCount } = await q.query('update users set bot_owner_id = $2 where id = $1 and bot_owner_id is not null and bot_owner_id <> $2 and deleted_at is null', [id, me]);
      if (!rowCount) throw notFound();
      await dropTokens(q, id);
      await writeLog(q, { actor: me, action: 'bot_take_over', targetType: 'user', target: id });
    });
    res.status(204).end();
  });

  router.delete('/admin/bots/:id', async (req, res) => {
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'user');
    if (!(await db.query('select 1 from users where id = $1 and bot_owner_id = $2 and deleted_at is null', [id, me])).rowCount) throw notFound();
    await deleteAccount({ db }, id);
    await writeLog(db, { actor: me, action: 'bot_delete', targetType: 'user', target: id });
    res.status(204).end();
  });
  return router;
}

/** Held until the change is done, so a demotion at the same moment can't miss it. */
export async function stillAdmin(q: Parameters<typeof writeLog>[0], id: string): Promise<void> {
  if (!(await q.query(`select 1 from users where id = $1 and role = 'admin' and deleted_at is null for share`, [id])).rowCount) throw notFound();
}
