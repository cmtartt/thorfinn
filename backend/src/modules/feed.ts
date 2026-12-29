import { Router } from 'express';
import { z } from 'zod';
import { ApiError, page, PAGE_FETCH, parse, rateLimit, readCursor, viewerOf, type Deps } from '../http.ts';
import { POST_COLUMNS, POST_HIDDEN, POST_JOINS, shapePost } from './posts.ts';

/**
 * How much of the firehose one person can read, to slow down copying the whole site. Going further back is what
 * a copier needs, so that is limited hardest. Opening or refreshing the newest page has its own, looser limit.
 */
export const FIREHOSE = { newest: { hour: 240 }, older: { hour: 60, day: 240 } };

/**
 * The main page, newest first and never reordered. Two views:
 * following: your own posts and those of people you follow. Group posts stay on their group's page.
 * firehose:  every post you may see, your groups' included.
 * Both leave out anyone you've muted or blocked.
 */
export function feed({ db }: Deps): Router {
  const router = Router();
  const only = {
    following: `and p.audience <> 'group' and (p.author_id = $1 or p.author_id in (select followed_id from follows where follower_id = $1))`,
    // Group staff can see posts by people they've blocked on the group's own page. Not here.
    firehose: 'and not is_blocked_pair($1, p.author_id)',
  };

  router.get('/feed', async (req, res) => {
    const me = viewerOf(res).id;
    const view = parse(z.enum(['following', 'firehose']).default('following'), req.query.view);
    const cursor = readCursor(req);
    if (view === 'firehose') {
      const slow = async (key: string, max: number, seconds: number) => {
        await rateLimit(db, `${key}:${me}`, max, seconds).catch((e: unknown) => { throw e instanceof ApiError ? new ApiError(429, 'firehose_limit') : e; });
      };
      if (req.query.cursor === undefined) await slow('firehose-newest', FIREHOSE.newest.hour, 3600);
      else { await slow('firehose-hour', FIREHOSE.older.hour, 3600); await slow('firehose-day', FIREHOSE.older.day, 86_400); }
    }
    const { rows } = await db.query(
      `select ${POST_COLUMNS}, p.created_at::text as cursor_at, p.public_id as cursor_id from posts p ${POST_JOINS}
       where p.deleted_at is null and p.removed_at is null and (p.created_at, p.public_id) < ($2::timestamptz, $3::text) ${only[view]}
         and not exists (select 1 from mutes where muter_id = $1 and muted_id = p.author_id)
         and can_view_item($1, p.author_id, ${POST_HIDDEN}, p.audience, p.group_id)
       order by p.created_at desc, p.public_id desc limit $4`, [me, cursor.at, cursor.id, PAGE_FETCH]);
    res.json(page(rows, shapePost));
  });
  return router;
}
