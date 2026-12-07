#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/common.sh"

# Build first so any build failure leaves a running installation available.
compose --profile ops build backend frontend migrate
compose up -d --wait db
if [ -n "$(compose ps -q --status running backend)" ]; then
  compose stop backend
fi
# An existing release needs a backup even when its backend is already stopped.
existing="$(database sh -eu -c 'psql -X -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' db \
  "SELECT to_regclass('public._prisma_migrations') IS NOT NULL")"
if [ "$existing" = t ]; then
  bash infrastructure/scripts/backup.sh
fi
compose --profile ops run --rm migrate
compose up -d --wait backend frontend
