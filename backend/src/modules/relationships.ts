import { Router, type Request, type Response } from 'express';
import type pg from 'pg';
import { lockPair, tx } from '../db.ts';
import { ApiError, idParam, notFound, page, PAGE_FETCH, rateLimit, readCursor, viewerOf, type Deps } from '../http.ts';
import { person, personColumns } from '../people.ts';

export function relationships({ db }: Deps): Router {
  const router = Router();

  /** Runs a change between the viewer and someone else, one at a time per pair. */
  const between = (work: (q: pg.PoolClient, me: string, them: string, res: Response) => Promise<unknown>) =>
    async (req: Request, res: Response) => {
      const me = viewerOf(res).id;
      const them = await idParam(db, req, 'user');
      if (me === them) throw new ApiError(400, 'cannot_target_self');
      const body = await tx(db, async (q) => {
        await lockPair(q, me, them);
        return work(q, me, them, res);
      });
      if (body === undefined) res.status(204).end();
      else res.json(body);
    };
  const mustSee = async (q: pg.PoolClient, me: string, them: string) => {
    const { rowCount } = await q.query('select 1 where can_view_profile($1, $2)', [me, them]);
    if (!rowCount) throw notFound();
  };
  const follow = (q: pg.PoolClient, a: string, b: string) =>
    q.query('insert into follows (follower_id, followed_id) values ($1, $2) on conflict do nothing', [a, b]);
  const unfollowBoth = (q: pg.PoolClient, a: string, b: string) =>
    q.query('delete from follows where (follower_id = $1 and followed_id = $2) or (follower_id = $2 and followed_id = $1)', [a, b]);

  // Follow
  router.put('/users/:id/follow', between(async (q, me, them) => {
    await mustSee(q, me, them);
    await follow(q, me, them);
  }));
  router.delete('/users/:id/follow', between(async (q, me, them) => {
    await q.query('delete from follows where follower_id = $1 and followed_id = $2', [me, them]);
  }));
  router.delete('/me/followers/:id', between(async (q, me, them) => {
    await q.query('delete from follows where follower_id = $2 and followed_id = $1', [me, them]);
  }));

  // Friends: PUT asks, or accepts a request that is already waiting.
  router.put('/users/:id/friend', async (_req, res, next) => {
    await rateLimit(db, `friend:${viewerOf(res).id}`, 60, 3600);
    next();
  }, between(async (q, me, them) => {
    await mustSee(q, me, them);
    const [low, high] = [me, them].sort();
    const { rows } = await q.query<{ status: string; requested_by: string }>(
      'select status, requested_by from friendships where user_low_id = $1 and user_high_id = $2', [low, high]);
    const existing = rows[0];
    if (!existing) {
      await q.query('insert into friendships (user_low_id, user_high_id, requested_by) values ($1, $2, $3)', [low, high, me]);
      return { friendship: 'request_sent' };
    }
    if (existing.status === 'pending' && existing.requested_by === me) return { friendship: 'request_sent' };
    if (existing.status === 'pending') {
      await q.query(`update friendships set status = 'accepted', accepted_at = now() where user_low_id = $1 and user_high_id = $2`, [low, high]);
      await follow(q, me, them);
      await follow(q, them, me);
    }
    return { friendship: 'friends' };
  }));
  // Cancel, decline or unfriend. Only ending a real friendship also ends the follows.
  router.delete('/users/:id/friend', between(async (q, me, them) => {
    const { rows } = await q.query<{ status: string }>(
      'delete from friendships where user_low_id = least($1::uuid, $2::uuid) and user_high_id = greatest($1::uuid, $2::uuid) returning status', [me, them]);
    if (rows[0]?.status === 'accepted') await unfollowBoth(q, me, them);
  }));

  // Block. Always answers 204, so it can't be used to test whether someone exists or has blocked you.
  router.put('/users/:id/block', between(async (q, me, them) => {
    const { rowCount } = await q.query(
      `insert into blocks (blocker_id, blocked_id) select $1, id from users where id = $2 and deleted_at is null
       on conflict (blocker_id, blocked_id) do update set created_at = blocks.created_at`, [me, them]);
    if (!rowCount) return;
    await q.query('delete from friendships where user_low_id = least($1::uuid, $2::uuid) and user_high_id = greatest($1::uuid, $2::uuid)', [me, them]);
    await unfollowBoth(q, me, them);
  }));
  router.delete('/users/:id/block', between(async (q, me, them) => {
    await q.query('delete from blocks where blocker_id = $1 and blocked_id = $2', [me, them]);
  }));

  // Mute
  router.put('/users/:id/mute', between(async (q, me, them) => {
    await mustSee(q, me, them);
    await q.query('insert into mutes (muter_id, muted_id) values ($1, $2) on conflict do nothing', [me, them]);
  }));
  router.delete('/users/:id/mute', between(async (q, me, them) => {
    await q.query('delete from mutes where muter_id = $1 and muted_id = $2', [me, them]);
  }));

  // Lists are only ever the viewer's own. There is deliberately no way to ask for anyone else's.
  const other = `case when r.user_low_id = $1 then r.user_high_id else r.user_low_id end`;
  const lists: Record<string, { from: string; who: string; where: string; extra?: string; showHidden?: boolean }> = {
    '/me/friends': { from: 'friendships', who: other, where: `$1 in (r.user_low_id, r.user_high_id) and r.status = 'accepted'` },
    '/me/friend-requests': {
      from: 'friendships', who: other, where: `$1 in (r.user_low_id, r.user_high_id) and r.status = 'pending'`,
      extra: `, case when r.requested_by = $1 then 'sent' else 'received' end as direction`,
    },
    '/me/following': { from: 'follows', who: 'r.followed_id', where: 'r.follower_id = $1' },
    '/me/followers': { from: 'follows', who: 'r.follower_id', where: 'r.followed_id = $1' },
    '/me/mutes': { from: 'mutes', who: 'r.muted_id', where: 'r.muter_id = $1' },
    // The one list that shows people the viewer can't otherwise see, so they can be unblocked.
    '/me/blocks': { from: 'blocks', who: 'r.blocked_id', where: 'r.blocker_id = $1', showHidden: true },
  };
  for (const [path, list] of Object.entries(lists)) {
    router.get(path, async (req, res) => {
      const cursor = readCursor(req);
      const { rows } = await db.query(
        `select ${personColumns('u')}, r.created_at::text as cursor_at, u.public_id as cursor_id ${list.extra ?? ''}
         from ${list.from} r join users u on u.id = ${list.who}
         where ${list.where} and ${list.showHidden ? 'u.deleted_at is null' : 'can_view_profile($1, u.id)'}
           and (r.created_at, u.public_id) < ($2::timestamptz, $3::text)
         order by r.created_at desc, u.public_id desc limit $4`, [viewerOf(res).id, cursor.at, cursor.id, PAGE_FETCH]);
      res.json(page(rows, (r) => ({ ...person(r), ...(r.direction ? { direction: r.direction } : {}) })));
    });
  }
  return router;
}
