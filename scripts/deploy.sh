#!/usr/bin/env bash
# Release Jukebox to the VPS over SSH.
#
# Jukebox is not the template's standalone single-process app: one process
# (scripts/run-local.mjs) owns Next and the room service, and the build has to
# happen on the target architecture. So this script ships source and builds in
# the release directory, dependencies included: Turbopack refuses to compile
# through a node_modules symlink that points outside the release root.
#
# Required env:
#   DEPLOY_HOST   kate@203.0.113.10
#
# Optional:
#   DEPLOY_PATH   /srv/jukebox
#   SERVICE_NAME  jukebox
#   HEALTH_URL    http://127.0.0.1:3200/healthz   (proxied to the room service)
#   KEEP_RELEASES 5
#   DRY_RUN       1 to print what would happen
#   SSH_OPTS      extra ssh flags
#
# Layout on the server:
#   $DEPLOY_PATH/releases/<timestamp>/       source, .next built there
#   $DEPLOY_PATH/current -> releases/<timestamp>
#   $DEPLOY_PATH/shared/rooms.json           room state (never in a release)
#   $DEPLOY_PATH/shared/.env                 production environment, mode 600
#
# The systemd unit runs `bun scripts/run-local.mjs` from $DEPLOY_PATH/current.

set -euo pipefail

: "${DEPLOY_HOST:?set DEPLOY_HOST, e.g. kate@203.0.113.10}"

DEPLOY_PATH="${DEPLOY_PATH:-/srv/jukebox}"
SERVICE_NAME="${SERVICE_NAME:-jukebox}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3200/healthz}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
SSH_OPTS="${SSH_OPTS:--o BatchMode=yes -o ConnectTimeout=10}"
DRY_RUN="${DRY_RUN:-0}"

cd "$(dirname "$0")/.."

release="$(date -u +%Y-%m-%dT%H-%M-%S)"
remote_release="$DEPLOY_PATH/releases/$release"
remote() { ssh $SSH_OPTS "$DEPLOY_HOST" "$@"; }

echo "==> release $release"

if [[ "$DRY_RUN" == "1" ]]; then
  echo "dry run, would upload the source to $DEPLOY_HOST:$remote_release,"
  echo "install dependencies and build in $remote_release,"
  echo "switch $DEPLOY_PATH/current and restart $SERVICE_NAME"
  exit 0
fi

echo "==> preparing remote directory"
remote "mkdir -p '$remote_release' '$DEPLOY_PATH/shared'"

echo "==> uploading source"
rsync -az --delete \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude 'data' \
  --exclude 'test-results' \
  --exclude 'playwright-report' \
  --exclude '.playwright' \
  --exclude '.hallmark' \
  --exclude '*.sync-conflict-*' \
  --exclude '*.tsbuildinfo' \
  ./ "$DEPLOY_HOST:$remote_release/"

echo "==> installing dependencies into the release"
remote "cd '$remote_release' && export PATH=\"\$HOME/.bun/bin:\$PATH\" && bun install --frozen-lockfile"

echo "==> building on the server"
remote "cd '$remote_release' && export PATH=\"\$HOME/.bun/bin:\$PATH\" && NODE_ENV=production PORT=3200 ROOM_PORT=3201 bun run build"

previous="$(remote "readlink -f '$DEPLOY_PATH/current' 2>/dev/null || true")"
# readlink -f echoes the path itself when the symlink does not exist yet.
if [[ "$previous" == "$DEPLOY_PATH/current" ]]; then
  previous=""
fi

echo "==> switching symlink and restarting $SERVICE_NAME"
remote "ln -sfn '$remote_release' '$DEPLOY_PATH/current' && sudo systemctl restart '$SERVICE_NAME'"

echo "==> waiting for $HEALTH_URL"
healthy=0
for _ in $(seq 1 30); do
  if remote "curl -fsS -o /dev/null --max-time 3 '$HEALTH_URL'"; then
    healthy=1
    break
  fi
  sleep 1
done

if [[ "$healthy" != "1" ]]; then
  echo "!! health check failed" >&2
  remote "sudo journalctl -u '$SERVICE_NAME' -n 40 --no-pager" >&2 || true

  if [[ -n "$previous" && "$previous" != "$remote_release" ]]; then
    echo "==> rolling back to $previous" >&2
    remote "ln -sfn '$previous' '$DEPLOY_PATH/current' && sudo systemctl restart '$SERVICE_NAME'" || true
  fi
  exit 1
fi

echo "==> pruning old releases (keeping $KEEP_RELEASES)"
remote "ls -1dt '$DEPLOY_PATH/releases'/* 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf"

echo "==> live: $HEALTH_URL (release $release)"
