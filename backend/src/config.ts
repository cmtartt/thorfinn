import { readFileSync } from 'node:fs';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { loadPack } from '../../packs/index.ts';
import { loadCheck } from '../../packs/check.ts';
import { awsCall, type AwsCall } from './aws.ts';
import { bedrock, REGIONS } from './bedrock.ts';
import { runChecks, startChecks } from './check.ts';
import { bothChecks, runPictureChecks } from './picture-check.ts';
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
    pack, db: database(), checking: process.env.AI_CHECK === 'on',
    storage: process.env.MEDIA_BUCKET ? s3Storage(process.env.MEDIA_BUCKET) : localStorage(env('MEDIA_DIR')),
    identity: cognito(env('COGNITO_USER_POOL_ID'), env('COGNITO_CLIENT_ID'), process.env.COGNITO_TEST_ENDPOINT),
  };
}

export function productionChecker(pack: Deps['pack'], call?: AwsCall, rules = loadCheck()) {
  const region = env('AWS_REGION');
  if (!REGIONS.includes(region)) throw new Error(`The automatic check needs AWS_REGION to be one of ${REGIONS.join(', ')}`);
  return bedrock(pack, rules, region, call);
}

/** Starts the automatic check, if this site has it on. Returns a way to stop it. */
export function startProductionChecks({ db, pack, checking, storage }: Deps): () => Promise<void> {
  if (!checking) return async () => {};
  const checker = productionChecker(pack);
  const rules = loadCheck();
  const options = { dailyLimit: rules.dailyLimit, fallbackReason: pack.content.reportReasons.at(-1)!.id };
  const region = env('AWS_REGION');
  return startChecks((stopping) => bothChecks(runChecks(db, checker, { ...options, stopping }), runPictureChecks(db, storage, checker, rules.pictures, { ...options, stopping })), async (why) => {
    const { status, text } = await awsCall({
      service: 'sns', region, host: `sns.${region}.amazonaws.com`, method: 'POST', path: '/', type: 'application/x-www-form-urlencoded',
      body: new URLSearchParams({
        Action: 'Publish', Version: '2010-03-31', TopicArn: env('ALERTS_TOPIC'), Subject: 'The automatic check has stopped',
        Message: `New posts and pictures still appear as usual, but some or all of them aren't being checked. They wait in line, and it tries again every minute.\n\nWhy: ${why}\n\nTo see more, run: deploy/admin.sh logs`,
      }).toString(),
    });
    if (status !== 200) throw new Error(`alert not sent: ${status} ${text.slice(0, 200)}`);
  });
}
