# GSS User Journeys

**Status:** Living document, established under the Product Quality Charter (§5, §15).
**Scope of this revision:** EVERYDAY GOLF only — the owner-approved first slice of the product-wide audit (Step 0). Other areas (outings, leagues, Ryder Cup, course management, GPS/mapping, accounts/social) are mapped in later, approved slices; they are intentionally left as headings below, not stubbed with placeholder content.
**Method:** running-app walkthrough on the built SPA (mobile viewport) + source review. Live WebSocket scoring is not exercisable in the local harness; those steps are assessed from source and must be confirmed on the deployed pilot (GATE 8).
**Last updated:** 2026-12-13.

---

## 1. Everyday golf — the foundation journey

A casual golfer opens GSS, plays, and keeps a record. The journey and its required entry / success / correction / recovery paths:

| # | Step | Entry | Success | Correction / recovery | Current state (self) |
| --- | --- | --- | --- | --- | --- |
| 1 | Open GSS | greensidestrokes.com | Home with Start / Quick / Join | — | Clean, branded home (screenshot ev_01) |
| 2 | Find / select course | Course search, Scan a scorecard, or leave blank | Course + tees + holes loaded, or demo Par 72 | Re-search; scan; manual | Search + scan + blank fallback present; coverage depends on the course DB / OSM |
| 3 | Set players | "You" + Add player, handicap | Named players with handicaps | Edit / remove | Present; recent-players memory |
| 4 | Choose format | Net/Gross chips, Advanced, optional Games | Sensible default selected | Change before start | Present; must pick at least one format |
| 5 | Handicaps | Per-hole / Course / Off | Mode chosen | Toggle | Present |
| 6 | Start round | "Create round" | Round code; land on the scorecard | Resume last round from Home | Present; creates via /api/round |
| 7 | Navigate holes + GPS | Hole view | Hole-by-hole with yardage/GPS where mapped | Prev/next hole | Hole view + GPS + hole maps + assisted green capture present; accuracy/coverage unverified |
| 8 | Enter + correct scores | Tap score | Live score, updates the group | Edit a score; undo a shot | Present (live via WebSocket) |
| 9 | Optional statistics | FIR/putts capture | Stats recorded | Edit | Present (FIR/putts) |
| 10 | View scorecard + standings | Card / leaderboard tabs | Live standings, full card | — | Present; "No scores yet" empty state |
| 11 | Resume interrupted round | Home "resume" / open code | Returns to the round | Re-enter code | Present (device-remembered); "My rounds" is account-gated |
| 12 | Complete + review | Finish round | Final card, review | Reopen / edit | Present (end-round); review depth to confirm on pilot |
| 13 | History + eligible handicap | My stats / history | Stats + saved rounds; handicap update | — | Stats present but DEVICE-scoped; no WHS/GHIN handicap posting |
| 14 | Start another round | Home | New round | — | Present |

**Acceptance criteria (everyday golf, per the 8 gates):** a first-time golfer completes steps 1–6 in under ~90 seconds with sensible defaults; steps 7–10 work one-handed in sunlight on a phone; a dropped connection recovers without lost scores (step 8); completion produces a reviewable card and a history entry that a signed-in golfer can see on another device (steps 12–13). Open items against these criteria are logged in `GSS_QUALITY_GAPS.md`.

## 2. Cross-experience integration (everyday ↔ outings / leagues / Ryder Cup)
_Audited in a later approved slice. Key seam already noted: a signed-in golfer's history/stats should unify across casual, outing and league play (see gaps register)._

## 3. Outings (managed + independent)
_Golfer-side identity journey delivered in Phase A (see the Phase A acceptance doc). Full staff→finish journey audited in a later slice._

## 4. Leagues & Ryder Cup
_Later approved slice._

## 5. GPS, hole views & course mapping
_Later approved slice; everyday dependency noted in the gaps register (coverage + accuracy)._

## 6. Course management & employee workflows
_Later approved slice._
