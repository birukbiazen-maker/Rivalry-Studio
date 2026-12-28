#!/usr/bin/env bash
# Runs in the `backup` container: one checked dump a night (BACKUP_HOUR_UTC, default 01:00 UTC,
# 4 in the morning in Addis Ababa), and one at once when the newest is over a day old. Dumps older
# than two weeks are deleted, but only after a new one succeeded.
set -uo pipefail
dir=/backups
hour=$((10#${BACKUP_HOUR_UTC:-1}))

pause() { sleep "$1" & wait $!; }
trap 'exit 0' TERM INT

run() {
  bash /scripts/backup-db.sh "$dir" || return 1
  find "$dir" -name 'sceneai-*.dump*' -mtime +14 -delete
}

# Not `find | grep -q`: grep leaves at the first file, and with pipefail that sometimes reads as "none".
fresh() { [ -n "$(find "$dir" -name 'sceneai-*.dump' -mmin -1440)" ]; }

fresh || until run; do echo "backup failed, trying again in 15 minutes" >&2; pause 900; done
while true; do
  now=$(date -u +%s)
  wait_for=$(( (hour * 3600 - now % 86400 + 86400) % 86400 ))
  pause $(( wait_for == 0 ? 86400 : wait_for ))
  until run; do echo "backup failed, trying again in 15 minutes" >&2; pause 900; done
done
