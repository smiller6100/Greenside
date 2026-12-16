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

## Journey G — Owner UX requirements from iPhone testing (BUILT on `claude/cool-gates-flb7v7`, NOT deployed)
These need a preview/deploy authorization before they can be tested on the phone. Mark P/F when available.
| # | Screen / path | Action | Expected | Req | Result |
|---|---------------|--------|----------|-----|--------|
| G1 | Round → Scorecard → Full Card | Open during a round with 3 golfers | Evergreen card, no white columns; Hole/Yds/Par/S.I. rows; handicap dots; rings = under par, boxes = over par; a written key under the card | R-SCARD-LIVE | ☐ |
| G2 | Same | Read the Totals table | Out / In / Gross / Net / ±Par / Thru; unfinished totals in italics with a sentence explaining them; finished golfer shows F | R-SCARD-LIVE-d | ☐ |
| G3 | Same | Tap a shortened name (e.g. "Alexan…") | The full name appears in a bar above the card; Done hides it | R-SCARD-LIVE-d | ☐ |
| G4 | Same | Tap one of your own empty cells (shows +) | The usual score sheet opens; set a score; Done; the card updates | R-SCARD-LIVE-b | ☐ |
| G5 | Outing round | Try to tap another golfer's cell | Not editable (read-only) | R-SCARD-LIVE-b | ☐ |
| G6 | Round top bar | Look at share / chat / settings | All three icons clearly visible in Signature, Daylight, Battery | R-SCARD-LIVE-c | ☐ |
| G7 | Ryder Cup → Scorecard | Open a match | Same card style; team colour bar beside each name; Match row (who won each hole) | R-SCARD-LIVE | ☐ |
| G8 | History → a round | Open details | Same card style as live play | R-SCARD-LIVE | ☐ |
| G9 | History → Add a past round → Enter by hand | Pick course, Full 18, a tee, a date | Card shows that tee's yardages + S.I.; caption shows course · tee · date | R-HIST-ENTRY-3 | ☐ |
| G10 | Same | Tap hole 1, type 4 5 3 1 0 2 4 … | Number keypad; each score jumps to the next hole; "10" is a two-digit score; "2" then "4" are two holes (not 24) | R-HIST-ENTRY-3a | ☐ |
| G11 | Same | Tap a filled hole and type a new number; tap another and Backspace | Replaces the score; Backspace leaves it blank (not 0/par) | R-HIST-ENTRY-3a | ☐ |
| G12 | Same | Type the 18th hole | Keyboard closes by itself; Out/In/Gross/±Par correct | R-HIST-ENTRY-3a | ☐ |
| G13 | Same | Save; then add the same round again | Saved to History; second time warns about a duplicate and asks Update/Save separate | R-HIST-ENTRY-3b | ☐ |
| G14 | Account → Handicap | After saving a complete 18 with par | The imported round now counts toward the estimate | R-HIST-ENTRY-3c | ☐ |
| G15 | Scan a card with an unclear digit | Review | Unclear box outlined yellow + explained; fixing it clears the outline | R-HIST-ENTRY-3b | ☐ |
| G16 | Menu → My Bag | Drag a club by its grip handle (left dots) | Row lifts, others make room; order kept after closing the app; scrolling the list never reorders | R-BAG-2 | ☐ |
| G17 | My Bag | Long bag: drag near the bottom edge | Page scrolls while dragging | R-BAG-2 | ☐ |
| G18 | My Bag → Edit on a club | Change name, loft, carry; Save | Same club updated (no delete/re-add); club tips + shot club list show the new name/carry right away; past shots keep their record | R-BAG-3 | ☐ |
| G19 | Edit → Remove from bag | Confirm prompt | "Keep club" cancels; "Remove" removes | R-BAG-3 | ☐ |
| G20 | All of the above | Switch Signature / Daylight / Battery | Everything legible in each | R-VQA-2 | ☐ |

## Reporting
Return the P/F marks (a photo of the list is fine). Any **F** becomes a tracked defect against its Req ID
for the next correction package. Re-test only changes, not every commit.
