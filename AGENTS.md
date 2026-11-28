# AGENTS.md

Shared rules for every site built from the **website template** (`~/Projects/Grindset/templates/website`). Read this before touching a
project. The visual system is in `DESIGN.md`; this file covers process, delivery and the things that
are expensive to fix later.

The stack: **Bun + Next.js (App Router) + Bulma + TypeScript**. No Tailwind, no component library,
no CMS.

---

## 0. Starting a new site

```bash
git clone <this repo> ~/Projects/Grindset/apps/<slug>
cd ~/Projects/Grindset/apps/<slug>
rm -rf .git && git init
bun install
bun run init --name "My Site" --domain my-site.example --email hi@my-site.example
bun run dev
```

Then, in order:

1. Replace `app/page.tsx` with the real home page.
2. Edit `app/about`, `app/contact`, `app/privacy`, `app/terms`.
3. Replace `lib/guides.ts` and add the first real guide.
4. Delete `app/styleguide` and `components/demo-tool.tsx` when they stop being useful.
5. Create the GitHub repo and the first release.
6. Deploy to the VPS only after the local build and smoke test pass.

Do not build a second site by copying an existing site's `app/` directory. Copy this template, then
write the new content. Shared structure comes from the template, not from the last project.

---

## 1. Non-negotiables

- **One accent colour per site.** Change tokens, not components.
- **No new design primitives without adding them to `app/styleguide` first.**
- **Every page has metadata** built with `pageMetadata()`. No page ships without a title,
  description and canonical URL.
- **No user-facing prose without the humanizer pass** (§4).
- **Ads are off until AdSense approves the site.** `ads.enabled` stays `false`.
- **Never commit `.env`.** Use `.env.example` for the shape and the server's `shared/.env` for
  production.
- **Tests come first** (§9). `bun run verify` must pass before a commit that changes pages,
  components or `lib/`.

---

## 2. Structure

```
app/                 the two root layouts and the files that are neither
  (en)/              every page, English, unprefixed URLs
  [locale]/          the same pages for the other eleven languages
  layout.tsx         no longer exists; see components/site-shell.tsx
  (en)/r/[code]/     listening room (noindex, client script owns the DOM)
  (en)/guides/       guide index; [slug]/ renders any guide from messages
  global-not-found.tsx  the 404 for a URL that matches no route at all
  og/route.tsx       generated social images
  sitemap.ts         sitemap from routes + lib/guides.ts, per locale
  robots.ts          crawl rules
messages/            en.json is the source of truth; eleven copies for now
components/          shared UI, server-first
  site-shell.tsx     the body both root layouts share
  jukebox-room.tsx   room markup and the DOM hooks used by public/js/room.js
  pages/*.tsx        one body component per page, taking { locale, t }
  language-switcher.tsx  footer, one link per available locale
  browser-messages.tsx   hands a JSON namespace to a browser module
  vanilla-script.tsx loads a browser module after hydration
server/              loopback room service, Express + Socket.IO
  index.js           API, socket events, presence, host transfer
  rooms.js           room state, queue rules, atomic JSON writes
  media.js           provider metadata lookup
  youtube.js         YouTube URL parsing and oEmbed
  soundcloud.js      SoundCloud URL parsing and oEmbed
  fixtures.js        deterministic provider metadata for tests
public/js/           landing.js, room.js, lib.js, i18n.js (vanilla ES modules)
public/vendor/       SortableJS and qrcode-generator plus their licences
lib/                 seo.ts, guides.ts, colocated *.test.ts
scripts/run-local.mjs  starts Next and the room service together
styles/              tokens.css, bulma-theme.css, app.css, jukebox.css
e2e/                 Playwright specs, named *.e2e.ts
site.config.ts       name, domain, nav, footer, ads, analytics
scripts/             init, deploy, smoke, copy-lint, run-local
deploy/              Caddyfile and systemd examples
public/              static files served from /
playwright.config.ts e2e runner, production build, desktop + mobile
```

Rules:

- Server components by default. Add `'use client'` only to the leaf that needs state or effects.
- Pages import `pageMetadata` from `lib/seo.ts`. Do not hand-write `<meta>` tags.
- A page file is a thin route: it resolves the locale, reads the messages, and renders the body
  from `components/pages/`. No copy in a route file.
- Guide slug, date and read time live in `lib/guides.ts`; the prose lives in `messages/en.json` as
  markdown for `<Markdown>`. The list, sitemap and home page all read both.
