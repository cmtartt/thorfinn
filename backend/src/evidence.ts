// Accounts kept as evidence, for the person who runs the site. Used from the command line only.
import { tx, type Db } from './db.ts';

/** What a report to the authorities asks for: whose it is, which file, and since when. `file` is its name in storage. */
export async function listHolds(db: Db) {
  const { rows } = await db.query<{ handle: string; sign_in: string; since: Date; deleted: boolean; pictures: { file: string; uploaded: string }[] }>(
    `select u.handle, u.auth_provider_id as sign_in, u.preserved_at as since, u.deleted_at is not null as deleted,
            coalesce((select jsonb_agg(jsonb_build_object('file', m.id, 'uploaded', m.created_at) order by m.created_at) from media m where m.owner_id = u.id and m.preserved_at is not null), '[]') as pictures
     from users u where u.preserved_at is not null order by u.preserved_at`);
  return rows;
}

/** Ends the hold. The picture never comes back: it and anything else already deleted go in the next clean-up. The ban stays until someone lifts it. */
export async function releaseHold(db: Db, handle: string): Promise<boolean> {
  return tx(db, async (q) => {
    const { rows: [u] } = await q.query<{ id: string }>('update users set preserved_at = null where lower(handle) = lower($1) and preserved_at is not null returning id', [handle]);
    if (!u) return false;
    await q.query('update media set preserved_at = null, deleted_at = coalesce(deleted_at, now()) where owner_id = $1 and preserved_at is not null', [u.id]);
    return true;
  });
}
