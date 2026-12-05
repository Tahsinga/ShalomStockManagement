#!/usr/bin/env bash
# backup-db.sh — dump the crunchnum database to /srv/backups, keep 14 days.
# Usage: backup-db.sh        (runs every night at 02:00 from /etc/cron.d/crunchnum-backup)
set -euo pipefail
cd /tmp
DIR=/srv/backups
FILE="$DIR/crunchnum_$(date +%Y-%m-%d_%H%M).dump"
sudo -u postgres pg_dump -Fc -d crunchnum -f "$FILE"
find "$DIR" -name "crunchnum_*.dump" -mtime +14 -delete
echo "OK: $FILE ($(du -h "$FILE" | cut -f1))"
