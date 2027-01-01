import { Platform } from 'react-native';
import type { MessageKey } from '../../../packs/messages.ts';
import { defaultMessages } from '../../../packs/messages.ts';
import { t } from './text.ts';

export interface Person { id: string; handle: string; displayName: string; avatarId: string | null; bot: boolean }
export interface Me extends Person { bio: string; bannerId: string | null; role: 'member' | 'moderator' | 'admin'; joinedAt: string; waiting: { friendRequests: number; groupInvites: number; reports: number; notifications: number; messages: number }; notify: { reactions: boolean; comments: boolean } }
export type Kind = 'group' | 'circle';
export type JoinMode = 'invite' | 'approval' | 'open';
export interface Group {
  id: string; kind: Kind; name: string; description: string; joinMode: JoinMode; accent: string | null; bannerId: string | null;
  yourRole: 'member' | 'moderator' | 'owner' | null; status: 'member' | 'invited' | 'requested' | 'none';
  joinedAt?: string; rules?: string; welcome?: string; ownerTitle?: string; moderatorTitle?: string;
}
/** How many of each, and your own. */
export interface Reacted { reactions: Record<string, number>; yourReaction: string | null }
/** Asked for separately. `others`: more people reacted than are named here. */
export interface WhoReacted { items: { reaction: string; people: Person[]; others: boolean }[] }
export interface Post extends Reacted {
  id: string; body: string; linkUrl: string | null; audience: 'everyone' | 'friends' | 'group'; createdAt: string;
  commentCount: number; author: Person; group: { id: string; name: string; yourRole: Group['yourRole'] } | null;
}
export interface Comment extends Reacted { id: string; body: string; createdAt: string; author: Person }
export interface Profile extends Person {
  bio: string; bannerId: string | null; joinedAt: string;
  relationship: null | { following: boolean; followsYou: boolean; muted: boolean; friendship: 'none' | 'friends' | 'request_sent' | 'request_received' };
}
export type Role = Me['role'];
export type Target = 'user' | 'group' | 'post' | 'comment' | 'picture' | 'message';
/** Someone named on a staff page. Banned and deleted people have no profile to open. */
export interface Named extends Person { hasProfile: boolean }
export interface StaffPerson extends Person { role: Role; banned: boolean }
export interface StaffProfile extends StaffPerson, Named {
  bio: string; bannerId: string | null; joinedAt: string; reports: { open: number; actioned: number } | null; preservedAt: string | null;
  bans: { reason: string; internalNote: string; at: string; by: string | null; byId: string; byHasProfile: boolean; liftedAt: string | null }[];
}
export interface ReportSummary { id: string; status: 'open' | 'actioned' | 'dismissed'; reason: string; targetType: Target; targetId: string | null; createdAt: string; about: Named | null; times: number; /** Suspected child sexual abuse material. Only admins get these. */ sealed: boolean }
export interface Report extends ReportSummary {
  note: string; content: Record<string, unknown>; handledAt: string | null; reporter: Named | null; stillThere: boolean; hasBanner: boolean; hidden: boolean;
  aboutStanding: { role: Role; banned: boolean; deleted: boolean } | null; others: { id: string; reason: string; note: string; createdAt: string; reporter: Named | null }[];
}
/** What the automatic check made of a picture. For staff only. */
export interface PictureCheck {
  hidden: boolean;
  check: { at: string; did: 'nothing' | 'queued' | 'hidden' | 'sealed'; wrong: boolean; concerns: { id: string; label: string; level: 'none' | 'low' | 'medium' | 'high'; saw: string }[] } | null;
}
export interface LogEntry { id: string; actorId: string; actorHandle: string | null; actorHasProfile: boolean; action: string; targetType: string; targetId: string | null; targetHandle: string | null; targetHasProfile: boolean; reason: string; at: string }
export interface SiteInvite { id: string; status: 'open' | 'used' | 'expired' | 'revoked'; createdAt: string; expiresAt: string; createdBy: string | null; usedBy: string | null }
export interface Token { id: string; name: string; access: 'read' | 'write'; createdAt: string; expiresAt: string; lastUsedAt: string | null; expired: boolean; bot: { id: string; handle: string } | null }
export interface Flag { id: string; on: boolean }
export interface Bot extends Person { bio: string; createdAt: string; mine: boolean; responsible: Person | null }
export interface Notification {
  id: string; kind: 'reaction' | 'comment' | 'thread' | 'removed' | 'group_ban' | 'group_unban' | 'report_closed' | 'new_reports'; at: string; read: boolean;
  targetType: Target | 'avatar' | 'banner' | 'group_banner' | 'queue'; count: number | null; person: Person | null; postId: string | null; excerpt: string;
  group: { id: string | null; name: string } | null; rule: string | null; note: string; status: 'actioned' | 'dismissed' | null;
}
/** `id` is the other person's, `mine` whether you wrote the newest message. */
export interface Conversation { id: string; person: Person; excerpt: string; mine: boolean; at: string; unread: number }
export interface Message { id: string; body: string; mine: boolean; createdAt: string }
export interface ChatPage extends Page<Message> { person: Person; canSend: boolean }
/** What a report about a message holds: that message and a few around it. */
export interface Reported { body: string; at: string; byReporter: boolean; reported: boolean }
export interface Page<T> { items: T[]; next: string | null }

