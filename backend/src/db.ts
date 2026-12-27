import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

export type Db = pg.Pool;
export type Queryable = Pick<pg.Pool | pg.PoolClient, 'query'>;

export function connect(where: string | pg.PoolConfig, max = 5): Db {
  const pool = new pg.Pool({ ...(typeof where === 'string' ? { connectionString: where } : where), max });
  // An idle connection can drop when the database restarts. The pool replaces it;
  // without this listener, Node would treat it as fatal and stop the server.
  pool.on('error', (error) => console.warn('idle database connection lost:', error.message));
  return pool;
}

/** Runs work in one transaction: all of it happens, or none of it does. */
export async function tx<T>(db: Db, work: (q: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch((e: Error) => { broken = e; });
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Makes changes to one pair of people happen one at a time, so a block and a follow can't cross. */
export async function lockPair(q: Queryable, a: string, b: string): Promise<void> {
  const [low, high] = [a, b].sort();
  await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`pair:${low}:${high}`]);
}

/** Makes changes to one group's membership, roles and bans happen one at a time. */
export async function lockGroup(q: Queryable, id: string): Promise<void> {
  await q.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`group:${id}`]);
}

/** Applies any migration files that haven't run yet, in name order. */
export async function migrate(db: Db, migrationsDir: URL): Promise<string[]> {
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  return tx(db, async (q) => {
    await q.query(`select pg_advisory_xact_lock(hashtextextended('migrations', 0))`);
    await q.query('create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())');
    const done = new Set((await q.query<{ name: string }>('select name from migrations')).rows.map((r) => r.name));
    const applied: string[] = [];
    for (const file of files) {
      if (done.has(file)) continue;
      await q.query(await readFile(new URL(file, migrationsDir), 'utf8'));
      await q.query('insert into migrations (name) values ($1)', [file]);
      applied.push(file);
    }
    return applied;
  });
}
