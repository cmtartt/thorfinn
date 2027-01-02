// The automatic check of pictures. Each one gets a level for each concern in the pack, and the pack says from which
// level a moderator is asked to look and from which it is hidden until they have. It never removes anything.
import sharp from 'sharp';
import { rank, type Level, type PictureRules } from '../../packs/check.ts';
import { CannotAnswer, type Checker, type Outcome } from './check.ts';
import { tx, type Db } from './db.ts';
import { reported } from './notify.ts';
import type { Storage } from './storage.ts';

/** `saw` is one sentence for the moderators. */
export interface Found { id: string; level: Level; saw: string }
/** `child`: it may be child sexual abuse material. That goes outside the levels, and `found` is empty.
 * `marks`: what it said was there before judging, if the rules ask for that. It is only for tests, and never stored. */
export interface Look { child: boolean; why: string; found: Found[]; marks?: string }
export interface PictureChecker extends Pick<Checker, 'notPrivate'> {
  /** Throws CannotAnswer when the trouble may be this picture, and anything else for an outage. */
  look(picture: Buffer): Promise<Look>;
}
type Did = 'nothing' | 'queued' | 'hidden' | 'sealed';

/** What a result leads to, and the concern that weighs most. */
export function decide(rules: PictureRules, found: Found[]): { did: Exclude<Did, 'sealed'>; reason: string | null; saw: string } {
  const weighed = found.flatMap((f) => {
    const c = rules.concerns.find((x) => x.id === f.id);
    if (!c) return [];
    const weight = rank(f.level) >= rank(c.hideAt) ? 2 : rank(f.level) >= rank(c.queueAt) ? 1 : 0;
    return [{ weight, level: rank(f.level), reason: c.reason, saw: f.saw }];
  }).sort((a, b) => b.weight - a.weight || b.level - a.level);
  const top = weighed[0];
  if (!top?.weight) return { did: 'nothing', reason: null, saw: '' };
  return { did: top.weight === 2 ? 'hidden' : 'queued', reason: top.reason, saw: top.saw };
}

/** A plain picture that nothing could object to. If even this fails, the trouble isn't the member's picture. */
let plain: Promise<Buffer> | undefined;
const harmless = () => (plain ??= sharp({ create: { width: 256, height: 256, channels: 3, background: 'gray' } }).webp().toBuffer());

/** Works through the pictures every member can see that haven't been checked, oldest first. On any trouble it stops and leaves the rest waiting. */
export async function runPictureChecks(db: Db, storage: Storage, checker: PictureChecker, rules: PictureRules, options: { fallbackReason: string; stopping?: () => boolean }): Promise<Outcome> {
  const out: Outcome = { checked: 0, flagged: 0, stopped: null };
  let privateUntil = 0;
  const ready = `from pictures_to_check p left join picture_checks c on c.media_id = p.id where c.next_try_at is null or c.next_try_at <= now()`;
  while (!options.stopping?.()) {
    if (!(await db.query(`select 1 ${ready} limit 1`)).rowCount) return out;
    const { rows: [day] } = await db.query<{ n: number }>(`select count(*)::int as n from picture_checks where checked_at > now() - interval '1 day'`);
    if (day!.n >= rules.dailyLimit) { out.stopped = { kind: 'limit', why: `reached the limit of ${rules.dailyLimit} pictures a day` }; return out; }
    try {
      if (Date.now() >= privateUntil) {
        const problem = await checker.notPrivate();
        if (problem) { out.stopped = { kind: 'private', why: problem }; return out; }
        privateUntil = Date.now() + 60_000;
      }
    } catch (error) { out.stopped = { kind: 'outage', why: String(error) }; return out; }

    // Taking one puts it aside for five minutes, so two servers never check the same picture at once.
    const { rows: [item] } = await db.query<{ media_id: string }>(
      `insert into picture_checks (media_id, next_try_at) select p.id, now() + interval '5 minutes' ${ready} order by p.created_at limit 1
       on conflict (media_id) do update set next_try_at = excluded.next_try_at where picture_checks.state = 'waiting' and picture_checks.next_try_at <= now()
       returning media_id`);
    if (!item) continue; // another server took it first
    const id = item.media_id;
    let look: Look | null; let unclear = false;
    try {
      const file = await storage.get(id);
      look = file && await checker.look(file).catch(async (error: unknown): Promise<Look> => {
        if (!(error instanceof CannotAnswer)) throw error;
        await checker.look(await harmless()); // is it this picture, or everything?
        // The service refuses what it suspects of being child sexual abuse material, and doesn't say so. Assume the worst.
        if (error.refused) return { child: true, why: '', found: [] };
        unclear = true;
        return { child: false, why: '', found: [] };
      });
    } catch (error) {
      await db.query(`update picture_checks set next_try_at = now() where media_id = $1 and state = 'waiting'`, [id]);
      out.stopped = { kind: 'outage', why: String(error) };
      return out;
    }
    const result: { did: Did; reason: string | null; saw: string } = !look ? { did: 'nothing', reason: null, saw: '' }
      : look.child ? { did: 'sealed', reason: options.fallbackReason, saw: look.why }
      : unclear ? { did: 'hidden', reason: options.fallbackReason, saw: '' } : decide(rules, look.found);
    if (await record(db, id, look?.found ?? [], result)) {
      out.checked++;
      if (result.did !== 'nothing') out.flagged++;
    }
  }
  return out;
}