export class ApiFailure extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;
  constructor(code: string, details: Record<string, unknown> = {}) { super(code); this.code = code; this.details = details; }
}
/** Turns any failure into a sentence for the person. */
export function explain(error: unknown): string {
  const key = `error_${error instanceof ApiFailure ? error.code : 'generic'}`;
  return t(key in defaultMessages ? (key as MessageKey) : 'error_generic');
}

const BASE = process.env.EXPO_PUBLIC_API_URL ?? '';
export const TEST_SIGN_IN = process.env.EXPO_PUBLIC_TEST_SIGN_IN === '1';

// Test sign-in only. A real web session lives in a cookie that scripts can't read.
const KEY = 'test-session';
let testToken: string | null = TEST_SIGN_IN && Platform.OS === 'web' ? globalThis.sessionStorage?.getItem(KEY) ?? null : null;
export function setTestToken(token: string | null) {
  testToken = token;
  if (Platform.OS !== 'web') return;
  if (token) sessionStorage.setItem(KEY, token); else sessionStorage.removeItem(KEY);
}

/** Codes that change who you are to the site. The session listens for these. */
const SESSION_CODES = new Set(['sign_in_required', 'account_deleted', 'no_account', 'banned', 'privacy_unconfirmed']);
let onSessionChange: (failure: ApiFailure) => void = () => {};
export const listenForSessionChange = (listener: typeof onSessionChange) => { onSessionChange = listener; };

const auth = (): Record<string, string> => (testToken ? { authorization: `Bearer ${testToken}` } : {});

// A sign-in lasts an hour; the server can quietly renew it for a month. If many requests find
// it expired at once, they share a single renewal.
let renewing: Promise<boolean> | null = null;
const renew = () => (renewing ??= fetch(`${BASE}/v1/session/refresh`, { method: 'POST', credentials: 'include' })
  .then((r) => r.ok, () => false).finally(() => { renewing = null; }));
async function send(path: string, init: RequestInit): Promise<Response> {
  const go = () => fetch(`${BASE}/v1${path}`, { ...init, credentials: 'include', headers: { ...init.headers, ...auth() } });
  const res = await go();
  if (res.status !== 401 || testToken || Platform.OS !== 'web') return res;
  const { error } = await res.clone().json().catch(() => ({ error: '' }));
  return error === 'sign_in_required' && (await renew()) ? go() : res;
}
/** The live connection. The browser sends the session cookie with it; test sign-in has no cookie and offers its token instead. */
export const openLive = () => new WebSocket(`${(BASE || location.origin).replace(/^http/, 'ws')}/v1/live`, testToken ? ['live', `bearer.${testToken}`] : ['live']);
/** Hands fresh tokens to the server, which keeps them in cookies that page scripts can't read. */
export async function startSession(accessToken: string, refreshToken: string): Promise<void> {
  const res = await fetch(`${BASE}/v1/session`, {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` }, body: JSON.stringify({ refreshToken }),
  }).catch(() => { throw new ApiFailure('offline'); });
  if (!res.ok) throw new ApiFailure('generic');
}

/** Sends a picture. Everything else goes through api(). */
export async function sendPicture(path: string, picture: Blob): Promise<void> {
  let res: Response;
  try { res = await send(path, { method: 'PUT', headers: { 'content-type': picture.type }, body: picture }); }
  catch { throw new ApiFailure('offline'); }
  if (!res.ok) throw new ApiFailure((await res.json().catch(() => ({}))).error ?? 'generic');
}
// Pictures need the same permission as everything else, so they are fetched, not just linked.
const pictures = new Map<string, Promise<string | null>>();
export function loadPicture(id: string): Promise<string | null> {
  let found = pictures.get(id);
  if (!found) {
    found = send(`/media/${id}`, {})
      .then(async (r) => (r.ok ? URL.createObjectURL(await r.blob()) : null)).catch(() => null);
    pictures.set(id, found);
    void found.then((url) => { if (!url) pictures.delete(id); });
  }
  return found;
}
/** Forgets every picture, so the next person to sign in here doesn't inherit them. */
export function forgetPictures() {
  for (const p of pictures.values()) void p.then((url) => { if (url) URL.revokeObjectURL(url); });
  pictures.clear();
}

export async function api<T = void>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await send(path, {
      method, headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch { throw new ApiFailure('offline'); }
  const data = res.status === 204 ? undefined : await res.json().catch(() => ({ error: 'generic' }));
  if (res.ok) return data as T;
  const { error, ...details } = data ?? {};
  const failure = new ApiFailure(error ?? 'generic', details);
  if (SESSION_CODES.has(failure.code)) onSessionChange(failure);
  throw failure;
}
