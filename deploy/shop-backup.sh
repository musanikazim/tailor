#!/bin/sh
# Both jobs publish a health timestamp only after a successful snapshot.
set -eu
umask 077
mkdir -p /backup
case "$1" in
  database)
    stamp=$(date -u +%Y%m%d-%H%M%S)
    pg_dump -Fc --no-password -f /backup/pending.tmp tailor
    pg_restore --list /backup/pending.tmp >/dev/null
    mv /backup/pending.tmp "/backup/$stamp.dump"
    daily="/backup/${stamp%-*}.daily"
    if [ ! -f "$daily" ]; then
      cp "/backup/$stamp.dump" "$daily.tmp"
      mv "$daily.tmp" "$daily"
    fi
    find /backup -type f -name '*.dump' -mmin +90 -delete
    find /backup -type f -name '*.daily' -mtime +30 -delete
    ;;
  files)
    # Uploaded objects have immutable keys. Do not propagate accidental deletions.
    rclone copy "shop:$STORAGE_BUCKET" /backup/objects --immutable --checkers 4 --transfers 2
    ;;
  *) exit 2 ;;
esac
date -u +%s > /backup/last-success
echo "$1 backup completed at $(date -u)"