- Do not import from `app/` into `components/`. The dependency points the other way.

### Internationalisation

Twelve locales, `en zh hi es ar fr bn pt id ur ru de`. English is the default and has no prefix;
everything else lives under `/<code>`. `lib/i18n/` holds the whole mechanism and is shared with the
website template, so keep the four contract files identical across repos: `locales.ts`, `messages.ts`,
`format.ts`, `markdown.tsx` (plus `fill.ts` for `{name}` placeholders and `route.ts` for
`localeContext`).

- `messages/en.json` is the source of truth for every user-visible string. A string that is not in
  there is a bug, including modal copy, toast messages and `aria-label`s.
- The two root layouts exist because `<html lang dir>` varies per locale. Both render
  `components/site-shell.tsx`; neither holds copy.
- A new page is two route files (`app/(en)/x/page.tsx`, `app/[locale]/x/page.tsx`) over one body
  component in `components/pages/`. Add the path to `app/sitemap.ts` too, or it will not be indexed
  in any language.
- Metadata carries `alternates.languages` for every available locale, `og:locale` from
  `LOCALE_INFO`, and `inLanguage` in JSON-LD. Rooms are `noindex` in every locale, always.
- Arabic and Urdu are `rtl`. Write logical CSS properties (`padding-inline-start`, `inset-inline-end`)
  rather than physical ones; the two exceptions are a `translateX` centring, which needs a
  `[dir='rtl']` override, and nothing else.
- Only latin webfonts are loaded. `--font-sans` in `styles/tokens.css` falls through to system faces
  for Chinese, Devanagari, Bengali and Arabic, so do not add a font per script.
- `messages/<code>.json` are byte copies of English until a translation pass replaces them, which is
  why `bun run i18n:check` fails today. It is a pre-deploy gate, not part of `verify`: it fails on a
  missing file, a missing or extra key (nested paths and array lengths included) and a file that is
  still identical to English.

### Jukebox specifics

Jukebox is Tier B: room state is shared, playback runs in each browser. The room service is the only
process that touches room data, and it binds to loopback. `scripts/run-local.mjs` starts Next and the
room service, proxies `/api/rooms`, `/healthz` and `/socket.io` (including the WebSocket upgrade), and
reads `ROOM_PORT`, `ROOMS_FILE`, `ROOM_HOST` and `ROOM_HOST_GRACE_MS`.

- `data/rooms.json` is runtime state. It is gitignored. Never commit it and never point two
  processes at the same file.
- Tests set `ROOMS_FILE` to a temp path and `JUKEBOX_MEDIA_FIXTURES=1`, so they never call YouTube or
  SoundCloud. `playwright.config.ts` uses one worker for the same reason.
- The browser modules preserve the DOM ids in `components/jukebox-room.tsx`: `entry-form`,
  `add-form`, `queue-list`, `name-modal` and the rest. Renaming an id means editing both files.
- The room page is `noindex`. Do not add it to the sitemap.
- Katebox's arcade, beatmaps, model weights and server-side media downloads are out of scope. Do not
  add them back.

---

## 3. Visual coherence

`DESIGN.md` is the specification. The short version:

- IBM Plex Sans for headings and body, JetBrains Mono for labels and code. Headline hierarchy comes
  from size and weight.
- Hairline borders, 3 to 6px radii, no shadows except the consent dialog.
- Sections with 3 to 5.5rem vertical padding. Content max 1120px, prose max 66ch.
- Buttons: 44px tall, square corners, mono label. One primary action per screen.
- Forms: Bulma structure, tokens for colour, accent focus ring.

Before shipping a page, walk the anti-generic checklist in `DESIGN.md` §7. In particular: no
gradient hero, no three identical icon cards, no emoji headings, no stock photography, no invented
testimonials or metrics.

When a project needs a variation, add it to the style guide with a reason. "It looked nice" is not a
reason.

---

## 4. Copy and the humanizer skill

All user-facing prose goes through the **humanizer** skill before it is committed. It is installed
globally at `~/.agents/skills/humanizer` (MIT, by blader) and can be loaded with the `skill` tool,
id `humanizer`.

Workflow:

1. Write the draft.
2. Run the skill on the page or on the text.
3. Apply the rewrite, keeping every fact, number, date and claim.
4. Run `bun run copy-lint`.
5. Read it once out loud.

