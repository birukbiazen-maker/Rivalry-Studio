#!/usr/bin/env bash
# Backup → restore → verify drill. Safe to run against a live database: it only
# reads the source and works in a scratch database it creates and drops.
#   DATABASE_URL=postgresql://... infra/backup/restore-drill.sh
# Checks: every table has exactly the rows of the snapshot the dump was taken
# from; migrations match; the credit ledger is still append-only; CHECK
# constraints still hold. Exits non-zero on any mismatch.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL}"
src="${DATABASE_URL%%\?*}"
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
scratch="rivalry_restore_drill_$(date +%s)"
admin="${src%/*}/postgres"
cleanup() {
  [ -n "${COPROC_PID:-}" ] && kill "$COPROC_PID" 2>/dev/null || true
  psql "$admin" -qc "drop database if exists $scratch" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

counts_sql="select string_agg(format('select %L as t, count(*) as n from public.%I', table_name, table_name), ' union all ' order by table_name) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'"

# Hold one snapshot open so the dump and the source counts see the same data.
coproc PSQL { psql "$src" -Atq; }
echo "begin isolation level repeatable read; select pg_export_snapshot();" >&"${PSQL[1]}"
read -r snapshot <&"${PSQL[0]}"
q=$(psql "$src" -Atc "$counts_sql")
psql "$src" -At -c "begin isolation level repeatable read" -c "set transaction snapshot '$snapshot'" -c "$q order by t" -c "commit" | grep '|' > "$work/source.txt"

dump=$(PG_SNAPSHOT="$snapshot" "$here/backup-db.sh" "$work")
echo "commit;" >&"${PSQL[1]}"
echo "dump: $(du -h "$dump" | cut -f1) ($(wc -l < "$work/source.txt") tables)"

psql "$admin" -qc "create database $scratch"
dst="${src%/*}/$scratch"
TARGET_DATABASE_URL="$dst" "$here/restore-db.sh" "$dump" > /dev/null
psql "$dst" -Atc "$(psql "$dst" -Atc "$counts_sql") order by t" > "$work/restored.txt"

fail=0
if diff -u "$work/source.txt" "$work/restored.txt" > "$work/diff.txt"; then
  echo "ok   row counts match for every table ($(awk -F'|' '{s+=$2} END {print s}' "$work/source.txt") rows)"
else
  echo "FAIL row counts differ:"; cat "$work/diff.txt"; fail=1
fi
src_mig=$(psql "$src" -Atc "select string_agg(migration_name, ',' order by migration_name) from _prisma_migrations where finished_at is not null")
dst_mig=$(psql "$dst" -Atc "select string_agg(migration_name, ',' order by migration_name) from _prisma_migrations where finished_at is not null")
if [ "$src_mig" = "$dst_mig" ]; then echo "ok   migrations match ($(tr ',' '\n' <<< "$dst_mig" | wc -l))"; else echo "FAIL migrations differ"; fail=1; fi
if psql "$dst" -qc "update credit_ledger set amount = amount where id = (select id from credit_ledger limit 1)" > /dev/null 2>&1 \
   && [ "$(psql "$dst" -Atc 'select count(*) from credit_ledger')" != "0" ]; then
  echo "FAIL credit ledger accepted an UPDATE (append-only trigger missing)"; fail=1
else
  echo "ok   credit ledger is append-only"
fi
if psql "$dst" -qc "update credit_accounts set balance = -1 where \"userId\" = (select \"userId\" from credit_accounts limit 1)" > /dev/null 2>&1 \
   && [ "$(psql "$dst" -Atc 'select count(*) from credit_accounts')" != "0" ]; then
  echo "FAIL a negative credit balance was accepted (CHECK constraint missing)"; fail=1
else
  echo "ok   CHECK constraints enforced"
fi
exit $fail
