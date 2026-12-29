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

export function bearer(req: Request): string | undefined {
  return /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
}
export function cookie(req: Request, name = SESSION_COOKIE): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
}

/** Establishes who is signed in with the identity service. They may not have an account yet. */
export const signedIn = ({ identity, pack }: Deps): RequestHandler => async (req, res, next) => {
  if (res.locals.viaToken) return next(); // apiToken has already said who this is
  const token = bearer(req);
  // Signing up, web sessions and deleting an account take a real sign-in, never an API token.
  if (token?.startsWith(TOKEN_PREFIX)) throw new ApiError(403, 'not_for_tokens');
  const fromCookie = token ? undefined : cookie(req);
  if (!token && !fromCookie) throw new ApiError(401, 'sign_in_required');
  // Browsers send cookies by themselves, so a change must provably come from our own site.
  if (fromCookie && !SAFE.has(req.method) && req.headers.origin !== pack.identity.webOrigin) {
    throw new ApiError(403, 'wrong_origin');
  }
  try {
    res.locals.providerId = await identity.verify((token ?? fromCookie)!);
  } catch {
    throw new ApiError(401, 'sign_in_required');
  }
  res.locals.token = token ?? fromCookie;
  next();
};

interface AccountRow { id: string; role: Role; deleted: boolean; ban_reason: string | null; ban_expires: Date | null; privacy_version: string | null; bot: boolean }

/**
 * Loads the member and checks for a site ban on every request, so a ban
 * also stops sessions that are already open.
 */
export const member = ({ db, pack }: Deps, options: { evenIfBanned?: boolean; evenIfUnconfirmed?: boolean } = {}): RequestHandler => {
  const note = privacyVersion(pack.content.privacyNote);
  return async (_req: Request, res: Response, next: NextFunction) => {
    const { rows } = await db.query<AccountRow>(
      `select u.id, u.role, u.privacy_version, u.bot_owner_id is not null as bot, u.deleted_at is not null as deleted, b.reason as ban_reason, b.expires_at as ban_expires
       from users u
       left join bans b on b.user_id = u.id and b.group_id is null and b.lifted_at is null
         and (b.expires_at is null or b.expires_at > now())
       where u.auth_provider_id = $1`,
      [res.locals.providerId],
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
    const viaToken = res.locals.viaToken === true;
    res.locals.viewer = { id: account.id, role: viaToken ? 'member' : account.role, viaToken } satisfies Viewer;
    next();
  };
};
