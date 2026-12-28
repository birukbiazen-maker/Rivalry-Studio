import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, type S3Client } from '@aws-sdk/client-s3';
import { createReadStream, createWriteStream } from 'node:fs';
import { readdir, readFile, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** As infra/backup/backup-db.sh names them; nothing else in the folder or bucket is ever touched. */
const DUMP = /^sceneai-\d{8}T\d{6}Z\.dump$/;
const PREFIX = 'database/';

export interface BackupCopy {
  name: string;
  bytes: number;
  /** When the database was copied, from the name. */
  takenAt: Date;
}

export function takenAt(name: string): Date {
  return new Date(name.replace(/^sceneai-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.dump$/, '$1-$2-$3T$4:$5:$6Z'));
}

/** Finished dumps in the folder, newest first. A dump is finished once its checksum is beside it. */
export async function localCopies(dir: string): Promise<BackupCopy[]> {
  const files = new Set(await readdir(dir).catch(() => [] as string[]));
  const names = [...files].filter((f) => DUMP.test(f) && files.has(`${f}.sha256`)).sort().reverse();
  return Promise.all(names.map(async (name) => ({ name, bytes: (await stat(path.join(dir, name))).size, takenAt: takenAt(name) })));
}

/** Database copies kept away from the server, in their own private bucket. */
export class BackupCopies {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
  ) {}

  /** Newest first. */
  async list(): Promise<BackupCopy[]> {
    const out: BackupCopy[] = [];
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: PREFIX, ContinuationToken: token }));
      for (const o of page.Contents ?? []) {
        const name = (o.Key ?? '').slice(PREFIX.length);
        if (DUMP.test(name)) out.push({ name, bytes: o.Size ?? 0, takenAt: takenAt(name) });
      }
      token = page.NextContinuationToken;
    } while (token);
    return out.sort((a, b) => b.name.localeCompare(a.name));
  }

  /** Uploads the dumps the bucket doesn't have yet; returns their names. */
  async upload(dir: string): Promise<string[]> {
    const there = new Map((await this.list()).map((c) => [c.name, c.bytes]));
    const sent: string[] = [];
    for (const copy of await localCopies(dir)) {
      if (there.get(copy.name) === copy.bytes) continue;
      const file = path.join(dir, copy.name);
      // The checksum first: a listed dump then always has one to be checked against.
      await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: `${PREFIX}${copy.name}.sha256`, Body: await readFile(`${file}.sha256`), ContentType: 'text/plain' }));
      await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: PREFIX + copy.name, Body: createReadStream(file), ContentLength: copy.bytes, ContentType: 'application/octet-stream' }));
      sent.push(copy.name);
    }
    return sent;
  }

  /** Deletes copies older than `days`, always keeping the newest seven: if backups stop, the last good ones stay. */
  async prune(days: number, now = Date.now()): Promise<string[]> {
    const old = (await this.list()).slice(7).filter((c) => now - c.takenAt.getTime() > days * 24 * 3600_000);
    for (const c of old) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: PREFIX + c.name }));
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: `${PREFIX}${c.name}.sha256` }));
    }
    return old.map((c) => c.name);
  }

  /** Brings one copy back into the folder, ready for restore-db.sh (which checks the checksum). */
  async download(name: string, dir: string): Promise<string> {
    if (!DUMP.test(name)) throw new Error(`not a backup name: ${name}`);
    const file = path.join(dir, name);
    for (const suffix of ['.sha256', '']) {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: `${PREFIX}${name}${suffix}` }));
      await pipeline(res.Body as Readable, createWriteStream(`${file}${suffix}.partial`));
      await rename(`${file}${suffix}.partial`, `${file}${suffix}`);
    }
    return file;
  }
}
