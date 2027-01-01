import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { SitePack } from '../../packs/index.ts';
import type { IdentityProvider } from './auth.ts';
import type { Db, Queryable } from './db.ts';
import type { Storage } from './storage.ts';

export type Role = 'member' | 'moderator' | 'admin';
/** `viaToken`: this is a program using an API token, whose `role` is always member, so staff tools stay shut. */
export interface Viewer { id: string; role: Role; viaToken: boolean }
export interface Deps { db: Db; pack: SitePack; identity: IdentityProvider; storage: Storage; checking?: boolean }

/** Errors carry a code, never a sentence. The app turns codes into the site's own wording. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  constructor(status: number, code: string, details: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** One answer for "missing" and "hidden", so nobody can tell which it was. */
export const notFound = () => new ApiError(404, 'not_found');

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new ApiError(400, 'invalid_input', {
    fields: result.error.issues.map((i) => ({ path: i.path.join('.'), problem: i.code })),
  });
}

/** Which rule something broke, from the site's own list. Left out, the person is told only that it was removed. */
export const brokenRule = (pack: SitePack) => z.enum(pack.content.reportReasons.map((r) => r.id)).optional();

// People see short random IDs. The UUIDs behind them never leave the server. -----------------

export const publicId = z.string().regex(/^[0-9A-Za-z]{11}$/);
const tables = { user: 'users', group: 'groups', post: 'posts', comment: 'comments', media: 'media', report: 'reports', invite: 'invites', token: 'api_tokens', message: 'messages' } as const;
export type IdKind = keyof typeof tables;
const NOTHING = '00000000-0000-0000-0000-000000000000';

/** The UUID behind a short ID. An unknown one gives a UUID that matches nothing, so "missing" and "hidden" get the same answer. */
export async function internalId(q: Queryable, kind: IdKind, id: string): Promise<string> {
  const { rows } = await q.query<{ id: string }>(`select id from ${tables[kind]} where public_id = $1`, [id]);
  return rows[0]?.id ?? NOTHING;
}
/** Reads an ID from the path. A malformed ID gets the same answer as a missing item. */
export async function idParam(q: Queryable, req: Request, kind: IdKind, name = 'id'): Promise<string> {
  const result = publicId.safeParse(req.params[name]);
  if (!result.success) throw notFound();
  return internalId(q, kind, result.data);
}

export function viewerOf(res: Response): Viewer {
  const viewer = res.locals.viewer as Viewer | undefined;
  if (!viewer) throw new ApiError(401, 'sign_in_required');
  return viewer;
}

const rank: Record<Role, number> = { member: 0, moderator: 1, admin: 2 };
export const requireRole = (role: Role): RequestHandler => (_req: Request, res: Response, next: NextFunction) => {
  if (rank[viewerOf(res).role] < rank[role]) throw notFound(); // staff pages don't advertise themselves
  next();
};

// Lists: newest first unless noted, 20 at a time, with a cursor for the next page. ---------

const PAGE = 20;
export interface Cursor { at: string; id: string }
const cursorSchema = z.object({ at: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?[+-]\d\d(:\d\d)?$/), id: publicId });

export function readCursor(req: Request, order: 'newest' | 'oldest' = 'newest'): Cursor {
  const raw = req.query.cursor;
  if (raw === undefined) {
    return order === 'newest'
      ? { at: 'infinity', id: '' }
      : { at: '-infinity', id: '' };
  }
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(String(raw), 'base64url').toString()));
  } catch {
    throw new ApiError(400, 'invalid_cursor');
  }
}

/** Queries select `cursor_at` (created_at as text, to keep microseconds) and `cursor_id` (the public ID: people can read a cursor). */
export function page<R extends { cursor_at: string; cursor_id: string }, T>(rows: R[], shape: (row: R) => T) {
  const items = rows.slice(0, PAGE);
  const last = items.at(-1);
  return {
    items: items.map(shape),
    next: rows.length > PAGE && last
      ? Buffer.from(JSON.stringify({ at: last.cursor_at, id: last.cursor_id })).toString('base64url')
      : null,
  };
}
export const PAGE_FETCH = PAGE + 1;

// Rate limits live in the database, so they survive restarts and cover every server.

export async function rateLimit(q: Queryable, key: string, max: number, windowSeconds: number): Promise<void> {
  const { rows } = await q.query<{ count: number }>(
    `insert into rate_limits (key, window_start)
     values ($1, to_timestamp(floor(extract(epoch from now()) / $2::int) * $2::int))
     on conflict (key, window_start) do update set count = rate_limits.count + 1
     returning count`,
    [key, windowSeconds],
  );
  if (rows[0]!.count > max) throw new ApiError(429, 'too_many_requests');
}
