import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db.ts';
import { reacted } from '../notify.ts';
import { idParam, notFound, parse, rateLimit, viewerOf, type Deps } from '../http.ts';

/**
 * How many of each reaction post `p` or comment `c` has, and which is viewer $1's own.
 * Banned and deleted people don't count. Blocks deliberately change nothing: if they did, blocking someone and
 * watching the number would show whether they had reacted.
 */
export const reactionColumns = (type: 'post' | 'comment', item: string) => `
  (select coalesce(jsonb_object_agg(x.reaction, x.n), '{}') from (
     select r.reaction, count(*)::int as n from ${type}_reactions r where r.${type}_id = ${item}.id and is_active(r.user_id) group by r.reaction) x) as reactions,
  (select r.reaction from ${type}_reactions r where r.${type}_id = ${item}.id and r.user_id = $1) as your_reaction`;
export const shapeReactions = (row: Record<string, unknown>) => ({ reactions: row.reactions, yourReaction: row.your_reaction ?? null });

/** There is deliberately no way to ask who reacted. */
export function reactions({ db, pack }: Deps): Router {
  const router = Router();
  if (!pack.reactions.length) return router; // this site has none
  const input = z.strictObject({ reaction: z.enum(pack.reactions.map((r) => r.id)) });
  for (const type of ['post', 'comment'] as const) {
    if (type === 'comment' && !pack.settings.features.comments) continue;
    // Sets a reaction, or swaps the one that was there.
    router.put(`/${type}s/:id/reaction`, async (req, res) => {
      const me = viewerOf(res).id;
      const id = await idParam(db, req, type);
      const { reaction } = parse(input, req.body);
      await rateLimit(db, `react:${me}`, 600, 3600);
      await tx(db, async (q) => {
        const { rows } = await q.query<{ added: boolean }>(
          `insert into ${type}_reactions (${type}_id, user_id, reaction) select $2, $1, $3 where can_view_${type}($1, $2)
           on conflict (${type}_id, user_id) do update set reaction = excluded.reaction returning xmax = 0 as added`, [me, id, reaction]);
        if (!rows[0]) throw notFound();
        if (rows[0].added) await reacted(q, type, id, me);
      });
      res.status(204).end();
    });
    // Always possible, even after losing sight of the thing itself.
    router.delete(`/${type}s/:id/reaction`, async (req, res) => {
      await db.query(`delete from ${type}_reactions where ${type}_id = $1 and user_id = $2`, [await idParam(db, req, type), viewerOf(res).id]);
      res.status(204).end();
    });
  }
  return router;
}