async function record(db: Db, id: string, found: Found[], { did, reason, saw }: { did: Did; reason: string | null; saw: string }): Promise<boolean> {
  return tx(db, async (q) => {
    // The same order as putting a picture in place, so the two can't hold each other up: whose it is first, then the picture.
    await q.query(`select 1 from users where id = (select owner_id from media where id = $1 and purpose <> 'group_banner') for update`, [id]);
    await q.query('select 1 from groups where banner_id = $1 for update', [id]);
    const { rows: [m] } = await q.query<{ gone: boolean; about: string | null; owner: string; snapshot: unknown }>(
      `select m.deleted_at is not null as gone, m.owner_id as owner,
              case when g.id is null then m.owner_id else (select user_id from group_members where group_id = g.id and role = 'owner') end as about,
              case when g.id is null then jsonb_build_object('pictureId', m.public_id, 'purpose', m.purpose, 'handle', u.handle, 'displayName', u.display_name)
                else jsonb_build_object('pictureId', m.public_id, 'purpose', m.purpose, 'name', g.name, 'groupId', g.public_id) end as snapshot
       from media m join users u on u.id = m.owner_id left join groups g on g.banner_id = m.id where m.id = $1 for update of m`, [id]);
    if (!m) return false;
    // Replaced while it was being looked at: nothing left to decide. Unless it may be evidence, which is kept regardless.
    if (m.gone && did !== 'sealed') { await q.query('delete from picture_checks where media_id = $1', [id]); return false; }
    const done = await q.query(`update picture_checks set state = 'done', checked_at = now(), found = $2, did = $3 where media_id = $1 and state = 'waiting'`, [id, JSON.stringify(found), did]);
    if (!done.rowCount) return false;
    if (did === 'nothing') return true;
    if (did !== 'queued') await q.query('update media set held = $2 where id = $1', [id, did]);
    const sealed = did === 'sealed';
    const about = sealed ? m.owner : m.about; // evidence is about whoever uploaded it
    await q.query(
      `insert into reports (reporter_id, target_type, target_id, about_user_id, reason, note, snapshot, admins_only) values (null, 'picture', $1, $2, $3, $4, $5, $6)`,
      [id, about, reason, saw, m.snapshot, sealed]);
    await reported(q, about, null, sealed);
    return true;
  });
}

/** Text and pictures side by side, so a flood of one never holds up the other. */
export async function bothChecks(text: Promise<Outcome>, pictures: Promise<Outcome>): Promise<Outcome> {
  const [a, b] = await Promise.all([text, pictures]);
  return { checked: a.checked + b.checked, flagged: a.flagged + b.flagged, stopped: a.stopped ?? b.stopped };
}
