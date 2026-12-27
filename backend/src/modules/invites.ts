import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { Queryable } from '../db.ts';
import { ApiError, idParam, notFound, page, PAGE_FETCH, readCursor, requireRole, viewerOf, type Deps } from '../http.ts';

const hash = (code: string) => createHash('sha256').update(code).digest();

/** Creates a single-use code. Only its hash is stored, so it can be shown just once. */
export async function createInvite(q: Queryable, createdBy: string | null, validDays: number) {
  const code = randomBytes(16).toString('base64url');
  const { rows } = await q.query<{ id: string; expires_at: Date }>(
    `insert into invites (code_hash, created_by, expires_at) values ($1, $2, now() + make_interval(days => $3))
     returning id, expires_at`,
    [hash(code), createdBy, validDays],
  );
  return { id: rows[0]!.id, code, expiresAt: rows[0]!.expires_at };
}

/** Locks a usable invite until the transaction ends, so two people can't both spend it. */
export async function holdInvite(q: Queryable, code: string): Promise<{ id: string; fromCommandLine: boolean }> {
  const { rows } = await q.query<{ id: string; created_by: string | null }>(
    `select id, created_by from invites
     where code_hash = $1 and used_at is null and revoked_at is null and expires_at > now() for update`,
    [hash(code)],
  );
  if (!rows[0]) throw new ApiError(403, 'invalid_invite');
  return { id: rows[0].id, fromCommandLine: rows[0].created_by === null };
}
export async function spendInvite(q: Queryable, id: string, userId: string): Promise<void> {
  const { rowCount } = await q.query(
    'update invites set used_by = $2, used_at = now() where id = $1 and used_at is null and revoked_at is null', [id, userId]);
  if (!rowCount) throw new ApiError(403, 'invalid_invite'); // a second line of defense behind the lock
}

export function invites({ db, pack }: Deps): Router {
  const router = Router();
  router.use('/invites', requireRole('moderator'));

  router.post('/invites', async (_req, res) => {
    res.status(201).json(await createInvite(db, viewerOf(res).id, pack.settings.inviteValidDays));
  });

  router.get('/invites', async (req, res) => {
    const cursor = readCursor(req);
    const { rows } = await db.query(
      `select id, expires_at, created_at::text as cursor_at, id as cursor_id,
              case when used_at is not null then 'used' when revoked_at is not null then 'revoked'
                   when expires_at <= now() then 'expired' else 'open' end as status
       from invites where (created_at, id) < ($1::timestamptz, $2::uuid)
       order by created_at desc, id desc limit $3`,
      [cursor.at, cursor.id, PAGE_FETCH],
    );
    res.json(page(rows, (r) => ({ id: r.id, status: r.status, expiresAt: r.expires_at })));
  });

  router.delete('/invites/:id', async (req, res) => {
    const { rowCount } = await db.query(
      'update invites set revoked_at = coalesce(revoked_at, now()) where id = $1 and used_at is null', [idParam(req)]);
    if (!rowCount) throw notFound();
    res.status(204).end();
  });
  return router;
}
