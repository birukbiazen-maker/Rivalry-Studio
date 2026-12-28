/**
 * Keeps copies of the nightly database dumps in a second, private bucket (BACKUP_S3_BUCKET).
 *   node dist/scripts/backup-copies.js watch        every ten minutes: upload new dumps, delete old copies
 *   node dist/scripts/backup-copies.js once         the same, once
 *   node dist/scripts/backup-copies.js list         every copy, here and in the bucket
 *   node dist/scripts/backup-copies.js get <name>   bring one back from the bucket
 */
import { env } from '../config/env';
import { S3Storage } from '../modules/media/storage';
import { BackupCopies, localCopies, type BackupCopy } from '../ops/backup-copies';

const dir = env.BACKUP_DIR;
const copies = env.BACKUP_S3_BUCKET ? new BackupCopies(S3Storage.makeClient(env.S3_ENDPOINT), env.BACKUP_S3_BUCKET) : null;

async function sync() {
  if (!copies) return;
  for (const name of await copies.upload(dir)) console.log(`copied ${name} to the backup bucket`);
  for (const name of await copies.prune(env.BACKUP_KEEP_DAYS)) console.log(`deleted ${name} from the backup bucket (older than ${env.BACKUP_KEEP_DAYS} days)`);
}

async function main() {
  const [command, name] = process.argv.slice(2);
  switch (command) {
    case 'watch': {
      console.log(copies ? 'Copying new backups to the backup bucket.' : 'No BACKUP_S3_BUCKET: backups stay on this server only.');
      const stop = new AbortController();
      for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => stop.abort());
      while (!stop.signal.aborted) {
        await sync().catch((err: Error) => console.error(`copying failed, trying again in ten minutes: ${err.message}`));
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 10 * 60_000);
          stop.signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
        });
      }
      return;
    }
    case 'once':
      return sync();
    case 'list': {
      const here = await localCopies(dir);
      // A bucket that can't be reached must not hide the backups on the server: that is when they are needed.
      const away = await (copies?.list() ?? Promise.resolve<BackupCopy[]>([])).catch((err: Error) => {
        console.error(`The backup bucket could not be read (${err.message}), so only the backups on this server are listed.`);
        return [] as BackupCopy[];
      });
      const all = new Map([...away, ...here].map((c) => [c.name, c]));
      if (!all.size) console.log('No backups yet.');
      for (const c of [...all.values()].sort((a, b) => b.name.localeCompare(a.name))) {
        const where = [here.some((h) => h.name === c.name) && 'this server', away.some((h) => h.name === c.name) && 'backup bucket'].filter(Boolean).join(' + ');
        console.log(`${c.name}   ${c.takenAt.toISOString().slice(0, 16).replace('T', ' ')} UTC   ${(c.bytes / 1024 / 1024).toFixed(1)} MB   ${where}`);
      }
      return;
    }
    case 'get':
      if (!copies || !name) throw new Error('usage: backup-copies.js get <name> (with BACKUP_S3_BUCKET set)');
      console.log(await copies.download(name, dir));
      return;
    default:
      throw new Error('usage: backup-copies.js watch | once | list | get <name>');
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});
