import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { env, paths } from '../../config/env';

export interface StorageDriver {
  readonly name: 'local' | 's3';
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** The same for files too big to hold in memory: from and to this machine's disk. */
  putFile(key: string, file: string, contentType: string): Promise<void>;
  getToFile(key: string, file: string): Promise<void>;
  /** The same file once more, under another key. */
  copy(from: string, to: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Time-limited URL the browser can fetch directly. */
  signedUrl(key: string, assetId: string, ttlSec: number): Promise<string>;
}

function safeKey(key: string) {
  if (!/^[a-zA-Z0-9/_.-]+$/.test(key) || key.includes('..')) throw new Error(`unsafe storage key: ${key}`);
  return key;
}

/** Signature for local-driver URLs: HMAC(assetId:exp). */
export function signMedia(assetId: string, exp: number) {
  return createHmac('sha256', env.MEDIA_SIGNING_SECRET).update(`${assetId}:${exp}`).digest('base64url');
}

export function verifyMediaSignature(assetId: string, exp: number, sig: string) {
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return false;
  const expected = Buffer.from(signMedia(assetId, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Expiry rounded up to the hour so URLs (and browser caches) stay stable. */
export function roundedExpiry(ttlSec: number) {
  const hour = 3600;
  return Math.ceil((Date.now() / 1000 + ttlSec) / hour) * hour;
}

export class LocalStorage implements StorageDriver {
  readonly name = 'local' as const;
  file(key: string) {
    return path.join(paths.storage, safeKey(key));
  }
  async put(key: string, body: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, body);
  }
  get(key: string) {
    return readFile(this.file(key));
  }
  async putFile(key: string, file: string) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await copyFile(file, f);
  }
  async getToFile(key: string, file: string) {
    await copyFile(this.file(key), file);
  }
  async copy(from: string, to: string) {
    await this.putFile(to, this.file(from));
  }
  async delete(key: string) {
    await rm(this.file(key), { force: true });
  }
  async signedUrl(_key: string, assetId: string, ttlSec: number) {
    const exp = roundedExpiry(ttlSec);
    return `/api/media/${assetId}?exp=${exp}&sig=${signMedia(assetId, exp)}`;
  }
}

/** Works with AWS S3, Cloudflare R2 and other S3-compatible stores. Tested against moto (unit test and the CI compose stack). */
export class S3Storage implements StorageDriver {
  readonly name = 's3' as const;
  constructor(private readonly bucket = env.S3_BUCKET!) {}
  private readonly client = S3Storage.makeClient(env.S3_ENDPOINT);
  /** Presigning needs the hostname the browser will use, which can differ inside Docker. */
  private readonly signer = env.S3_PUBLIC_ENDPOINT ? S3Storage.makeClient(env.S3_PUBLIC_ENDPOINT) : this.client;

  static makeClient(endpoint: string | undefined) {
    return new S3Client({
      region: env.S3_REGION,
      endpoint,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      // The SDK adds its own checksums by default; stores that only follow the S3 basics refuse them.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY ? { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY } : undefined,
    });
  }

  async put(key: string, body: Buffer, contentType: string) {
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: safeKey(key), Body: body, ContentType: contentType }));
  }
  async get(key: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }
  async putFile(key: string, file: string, contentType: string) {
    const { size } = await stat(file);
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: safeKey(key), Body: createReadStream(file), ContentLength: size, ContentType: contentType }));
  }
  async getToFile(key: string, file: string) {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
    await pipeline(res.Body as Readable, createWriteStream(file));
  }
  async copy(from: string, to: string) {
    await this.client.send(new CopyObjectCommand({ Bucket: this.bucket, CopySource: `${this.bucket}/${safeKey(from)}`, Key: safeKey(to) }));
  }
  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
  }
  async signedUrl(key: string, _assetId: string, ttlSec: number) {
    return getSignedUrl(this.signer, new GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }), { expiresIn: ttlSec });
  }
}

export const createStorage = (): StorageDriver => (env.STORAGE_DRIVER === 's3' ? new S3Storage() : new LocalStorage());
