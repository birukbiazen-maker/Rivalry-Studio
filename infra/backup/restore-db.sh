#!/usr/bin/env bash
# Restores a dump made by backup-db.sh into an EMPTY database.
#   TARGET_DATABASE_URL=postgresql://.../sceneai_restore infra/backup/restore-db.sh backups/sceneai-....dump
# Refuses a database that already has tables, so it can't overwrite live data.
# After restoring, point the API at it and run `prisma migrate deploy` (a no-op
# when the dump is current; applies newer migrations when restoring an old dump).
set -euo pipefail
: "${TARGET_DATABASE_URL:?set TARGET_DATABASE_URL to an empty database}"
dump="${1:?usage: restore-db.sh <file.dump>}"
url="${TARGET_DATABASE_URL%%\?*}"
# -c, not --check: the database's own (Alpine) image only knows the short form.
if [ -f "$dump.sha256" ]; then (cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256" > /dev/null); fi
tables=$(psql "$url" -Atc "select count(*) from information_schema.tables where table_schema = 'public'")
if [ "$tables" != "0" ]; then
  echo "refusing: target database already has $tables tables (restore into an empty database)" >&2
  exit 1
fi
pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname="$url" "$dump"
echo "restored $(psql "$url" -Atc "select count(*) from information_schema.tables where table_schema = 'public'") tables into ${url##*/}"
