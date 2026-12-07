#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -ne 2 ] || [ "$1" != "--confirm" ] || [ ! -r "$2" ]; then
  printf 'Usage: %s --confirm /path/to/backup.dump\n' "$0" >&2
  exit 2
fi
archive="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
source "$(dirname "$0")/common.sh"
current="$(database printenv POSTGRES_DB | tr -d '\r')"
if ! [[ "$current" =~ ^[a-zA-Z_][a-zA-Z_0-9]{0,62}$ ]] ||
   [[ "$current" = postgres || "$current" = template0 || "$current" = template1 ]]; then
  printf 'POSTGRES_DB is not eligible for restore.\n' >&2
  exit 2
fi
database pg_restore --list < "$archive" > /dev/null
stamp="$(date -u +%Y%m%d%H%M%S)_$$"
stage="dashboard_restore_$stamp"
previous="dashboard_previous_$stamp"
database sh -eu -c 'createdb -U "$POSTGRES_USER" --template=template0 "$1"' db "$stage"
trap 'database sh -eu -c '\''dropdb -U "$POSTGRES_USER" --if-exists "$1"'\'' db "$stage"' EXIT

database sh -eu -c 'pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$POSTGRES_USER" -d "$1"' db "$stage" < "$archive"
database sh -eu -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$1" -c "TRUNCATE core_session, core_login_window"' db "$stage"

# Maintenance starts after the candidate database has been restored and validated.
if [ -n "$(compose ps -q --status running backend 2>/dev/null || true)" ]; then
  compose stop backend
fi
database sh -eu -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres -v current="$1" -v stage="$2" -v previous="$3"' db "$current" "$stage" "$previous" <<'SQL'
BEGIN;
ALTER DATABASE :"current" RENAME TO :"previous";
ALTER DATABASE :"stage" RENAME TO :"current";
COMMIT;
SQL
trap - EXIT
printf 'Restore completed. Previous database: %s\n' "$previous"
