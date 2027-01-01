# GS2 — Consolidated Review 4: eight parallel workstreams (A1, A2, B, C, D, F, G, H)

Responds to "GS2 — Consolidated Review Package 3" (ChatGPT). Nothing in this package is deployed.

## 1. Reconciliation
| | SHA | Notes |
|---|---|---|
| Production (`stage-a-live-course`) | `0c42f26` | promotes dev `8a51f87` (OWNER-4 quick fixes); Actions run 49841288988 **success** |
| Rollback target for production | `6031c64` | run 49828648937 success |
| Development (release candidate) | `claude/cool-gates-flb7v7` — code tip `b4fcb21`; the docs commit that adds this file sits on top (docs only) | all eight workstreams merged and tested together |

The status lines in each workstream NOTES file have been reconciled against git ancestry (WS-H). The OWNER-4 NOTES now record its deployment as `0c42f26`.

## 2. Workstreams (evidence folder → what changed)
| WS | Evidence | Summary |
|---|---|---|
| A1 Score editor + Cup score-op integrity | `docs/review/scoreops/` | **Saving flow:** every Cup score/stat change goes into the shared durable outbox first, with a unique op id; the server keeps an applied-op ledger (2,500 per Cup), so replays are acknowledged and never applied twice. **Editor states:** each field shows Saved / Saving… / On this device / Not stored offline / Not saved, and refused changes list Try again / Discard. Save & next is disabled while a refusal is open; queued offline ops don't block advancing. **Putts and fairway:** putts ≤ strokes, with a "Set putts to N / Clear putts" fix path; "Missed (side unknown)" fairway option. **Cup permissions:** score and stat permissions are split (a partner can't change or clear a stat the golfer recorded); finalized corrections to scores **and** stats need a reason and are audited. The honest offline wording replaces "won't save until you reconnect". |
| A2 Personal hole experience | `docs/review/hole2/` | **Touch targets:** the Cup/team totals card is a 2-column grid of ≥44×44 buttons (four-ball: your side on top), with no overlapping hit zones. **Selection:** the dock names whose score it enters; while a save is pending, switching needs a second tap. **Device layout:** safe areas go through `--sa-*` variables; landscape layout fixed (the map previously pushed the dock over the nav); leftover scroll is reset after the keyboard closes, a resize or a rotation; full attribution at 320px. **Contest sheet:** fixed focus loss on every keystroke. **League journey:** a league-linked journey is in the parity gate (real league, week and round; dock tap → submit to league). **Focus:** returns to the opener after menus and sheets close. |
| B Ryder Cup workflow + security | `docs/review/cup2/` | **Seats & devices:** `seatRotate` UI (guest and account), show-once link / QR / text / email, the old code dies immediately, a lost phone is cut off at rotation; `seatList` never exposes codes. **Setup:** one-screen create with "I'm playing too"; Balance by handicap; Pair the rest; sessions auto-named; tap a match to open it. **Finalized Cup:** the server refuses 23 message types (only audited commissioner corrections, reopen and read-only remain). **Other security:** chat sender must hold a seat credential; double pairings refused; settings/roster lost-update fixed; CSPRNG ids. Concurrent claims: exactly one of five wins. |
| C Tournaments | `docs/review/tournament2/` | **T3:** templates and duplication; pairings by entry order, handicap, random (seeded) or flight; waves, two-tee and shotgun starts with per-group start holes; waitlist; eligibility with audited override; audited substitutions; split-start shortening. **T2 carry-overs:** per-flight cuts, playoffs for any place, multi-course summaries, read-only other-group cards. **T4:** skins, series / order of merit, stroke-play allowance; match play and brackets exist as an engine only; team formats not started. **T5:** not started. |
| D Competition integrity | `docs/review/integrity3/` | **Tournament gate:** a restrictive parent change (DQ, withdrawal, suspend, cancel, check-in revocation, finalize close) is a durable versioned intent, saved before fan-out. It is confirmed only by an exact-version ack, retried by the DO alarm, and shown to the organizer as pending until confirmed. A child's permission is a 20 s lease that is re-verified with the parent under the write lock, failing closed. Restrictive wins: a stale projection can't reopen a round. Interrupted completion is rolled back and audited; strict reads return 503 instead of counting an unreadable round as empty. **Leagues:** recovery actions require reasons and are recorded in an admin week history; filing is refused while the phone has unsynced scores. **Flake:** root cause was a test helper with fixed sleeps (median 629 ms, 50 of 72 scores missing under load); fixed by waiting for state, and the old wait set to 0 reproduces it deterministically. |
| F Course intelligence | `docs/review/pace2/` | **Provenance:** ranger "Seen here" sightings stored server-side, with a 15-minute lifetime and plausibility checks. Short provenance tags plus a legend; nothing is labelled "measured" unless it was. "Confirmed" bottleneck requires an observed position. **Consent withdrawal:** purges stamps, de-identifies the audit trail, and tombstones TV numbers. **TV numbers:** robustness across long and suspended events, registry exhaustion, link rotation and concurrency. **Reports:** sample counts and confidence on every section; ranger-effectiveness panel. |
| G Course / tee geometry + P3 | `docs/review/p3b/` | **Tee boxes:** confidence-based association of the scorecard tee to a mapped tee box; distances change origin **only after admin confirmation** ("From White tee"), otherwise "≈ mapped tee". Never scaled from yardage. **Map keys:** rounded-coordinate collisions fixed with a course-scoped key (read-old / write-new; legacy rows and locked snapshots untouched). **Scorecard corpus:** 14 synthetic degraded cards through the real pipeline; it caught two bugs (27-hole confident match; tee recognized from dropped rows). **Later association:** keeps the same round with no duplicates in History / Stats / handicap. **Discovery research:** written up. |
| H Stats, a11y, QA | `docs/review/stats/` | **Fairways:** Stats "Off the tee" shows hit / left / right / side unknown, with par-4/5 denominators and par 3s excluded; unknown is never a miss; n counts; date / format / course filters. **Deduplication:** `dedupeRecords` sits in front of History / Stats / handicap (a league-linked everyday round counts once); team-ball, provisional and test rounds are excluded from individual stats. **Contrast:** History titles fixed in all three appearances. **Accessibility:** the axe runner is restored (before: 29 failed and 42 serious or critical violations; after: 47/0 and 0). **Merge markers:** a check runs first in `run_all_tests.sh` and **before Build in the deploy workflow**. |

