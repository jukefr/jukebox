# V7 verification, 28 November 2026

Branch: `hq/jukebox-4a2b9865adab`. Nothing was pushed, tagged or deployed.

## Automated

`bun run verify` passed:

- `bun run typecheck`: no errors.
- `bun run copy-lint`: clean.
- `bun test`: 21 tests, 0 failures.
- `bun run build`: production build, 17 routes.
- `bun run smoke`: 100 checks, 0 failures. Covers page output, room creation, guest join,
  cross-client queue updates, duplicates, host permissions, playback pause, reorder, shuffle,
  SoundCloud metadata, host disconnect, host handoff and persistence after a launcher restart.
  Socket.IO is checked on both `websocket` and `polling`.
- `bun run test:e2e`: 32 tests, 0 failures, desktop Chrome and Pixel 7. Covers room creation,
  invite join, cross-client queue sync, host permissions, reconnect, keyboard reorder and host
  handoff.

## Manual

- Layout at 360, 768 and 1440 pixels: no horizontal overflow on the home page or a room.
- Keyboard: tab order reaches the room code, presence, shuffle, QR invite, add field and add
  button. Focused queue grips move items with the arrow keys.
- Real providers, two browser contexts: YouTube iframe loaded for `aqz-KE-bpKQ`; SoundCloud
  Widget loaded for `forss/flickermood` with the artwork stage visible.

## Limits

- Tests use deterministic provider fixtures. The real provider check was manual, in this
  environment, and is not part of `verify`.
- Drag and drop was verified by the presence of SortableJS and the server reorder contract; the
  automated e2e uses the keyboard path. A real pointer drag was not automated.
- `site.config.ts` still uses `https://jukebox.example` and `hello@jukebox.example`. The real
  domain and contact address are a boss decision.
- The Jukebox wiki lives outside this worktree, so this note is the local record.
