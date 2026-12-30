// The automatic check. It only ever answers "should a person look at this?", and a yes becomes a report.
import { reported } from './notify.ts';
import { tx, type Db } from './db.ts';

export interface Flag { reason: string; why: string }
export interface Checker {
  /** Why it isn't safe to send anything right now, or null when it is. */
  notPrivate(): Promise<string | null>;
  /** A flag, or null for nothing to see. Throws CannotAnswer when the trouble may be this text, and anything else for an outage. */
  judge(text: string): Promise<Flag | null>;
}
export class CannotAnswer extends Error {
  /** The service wouldn't take it at all, rather than failing to make sense of it. */
  readonly refused: boolean;
  constructor(message: string, refused = false) { super(message); this.refused = refused; }
}

export interface Outcome { checked: number; flagged: number; stopped: null | { kind: 'private' | 'limit' | 'outage'; why: string } }

// Only what every member can already see, checked again right before sending. Friends-only and group posts never match.
const readable = {
  post: `select p.author_id as about, p.body, p.link_url, jsonb_build_object('body', p.body, 'linkUrl', p.link_url, 'audience', p.audience, 'groupId', public_id_of('group', p.group_id)) as snapshot
         from posts p where p.id = $1 and p.audience = 'everyone' and p.deleted_at is null and p.removed_at is null and is_active(p.author_id)`,
  comment: `select c.author_id as about, c.body, null as link_url, jsonb_build_object('body', c.body, 'postId', public_id_of('post', c.post_id)) as snapshot
            from comments c join posts p on p.id = c.post_id where c.id = $1 and p.audience = 'everyone' and c.deleted_at is null and c.removed_at is null
              and p.deleted_at is null and p.removed_at is null and is_active(c.author_id)`,
};
type Kind = keyof typeof readable;

/** Works through what's waiting, oldest first. On any trouble it stops and leaves the rest waiting. */
export async function runChecks(db: Db, checker: Checker, options: { dailyLimit: number; fallbackReason: string; stopping?: () => boolean }): Promise<Outcome> {
  const out: Outcome = { checked: 0, flagged: 0, stopped: null };
  let privateUntil = 0;
  while (!options.stopping?.()) {
    const waiting = await db.query(`select 1 from checks where state = 'waiting' and next_try_at <= now() limit 1`);
    if (!waiting.rowCount) return out;
    const { rows: [day] } = await db.query<{ n: number }>(`select count(*)::int as n from checks where checked_at > now() - interval '1 day'`);
    if (day!.n >= options.dailyLimit) { out.stopped = { kind: 'limit', why: `reached the limit of ${options.dailyLimit} checks a day` }; return out; }
    try {
      if (Date.now() >= privateUntil) {
        const problem = await checker.notPrivate();
        if (problem) { out.stopped = { kind: 'private', why: problem }; return out; }
        privateUntil = Date.now() + 60_000;
      }
    } catch (error) { out.stopped = { kind: 'outage', why: String(error) }; return out; }

    // Taking one hides it for five minutes, so two servers never check the same post at once.
    const { rows: [item] } = await db.query<{ target_type: Kind; target_id: string }>(
      `update checks set next_try_at = now() + interval '5 minutes' where (target_type, target_id) = (
         select target_type, target_id from checks where state = 'waiting' and next_try_at <= now() order by created_at limit 1 for update skip locked)
       returning target_type, target_id`);
    if (!item) return out;
    const key = [item.target_type, item.target_id];
    const { rows: [found] } = await db.query<{ about: string; body: string; link_url: string | null; snapshot: unknown }>(readable[item.target_type], [item.target_id]);
    if (!found) { await db.query('delete from checks where target_type = $1 and target_id = $2', key); continue; } // deleted, or no longer public

    let flag: Flag | null;
    try {
      flag = await checker.judge([found.body, found.link_url].filter(Boolean).join('\n')).catch(async (error: unknown) => {
        if (!(error instanceof CannotAnswer)) throw error;
        // Is it this text, or everything? If a harmless line works, a person should read this one instead.
        await checker.judge('Good morning, everyone.');
        return { reason: options.fallbackReason, why: '' };
      });
    } catch (error) {
      await db.query(`update checks set next_try_at = now() where target_type = $1 and target_id = $2 and state = 'waiting'`, key);
      out.stopped = { kind: 'outage', why: String(error) };
      return out;
    }
    await tx(db, async (q) => {
      const done = await q.query(`update checks set state = $3, checked_at = now() where target_type = $1 and target_id = $2 and state = 'waiting'`, [...key, flag ? 'flagged' : 'clear']);
      if (!done.rowCount || !flag) return;
      await q.query(
        `insert into reports (reporter_id, target_type, target_id, about_user_id, reason, note, snapshot) values (null, $1, $2, $3, $4, $5, $6)`,
        [...key, found.about, flag.reason, flag.why, found.snapshot]);
      await reported(q, found.about, null);
    });
    out.checked++;
    if (flag) out.flagged++;
  }
  return out;
}

/** Keeps checking in the background. `alert` is told once per problem: at once if it's about privacy or the limit, after 15 minutes for an outage. */
export function startChecks(run: (stopping: () => boolean) => Promise<Outcome>, alert: (why: string) => Promise<void>): () => Promise<void> {
  let stopped = false;
  let wake = () => {};
  let since = 0;
  let told = false;
  const loop = (async () => {
    while (!stopped) {
      const { stopped: problem } = await run(() => stopped).catch((error: unknown): Outcome => ({ checked: 0, flagged: 0, stopped: { kind: 'outage', why: String(error) } }));
      if (!problem) { since = 0; told = false; }
      else {
        since ||= Date.now();
        if (!told && (problem.kind !== 'outage' || Date.now() - since > 15 * 60_000)) {
          told = true;
          console.error('automatic check stopped:', problem.why);
          await alert(problem.why).catch((error: unknown) => console.error('could not send an alert', error));
        }
      }
      if (!stopped) await new Promise<void>((done) => { const timer = setTimeout(done, problem ? 60_000 : 5_000); wake = () => { clearTimeout(timer); done(); }; });
    }
  })();
  return () => { stopped = true; wake(); return loop; };
}
