#!/bin/sh
# Nightly PostgreSQL dumps with rotation: 14 daily and 8 weekly (Sundays). Runs about every 24 hours
# from container start. Restore steps are in docs/operations.md.
set -eu

DAILY_KEEP_DAYS="${BACKUP_DAILY_KEEP_DAYS:-14}"
WEEKLY_KEEP_DAYS="${BACKUP_WEEKLY_KEEP_DAYS:-56}"
mkdir -p /backups/daily /backups/weekly

export PGPASSWORD="$(cat /run/secrets/db_password)"

sleep "${BACKUP_FIRST_DELAY_SECONDS:-60}"
while true; do
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  file="/backups/daily/mastermind-${stamp}.dump"
  if pg_dump -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --file="${file}.partial"; then
    mv "${file}.partial" "$file"
    echo "backup written: $file"
    if [ "$(date -u +%u)" = "7" ]; then
      cp "$file" "/backups/weekly/mastermind-${stamp}.dump"
    fi
  else
    rm -f "${file}.partial"
    echo "backup FAILED at ${stamp}" >&2
  fi
  find /backups/daily -name '*.dump' -mtime +"$DAILY_KEEP_DAYS" -delete
  find /backups/weekly -name '*.dump' -mtime +"$WEEKLY_KEEP_DAYS" -delete
  sleep 86400
done
