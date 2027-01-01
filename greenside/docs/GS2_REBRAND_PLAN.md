# GS2-A — Application Audit & Design Plan

> **Superseded palette (Package 9, DESIGN9, OWNER-6):** the owner released the green constraint and approved the
> COASTAL (light, default) / APEX (dark) palettes; Signature / Daylight / Battery Saver are retired (stored values migrate
> forward). The current system is `docs/GS2_DESIGN_SYSTEM.md`. The audit and phasing below remain as history.

**Status:** GS2-A deliverable, submitted for independent ChatGPT review. **No application-wide redesign
implementation begins until this plan is reviewed and authorized** (per master directive §30, §40, §1217).
This phase changed **no** product code — it is an audit + plan only. Business name remains **Green Side
Strokes**; **GS2** is the abbreviated user-facing brand (not a version number, not a separate product).

Companion: `GS2_DESIGN_SYSTEM.md` (token/component/elevation/appearance spec, drafted alongside this plan).

---

## 1. Screen & route inventory (16 hash routes, 19 screens, 11 components)

Hash router in `src/App.tsx` (no library; `location.hash.startsWith` flags). Routes and owning screens:

| Route prefix | Screen | Module | Notes |
|---|---|---|---|
| `#/` (default) | `Home.tsx` | Everyday | Round setup, menu, resume/join entry |
| (active round) | `Round.tsx` | Everyday | Live scoring + hole view (GPS/satellite) |
| `#/history` | `History.tsx` | Everyday | Personal history cards + detail |
| `#/stats` | `Stats.tsx` | Everyday | My Stats + estimated handicap + seed |
| `#/bag` | `MyBag.tsx` (comp.) | Everyday | Clubs + distance unit |
| `#/friends` | `Friends.tsx` | Everyday | Add/remove, friend code, friend rounds |
| `#/profile` | `Profile.tsx` | Account | Landing + Personal/Handicap/Prefs/Security/Privacy subpages |
| `#/import` | `ImportRound.tsx` | Everyday | Manual + scanned scorecard entry, course association |
| `#/signup` `#/manage` `#/claim` | `PublicSignup.tsx`, `RegistrationManager.tsx` | Account/Admin | Auth + account management |
| `#/leagues` | `Leagues.tsx` | Competition | League standings/management |
| `#/cup` | `Cup.tsx` | Competition | Ryder Cup |
| `#/outing` | `OutingDash.tsx`, `OutingDetailView.tsx` | Competition | Outing dashboards |
| `#/join` | `JoinOuting.tsx`, `GroupCheckin.tsx` | Competition | QR/code join + check-in |
| `#/clubhouse` | `Clubhouse.tsx` | Competition | Clubhouse/TV leaderboard displays |
| `#/org` | `OrgCourse.tsx` | Management | Org/course |
| `#/gci` | `CourseMgmt.tsx` | Management | Course management/intelligence |
| (assignment) | `ScoringAssignment.tsx` | Competition | Scorer assignment |

Shared components: `AddGolfers`, `CourseMap`/`CourseMapGL`, `CoursePicker`, `HoleMap`/`HoleMapGL`, `Logo`,
`MyBag`, `PendingReconciler`, `RoundSnapshot`, `ScorePad`. **Finding:** there are TWO generations of map
components (`HoleMap`/`CourseMap` canvas vs `HoleMapGL`/`CourseMapGL` WebGL). Confirm which are live before
restyling; retire dead ones during GS2-C rather than theming both.

## 2. Styling architecture — the core finding

- **One monolithic stylesheet:** `src/styles.css`, **2,646 lines**, hand-authored class CSS (no CSS-in-JS,
  no utility framework). Components reference classes by string.
- **Partial tokenization today:** only **8** CSS custom properties exist (`--pine #0f5a37`, `--pine2`,
  `--cream`, `--card`, `--brass`, `--gold`, `--ink`, `--mut`, `--line`, `--under/--over/--even` for score
  tone). They're used heavily (var(--mut) ×282, var(--pine) ×259, var(--line) ×245, var(--ink) ×143,
  var(--card) ×107, var(--brass) ×103) — proof the token pattern works and is already load-bearing.