`copy-lint` flags the obvious tells: em dashes, curly quotes, "seamless", "delve", "elevate",
"unlock", "leverage", "game changer", "not just", "testament to", "robust", "crucial", "pivotal" and
similar. It is a blunt net, not a style guide. Rewrite flagged lines; use `// copy-ok` only when the
word is literally required (for example, quoting an example of bad copy).

House voice:

- State the point first. No staged run-up ("Here's the thing").
- One idea per paragraph. Vary sentence length.
- Use a number when you have one. "Three pages" beats "several pages".
- Name the failure before the fix.
- Do not close a section by repeating it.
- No bold labels on every list item.
- No exclamation marks outside genuine quoted speech.
- If a sentence could appear on any product page, delete it.

Prices, dates and claims must be true. Do not invent a user count, a review or a launch date.

---

## 5. GitHub

### Naming

- Repo and folder: lowercase with hyphens, matching the domain where possible (`slugline`,
  `qr-juke`).
- Never reuse another project's name or an abandoned product's name.
- One repo per site. The template is copied, not forked, so history starts clean.

### Create and publish

```bash
gh repo create <slug> --public --source=. --remote=origin --push
```

Private is fine until launch. Add a description, a homepage URL and the `nextjs` + `bulma` topics.

### Branches and commits

- `main` is always deployable.
- Work on `feat/<slug>` or `fix/<slug>`, merge back with a squash merge.
- Commit subject: imperative, under 72 characters, no trailing period. Body explains why.
- Do not commit build output (`.next/`, `out/`), `node_modules/`, `.env` or editor files.

### Releases

Tag only when the site is live and the deploy succeeded.

```bash
git tag -a v1.0.0 -m "v1.0.0"
git push --tags
gh release create v1.0.0 --generate-notes
```

Secrets for Commands live in the HQ org environment; never in the repo. Public values such as the
AdSense client id are not secrets.

### Housekeeping

- Enable Dependabot alerts and branch protection on `main` once the repo has a second contributor.
- Keep one open issue per planned section of the site. Close them as they ship.

---

## 6. SEO

### Every page

- `pageMetadata({ title, description, path })` from `lib/seo.ts`.
- One `<h1>`. Sentence case headings.
- Title: 50 to 60 characters, useful words first. Description: 120 to 160 characters, written like
  ad copy, not a summary.
- Canonical URL exactly matches the route.
- Internal links from at least two other pages.

### Site

- `app/sitemap.ts` covers static routes and guides. A new top-level route must be added there.
- `app/robots.ts` blocks `/styleguide`, which is `noindex` anyway.
- JSON-LD on the home page (`WebSite`), guides (`Article`) and FAQ (`FAQPage`).
- OG images are generated at `/og?title=...` and referenced by `pageMetadata`.
- Text content must render on the server. Do not put the main copy behind a client component.

### Content

- Ten useful pages before applying for AdSense. "Useful" means a stranger would bookmark it.
- Guides start with the reader's problem, not the product's features.
- No keyword stuffing, no doorway pages, no spun content.
- Images: real screenshots or none. Alt text describes the image, not the keyword.
- Target long-tail queries first. A new site will not rank for the head term.

### After launch

1. Verify the domain in Google Search Console with a DNS TXT record.
2. Submit `/sitemap.xml`.
3. Request indexing for the home page and the first three guides.
4. Watch impressions weekly. Add pages where impressions exist and clicks do not.
5. Keep Core Web Vitals green: LCP under 2.5s, CLS under 0.1, INP under 200ms.

---

## 7. AdSense

Ads are off in `site.config.ts`. Turning them on is deliberate and happens after approval.

### Before applying

- 10+ pages, all linked from the header or footer.
- Privacy policy that mentions advertising cookies, plus terms, about and contact.
- A custom domain with HTTPS, no placeholder text and no broken links.
- Some organic traffic. A site with zero impressions is hard to review.

### Enable

1. Create the ad units in AdSense.
2. Set in production `shared/.env`:
   ```
   NEXT_PUBLIC_ADSENSE_CLIENT=ca-pub-...
   NEXT_PUBLIC_ADSENSE_SLOT_INLINE=...
   NEXT_PUBLIC_ADSENSE_SLOT_FOOTER=...
   ```
3. Set `ads.enabled: true` in `site.config.ts`.
4. Rebuild and deploy. `NEXT_PUBLIC_*` values are compiled in, so this needs a deploy.
5. Replace the placeholder in `public/ads.txt` with the line AdSense gives you.
6. Test consent: accept, decline, reload. Declining must prevent the script from loading.

### Placement

