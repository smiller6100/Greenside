# GS2 — Owner On-Device Acceptance Checklist

One consolidated physical-acceptance (PA) pass for the owner, grouped by journey. Do these on the **actual
iPhone** (Safari and the installed PWA). Physical acceptance is required for final completion but is not an
app-wide development blocker — new work continues in parallel.

- **Build under test (LIVE):** `fcf7044` — served assets `index-C0Dzo8sL.css` / `index-BqzHErlV.js`.
  Confirm before testing: open the app, hard-refresh (pull down) once so the latest build loads.
- **Scope of this build:** GS2 theme + logo + shared-component navigation + responsive + keyboard a11y +
  GSS→GS2 branding + GPS/satellite + account/history/stats/handicap **display**. It does **not** include the
  handicap starting-index integrity work (in review, not deployed) — those tests come in a later checklist.
- **How to record:** mark **P** (pass) or **F** (fail) in the Result column; add a note on any F.

---

## Journey A — First open, branding & appearance (R-PROC-1, GS2-B/C)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| A1 | Home `#/` | Open the app | GS2 logo shows in the top bar; forest/ivory theme; no broken images | GS2-C | ☐ |
| A2 | Home `#/` | Read the setup form | Ivory raised buttons (Scan, Add golfers), lime for active/Start; text legible | GS2-C | ☐ |
| A3 | Menu → appearance (Account → Golf preferences, or appearance control) | Switch Signature → Daylight → Battery Saver | Each mode is legible; Battery is flat matte with no decorative gradients/glow | GS2-C | ☐ |
| A4 | Any screen, Battery Saver | Scroll / interact | No heavy animation; smooth; battery-friendly | GS2-C | ☐ |

## Journey B — Everyday golf navigation drawer (R-NAV-1, shared NavDrawer)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| B1 | Home `#/` | Tap the top-bar menu button | Drawer slides in as an OVERLAY; the page behind does NOT move down | R-NAV-1 | ☐ |
| B2 | Drawer open | Try to scroll the page behind | Background does NOT scroll; only the drawer list scrolls if long | R-NAV-1 | ☐ |
| B3 | Drawer open | Tap outside the drawer (the dimmed area) | Drawer closes; you return to exactly where you were | R-NAV-1 | ☐ |
| B4 | Drawer open, scrolled page | Open while scrolled down, then close | On close, the page is at the same scroll position (no jump) | R-NAV-1 | ☐ |
| B5 | Drawer | Check grouping | MY GOLF / COMPETITIONS / MANAGEMENT sections; Friends is its own item | R-NAV-1 | ☐ |
| B6 | Installed PWA | Repeat B1–B3 | Same behavior; drawer respects the notch / home-indicator safe areas | R-NAV-1 | ☐ |

## Journey C — Course management drawer parity (shared NavDrawer, R-SHARED components)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| C1 | Menu → Course management `#/org` | Open on the phone | A hamburger opens the same drawer style as the golf menu (forest, same rows/icons) | shared | ☐ |
| C2 | Course mgmt drawer | Open/close, tap outside | Overlays, locks background scroll, closes on outside tap — identical feel to golf | shared | ☐ |
| C3 | Course mgmt | Check labels | Says "GS2 Golf" / "Back to GS2 Golf" (no "GSS Golf") | branding | ☐ |
| C4 | Course mgmt on desktop/tablet (if available) | Widen the window | The menu becomes a persistent left sidebar (no hamburger) | shared | ☐ |

## Journey D — GPS & satellite hole view (R-SAT-1/2/3)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| D1 | Start a round → hole view | Switch between holes | Map updates fast (no full-world flash / rebuild) | R-SAT-1 | ☐ |
| D2 | Hole view | Observe the map load | Loads centered on the hole; on failure shows a localized retry (not a world view) | R-SAT-2 | ☐ |
| D3 | Hole view | Drag the target marker | One big target yardage + remaining-to-green; no duplicated center-green number | R-SAT-3 | ☐ |
| D4 | Hole view | Compare target distance vs club advice | The dragged-target distance stays shown independent of My Bag club advice | R-SAT-3 | ☐ |

## Journey E — Account, History, Stats & handicap display (R-ACCT-1, R-HIST-1/2, R-HCP-1, R-IDENT-1)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| E1 | Menu → Account `#/profile` | Open | Compact landing: display name + @username header; focused destinations; no endless form | R-ACCT-1 | ☐ |
| E2 | Account → Handicap | Open | Estimated index from your rounds + optional starting index; a real number (never NaN/0) | R-HCP-1 | ☐ |
| E3 | Account → Handicap, and Stats screen | Compare the handicap shown in both | The SAME value in Account and Stats | R-HCP-1 | ☐ |
| E4 | Menu → History `#/history` | Open | Each round on one consistent card; to-par only when par is reliable; correct played date | R-HIST-1/2 | ☐ |
| E5 | Menu → Friends `#/friends` | Open | Friends is its own screen (add by code, recent rounds, share code) | R-NAV-1 | ☐ |
| E6 | Account → Personal information | Change the display name, save | Name updates on golfer-facing screens; login/username unchanged | R-IDENT-1 | ☐ |

## Journey F — My Bag (R-NAV-1, R-PREF-1)
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| F1 | Menu → My Bag `#/bag` | Open | My Bag is its own screen; clubs/distances readable | R-NAV-1 | ☐ |
| F2 | My Bag / Account → Golf preferences | Change distance unit (yd ↔ m) | My Bag distances switch units consistently | R-PREF-1 | ☐ |
| F3 | On-course GPS/club-rec (known gap) | Note the unit on-course | KNOWN GAP: on-course GPS/club-rec still shows yards — not yet unit-aware (expected to fail; tracked R-PREF-1) | R-PREF-1 | ☐ |

---

## Known limitations to expect (not failures of this build)
- On-course GPS/club-rec displays are yards-only (F3) — tracked under R-PREF-1.
- Handicap starting-index add/remove integrity is **not in this build** (in review).
- Historical scorecard entry + course association and the full account subpage split are **not in this
  build** (in review, not deployed).

## Journey F — Owner UX requirements from iPhone testing (authorized 2026-12-15; most NOT yet built)
Re-test each as its build lands; recorded here so acceptance is tracked from the start.
- [ ] **Scorecard visuals** — GS2 Signature (forest/ivory, no harsh white stripes), player names never overlap
  scores, numbers aligned, current player clear, handicap-stroke + empty-score cells distinguishable,
  editable cells look interactive and read-only cells do not, birdie/eagle/bogey indicators with a legend.
  Share / chat / settings icons clearly visible. Daylight + Battery equally deliberate.
- [ ] **Historical score entry** — looks/behaves like the full scorecard (not plus/minus hole cards); tap a
  cell to enter, numeric auto-advance, F9/B9/gross/±par totals, blanks stay blank (not zero/par), corrections
  before submit, course/tee/layout/date preserved, no live round required. Date input is clearly visible (FIXED).
- [ ] **My Bag** — drag-to-reorder with a visible handle (no accidental reorder while scrolling), order
  persists; per-club Edit button opens the add-club form, edits all properties, keeps the club's id and its
  shot history, delete lives inside edit with confirmation; edits show immediately in club tips + shot club list.
- [ ] **Shot tracking** — your shots are personal to you (another golfer on this phone doesn't see them), never
  change the match/round score, and a shot you couldn't record explains why.

## Reporting
Return the P/F marks (a photo of the list is fine). Any **F** becomes a tracked defect against its Req ID
for the next correction package. Re-test only changes, not every commit.
