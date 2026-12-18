# GS2 Design System — Coastal / Apex (DESIGN9, Package 9, OWNER-6)

The single source of truth for GS2 visual language. Owner direction (OWNER-6, permanent): *"Premium, productive,
clean, efficient. I want it to feel like the best iPhone app out there."* The green Signature/Daylight/Battery
system (GS2-A..C) is **retired**; the owner released the green constraint and approved two palettes. One design
language, two palettes, plus a low-power *variant* of the dark palette (not a third look).

Business name: **Green Side Strokes**. User-facing brand: **GS2**. Internal identifiers, storage keys, domains,
endpoints and the `gss-` service-worker cache scope are unchanged.

## 1. Appearances

| Choice (Settings > Appearance) | Stored `gs:appearance` | Rendered `<html data-appearance>` | Notes |
|---|---|---|---|
| **Normal** (default) | `coastal` (or absent) | `coastal` | light; best outdoors |
| **Dark** | `apex` | `apex` | |
| **Match system** | `system` | `coastal` or `apex`, live with `prefers-color-scheme` | |
| **Low power** | `lowpower` | `apex-low` | Apex on true black; no gradients, shadows, blur, animation. Appearance only — never changes GPS sampling or scoring |

Migration (read-time, written back once): `signature` -> `coastal` (the old default becomes the new default),
`daylight` -> `coastal`, `battery` -> `lowpower`. Old values set directly on `<html>` (tooling, cached code) are
normalized by `installAppearanceNormalizer()` (`battery` renders `apex-low`). Code: `src/lib/prefs.ts`.

CSS selector conventions (same specificity as the retired daylight/battery selectors):
- light-only component overrides: `:root:not([data-appearance^="apex"]) …`
- dark-only (Apex + low power): `:root[data-appearance^="apex"] …`
- Apex only: `:root[data-appearance="apex"] …`; low-power only: `:root[data-appearance="apex-low"] …`

`meta[name=theme-color]` follows the resolved appearance (`#F5F6F9` / `#101624` / `#000000`); the launch screen
(`index.html #boot`) reads the stored choice before first paint. iOS standalone status bar: `default` (light,
matching the Coastal default).

## 2. Palettes (owner-approved) -> semantic tokens

| Role | Coastal | Apex | Apex low-power |
|---|---|---|---|
| Background `--cream` | **#F5F6F9** | **#101624** | #000000 |
| Surface `--card` | **#FFFFFF** | **#222F47** | #111723 |
| Secondary surface `--card-2` | #EEF1F6 | **#1B263A** | #0A0E16 |
| Input / raised control `--ivory` | #FFFFFF | #2A3854 | #182031 |
| Primary text `--ink` | **#142640** (navy) | **#FFFFFF** | = Apex |
| Secondary text `--mut` | #56647A | **#BCCAE4** | = Apex |
| Headings `--pine` | #142640 | #EAF0FB | = Apex |
| Eyebrow / small accent `--brass` | **#3769A0** | **#91AAFF** | = Apex |
| Primary action `--primary` / `--on-primary` | #142640 / #FFFFFF | **#4169E1** (cobalt) / #FFFFFF | = Apex |
| Selection `--select`, `--accent` | #3769A0 | #91AAFF / #4169E1 | = Apex |
| Decorative accent `--sky` | **#77B6FF** (never small text on white) | #91AAFF | |
| Info / selected tint `--sky-soft` | #E3EEFC | rgba(145,170,255,.16) | |
| Score under / over / even | #0E7A4C / #C0342A / #56647A | #5FD39A / #FF8F80 / #BCCAE4 | |
| Status success / warn / error | #0E7A4C / #8A5A00 / #B42318 | #5FD39A / #F0C75E / #FF8F80 | |
| Trophy `--gold` | #996000 | #F0C75E | |
| Lines `--line` | rgba(20,38,64,.12) | rgba(188,202,228,.16) | |

Rules: components reference **semantic tokens only**; raw hexes live in the token blocks at the top of
`src/styles.css` (plus the three appearance swatches in the picker and the logo assets). Historic variable names
(`--cream`, `--card`, `--ivory`, `--pine`, `--brass` …) are kept so every screen and every parallel workstream
re-skins without edits. Green appears only where golf meaning requires it (under-par / success status, the map's
fairway/green fills on satellite imagery) — never as branding.

Contrast: `node ux/gs2_contrast_audit.mjs` parses the real token blocks and checks 31 pairs per appearance
(text >= 4.5:1, large text/UI >= 3:1); `ux/gs2_rendered_contrast.mjs`, `a2f_a11y.mjs` (axe) and
`ux/premium_audit.mjs` measure the rendered app.

## 3. Scales

- **Type** (system font stack, no web-font requests): `--fs-cap 12` · `--fs-foot 13` · `--fs-sm 14` · `--fs-body 15`
  · `--fs-callout 16` · `--fs-head 17` · `--fs-t3 20` · `--fs-t2 22` · `--fs-t1 28` · `--fs-display 34`. Weights:
  400 body, 600 labels/controls, 700 titles and the selected state, 800 only for numerals (scores, yardages).
