# GS2 Package 12 — consolidated report

Date 2026-12-23. Branch `claude/cool-gates-flb7v7`, tip `637b5fd` (pushed). Production is unchanged: Package 11, `20f054f`. **Nothing in this package is deployed.**

Words used below: **observed** = seen in real data or the running app; **inferred** = reasoned, not measured; **verified** = an automated or running-app check passes; **unverified** = not checked.

## 1. Executive summary
- **Done and verified (P0):** the Greywalls wrong-distance fault is root-caused and fixed; a measurement and whole-course association engine now judges every automatic hole map against the scorecard; the popup admin is replaced by a full-screen Course Data Admin workspace with a mapping editor.
- **Done and verified (P1, part):** round history Edit and Delete; the searchable GS2 Test Golf Club with a synthetic 18-hole course.
- **Not done:** §6 course architecture, §7 leagues / Ryder Cup / registration work, §8 business readiness build-out. §9 and §10 are partly done (a new 400-connection benchmark; app-wide audits run and green).
- **Recommendation:** independent review of this increment, then an owner decision on deploying it as "Package 12a". Do not treat Package 12 as complete.

## 2. Root causes
| Report | Root cause | Status |
|---|---|---|
| Greywalls hole 7 showed about 129 yds, hole 13 about 316 | The facility has two mapped 18s. The catalog point is the shared clubhouse, inside the other course's boundary. The map parser only looked at courses at that point and treated "Marquette Golf Club" as a name match, so Heritage's holes were served, saved and cached as Greywalls'. Nothing compared geometry with the card. | observed with real OpenStreetMap data; fixed; verified |
| Admin names one word per line, buttons overlapping | The admin lived in a phone-width bottom sheet; each row was one flex line of name plus four buttons. | observed in the owner's screenshots; replaced; verified |
| Eye-slash "hide" did not really remove a round | It set a flag on that device only. Separately, a round deleted on one device lingered on other devices that already held it. | observed in code and reproduced in a two-device test; fixed; verified |
| A round's date could move | Ending a round again after reopening it overwrote its finish time. | observed in code; fixed |

## 3. What changed
| Commit | Change |
|---|---|
| `1e2a491` | §2 engine `src/lib/holeAssoc.ts` (geodesic, centerline, dogleg-aware, every tee; one-to-one association; swap / shift / reverse / duplicate / missing detection). Course choice by graded name and card fit. A map that cannot be the card is never saved; distances are withheld and scoring continues. |
| `d0dac90` | Admin server routes: dashboard, list, activity, OSM candidates, archive, read-only geometry check; map editing with create / replace / renumber / per-hole edits. |
| `077723c` | Full-screen Course Data Admin and mapping workspace; the Home popup and old mapper removed. |
| `a4b65e4` | Security: only the catalog's scorecard can steer course choice or what is saved for everyone. |
| `d61158d` | History Edit / Delete, recoverable deletion, cross-device removal, date correction. |
| `8945485` | GS2 Test Golf Club: synthetic course, restricted search, server-set test rounds, simulated position, audited reset. |
| `637b5fd` | Accessibility fixes, 400-connection benchmark, register and notes. |

Schema: four additive columns added inside the Durable Object (`holemaps.assoc`, `courses.archived`, `courses.archive_note`, `courses.sandbox`). No Wrangler migration, no new Durable Object class, no new service, no new recurring cost.

## 4. Validation evidence
| Check | Result |
|---|---|
| Full suite, every CPU core saturated (at `8945485`) | 8,750 passed, 1 failed, 177 suites |
| That 1 failure | a source-text contract in `load9_unit_test` that §2 deliberately tightened; updated in `637b5fd`; 44/0 when re-run alone |
| Running-app gates (31 scripts) | 4,549 passed, 0 failed |
| Accessibility (three appearances, now including the new screens) | 145 passed, 0 failed |
| Premium visual audit | 3,905 passed, 0 failed |
| CI on `637b5fd` (run 51240264179: full regression suite, accessibility audit, premium audit gate) | success |

