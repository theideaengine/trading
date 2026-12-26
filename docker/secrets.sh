#!/bin/sh
# Makes the passwords and keys of this installation once and keeps them in a Docker volume. Each service then gets a
# volume of its own with only the files it needs. Runs on every start, so an installation made before this split keeps
# its keys and gets the copies.
set -eu
umask 022
cd "${SECRETS_DIR:-/run/tradingdesk}"
share="${SHARE_DIR:-/run/share}"
for name in postgres_password app_db_password redis_password jwt_secret cron_secret; do
  [ -s "$name" ] || { head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$name.tmp" && mv "$name.tmp" "$name"; }
done
give() {
  to="$share/$1"
  shift
  for name in "$@"; do
    cp "$name" "$to/$name.tmp" && mv "$to/$name.tmp" "$to/$name"
  done
}
give db postgres_password app_db_password
give migrate postgres_password
give redis redis_password
give app app_db_password redis_password jwt_secret cron_secret