- **But 233 DISTINCT hardcoded hex colors** remain in `styles.css` (e.g. `#fff` ×201, `#2e8b57` ×24,
  `#e7ece3` ×22, plus one-off greens/reds/purples/blues). This is the single biggest obstacle to three
  coordinated appearance modes: hardcoded colors can't theme. **GS2-B's primary job is to replace these 233
  values with semantic tokens.**
- **No theme/appearance system exists today** — there is no light/dark/mode switch of any kind. All three
  GS2 appearance modes (Signature/Daylight/Battery Saver) are net-new, built on the token layer.

## 3. Battery-saving architecture (existing) vs GS2 "Battery Saver" appearance

- **Existing:** `src/lib/gpsPolicy.ts` `chooseMode()` → `measuring` / `ambient` / `paused` governs the GPS
  watch (accuracy vs power) from map visibility + app foreground + sharing. This is a **real power win and is
  unrelated to appearance.** Tested by `worker/b4_gpspolicy_test.mjs`.
- **GS2 Battery Saver (§11, §336-342)** is a VISUAL appearance mode (true-black surfaces, no gradients/
  imagery/animations). Plan: keep the two **separate and non-conflicting** — appearance Battery Saver only
  changes rendering (tokens + effect flags), and must **never** silently reduce GPS accuracy or scoring
  reliability. One Settings destination offers the appearance choice; the GPS policy keeps running on its own
  signals. The plan will state clearly that measured battery claims require physical-device evidence (§344).

## 4. Branding inventory & PWA

- **Logo:** `src/components/Logo.tsx` — `LogoMark` (current "G" ring + flag, inline SVG, colors `#7eb15a`/
  `#0e3b28`) and `FullLogo` (wordmark "Green Side" / "Strokes" + tagline "Live Golf Scorecard"). These are the
  **current** mark, not the approved GS2 logo.
- **User-facing brand strings** appear across `Home`, `OutingDash`, `OrgCourse`, `CourseMgmt` and others
  ("Greenside", "Green Side Strokes"). `GSS` also appears as an **internal** label in `lib/*` (e.g. the
  "unofficial GSS estimate" wording). Plan: swap **user-facing** wording to **GS2**; keep the "unofficial
  estimate" labeling (§121); do **not** rename internal identifiers/keys for branding (§69).
- **PWA today:** `index.html` has `<title>Greenside Strokes · Live Golf Scoring</title>`, `theme-color
  #0e3b28`, `favicon.svg`; `public/sw.js` registers a **versioned, `gss-`-scoped** cache (`VERSION =
  "gss-b1-v2"`, cache `gss-shell-…`, cleanup filters `k.startsWith("gss-")`). **There is NO web-app
  manifest** and no `<link rel="manifest">`.
  - **Compatibility rule (§252, §254, §763):** the SW cache prefix `gss-` and scope must **not** change on
    rebrand — changing them would orphan caches or risk a second installed PWA. Brand change is user-facing
    only. Any manifest/SW change must preserve `start_url`/scope and bump the cache version deliberately.
  - **Design dependency:** to set a proper installable **app name + icon**, GS2 needs (a) the approved GS2
    logo asset and (b) a decision on adding a `manifest.webmanifest`. See §7 below.

## 5. Navigation / IA assessment

The approved IA (directive §14) already matches the recently-delivered account work: **My Golf** (Home, My
Stats, History, My Bag, Friends), **Competitions** (Leagues, Ryder Cup, Outings, Tournaments-when-built),
**Management** (Course Management, admin). Account is a focused landing (Personal, Handicap, Golf prefs,
**Appearance — new**, Security, Privacy, Sign out) — Friends/My Bag stay dedicated; History/Stats/My Bag are
NOT duplicated inside Account (already fixed). **GS2 adds:** an "Appearance" destination, and a home screen
that leads with Start / Resume / Join (§13). The menu grouping already exists in `Home.tsx`; GS2 restyles it,
it does not rebuild it.

## 6. Duplicated/inconsistent style inventory (for GS2-C cleanup)

