# GS2 visual refinement — before/after evidence

Current-layout before/after of identical screens (no layout or workflow changes). Captured on the real app
via `ux/gs2_appearance_shots.mjs` at mobile/tablet/desktop in all three appearances.

- `refine-before/` — the previously pushed GS2 theme (commit 92eb603).
- `refine-after/` — this refinement pass.

Identical-screen pairs (same filename in each folder), e.g.:
`home_signature_mobile.png`, `home_daylight_mobile.png`, `home_battery_mobile.png`,
`account_signature.png`, `menu_signature.png`, `stats_signature.png`, `bag_signature.png`, …

## What changed (visual only)
- **More warm-ivory raised interactive surfaces**, not just inputs: secondary action buttons (Scan a
  scorecard, Add golfers), format chips, and the account/menu rows are now tactile ivory "scorecard-paper"
  controls (`--ivory-grad` / `--ivory-elev`) with a top highlight, soft contact shadow, and a press-down.
- **Electric lime preserved** for primary actions and meaningful highlights (Start tab, selected Gross,
  Per-hole, primary CTAs) — unchanged.
- **Battery Saver removes decorative gradients/glows**: the home atmosphere radial, landscape graphic and
  lighting/contour layers are fully dropped (`display:none`), surfaces go flat matte, ivory controls flatten
  to solid fills with a hairline border. No GPU-heavy effects during a round.
- Score readouts kept on the fairway surface (their under/over/even relation colors are tuned for it).

## Contrast — verified on RENDERED components (not just tokens)
`ux/gs2_rendered_contrast.mjs` samples the actual computed foreground + effective (gradient-resolved)
background of live elements in all three appearances. Latest run: **21 components sampled, 0 critical
failures, 0 below target.** Menu row 14.78:1, leading icon 6.05:1, chevron 6.01:1 (Signature); all ivory
controls ≥ 14.6:1 for body text; lime CTA ≥ 8.8:1.

## Still pending (owner-supplied assets)
- The official **GS2 graphical logo** — the top-bar wordmark remains an SVG placeholder.
- Real golf-course **photography** for richer imagery (only SVG/CSS landscape can be produced here).
