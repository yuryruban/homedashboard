#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/common.sh"
umask 077
dir="${DASHBOARD_BACKUP_DIR:-backups}"
mkdir -p "$dir"
temp="$(mktemp "$dir/.dashboard.XXXXXXXX")"
trap 'rm -f -- "$temp"' EXIT
suffix="${temp##*.}"
output="$dir/dashboard-$(date -u +%Y%m%dT%H%M%SZ)-$suffix.dump"
database sh -eu -c 'pg_dump -Fc --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$temp"
database pg_restore --list < "$temp" > /dev/null
mv -- "$temp" "$output"
printf '%s\n' "$output"
