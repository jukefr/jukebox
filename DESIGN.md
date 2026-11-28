# Design system

Every site built from this template should be recognisable as part of the same family at a glance,
without looking like the same site twice. The family traits are type, one accent, hairline borders,
mono labels and generous space. Everything else is the project's own.

This file is the source of truth for visual decisions. `app/styleguide` renders the same components
so you can check them in a browser.

---

## 1. The five rules

1. **One sans family, mono labels.** IBM Plex Sans for headings and body, JetBrains Mono for anything
   you would type: labels, numbers, nav, code. Headline hierarchy comes from size and weight.
2. **One accent per site.** Lime is the default. Replace the accent tokens, not individual
   components. If two things on a screen are accented, neither reads as special.
3. **Hairlines, not shadows.** Borders define structure. The only shadow in the system is the
   consent dialog.
4. **Space is the layout.** Sections breathe. A page is a column of content with a clear rhythm,
   not a dashboard of boxes.
5. **Type carries the brand.** No hero illustrations, no stock photos, no gradient blobs. If a page
   needs an image, it should be a real screenshot or a real photograph.

---

## 2. Tokens

All values live in `styles/tokens.css`. Components must not invent colours, sizes or spacing.

### Colour

| Token | Dark | Light | Use |
|---|---|---|---|
| `--c-bg` | `#17181c` | `#f6f2e9` | page background |
| `--c-bg-deep` | `#121317` | `#efeade` | footer, code blocks |
| `--c-surface` | `#1d1f25` | `#fffdf8` | inputs, cards, raised cells |
| `--c-surface-alt` | `#24262e` | `#f1ece1` | hover, inline code |
| `--c-line` | `#33363f` | `#dcd5c5` | default border |
| `--c-line-soft` | `#282b33` | `#e8e2d5` | internal dividers |
| `--c-text` | `#e9e8e1` | `#1c1b17` | body |
| `--c-text-strong` | `#fbfaf4` | `#0f0f0c` | headings |
| `--c-muted` | `#9a9cab` | `#5f5d55` | secondary copy |
| `--c-faint` | `#717485` | `#85827a` | labels, meta |
| `--c-accent` | `#c8f56a` | `#3f6b00` | links, primary button, markers |
| `--c-accent-ink` | `#161a0b` | `#f8ffe9` | text on accent |
| `--c-warn` | `#f2c14e` | `#8a5a00` | warnings |
| `--c-danger` | `#ef7a6f` | `#a32a20` | errors |
| `--c-ok` | `#7ee0a8` | `#1f6b3d` | success |

Rules:

- Body text uses `--c-text`, never pure white or pure black.
- `--c-faint` is for labels and meta only. It is not a body colour.
- Links are accent with a 1px underline offset by `0.18em`.
- Do not add a second accent hue. Pink, warn, danger and ok are status colours, not decoration.

### Type

| Token | Size | Use |
|---|---|---|
| `--text-xs` | 0.75rem | labels, meta, table heads |
| `--text-sm` | 0.85rem | nav, buttons, captions |
| `--text-base` | 1rem | body |
| `--text-md` | 1.125rem | card titles |
| `--text-lg` | 1.375rem | h3 |
| `--text-xl` | 1.75rem | small section heads |
| `--text-2xl` | 2.25rem | h2 |
| `--text-3xl` | `clamp(2.6rem, 5vw, 4rem)` | h1 |

- Headings: 1.04 line height for h1, `-0.02em` tracking, max 15 to 20 characters per line.
- Prose: 66ch, 1.72 line height, 1.02rem.
- Never justify text. Never centre more than two lines.
- Italic is for one phrase per headline. It is not for emphasis inside body copy.

### Spacing and shape

- Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 96px.
- Section padding: `clamp(3rem, 7vw, 5.5rem)`.
- Border radius: 3px small, 6px default, 10px large. Pills only for tags.
- Buttons and inputs are 44px tall. Small buttons are 34px.
- Maximum page width: 1120px. Prose: 760px.

---

## 3. Components

