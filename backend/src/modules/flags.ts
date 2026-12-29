import { Router } from 'express';
import { z } from 'zod';
import { tx, type Queryable } from '../db.ts';
import { notFound, parse, requireRole, viewerOf, type Deps } from '../http.ts';
import { writeLog } from '../modlog.ts';
import { stillAdmin } from './bots.ts';

/** Every flag is off until an admin turns it on. */
export async function flagIsOn(q: Queryable, name: string): Promise<boolean> {
  return Boolean((await q.query('select 1 from flags where name = $1 and is_on', [name])).rowCount);
}

/** Parts of the site that admins switch on and off without shipping a new version. The pack lists them. */
export function flags({ db, pack }: Deps): Router {
  const router = Router();
  router.use('/admin/flags', requireRole('admin'));

  router.get('/admin/flags', async (_req, res) => {
    const { rows } = await db.query<{ name: string }>('select name from flags where is_on');
    const on = new Set(rows.map((r) => r.name));
    res.json({ items: pack.flags.map((f) => ({ id: f.id, on: on.has(f.id) })), next: null });
  });

  const input = z.strictObject({ on: z.boolean() });
  router.put('/admin/flags/:id', async (req, res) => {
    const me = viewerOf(res).id;
    const flag = pack.flags.find((f) => f.id === req.params.id);
    if (!flag) throw notFound();
    const { on } = parse(input, req.body);
    await tx(db, async (q) => {
      await stillAdmin(q, me);
      await q.query('insert into flags (name, is_on) values ($1, false) on conflict (name) do nothing', [flag.id]);
      const { rows } = await q.query<{ id: string }>('update flags set is_on = $2 where name = $1 and is_on <> $2 returning id', [flag.id, on]);
      if (rows[0]) await writeLog(q, { actor: me, action: on ? 'flag_on' : 'flag_off', targetType: 'flag', target: rows[0].id, reason: flag.label });
    });
    res.status(204).end();
  });
  return router;
}
