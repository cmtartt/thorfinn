import type { Queryable } from './db.ts';

export interface LogEntry {
  actor: string; action: string; targetType: 'user' | 'group' | 'post' | 'comment' | 'report' | 'flag'; target: string;
  reason?: string; group?: string | null;
}
/** Records a staff action. Call it in the same transaction as the action itself. */
export async function writeLog(q: Queryable, e: LogEntry): Promise<void> {
  await q.query(
    'insert into moderation_log (actor_id, action, target_type, target_id, reason, group_id) values ($1, $2, $3, $4, $5, $6)',
    [e.actor, e.action, e.targetType, e.target, e.reason ?? '', e.group ?? null]);
}
