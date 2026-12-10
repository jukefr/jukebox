---
name: room-service-and-deploy
description: "Work on Jukebox's two-process Tier B room service (`server/`, `scripts/run-local.mjs`, `public/js/room.js`, `scripts/port-rooms.mjs`) or deploy `box.juke.fr` to the VPS via `scripts/deploy.sh`. Use whenever modifying Socket.IO/room persistence, debugging WebSocket upgrades, migrating rooms, or deploying/rolling back Jukebox."
---

# Jukebox Room Service & VPS Deploy Runbook

Jukebox runs two processes behind one systemd unit (`jukebox.service`): Next.js on loopback `3200` and the Express + Socket.IO room service on loopback `3201`.

## Architecture & Runtime Rules
- [scripts/run-local.mjs](../../../scripts/run-local.mjs) starts Next and [server/index.js](../../../server/index.js), proxies `/api/rooms`, `/healthz`, and `/socket.io` (including WebSocket upgrades, which Next rewrites cannot upgrade), and reads `ROOM_PORT`, `ROOMS_FILE`, `ROOM_HOST`, and `ROOM_HOST_GRACE_MS`.
- Runtime room state lives at `/srv/jukebox/shared/rooms.json` in production (locally `data/rooms.json`, gitignored). Never point two processes at the same file.
- Porting legacy room files requires [scripts/port-rooms.mjs](../../../scripts/port-rooms.mjs) (a raw copy loses rooms on 48h TTL and rewinds paused playback).
- Do not focus landing inputs in [public/js/landing.js](../../../public/js/landing.js) on load — focus only after `pointerdown` on the entry card so the skip link keeps the first tab stop.
- Inject test mode only at server runtime via `JUKEBOX_TEST_MODE=1` ([components/jukebox-room.tsx](../../../components/jukebox-room.tsx)), never via build-time `NEXT_PUBLIC_*` env vars (which bake into `.next/` and disable YouTube/SoundCloud playback; [scripts/smoke.mjs](../../../scripts/smoke.mjs) asserts production `/r/` HTML contains no `__JUKEBOX_TEST__`).

## VPS Deploy (`box.juke.fr`)
Ask before deploying, tagging, or pushing. Because the target VPS is aarch64 and local dev is x86_64, [scripts/deploy.sh](../../../scripts/deploy.sh) ships source and runs `bun install --frozen-lockfile` + `bun run build` remotely per release (Turbopack cannot resolve `next` through a `node_modules` symlink outside the release root). Never swap in the template's standalone deploy script.
```bash
bun run verify
export DEPLOY_HOST=<deploy-host>
DRY_RUN=1 ./scripts/deploy.sh
./scripts/deploy.sh   # only after explicit approval
```
- Deploy ports: `3200` site, `3201` room service (check `ssh "$DEPLOY_HOST" 'ss -ltn'` before changing ports).
- Health check: `curl -fsS https://box.juke.fr/healthz` -> `{"ok":true,"rooms":N}`.
- WebSocket upgrade test:
  ```bash
  curl -i -N -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
    -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: x' \
    'https://box.juke.fr/socket.io/?EIO=4&transport=websocket'
  ```
  Must return `101`.
- Rollback (keeps 5 releases, auto-rolls back on `/healthz` failure):
  ```bash
  ssh "$DEPLOY_HOST" 'ls -1dt /srv/jukebox/releases/* | head -5'
  ssh "$DEPLOY_HOST" 'ln -sfn /srv/jukebox/releases/<previous> /srv/jukebox/current && sudo systemctl restart jukebox'
  ```
- Logs: `ssh "$DEPLOY_HOST" 'journalctl -u jukebox -f'`. Never run `bun update` on the server; update and verify locally first.
- Immediately audit the live deployment against production:
  ```bash
  bun run audit https://box.juke.fr
  ```

## Verification
- `bun run verify` passes locally before deploy.
- After deploy, `curl -fsS https://box.juke.fr/healthz` is healthy, WebSocket upgrade returns `101`, and `bun run audit https://box.juke.fr` exits `0`.