## 3. Integration findings (caught when combining)
1. **A2 × A1 — real defect, fixed in `b4fcb21`:** the Cup hole view crashed with `ReferenceError: saving is not defined`. A2 passed the pre-A1 saving flag, which A1 had replaced with the outbox. The save state is now derived from the match's queued ops. Caught by `hole_parity` (cup singles).
2. **C × D, tournaments:** D's locked child projection now also carries C's shotgun `groupStarts`. Completion rollback keeps C's group-aware unsettled check, and sync keeps C's `adminT3`. All 9 tournament/league worker suites pass on the combined code.
3. **A1 × B, Cup server:** B's CSPRNG ids and chat author are kept alongside A1's `statBy` and op ledger. B's finalized lockdown now refuses settings changes after finalize, so the A1 test turns stats off before finalizing.
4. **H × G:** H's dedupe means a duplicate record no longer changes the handicap. G's "control" assertion now requires that.

## 4. Final-tip results (dev `b4fcb21`)
- `bash run_all_tests.sh` (merge-marker check first): **3755 passed, 0 failed, 101 suites**.
- Running-app gates (real backend), all 0 failed:

  | Gate | Passed |
  |---|---|
  | hole_parity | **2099** |
  | score_ops_integrity (failure injection) | 60 |
  | cup_hub | 101 |
  | cup_commish | 155 |
  | rshared2_invite | 72 |
  | live_scorecard | 107 |
  | b4_hole_experience | 9 |
  | rshared_hole_experience | 4 |
  | tournament | 185 |
  | tournament_t3_shots | 43 |
  | integrity3_gate_shots | 17 |
  | p4_leagues | 177 |
  | p5_pace | 105 |
  | p3_course | 43 |
  | p3b_course_geometry | 39 |
  | rshared3_coursepicker | 86 |
  | b5_import | 11 |
  | b8_import_course | 28 |
  | stats_fairway | 41 |
  | hist_entry | 77 |
  | scorecard_visual | 84 |
  | mybag_dnd_edit | 107 |
  | gs2_drawer_parity | 150 |
  | gs2_drawer_overlay | 72 |
  | b6_players | 30 |
  | b3_entry | 9 |
  | a2f_a11y (axe, 3 appearances) | 47 (0 serious/critical) |
