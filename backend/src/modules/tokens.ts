import { createHash, randomBytes } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { tokenMayUse, TOKEN_DAYS, TOKEN_LIFETIMES, TOKEN_PER_MINUTE, TOKEN_PREFIX } from '../../../packs/api.ts';
import { bearer } from '../auth.ts';
import { tx, type Queryable } from '../db.ts';
import { ApiError, idParam, internalId, notFound, parse, publicId, rateLimit, requireRole, viewerOf, type Deps } from '../http.ts';

const hash = (token: string) => createHash('sha256').update(token).digest();

/**
 * Lets a program in with an API token, as the admin who made it or as their bot. Only what packs/api.ts lists is open to one,
 * so anything new is closed until someone adds it there. Everything else about the request goes the usual way:
 * the same ban check, the same visibility rules.
 */
export const apiToken = ({ db }: Deps): RequestHandler => async (req, res, next) => {
  const token = bearer(req);
  if (!token?.startsWith(TOKEN_PREFIX)) return next();
  const { rows } = await db.query<{ id: string; can_write: boolean; auth_provider_id: string }>(
    `select t.id, t.can_write, u.auth_provider_id from api_tokens t join users u on u.id = t.user_id
     join users a on a.id = coalesce(u.bot_owner_id, u.id) -- a bot is only as welcome as the admin responsible for it
     where t.token_hash = $1 and t.expires_at > now() and a.role = 'admin' and a.deleted_at is null and u.deleted_at is null
       and (u.bot_owner_id is null or is_active(a.id))`, [hash(token)]);
  const found = rows[0];
  if (!found) throw new ApiError(401, 'invalid_token');
  await rateLimit(db, `token:${found.id}`, TOKEN_PER_MINUTE, 60);
  if (!tokenMayUse(req.method, req.path)) throw new ApiError(403, 'not_for_tokens');
  if (req.method !== 'GET' && !found.can_write) throw new ApiError(403, 'token_read_only');
  // Once a minute is close enough, and saves a write on every request.
  await db.query(`update api_tokens set last_used_at = now() where id = $1 and (last_used_at is null or last_used_at < now() - interval '1 minute')`, [found.id]);
  res.locals.providerId = found.auth_provider_id;
  res.locals.viaToken = true;
  next();
};

/** Ends every token of someone, and of the bots they are responsible for. */
export const dropTokens = (q: Queryable, user: string) =>
  q.query('delete from api_tokens where user_id = $1 or user_id in (select id from users where bot_owner_id = $1)', [user]);

/** Making and cancelling them. Admins only, each their own and their bots', and never with a token. */
export function tokens({ db }: Deps): Router {
  const router = Router();
  router.use('/admin/tokens', requireRole('admin'));
  const shape = (t: Record<string, unknown>) => ({
    id: t.public_id, name: t.name, access: t.can_write ? 'write' : 'read', createdAt: t.created_at, expiresAt: t.expires_at, lastUsedAt: t.last_used_at, expired: t.expired,
    bot: t.bot_handle ? { id: t.bot_id, handle: t.bot_handle } : null, // null: it acts as the admin
  });
  const COLUMNS = `t.public_id, t.name, t.can_write, t.created_at, t.expires_at, t.last_used_at, t.expires_at <= now() as expired,
    case when u.bot_owner_id is not null then u.public_id end as bot_id, case when u.bot_owner_id is not null then u.handle end as bot_handle`;

  router.get('/admin/tokens', async (_req, res) => {
    const { rows } = await db.query(`select ${COLUMNS} from api_tokens t join users u on u.id = t.user_id where $1 in (u.id, u.bot_owner_id) order by t.created_at desc`, [viewerOf(res).id]);
    res.json({ items: rows.map(shape), next: null });
  });

  const input = z.strictObject({
    name: z.string().trim().min(1).max(60), access: z.enum(['read', 'write']).default('read'),
    days: z.literal(TOKEN_LIFETIMES).default(TOKEN_DAYS), botId: publicId.optional(),
  });
  router.post('/admin/tokens', async (req, res) => {
    const me = viewerOf(res).id;
    const { name, access, days, botId } = parse(input, req.body);
    await rateLimit(db, `new-token:${me}`, 20, 86_400);
    const token = TOKEN_PREFIX + randomBytes(32).toString('base64url');
    const made = await tx(db, async (q) => {
      // Held until this is done, so a demotion at the same moment can't miss the new token.
      if (!(await q.query(`select 1 from users where id = $1 and role = 'admin' and deleted_at is null for share`, [me])).rowCount) throw notFound();
      const owner = botId ? await internalId(q, 'user', botId) : me;
      if (botId && !(await q.query('select 1 from users where id = $1 and bot_owner_id = $2 and is_active(id) for share', [owner, me])).rowCount) throw notFound();
      const { rows } = await q.query(
        `with t as (insert into api_tokens (user_id, name, token_hash, can_write, expires_at) values ($1, $2, $3, $4, now() + make_interval(days => $5)) returning *)
         select ${COLUMNS} from t join users u on u.id = t.user_id`,
        [owner, name, hash(token), access === 'write', days]);
      return rows[0];
    });
    res.status(201).json({ ...shape(made), token });
  });

  router.delete('/admin/tokens/:id', async (req, res) => {
    const { rowCount } = await db.query('delete from api_tokens where id = $1 and user_id in (select id from users where $2 in (id, bot_owner_id))', [await idParam(db, req, 'token'), viewerOf(res).id]);
    if (!rowCount) throw notFound();
    res.status(204).end();
  });
  return router;
}
