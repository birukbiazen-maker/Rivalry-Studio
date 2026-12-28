import { access, statfs } from 'node:fs/promises';
import { logger } from '../common/logger';
import { metrics } from '../common/observability';
import { env } from '../config/env';
import { S3Storage } from '../modules/media/storage';
import { BackupCopies, localCopies } from './backup-copies';

const BUCKET_EVERY_MS = 10 * 60_000;

/**
 * What only the server itself can tell: how much disk space is left, and how old the newest
 * database backup is, here and in the backup bucket. Both fail silently until it is too late,
 * so both have an alert. Backups are only watched where there are any (`./sceneai`).
 */
export class ServerMetrics {
  private newestInBucket: number | null = null;
  private lookedAt = 0;

  constructor(
    private readonly dir: string,
    private readonly bucket: Pick<BackupCopies, 'list'> | null,
    private readonly startedAt = Date.now(),
  ) {}

  async collect(now = Date.now()) {
    const disk = await statfs(process.cwd());
    // As `df` counts: space only the system may use is not free.
    metrics.set('disk_free_ratio', disk.bavail / Math.max(1, disk.blocks - disk.bfree + disk.bavail));

    // Without any backup, the age counts from when this process started.
    const age = (newest: number | null) => Math.max(0, Math.round((now - (newest ?? this.startedAt)) / 1000));
    if (await access(this.dir).then(() => true, () => false)) {
      metrics.set('backup_age_seconds', age((await localCopies(this.dir))[0]?.takenAt.getTime() ?? null), { place: 'server' });
    }
    if (this.bucket) {
      this.lookInBucket(now);
      metrics.set('backup_age_seconds', age(this.newestInBucket), { place: 'bucket' });
    }
  }

  /** Every ten minutes, without holding up the metrics. While the bucket can't be read, what was last seen there ages on. */
  private lookInBucket(now: number) {
    if (now - this.lookedAt < BUCKET_EVERY_MS) return;
    this.lookedAt = now;
    this.bucket!.list().then(
      (copies) => (this.newestInBucket = copies[0]?.takenAt.getTime() ?? null),
      (err: Error) => logger.warn({ err: err.message }, 'the backup bucket could not be read'),
    );
  }
}

export const serverMetrics = () => new ServerMetrics(env.BACKUP_DIR, env.BACKUP_S3_BUCKET ? new BackupCopies(S3Storage.makeClient(env.S3_ENDPOINT), env.BACKUP_S3_BUCKET) : null);
