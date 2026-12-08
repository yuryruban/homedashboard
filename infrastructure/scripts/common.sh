#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
compose() {
  local files=(-f "${DASHBOARD_COMPOSE_FILE:-docker-compose.yml}")
  if [[ -n "${DASHBOARD_COMPOSE_OVERRIDE:-}" ]]; then
    files+=(-f "$DASHBOARD_COMPOSE_OVERRIDE")
  fi
  docker compose "${files[@]}" "$@"
}
database() { compose exec -T db sh -eu -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec "$@"' db "$@"; }