- Two map component generations (canvas vs GL) with parallel CSS (`cm-*`, `glmap-*`, `gp*`, `gl*`).
- Repeated ad-hoc card/field/button patterns (`field`, `pf-*`, `acct-*`, `hist-*`, `ihe-*`, `st-*`) that
  should collapse into shared Card/Field/Button/Stepper components with tokens.
- `#fff` ×201 and many near-duplicate greens/greys indicate surface/text colors that must become
  `--surface`/`--text-*` tokens so Daylight/Battery Saver can remap them in one place.

## 7. Decisions requiring owner approval (before GS2-B)

1. **Approved logo asset** — I do **not** have the approved GS2 logo file (white "GS", electric-lime "2",
   fairway, yellow flag). Per §256/§977 I will **not** approximate it in CSS/text as if approved. **Needed:**
   the actual asset (SVG preferred) added to the repo/uploads, or authorization to produce a candidate for
   approval. **This blocks final branding but not the token/component foundation.**
2. **Web-app manifest** — add a `manifest.webmanifest` (name "Green Side Strokes", short_name "GS2", icons,
   theme/background colors, same scope/start_url as today) to make install name/icon correct? This is a small,
   free, standards change but touches install identity — needs explicit OK.
3. **Appearance default** — confirm **Signature** is the default for all users on first run (§296).
4. **Font** — use system font stack (zero load cost, §658/§660) vs a licensed optimized webfont. Recommend
   system stack unless a specific face is required.
5. **Imagery** — source of "tasteful golf course imagery"/fairway silhouettes (§21): original/licensed assets
   needed; recommend lightweight inline-SVG silhouettes + CSS gradients to avoid active-round image requests.

## 8. Proposed token & component architecture

See `GS2_DESIGN_SYSTEM.md` for the full spec. Summary:
- **Tokens:** a single `:root` (+ `[data-appearance="daylight"]` / `[data-appearance="battery"]`) token block
  at the top of `styles.css` (or a new `tokens.css` imported first). Semantic names, not raw colors:
  `--bg`, `--surface`, `--surface-2`, `--text`, `--text-muted`, `--border`, `--primary` (electric lime),
  `--select` (flag yellow), `--accent` (fairway), score tones, state colors (error/warn/success), elevation
  shadows, focus ring, input/modal/nav/map-overlay tokens, skeleton. Appearance modes = three token value sets
  behind one `data-appearance` attribute on `<html>`.
- **Components:** Button, Card (interactive vs informational — §384/§386), Field/Input, Selector/Segmented,
  Modal/Sheet, Nav shell, Tabs, Badge, ScoreStepper (shared by live + import), LeaderboardRow, MapOverlay,
  EmptyState, Loading/Skeleton, ErrorState. Prefer shared components over screen-specific CSS (§731).
- **Elevation:** interactive surfaces get soft directional shadow + subtle top highlight + gentle gradient +
  rounded corners + darker lower edge + a lightweight pressed transition; informational surfaces stay flatter
  (§12). Respect reduced-motion and Battery Saver (disable effects).

## 9. Appearance-mode strategy

`data-appearance` on `<html>`; preference persisted locally and, where appropriate, via the established
account-preference architecture (NOT a new store — §348, §68). Three value sets: **Signature** (forest bg,
ivory cards, lime primary, subtle imagery/gradients), **Daylight** (ivory bg, dark-green text, high contrast,
large yardages, minimal transparency/imagery), **Battery Saver** (true/near-black, high contrast, no
gradients/imagery/animation). All three must pass WCAG AA; shades may be tuned for contrast while preserving
identity (§292). One Settings destination; applied app-wide.

## 10. Application-wide migration sequence (GS2-C, by coherent journey — §1025)

1. Foundation (GS2-B): tokens + components + appearance switch + branding + Account "Appearance".
2. Everyday core journey: Home → round setup → **satellite hole view** → score entry → save.
3. Review journey: History → round detail → My Stats.
4. Social/account: Friends, Account subpages, My Bag.
5. Import journey: manual + scanned entry + course association (coordinate with retained UX corrections).
6. Competition: Ryder Cup player → commissioner → leagues → outings → join/QR.
7. Displays: live leaderboards → clubhouse/TV.
8. Management: course management/admin.
Shared components mean each shared fix benefits every module automatically (§1027). Regression suite runs
throughout; each journey gets rendered-screenshot evidence under `docs/ux-evidence/`.

