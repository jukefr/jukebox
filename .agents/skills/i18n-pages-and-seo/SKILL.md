---
name: i18n-pages-and-seo
description: "Add or edit localized pages, guides, vanilla-JS room strings, metadata, and translations across Jukebox's 12 locales (`messages/*.json`, `app/(en)/`, `app/[locale]/`, `components/pages/`, `components/browser-messages.tsx`, `lib/i18n/`, `public/js/i18n.js`). Use whenever adding routes/guides, editing user-facing copy, or checking RTL and SEO rules in `apps/jukebox`."
---

# Jukebox Pages, i18n & SEO Workflow

Jukebox serves 12 translated locales (`en zh hi es ar fr bn pt id ur ru de`) with English unprefixed at `/` and other locales under `/<code>`.

## Architecture & Contracts
- **Two route trees, one body:** Each page has thin route files in [app](../../../app) (`(en)` and `[locale]` groups) rendering one shared body component in [components/pages](../../../components/pages). No copy inside route files.
- **Single string source:** Every user-visible string (including modals, toasts, and `aria-label`s) belongs in [messages/en.json](../../../messages/en.json) and all 11 translated catalogs. Vanilla browser modules under [public/js](../../../public/js) receive their JSON namespace via [components/browser-messages.tsx](../../../components/browser-messages.tsx) and [public/js/i18n.js](../../../public/js/i18n.js).
- **Shared i18n contract:** Keep [lib/i18n](../../../lib/i18n) shared modules (`locales.ts`, `messages.ts`, `format.ts`, `markdown.tsx`) aligned with `templates/website` (`route.ts` is Jukebox-specific).
- **Guide metadata & SEO:** Guide slug, date, and read time live in [lib/guides.ts](../../../lib/guides.ts); prose lives in `messages/*.json`. Build metadata with `pageMetadata()` in [lib/seo.ts](../../../lib/seo.ts) (canonical, `alternates.languages`, `og:locale`, JSON-LD `inLanguage`). Register new top-level routes in [app/sitemap.ts](../../../app/sitemap.ts), but keep listening rooms (`/r/[code]`) `noindex` and out of the sitemap.
- **RTL & fonts:** Arabic and Urdu are RTL. Use CSS logical properties (`padding-inline-start`, `inset-inline-end`), reserving `[dir='rtl']` overrides only for physical `translateX` centring. Do not add per-script webfonts.
- **Prose & visual bar:** Run new prose through the global `humanizer` skill and follow the locked Overprint system in [DESIGN.md](../../../DESIGN.md) ([styles/tokens.css](../../../styles/tokens.css), `newsprint` light default / `black-stock` dark). Keep `ads.enabled` `false` in [site.config.ts](../../../site.config.ts) until AdSense approval.

## Verification
```bash
bun run i18n:check
bun run copy-lint
bun run verify
```
Confirm all 12 catalogs match `messages/en.json`, zero room URLs appear in the sitemap, and desktop + mobile E2E pass.
