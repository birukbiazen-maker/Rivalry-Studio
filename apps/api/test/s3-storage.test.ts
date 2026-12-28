import { CreateBucketCommand } from '@aws-sdk/client-s3';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { env } from '../src/config/env';
import { S3Storage } from '../src/modules/media/storage';

/**
 * Exercises the S3 driver against any S3-compatible endpoint (moto, AWS S3, R2).
 * Runs only when S3_TEST_ENDPOINT is set, e.g. `moto_server -p 9500` →
 * S3_TEST_ENDPOINT=http://localhost:9500 pnpm -F @sceneai/api test
 */
const endpoint = process.env.S3_TEST_ENDPOINT;

describe.skipIf(!endpoint)('S3-compatible storage driver', () => {
  it('puts, reads, presigns and deletes objects', async () => {
    Object.assign(env, {
      S3_BUCKET: `sceneai-test-${Date.now()}`,
      S3_ENDPOINT: endpoint,
      S3_PUBLIC_ENDPOINT: undefined,
      S3_REGION: 'us-east-1',
      S3_ACCESS_KEY_ID: 'test',
      S3_SECRET_ACCESS_KEY: 'test',
      S3_FORCE_PATH_STYLE: true,
    });
    await S3Storage.makeClient(endpoint).send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
    const s3 = new S3Storage();
    const body = Buffer.from('sceneai-s3-check');
    await s3.put('image/2026-12/test/object.png', body, 'image/png');
    expect((await s3.get('image/2026-12/test/object.png')).toString()).toBe('sceneai-s3-check');
    const url = await s3.signedUrl('image/2026-12/test/object.png', 'asset-id', 600);
    expect(url).toMatch(/X-Amz-Signature=/);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe('sceneai-s3-check');
    // Whole videos go from and to the disk, not through memory.
    const dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-s3-'));
    const video = randomBytes(12 * 1024 * 1024);
    writeFileSync(`${dir}/in.mp4`, video);
    await s3.putFile('video/2026-12/test/long.mp4', `${dir}/in.mp4`, 'video/mp4');
    await s3.getToFile('video/2026-12/test/long.mp4', `${dir}/out.mp4`);
    expect(readFileSync(`${dir}/out.mp4`).equals(video)).toBe(true);
    // Used again in another mashup: copied where it is stored, and on its own from then on.
    await s3.copy('video/2026-12/test/long.mp4', 'video/2026-12/test/copy.mp4');
    await s3.getToFile('video/2026-12/test/copy.mp4', `${dir}/copy.mp4`);
    expect(readFileSync(`${dir}/copy.mp4`).equals(video)).toBe(true);
    await expect(s3.copy('video/2026-12/test/none.mp4', 'video/2026-12/test/x.mp4')).rejects.toThrow();
    // A player asks for a piece in the middle.
    const piece = await fetch(await s3.signedUrl('video/2026-12/test/long.mp4', 'asset-id', 600), { headers: { Range: 'bytes=1000000-1000099' } });
    expect(piece.status).toBe(206);
    expect(piece.headers.get('content-type')).toBe('video/mp4');
    expect(Buffer.from(await piece.arrayBuffer()).equals(video.subarray(1_000_000, 1_000_100))).toBe(true);
    rmSync(dir, { recursive: true });
    await s3.delete('image/2026-12/test/object.png');
    await expect(s3.get('image/2026-12/test/object.png')).rejects.toThrow();
  });
});
