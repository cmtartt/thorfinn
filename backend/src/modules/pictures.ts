// What staff can do about a single picture: see what the automatic check made of it, take it down, or keep it as evidence.
import { Router } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { loadCheck } from '../../../packs/check.ts';
import { tx } from '../db.ts';
import { ApiError, brokenRule, idParam, notFound, parse, requireRole, viewerOf, type Deps } from '../http.ts';
import { writeLog } from '../modlog.ts';
import { removed, reportsClosed } from '../notify.ts';
import type { Found } from '../picture-check.ts';
import { stillAdmin } from './bots.ts';
import { AVATAR, BANNER, CAN_OPEN, GROUP_BANNER, place, type Place } from './media.ts';
import { authorize, banFromSite } from './moderation.ts';

/** Whether picture `m` is still on someone's profile or on a group, shown or hidden. */
export const IN_PLACE = `(m.deleted_at is null and (exists (select 1 from users u where u.id = m.owner_id and u.deleted_at is null and m.id in (u.avatar_id, u.banner_id))
  or exists (select 1 from groups g where g.banner_id = m.id and g.deleted_at is null)))`;

const places: Record<string, { where: Place; what: 'avatar' | 'banner' | 'group_banner' }> = {
  avatar: { where: AVATAR, what: 'avatar' }, user_banner: { where: BANNER, what: 'banner' }, group_banner: { where: GROUP_BANNER, what: 'group_banner' },
};
/** Takes a picture down, if it is still up. Returns whether it was. */
async function takeDown(q: pg.PoolClient, id: string, by: string, rule: string | undefined, reason: string): Promise<boolean> {
  const { rows: [m] } = await q.query<{ purpose: string; holder: string | null }>(
    `select m.purpose, case when m.purpose = 'group_banner' then (select id from groups where banner_id = m.id) else m.owner_id end as holder from media m where m.id = $1 and ${IN_PLACE}`, [id]);
  const p = m && places[m.purpose];
  if (!m?.holder || !p) return false;
  const { table, column } = p.where;
  // Checked again under the lock, so a newer picture is never taken down in its place.
  if (!(await q.query(`select 1 from ${table} where id = $1 and ${column} = $2 for update`, [m.holder, id])).rowCount) return false;
  await place(q, p.where, m.holder, null);
  const group = table === 'groups' ? m.holder : null;
  await writeLog(q, { actor: by, action: `${p.what}_remove`, targetType: group ? 'group' : 'user', target: m.holder, reason, group });
  await removed(q, { type: p.what, id: m.holder, by, rule });
  return true;
}

/**
 * Closing the report about a picture settles the picture too. "No action" puts a hidden one back. "Action taken" on one
 * that is still hidden would leave it that way for good, so it has to be taken down first. A suspicion is different:
 * nobody has seen the picture, so it never comes back, and acting on it means preserving it.
 */
export async function settle(q: pg.PoolClient, id: string, suspected: boolean, status: 'actioned' | 'dismissed', by: string): Promise<void> {
  if (suspected) {
    if (status === 'actioned') throw new ApiError(409, 'preserve_first');
    if (!(await takeDown(q, id, by, undefined, ''))) await q.query('update media set deleted_at = coalesce(deleted_at, now()) where id = $1', [id]);
  } else if (status === 'dismissed') {
    await q.query(`update media set held = null where id = $1 and held = 'hidden'`, [id]);
  } else if ((await q.query(`select 1 from media m where m.id = $1 and m.held = 'hidden' and ${IN_PLACE}`, [id])).rowCount) {
    throw new ApiError(409, 'picture_undecided');
  }
}

