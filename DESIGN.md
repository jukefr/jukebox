# Design: Jukebox

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

## System
- Genre: atmospheric
- Shape of the first page: Workbench
- Theme: Ribbon (`nocturnal-plum` dark default per user purple preference; `alabaster-violet` light variant)
- Axes: dark/grotesk-sans/violet · posture: committed

## Tokens
`styles/tokens.css` is the source of truth. The dark (`nocturnal-plum`) roles:
```css
:root {
  --color-paper: oklch(14.2% 0.026 298);  --color-paper-2: oklch(18.2% 0.028 298);  --color-paper-3: oklch(21.8% 0.027 298);
  --color-ink: oklch(94.8% 0.010 300);  --color-ink-2: oklch(84.5% 0.014 298);  --color-muted: oklch(73.5% 0.024 296);  --color-rule: oklch(31% 0.030 298);
  --color-accent: oklch(77% 0.145 296);  --color-accent-ink: oklch(16% 0.036 296);  --color-focus: oklch(83% 0.14 296);
  --font-display: "Instrument Sans", "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;
  --font-body: "Figtree", "IBM Plex Sans", system-ui, sans-serif;
  --font-outlier: "JetBrains Mono", ui-monospace, monospace;
  --radius-card: 20px;  --radius-part: 6px;  --radius-pill: 999px;  --rule-hair: 1px;  --shadow-card: none;
}
```
The spacing scale, type scale, easings and durations live in `styles/tokens.css`, with base rules in `styles/base.css`.

## Controls
- Primary: luminous violet pill (`--color-accent` fill, `--color-accent-ink` text, `--edge-light-accent`, `--shadow-part`) · `--radius-pill` · 48px marketing / 40px room UI
- Secondary: machined plum-slate pill (`--color-paper-2` to `--color-paper-3` gradient, `--edge-light`, 1px `--color-rule` border) · same radius and height
- Inputs: 48px height, constant 1px `--color-field-edge` border (>3:1 contrast), inset 2px `--color-focus` ring on `:focus-visible`

## Motion
- Character: calm (`--dur-micro` 120ms, `--dur-short` 220ms, `--dur-long` 420ms on `--ease-out` / `--ease-in-out`); `transform` and `opacity` only; instant `:focus-visible`; under `prefers-reduced-motion: reduce` all motion collapses immediately.

## Exports
`styles/tokens.css` and `styles/base.css` in this project, bridged to Bulma 1.x via `styles/bulma-theme.css`.
