import { readFileSync } from 'node:fs';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { loadPack } from '../../packs/index.ts';
import { cognito } from './cognito.ts';
import { connect, type Db } from './db.ts';
import type { Deps } from './http.ts';
import { localStorage, s3Storage } from './storage.ts';

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing setting: ${name}`);
  return value;
}

/**
 * DATABASE_URL while developing. On AWS, the database's address plus the name of the secret
 * holding its password. AWS changes that password every week, so it's looked up per connection.
 */
export function database(max = 10): Db {
  if (process.env.DATABASE_URL) return connect(process.env.DATABASE_URL, max);
  const secrets = new SecretsManagerClient({});
  const read = async () => {
    const { SecretString } = await secrets.send(new GetSecretValueCommand({ SecretId: env('DATABASE_SECRET') }));
    return (JSON.parse(SecretString!) as { password: string }).password;
  };
  return connect({
    host: env('DATABASE_HOST'), database: env('DATABASE_NAME'), user: env('DATABASE_USER'), password: read,
    ssl: { ca: readFileSync(env('DATABASE_CA'), 'utf8') }, connectionTimeoutMillis: 10_000,
  }, max);
}

/** Secrets come from the environment or AWS, never from a site pack. */
export function productionDeps(): Deps {
  const pack = loadPack();
  pack.identity.webOrigin = env('WEB_ORIGIN'); // where the site really is, whatever the pack says
  return {
    pack, db: database(),
    storage: process.env.MEDIA_BUCKET ? s3Storage(process.env.MEDIA_BUCKET) : localStorage(env('MEDIA_DIR')),
    identity: cognito(env('COGNITO_USER_POOL_ID'), env('COGNITO_CLIENT_ID'), process.env.COGNITO_TEST_ENDPOINT),
  };
}