New tests: `p12_assoc` 38, `p12_admin` 62, `p12_sandbox` 36 (worker); `p12_greywalls_app` 13, `p12_admin_app` 86, `p12_history_app` 43, `p12_sandbox_app` 11 (running app).

## 5. Greywalls before and after
| Hole | Card | Before (other course's geometry) | After (Greywalls geometry) |
|---|---|---|---|
| 7 | par 4, 347 from the owner's tee, SI 5 | 132 yds | 489 yds centerline, par 4 |
| 13 | par 5, 514, SI 4 | 318 yds | 550 yds, par 5 |

- The "after" lengths are the mapped back-tee centerlines, so they are longer than the owner's tee yardage. The engine accepts that range when the card has one yardage per hole.
- **Unverified:** the Greywalls card in the tests is the owner's two rows plus OpenStreetMap pars. The club's site is not reachable from here, so no official Greywalls card was used. The tests prove the right course is chosen, not that every Greywalls yardage is right.
- Production's wrong saved map is replaced automatically the first time the course is opened after a deploy. No manual correction is needed.
- Brandybrook: the official card against its map passes with 0 failing holes.
- **Not done:** real geometry fixtures for Merrill Hills, Bristlecone, Bergamont, Wanaki, Timber Ridge, and real 9-hole and 27-hole courses. Layouts made of nines report "unknown", never "ok". Swapped / shifted / reversed / duplicate / missing cases are covered with constructed data.

## 6. Admin screenshots (`docs/review/p12/`)
- Phone 390: `admin_dashboard_390`, `admin_courses_390`, `admin_map_mismatch_390`, `admin_map_osm_courses_390`, `admin_map_hole_edit_390`, `admin_course_history_390`.
- Tablet 820: `admin_dashboard_820`, `admin_courses_820`, `admin_map_hole_820`, `admin_map_course_820`, `admin_review_820`.
- Desktop 1440: `admin_dashboard_1440`, `admin_courses_1440`, `admin_map_hole_1440`, `admin_map_course_1440`, `admin_review_1440`.
- **Unverified:** satellite imagery. Tiles are blocked in the test browser, so the screenshots show vectors without imagery.

## 7. Sandbox evidence
- `sandbox_search_390`, `sandbox_round_tee_390`, `sandbox_round_green_390`.
- Verified: only a platform owner or test-club staff find the course; a signed-out visitor, an ordinary golfer, and a wrong secret get nothing; a round on it is a test round even when the client asks for a real one; its record is stored apart from real history; a real outing on it is refused; reset is owner-only, needs a reason, and is audited.

## 8. History edit and delete verification
- `history_actions_390`, `history_delete_confirm_390`, `history_recently_deleted_390`, `history_edit_round_390`, `history_edit_date_390`, `history_review_1280`.
- Verified with two devices on one account: delete asks first; Stats drops from 3 rounds to 2; a stale device's newer upload is refused; that device drops its copy on sync; restore from the other device works; an edited score and date reach both devices as the same round.
- **Not done:** changing the course or tee of a round that was played live in GS2.

## 9. Security and business findings
**Security (fixed in this package)**
- A client-sent scorecard could have influenced which map was saved for everyone. Now only the catalog's card can.
- Test-course visibility and test-round status are decided on the server from the authenticated account and the catalog, never from the client.

**Security (open)**
- Course Data Admin is protected by one shared platform key. The menu entry is shown to club members, though every request still needs the key. A per-account platform-admin role would be stronger. Owner decision.
- Hard delete and coverage endpoints remain on the server with no UI.

**Business readiness (§8): not audited in this package.** No onboarding, account-policy, friends or monetization work was done, and no billing was activated.

## 10. Capacity
New benchmark `worker/capacity400_bench.mjs`; numbers in `capacity400.json`. **Local measurement in one process, not a production capacity claim. No live system was load tested.**

| Measure (400 sockets, 20 outings) | p50 | p95 | p99 | max |
|---|---|---|---|---|
| Connect, all at once | 188 ms | 248 ms | 256 ms | 257 ms |
| First-visit registration | 420 ms | 643 ms | 663 ms | 667 ms |
| Reconnect storm, time to identified (worst of 4) | 214 ms | 223 ms | 226 ms | 226 ms |
| Score acknowledgement, all 400 scoring together | 526 ms | 785 ms | 995 ms | 1,216 ms |

- 2,400 scores applied exactly once, including across a mid-round storm; 0 lost, 0 refused.
- The server sent about 26 messages per score (each score goes to all 20 golfers in the outing).
- The existing 20-course / 400-golfer benchmark with a full outage and restart still passes in the suite.
- **Cost: inferred, unverified.** Not estimated from a Cloudflare invoice. A real figure needs the account's usage page.
- Branded loader: already in place from Package 9.

## 11. Tests and CI
- Local totals are in section 4.
- CI for `637b5fd`: GitHub Actions "Regression (no deploy)" run 51240264179, success. It ran the full regression suite, the accessibility audit and the premium audit gate. It deploys nothing.
- Typecheck: 119 pre-existing errors (was 122), none in new files.

## 12. Outstanding work
1. §6: facility / course / layout / tee revision tables; the app sending tee category in every format; nine-hole selections; handicap-estimate reconciliation.
2. §7: league dashboard, scheduling and points editor; Ryder Cup and tournament items; registration, QR, scanner and branding; Live Course.
3. §8: business readiness.
4. §2: real fixtures for the other named courses and for 9 / 27-hole courses.
5. §5: course or tee change on a live-played round.
6. §9: cost estimate from real usage; §10: physical-device pass.

## 13. Owner decisions
1. Deploy this increment now as Package 12a, or wait for more of Package 12?
2. Apply the prepared Brandybrook production correction? (Still not applied.)
3. Replace the shared admin key with a per-account platform-admin role?
4. Retire the hard-delete and coverage endpoints?
5. Who may find the test course: owner and test-club staff only (current), or wider?
6. Accept a live OpenStreetMap smoke test after a deploy?
7. Imagery: confirm the Esri World Imagery terms for commercial use (an open item from earlier packages).

## 14. Release and recovery plan
- Release only on the owner's explicit authorization: promote the reviewed tree to `stage-a-live-course`.
- STORE_JOURNAL and CUP_HISTORY stay off. No billing. No mass import.
- Rollback target: `20f054f` (Package 11).
- **Rollback caveats:**
  - Package 11 code does not know the `sandbox` or `archived` columns. After a rollback the test course would appear in public search and archived courses would reappear. Before rolling back, remove the test course in the admin, or roll forward instead.
  - Deleted rounds stay deleted after a rollback; the 30-day restore list would not be shown until the new code returns.
  - All four new columns are additive and are ignored by older code.

## 15. Physical acceptance checklist (owner's phone, after any deploy)
1. Greywalls: start a round, open hole 7 and hole 13. Distances should suit a par 4 and a par 5.
2. A course with no reliable map: scoring works and a "being checked" notice replaces distances.
3. Menu, Course Data Admin: long names read as sentences; no overlapping buttons; satellite imagery shows under the map.
4. Mapping editor: pinch zoom, rotate, drag a green, undo, swap two hole numbers, save with a reason.
5. History: pencil and trash on each round; delete one, confirm it leaves Stats; restore it from Recently deleted.
6. History on a second device: the deleted round is gone there too.
7. Edit an entered round: change a score and the date; it stays one round.
8. Search "GS2 Test": the test course appears, labeled. Start a round; use Tee / Mid-hole / Green.
9. Sign in as another golfer: "GS2 Test" finds nothing.
10. Low power appearance: the red Delete text is readable.

No physical-device acceptance has been performed.