- Large field (144 golfers / 36 groups, miniflare):

  | Measure | Result |
  |---|---|
  | Registrations | 1.2 s |
  | Draw / start | 5 / 7 ms |
  | Scoring throughput | about 17 ops/s |
  | Live board p50 / p95 | 2.6 / 4.5 s |
  | Board after play | 29 ms |
  | Finalize | 124 ms |
  | Payload sizes | public 105 KB / staff 174 KB / state 85 KB |

  The live-board latency comes from GolfRound broadcasting the full state per op; delta broadcasts are the fix (next).

## 5. Outstanding and limitations
- **Owner acceptance:** physical iPhone acceptance of OWNER-4 (H0a–H0e) and the new Journey M. That covers real safe-area insets, the Safari toolbar, the keyboard and rotation, and thumb accuracy on the 2×2 grid.
- **Ryder Cup:**
  - Matches don't yet feed personal Stats / History; that needs a server-side design decision.
  - Queued Cup ops send only when that Cup is reopened.
  - Cross-device Cup edits are last-write-wins.
  - The commissioner "Correct a result" form works online only.
- **Rounds:** the score-vs-stat permission split is enforced in the Cup only.
- **Tournaments:**
  - Manual pairing editor.
  - T4 match play and brackets as an event format, and team formats.
  - T5 (spectator, clubhouse, course management).
  - Shotgun navigation past hole 18.
  - Series with flights, and guest totals across a series.
  - GolfRound delta broadcasts.
- **Integrity:**
  - After a lost push, a round can still accept a score for up to 20 s (the lease), as shown in the UI.
  - Retries stop after about 2 h; the change then stays shown as pending with Retry now.
- **Course intelligence:**
  - A sighting isn't checked against the ranger's own GPS.
  - GPS withdrawal removes the whole group's GPS stamps, because stamps carry no player id.
  - Confidence thresholds need owner review.
- **P3:**
  - Real-photo acceptance needs the owner's scorecard photos.
  - Legends hole 8 is **not** resolved until an admin confirms the White tee box on the real map.
  - Offline OSM extracts need an owner decision on storing OSM-derived data.
  - One Tesseract wrong-tee case remains.
- **a11y:** the hole-view map overlays weren't axe-scanned (map hosts are blocked in the sandbox).

## 6. Release candidate and rollback plan
- **Candidate:** the dev tip (`b4fcb21` code + this docs commit). Deploying it needs the owner's explicit authorization.
- **Deploy procedure:** merge the dev tip into `stage-a-live-course` (`--no-ff`), verify the tree is identical to the tested dev tip, then push. The workflow now runs the merge-marker check before Build.
- **Data:** all new stored fields are additive. There are no new DO classes or migrations.
  - Old Cup clients still work: the op ledger ignores missing op ids.
  - The course-scoped map key reads the old key.
- **Rollback:** `git revert -m 1 <new production merge>` returns to `0c42f26`.
  - It reopens the stale-projection tournament gate, unaudited league recovery, non-rotatable guest seats and Cup offline loss. Prefer a forward fix.
  - Rolling back does not corrupt data written by the new build: extra fields are ignored by `0c42f26`.
