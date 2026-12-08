#!/usr/bin/env bash
set -euo pipefail

cd /var/www/homedashboard
state="${STATE_DIRECTORY:?Run via homedashboard-deploy.service}"
repository="${DASHBOARD_GITHUB_REPOSITORY:?Set DASHBOARD_GITHUB_REPOSITORY}"
public_url="${DASHBOARD_PUBLIC_URL:?Set DASHBOARD_PUBLIC_URL}"

exec 9>"$state/deploy.lock"
flock -n 9 || exit 0

git fetch --no-tags origin refs/heads/main
target="$(git rev-parse --verify FETCH_HEAD)"
if [[ -f "$state/deployed" && "$(<"$state/deployed")" == "$target" ]]; then
  exit 0
fi
if [[ -f "$state/failed" && "$(<"$state/failed")" == "$target" ]]; then
  printf 'Deployment of %s failed previously. Inspect the journal before retrying.\n' "$target"
  exit 0
fi

runs="$(curl -fsS --max-time 20 \
  "https://api.github.com/repos/$repository/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=$target&per_page=10")"
if ! python3 -c '
import json, sys

sha = sys.argv[1]
runs = json.load(sys.stdin)["workflow_runs"]
sys.exit(not any(
    run["head_sha"] == sha and run["head_branch"] == "main"
    and run["event"] == "push" and run["conclusion"] == "success"
    for run in runs
))
' "$target" <<< "$runs"; then
  printf 'Waiting for successful GitHub CI for %s.\n' "$target"
  exit 0
fi

test "$(git symbolic-ref --short HEAD)" = main
test -z "$(git status --porcelain)"
git merge --ff-only "$target"
test "$(git rev-parse HEAD)" = "$target"

printf 'Deploying %s.\n' "$target"
if bash infrastructure/scripts/update.sh && \
  curl -fsS --max-time 15 "$public_url/" -o /dev/null && \
  curl -fsS --max-time 15 "$public_url/api/health"; then
  printf '%s\n' "$target" > "$state/deployed.next"
  mv "$state/deployed.next" "$state/deployed"
  printf '\nDeployed %s.\n' "$target"
else
  printf '%s\n' "$target" > "$state/failed"
  exit 1
fi