## 11. Performance & accessibility acceptance criteria

- No material regression vs current baseline on: initial load, navigation, score-entry responsiveness,
  satellite init, map interaction, GPS updates, leaderboard updates, large-event (144-golfer) display, bundle
  size, offline startup/recovery (§24). Capture before/after.
- **No satellite remount** on theme change (token swap only; the persistent map instance stays — §765).
- SW update must not strand users on incompatible cached assets (deliberate cache-version bump; keep `gss-`
  scope — §763).
- A11y: ≥44×44px targets, WCAG AA contrast, increased text sizes, reduced-motion, visible focus, labels with
  icons, no color-only meaning (§20, §634-660).

## 12. Branch & integration strategy (proposed — §104)

- Keep the current review branch **`package-b-everyday`** as the home for **retained corrections + Package C**
  (Workstreams 1 & 3) so integrity fixes are never blocked by visual review.
- Create a dedicated **`gs2-design`** branch off the reviewed base for **Workstream 2** (GS2-B foundation +
  GS2-C migration), so a half-migrated UI never lands on the corrections branch.
- Land the token/component **foundation** first; rebase the corrections branch onto it (or cherry-pick the
  foundation in) so outstanding UX corrections are presented in the new system without rework (§96, §1029).
- Neither branch auto-deploys; only `stage-a-live-course` deploys, and only with explicit owner approval
  (§70, §1071). Each review hand-off carries the exact remote SHA (§39).
- **Dependency:** GS2-C styling of handicap/account/import screens should follow the retained-corrections
  completion for those screens so they're migrated once, in final form.

## 13. Dependencies on existing packages

- **Retained handicap/account integrity (directive §5):** additional items beyond the shared service are
  still open — readiness-gating the estimate until outbox settlement loads, account-switch identity handling,
  stale-response isolation, shared consumption by everyday + competition setup, validated **seed removal**,
  finite-output enforcement, and **real running-app** integration tests (Account→Stats→setup, account switch,
  offline→pending→settled, second-device, seed removal, failed-persistence recovery). Tracked in the register.
- **EG-9 distance preference (§6):** thread the shared `prefs.ts` unit through GPS, satellite yardages, club
  rec, shot tracking and competition modes (display-only; never reinterpret stored yards). Coordinate its UI
  with the GS2 Settings/Appearance architecture.
- **Historical entry / course association (§7):** universal shared CoursePicker on everyday Home; scanned
  auto-identification; later association without duplication; shared course QA/QC validation. Present in the
  new design system when migrated.
- **Package C** continues in its own authorized scope in parallel (Workstream 3).

## 14. Regression risks

Monolithic `styles.css` means a token refactor can shift unrelated screens — mitigate by migrating per
journey with screenshot diffing. Two map generations risk double-theming — resolve ownership first. SW/
manifest changes risk install/offline breakage — treat as a gated, separately-verified change. Appearance
modes risk AA contrast misses — validate every token pair per mode.

## 15. GS2-A requested outputs — reconciliation checklist (§30)

Screen/route inventory ✓(§1) · shared component inventory ✓(§1) · theme/appearance architecture ✓(§2) ·
battery-saving architecture ✓(§3) · branding asset inventory ✓(§4) · duplicated/inconsistent style inventory
✓(§6) · hardcoded color/typography inventory ✓(§2) · navigation/journey assessment ✓(§5) · existing UX
correction reconciliation ✓(§13, register) · regression risks ✓(§14) · proposed token architecture ✓(§8,
design-system doc) · proposed component architecture ✓(§8) · three-mode strategy ✓(§9) · branding
implementation plan ✓(§4, §7) · PWA compatibility strategy ✓(§4) · proposed representative screen designs —
**pending GS2-B** (built for visual review there, §998) · migration sequence ✓(§10) · perf/a11y criteria
✓(§11) · branch/integration strategy ✓(§12) · package dependencies ✓(§13) · decisions needing approval ✓(§7).

**Open design dependencies that block final branding (not the foundation):** approved GS2 logo asset;
manifest decision; font decision; imagery source; appearance default confirmation (§7).