export function pictures({ db, pack }: Deps): Router {
  const router = Router();
  const { concerns } = loadCheck().pictures;
  router.use('/mod', requireRole('moderator'));
  router.use('/admin', requireRole('admin'));
  /** Nobody handles, or is shown, what is about themselves. */
  const open = `${CAN_OPEN} and m.owner_id <> $1`;

  router.get('/mod/pictures/:id', async (req, res) => {
    const { rows: [m] } = await db.query(
      `select c.state, c.checked_at, c.found, c.did, c.wrong_at is not null as wrong, coalesce(m.held = 'hidden', false) as hidden from media m left join picture_checks c on c.media_id = m.id
       where m.id = $2 and ${open}`, [viewerOf(res).id, await idParam(db, req, 'media'), true]);
    if (!m) throw notFound();
    const found = new Map(((m.found ?? []) as Found[]).map((f) => [f.id, f]));
    res.json({
      hidden: m.hidden,
      // Null: it hasn't been looked at. An empty list: the check couldn't make sense of it.
      check: m.state !== 'done' ? null : {
        at: m.checked_at, did: m.did, wrong: m.wrong,
        concerns: concerns.flatMap((c) => { const f = found.get(c.id); return f ? [{ id: c.id, label: c.label, level: f.level, saw: f.saw }] : []; }),
      },
    });
  });

  // For tuning the levels. It changes nothing about the picture.
  router.put('/mod/pictures/:id/wrong', async (req, res) => {
    const { wrong } = parse(z.strictObject({ wrong: z.boolean() }), req.body);
    const { rowCount } = await db.query(
      `update picture_checks c set wrong_by = case when $4 then $1::uuid end, wrong_at = case when $4 then now() end from media m
       where m.id = c.media_id and c.state = 'done' and m.id = $2 and ${open}`, [viewerOf(res).id, await idParam(db, req, 'media'), true, wrong]);
    if (!rowCount) throw notFound();
    res.status(204).end();
  });

  router.post('/mod/pictures/:id/remove', async (req, res) => {
    const input = parse(z.strictObject({ reason: z.string().trim().min(1).max(1000), rule: brokenRule(pack) }), req.body);
    const { id: me, role } = viewerOf(res);
    const id = await idParam(db, req, 'media');
    await tx(db, async (q) => {
      const { rows: [m] } = await q.query<{ role: string }>(
        `select coalesce(case when m.purpose = 'group_banner' then (select u.role from groups g join group_members x on x.group_id = g.id and x.role = 'owner' join users u on u.id = x.user_id where g.banner_id = m.id)
                  else (select role from users where id = m.owner_id) end, 'member') as role from media m where m.id = $2 and ${open}`, [me, id, true]);
      if (!m) throw notFound();
      if (m.role !== 'member' && role !== 'admin') throw new ApiError(403, 'admins_only');
      if (!(await takeDown(q, id, me, input.rule, input.reason))) throw notFound();
    });
    res.status(204).end();
  });

  /**
   * For child sexual abuse material. Hides the picture from everyone, locks the account of whoever uploaded it, and stops
   * everything of theirs from being erased. It doesn't send a report to anyone: an admin does that.
   */
  router.post('/admin/pictures/:id/preserve', async (req, res) => {
    // Shown to the person when they next sign in, so it comes from the app's own wording.
    const { reason } = parse(z.strictObject({ reason: z.string().trim().min(1).max(1000) }), req.body);
    const me = viewerOf(res).id;
    const id = await idParam(db, req, 'media');
    await tx(db, async (q) => {
      const { rows: [m] } = await q.query<{ owner_id: string; deleted: boolean }>(
        `select m.owner_id, u.deleted_at is not null as deleted from media m join users u on u.id = m.owner_id where m.id = $2 and m.owner_id <> $1
           and (${CAN_OPEN} or (m.held = 'sealed' and exists (select 1 from reports r where r.target_type = 'picture' and r.target_id = m.id)))`, [me, id, true]);
      if (!m) throw notFound();
      if (!m.deleted) {
        await authorize(q, me, m.owner_id);
        await banFromSite(q, me, m.owner_id, reason);
      }
      await stillAdmin(q, me);
      // Held before anything else is touched, so tonight's clean-up can't get in between.
      const { rowCount } = await q.query('update users set preserved_at = coalesce(preserved_at, now()) where id = $1 and purged_at is null', [m.owner_id]);
      if (!rowCount) throw notFound();
      await q.query('update users set avatar_id = nullif(avatar_id, $2), banner_id = nullif(banner_id, $2) where id = $1', [m.owner_id, id]);
      await q.query('update groups set banner_id = null where banner_id = $1', [id]);
      await q.query(`update media set held = 'sealed', preserved_at = coalesce(preserved_at, now()) where id = $1`, [id]);
      const closed = await q.query<{ id: string }>(
        `update reports set status = 'actioned', handled_by = $2, handled_at = now() where target_type = 'picture' and target_id = $1 and status = 'open' returning id`, [id, me]);
      await reportsClosed(q, closed.rows.map((r) => r.id), me);
      await writeLog(q, { actor: me, action: 'preserve', targetType: 'user', target: m.owner_id });
    });
    res.status(204).end();
  });
  return router;
}