- **Spacing** (4-pt): `--sp-1 4` · `--sp-2 8` · `--sp-3 12` · `--sp-4 16` · `--sp-5 20` · `--sp-6 24` · `--sp-8 32`.
- **Radii**: `--r-sm 8` · `--r-md 12` · `--r-lg 16` · `--r-xl 20` · `--r-pill`.
- **Touch**: `--tap 44px` minimum target everywhere (controls may *look* smaller; the hit area may not).

## 4. Surfaces and elevation

Subtle, Apple-like. `--elev-1` = hairline + 1-2 px soft shadow (cards, raised controls); `--elev-2` = a soft
lifted shadow for floating layers (sheets, popovers). Informational cards are flat (`--card` + `--line`), never
gradient slabs; only tappable things lift. Low power replaces every shadow with a hairline and removes blur.

## 5. Components (tokens they consume)

| Component | Spec |
|---|---|
| Primary button `.primary` | solid `--primary`, `--on-primary` text, 50 px, radius 14, no gloss |
| Secondary button | `--ivory` fill, `--ivory-line`/hairline, `--ink` text |
| Tertiary / link | text in `--pine`/`--brass`, no fill |
| Segmented control `.seg` (and every view/mode switch: `.pf-seg`, `.tn-tabs`, `.lgx-seg`, `.cuph-tabs`, `.cm-lctabs`, `.cc-switch`, `.mybag-unit` …) | `--seg-track` track; selection = raised `--seg-on` pill with `--seg-on-ink` + `--seg-on-shadow`; labels `--seg-ink` (>=4.5:1) |
| Section label `.field > span` | 12 px, 700, uppercase, `--mut` (quiet; no gold) |
| Form field | `--ivory` fill, hairline, `--ivory-ink` text, `--ivory-mut` hint |
| Choice chip (pick from a set: `.chip`, `.hist-chip`, `.sp-q` …) | selected = solid `--primary` / `--on-primary` |
| Selection state | `--sky-soft` tint + `--select` edge or check; never colour alone |
| Sheet / modal (MODAL9 shared component) | classes `.gs-sheet-scrim` > `.gs-sheet` > `.gs-sheet-head` (`.gs-sheet-title`, `.gs-sheet-x` = 44x44 X, top-right, sticky) + `.gs-sheet-body` (scrolls) + `.gs-sheet-foot` (sticky actions, safe-area aware); bottom sheet on phones, centred card >= 600 px. Tokens `--sheet-bg`, `--sheet-scrim`, `--sheet-radius`, `--sheet-handle`, `--sheet-close-bg`/`--sheet-close-ink`. Legacy `.modal`/`.sheet` now use the same tokens |
| Navigation | Home top bar: translucent page colour + blur, plain icon buttons, navy avatar. Drawer / DESK8 rail / Course Management side: the one solid navy brand surface (`--drawer-*`, Apex `#1B263A`). Bottom tabs: `--nav-ink` / `--nav-active` |
| Leaderboard | rows on `--card`; leader row `--lead-bg` / `--lead-text`; score tones paired with symbols |
| Charts | series in `--select`/`--sky`, axes `--mut`, grid `--line` |
| Status chip | tinted `color-mix(status 12-16%)` + status text colour |
| Loading | skeleton `--skeleton`/`--skeleton-sheen`; branded launch = G mark on the page colour |
| Empty / error states | icon in `--brass`, one short sentence in `--mut`, one action |
| Map overlays | always dark navy glass (`--map-overlay*`) + white text on satellite imagery in every appearance; target highlight stays yellow `--map-select` (most legible on grass) |

## 6. Brand assets

- **Wordmark**: `public/gs2-logo-coastal.png` (navy GS, secondary-blue 2, sky flag) and `public/gs2-logo-apex.png`
  (white GS, periwinkle 2/flag), derived from the approved `public/gs2-logo.png` shape by `scripts/design9_logo.py`;
  CSS shows the one matching the appearance (`.gs2mark-coastal` / `.gs2mark-apex`). The original file is kept for
  clients still on the old build.
- **G mark** (`src/components/Logo.tsx`): ring `--logo-ink`, green `--logo-accent`, flag `--logo-flag`.
- **Favicon** `public/favicon.svg`: navy ring / blue green, light ring in dark browser chrome.
- **PWA icons** `public/icons/*`: white G + sky green/flag on a navy tile (`scripts/design9_icons.mjs`); manifest
  `theme_color`/`background_color` `#142640`. SW cache version bumped to `gss-gs2-v3` (scope `gss-` unchanged).

## 7. Business-logic consumption (presentation != data)

Unchanged: screens consume the one authoritative source for shared values (handicap `src/lib/handicap.ts`,
played dates `history.ts`, distance unit `src/lib/prefs.ts`, scores/eligibility, course metadata, results).
