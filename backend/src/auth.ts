import { createHash } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { TOKEN_PREFIX } from '../../packs/api.ts';
import { privacyVersion } from '../../packs/privacy.ts';
import { ApiError, type Deps, type Role, type Viewer } from './http.ts';

/** The sign-in service, kept behind this small interface so it can be swapped. */
export interface IdentityProvider {
  /** Returns the service's ID for the person, or throws if the token isn't valid. */
  verify(token: string): Promise<string>;
  /** Trades a long-lived refresh token for a new sign-in token. Null when it's no longer good. */
  refresh(refreshToken: string): Promise<string | null>;
  /** Makes a refresh token useless, at sign-out. */
  revoke(refreshToken: string): Promise<void>;
  /** Erases the person's sign-in record. Must succeed if it is already gone. */
  deleteIdentity(providerId: string): Promise<void>;
}

export const SESSION_COOKIE = '__Host-session';
export const REFRESH_COOKIE = '__Host-refresh';
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

export function bearer(req: IncomingMessage): string | undefined {
  return /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
}
export function cookie(req: IncomingMessage, name = SESSION_COOKIE): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/** Recognizes a web session without holding on to the cookies themselves, so signing out can end its live connections. */
export const sessionKeys = (req: IncomingMessage): string[] =>
  [cookie(req, REFRESH_COOKIE), cookie(req)].flatMap((c) => (c ? [createHash('sha256').update(c).digest('hex')] : []));

/** Works out who is signed in with the identity service. `live`: a live connection, which must come from our own site like a change does. */
export async function whoIs({ identity, pack }: Deps, req: IncomingMessage, live = false): Promise<{ providerId: string; token: string }> {
  const token = bearer(req);
  // Signing up, web sessions and deleting an account take a real sign-in, never an API token.
  if (token?.startsWith(TOKEN_PREFIX)) throw new ApiError(403, 'not_for_tokens');
  const fromCookie = token ? undefined : cookie(req);
  if (!token && !fromCookie) throw new ApiError(401, 'sign_in_required');
  // Browsers send cookies by themselves, so a change must provably come from our own site.
  if (fromCookie && (live || !SAFE.has(req.method ?? '')) && req.headers.origin !== pack.identity.webOrigin) {
    throw new ApiError(403, 'wrong_origin');
  }
  const found = (token ?? fromCookie)!;
  try {
    return { providerId: await identity.verify(found), token: found };
  } catch {
    throw new ApiError(401, 'sign_in_required');
  }
}

/** Establishes who is signed in. They may not have an account yet. */
export const signedIn = (deps: Deps): RequestHandler => async (req, res, next) => {
  if (!res.locals.viaToken) Object.assign(res.locals, await whoIs(deps, req)); // otherwise apiToken has already said who this is
  next();
};

interface AccountRow { id: string; role: Role; deleted: boolean; ban_reason: string | null; ban_expires: Date | null; privacy_version: string | null; bot: boolean }

/**
 * Loads the member and checks for a site ban on every request, so a ban
 * also stops sessions that are already open.
 */
export function standing({ db, pack }: Deps, options: { evenIfBanned?: boolean; evenIfUnconfirmed?: boolean } = {}): (providerId: string) => Promise<{ id: string; role: Role }> {
  const note = privacyVersion(pack.content.privacyNote);
  return async (providerId) => {
    const { rows } = await db.query<AccountRow>(
      `select u.id, u.role, u.privacy_version, u.bot_owner_id is not null as bot, u.deleted_at is not null as deleted, b.reason as ban_reason, b.expires_at as ban_expires
       from users u
       left join bans b on b.user_id = u.id and b.group_id is null and b.lifted_at is null
         and (b.expires_at is null or b.expires_at > now())
       where u.auth_provider_id = $1`,
      [providerId],
    );
    const account = rows[0];
    if (!account) throw new ApiError(403, 'no_account');
    if (account.deleted) throw new ApiError(401, 'account_deleted');
    if (account.ban_reason !== null && !options.evenIfBanned) {
      throw new ApiError(403, 'banned', {
        reason: account.ban_reason, expiresAt: account.ban_expires, appealTo: pack.content.appealContact,
      });
    }
    // The privacy note changed since they last agreed to it, so they read the new one first.
    // A bot has nothing of its own to agree about; the admin responsible for it has agreed.
    if (account.privacy_version !== note && !account.bot && !options.evenIfUnconfirmed) throw new ApiError(403, 'privacy_unconfirmed');
    return { id: account.id, role: account.role };
  };
}
export const member = (deps: Deps, options: Parameters<typeof standing>[1] = {}): RequestHandler => {
  const check = standing(deps, options);
  return async (_req: Request, res: Response, next: NextFunction) => {
    const { id, role } = await check(res.locals.providerId as string);
    const viaToken = res.locals.viaToken === true;
    res.locals.viewer = { id, role: viaToken ? 'member' : role, viaToken } satisfies Viewer;
    next();
  };
};
