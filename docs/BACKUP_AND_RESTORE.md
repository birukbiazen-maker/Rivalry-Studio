# Backup and restore

## What holds state

| Store | Contents | Back up? |
|---|---|---|
| **PostgreSQL** | Everything that matters: accounts and sessions, posts, projects, battles and votes, the credit ledger, payments, audit log, notification outbox | **Yes — the source of truth** |
| **Media storage** (S3/R2) | Uploads, generated images and voice, rendered videos, exports | **Yes** — versioning on the bucket |
| **Redis** | BullMQ queues, rate-limit windows, job-progress pub/sub | No. If Redis is lost, queued jobs disappear; the worker's reaper fails and **refunds** any job stuck for 20 minutes, and fans can retry. Rate limits reset. Nobody is signed out (sessions live in PostgreSQL) |
| **Secrets** | `.env` values | Keep in a secret manager, never in backups. Losing `MEDIA_SIGNING_SECRET` only invalidates outstanding media links; losing the JWT secrets signs everyone out |

## Recommended setup

- **Point-in-time recovery** from your managed PostgreSQL (RDS, Cloud SQL, Neon, Supabase…), retained at least 7 days. This covers "undo the last hour" (RPO minutes).
- **Nightly logical dump** with `infra/backup/backup-db.sh`, kept 30 days in a bucket in a **different account or region**, with versioning and object lock. This covers losing the database provider or account.
- **Media bucket versioning** with a lifecycle rule expiring non-current versions after 30 days. Optionally replicate to a second region.
- **A monthly restore drill** (below), and after every schema migration that touches money (credits, payments).

Targets for a small launch: **RPO** ≤ 1 hour with PITR (≤ 24 hours from dumps alone); **RTO** ≤ 2 hours.

## On a server run with `./sceneai`

This is done for you: a checked dump every night at 01:00 UTC (`backup` container, kept two weeks on the server), copied to the bucket named in `BACKUP_S3_BUCKET` (kept `BACKUP_KEEP_DAYS`, default 30, and never fewer than seven). `./sceneai backups` lists them and `./sceneai restore NAME` restores one into a new database and switches to it; see [GOING_ONLINE.md](GOING_ONLINE.md#backups). There is no point-in-time recovery: up to a day can be lost. Move to a managed database when that is too much.

## Scripts (`infra/backup/`)

All three use the standard PostgreSQL client tools (`pg_dump`, `pg_restore`, `psql`) of the **same major version as the server** (16). A newer `pg_dump` (17+) writes settings such as `transaction_timeout` that a 16 server rejects on restore; running the scripts inside the database's own container (as CI does) avoids the mismatch.

```bash
# Backup: writes backups/sceneai-<UTC time>.dump plus a .sha256
DATABASE_URL=postgresql://user:pass@host:5432/sceneai infra/backup/backup-db.sh backups
```

```bash
# Restore into an EMPTY database (it refuses one that already has tables)
TARGET_DATABASE_URL=postgresql://user:pass@host:5432/sceneai_restored infra/backup/restore-db.sh backups/sceneai-20261222T040000Z.dump
```

```bash
# Drill: backup → restore into a scratch database → verify → drop it. Read-only on the source.
DATABASE_URL=postgresql://user:pass@host:5432/sceneai infra/backup/restore-drill.sh
```

With Docker Compose, run them from a container on the compose network, or dump through the database container:

```bash
docker compose exec -T postgres pg_dump -U sceneai --format=custom sceneai > backups/sceneai.dump
```

The drill checks, and fails on any mismatch:

- every table has exactly the rows of the snapshot the dump was taken from (the dump and the counts share one exported snapshot, so it is exact even while the app is writing);
- the same migrations are applied;
- the credit ledger still refuses updates (append-only trigger);
- CHECK constraints still hold (a negative credit balance is refused).

It runs in CI on the seeded database (`e2e` job). Verified locally on 2026-12-22 against a live development database: 43 tables, 1,444 rows, 6 migrations, all checks passing in under a second. A restore over a non-empty database and a tampered dump are both refused.

## Restoring production

1. **Stop writes**: scale the API and worker to zero (or put the web app in maintenance).
2. **Restore** into a new, empty database — from PITR to a timestamp, or with `restore-db.sh` from the latest dump. Never restore over the damaged database; keep it for investigation.
3. **Migrate**: point `DATABASE_URL` at the restored database and run `prisma migrate deploy` (a no-op for a current dump; applies newer migrations to an older one).
4. **Check** with the drill's queries or spot checks: recent sign-ups, the latest payments, credit balances of a few known accounts.
5. **Start the API and worker.** The reaper refunds jobs that were in flight. Fulfilment is idempotent, so re-delivered webhooks are safe to replay.
6. **Reconcile payments** made between the restore point and the outage against the Chapa and Stripe dashboards (Admin → Payments). Stripe retries undelivered webhooks for days and lets you re-send them; check Chapa's current retry behaviour, and grant anything still missing with the **Credits** button on the Admin users list.

## Media

Restoring the database does not restore media, and vice versa: a restored database can point at objects deleted since, and restored media can include objects the database no longer knows about. To recover deleted objects, restore the previous version from the bucket's version history (`aws s3api list-object-versions` / the R2 dashboard). How the app presents a missing object has not been tested.