| Component | Path | Use |
|---|---|---|
| `Hero` | `components/hero.tsx` | Page opener: eyebrow, h1, lede, actions, optional facts list |
| `SectionHead` | `components/section-head.tsx` | Section title plus one-line description, optional action link |
| `Article` | `components/article.tsx` | Guide and policy pages: back link, title, meta, prose |
| `GuideList` | `components/guide-list.tsx` | Two-column list of guides from `lib/guides.ts` |
| `AdSlot` | `components/ad-slot.tsx` | Renders nothing while ads are off |
| `JsonLd` | `components/json-ld.tsx` | Structured data |
| `SiteHeader` / `SiteFooter` | `components/` | Shared chrome, driven by `site.config.ts` |

CSS primitives:

- `.wrap`, `.wrap--prose`: page widths.
- `.section`: vertical padding plus a top rule.
- `.grid` + `.grid--2` / `.grid--3`: hairline grid. Children are `.cell`.
- `.card`: a clickable box. If it is not a link, use a cell.
- `.prose`: long-form typography.
- `.faq`: native `<details>` list.
- `.callout`: one aside per section.
- `.ad-slot`: reserved ad area with a label.

Bulma is used for `.field`, `.label`, `.control`, `.input`, `.textarea`, `.select`, `.checkbox`,
`.button`, `.columns` and `.table`. The bridge file restyles them; do not add a second button system.

---

## 4. Page recipes

### Landing

1. `Hero` with eyebrow, a two-line h1 containing one italic phrase, a lede under 60 characters per
   line, two actions (one primary).
2. A "what you get" section with 3 cells in a hairline grid.
3. One real example of the product. Not a screenshot of a generic dashboard.
4. Guides or documentation links.
5. FAQ with 4 to 6 real questions.
6. A closing block with a command or a single call to action.

### Guide

`Article` wrapper. Lede under 40 words. Sections every 250 to 400 words. Code blocks for commands,
not screenshots. End with the next step, linked.

### Tool page

The tool above the fold, no marketing between the input and the result. Short explanation below.
The tool must work before any ad loads and without JavaScript if it is a calculation.

### Legal

`Hero` with a short line, then `prose`. Use real sentences, not lorem ipsum. Dates are real.

---

## 5. Accessibility

- Contrast: body text at least 4.5:1, large text 3:1. The tokens are chosen to pass; check any new
  colour.
- Focus: visible 2px accent outline with 2px offset. Never remove it.
- Keyboard: tabs, dialogs, forms and links must all be reachable in order.
- Labels: every input has a `<label>`; icon-only buttons have `aria-label`.
- Motion: respect `prefers-reduced-motion`. No parallax, no autoplay.
- Targets: 44px minimum for touch controls.
- Content: the page must still read with JavaScript disabled.

---

## 6. What changes per site, and what does not

Change:

- Name, domain, description, nav labels.
- Accent colour (both theme values).
- Home page content and the product itself.
- Illustrations or screenshots, if the product has real ones.

Keep:

- Type roles (sans and mono) and scale.
- Spacing, border widths, radii.
- Header and footer structure.
- Form behaviour and button shapes.
- Prose width and heading rhythm.

If a project genuinely needs a new component, add it to the style guide before using it on a page.

---

## 7. Anti-generic checklist

Run this before shipping a page. Every item is a specific thing that makes a site look machine-made.

- [ ] No purple-to-blue gradient anywhere.
- [ ] No glassmorphism, blurred cards or floating orbs.
- [ ] No three identical feature cards with icons in a row.
- [ ] No emoji in headings, buttons or list items.
- [ ] No centered hero with a badge, two buttons and a screenshot below.
- [ ] No stock photography of people at laptops.
- [ ] No "Trusted by" logo wall with invented companies.
- [ ] No fake testimonials or invented metrics.
- [ ] No `Lorem ipsum`, no "Coming soon" placeholders.
- [ ] No title case headings. Sentence case.
- [ ] No bold labels on every list item.
- [ ] At least one piece of real, specific information per screen: a number, a command, a date, a
      constraint.

---

## 8. Adding a theme

The template ships dark and light. To add one:

1. Add a `[data-theme='name']` block in `styles/tokens.css` with every colour token.
2. Add the matching Bulma HSL triplets in `styles/bulma-theme.css`.
3. Set `theme` in `site.config.ts`.
4. Check contrast for text, muted text, links and the accent button.
5. Screenshot the style guide in the new theme before shipping.

Do not add a theme switcher unless the site genuinely benefits from two themes. The extra state is
not worth it for a tool people visit once.
