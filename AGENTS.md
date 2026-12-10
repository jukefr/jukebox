# AGENTS.md — Jukebox

Bun + Next 16 + loopback room service (`scripts/run-local.mjs`) + Bulma (`DESIGN.md`, Overprint theme; no Tailwind/CMS/DB). Docs: `node_modules/next/dist/docs/`.

## Commands
- Dev / unit: `bun run dev` / `bun test <path>`
- Checks / gate: `bun run typecheck && bun run copy-lint && bun run i18n:check` / `bun run verify`

## Guardrails
- Only room service writes `data/rooms.json` (gitignored); tests use temp `ROOMS_FILE` + `JUKEBOX_MEDIA_FIXTURES=1`.
- Sync DOM IDs between `components/jukebox-room.tsx` and `public/js/room.js`; no landing input autofocus.
- `/r/[code]` stays `noindex` and out of `app/sitemap.ts`; no Katebox arcade, beatmaps, models, or downloads.
- Copy in `messages/en.json` (`localePath()`, `pageMetadata()`); `ads.enabled = false`; no `app/` imports in `components/`; keep aarch64 `scripts/deploy.sh`.