- One slot after the second or third section of a guide, one at the end. Nothing on the home hero.
- Never above a tool, never between a form and its submit button, never as an interstitial.
- If LCP crosses 2.5s on mobile, remove a slot before shrinking the content.

### Policy

- Never click your own ads, never ask anyone to, never buy traffic.
- No paywalls on the core tool. Ads are the business model.
- If rejected, fix content and navigation. Do not switch to a low-quality network.

---

## 8. VPS deploy

**Live at https://box.juke.fr.** One small VPS running Caddy, releases in timestamped folders with a
`current` symlink. Unlike the template's other apps, Jukebox has two processes and the build has to
happen on the server (the box is aarch64, the laptop is x86_64), so `scripts/deploy.sh` here ships
source and builds remotely. Do not replace it with the template's standalone script.

The host, ports and layout are documented in `~/Projects/Grindset/orgs/web/DEPLOYMENT.md`; the short
version:

| | |
|---|---|
| Host | `ssh qr-vps`, user `kate`, `/srv/jukebox` |
| Ports | 3200 site, 3201 room service (loopback only) |
| Unit | `jukebox.service` runs `bun scripts/run-local.mjs` |
| State | `/srv/jukebox/shared/rooms.json`, `/srv/jukebox/shared/.env` (600) |
| Front door | `box.juke.fr` block in `/etc/caddy/Caddyfile` |

3100 is QR Studio. 3000 was Katebox, retired when Jukebox took the host. Check `ss -ltn` before
assuming a port is free — that mistake cost one failed deploy.

### Deploy

```bash
cd ~/Projects/Grindset/apps/jukebox
export DEPLOY_HOST=qr-vps
DRY_RUN=1 ./scripts/deploy.sh
./scripts/deploy.sh
```

The script rsyncs the source into `releases/<timestamp>/`, runs `bun install --frozen-lockfile` and
`bun run build` there, switches `current`, restarts the unit, and polls `/healthz` for 30 seconds. It
rolls back to the previous release if the check fails and keeps 5 releases. Dependencies are installed
per release: Turbopack refuses to resolve `next` through a `node_modules` symlink pointing outside the
release root, so there is no shared tree.

### Rollback

```bash
ssh qr-vps 'ls -1dt /srv/jukebox/releases/* | head -5'
ssh qr-vps 'ln -sfn /srv/jukebox/releases/<previous> /srv/jukebox/current && sudo systemctl restart jukebox'
```

### Operate

- Logs: `ssh qr-vps 'journalctl -u jukebox -f'` (both processes log to the same unit).
- Health: `curl -fsS https://box.juke.fr/healthz` → `{"ok":true,"rooms":N}`.
- Caddy: `ssh qr-vps 'sudo journalctl -u caddy -n 100'`.
- WebSockets: the launcher proxies `/socket.io` including the upgrade. If chat falls back to polling,
  check the upgrade through Caddy first (`curl -i -N -H 'Connection: Upgrade' -H 'Upgrade: websocket'
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: x' https://box.juke.fr/socket.io/?EIO=4\&transport=websocket`
  should answer `101`).
- Backups: `shared/.env` and `shared/rooms.json`. Nothing else holds state.
- Updates: `bun update` locally, `bun run verify`, commit, then deploy. Do not run `bun update` on the
  server.

A restart drops live rooms for a few seconds; clients reconnect and the room state is reloaded from
`rooms.json`. There is no zero-downtime release, and the release cadence does not need one yet.

### Vercel alternative

Remove the `BUILD_STANDALONE` branch from `next.config.ts`, connect the repo to Vercel and skip the
deploy script. Everything else, including ads and SEO, is the same.

---

## 9. Tests and TDD

This template ships to every site you start. A regression here is copied into all of them, and a
broken page on a small ad-supported site is a silent revenue leak. Write the test first.

### The loop

1. **Red.** Write one failing test that describes the behaviour you are about to add. Run it. It
   must fail for the right reason, not because of a typo.
2. **Green.** Write the smallest change that makes it pass. No extra features.
3. **Refactor.** Clean up with the test still green.

A bug fix is not done until there is a test that fails on the old code and passes on the new one.
Name it after the bug (`rejects a guide slug with uppercase letters`), not after the fix.

### Unit tests: Bun's built-in runner

`bun test` discovers `lib/*.test.ts`. No config, no extra dependency.

Put a unit test on anything that is pure or has invariants:

- URL, slug, date and metadata builders in `lib/`.
- Payload and input validation.
- Config consistency: every nav link has a route, every guide has a page file, the sitemap contains
  every guide and excludes the style guide.
