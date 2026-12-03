# Jukebox

[![Live](https://img.shields.io/badge/Live-box.juke.fr-2EA44F?style=flat-square)](https://box.juke.fr)
![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-010101?style=flat-square&logo=socketdotio&logoColor=white)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue?style=flat-square)](https://github.com/jukefr/jukebox/blob/main/LICENSE)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white)](https://ko-fi.com/cmoswipe)

A shared YouTube and SoundCloud queue with server-backed rooms. Start a room, send one link, and
everyone adds to the same queue. The host starts playback; each browser runs its own player, so each
person controls their own volume.

This is the v7 listening-room build. It supersedes the v6 pause notes. The QR Studio pageview gate
is waived for this project, and Jukebox search demand is still unverified.

## What it is

Jukebox is a **Tier B** app. Room state has to be shared, so a small server owns the queue and the
playback anchor. Playback does not run on the server: each browser runs the official YouTube IFrame
player or SoundCloud Widget and corrects drift against the host. There is no server-side media
download, no re-streaming, and no account system.

There is no GitHub Actions or hosted CI. Every check runs locally.

- Room codes are six characters. Invite links and QR codes point at `/r/<CODE>`.
- Anyone with the link can add a YouTube video or one SoundCloud track, reorder, and shuffle.
- The host controls play, pause, seek, skip and "play now". A guest can remove their own items.
- The room file is atomic JSON on disk and survives a restart. Rooms expire after 48 hours idle.
- Presence, host transfer, playback anchors and the queue rules are pushed over Socket.IO.

The port is limited to listening rooms. Katebox's arcade, beatmaps, model weights and server-side
media downloads are out of scope.

The interface sets headings and body in IBM Plex Sans and labels and code in JetBrains Mono. Both
are self-hosted through `next/font`.

## Develop

```bash
bun install
bun run dev
```

Open <http://localhost:3000>. `bun run dev` starts the launcher: Next on port 3000 and the loopback
room service on port 3101. The site loads from Next; the launcher proxies `/api/rooms`, `/healthz` and
`/socket.io` to the room service, including the WebSocket upgrade. `next.config.ts` declares the same
mapping as rewrites for a plain `next start` behind the default port.

```bash
bun run build      # production build
bun run start      # launcher against the production build
bun run smoke      # page checks plus the room contract on both transports
bun run test:e2e   # Playwright, desktop and mobile
bun run i18n:check # translation gate, not yet part of verify
bun run verify     # typecheck, copy-lint, unit, build, smoke, e2e
```

## Languages

The site and the room speak twelve languages: `en zh hi es ar fr bn pt id ur ru de`. English is the
default and keeps the bare URLs (`/faq`); every other locale is prefixed (`/fr/faq`, `/ar/r/ABC234`).
Arabic and Urdu render right to left.

Every visible string lives in `messages/en.json`, namespaced per page plus a `room` namespace the
browser module reads from a `<script type="application/json">` tag the room page emits. Adding a
string means adding a key, and the English catalogue is the source of truth.

`messages/<code>.json` are currently byte copies of English, because translation is a separate pass.
`bun run i18n:check` reports that and exits non-zero; it becomes the pre-deploy gate once the
catalogues are real.

The launcher accepts `--port`, `--room-port`, `--hostname` and `--dev`. Environment variables are in
`.env.example`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Public site port |
| `ROOM_PORT` | `3101` | Loopback room service port |
| `ROOM_HOST` | `127.0.0.1` | Room service bind address |
| `ROOMS_FILE` | `data/rooms.json` | Room persistence file |
| `ROOM_HOST_GRACE_MS` | `30000` | Delay before an absent host is replaced |
| `JUKEBOX_MEDIA_FIXTURES` | unset | Test only: deterministic provider metadata |

## Room storage

The room service writes `data/rooms.json` (or `ROOMS_FILE`) with a temporary file and a rename, so a
crash cannot leave a partial JSON document. The file contains room codes, display names, random
user ids, queue items and the playback anchor. It is ignored by git and must not be committed.

Tests use a temporary file under `.playwright/` or the system temp directory. Two processes must not
point at the same room file at once; the launcher owns the file and the queue serialises work per
room.

A production backup only needs `shared/.env` and the room file. There is no database.

## Provenance

The listening-room code was ported from Katebox at commit
`dc12a3f49e8b60dd3498591c419a1e9952a3e152`. Katebox is first-party code; reuse and adaptation for
Jukebox are authorised by the rights holder. See `THIRD_PARTY_NOTICES.md` for the record, the two
vendored MIT libraries and their licences.

## Before launch

- Domain is live at <https://box.juke.fr> (`site.config.ts`, contact `code@juke.fr`).
- Run `bun run verify`.
- Decide whether ads stay off. They are off in `site.config.ts` until AdSense approves the site.
- No tag or release yet.

## Porting rooms from Katebox

Rooms are compatible: Jukebox's room store is a port of Katebox's, and both files are
`{ version: 1, rooms: [...] }`. What does not carry over is time, so use the script rather than copying
the file:

```bash
node scripts/port-rooms.mjs <katebox-rooms.json> --out data/rooms.json
```

It refreshes `updatedAt` (the store prunes rooms untouched for 48 hours at load, so a file copied days
later would vanish), advances a playing anchor to the port moment so a paused room resumes where the
listeners left it, drops rooms whose current video no longer validates instead of loading a broken
player, and prints every room it skipped. Passing `--now` pins the port moment, which is what the test
does.

Port with the room service stopped and then restart it, otherwise the running process overwrites the
file on its next save.

The ported host keeps its Katebox id, so the returning host shows up as a different user and takes the
room over after the 30 second grace: join, and the host role transfers. `host:claim` on the socket does
the same thing immediately.

## Support

If Jukebox is useful to you, you can support it on [Ko-fi](https://ko-fi.com/cmoswipe).
