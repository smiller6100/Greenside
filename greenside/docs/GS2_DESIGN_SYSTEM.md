# GS2 Design System (draft — for GS2-A review)

The single source of truth for GS2 visual language. **Draft** pending GS2-A review; values are finalized in
GS2-B against the approved mockup and WCAG AA validation. One design system, one source of truth (§739);
prefer shared components + tokens over screen-specific CSS (§731); separate presentation from authoritative
business logic (§735).

Business name: **Green Side Strokes**. User-facing brand: **GS2** (abbreviation, not a version). Do **not**
render "Green Side Strokes 2" under the logo (§234). Internal identifiers/keys/domains/endpoints/the `gss-`
cache scope are **unchanged** (§69, §763).

## 1. Brand palette → semantic tokens

Approved palette (starting point; shades may be tuned for AA, §292):

| Name | Hex | Role |
|---|---|---|
| Deep Forest | `#062E24` | Signature background |
| Evergreen | `#145440` | Secondary surfaces / cards |
| Fairway Green | `#39843C` | Secondary accent |
| Electric Lime | `#A3E635` | Primary action |
| Flag Yellow | `#FFD43B` | Select / highlight |
| Warm Ivory | `#F5F5ED` | Light surfaces / text |
| Carbon Black | `#101412` | Battery Saver surfaces |

**Rule:** components reference **semantic tokens**, never raw palette hexes (§273). Raw hexes live only in the
token definitions.

### Semantic token set (names stable across modes; values swap per appearance)

Text: `--text`, `--text-muted`, `--text-subtle`, `--text-on-primary`.
Surfaces: `--bg`, `--surface`, `--surface-2`, `--surface-raised`.
Lines/elevation: `--border`, `--shadow-1`, `--shadow-2`, `--highlight-edge`.
Interaction: `--primary`, `--primary-press`, `--select`, `--accent`, `--pressed`, `--disabled`,
`--disabled-text`, `--focus-ring`.
State: `--error`, `--warn`, `--success` (+ `-bg` surfaces).
Score tones: `--score-under` (birdie/eagle), `--score-even` (par), `--score-over` (bogey+) — map existing
`--under/--even/--over`; never color-only (pair with shape/label, §654).
Domain: `--map-overlay-bg`, `--map-overlay-text`, `--input-bg`, `--input-border`, `--modal-bg`,
`--modal-scrim`, `--nav-bg`, `--nav-active`, `--skeleton`, `--skeleton-sheen`.

### Appearance modes (one `data-appearance` on `<html>`; three value sets)

- **Signature (default):** `--bg` Deep Forest, `--surface` Warm Ivory on forest / Evergreen cards,
  `--primary` Electric Lime, `--select` Flag Yellow, `--accent` Fairway; subtle gradients + tasteful imagery;
  elevated tactile controls. Closely follows the approved mockup (§308).
- **Daylight:** `--bg`/`--surface` ivory/light-neutral, `--text` Deep Forest, high contrast, large yardages,
  minimal transparency/imagery, clearly defined buttons + map controls (§310-323).
- **Battery Saver:** `--bg` Carbon Black / true black, high-contrast text, no gradients/shadows/imagery/
  animation (§326-334). Appearance-only; does **not** touch GPS/scoring (§342).

All three validated for AA contrast on every token pair before sign-off.

## 2. Elevation (3D tactile) — §12

Interactive surfaces: soft directional shadow (`--shadow-1/2`), subtle upper-edge highlight
(`--highlight-edge`), gentle surface gradient, rounded corners, slightly darker lower edge; on press, depress
slightly via a lightweight transform/shadow transition. **Informational** cards stay visually flatter and are
never styled to look tappable (§384, §386). No excessive gloss/bevel/heavy animation (§382). Disable pressed/
shadow effects under Battery Saver and `prefers-reduced-motion` (§700, §698).

## 3. Typography & accessibility — §20

Modern approachable sans-serif; recommend a **system font stack** (zero load cost, no external dependency —
§658/§660) unless a licensed face is approved. Clear hierarchy; large GPS yardages; readable score values;
consistent weights. ≥44×44px targets; WCAG AA; increased text sizes; reduced-motion; visible keyboard focus
(`--focus-ring`); labels accompany icons where needed; never color alone (§654).

## 4. Shared components (replace ad-hoc screen CSS — §23)

Button (primary/secondary/ghost/danger, elevated) · Card (interactive vs informational variants) ·
Field/Input · Selector/Segmented · Modal/Sheet · Nav shell (same shell across everyday/competition/management,
§473) · Tabs · Badge/status · **ScoreStepper** (the ONE stepper used by live scoring + import — §179, §525) ·
LeaderboardRow (interactive only when it truly is — §594) · MapOverlay (elevated compact controls — §488) ·
EmptyState · Loading/Skeleton · ErrorState. Each component consumes tokens only; each has defined disabled/
selected/focused/loading states (§388).

## 5. Business-logic consumption (presentation ≠ data) — §27, §735

Screens must consume the one authoritative source for shared values — never recompute/store per screen:
handicap (`src/lib/handicap.ts`), played dates (`history.ts` `playedAtOf`/`fmtPlayedDate`), distance unit
(`src/lib/prefs.ts`), scores/eligibility (`history.ts`), course metadata, competition results. Cross-screen
consistency is a permanent gate with **real running-app** tests (not just same-pure-function calls — §861).

## 6. Branding assets & PWA — §9, §4 of the plan

- Use the **actual approved GS2 logo** asset (white "GS", electric-lime "2", fairway, yellow flag); if
  unavailable it is a **design dependency**, not to be approximated as approved (§256, §258, §977).
- Update user-facing brand everywhere (home, auth, splash, PWA icon/name, favicon, browser metadata,
  scorecards, leaderboards, clubhouse/TV, QR, empty states — §236-250); keep "unofficial estimate" labeling.
- Preserve install identity, deep/QR links, SW scope and the `gss-` cache prefix; bump SW cache version
  deliberately; don't create a second installed PWA (§252-254).

## 7. Open decisions (owner) — see plan §7

Approved logo asset · add `manifest.webmanifest`? · appearance default = Signature? · system font vs webface ·
imagery source (recommend inline-SVG silhouettes + CSS gradients; no active-round image requests).
