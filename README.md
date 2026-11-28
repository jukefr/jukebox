# Jukebox

A planned Katebox rebuild for shared YouTube and SoundCloud queues, with browser playback and server-backed room state.

Built from the GrindApp web bootstrap. Read `AGENTS.md` before changing anything.

## Develop

```bash
bun install
bun run dev
```

Open <http://localhost:3000>. The site config is `site.config.ts`; design tokens are in
`styles/tokens.css`.

## Before launch

- Replace the demo home page in `app/page.tsx` with the real tool.
- Replace the demo guides in `lib/guides.ts` with pages for this product.
- Edit `app/about`, `app/contact` and the legal pages.
- Delete `app/styleguide` when it is no longer useful.
- Run `bun run verify`.
