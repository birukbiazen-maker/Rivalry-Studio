/**
 * Creates the configured S3 bucket if it does not exist yet. Used by the
 * Docker Compose stack against its local S3 emulator; safe to run against
 * AWS S3 or Cloudflare R2 (it only creates a missing bucket, never changes one).
 *   node dist/scripts/ensure-bucket.js
 */
import { CreateBucketCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env';
import { S3Storage } from '../modules/media/storage';

async function main() {
  if (env.STORAGE_DRIVER !== 's3' || !env.S3_BUCKET) {
    console.log('STORAGE_DRIVER is not s3; nothing to do.');
    return;
  }
  const client = S3Storage.makeClient(env.S3_ENDPOINT);
  for (let attempt = 1; ; attempt++) {
    try {
      await client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
      console.log(`Bucket ${env.S3_BUCKET} exists.`);
      return;
    } catch (err) {
      const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
      if (status === 404) {
        await client.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
        console.log(`Created bucket ${env.S3_BUCKET}.`);
        return;
      }
      // The storage service may still be starting.
      if (attempt >= 30) throw err;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
