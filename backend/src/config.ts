import { loadPack } from '../../packs/index.ts';
import { cognito } from './cognito.ts';
import { connect } from './db.ts';
import type { Deps } from './http.ts';
import { localStorage } from './storage.ts';

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing setting: ${name}`);
  return value;
}
/** Secrets come from the environment, never from a site pack. */
export function productionDeps(): Deps {
  return {
    pack: loadPack(),
    db: connect(env('DATABASE_URL'), 10),
    storage: localStorage(env('MEDIA_DIR')),
    identity: cognito(env('COGNITO_USER_POOL_ID'), env('COGNITO_CLIENT_IDS').split(',')),
  };
}
