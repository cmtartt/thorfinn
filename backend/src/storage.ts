import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectCommand, GetObjectCommand, NoSuchKey, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/** Where picture files live: a folder while developing, S3 on the real site. */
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

/** Pictures in a private S3 bucket. Only the server can read them, so every view goes through the visibility check. */
export function s3Storage(bucket: string, client = new S3Client({})): Storage {
  const key = (id: string) => `media/${id}`;
  return {
    async put(id, data) { await client.send(new PutObjectCommand({ Bucket: bucket, Key: key(id), Body: data })); },
    async get(id) {
      try {
        const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key(id) }));
        return Body ? Buffer.from(await Body.transformToByteArray()) : null;
      } catch (e) { if (e instanceof NoSuchKey) return null; throw e; }
    },
    async remove(id) { await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(id) })); },
  };
}
