#!/usr/bin/env bash
# Release one build to a VPS over SSH.
#
# Required env:
#   DEPLOY_HOST   deploy@203.0.113.10
#   DEPLOY_PATH   /srv/my-site
#   SERVICE_NAME  my-site
#
# Optional:
#   HEALTH_URL    http://127.0.0.1:3000/   (checked on the server after restart)
#   KEEP_RELEASES 10
#   DRY_RUN       1 to build and print, but not touch the server
#   SSH_OPTS      extra ssh flags
#
# Layout on the server:
#   $DEPLOY_PATH/releases/<timestamp>/{server.js,.next,node_modules,public}
#   $DEPLOY_PATH/current -> releases/<timestamp>
#   $DEPLOY_PATH/shared/.env
#
# The systemd unit runs `bun server.js` from $DEPLOY_PATH/current.

set -euo pipefail

: "${DEPLOY_HOST:?set DEPLOY_HOST, e.g. deploy@203.0.113.10}"
: "${DEPLOY_PATH:?set DEPLOY_PATH, e.g. /srv/my-site}"
: "${SERVICE_NAME:?set SERVICE_NAME, e.g. my-site}"

HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/}"
KEEP_RELEASES="${KEEP_RELEASES:-10}"
SSH_OPTS="${SSH_OPTS:--o BatchMode=yes -o ConnectTimeout=10}"
DRY_RUN="${DRY_RUN:-0}"

cd "$(dirname "$0")/.."

release="$(date -u +%Y-%m-%dT%H-%M-%S)"
remote_release="$DEPLOY_PATH/releases/$release"

echo "==> building"
BUILD_STANDALONE=1 bun run build

echo "==> release $release"

if [[ "$DRY_RUN" == "1" ]]; then
  echo "dry run, would upload to $DEPLOY_HOST:$remote_release"
  echo "  .next/standalone/ -> $remote_release/"
  echo "  .next/static/     -> $remote_release/.next/static/"
  echo "  public/           -> $remote_release/public/"
  exit 0
fi

echo "==> preparing remote directory"
ssh $SSH_OPTS "$DEPLOY_HOST" "mkdir -p '$remote_release/.next' '$remote_release/public' '$DEPLOY_PATH/shared'"

echo "==> uploading"
rsync -az --delete .next/standalone/ "$DEPLOY_HOST:$remote_release/"
rsync -az --delete .next/static/ "$DEPLOY_HOST:$remote_release/.next/static/"
rsync -az --delete public/ "$DEPLOY_HOST:$remote_release/public/"

previous="$(ssh $SSH_OPTS "$DEPLOY_HOST" "readlink -f '$DEPLOY_PATH/current' 2>/dev/null || true")"

echo "==> switching symlink and restarting $SERVICE_NAME"
ssh $SSH_OPTS "$DEPLOY_HOST" "ln -sfn '$remote_release' '$DEPLOY_PATH/current' && sudo systemctl restart '$SERVICE_NAME'"

echo "==> waiting for $HEALTH_URL"
healthy=0
for _ in $(seq 1 20); do
  if ssh $SSH_OPTS "$DEPLOY_HOST" "curl -fsS -o /dev/null --max-time 3 '$HEALTH_URL'"; then
    healthy=1
    break
  fi
  sleep 1
done

if [[ "$healthy" != "1" ]]; then
  echo "!! health check failed" >&2
  ssh $SSH_OPTS "$DEPLOY_HOST" "journalctl -u '$SERVICE_NAME' -n 40 --no-pager" >&2 || true

  if [[ -n "$previous" ]]; then
    echo "==> rolling back to $previous" >&2
    ssh $SSH_OPTS "$DEPLOY_HOST" "ln -sfn '$previous' '$DEPLOY_PATH/current' && sudo systemctl restart '$SERVICE_NAME'" || true
  fi
  exit 1
fi

echo "==> pruning old releases (keeping $KEEP_RELEASES)"
ssh $SSH_OPTS "$DEPLOY_HOST" "ls -1dt '$DEPLOY_PATH/releases'/* 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf"

echo "==> live: $HEALTH_URL (release $release)"
