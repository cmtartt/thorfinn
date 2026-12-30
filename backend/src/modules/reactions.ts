import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db.ts';
import { reacted } from '../notify.ts';
import { idParam, notFound, parse, rateLimit, viewerOf, type Deps } from '../http.ts';
import { person, personColumns } from '../people.ts';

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

/** How many people are named under each reaction. The rest are "others". */
export const NAMES = 20;
/**
 * Who reacted to $2, as far as viewer $1 may know. Left out, and told only as "others": people on either side of a block,
 * and reactions from before names were shown. It never says why or how many, so a gap doesn't point to a block.
 */
const whoReacted = (type: 'post' | 'comment') => `
  select * from (
    select x.*, row_number() over (partition by x.reaction order by x.shown desc, x.created_at desc, x.id) as place from (
      select r.reaction, r.created_at, ${personColumns('u')}, r.named and passes_people_rules($1, r.user_id, false, p.group_id) as shown
      from ${type}_reactions r join users u on u.id = r.user_id
      ${type === 'post' ? 'join posts p on p.id = r.post_id' : 'join comments c on c.id = r.comment_id join posts p on p.id = c.post_id'}
      where r.${type}_id = $2 and r.reaction = any($3::text[]) and is_active(r.user_id)) x) y
  where place <= ${NAMES + 1} order by place`;

export function reactions({ db, pack }: Deps): Router {
  const router = Router();
  if (!pack.reactions.length) return router; // this site has none
  const input = z.strictObject({ reaction: z.enum(pack.reactions.map((r) => r.id)) });
  for (const type of ['post', 'comment'] as const) {
    if (type === 'comment' && !pack.settings.features.comments) continue;
    // Asked for one post or comment at a time, when someone points at its reactions. The limit slows down collecting them all.
    router.get(`/${type}s/:id/reactions`, async (req, res) => {
      const me = viewerOf(res).id;
      const id = await idParam(db, req, type);
      await rateLimit(db, `who-reacted:${me}`, 1000, 3600);
      if (!(await db.query(`select 1 where can_view_${type}($1, $2)`, [me, id])).rowCount) throw notFound();
      const { rows } = await db.query(whoReacted(type), [me, id, pack.reactions.map((r) => r.id)]);
      res.json({ items: pack.reactions.flatMap(({ id: reaction }) => {
        const all = rows.filter((r) => r.reaction === reaction);
        const people = all.filter((r) => r.shown).slice(0, NAMES).map((r) => person(r));
        return all.length ? [{ reaction, people, others: all.length > people.length }] : [];
      }) });
    });
    // Sets a reaction, or swaps the one that was there.
    router.put(`/${type}s/:id/reaction`, async (req, res) => {
      const me = viewerOf(res).id;
      const id = await idParam(db, req, type);
      const { reaction } = parse(input, req.body);
      await rateLimit(db, `react:${me}`, 600, 3600);
      await tx(db, async (q) => {
        const { rows } = await q.query<{ added: boolean }>(
          `insert into ${type}_reactions (${type}_id, user_id, reaction) select $2, $1, $3 where can_view_${type}($1, $2)
           on conflict (${type}_id, user_id) do update set reaction = excluded.reaction, named = true returning xmax = 0 as added`, [me, id, reaction]);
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
