import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Where picture files live. S3 will be a second version of this same small interface. */
export interface Storage {
  put(id: string, data: Buffer): Promise<void>;
  /** Returns null when the file isn't there. */
  get(id: string): Promise<Buffer | null>;
  /** Must succeed if the file is already gone. */
  remove(id: string): Promise<void>;
}

export function localStorage(folder: string): Storage {
  const file = (id: string) => {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('unexpected media ID');
    return path.join(folder, id);
  };
  return {
    async put(id, data) { await mkdir(folder, { recursive: true }); await writeFile(file(id), data); },
    async get(id) {
      try { return await readFile(file(id)); }
      catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
    },
    remove: (id) => rm(file(id), { force: true }),
  };
}