- Script logic that parses arguments or rewrites files.

Do not unit test React markup. If it needs a browser to be true, it is an e2e test.

### E2E tests: Playwright

`e2e/*.e2e.ts`. The suffix matters: `bun test` ignores it, Playwright only runs it.

`playwright.config.ts` starts a **production build** on port 3210 and runs every spec twice, once as
desktop Chrome and once as a Pixel 7. Dev-server HMR noise is not allowed to fail the suite.

Cover the user-visible contract, not the implementation:

- Every main route returns 200 and renders its `h1`.
- A real navigation path: home -> guides -> guide.
- Title, description, canonical and OG image on a content page.
- Forms and tools **after hydration** (wait for `data-hydrated` before typing).
- Ads stay off while `ads.enabled` is false.
- No console errors, no horizontal overflow.
- Unknown routes return 404.
- Sitemap and robots respond.

Rules that keep the suite fast and stable:

- Web-first assertions (`expect(locator).toHaveText`), never `waitForTimeout`.
- One behaviour per test. Two assertions about the same interaction are fine.
- Do not assert exact marketing copy unless the copy is the contract. Assert structure, URLs,
  status codes and numbers.
- If a test needs a fixture, create it in the test. No shared mutable state between specs.

### Commands

```bash
bun test                 # unit
bun run test:watch       # unit, watch mode
bun run test:e2e         # Playwright, desktop + mobile
bun run test:e2e:ui      # Playwright UI mode, local only
bun run i18n:check       # translation gate, not yet in verify
bun run verify           # everything below
```

`bun run verify` runs, in order:

```bash
bun run typecheck
bun run copy-lint
bun test
bun run build
bun run smoke
bun run test:e2e
```

### Manual checks before a release

Automated tests do not replace these:

- 360px, 768px and 1440px. No horizontal scroll.
- Keyboard only: skip link, nav, forms, details.
- JavaScript disabled: home and guides still readable.
- Both themes, if the project uses both.
- Lighthouse mobile: performance 90+, accessibility 95+, SEO 100.

### No GitHub Actions

This project stays off GitHub Actions. Do not add `.github/workflows`, Dependabot, or any hosted
CI. The free account minutes are finite and every check runs locally with `bun run verify`.

## 10. Security and environment

- `NEXT_PUBLIC_*` is public. Never put a secret behind that prefix.
- Server code reads secrets from `process.env` only.
- `.env` is gitignored, `chmod 600` on the server.
- Validate and rate-limit anything that accepts input. Static pages have no attack surface; a form
  endpoint does.
- Keep dependencies current. Next and React patch security issues regularly.
- Caddy sets `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy`. Add HSTS once
  HTTPS is confirmed.
- Do not add a CSP that blocks the ad script without listing Google's domains. A broken ad script
  looks like a layout bug.

---

## 11. Definition of done

- [ ] `site.config.ts` has the real name, domain, email and nav.
- [ ] Home page is about the real product, not the template.
- [ ] About, contact, privacy and terms are real text with a real date.
- [ ] Ten or more indexable pages, all linked.
- [ ] Every page has title, description, canonical and OG image.
- [ ] Sitemap and robots correct.
- [ ] No `TODO`, `Lorem ipsum` or placeholder copy in the rendered HTML.
- [ ] Both viewports checked, keyboard checked, no console errors.
- [ ] Unit tests exist for new pure logic, and a regression test exists for every fixed bug.
- [ ] E2E covers the new route or flow.
- [ ] `bun run verify` passes.
- [ ] Lighthouse targets met.
- [ ] GitHub repo created, `main` protected, first release tagged.
- [ ] Deployed over HTTPS with the correct domain.
- [ ] Search Console verified and sitemap submitted.
- [ ] AdSense applied for, or ads deliberately left off and documented.
- [ ] `README.md` describes this specific site, not the template.

---

## 12. Anti-patterns

- Adding Tailwind, shadcn, Radix or a second CSS framework.
- Adding a CMS or a database "for later".
- Inventing metrics, testimonials, logos or user counts.
- Copying another live site's copy or design.
- Shipping a page with no internal links.
- Using `NEXT_PUBLIC_` for a secret.
- Turning ads on before approval, or leaving them on during review of a rejected site.
- Deploying from a laptop without a health check.
- Rewriting the design system per page because "this page is different".
- Writing copy that sounds like a press release. State the fact.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
