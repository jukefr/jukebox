# Design: Jukebox

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

## System
- Genre: playful
- Shape of the first page: Narrative Workflow
- Theme: Overprint (`cotton-white` light default with trans sky-blue `#5bcefa` and trans bubblegum-pink `#f5a9b8` screenprint passes that multiply to periwinkle `#5789b5`; `midnight-stock` dark variant with the same trans passes screening to luminous white `#f9eefe`)
- Axes: light/grotesk-heavy/cool · posture: full-palette

## Tokens
`styles/tokens.css` is the source of truth. The light (`cotton-white`) roles:
```css
:root {
  --color-paper: oklch(96.8% 0.006 250);  --color-paper-2: oklch(93.4% 0.011 255);  --color-paper-3: oklch(88.8% 0.016 255);
  --color-ink: oklch(17% 0.014 265);  --color-ink-2: oklch(27% 0.014 265);  --color-muted: oklch(42% 0.016 265);  --color-rule: oklch(75% 0.018 255);
  --color-accent: oklch(80.25% 0.120 226.5);  --color-accent-ink: oklch(17% 0.014 265);  --color-focus: oklch(48% 0.098 234);
  --color-accent-2: oklch(81.18% 0.091 6.3);  --color-accent-2-ink: oklch(17% 0.014 265);  --color-mix: oklch(61.17% 0.086 246.7);
  --font-display: "Anybody", "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;
  --font-body: "Archivo", "IBM Plex Sans", system-ui, sans-serif;
  --font-outlier: "JetBrains Mono", ui-monospace, monospace;
  --radius-card: 0px;  --radius-pill: 0px;  --rule-hair: 1px;  --rule-ink: 2px;  --rule-bar: 4px;  --shadow-card: none;
}
```
The spacing scale, type scale, easings and durations live in `styles/tokens.css`, with base rules in `styles/base.css`.

## Controls
- Primary: Pass-1 trans sky-blue square button (`--color-accent` fill, `--color-accent-ink` uppercase label, 2px `--color-ink` border; snaps to `--color-accent-2` trans bubblegum-pink on hover) · `0px` radius · 48px marketing / 44px room UI
- Secondary: crisp 2px `--color-ink` outline on pure white (`--color-paper-bright`) · same radius and height
- Inputs: 48px height, constant 2px `--color-field-edge` border, inset 2px `--color-focus` ring on `:focus-visible`

## Motion
- Character: severe / press-direct (hover swaps ink passes at once without tweening; no page reveals or decorative loops; functional room toasts and mini-player entry collapse immediately under `prefers-reduced-motion: reduce`).

## Exports
`styles/tokens.css` and `styles/base.css` in this project, bridged to Bulma 1.x via `styles/bulma-theme.css`.
