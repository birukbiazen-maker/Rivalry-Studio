import { CreateBucketCommand } from '@aws-sdk/client-s3';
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
    await s3.delete('image/2026-12/test/object.png');
    await expect(s3.get('image/2026-12/test/object.png')).rejects.toThrow();
  });
});
