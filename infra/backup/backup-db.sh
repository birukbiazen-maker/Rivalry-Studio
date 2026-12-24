#!/usr/bin/env bash
# Logical backup of the SceneAi database (pg_dump custom format).
#   DATABASE_URL=postgresql://... infra/backup/backup-db.sh [out-dir]
# Prints the path of the new dump. Ship it (and its .sha256) to storage that is
# separate from the database host, e.g. a versioned bucket with object lock.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL}"
url="${DATABASE_URL%%\?*}"   # libpq rejects Prisma-only query parameters such as ?schema=
out="${1:-./backups}"
mkdir -p "$out"
file="$out/sceneai-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$file.partial"' EXIT   # a failed dump must not fill the disk, least of all when that is why it failed
pg_dump --format=custom --compress=9 --no-owner --no-privileges ${PG_SNAPSHOT:+--snapshot="$PG_SNAPSHOT"} --dbname="$url" --file="$file.partial"
pg_restore --list "$file.partial" > /dev/null   # fail now if the archive is unreadable
mv "$file.partial" "$file"
(cd "$(dirname "$file")" && sha256sum "$(basename "$file")" > "$(basename "$file").sha256")
echo "$file"
