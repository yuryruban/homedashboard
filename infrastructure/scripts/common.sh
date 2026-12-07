#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
compose() { docker compose -f "${DASHBOARD_COMPOSE_FILE:-docker-compose.yml}" "$@"; }
database() { compose exec -T db sh -eu -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec "$@"' db "$@"; }
