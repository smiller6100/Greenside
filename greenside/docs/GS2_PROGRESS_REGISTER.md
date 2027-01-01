# GS2 — Consolidated Progress Report (outstanding requirements register)

Owner/ChatGPT status snapshot across the whole app. Companion to `docs/GSS_REQUIREMENTS_REGISTER.md`
(requirement detail) and `docs/GSS_QUALITY_GAPS.md`.

## Live now: `d745f2d` (2027-01-01 18:05 UTC): maps judged hole by hole (owner finding). Rollback: `1b2814c`

Authorized by the owner for this version alone. Checked live, reading only: 13 of 13. M6 is not in it. The first release run stopped on a test that tapped a map still starting (`7752343` corrects the test); the same version passed on the second run.


- **Finding.** Wanaki had all its holes in Course Data Admin and "No hole map for this course yet" in Everyday Golf. Reproduced with its own catalog record and map. Not the draft and not publication: the provider's scorecard has two pairs of yardages
  exchanged (2/3, 5/6), so the card as a whole proved nothing, and a record that does not say where its location came from had nothing else to prove it with. All eighteen holes were withheld. (Whether the live record lacks that source was not read: live data was not touched.)
- **Now.** Conflicting holes are set apart and go to Needs Review by number; the others are shown when they prove the map by themselves on the measured yardages. Wanaki: 17 holes shown, hole 2 waits. A hole without a number no longer hides the numbered ones. A course named word
  for word, without a recorded source for its location, is shown when every par agrees and no length contradicts the card. The map workspace says what golfers see. Everyday Golf, Cups, leagues, tournaments and outings read the same map through the same code.
- **Measured** on 594 whole maps in four states with the clubs' own cards: 91 were hidden when the location has no recorded source, 45 are now (20 need that source, 25 really disagree with the card). Real cards of other courses, 101,606 pairings: 3 shown before, the same 3 after.
  Other courses' holes re-ordered to fit, on random sets not used for the limits: as many before as after.
- **Open:** Wanaki's card needs the club's yardages for 2, 3, 5 and 6 (a person; nothing was corrected).

## Live before: `1b2814c` (2027-01-01 14:55 UTC): Packages 17, 18 and the 18A corrections. Rollback: `87bffc1`

Authorized by the owner for this version alone. Checked live, reading only: 13 of 13. No course was imported, and M6 is not in it.

## Live before: `87bffc1` (2026-12-30 18:24 UTC): mapped water, Course Data Admin, Wisconsin survey

## Wisconsin course expansion (owner, 2026-12-30): built on `claude/cool-gates-flb7v7`, NOT live, nothing imported

- **Scorecard rows.** A handicap or par row belongs to the tees or the category its label names; without a label, to the group of tees it is printed with; never women's by position. Two values in one box are both kept.
  Scan, editor, checks, storage and play use one rule (`src/lib/cardScope.ts`).
- **Four words** (Discovered, Mapped, Playable, Verified) in the existing workspace, map and scorecard apart (`src/lib/courseReady.ts`).
- **Prepared scorecards**: `src/courses/wi.json`, 53 facilities, 58 courses (50 whole scorecards). Nothing is replaced silently; an approval counts only for what was on the screen. Preview, add once, take back, one listing per course in search (`worker/coursePackage.ts`, `POST /api/admin/courses/package`). Inside Statewide Imports, no new screen.
- **Needs Review** opens the scorecard at the hole a question is about, and names each state that was read with what is left.
- Results, readiness of the first ten, open questions: `docs/review/p16/wisconsin/README.md`. No migration, key, cost or new storage. **Rollback: `87bffc1`.**
- **Open, owner:** release of this software; then the first import (eight courses at once, Hayward and Brown County after one answer each). They are two decisions.

## Package 17: course data engine and course authority (owner, 2026-12-31): LIVE with `1b2814c` except M6, nothing imported

- **A state from one file.** `tools/courses/` reads OpenStreetMap extracts for any region, whole shapes, resumable, and names what changed since. Wisconsin 489 courses, Michigan 841, Illinois 620, Minnesota 469, listed in Statewide Imports.
- **Clubs' own scorecards.** A crawler that keeps to robots.txt, asks once, remembers, and marks what it is unsure of. 49 Wisconsin clubs' documents; no value it was sure of was wrong; it reads about half to four fifths of a card, so a person or a second reading completes it.
- **Who may change a course.** GS2 administrators, and administrators of a club with an approved claim to that course. Golfers never, by no route; removal works at once. Older installed apps keep working, without changing the shared course.
- **Starting a round** no longer asks for a photo of the course's card. A missing card is one task for GS2. History still takes a golfer's own finished scorecard.
- **Phase 2 (2026-12-31).** Websites known for 2,115 of 2,419 courses in four states (1,346 before). The reader's certain values on cards it had never seen: 80.0%, then 95.1% right (goal 99%, not reached; every wrong one was another course's card). So software
  only starts an unfinished scorecard; a person compares and saves it. Nine courses assembled that way. Access is read again inside the write. The data engine has its own CI gate. Pilots, offline: heights good enough, greens from photographs not.
- **Phase 3 (2026-12-31).** The four states' club websites were read (678 courses with documents). Prepared by hand: Wisconsin 157 facilities, Michigan 21, Illinois 22, Minnesota 21; 202 of the 221 read twice and equal by two separate AI readings, none by a person yet. **163 can be published together** (Wisconsin 119:
  72 with distances, 47 for scoring), in groups, the first eight first. Software on unseen cards: 99.7% of its certain values right. **Build Course** places all holes of a scorecard on the map's greens and tees and leaves the doubtful ones to a person; greens from aerial photographs only as proposals. Heights for comparison
  in the map workspace. Removing staff is confirmed by the catalog; a claim belongs to the course record. Course search finds any of a course's words.
- Not done: a person's comparison of the cards; heights for golfers; the USGA's vendor programme. (The collected documents were read in Package 18.)
- Report: `docs/review/p17/README.md`. No migration, key, cost or new service. **Rollback: `87bffc1`.**

## Package 18: course database, Clubhouse Intelligence and Operations (owner, 2026-12-31): LIVE with `1b2814c` except M6, nothing imported

- **Prepared course data left the public app** (it was in `4724b6d`, never live): the server gives it to administrators only, later batches are added as files. **Do not deploy `4724b6d`.**
- **Both a whole map and a card read twice:** 391 of 2,396 courses (16.3 %; 122 before the cards, 347 at `4724b6d`). Goal 75 % = 1,799. The map alone is whole on 904. 0 published, 0 compared by a person, 0 checked on the ground.
- **Build Course** places more holes, asks the most telling question first, says what it is least sure of; a tee or green can be marked by standing on it.
- **Course Management** in six places with starter, ranger and superintendent; Live Course sends groups off; the course as it is today, for golfers too; a report for a day, a week or a month.
- **18A, corrections before release** (owner, 2027-01-01): staff rights read last before every club answer; today's pins and greens bound to one hole of one drawing; starter and ranger only for real groups, once; the report counts every event on its day. Courses are now counted
  hole by hole against the card: and only when the real app opens every hole: **445 of 2,395 (18.6 %)**; 33 more wait for their map to be confirmed, 89 lack one answer on their card. At the start of 18A it was 358 by this rule (391 by the older, looser one). **Do not deploy `33c0f48`.** **Released as `1b2814c`, live.**
- M6 begun on its own, not in the candidate: outings repeated, waiting lists that fill by themselves, the report beside the days before, league sign-up with places and a waiting list.
- Not done: pace history, shot maps for clubs (M6), routing diagrams, iPhone, a person's comparison of any card.
- Report, numbers and the owner's decisions: `docs/review/p18/README.md`. No migration, key, cost or new service. **Rollback: `87bffc1`.**

## Before that: `9d89e81` (Phase B, second part, below). Before it: `340eaa9` (first part), `38b5b68` (Phase A), then `fab7f60` (2026-12-28): Package 15 plus one privacy fix, owner authorized

`fab7f60` = `bb26492` and S1 alone (`GS2_STABILIZATION.md`). Release run 52374813376, success on the third attempt; nothing was
published before every test passed. The first two attempts each stopped at a different test that relied on the speed of
GitHub's machine; both reproduced, both corrected on development. Checked live, read only, signed out: `tools/verify_live.sh`
13 / 0, six screens on phone and desktop without an error. Rollback from here: `bb26492` (brings the privacy defect back). A later release rolls back to `fab7f60`.

## Course search (owner, 2026-12-29: "build both search fixes, don't deploy"): live since 2026-12-30 (`75bb797`)

S14, S16 and the map search in `GS2_STABILIZATION.md`, one commit of its own after the Hole View refinements. No migration, no key, no new cost. **Rollback: `9d89e81`**; courses found on the map stay in the catalog as ordinary unverified
courses. **Review of `3ac3e3c` (2026-12-29):** S15, S17, S18 and S19 corrected on the same branch, still NOT live. "OSM builds the course, the scorecard completes it": a course opens with its maps before its card is known, and the golfer's scan
completes that one record (tees, yardages, par, stroke index, ratings, slopes, printed totals, a women's row). Limits: ratings and totals depend on what the vision models read off a real photo, tested here with set replies only; a map that says nothing about its hole count
is never saved by itself; a card scanned while adding a past round still names its course from the card. Picture: `docs/review/p16/course/course_scan.jpg`. Open: the owner's release; the owner's GolfCourseAPI and GolfCore accounts (limit or key). Picture: `docs/review/p16/course/course_search.jpg`.

## Hole View refinements (owner, 2026-12-29): live since 2026-12-30 (`75bb797`)

Three findings from the owner's iPhone, S11 to S13 in `GS2_STABILIZATION.md`: 67,624 yards away from the course, the white strip behind the clock, the shot panel over the hole. Rules, limits and the changed
test expectations: `docs/review/p16/PACKAGE16_PHASE_B.md`, "Hole View refinements". No server change, no new cost. **Rollback: `9d89e81`.** Open: the owner's release, then D9 on a physical iPhone.

## Package 16 Phase B, second part: the course is the screen, and the Smart Caddie completed. LIVE since 2026-12-29 19:12 UTC (`9d89e81`). PACKAGE 16 PHASE B IS CLOSED

Built 2026-12-29 on `claude/cool-gates-flb7v7` on top of `340eaa9`. Full-screen hole for all five ways to play, one navigation (Leave, Scorecard, Hole), one Scorecard
with Net, Gross and Games where they mean something, hazard distances on request (B8), the golfer's own spread (B4) and margins from it (B7). Rules, decisions, limits and the
changed test expectations: `docs/review/p16/PACKAGE16_PHASE_B.md`, "Second part". It also corrects S9 and S10 (`GS2_STABILIZATION.md`). No server migration, no new
service, no new cost. **Rollback: `340eaa9`.**
The independent review of `e19d3f1` asked for four groups of corrections (every hazard weighed, the direction of a shot, the wording of the range, the overlay over the tee); the owner added
optional distance arcs to the same package. All done; same document, "Independent review of `e19d3f1`" and "Distance arcs".

Released on the owner's explicit authorization, exactly the reviewed candidate `9d89e81d129273396e60dc8951696ac2ea45962f`, fast-forward from `340eaa9`. Release run 52590199976, success on the first
attempt. Checked live, read only, signed out: `tools/verify_live.sh` 13 / 0, five screens on phone and desktop without an error, course search answers identical before and after, the new hole view
code served. No server migration, no configuration change. **Open:** acceptance on a physical iPhone, D1 to D8 in `GS2_STABILIZATION.md`. Phase C, the camera Shot Tracker and Swing Sim are not started and wait for the owner.

## Package 16 Phase B, first part: tracked shots, club distances and confidence, LIVE since 2026-12-29 11:53 UTC (`340eaa9`)

Released on the owner's explicit authorization, exactly the reviewed candidate `340eaa9735423bcaa181c79dd1d2d69b87c8d0ce`, fast-forward from `38b5b68`. Release run 52512159628,
success on the first attempt. Checked live, read only, signed out: `tools/verify_live.sh` 13 / 0, five screens on phone and desktop without an error, tracked shots refused
without a sign-in. Not yet tested on a physical iPhone.

First part (B1, B2, B3, B5) built 2026-12-29 on `claude/cool-gates-flb7v7`; fixes S3 there. Rules, proof and open decisions:
`docs/review/p16/PACKAGE16_PHASE_B.md`. The independent review of `6ac17d3` accepted it in principle and asked for four groups of corrections (deletion and late answers, exact
limits and expiry, test rounds, carry against total); same document, "Independent review". The review of `b5608e6` found two more (an upload
delayed past Delete all, the limit on deletion records); both corrected, same document, "Second review". **Rollback: `38b5b68`, then `fab7f60`.**
B8, B4 and B7: the second part, above.

## Package 16 Phase A: premium golf and course intelligence, LIVE since 2026-12-29 00:56 UTC (`38b5b68`)

Released on the owner's explicit authorization, exactly the reviewed candidate `38b5b680f728db51caafedd4b967f7ad2aa7f947`, fast-forward
from `fab7f60`. "Deploy Greenside" run 52418308292: every test and gate passed on the first attempt, then it published. Checked live, read
only and signed out: `verify_live.sh` 13 / 0; every app file is the one built from that commit (the mapper page answers at `/mapper`, same bytes);
eleven screens on phone and desktop, no page or server error; accounts, club, administrator and issue addresses refuse without a sign-in;
six course searches byte for byte as before the release. No storage migration, and no change to billing, administrator accounts or any
switch. What a signed-in golfer has cannot be read from here; that it is kept rests on `worker/p16_rollback_test.mjs` (live release, this one,
back, and forward on one storage). **Rollback: `fab7f60`,** never `bb26492` (privacy defect). iPhone checklist: `docs/review/p16/IPHONE_CHECKLIST.md`, not run yet.
S3 (tracked distances mixed on a shared phone) went live corrected in `340eaa9`.

First candidate `6467819`; the independent review asked for five groups of corrections before release. All five are done on development;
root causes, corrections and proof: `docs/review/p16/PACKAGE16_PHASE_A.md`, "Review corrections". It holds the released S1 and the
fixes for S2 and S4 to S8. The second review (of `95e60a3`) asked for three more: incomplete rounds, courses and layouts nobody can identify,
and issue titles; done, same document, "Final corrections". Phase B and C are plans only: `docs/ROADMAP_FUTURE.md`.
**Waiting for the owner:** review of the corrected candidate, authorization to release it, and which of Phase B or C starts first.

## Package 15 is LIVE (2026-12-28, owner authorized `bb872ce`)

Production `bb26492` = exactly the content of `bb872ce` (same tree `205caf0`). Release run 52191534575, second attempt, success. Now in stabilization: fixes only.

- **The first attempt published nothing.** Two of 154 browser gates failed: the dashboard test's "90 minutes ago" event is yesterday between 00:00 and 01:30 UTC (reproduced; fixed on development, `42062f3`, not part of the release), and the browser process stopped on GitHub's machine during `prem_compete` (cause not found; 6,609 / 0 here and in every other run). Only those two jobs were run again, on the same commit.
- **Checked live, read only, signed out:** `tools/verify_live.sh` 13 / 0; all 100 app files identical to a clean build of `bb26492`; eleven screens on phone and desktop open with no page or server error; account, friends, club and admin addresses refuse without a sign-in; six course searches answer exactly as before. Not done on production, because it would write data: signing in, creating a round, scoring.
- **Data:** no storage migration and no configuration change. Billing, `ADMIN_ACCOUNTS`, `STORE_JOURNAL`, `CUP_HISTORY` stay off. No course data was changed.
- **Rollback:** `0e5f7df` (Package 14). Accounts, rounds, scores and events stay as they are (`worker/p15_rollback_test.mjs`). While rolled back: Package 14 lets staff delete a week that was reopened after being final; archived events show as ordinary ones; whole competitions cannot be deleted. Back on Package 15 the protection returns, also for weeks finalized and reopened meanwhile (measured on local copies). So during a rollback: do not reopen final weeks.
- **Open:** the owner's iPhone checklist (`docs/review/p15/IPHONE_CHECKLIST.md`); approval for the Merrill Hills and Ironwood corrections (`docs/review/p15/PROD_CORRECTIONS.md`).

## Package 15: final targeted release corrections (live since 2026-12-28)

Reviewed candidate `f88082e`. Production stays `0e5f7df` (Package 14), which is also the rollback. "Before" is the same test on `f88082e`.

| # | Finding, root cause | Correction | Proof, before / after |
|---|---|---|---|
| 1 | A finished scramble, best ball or best 2 outing could be deleted for good: only golfers' own full cards counted as a result | One rule for server and app (`src/lib/outingFinal.ts`): own ball, best ball, best 2 and scramble; a team's card is a card. Once there was a result, clearing scores or removing golfers does not make it deletable. The club's outing screen said "Delete" for every finished outing; it says "Archive" | `worker/p15_release_test.mjs` A; whole test 42 failed / 0 failed, 197 checks |
| 2 | Reopening a final league week or Cup removed its protection; the league, season, week or Cup could then be deleted | "Was final once" is kept for good, also for weeks reopened before this release. The result as it stood is stored before anyone corrects it. League, season, week, Cup: archive only. A tournament's official result is never withdrawn; an outing has no reopen. A week made final by mistake with no card in it still deletes | same test, B; `worker/integrity3_league_test.mjs` |
| 3 | Two first requests at the same moment could each start a deletion and forget the other's unfinished rounds; the server could stop between the record and its alarm; a lost Archive answer said "Nothing was changed" | Decision, rights and existing record are read again inside the serialized step; record and alarm are written as one; an unfinished record is never replaced, and each round is ticked off by itself. A lost Archive answer is asked again; if still unknown, the app says so. Archive pressed twice never restores | same test, C and D (stopped at every step, restarted, finished with nobody asking); `ux/p15_archive_app_test.mjs` |
| 4 | The estimate took 10 to 36 hole cards, cards with no par, and the round's card for a golfer whose own tee card was missing | Exactly nine or eighteen holes, on the golfer's own tee and category, every par known and none in doubt. The rest stays in History and statistics with one line that says why. Nothing calls a card verified because it looks right | `worker/p15_data_test.mjs` 15 failed / 0 failed on the first 48 of its 52 checks |
| 5 | Merrill Hills 17 and Ironwood | Still questions in Course Data Admin after repeated audits, closed only by a correction. Corrections prepared, not applied: `docs/review/p15/PROD_CORRECTIONS.md` | `worker/p12f_mapaudit_test.mjs` L |

Found on the way and repaired: after a golfer corrected their tee, the phone's History record kept the old tee's name on the golfer (`src/lib/account.ts`); with rule 4 that round would have been left out.

**Test expectations changed:** none was relaxed. `integrity3_league` deleted a season whose week had been final and reopened; it now proves that is refused, and deletes a season that was never final. `package_a_history` gives its rounds a scorecard and adds that one without a card is not used.

**Results (2026-12-27, one full run on the final application code).** Regression under CPU load 15,178 / 0, 265 suites. Browser gates 153 of 154 in one run, 38,898 checks with the last repaired and run again; accessibility 205 / 0; premium 10,800 / 0; WebKitGTK 113 / 0 (Linux WebKit, not an iPhone); type check no new errors.
The one that failed was a check that read the invitation card, which also names the tournament, before the tournament had opened (`ux/p13_play_app_test.mjs`). Reproduced; it now waits for the tournament itself and proves more than before. GitHub runs all of it again on the exact commit.

**Limits.** The stored earlier result of a reopened week or Cup has no screen. Nothing automatic can show that Ironwood's Meath 5 and 8 are wrong. Physical iPhone: not tested.

## Package 15: independent review corrections (live since 2026-12-28)

Reviewed candidate `16ea5ee`. Production stays `0e5f7df` (Package 14), which is also the rollback. "Before" is the same test on `16ea5ee`.

| # | Finding, root cause | Correction | Before / after |
|---|---|---|---|
| 1 | A repeated delete of something already deleted was answered before anyone's rights were checked, so any account learned its name and counts | Every request on a deleted competition is authorized again: staff by their role now, a golfer by the account or host key that owned it. Everyone else gets the plain refusal. Rights are checked before a tournament's rounds are touched. A preview never changes anything | `worker/p15_review_test.mjs` (four kinds, club and golfer): 185 failed / 0 failed, 277 checks |
| 2 | A competition with final results could be deleted for good; if handing a result to a golfer's history failed, that result was lost | Final results are archived, never deleted: a league with a final week, a finalized Cup, an official tournament, an outing that was ended or has a finished card. Archive moves it to a closed "Archived" section and changes nothing in it; Restore is one tap. Unused or cancelled ones are deleted | same test, `ux/p15_archive_app_test.mjs` |
| 3 | A deletion cut short after its first write stayed half done: Delete again answered "already deleted" and did nothing (tournament rounds and golfers' names stayed), and the app could say "Nothing was deleted" when it was | The deletion record carries what is left to do. Delete again finishes it, and so does the server by itself within about 15 seconds, also after a restart. A lost answer is asked again; if it still cannot be known the app says it could not confirm and that trying again is safe | same tests, with the server stopped at each step |
| 4 | Turning "Accept shared rounds" off refused new rounds only; rounds already shared stayed on the staff board, TV, displays and reports | It ends every share at once, in all four, after one question. Turning it on again brings nothing back; each golfer shares again. A club that had already switched it off is cleaned on its next read. The consent check is the last thing each view does, so a golfer who stops while a board is being built is not in it | `worker/p15_consent_test.mjs` 17 failed / 0 failed, 34 checks |
| 5 | A par the map contradicts was used against the map but never shown to anyone; a course could hold the position of a namesake in another state unnoticed | Both become Course Data Admin questions for any course (Mapping Center: "Check the scorecard's par", "Saved position is in another state"). Nothing is changed automatically; they close when the record is corrected. Existing courses are asked at their next map check or audit | `worker/p15_data_test.mjs`, `worker/p12f_mapaudit_test.mjs` section K |
| 6 | The estimate stretched a round stopped at 10 to 17 holes to eighteen, and used a card whose par its own yardage rules out | The estimate takes a full nine or eighteen, every par known and none in doubt. The round stays in History and statistics, and History says in one line why it is not in the estimate. Wording says GS2 estimate, not an official index | `worker/p15_data_test.mjs` 9 failed / 0 failed, 27 checks |

**Rollback:** `worker/p15_rollback_test.mjs` also proves that the live release does not reopen deleted competitions, reads archived ones as ordinary ones with every score, and that ended shares stay ended.

**Course evidence (nothing in production was changed).**
- Merrill Hills 17: stored par 4. The club's 2026 card (`worker/fixtures/corpus/legend_merrillhills_2026.json`: par 5 men and ladies, 537 from Black, stroke index 2, total 72), OpenStreetMap (par 5, read 2026-12-27) and the owner agree on par 5. Several stored yardages and stroke indexes also differ from that card. Ready for the owner to correct from the card.
- Ironwood, The Meath: stored par 4 3 4 4 5 3 5 4 4. The owner's photo of the card: 4 3 4 4 4 5 3 5 4 (holes 5 to 8 differ). GS2 already questions 6 and 7, where yardage rules the par out. The stored position is in Ohio; the club is in Sussex, Wisconsin. The Callow and Birr yardages differ between sources and stay unresolved.

**Test expectations changed:** none was relaxed. Test cards that were impossible as golf now look like real ones: `xscreen_consistency` and `wsg_friends` (eighteen par 4s, which is how a provider's missing par arrives; the friends check now compares each hole with its own par) and `past_card`, `hist_entry_app`, `sim_live_app` (par 3s of 303 to 385 yards). `privx_matrix` lists the new internal archive message and proves no public address reaches it. `phase0_integration`'s stand-in for the server platform gained the one real method the Cup now uses.

**Found by the regression and repaired:** when a golfer withdrew while a board was being built, the round was gone but its anonymous tracking number was still in that one answer. Marks, sightings, numbers and links of a round that has left now leave with it.

**One browser check was measuring too early:** `prem_compete` once read a screen during its 0.2 second fade-in, when the screen's code arrived late. Reproduced by delaying it; the check now waits for the loader to hand over. The contrast limit is unchanged and the screen at rest passes.

**Results (2026-12-27).** Full regression under CPU load on the final code: 14,944 passed, 0 failed, 264 suites. Browser gates: 153 of 154 in one run, the last (above) repaired and run again, 38,893 checks. Accessibility 205 / 0; premium 10,800 / 0; WebKitGTK 113 / 0 (Linux WebKit, not an iPhone); type check no new errors. GitHub runs all of it again on the exact commit.

**Limits.** A long but possible par 4 on a course with no map par is not questioned. The estimate treats a par 3 over 280 yards from a full-length tee as in doubt (the owner's existing limit); the few real ones are left out of it. Position is checked for US addresses only. Physical iPhone: not tested.

## Package 15: Site-Wide Refinement and Live Course Operations (live since 2026-12-28)

Start: production `0e5f7df` (= dev `2f1f235`), development `03a0f4f`. Rollback of a Package 15 release = production `0e5f7df`, proven both ways on one storage (`worker/p15_rollback_test.mjs`).
Design rules that last: "Design standards" in `greenside/CLAUDE.md`. Checklist: `docs/review/p15/IPHONE_CHECKLIST.md`.

| Item | Request | State, root cause | Proof |
|---|---|---|---|
| A1 | Side-game standing: one line in the hole selector, no banner | done. The banner was its own block above the map. One line for every game, match, Cup and tournament; tap it for all standings and presses. No scoring rule changed | `worker/hole_standing_test.mjs`, `ux/p15_golf_app_test.mjs`, `ux/hole_parity_test.mjs` |
| B2 | Friends privacy only behind the gear | done. "Let golfers find you by name?" card removed; every saved choice unchanged, off stays off | `ux/p14_friends_app_test.mjs` |
| B3 | No saved partners in Friends; one person once; pending, then accepted | done. Saved partners are names, not accounts, so the same person could show twice, once as a "partner" and once as a request. They stay in Add golfers | `ux/p15_golf_app_test.mjs` |
| B4 | Tap a card to open the profile; Invite to Play first | done. View profile button removed | `ux/p14_friends_app_test.mjs` |
| C5, C6 | No simulator or competitive switch at Start | done. Package 14 had put both on Home. Simulator golf starts from Add a past round | `ux/sim_live_app_test.mjs`, `ux/p13_compete_app_test.mjs` |
| C7 | One screen, one scorecard and one simulator switch for past rounds | done. There were two screens with two scorecards | `ux/hist_entry_app_test.mjs`, `worker/past_card_test.mjs` |
| D8 | Page descriptions removed across the app | done. Kept: errors, empty states, warnings before something final, consent, privacy facts | walk of every audited screen |
| D9 | Pull to refresh everywhere, no Refresh buttons | done. One reader per screen (`src/lib/refresh.ts`), one gesture (`src/lib/pullGesture.ts`), one request at a time. Never on Hole View, a round being scored, a map, a field or a dialog. A keyboard and screen-reader button does the same | `ux/p15_refresh_app_test.mjs`, `ux/p15_live_app_test.mjs` |
| E10 | No typed reason for routine deletion | done. Who, what and when are recorded by the server. Reasons stay for corrections to official results, reopening, overrides and member account changes | `worker/p15_delete_test.mjs`, `ux/p15_delete_app_test.mjs` |
| E11 | Running events apart from playing in them | done. "I'm playing too" removed; the server refuses a join made with staff access | `worker/ctx9_test.mjs`, `ux/ctx9_app_test.mjs` |
| E12 | A league stays after its season is deleted | done. Cause: only the season could be deleted; no screen or route deleted a league, outing, tournament or Cup. Now each can be, once, and nothing brings it back. The owner's real league was not touched | `worker/p15_delete_test.mjs`, `worker/p15_rollback_test.mjs` |
| D13 | Same headers, cards, buttons and selectors | done. `src/p15_ui.css`: one 50 px title bar, one selector, one navy button; club screens tidied | premium audits |
| F14 | Live Course: who is on the course now | done. Cause: the board returned every event the club owned. Rule: `src/lib/liveNow.ts` (finished, future and inactive events never show). Owned Cups and leagues added | `worker/p15_live_test.mjs`, `ux/p15_live_app_test.mjs` |
| F15 | Simulation of a full course | done, test club only. Mixed events, real speed or faster, pace that means something; Stop removes every simulated group, mark and time | `worker/p13_sandbox_test.mjs`, `ux/p13_sandbox_app_test.mjs` |
| F16 | The map comes first | done. It fills the screen on a phone; full screen, tablet, desktop, landscape. "No saved hole map" at a mapped course was an old test outing choosing the map | `ux/p15_live_app_test.mjs` |
| Home | Rounds arriving late pushed Start down (the known fault below) | done. Home holds that space for up to 0.35 s; anything later is offered in one line instead of moving the page | `ux/p15_golf_app_test.mjs` |

Found and repaired on the way: a round with a hole whose par is unknown counted that par as 0 in the handicap estimate, and Home and the join sheet skipped the outdoor-only rule (`worker/b3_handicap_test.mjs`).

**Privacy on Live Course, for review.** Choosing a course for a private round gives the club nothing: no names, scores, positions, not even that a group is out. An everyday, golfer-run league or Cup round appears only after its golfer shares pace AND the club accepts shared rounds;
then the club sees a group number, size and pace from score times. Groups without GPS are drawn at the hole they last scored, marked Estimated, to staff only; public displays draw GPS only. Proposed, not built: (a) offering the club by itself in the round's menu (a look-alike club could collect rounds; the share link has a QR code in club Settings instead);
(b) each golfer choosing to let a club see their name, score or position, one switch per round, off by default.

**Open, for the owner.** Merrill Hills hole 17 is a par 5 (stored as 4). Ironwood: The Meath par row, holes 5 to 8; Callow Blue 4 and 5 and Birr Blue 1 yardages; some hole handicaps; the map position (see "Ironwood" below, which replaces the earlier "yardages swapped" finding). No course data was changed. Confirm the cards are current, then correct them on the scorecard screen or authorise it.
**Limits.** An installed older app can still show "I'm playing too" until it updates. An outing a golfer made from the club dashboard before this package has no recorded organizer, so only club staff can delete it. The record of deletions is kept by the server and has no screen yet. Physical iPhone: not tested.

**Results on the finished code (2026-12-27).** Full regression under CPU load: 14,575 passed, 0 failed, 261 suites. Browser gates: 153 of 153 green; the first full run had 14 failing, each repaired and run again, so the one complete pass on a single
commit is GitHub's. Premium audit 10,800 / 0; club and event screens 5,186 / 0; accessibility 205 / 0, no violations; WebKitGTK 113 / 0 (Linux WebKit, not an iPhone); production, Package 15, production, Package 15 on one storage 21 / 0. No new audit exception. Pictures: `docs/review/p15/`.
The full browser run found three real faults: the late-golf line covered "Create round" while a planned round was being started; a single view was drawn as a 22 px button; and the line "Everyone from last time is invited" had been cut by mistake.

**Test expectations changed, and why.** Nothing was relaxed to pass.

| Tests | Change | Reason |
|---|---|---|
| `intelnav_unit`, `intelnav_routes`, `p13_sandbox`, `p13_cmdash_app`, `p5_pace` | everyday groups are not an event; yesterday's round is not live; the new simulator | F14, F15 |
| `sim_live_app`, `sim_app`, `p13_compete_app`, `hist_entry_app`, `p12_history_app`, `prem_personal_states`, `a2f_a11y` | no switches at Start; one past-round screen; late golf offered in one line | C5 to C7, Home |
| `ctx9`, `ctx9_app`, `desk8_app`, `integrity3_league`, `p12f_integration` | staff access cannot join an event (now refused with 409) | E11 |
| `pickq_identity`, `tournament_t6`, `hole_parity`, `test_site_app`, `test_site_own_app` | the standing is in the hole selector; `hole_parity` subtracts that line's measured height, same tolerance | A1 |
| `p14_friends_app`, `p14_golfers_app` | card opens the profile; no saved partners or name card in Friends | B2 to B4 |
| `round8_round_home`, `p12f_mapaudit_app`, `wsf_shotgun_app`, `gap4_account_app`, `rv2_club_app`, `whs8_shots`, `coursecomp_app` | shorter wording; the facts that matter are still checked | D8 |
| `webkit_smoke` | Home is shorter and scrolls 89 px, so "scrolled past the heading" is measured by the heading's own height, not a fixed 100 px | D8 |
| `privx_matrix`, `p12f_tenant_matrix` | the new deletion routes added to the access checks | E12 |

## Package 14: DEPLOYED 2026-12-27 14:40 UTC as `0e5f7df` (tree = dev `2f1f235`), owner: "I authorize production deployment of this exact candidate."

Deploy run 52122220806: every gate and the deploy passed on the first attempt; `verify_live.sh` 13/0; the live tree is the tree of `2f1f235`; `/api/golf`, `/api/friends`, `/api/friends/find` and
`/api/account/find` answer 401 without a sign-in. Rollback target: `6aa6d73`. No Worker or deploy setting changed; billing and inactive administrative features stay off. No course data changed.
Open: the owner's iPhone checklist (`docs/review/p14/IPHONE_CHECKLIST.md`), Merrill Hills 17 par 5, the Ironwood card. The text below was written before the release.

**Known fault found after the release, not fixed (no development authorised).** GitHub run 52124361903, on a documents-only commit, failed one check of 10,800: `pp_bell` at 320 px, layout shift 0.11
(limit 0.10). Cause, reproduced on every try at 320 px: when the account has a second round in progress that this phone has not seen, Home draws first, then "Also in progress" (`HomeResume.tsx`) arrives with the account's rounds
and pushes Start down (104 px at 320, 91 px at 390, about 0.2 to 0.35 s after opening). The audit sees it only when another screen has already started a round on the shared test account, so it passes or fails by order. No score or round is affected.
Repair for the next round: Home waits briefly for the account's rounds, as Today's Golf already does, with a test of its own. The limit stays 0.10.

Start: production `6aa6d73`, development `013a98d`. Rollback of a Package 14 release = production `6aa6d73`, proven on Package 14
data in both directions (`worker/p14_rollback_test.mjs`, 26/0, with a simulator round in progress). No deployment without the owner's explicit yes. Principle: fewer steps, fewer words, less scrolling, more golf.

| Item | Requirement | State |
|---|---|---|
| A | Golfer search: first, last, full name, partial username, exact friend code, results as you type; separate name and username controls, nothing broadened silently; accounts, friends and saved partners kept apart; why a saved partner could not be found | done. `worker/golferDir.ts`, `worker/friends.ts`. Name search is OFF for everyone until each golfer chooses. Cause: the old search took only a complete username or code, and saved partners (names, not accounts) were labelled "Friends" |
| B | Friends screen: golf first, Plan a Round, search, requests, text and QR, View Profile / Invite to Play, 15 rounds with scorecards; privacy, code and blocked behind a gear; no social feed | done. `src/screens/Friends.tsx`, `src/components/friends/` |
| C | Plan / Invite inside Friends; Schedule tab (list, optional calendar) with rounds, leagues, outings, tournaments, dated Ryder Cups; Everyday shows Today's Golf only on the day, hidden when empty, Start / Resume, no duplicate rounds | done. `Schedule.tsx`, `PlayUpcoming.tsx`. A small optional Date was added to Ryder Cup setup so a Cup can be listed |
| D | One notification bell with a count; requests, acceptances, invitations, changes, cancellations, day-of reminders; direct answers; correct across devices and accounts; no paid service, no polling | done. `worker/golfFeed.ts`, `GolfBell.tsx`; refreshed on open, return and change only |
| E | Planned-round title: default "Golf", no weekday added, editable, carried through; renaming keeps every answer | done |
| F | Original compact scoring bar everywhere; no explaining paragraph; green handicap-stroke mark; more map | done. `HoleMapGL.tsx`, `src/p14_score.css`. One line from 374 px wide (110 to 59 px high), two lines on a 320 px phone |
| G | Scorecard marks identical everywhere; holes 15 / 16 yardage | marks done (one rule, `scoreMark` in `golf.ts`). Cause: Ironwood's stored source record. The club's card (owner's photo, 2026-12-27) shows the yardages are right and the PAR row is wrong; see "Ironwood" below. Not changed |
| H | Simulator Round switch inside normal create / log; separate entry removed; never in outdoor figures | done. `src/lib/simLive.ts`, `SimRound.tsx`. Own scores only; a simulator round started from a plan is not linked to that plan |
| I | Add Golfers only selects golfers: tap the card, green check, no second list, no handicap entry, unknown handicap stays unknown | done. `AddGolfers.tsx`, `ContactStep.tsx`, `src/lib/hcp.ts`; search as you type uses item A. In a Ryder Cup an unknown handicap waits for the commissioner (closeout, below) |
| J | Event groups collapsed by default; live updates neither open them nor move the page | done. `src/components/ui/EventGroup.tsx` |
| Owner | Merrill Hills hole 17 is a par 5 (owner, 2026-12-26). A production record: the owner corrects it on the scorecard screen, or authorises it | owner answer recorded |

**Ironwood, compared with the club's card (owner's photo, 2026-12-27; card undated; BlueGolf watermark; read only, nothing changed).** All 12 yardage rows on the card add up to
the printed totals. Compared with the stored copy from the earlier audit (`worker/fixtures/par9/catalog/c_d9ffb1d8.json`; the live record was not read again):

| Nine | Par | Yards | Hole handicap |
|---|---|---|---|
| The Meath | holes 5, 6, 7, 8 are stored 5, 3, 5, 4; the card says 4, 5, 3, 5 (all tees) | same | same |
| The Callow | same | Blue 4: 218, card 214. Blue 5: 364, card 368 | Black, Blue, White 1, 3, 7, 8: 4, 1, 2, 7; card 7, 2, 1, 4. Red 1, 3, 4, 5, 7, 8, 9: 4, 1, 8, 5, 2, 7, 3; card 5, 2, 7, 4, 1, 3, 8 |
| The Birr | same | Blue 1: 383, card 389 | Black, Blue, White 5, 9: 6, 4; card 4, 6. Red 1, 4, 8, 9: 5, 9, 8, 4; card 4, 8, 9, 5 |

This corrects the earlier finding, here and in `docs/review/par9/CATALOG_AUDIT.md`, that the yardage columns were swapped. The stored map position is also in Ohio; the card's address is Sussex, WI.
Open for the owner: confirm the card is current, then correct it on the scorecard screen or authorise it.

**Closeout after ChatGPT's independent review of `05cc30b` (GitHub run 52059647107, all green). Development only.**

| Finding | Root cause | Now | Test |
|---|---|---|---|
| Exact username and friend code ignored a block | each lookup had its own check; only the name and partial-username search asked "has this golfer blocked you?". A request to a blocker answered "sent", on purpose | one question (`lookUp`, `/fr-peer/findable`) for exact username, friend code, `/api/account/find` and requests; a block either way, a switched-off username and "no such golfer" are the same bytes. "You have blocked this golfer" comes from the asker's own list only | `worker/p14_friends_test.mjs` A2, `privx_matrix`, `wsg_friends`, `ux/wsg_friends_app_test.mjs` (his phone shows what it shows for nobody) |
| Simulator score 5, 6, 5 came back as 6 | `mergeSim` skipped a hole when both copies showed the same score, and with it the newer time. Also found: the same instant on two phones was settled by arrival order; a copy that had lost its hole times (older app or server) lost earlier holes once edited | the later time is always kept; ties settle one way; lost times count from the save; a waiting upload goes only to the round's own account | `worker/sim_unit_test.mjs` section 10 (every arrival order, 400 random two-phone rounds), `ux/sim_live_app_test.mjs` |
| Ryder Cup: unknown handicap became 0 at the first score | the lock copied the stored 0 | every score is kept, but the match has no strokes, result or points until the commissioner sets the handicap or chooses "Play at 0" (`hcp0`, in the audit trail, still "not set"). The Cup cannot be made final around it. Gross matches and matches already locked are unaffected | `worker/p14_cuphcp_test.mjs`, `ux/p14_golfers_app_test.mjs` |
| Rollback with a simulator round in progress | not covered | live release, Package 14, live release, Package 14 on one storage: no hole lost, nothing counted outdoors, late copies change nothing | `worker/p14_rollback_test.mjs` |

The full regression also caught the release privacy guard accepting a file that merely mentions the friendship check. It now requires the refusal right after it, and refuses a build where a blocked golfer can look an account up (`tools/privacy_deploy_guard.sh`, two new cases in `worker/release_guard_test.mjs`).

Known limits: the older release does not know the Cup rule, so after a rollback a waiting match would lock at 0 at its next score, as it does today. Two phones whose clocks disagree settle a hole by their own clocks.

## Package 13: DEPLOYED 2026-12-26 22:31 UTC as `6aa6d73` (tree = dev `9c35dfa`), owner: "I want to deploy"

Deploy run 52016751692: every gate and the deploy passed; `verify_live.sh` 13/0. Rollback: `b9729a6` with `tools/rollback/b9729a6-privacy.patch`, never bare (`docs/review/p13/ACCEPTANCE.md` section 14).
Open: the owner's iPhone checklist, ChatGPT's review of `9c35dfa`, Merrill Hills hole 17 par, finding golfers by username on by default. The text below was written before the release.

**Friends (`ba29e27`, CI green).** Every request needs an explicit Accept or Decline.

**Stage 1 A/B/C/D/E: mapping, scorecards, administrator screens (done).**

| Fault | Root cause | Why tests missed it | Now | Test |
|---|---|---|---|---|
| Correct course maps were hidden (1 of 17 real courses shown) | records with no recorded source counted as "no scorecard", so maps were withheld and never saved | tests stored every card as official | 12 of 17 shown; the other 5 are withheld for a real reason. A map with up to three doubtful holes is saved, with only those holes held | `worker/p13_realcatalog_test.mjs` (the real records) |
| Administrator map edits did not stick | an edit was treated as an automatic map and replaced | tests used the verified path | edit and publish persist and reach golfers | `p12f_workspace_journey`, `p12r3_mapadmin` gates |
| Merrill Hills pars 8, 9, 16 | an old Ryder Cup snapshot; the old editor opened only doubted holes | tests used an already-correct card | every hole can be edited in one table with one Save | `ux/p13_scorecard_app_test.mjs` |
| A corrected par was called wrong again | the old wrong copy kept counting as evidence | no test looked again after a correction | an administrator's par is settled; the other copy is listed as a note | `worker/par9_{scorecard,routes}_test.mjs` |
| An old round kept the wrong card with no way to fix it | saving the same tee again was refused | not covered | Edit round shows what was corrected, one tap applies it; strokes are untouched, the original card is kept, competition rounds are protected | `worker/p13_corrected_test.mjs` |
| Written reasons and repeated confirmations | each safeguard was added on its own | tests required them | course tools are one tap with an automatic who/when/before/after. Reasons stay for final results, penalties, deletions with cards and entitlement overrides | updated administrator gates |

**Maps drawn during the editor fault (2026-12-24 00:13 to 2026-12-25 23:59 UTC).** Holes changed then are listed in the
Mapping Center for a person to compare with the picture. No map is changed automatically. The list cannot be read until
this is released, so which live courses are affected is **not known yet**.

**Merrill Hills hole 17:** the catalog says par 4; the club's own 2026 card and OpenStreetMap say par 5. The 2026 card also
has a different stroke index and several different yardages. Nothing was changed in production: this is an owner correction.

**Stages 2 and 3, merged into development (2026-12-26).** The full review package, with the crosswalk, results, risks and owner
decisions, is `docs/review/p13/ACCEPTANCE.md`; the phone steps are `docs/review/p13/IPHONE_CHECKLIST.md`.

| Stream | State |
|---|---|
| G personal golf and Course Management | the address decides (`?cm=<club>`); `ux/p13_nav_app_test.mjs` |
| L club dashboard | live figures, six equal cards, no "Get Started"; `ux/p13_cmdash_app_test.mjs` |
| J friends and privacy, H invitations, K Invite to Play | `ux/wsg_friends_app_test.mjs`, `ux/p13_play_app_test.mjs`, `worker/p13_{invite,play}_test.mjs` |
| M simulator golf | sealed in the `sim` field, never in an outdoor figure; `ux/sim_app_test.mjs` |
| I Smart Caddie and course weather | `src/lib/caddie.ts`, `worker/weather.ts`, `src/lib/adviceRule.ts`; `ux/p13_caddie_app_test.mjs` |
| Upgrade from live, rollback, forward again | `worker/p13_upgrade_test.mjs` builds the exact live version |

**Stage 4, integrated acceptance:** done on application revision `d1023c3`; results in section 8 of the review package. Not deployed.
A release needs the owner's explicit yes. The rollback is `b9729a6` with `tools/rollback/b9729a6-privacy.patch`, never bare.

**Closeout after the review of `15644a1` (development only):** scorecard verification, invitation privacy, competitive rounds, weather from the National Weather Service only,
photo reading marked experimental, privacy-safe rollback, browser-test registry. Details and proof: `docs/review/p13/ACCEPTANCE.md` sections 14 and 17. "Push to live" was given
and then withdrawn ("Do not deploy"); the run was cancelled before its deploy step, so production did not change. The live branch's tip `bd99ba2` holds the undeployed `15644a1`:
superseded by `6aa6d73`.
All 35 unregistered browser tests and 19 more scripts are registered (90 gates became 145), with a guard. They found three faults that are on the live site and fixed only here: Ryder Cup changes
lost while a course is checked, handicaps not saved before a pass is issued, score controls overlapping (section 18). Results: section 8.

**Deferred, on purpose:** slope in the caddie (no reliable elevation source connected), "My tournaments" across devices, a date for
Ryder Cups, about 35 unregistered older browser tests.

## Baseline (reconciled 2026-12-16 against GitHub Actions + git; see `docs/GS2_DEPLOY_ROLLBACK.md`)
| | SHA | Notes |
|---|---|---|
| **Production** (`stage-a-live-course`) | `921e9b8` | promotes dev `d9a13b8` (review packages 6-7); Actions run 50160853690 success; previous `0866fa9` |
| Rollback target | `0c42f26` | run 49841288988 success (then `6031c64`) |
| Earlier production builds | `02dd0e4`, `66f18bb`, `94b20ed`, `fcf7044` | in that order (newest first); `fcf7044` was the pre-review GS2 nav + theme build |
| **Development** (`claude/cool-gates-flb7v7`) | code tip `cf73318` (review package 7; docs commit on top) | review packages 3–7 merged; packages 3–5 deployed in `0866fa9`; packages 6-7 deployed in `921e9b8` |

Earlier revisions of this report named `fcf7044` as the live production baseline. That has been stale since the
2026-12-16 promotions and is corrected here.

## Status: the seven-state register (authoritative)
Every capability is tracked across seven states, always in this order — `✓` met, `—` not yet, `◐` partly met (see
the note), `✗` failed / reopened by the owner, `n/a` not applicable:
**Des** designed · **Imp** implemented · **FV** functionally verified (automated, including running-app tests and
screenshots) · **IV** integration verified (real endpoints / end-to-end journey) · **IR** independently reviewed
(ChatGPT) · **Dep** deployed to production (with the production SHA) · **PA** physically accepted by the owner on
his own device.

**Physical acceptance stays separate from automated testing.** No automated gate (Playwright, miniflare, axe,
screenshots, real-backend parity) ever sets PA; only the owner's on-device acceptance with
`docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md` does. A capability is not complete while any applicable state is `—`,
`◐` or `✗`; this report does not use "Complete". The section summaries below give each area's states in short
form; the tables further down are the per-capability register.

---

## 1. Everyday golf
- **Dep ✓, PA —:** implicit signed-in golfer + single Add Golfers control; "Playing partners" setup; solo start;
  self handicap under Advanced (R-PLAYERS-1). Grouped main menu + My Bag destination (R-NAV-1).
- **Dep ✓ (`6031c64`, fixes `0c42f26`), PA ✗ re-test:** shared personal hole experience across every format
  (R-SHARED-1; everyday is the reference). WS-A2 physical readiness is in dev (Dep —).
- **PA —:** on-device acceptance of the full setup → round → scorecard journey.

## 2. GPS & satellite hole views
- **Dep ✓, PA —:** one persistent MapLibre instance, hole change updates data+camera only, no world flash
  (R-SAT-1); coord validation + localized loading/failure/retry + structural hole-signature reframe (R-SAT-2);
  single big target yardage independent of My Bag, no duplicated center-green readout (R-SAT-3).
- **PA —:** raw hole-switch speed + yardage layout (WebGL isn't headless-renderable, so only a phone can sign it off).
- **Dep ✓ (since `94b20ed`):** distance-unit preference flows to on-course GPS/club-rec displays (R-PREF-1;
  `worker/unit_display_test.mjs`). The published scorecard table + closest-to-pin (feet) remain as-is.

## 3. Course discovery & mapping quality
- **Dep ✓ (since `94b20ed`), IV —, PA —:** manual/scanned import with real course-catalog association
  (R-IMPORT-1; `ux/b8_import_course_test.mjs`).
- **Dep ✓ (`66f18bb`), PA —:** one shared CoursePicker used by everyday Home AND import (R-SHARED-3;
  `ux/rshared3_coursepicker_test.mjs`).
- **Dep ✓ (`6031c64`), PA —:** P3 safe catalog contribution of an imported card (confirmed, provenance, never
  overwriting a verified course), scanner identification, course QA/QC (`docs/review/p3/NOTES.md`).
- **Dev only (Dep —):** WS-G tee-box association, course-scoped map keys, scorecard corpus (`docs/review/p3b/`).

## 4. Historical scorecard entry & scanning
- **Dep ✓, PA —:** historical self-entry UX and no-horizontal-scroll entry (since `94b20ed`); historical entry on the
  shared scorecard (R-HIST-ENTRY-3, `66f18bb`).
- **Dep ✓ (`6031c64`), PA —:** scanner automatic course identification (R-IMPORT-2) and later association of an
  unmatched round (R-IMPORT-3). WS-G's identity-preserving later association is in dev (Dep —).
- **Des —:** rating/slope capture into the unofficial handicap.

## 5. My Bag & club recommendations
- **Dep ✓, PA —:** My Bag is its own destination (R-NAV-1); shared distance-unit store (R-PREF-1); drag reorder +
  per-club Edit (`66f18bb`).
- **Dep ✓ (`6031c64`), PA ✗ re-test:** club recommendation inside the shared hole experience (R-SHARED-1).

## 6. Account, History, Stats & handicap integration
- **Dep ✓, PA —:** username vs golf display name (R-IDENT-1); History data correctness + unified card
  (R-HIST-1/2); one authoritative handicap service (R-HCP-1); shared played-date presentation (R-DATE-1).
- **Dep ✓ (since `94b20ed`), IR —, IV —, PA —:** Account landing + subpages, Friends destination (R-ACCT-1);
  handicap starting-index integrity.
- **Dev only (Dep —):** WS-H fairway Stats, `dedupeRecords`, History contrast (`docs/review/stats/`).
- **IV — / PA —:** cross-device integration verification + on-device acceptance for account + handicap.

## 7. Outings
- **Dep ✓, PA —:** outing dashboard + live course flows in the course-management module (shared GS2 drawer);
  AddGolfers reuse in outing registration (R-SHARED-2, `66f18bb`).

## 8. Leagues
- **Dep ✓ (`94b20ed` / `66f18bb`), IR —, PA —:** P4 phase 1 on the existing `League` DO (KV storage only; no new DO
  class, no migration). Seasons (net / gross / Stableford), weekly events (date, course + tee/layout via the shared
  CoursePicker, 9/18), roster with handicap index, flights (none / bands / manual), per-event substitutes, weekly
  leaderboards per flight, season standings (points table, ties split, drop-worst-N). Results are computed
  server-side from the round's authoritative GolfRound state (`src/lib/leagueCore.ts`).
  - *Per-event lock of handicaps + flights:* an event locks when its first result is recorded (`ev.lock`); later
    roster edits never change a past week. Admin: Re-lock from current roster (not once finalized), Finalize week,
    Reopen week.
  - *Round submission restricted* to a golfer in the round or the league admin.
  - *Handicaps & flights* options (`hcpBasis` / `flightBasis`; defaults: index on the day of play, flights fixed
    for the season).
- **Dep ✓ (`02dd0e4` / `6031c64`), PA —:** league integrity A–H (verified roster ownership, participation,
  proof-only attribution, one lifecycle policy + audit, eligibility, history snapshots, concurrency) and league
  match play (singles + better ball, allowances), File a round by code.
- **Dev only (Dep —):** WS-D audited league recovery + week history (`13ed32d`).
- **Dev only (Dep —), merged `8231892` (WS-LG):** server-side per-golfer card readiness for league filing (every hole recorded
  on the authoritative card, no unresolved cross-device conflict, no other phone reporting unsynced scores),
  audited admin override; `docs/review/leagues3/NOTES.md`.
- **Declined by owner:** a course-management (staff) "Leagues" entry point — leagues stay golfer-run.
- **Des —:** plus-handicap stroke giving; in-app confirm sheets (native confirm/prompt today); AddGolfers in the
  league roster.

## 9. Ryder Cup
- **Dep ✓ (`02dd0e4` / `6031c64` / `0c42f26`), PA ◐ / ✗ re-test:** Cup hub, match status, commissioner lifecycle,
  roster security, invite-only roster, Cup on the shared personal hole experience (R-SHARED-1), Scorecard-tab
  editing, OWNER-4 totals card.
- **Dev only (Dep —):** WS-A1 durable Cup outbox + idempotent ops; WS-B seat rotation + finalized lockdown.
- **Des —:** Cup matches into personal Stats / History (needs a server-side design decision).

## 10. Course management & course intelligence
- **Dep ✓, PA —:** course-management dashboard (overview, outings, live course, staff, settings), org/role/
  permissions, GSS Test Golf Club sandbox isolation, on the shared GS2 nav drawer.
- **Dep ✓ (`66f18bb` / `02dd0e4` / `6031c64`), PA —:** P5 pace vs an org target, gaps, bottleneck callout, ranger
  list with audited "Mark contacted", Clubhouse pace board / TV (anonymous numbers), F2 phase 2 and WS-F reports.
- **Dev only (Dep —):** WS-F pace provenance, consent-withdrawal purge (`cf61054`).
- **Des —:** historical pace analytics (`docs/GSS_COURSE_INTELLIGENCE.md` §B).

## 11. Shared application components
- **Dep ✓, PA —:** shared NavDrawer + scroll-lock/keyboard-focus hooks + `useMediaQuery`; shared handicap
  service (R-HCP-1), distance-unit store (R-PREF-1), played-date presentation (R-DATE-1); AddGolfers in everyday,
  Cup and outing registration (R-PLAYERS-2, R-SHARED-2); shared CoursePicker (R-SHARED-3); one `<Scorecard>`;
  shared ScoreEditor.
- **Dep ✓ (`6031c64`), PA ✗ re-test:** shared personal hole experience (R-SHARED-1).
- **Des ✓, Imp —:** remaining R-SHARED-1 units (hole-nav / stats / settings).

## 12. Competitive benchmarking & outstanding QA/QC
- **Standing gates (FV):** cross-screen consistency (`worker/xscreen_consistency_test.mjs`), drawer parity + a11y
  (`ux/gs2_drawer_parity.mjs`), drawer overlay, handicap integrity, hole parity, axe runner (`a2f_a11y.mjs`),
  merge-marker check. Competitive benchmark + quality-gaps docs maintained.
- **PA — (standing):** on-device (iPhone/PWA) physical acceptance across journeys — the recurring PA gap.

---

## GS2 rebrand status
- **GS2-A audit/plan** — Des ✓ · IR ✓.
- **GS2-B/C/D theme + components + app-wide nav** — Des ✓ · Imp ✓ · FV ✓ · IV ✓ · IR ✓ · Dep ✓ (first in `fcf7044`;
  in production `0c42f26`) · PA —: forest/ivory design tokens, 3 appearance modes (Signature/Daylight/Battery),
  real GS2 logo, warm-ivory raised surfaces, unified shared-component nav drawers, contrast fixes, GSS→GS2 branding.
- **Handicap integrity** — Dep ✓ since `94b20ed` (the earlier "in review, not deployed" note is superseded); IR —; PA —.
- **GS2-E physical acceptance** — PA —: on-device iPhone/PWA sign-off by the owner.

## Milestone distinction (per owner directive)
The seven states and symbols are defined at the top of this report (Des · Imp · FV · IV · IR · Dep · PA; `✓` `—`
`◐` `✗` `n/a`). PA is set only by the owner on device (`docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`), never by an
automated gate. A SHA in the Dep column names a production build that contains the item (not necessarily the
first one); every such SHA is an ancestor of production `0c42f26`. "Build" names where the work was built.
Reconciled 2026-12-16 by WS-LG against git ancestry: rows that said Dep — for work that was in fact promoted in
`94b20ed` (handicap starting-index integrity, R-IMPORT-1, R-ACCT-1, R-HIST-ENTRY, the `gs2-design` R-SHARED-1
units) now show Dep ✓.

| Capability | Des | Imp | FV | IV | IR | Dep | PA | Build | Blockers / next |
|---|---|---|---|---|---|---|---|---|---|
| GS2 theme + logo + appearance modes | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | fcf7044 | PA (Journey A) |
| Shared NavDrawer + responsive + a11y | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | fcf7044 | PA (Journeys B/C) |
| GSS→GS2 branding | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | — | fcf7044 | PA (C3) |
| GPS/satellite hole view (R-SAT-1/2/3) | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | fcf7044 | IV+PA (Journey D; WebGL not headless) |
| Account/History/Stats/handicap display | ✓ | ✓ | ✓ | — | ✓ | ✓ | — | fcf7044 | IV+PA (Journey E) |
| Handicap starting-index integrity | ✓ | ✓ | ✓ | — | — | ✓ 94b20ed | — | f7e9489 (gs2-design) | IR, IV, PA |
| Import + course association (R-IMPORT-1) | ✓ | ✓ | ✓ | — | — | ✓ 94b20ed | — | (pre-GS2 branch) | IR, IV, PA |
| Account IA subpages + Friends (R-ACCT-1) | ✓ | ✓ | ✓ | — | — | ✓ 94b20ed | — | (pre-GS2 branch) | IR, IV, PA |
| Historical scorecard entry (R-HIST-ENTRY) | ✓ | ✓ | ✓ | — | — | ✓ 94b20ed | — | (pre-GS2 branch) | IR, IV, PA; superseded by the full-scorecard entry row below |
| R-SHARED-1: Cup club rec + shared eligibility rule | ✓ | ✓ | ✓ | ◐ | — | ✓ 94b20ed | — | gs2-design | running-app gate asserts it (ux/rshared_hole_experience_test) |
| R-SHARED-1: shared useHoleExperience (reactive store) | ✓ | ✓ | ✓ | — | — | ✓ 94b20ed | — | gs2-design | useSyncExternalStore; immediate same-doc + cross-tab sync |
| R-SHARED-1: shared GPS lifecycle (useGps) | ✓ | ✓ | ✓ | ◐ | — | ✓ 94b20ed | — | gs2-design | Round+Cup centralized; fixes cached-fix-as-fresh; policy unit+logic tested; in-app readout = PA |
| R-SHARED-1: running-app hole-view gate (SW-WebGL) | ✓ | ✓ | ✓ | ✓ | — | ✓ 94b20ed | — | gs2-design | ux/rshared_hole_experience_test — GL mounts + shared overlays |
| R-SHARED-1 P2: shared shot tracking (useShotTracking + ShotTracker) | ✓ | ✓ | ✓ | ◐ | — | ✓ 94b20ed | — | gs2-design | Round + Cup share it; cup golfers gained it; shots never affect match score |
| R-SHARED-1 P2: shot integrity (identity scope + point-of-record validate + stable club id) | ✓ | ✓ | ✓ | ◐ | — | ✓ 94b20ed | — | gs2-design | shots scoped per golfer; re-validated at record; clubId+name snapshot; sharing freshness at point of use |
| R-SHARED-3: one shared CoursePicker (Home + import) | ✓ | ✓ | ✓ | ◐ | — | ✓ 94b20ed | — | gs2-design | running-app gate ux/rshared3_coursepicker_test (86/0); IR, PA |
| R-SHARED-1 remaining: hole-nav / stats / settings into shared units | ✓ | — | — | — | — | — | — | — | continuing P2 |

## Owner UX requirements — physical iPhone testing (authorized 2026-12-15)
From the owner's device testing; explicit per-interface changes, NOT a wholesale redesign. Seven-state tracked.
| Requirement | Des | Imp | FV | IV | IR | Dep | PA | Notes |
|---|---|---|---|---|---|---|---|---|
| One authoritative scorecard component (editable + read-only) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | Round (everyday + managed/outing + scramble), Ryder Cup match card, history detail (RoundSnapshot; Home's duplicate grid removed) and historical entry all render `<Scorecard>`; leagues have no scorecard surface yet (shell) |
| Scorecard visual redesign (GS2 forest/ivory; no white stripes; name overflow + contrast fixed; circle/square indicators + legend; Signature/Daylight/Battery) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/live_scorecard_app_test 107/0 on the real route; share/chat/settings icons fixed (token-driven) |
| Historical score entry as a full scorecard (direct cell entry, numeric auto-advance, F9/B9/gross/±par, blanks stay unknown, preserve selections/numbering/ownership/dedup/sync/handicap) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | ux/hist_entry_app_test 77/0 (real keyboard input + persisted record); imports now finalize and count toward handicap (bug fixed) |
| My Bag: drag reorder (handle, touch, scroll, no accidental, persist, a11y alt) + per-club Edit (reuse add form, stable id, delete-in-edit w/ confirm, preserve data+shot history, reflect in rec+shot selectors) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | ux/mybag_dnd_edit_test 107/0; touch via emulation; orderAt merge so a stale reorder can't resurrect a removed club |
| Permanent visual QA/QC (contrast + overflow + screenshots; scorecards, history, My Bag, date/form controls, nav icons, name overflow, numeric alignment; 3 appearances; Safari/Android/tablet/desktop; populated data) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | real-route gates for live card, entry, My Bag (Chromium; Safari/Android = PA); screenshots in docs/review/ |
| R-SHARED-1 HoleFormatAdapter + shared HoleExperience — reopened after owner iPhone test, corrected | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | ✗ (re-test) | full playing surface identical in everyday/Cup/outing/league/tournament; real-backend full-screen parity test 476/0 at 375/390/820/1280 × 3 appearances; awaiting owner re-test |
| R-SHARED-1 outings & leagues & tournaments integration | ✓ | ✓ | ✓ | ◐ | — | — | — | all play through Round.tsx → shared HoleExperience; tournament adapter kind keyed on `state.tournament`; league/Cup rounds don't yet record pace progress (F limitation) |
| Leagues full system — phase 1 (seasons, events, roster, flights, subs, weekly + season standings, admin/member permissions) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/p4_leagues_test 142/0, DO 99/0, core 83/0; per-event lock + player-only submission + handicaps & flights options (defaults: index on the day, flights fixed for the season) built; match play = authorized next phase; staff entry point declined; tournaments NOT built |
| R-SHARED-2 AddGolfers in Ryder Cup + outing registration | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/rshared2_addgolfers_test 125/0; new commissioner-only Cup `rosterAdd` message — **owner-approved 2026-12-16** |
| R-SHARED-2b Ryder Cup invite-only roster (app / text / email / QR) | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | Owner decision "Commissioner only by invite through the app, text, email, or scanning QR code". One reusable per-Cup invite token (DO storage key `invite`, never broadcast; commissioner `inviteGet`/`inviteReset` revokes old links); `join` of a NEW seat needs the invite or commissioner token else 403 `joindenied`; non-commissioner `rosterAdd`/invite → 403 `denied`; `GET /api/cup/:code/invite?i=` 200/403; public `/init` closed. Commissioner "Invite golfers" sheet: shared AddGolfers picker, sms:, mailto:, QR (existing qrcode.react), copy link, reset. Existing rosters unaffected (claim). worker/cup_invite_test 30/0; ux/rshared2_invite_test 72/0; rshared2 125/0; run_all_tests 1979/0 |
| R-SHARED-3 shared CoursePicker (Home + import) | ✓ | ✓ | ✓ | ◐ | — | ✓ 66f18bb | — | ux/rshared3_coursepicker_test 86/0 (catalog endpoints canned); Home rounds now carry courseId |
| P5 pace / group spacing / bottlenecks / ranger list / clubhouse pace board | ✓ | ✓ | ✓ | ✓ | — | ✓ 66f18bb | — | ux/p5_pace_test 57/0, unit 57/0, routes 22/0; default thresholds **owner-approved 2026-12-16**; clubhouse TV shows anonymous 3-digit tracking numbers only (no names, no group numbers), staff views show the matching "TV #" |
| WS-B Ryder Cup hub + player journey + match status + commissioner lifecycle | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | ◐ | CupHub/CupScoreboard/CupLifecycle; `src/lib/matchStatus.ts` (AS/UP/DOWN/dormie/3&2/halved/Nassau) worker/cup_matchstatus_test 59/0; ux/cup_hub_test 101/0; shared `src/components/competition/` primitives; one-shot celebrations (none in Battery / reduced motion) |
| WS-B Ryder Cup roster security (account seat claims, guest seats, finalize lock, audit) | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | 12 issues fixed; worker/cup_roster_security_test 59/0 adversarial; cup_invite_test 32/0 |
| WS-C Tournaments T0 (single-round gross/net, registration, check-in, lifecycle, authoritative scoring, finalize/correct, history once) | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | worker/t0_tournament_test 117/0 (adversarial); ux/tournament_test 139/0; record in the round's GolfRound DO (deviation from design doc → owner acceptance item); test-env gated |
| WS-C Tournaments T1 (flights, card-off tie-break, parallel gross+net, allowance/max hcp) | ✓ | ✓ | ✓ | ◐ | — | ✓ 02dd0e4 | — | worker/t1_tournament_core_test 39/0 |
| Tournaments T2–T5 (multi-round/day/course, cuts, playoffs; pairings/waves/waitlists/templates; match play/brackets; spectator/clubhouse) | ✓ | ◐ | ◐ | — | — | ◐ T2 6031c64 (test-env) | — | T2 deployed test-env; T3 built (WS-C row); T4 partial; T5 not started |
| WS-D League integrity A–H (verified roster ownership, participation, attribution, one lifecycle policy + audit, eligibility, history snapshots, concurrency, rating/slope) | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | worker/p4_league_integrity_test 101/0 + integrity core 60/0; DO 104/0; ux/p4_leagues_test 170/0 |
| WS-D League match play (I) | ✓ | ✓ | ✓ | ◐ | — | ✓ 02dd0e4 | — | `src/lib/leagueMatch.ts` (to unify with matchStatus.ts); 100% allowance, individual only |
| F2 Course intelligence phase 2 (consented progress for leagues/Cup/tournaments/everyday groups, provenance labels, facility identity, TV registry robustness + key protection, scoring-by-hole reports) | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | p5_intel2_routes 51/0; intel unit 117/0 |
| WS-F Course intelligence: progression timestamps, GPS validity, attribution confidence, persisted TV numbers + minimal public TV payload + display link, Reports | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | worker/p5_intel_test 73/0, p5_intel_routes_test 39/0 (TV payload leak checks); ux/p5_pace_test 79/0; outings only for progress |
| Stale b3 browser tests restored | ✓ | ✓ | ✓ | ✓ | — | ✓ 02dd0e4 | — | ux/b3_entry_test 9/0, ux/b3_selection_test 8/0 |
| OWNER-3 Cup scorecard tab direct editing ("I can only edit a card in Ryder cup on the hole view not the score card itself") | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | shared ScoreEditor from Cup Scorecard tab; spectators/finalized read-only; commissioner finalized correction needs reason (server-audited); ux/hole_parity_test 476/0 real backend |
| OWNER-3 Site-wide score editor with putts + fairway | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | `ScoreEditor` from every editable card (everyday, outing/tournament own row, Cup, historical); fairway Left/Hit/Right (`fir` + optional `fwMiss`, backward compatible), hidden on par 3; team ball no individual stats; blank = unknown; Save & next; worker/owner3_fairway_test 23/0 |
| OWNER-3 Remove yardage disclaimer + legacy stats panel below Cup map; compact Cup header; prominent hole header | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | nothing below the map in any format; "Approx. · mapped tee" tag + gear → About these yardages; Cup header ≤80px two rows, labelled Cup score, Nassau in disclosure; 32px hole number + SI stroke dots |
| League attribution: remove `proven \|\| sameName` fallback; admin submit-by-code; unify leagueMatch with matchStatus | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | official = proven only; conflicts exposed + refused; ifRev mandatory for current client; DO POSTs serialized; File a round; one match engine + better ball + allowances; integrity2 tests 44/55; Cup seat security 2 36/0 |
| Tournament parent/child architecture; plus handicaps; check-in enforcement; score-vs-lifecycle atomicity; T2 | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 (test-env) | — | parent in GolfRound(code), rounds 2–4 in GolfRound(code+Rn), seq-numbered idempotent projections; gate under withWriteLock; multi-round, cut, playoffs, shortened; t2 test 86/0; ux/tournament_test 185/0; T3 templates not started |
| P3 course & scorecard intelligence; Cup per-session tee picker; Legends Hole 8 geometry QA | ✓ | ✓ | ✓ | ✓ | — | ✓ 6031c64 | — | root cause: rounds overwrote the catalog's default tee → catalog no longer overwritten (candidates + verified lock); Hole 8 Black 410 ≈ map 409 → map line starts at back tee, card 343 = White; Cup course/layout/tee picker with checks; scorecard course-ID + attach later + course QA panel; p3 tests 65/29/43 |
| WS-A1 Score-op integrity: durable Cup outbox + idempotent op ids, per-field Saved/Saving/On this device/Not saved, retry/discard, putts ≤ strokes fix path, "missed, side unknown", Cup score-vs-stat permission split, audited finalized stat corrections | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/a1_score_ops_test 41/0; ux/score_ops_integrity_test 60/0 (failure injection: lost ack, reload, offline, WS cut, rejected score/stat, account switch); docs/review/scoreops/ |
| WS-A2 Hole view physical readiness: 44px 2-col totals grid, pending-save selection guard, safe-area vars, landscape layout, keyboard/rotation guard, 320px attribution, league-linked parity journey, focus restoration | ✓ | ✓ | ✓ | ◐ | — | — | ✗ (iPhone) | ux/hole_parity_test 2099/0; docs/review/hole2/ |
| WS-B Cup seat rotation UI (show-once link/QR, old code dead, lost phone cut off), seatList, one-screen create, balance/pair by handicap, finalized lockdown (23 msg types), chat sender = seat credential, CSPRNG ids | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/cup_commish_security_test 72/0; ux/cup_commish_test 155/0; docs/review/cup2/ |
| WS-C Tournaments T3 (templates/duplication, pairings, waves/two-tee/shotgun + start holes, waitlist, eligibility, audited substitutions, split-start shortening) + T2 carry-overs + T4 skins/series; 144-golfer test | ✓ | ◐ | ✓ | ◐ | — | — | — | T3 done except manual pairing editor; T4 match play/brackets engine only, team formats not started; T5 not started; t3 suites 52/67/12; docs/review/tournament2/ |
| WS-D Tournament gate revocation (durable versioned intents, exact-version acks, alarm retry, 20 s lease, restrictive-wins, strict reads, pending/confirmed UI) + audited league recovery + league flake root cause | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/integrity3_tour_gate_test 83/0, integrity3_league_test 39/0; flake = test helper fixed sleeps (36/36 + 120/120 under load); docs/review/integrity3/ |
| WS-LG League filing readiness, server-side per golfer: every hole recorded on the round's authoritative card, no unresolved cross-device conflict, no other phone reporting unsynced scores (new per-device `syncReport`); refused with a per-golfer reason; admin "file anyway" (unfinished / unsynced) needs an audited reason; conflicts never overridable | ✓ | ✓ | ✓ | ◐ | — | — | — | merged into dev `8231892`, not deployed; worker/wslg_league_readiness_test 36/0; ux/wslg_sync_report_test 10/0; ux/p4_leagues_test 179/0; docs/review/leagues3/ |
| WS-F Pace provenance (ranger "Seen here" sightings, tags + legend, nothing labelled measured unless it is), consent-withdrawal purge, TV number robustness, report sample counts + confidence | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/p5_intel3 47/0 + routes 50/0; ux/p5_pace_test 105/0; docs/review/pace2/ |
| WS-G Tee-box association (admin-confirmed only), course-scoped map keys (collision fix, read-old/write-new), synthetic scorecard corpus, later association without duplication, discovery research | ✓ | ✓ | ✓ | ◐ | — | — | — | p3b suites 56/40/27/72; ux/p3b_course_geometry_test 39/0; Legends hole 8 NOT resolved (needs admin confirm on real map); real-photo acceptance outstanding; docs/review/p3b/ |
| WS-H Fairway Stats (hit/L/R/unknown, par-3 excluded, n counts, filters), dedupeRecords (History/Stats/handicap), History contrast, axe a11y runner restored (42→0 serious), focus restoration, merge-marker guard in tests + deploy workflow, notes reconciled | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/ws_h_stats_test 31/0; ux/stats_fairway_test 41/0; a2f_a11y 47/0; docs/review/stats/ |
| OWNER-4 quick fixes (Cup totals top right, dock tap records par, editor only from Scorecard, full-height map, no clipped rims) | ✓ | ✓ | ✓ | ✓ | — | ✓ 0c42f26 | ✗ (re-test) | hole_parity 820/0 at deploy; docs/review/owner4/ |
| P0-CUP Cup op recovery: atomic replace (original kept until replacement durable/acked), identity context checked before every send and after IndexedDB await, explicit outcomes, permanent per-cell revisions (`crev:`, `superseded`), seat-retired / credential-revoked refusals, app-wide unresolved-ops indicator + background sender | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `5ac7371`; worker/p0cup_ops_test 34/0; ux/cupops_recovery_test 71/0; docs/review/cupops2/ |
| P0-TOUR Tournament distributed state: atomic projection apply (never ack persisted:false), gate-then-reload scoring with re-authorization, lease from issue time, alarm-healed orphan completion, idempotent recoverable commissioner corrections | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `608516e`; worker/p0_tour_integrity_test 76/0 (8 fail on old GolfRound); ux/p0_tour_shots 22/0; docs/review/integrity4/ |
| WS-SV Score/stat validity: putts ≤ strokes on every server path (GolfRound all formats, Cup, league filing, tournament corrections, historical/import); unresolved legacy data flagged + excluded from derived stats; fix workflow; stat-owner split outside the Cup | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `acfc2f3`; worker/ws_sv_integrity 43/0, ws_sv_stats 26/0; ux/score_validity_app_test 42/0; docs/review/scorevalid/ |
| WS-DELTA GolfRound versioned delta broadcasts (gap detection, reconnect snapshot, full-state fallback, old-client compatibility, 15 ms coalescing) + 144/36 benchmark | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `f0fb8d3`; board p95 84 → 15 ms, burst 13 → 127 ops/s; burst still 1.3–1.9 s (write path); docs/review/delta/ |
| WS-T5 Tournaments T3–T5: manual pairing board, shotgun wrap, match play knockout format + bracket, team formats + allowances, flight series, revocable spectator link, clubhouse display, course-mgmt panel | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `2df90cf`; worker/t5 suites 45/113; ux/tournament_t5_test 120/0; test-env only; docs/review/tournament3/ |
| WS-CUPSTATS Ryder Cup into personal History/Stats (singles/four-ball individual; foursomes/scramble History only; played holes only; never handicap); match-complete + Cup final screens | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `80627cc`; behind `CUP_HISTORY` (off by default) pending owner acceptance; worker/ws_cupstats_test 59/0; ux/cupstats_app_test 137/0; docs/review/cupstats/ |
| WS-CID Stable course/layout id map keys (`cid:`; nines), validated claims, unambiguous-only legacy migration + admin claimmap; consent-withdrawal hardening (atomic counter, stamps re-checked under lock, resumable purge, club tombstones) | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `22f1c7d`; worker/cid suites 44/52/8/70; Legends hole 8 still unconfirmed; docs/review/courseid/ |
| RUNNER Fail-fast regression runner (exit codes, strict summaries, stale-bundle removal, per-suite timeout, self-test 181/0) + full-suite deploy gate before Build | ✓ | ✓ | ✓ | ◐ | — | — | n/a | merged `cd60122`; Actions run of the gate pending the next authorized promotion; docs/review/runner/ |
| CUP3 Cup identity hardening: identity-filtered display, re-validated retry/discard, account-switch rebind, queued commissioner corrections, unstorable refusals kept, unsaved state, superseded both-values choice, upgrade-required protocol path | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `c667e48`; p0cup_ops 48/0; ux/cupops_recovery 125/0; docs/review/cupops3/ |
| TOUR4 Tournament integrity under eviction, hung/absent parent or child, duplicate/late acks, concurrent restrictions + corrections; alarm-finished corrections; Discard | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `ca016e3` + `56e6c04`; tour4_integrity 101/0; p0_tour_integrity 76/0 unchanged; docs/review/integrity5/ |
| SV2 Correction workflow both ways in every format; Save & next waits for the answer; dock putts cap; committee putts field | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `9045d95`; ws_sv2_corrections 84/0; ux/sv2_correction_app 46/0; docs/review/scorevalid2/ |
| STORE Journaled bounded-write round storage (checkpoint + 128-slot journal, per-op ledger keys, lazy migration, kill switch) | ✓ | ✓ | ✓ | ◐ | — | — | n/a | merged `4ec0586`; burst 21 s → 7 s, 184 KB → 4.5 KB written/op; store_unit 38/0, store_round 26/0; docs/review/storage/ |
| T6 Tournament completion: name privacy, golfer concessions, pairs brackets (32), multi-round teams, match line, spectator series, course-mgmt next steps, WHS table | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `6918274`; t6 96/0; ux/tournament_t6 169/0; WHS values need owner confirmation; test-env only; docs/review/tournament4/ |
| CUPSTATS2 Cup History/Stats integrity (deciding hole, pickups, content revisions, deleted matches, seat/account ownership, per-match points) | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `7f54d39`; ws_cupstats2 51/0; ux/cupstats2_app 59/0; behind CUP_HISTORY (off); docs/review/cupstats2/ |
| LGCID League readiness states (confirmed/unsynced/unknown/incomplete/conflict) with device check-ins; admin map-claim UI; consent epoch fix | ✓ | ✓ | ✓ | ◐ | — | — | — | merged `1406d2d`; lgcid suites 50/29/28; ux readiness 20/0, claimmap 13/0; docs/review/lgcid/ |

## OWNER-5 requirements (review package 7; dev `cf73318`; deployed `921e9b8`)
Each row individually, seven states. FV = automated incl. running-app gates and screenshots; IV ◐ = real worker under
miniflare + running app, not yet on the owner's device. Details: `docs/review/GS2_CONSOLIDATED_REVIEW_2026-12-17g.md` §3.
| ID | Requirement | Des | Imp | FV | IV | IR | Dep | PA | Evidence / next |
|---|---|---|---|---|---|---|---|---|---|
| O5-01 | Cup scoring banner: no overlap (long names, 2/4 players, appearances, 320, landscape, safe areas, larger text) | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | ux/owner5_hole_app 1578/0; safe areas/larger text emulated → PA |
| O5-02 | Cup creator = lead commissioner; can appoint more | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | worker/commish_test 130/0; ux/commish_app 92/0 |
| O5-03 | Leagues: multiple commissioners; only they edit settings | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | same suites |
| O5-04 | Roles separated; account-bound, server-checked, immediate revocation, last commissioner protected, audited; no stat editing during play | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | same; a1_score_ops §3, statsci + cupstats tests aligned |
| O5-05 | Tee-at-bottom, green-at-top default view, doglegs framed, full height | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | playingCamera.ts; owner5_holemap_orient 7/0; stored maps keep old orientation until refreshed |
| O5-06 | Golfer-organized vs course-organized events distinct | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | owner marker; worker/coursecomp_test 105/0 |
| O5-07 | Choosing a course never makes an event course-managed | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | coursecomp_test |
| O5-08 | Course Management sections: Outings, Tournaments, Leagues, Ryder Cup | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | ux/coursecomp_app 174/0 |
| O5-09 | Staff create and run their own Ryder Cups | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | coursecomp_app |
| O5-10 | Same engines for course-managed and private events | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | facilityRoutes.ts → existing engines |
| O5-11 | Server-authorized facility ownership and staff roles; private ownership preserved | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | organizerAuthorized; club events refuse legacy claim (409) |
| FACSEC8 | Facility staff authority (memo 8 §2, P0; replaces O5-11's shared-credential rotation that the review found insufficient): per-staff account-bound grants re-verified at the Org DO on every use, fail closed, atomic generation-bump revocation, durable alarm-retried clean-up with honest status, revoked sockets closed, actor audit, P7 shared secrets retired | ✓ | ✓ | ✓ | ◐ | — | — | — | worker/facsec8_test (failure injection) + coursecomp/commish corrected; ux/coursecomp_app_test §8; docs/review/facsec8/ (not deployed) |
| O5-12 | Course intelligence from every format, any organizer | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | worker/intelUnify.ts; ux/intelnav_app 77/0 |
| O5-13 | Administration separate from intelligence participation | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | staff see pace/progress, not private rosters |
| O5-14 | Consent, privacy, provenance consistent; per-club alias instead of round codes | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | intelnav routes suites |
| O5-15 | Multi-course, split starts, nine-hole layouts, course changes | ✓ | ✓ | ◐ | ◐ | — | ✓ 921e9b8 | — | child rounds beyond R8 not loaded |
| O5-16 | No double counting; anonymous TV numbers kept | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | src/lib/intelDedup.ts |
| O5-17 | Outing Dashboard out of the golfer menu | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | #/outing → #/org/new-outing |
| O5-18 | Clubhouse Dashboard out of the golfer menu | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | Clubhouse.tsx removed; #/clubhouse → #/org/live |
| O5-19 | Golfer menu: Everyday golf, Ryder Cup, Tournaments, Leagues, History, Stats, My Bag, Settings | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | exact-order gate assertion |
| O5-20 | Facility dashboards consolidated in Course Management | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | Events / On the course / Club |
| O5-21 | Server-side authorization, not hidden menu entries | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | navRoutes.ts + worker checks |
| O5-22 | Golfer participation, invites, QR, spectator + display links, deep links kept | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | redirect tests |
| O5-23 | Fairway hit / missed left / right / direction unknown | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | FairwaySection refined in place; statsci_fairway_test |
| O5-24 | Counts, percentages, most common miss, sample sizes | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | same |
| O5-25 | Date, course and format filters | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | same |
| O5-26 | Consistent denominators and exclusions; recorded-unknown ≠ unrecorded | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | same |
| O5-27 | Verified across completed rounds, corrections, imports, leagues, competitions | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | same; Cup stats behind CUP_HISTORY (off) |

## Package 7 workstreams (memo §3–§7; dev `cf73318`; deployed `921e9b8`)
| Workstream | Des | Imp | FV | IV | IR | Dep | PA | Evidence |
|---|---|---|---|---|---|---|---|---|
| STORE2 rollback-safe storage (journal off by default, base-checked replay, quarantine, drain + admin status) | ✓ | ✓ | ✓ | ◐ | — | — | n/a | store_rollback 42/0 against the real 0866fa9 build; 5-step scenario ends 6/rev3 |
| TOUR7 tournament live-socket privacy (no state before identify; staff/entrant/visitor projections) | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | tour7_live_privacy 68/0 |
| TOUR7 WHS Appendix C allowances + calculation order (unrounded CH, versioned) | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | tour7_whs 44/0; table needs owner confirmation |
| TOUR7 foursomes match-play knockout | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | tour7_formats 37/0 |
| SPECT spectator sockets (no polling; ETag/304; revoke disconnects) | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | spect 31/78; ux/spect_app 67/0; ~189k → ~4–5.6k DO requests per round at 40 viewers |
| STATS-CI non-deploy regression CI + pinned toolchain + exact RUNNER_LOG | ✓ | ✓ | ✓ | ✓ | — | n/a | n/a | GitHub run 50110425020 success on adedfde |
| PREMIUM front-to-back audit + gate (71 routes × 10 combinations) + fixes | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | premium_audit --gate; docs/review/premium/PREMIUM_AUDIT.md |
| OWNER5B resume on next hole; tournament entry sheet; 44 px round targets; pending-ack fix after mid-session join | ✓ | ✓ | ✓ | ◐ | — | ✓ 921e9b8 | — | ux/owner5b_round_app 79/0; owner5b_resume 13/0 |

## Package 8 workstreams (memo §2–§11; code tip `780515f`, pushed `627093b`, CI run 50204895485 success; DEPLOYED as `2ae0589` = dev `4c44a4e`, owner: "Deploy so I can see and wait for next instructions", Deploy run 50212957332 success; STORE_JOURNAL and CUP_HISTORY unset)
Full report: `docs/review/GS2_CONSOLIDATED_REVIEW_2026-12-18h.md`. Final tip: full suite 6,528/0 (150 suites); 64 running-app gates 0 failed (one DESK8 load flake passed on two reruns); premium gate 1,775/0 (P0 0); a11y 111/0.

| Item | Des | Imp | FV | IV | IR | Dep | PA | Evidence / note |
|---|---|---|---|---|---|---|---|---|
| §2 P0 facility authorization (FACSEC8) | ✓ | ✓ | ✓ | ◐ | — | — | — | facsec8_test 76/0 with failure injection; coursecomp_app revocation journey |
| §3 WHS defaults 95% / 100% casual | ✓ | ✓ | ✓ | ◐ | — | — | — | whs8_formats, t0 |
| §3 Team allowance single rounding, versioned | ✓ | ✓ | ✓ | ◐ | — | — | — | whs8_fixtures 57/0; calcRev 2 |
| §3 Foursomes conflicts and officialization block | ✓ | ✓ | ✓ | ◐ | — | — | — | whs8_formats; whs8_shots 261/0 |
| §3 Appendix C fixtures, plus / nine-hole / mixed tees | ✓ | ✓ | ✓ | ◐ | — | — | — | fixtures F1–F13; source not fetchable here |
| §3 Shortened match-play allocation | ◐ | ◐ | ✓ | ◐ | — | — | — | current rule recorded; owner decision |
| §3 Ryder Cup handicap rounding | — | — | — | — | — | — | — | `cup.ts` Math.round; owner decision |
| §5 Evidence-based group association | ✓ | ✓ | ✓ | ◐ | — | — | — | intel8 55/0, routes 23/0, 11 mutations fail |
| §5 Multi-course, split starts | ✓ | ✓ | ✓ | ◐ | — | — | — | per-course keys; start inference |
| §5 Child rounds beyond R8 | ✓ | ◐ | ✓ | ◐ | — | — | — | club tournaments all children; shared golfer-organized children not yet |
| §5 Protected per-club aliases | ✓ | ✓ | ✓ | ◐ | — | — | — | HMAC per-club key; aliases change once on ship |
| §6 Public allowlists (tournament, watch, TV, series) | ✓ | ✓ | ✓ | ◐ | — | — | — | priv8_test 93/0 (base fails 25) |
| §6 Ryder Cup state allowlist | ◐ | — | — | — | — | — | — | follow-up after FACSEC8 |
| §7 #11 Play / Hole \| Scorecard | ✓ | ✓ | ✓ | ◐ | — | — | — | round8 gate 167/0 |
| §7 #23 Spectator statuses | ✓ | ✓ | ✓ | ◐ | — | — | — | desk8_status 62/0 |
| §7 #24 Desktop layout | ✓ | ◐ | ✓ | ◐ | — | — | — | rail + History split; no split panels for leagues / tournaments |
| §7 #27 Home Resume round | ✓ | ✓ | ✓ | ◐ | — | — | — | round8_resume 31/0 + gate |
| §7 #28 Outings defaults / disabled CTA | ✓ | ✓ | ✓ | ◐ | — | — | — | desk8_app |
| §7 #29 Contrast | ✓ | ✓ | ✓ | ◐ | — | — | — | sweep 3 appearances, 0 failures |
| §7 #32 PWA manifest / icons / safe update | ✓ | ✓ | ✓ | ◐ | — | — | — | perf8_pwa 33/0; audit row not yet updated |
| §8 20 redundancies | ✓ | ✓ | ✓ | ◐ | — | — | — | all 20 addressed; "1 rounds" on the tournament hero fixed at integration |
| §9 Code splitting and entry size | ✓ | ✓ | ✓ | ◐ | — | — | — | entry 351 → 130 kB gzip after merges |
| §9 Parked hole view (map kept) | ✓ | ✓ | ✓ | ◐ | — | — | — | card → hole 198 → 25 ms at 4x CPU; pan kept 5/5 |
| §9 Fewer requests, History CLS | ✓ | ✓ | ✓ | ◐ | — | — | — | round open 5 → 4; CLS 0.101 → 0.009 |
| §9 Round-open CLS 0.08 | ◐ | — | — | — | — | — | — | owner decision (changes approved loading look) |
| §10 STORE_JOURNAL off, deployed config | ✓ | ✓ | ✓ | ◐ | — | ✓ (`921e9b8`, unchanged) | n/a | owner `store-status` check outstanding |
| §11 Fairway stats / Cup History policy retained | ✓ | ✓ | ✓ | ◐ | — | ✓ (`921e9b8`, unchanged) | — | clean8_test 18/0; CUP_HISTORY off |
| Integration fixes (§3 of this report) | ✓ | ✓ | ✓ | ◐ | — | — | n/a | `63db22b`, `59129f2`, `1d98148`, `9c5c931` |

## Package 9 / OWNER-6 workstreams (memo9; code 98809f1, CI run 50370029413 success; DEPLOYED as `2442a6d` = dev `17d3467`, owner: "Deploy", Deploy run 50389240742 success (CI suite 7,990/0); attempts 1d3551d and ef0f1b1 were blocked by CI test-timing flakes before deploy, fixed in tests only, see docs/review/p9_integ/DEPLOY9_CI_FLAKES.md; STORE_JOURNAL and CUP_HISTORY unset)
Full report: `docs/review/GS2_CONSOLIDATED_REVIEW_2026-12-19i.md`. Final tip: suite 7,992/0 (164 suites); 75 running-app gates 0 failed; premium gate 2,130/0 (P0 0 · P1 1); a11y 118/0.

| Item | Des | Imp | FV | IV | IR | Dep | PA | Evidence / note |
|---|---|---|---|---|---|---|---|---|
| §1 Package 8 deployed (reconciliation) | n/a | ✓ | ✓ | ✓ | — | ✓ `2ae0589` | — | Deploy run 50212957332 success |
| §1 desk8 flake root cause | ✓ | ✓ | ✓ | ✓ | — | n/a | n/a | History focus race; 2/6 → 0/6; second one-off not reproduced |
| §5 P0 ownership / authority / participation split (CTX9) | ✓ | ✓ | ✓ | ◐ | — | — | — | ctx9_test 73/0 (mutation 15 fail), ctx9_app 55/0 |
| §5 Account-bound staff grants (server) | ✓ | ✓ | ✓ | ◐ | — | — | — | legacy unproven Cup socket ≤24 h |
| §5 Safe migration of existing phones | ✓ | ✓ | ✓ | ◐ | — | — | — | ctx9_app §7, idempotent |
| §6 League Overview dashboard | ✓ | ✓ | ✓ | ◐ | — | — | — | lgdash9_app 49/0 |
| §6 Start / Resume My Round, server-authorized | ✓ | ✓ | ✓ | ◐ | — | — | — | lgdash9_start 87/0; 1 tap |
| §6 Home "Today's league round" | ◐ | — | — | — | — | — | — | owner decision |
| §7 Automated scheduling (event series) | ✓ | ✓ | ✓ | ◐ | — | — | — | lgsched9_core 84/0, league 45/0 |
| §8 Makeup / advance play / exceptions | ✓ | ✓ | ✓ | ◐ | — | — | — | approval, no self-approval, no cherry-picking |
| §9 Game catalog (38; 30 playable) | ✓ | ◐ | ✓ | ◐ | — | — | — | games9_test 210/0, games9_app 75/0; 8 not playable |
| §9 Catalog in league / outing setup | ◐ | — | — | — | — | — | — | Phase 2; API ready |
| §10 Per-event rules, lock, unified season points | ✓ | ✓ | ✓ | ◐ | — | — | — | rules lock with first card; audited correction |
| §11 Points editor, season setup, iPhone date overlap | ✓ | ✓ | ✓ | ◐ | — | — | — | ~106 → ~4 taps; WebKit not run |
| §12 Fairway direction integrity | ✓ | ✓ | ✓ | ◐ | — | — | — | stats9 49/0, stats9_app 64/0 (owner sequence) |
| §12 Honest complete vs partial figures; Stats redesign | ✓ | ✓ | ✓ | ◐ | — | — | — | best 18 never partial; CVD-safe charts |
| §2/§3 Coastal / Apex design system app-wide | ✓ | ✓ | ✓ | ◐ | — | — | — | design9_appearance 87/0; contrast 126/0; 297 final shots |
| §3 System-follow, low power, appearance migration | ✓ | ✓ | ✓ | ◐ | — | — | — | rollback maps to Signature (§19) |
| §13 CSS split per screen | ◐ | — | — | — | — | — | — | assessed, deferred |
| §4 First usable hole frame / tiles / CLS | ✓ | ✓ | ✓ | ◐ | — | — | — | mobile 7.1 → 3.7 s; CLS → 0–0.015 |
| §4 Map kept across Leaderboard / Play | ✓ | ✓ | ✓ | ◐ | — | — | — | 2.4 s → 33 ms mobile |
| §4 Branded GS2 loader | ✓ | ✓ | ✓ | ◐ | — | — | — | load9_app 67/0, load9_shots 38/0 |
| §13 4404, push skip, parallel CM, route preload | ✓ | ✓ | ✓ | ◐ | — | — | — | load9_unit 44/0 |
| §13 Ryder Cup public allowlist | ✓ | ✓ | ✓ | ◐ | — | — | — | cup9_test V1–V8 |
| §13 Ryder Cup versioned WHS strokes | ✓ | ✓ | ✓ | ◐ | — | — | — | locked matches unchanged |
| §13 Full-credit contribution | ✓ | ✓ | ✓ | ◐ | — | — | — | owner confirmation (§18.1 #3) |
| §13 Concessions, stopped vs scheduled short matches | ✓ | ✓ | ✓ | ◐ | — | — | — | owner decisions #4, #5 |
| §13 Clubhouse sockets | ✓ | ✓ | ✓ | ◐ | — | — | — | cup9_tv 31/0; 48,960 → 3,360–11,424 req/day |
| §13 Private tournament children in intelligence | ✓ | ✓ | ✓ | ◐ | — | — | — | cup9_intel 20/0; eval precision 1.000 |
| A1 Hole 9 par root cause | ✓ | ✓ | ✓ | ◐ | — | — | — | snapshot, not catalog; owner's Cup code unknown |
| A2 Scorecard-first precedence | ✓ | ✓ | ✓ | ◐ | — | — | — | geometry never writes par / yardage |
| A3 Automatic validation and trust status | ✓ | ✓ | ✓ | ◐ | — | — | — | par9_scorecard 68/0; retrieval investigated, not automated |
| A4 Catalog audit and audited Cup correction | ✓ | ◐ | ✓ | ◐ | — | — | — | 17 of N records; leagues / tournaments gating not wired |
| A5 Invite your group dismissal | ✓ | ✓ | ✓ | ◐ | — | — | — | modal9_app 102/0 |
| A6 Shared Sheet / Dialog, app-wide audit, permanent gate | ✓ | ◐ | ✓ | ◐ | — | — | — | 53 rows; 7 native confirms remain; static 654/0 |
| §14 Premium gate P1 19 → 1 | ✓ | ✓ | ✓ | ◐ | — | — | — | premium 2,130/0 |
| Integration fixes (§3 of this report) | ✓ | ✓ | ✓ | ◐ | — | — | n/a | PAR9 × CUP9 allowlist in `43a56db`; merges listed in §1 |

## Package 10 (IN PROGRESS — scope: docs/review/p10/MEMO10.md; baseline prod `2442a6d`, dev `2253c4f`)
Owner approved the 10 Package 9 decisions (MEMO10 §4) and authorized P10 development (not deployment).
Order: §3 audit findings A–G first (security/integrity), then §4 decisions, §5 leagues, §6 Cup, §7 catalog,
§8 scale, §9 flow, §10 perf, §11 course data, then consolidated review. Checkpoints (SHA per item) below.

| Item | Status | SHA | Evidence |
|---|---|---|---|
| §3A-1 Accounts required to CREATE leagues + Ryder Cups (server 401 `account-required`; shared AccountRequired prompt; sign-in returns to the screen; commish-invite "Sign in" fixed — it pointed at outing registration). Legacy pre-P10 events keep working (tests seed them via the DO) | automated ✓ | (this commit) | suite 8,001/0; ux/p10a_account_gate 23/0 (mobile Coastal + desktop Apex); 24 affected ux gates 0 failed; a11y 118/0; screenshots docs/review/p10/p10a_* |
| §3A-2 Accounts required to JOIN: Cup self-join only via the signed-in account route (guest self-join 401 `account-required`; commissioner can still seat guests; existing seats untouched); league join 401 without an account; app shows the sign-in prompt and returns. A guest on a FINALIZED Cup sees "account-required" (account check runs first) | automated ✓ | `60c332f` | 16 worker suites + 7 running-app tests migrated (tests only) |
| §3B League rounds inherit the league's env + owner/org (was hard-coded prod: a test-club league's rounds bumped prod usage counters and wrote the shared catalog) | automated ✓ | (this commit) | worker/p10_league_start_test B |
| §3C Durable idempotent league start: code + host token + tag reserved at plan time; retries resume the SAME round; commit accepts only that code; lost-response replay idempotent; failed init resumable at once; code collision detected (never associates someone else's round); partner holds still lapse | automated ✓ | (this commit) | p10_league_start C1–C6 (interruption, lost response, forged code, failed init, collision, 4 simultaneous taps) |
| §3D League spots bound to their account on EVERY path (League.role): signed-out / other account / copied token / old app get 403 account_mismatch (+ sign_in); app shows "belongs to another GS2 account" + Switch account | automated ✓ | (this commit) | p10_league_start D (state/start/release/submit/confirm × 2 identities); ux/p10a gate 29/0 incl. mismatch screen; lgdash9_app 49/0; p4_leagues 188/0 |
| §3F Shared coordinate validator (worker/geoValid.ts): null/""/0,0/out-of-range/NaN never a location; league start, createRound, golfer + club tournament creation; league geo cache keyed by course id + 50 km plausibility | automated ✓ | (this commit) | p10_league_start F |
| §3E Cup public privacy — DESIGN (not yet built): keep internal ids; non-staff projections + broadcasts carry competition-scoped opaque aliases for acct_ seats (roster, sides, dict keys, captains, chat.by, concede.by); server tells each player its own alias and maps aliases back on input; commissioner status from the verified socket (drop public commissioners[].acct). Client couplings: cupOpsCore seat derivation, commish.ts, CupHub isCm, SeatManager, cupSeatBinding, outbox identity | pending | | |
| §3G Staff grants always bound to their account; an unproven presenter is refused (was allowed for legacy grants: a copied token worked on a signed-out device); Cup pace-share forwards the verified account | automated ✓ | `60c332f` | facsec8 76/0, ctx9 74/0 (F flipped), coursecomp 107/0, commish 139/0, intelnav_routes 89/0 |

## Package 11 — Consolidated Owner Directive (IN PROGRESS — scope docs/review/p11/MEMO11.md; root causes docs/review/p11/P11_NOTES.md; prod `2442a6d`)

| Item | Status | Evidence |
|---|---|---|
| Course detail 404 for EVERY provider course (GolfCourseAPI ids became alphanumeric; route accepted digits only) -> "no scorecard" | automated ✓ | p11_course_data; prod probe 404 on t5qtw9te/3j4b4ar8/h09qjfv6 |
| Scanned Par/Handicap rows stored as tees, "Handicap" default -> zero-yard holes (Brandybrook). Sanitizer on catalog save + read (repairs without rewriting; never fabricates; 0 = unknown) | automated ✓ | p11_course_data (real prod record) |
| Duplicate listings (Legends of / Legend At): alias key; search keeps best-quality listing; save resolves a single alias match to the existing record; ambiguous stays separate | automated ✓ | p11_course_data |
| Saved record without coordinates: borrow from catalog alias first; alias name tried with provider | implemented | verify live after deploy |
| OSM generator, Legend at Brandybrook | verified on prod | prod holemap at provider coords: 18 holes, tees/greens/pars; failure was identity/coords |
| Picker: Favorites removed, "Recently searched" (unique, alias-deduped; stars kept in data); no stale error under empty search | automated ✓ | b3_entry 9/0, rshared3 85/0 |
| Minus on unrecorded hole records par-1 (Ryder Cup scorer ignored it) | automated ✓ | hole_parity 2,100/0 (new running-app check) |
| Fairway L/R shown as unknown | already fixed in Package 9 (live 2026-12-18); older rounds genuinely lack a side | stats9 |
| Shotgun compress-from-back, A/B only on doubled holes, unavailable holes, shared by tournaments + outings; start note moved out of the group grid | automated ✓ | t3_tourformats_core 62/0, t3_admin 68/0, a3_groups 28/0, tournament_t5 120/0 |
| ChatGPT review of `3f1084a`: accepted as incremental (CI 8115/0, a11y 118/0); course data NOT accepted; no deploy | recorded | MEMO11.md |
| A. Provider conversion: unknown par/SI/yards stay unknown (no par 4, no SI estimate, no cross-tee SI copy); men's + women's tees with per-tee par/SI/rating/slope; every GolfCore layout kept; invalid/changed provider body = 502, never cached; scanned unreadable par = unknown; estimated SI is round-only (banked unknown); round setup asks for any missing par | automated ✓ | p11_course_data (fixtures + stubbed provider route) |
| B. Search: no name-only hiding (town/state/country/layout/provider-id distinct; alias collapse needs evidence) | automated ✓ | p11_course_data (9 cases) |
| C. Alias = candidate only; persistent association needs coordinates within 3 km and a single candidate | automated ✓ | p11_course_data |
| D. No name-based coordinate borrowing; null never erases a location; setcoords rejects invalid; rename keeps a verified location | automated ✓ | p11_course_data |
| E. Sanitizer: per-hole refill by hole number/nine; implausible values blanked + reported; bad par/SI reported, never changed; save-time defects kept (`scan_issues`); defective card = needsReview, never verified | automated ✓ | p11_course_data 94/0 |
| Fairway L/R exact owner workflow (fresh rounds, reload, 2nd device, History, Stats) | automated ✓ (running app) | stats9_app 64/0 |
| Follow-up review of `cab3fde` accepted as incremental (CI 8173/0) | recorded | MEMO11.md |
| Official Brandybrook 2026 card in the real-course corpus (3 par rows, 2 SI rows, 7 tees, printed totals reconciled; ambiguities recorded) | automated ✓ | p11_corpus 46/0 |
| Prod record vs official: pars differ on holes 2,3,6,7,8,13,14,15,16; SI = men's row; scan tees not on the 2026 card | evidence ✓ | p11_corpus |
| Admin full-card replacement (evidence required, validated, previous card logged, round snapshots untouched); payload ready | automated ✓ | p11_corpus; docs/review/p11/brandybrook_correction.json |
| Apply Brandybrook correction on production | OUTSTANDING (owner: authorized deploy + admin key) | |
| Selected tee/layout drives par/SI/yards/rating/slope in picker + Home editor | automated ✓ (running app) | p11_tee_flow 22/0 (fails on previous code) |
| Identity: provider mapping authoritative; key match only a candidate; alias needs town + independent coords | automated ✓ | p11_identity 29/0, p11_course_data 97/0 |
| Coordinate provenance persisted and ranked across all paths | automated ✓ | p11_identity |
| GolfCore validation parity; printed totals reconciled | automated ✓ | p11_identity |
| needsReview blocks competition use in the picker | implemented (UI) | server-side gating OUTSTANDING |
| Review of `43c3761` accepted as incremental (CI 8254/0) | recorded | P11_NOTES.md |
| Key match needs positive evidence; unique provider mapping table; historical aliases; names kept | automated ✓ | p11_identity 51/0 |
| Reconciliation API: duplicates + evidence, preview, approved merge, undo, history (UI panel OUTSTANDING) | automated ✓ | p11_reconcile 25/0 |
| Correction route: per-tee targeting, full validation, baseVersion/opId/preview/revert, verify gating | automated ✓ | p11_corpus 68/0, par9_routes 27/0 |
| Audited admin location correction; rename keeps independent locations | automated ✓ | p11_identity |
| Server-side competition course gate (outings, tournaments, leagues, Cups, direct API) | automated ✓ | p11_gate 21/0 |
| Tournament routes no longer fabricate par 4 / SI 18 | fixed | p11_gate (shared gate), t-suites green |
| Brandybrook production correction procedure prepared | ready (not applied) | PROD_CORRECTION_BRANDYBROOK.md |
| Official Legend Clubs corpus: Brandybrook, Merrill Hills, Bristlecone (2026), Bergamont (2025) from the PDFs; photo and PDF agree | automated ✓ | p11_corpus 166/0; p11_tee_flow 62/0 (running app, every tee) |
| Bergamont 2025 Green tee: printed OUT/TOT disagree with its hole yardages (official card error) | detected, reported (course to confirm) | P11_NOTES.md |
| Wanaki, Timber Ridge, 9-hole and 27-hole official cards | OUTSTANDING (no official source reached) | |
| Facility/layout/tee tables with revisions; Stats by canonical id | OUTSTANDING | |
| Live provider smoke test | OUTSTANDING (release acceptance) | needs deployed build or provider access |
| Brandybrook vs authoritative scorecard | OUTSTANDING (owner: official card photo/link) | record flagged needs-review |
| Remaining: canonical id model + reconciliation tool, real-course corpus, universal /mapper, Cup privacy (E), P1 leagues/Cup usability/resume, P2, P3 | pending | |

## Package 12 — Course Intelligence, Administration, Product Experience, Business Readiness (IN PROGRESS — notes `docs/review/p12/P12_NOTES.md`; prod `20f054f` = Package 11; NOT deployed)

Checkpoint 2026-12-23: dev tip `637b5fd` pushed; CI run 51240264179 success (full suite, a11y, premium gate). Local: full suite saturated 8,750 / 1 at `8945485` (the 1 = a LOAD9 source contract tightened by §2, updated in `637b5fd`); app gates 31 scripts 4,549 / 0; a11y 145 / 0; premium audit 3,905 / 0. Report: `docs/review/p12/PACKAGE12_REPORT.md`. Awaiting independent review and the owner's deploy decision. Rollback caveat: Package 11 code ignores the `sandbox` / `archived` columns (remove the test course before any rollback).

Six states per item: design / implementation / functional verification (automated + running app) / independent verification (ChatGPT) / deployment / physical acceptance (owner's phone). "—" = not started.

| Item | Design | Implementation | Functional verification | Independent | Deployed | Physical |
|---|---|---|---|---|---|---|
| §2 Measurement + whole-course association engine (`src/lib/holeAssoc.ts`); Greywalls served its own holes; unreliable geometry withheld, scoring kept | done | done `1e2a491` | p12_assoc 38/0; p12_greywalls_app 13/0 | pending | no | pending |
| §2 Only the catalog card steers course choice / banking (client card judges only) | done | done | p12_assoc, p11_mapper 45/0 | pending | no | n/a |
| §2 QA pipeline: read-only geometry check + review queue | done | done `d0dac90` | p12_admin 62/0 | pending | no | n/a |
| §2 Real fixtures: Greywalls (OSM real, card partial), Brandybrook (official) | done | done | in suite | pending | no | n/a |
| §2 Real fixtures: Merrill Hills, Bristlecone, Bergamont, Wanaki, Timber Ridge geometry; 9-hole and 27-hole real courses | — | — | NOT DONE (official cards exist for three; no OSM geometry fixtures fetched) | — | — | — |
| §2 Composed-nine (27-hole) layouts validated | partial | reports "unknown", never "ok" | not validated | — | — | — |
| §3 Full-screen Course Data Admin (dashboard, database, course page, review, duplicates, imports, activity) | done | done `077723c` | p12_admin_app 86/0 at 390 / 820 / 1440 | pending | no | pending |
| §3 Mapping workspace (imagery, pan / zoom / rotate, edit tools, renumber / swap, undo / redo, review / save / verify) | done | done `077723c` | p12_admin_app; p11_mapper_app 20/0 | pending | no | pending (imagery not testable headless) |
| §3 Archive / restore replaces Delete in the list | done | done | p12_admin | pending | no | pending |
| §3 Platform admin separate from Course Management, enforced server-side | done | done (key-based) | p12_admin (401 without key) | pending | no | n/a |
| §3 Platform-admin ACCOUNT role (instead of a shared key) | owner decision | — | — | — | — | — |
| §4 GS2 Test Golf Club: synthetic 18-hole course, searchable by owner / test staff, server-isolated test rounds, simulated position, audited reset | done | done `8945485` | p12_sandbox 36/0; p12_sandbox_app 11/0 | pending | no | pending |
| §5 History Edit (pencil) / Delete (trash), confirmation, discard, recoverable 30 days, cross-device, no resurrection | done | done `d61158d` | p12_history_app 43/0 (two devices) | pending | no | pending |
| §5 Change course / tee of a round played live in GS2 | — | NOT DONE (entered / scanned rounds can) | — | — | — | — |
| §6 Facility / course / layout / tee revision tables; teeCategory sent by the app in every format; nine-hole selections | — | NOT DONE (server gate accepts teeCategory; no production card has category rows yet) | — | — | — | — |
| §7 Leagues dashboard / scheduling / points editor; Ryder Cup and tournaments; registration + QR + scanner + branding; Live Course | — | NOT DONE in this package | — | — | — | — |
| §8 Business readiness (onboarding, account policy, friends, monetization architecture) | — | NOT DONE; owner decisions listed in the Package 12 report | — | — | — | — |
| §9 Capacity: 400 connections, reconnect storms, percentiles, cost | — | see the Package 12 report for what was run | — | — | — | — |
| §10 App-wide premium QA | ongoing | app gates + premium audit + a11y run at integration | see report | pending | no | pending |
| Brandybrook production correction | ready since P11 | not applied (owner authorization required) | — | — | — | — |

### Package 12 — release hardening (review round 2 of `637b5fd`; report `docs/review/p12/PACKAGE12R_REPORT.md`; NOT deployed)

Checkpoint 2026-12-23 (hardening): local full suite saturated 8,946 / 0 (181 suites); app gates 31 scripts, 30 green + `p3_course_test` fixed and re-run 43/0 (gates not re-run as a whole after that fix); a11y 145 / 0; premium audit 3,905 / 0; capacity400 10 / 0. Production still Package 11 `20f054f`.

| Item | Design | Implementation | Functional verification | Independent | Deployed | Physical |
|---|---|---|---|---|---|---|
| §1 Shared map only under an authoritative catalog identity (canonical id, catalog coordinate, layout required at 27 holes, provider/admin/verified card); round creation and POST numbering no longer use client cards | done | done `4529125` | p12r_integrity A-C, F | pending | no | n/a |
| §1 Golfer pins are private + a suggestion queue; admin accept/dismiss, audited | done | done | p12r_integrity D; admin Review tab | pending | no | pending |
| §1 Per-hole guidance hold; verified maps carry conflict; states verified/plausible/incomplete/conflicting/unchecked | done | done | p12r_integrity E; app message per hole | pending | no | pending |
| §1 Ambiguous builds (duplicate numbers: 27 holes, two 18s in one boundary) flagged, withheld, never banked | done | done | p12r_integrity H; p12_realcourse | pending | no | n/a |
| §1 Routing continuity / per-hole boundary containment as evidence | — | — | NOT DONE | — | — | — |
| §2 Official cards vs OSM: Merrill Hills, Brandybrook, Bristlecone, Bergamont (all ok; 12 cross pairs mismatch) | done | done | p12_realcourse 109/0 | pending | no | n/a |
| §2 Greywalls, Heritage, Wanaki, Timber Ridge, 9-hole, 27-hole, 36-hole: OSM geometry only (official cards unreachable; never called verified). Timber Ridge identity = owner question | done | fixtures only | structural checks only | pending | no | n/a |
| §2 Selecting one nine at a 27-hole facility from OSM; split-boundary stitching | — | — | NOT DONE | — | — | — |
| §3 Sandbox isolation: card by id, hole map, round creation, round read/socket (expiring pass), revoked staff, look-alikes fail closed | done | done | p12_sandbox 52/0; p12_sandbox_app 14/0 | pending | no | pending |
| §3 Test activity + test-round totals in the test club's Course Management | done | done | p12_sandbox_app | pending | no | pending |
| §4 Rollback: hidden-record marker in `merged_into`; tested with the real Package 11 build on current data and back | done | done | p12r_rollback 20/0 (skips, asserting nothing, when the P11 commit is not in the checkout) | pending | no | n/a |
| §5 OSM candidates by stable OSM id + geometry signature | done | done | p12_admin, p12r_integrity G | pending | no | n/a |
| §5 On-map measuring tool; separate publish step; satellite tile rendering verified | — | — | NOT DONE / UNVERIFIED | — | — | pending |
| §6 Deletion generations (stale / delayed / repeated restore, expiry on server clock, no window extension) | done | done | p12r_history 15/0; p12_history_app 43/0 | pending | no | pending |
| §6 Course / tee correction of a live-played casual round | assessed | — | NOT DONE (needs §7 snapshots) | — | — | — |
| §7 Course architecture (revisions, tee category in every format, 9/27 selections, canonical ids audited everywhere) | — | — | NOT STARTED | — | — | — |
| §8 Legacy hard-delete endpoint retired (410); platform-admin account model proposed, not built | proposal | hard-delete done | p12_admin | pending | no | n/a |
| §8 Onboarding, ownership verification, entitlements, billing architecture | — | — | NOT STARTED | — | — | — |
| §9 Exactly-once proof under duplicate sends and cut sockets at 400 connections (local) | done | done | capacity400_bench 10/0 | pending | n/a | n/a |
| §9 Mixed formats, spectators, displays, per-object failure injection, cost model | — | — | NOT DONE | — | — | — |
| §10 League scheduling/makeups, league dashboard, Ryder Cup simplification, QR + branding, sponsors, live display, friends, subscriptions | — | — | NOT STARTED (Nassau three-point option untouched) | — | — | — |

## Top outstanding items (priority order) — updated 2026-12-19 (review package 9)
1. Independent review (ChatGPT) of package 9 at 98809f1; deployed on the owner's "Deploy" as `2442a6d` (live: SW `gss-gs2-v3`, manifest `#142640`). Prefer forward fixes (rolling back to 2ae0589 reopens the CTX9 grant leak, the Cup public-field leak, the popup trap and the hole 9 par 5).
2. On-device acceptance: `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md` Journey P (P1–P25).
3. Owner decisions: report §18.1 (Cup full credit, concession undo, stopped-match choices, par-in-doubt block vs flag, thresholds, Appendix C figures, Quota/Chicago, Net+Gross, stakes screens, Esri caching).
4. Commissioner applies the hole 9 par correction in the owner's Ryder Cup; review the 7 catalog courses queued by PAR9.
5. Production store-status check via a secure admin workflow (STORE_JOURNAL and CUP_HISTORY stay off).

## Previous outstanding list (review package 8)
<!-- package 8 list -->
1. Independent review (ChatGPT) of package 8 at `627093b`; deployed on the owner's explicit words as `2ae0589`. Rolling back to `921e9b8` after a Package 8 deploy reopens the shared facility credentials (FACSEC8 P0) and the PRIV8 organizer-id leak: prefer forward fixes.
2. On-device acceptance (`docs/GS2_IPHONE_ACCEPTANCE_PACKAGE.md`) including Play tab / Resume round, PWA install and safe update on iPhone standalone, desktop rail on a real laptop.
3. Owner decisions (report §14): Cup pairs points split vs full; shortened match-play stroke allocation; Ryder Cup rounding (`cup.ts`) and Ryder Cup allowlists; INTEL8 thresholds; clubhouse display cost (move to socket); round-open layout shift; PERF8 proposals.
4. Owner verification of production `store-status` (needs the admin key; owner will supply later). `STORE_JOURNAL` and `CUP_HISTORY` stay off.
5. Real scorecard photos; admin confirmation of Legends hole 8 tee boxes.

## Previous outstanding list (review package 7)
<!-- package 7 list -->
1. Independent review (ChatGPT) of package 7, now live as `921e9b8` (`STORE_JOURNAL` unset).
2. On-device acceptance with `docs/GS2_IPHONE_ACCEPTANCE_PACKAGE.md` (now includes Journey O — OWNER-5).
3. Owner decisions: WHS rounding split and 95%/100% default; Round naming (#11); redundancy removals (review 7 §8.1); route code-splitting; PWA install/update prompt.
4. Owner decision on enabling Ryder Cup personal stats (`CUP_HISTORY`).
5. Real scorecard photos; admin confirmation of Legends hole 8 tee boxes.
6. Cup concession marker; foursomes disagreement flag; commissioner recovery UI.

## Previous outstanding list (review package 6)
1. On-device iPhone acceptance of production `0866fa9`: `docs/GS2_IPHONE_ACCEPTANCE_PACKAGE.md` (H0a–H0e, Journey M, Journey N).
2. Owner decision: promote the review-package-6 candidate (dev `3c3fbb2`); its first run exercises the new full-suite deploy gate.
3. Owner confirmation of the WHS allowance table (docs/review/tournament4/NOTES.md) before "WHS recommended" labels go live.
4. Owner decision on enabling Ryder Cup personal stats (`CUP_HISTORY`).
5. Real scorecard photos; admin confirmation of Legends hole 8 tee boxes (the claim UI now exists).
6. Live round socket roster privacy (needs a socket credential); Cup concession marker; `cmv:` revision-shard re-sharding.

| P11 review 3: identity evidence, durable conflicts, fail-closed competition gate (all paths incl. tournament start, Ryder Cup) | automated ✓ | p11_identity 57/0, p11_gate 37/0 |
| P11 review 3: correction targeting, evidence for verification, findings kept, printed totals | automated ✓ | p11_corpus 171/0 |
| P11 review 3: reconciliation hardening + admin Course identity panel | automated + running app ✓ | p11_reconcile 36/0; ux p11_reconcile_app 16/0 |
| P11 review 3: Stats by canonical course identity | automated ✓ | ws_h_stats 36/0 |
| Brandybrook hole view: root cause (prod record has no location) + fix, real OSM data | automated + running app ✓ | p11_osm_brandybrook 16/0; ux p11_osm_journey_app 6/0 |
| Universal any-course mapper entry point | OUTSTANDING | legacy public/mapper.html only |
| P11 review 4: identity never implied (no name / unknown name / unknown id / ambiguous), schema-checked catalog answers, whole-layout holes, category rows, custom cards never touch the catalog | automated ✓ | p11_gate 55/0 |
| P11 review 4: 9-hole own-index stroke allocation | automated ✓ | p11_nine_hole_strokes 15/0 |
| Universal course mapper (any course and layout, discover, whole-course + hole views, audited edits, verification) | automated + running app ✓ | p11_mapper 42/0; ux p11_mapper_app 23/0 |
| Capacity 20 courses / 400 golfers / isolation / outage recovery (local measurement) | measured ✓ | capacity20_bench 12/0; docs/review/p11/CAPACITY20.md |
| Regression coverage restored: cupstats, cupstats2, rshared2_invite, score_validity, par9 (guest refused, signed-in journeys complete) | running app ✓ | ux/run_app_gates.sh 27 gates, 4,399 checks |
| P11 playable release candidate (owner: "deploy the last updates to live site so I can play") | release prepared | docs/review/p11/RELEASE_P11.md; saturated suite 8,603/0; rollback 2442a6d |
| P11 playable candidate DEPLOYED as `20f054f` = dev `9591eba` (owner: "deploy the last updates to live site so I can play") | deployed ✓ | Deploy run 51210466618 success; live: stylesheet hash matches the build, search returns aliases, /api/admin/courses/mapview answers 401 without the key; rollback target 2442a6d; Brandybrook production correction NOT applied |

### Package 12 — hardening round 3 (report `docs/review/p12/PACKAGE12R3_REPORT.md`; NOT deployed; production remains Package 11 `20f054f`)

| Item | Status | Evidence |
|---|---|---|
| Authoritative shared-map path (server-resolved identity, single banking gate, no migration on read, revision-bound validation) | automated ✓ | p12r3_integrity 81/0, p12r3_integration 29/0, p12r3_review 27/0 |
| Verified-map conflicts: per-hole hold, evidence-based resolution, server-side stripping, kept-copy check | automated + running app ✓ | p12r3_integrity; ux p12r3_conflict_app 27/0 |
| Universal OSM engine (naming conventions, 9/27/36 loops, split boundaries, metres/yards, structural holds, loop assignment) | automated ✓ (geometry-only for unseen courses) | p12r3_universal 325/0, p12r3_loops 46/0, p12r3_structhold 24/0, p12r3_cardunit 18/0, p12_realcourse 119/0 |
| Mapping workspace (measure, edit, draft/preview/publish, history/restore, no-OSM courses) | automated + running app ✓; satellite imagery UNVERIFIED | p12r3_workspace 71/0; ux p12r3_workspace_app 107/0, p12r3_mapadmin_app 39/0 |
| Course Data Admin Mapping Center (automatic tasks, dedup, priority, click-through, workflow, auto-resolve, outage retry, caps) | automated + running app ✓ | p12r3_mapcenter 123/0, p12r3_mcstore 32/0; ux p12r3_mapcenter_app 125/0 |
| Golfer experience without geometry (one quiet line, no prompts, no fabricated distances; published fix reaches next golfer) | running app ✓ | ux p12r3_mapcenter_app |
| Sandbox: account-bound 10-minute pass, socket tickets, immediate revocation, production routes closed to the test course, per-account pins | automated + running app ✓ | p12r3_sandbox 109/0; ux p12_sandbox_app 33/0 |
| Platform administrator accounts (roles, short sessions, named audit, revocation) | built, INERT until `ADMIN_ACCOUNTS=on` (owner decision) | p12r3_adminauth 93/0; ux p12r3_adminauth_app 28/0 |
| Golfer pin suggestions: plausibility, revision binding, abuse controls, visual review; no auto-acceptance | automated + running app ✓ | p12r3_pins 49/0; ux p12r3_pins_app 36/0 |
| Administrator geometry far from the course refused without audited override | automated ✓ | p12r3_admingeo 42/0 |
| Upgrade and rollback (Package 11 build on round-3 data; P11 and round-2 data on this build) | automated ✓ (executes, not skipped) | p12r_rollback 37/0, p12r3_upgrade 19/0 |
| Corpus: Timber Ridge corrected to East Lansing, Michigan; official cards for Greywalls, Heritage, Wanaki, Timber Ridge | UNVERIFIED (no permitted official source obtained) | fixtures/corpus_p12 |
| Release acceptance on `cb7434f` | ✓ | saturated suite 10,132/0 (197 suites); 37 app gates 4,933 checks; a11y 145/0; premium 3,905/0; capacity400 10/0 |
| Memo section 8 product work (revision architecture, Course Management statistics, History corrections, league scheduling, Cup/tournament usability, QR/branding/sponsors, live display, friends, ownership/subscriptions, mixed-format capacity) | OUTSTANDING, not started in this round | — |
| Owner decisions pending | — | see report section 9 |
| Package 12 (hardening round 3) DEPLOYED as `19749e4` = dev `1f352d2` (owner: "Deploy to live") | deployed ✓ | CI run 51466370042 success; Deploy run 51470932867 success (regression gate, build, deploy); live: stylesheet and map-engine chunk hashes match the build, /api/admin/courses/mapcenter answers 401 without a credential; rollback target `20f054f` (Package 11); admin accounts, STORE_JOURNAL, CUP_HISTORY remain off; Brandybrook production correction NOT applied |

### Package 12 — final completion and production QA/QC (report `docs/review/p12/final/PACKAGE12_FINAL_REPORT.md`; NOT deployed; production remains `19749e4` = Package 12 round 3)

Accepted revision `526a96f`: full regression CPU-saturated 12,275 / 0 (230 suites); running-app gates 66 green,
29,835 checks; a11y 145 / 0; capacity 400 10 / 0 and mixed 39 / 0 (local simulations); real imagery check 12 / 0
(Chromium). Premium audit 16,786 passed with the quick-entry grid recorded as a known exception (owner decision).
No physical-device acceptance claimed.

| Area | State |
|---|---|
| P0 mapping workspace: imagery independent of geometry, location panel, states, diagnostics, full journey | Done, verified in Chromium; iPhone cause unconfirmed, awaiting device |
| P0 clubhouse / TV: course always shown, four layouts, up to 8 display courses | Done for club, staff, tournament and spectator displays |
| League, Ryder Cup and outing-specific displays | Outstanding |
| Universal mapping: forward tees, numbering inference with evidence, revision identity, saved-map audit | Done; one-tee nine residual (8-10 of 378 reach "review") open |
| Test club: tester-only events, leagues and Cups; simulation; audited reset | Done |
| Scoring / history: tee categories, casual-round corrections, league rounds in History, scramble team score | Done |
| Competitions: confirmations, Cup labels, playing-commissioner submit, league attach | Done |
| Registration / social: QR share and scan, sponsor logos, consent-based friends | Done (friends privacy defect still live in production until deploy) |
| Commercial: entitlements (billing off), readiness, last-owner guard, export, deletion request, claims, IPv6 rate limits | Done; deletion automation and ownership verification method are owner decisions |
| Premium audit: golfer, personal, competition, operations | Done with fixes; ops low-contrast and clipped-text still report-only |
| Independent review: 30 findings | 28 fixed, 1 partly (one-tee nines), 1 informational |
| Shot Tracker / Swing Sim | Roadmap only, not built |
| Owner-reported defects (blank admin map, Clubhouse/TV map, History edit and buttons, Stats chart, Recently searched) | All six reproduced on the production build `19749e4` in the running app; 1-5 already fixed, 6 fixed here; gate `ux/owner_defects_app_test.mjs`; table in `docs/review/p12/accept/OWNER_DEFECTS.md`. No iPhone verification |

### Package 12 — DEPLOYED: live `41550ee` = dev `92690e7` (owner: "Deploy to live"; Deploy run 51663217013 success)

### Package 12 — release acceptance (report `docs/review/p12/accept/RELEASE_ACCEPTANCE.md`; NOT deployed)

Done in development: privacy closure on every account route plus patched rollback build; distances only for
positively validated maps; quick-entry redesign (exception removed); owner defect 6 fixed (the other five confirmed
fixed in the live build, Chromium only); offline queue for side-game picks; Course Management permission fixes;
CI shards and targeted runner (`docs/PROCESS_EFFICIENCY.md`).

## Outstanding-work register (kept between packages)

| Item | State |
|---|---|
| Physical iPhone acceptance (admin map, clubhouse/TV, History, Stats, quick entry) | Awaiting owner; send Map diagnostics text if the map is blank |
| League, Ryder Cup and outing-specific TV displays | Not built |
| Branding: per-hole sponsors for club outings; branding outside outings and tournaments | Not built |
| Staff invite links (paste-in codes today) | Not built |
| Account deletion (request flow only) | Owner policy decision, then build |
| Course ownership verification; club creation not tied to an approved claim; club names not unique | Owner decision on method |
| TypeScript | Client and server are both type-checked against a committed baseline; a new error fails the release gate. Client 113 to 107, server 38 to 19 (never checked before); the errors that could misbehave are fixed. Remaining plan in four stages: `docs/TYPESCRIPT_HEALTH.md` |
| Mapping: par-order proof weakness; 13 one-tee pairings and 2 far-forward nines withheld; unlabelled adjacent nines; no-scorecard courses withheld | Open; administrator verification clears individual courses |
| Offline: Edit round, add player, contests, chat, team format, Sixes scoring, delete group, remove golfer are not queued | No longer dropped silently: with no connection nothing is echoed, the phone says it was not sent and keeps what was typed (`sendLive` in `src/lib/useRound.ts`). Queueing them is still open (each needs a server operation id and a conflict rule; Edit round and roster changes are host-authorised whole-settings writes). `endPositions` on leaving a round is still best effort |
| Side-game picks (wolf, Bingo Bango Bongo, presses): review findings on `537c86c` | Fixed on the review branch, NOT deployed. Picks are desired-state operations in the scoring outbox (round + identity scoped, sent only after `identified`, ended only by the round's answer, refusals kept and shown). The round decides by per-pick revision (`worker/roundPicks.ts`); old `wolfPick` / `bbbPick` / `press` messages from build `41550ee` still work. Tests: `worker/pick_ops_test.mjs`, `worker/xg_pickqueue_test.mjs`, `ux/pickq_identity_app_test.mjs`. Not covered by a running-app test: the 4404 / reset-outing path for held picks, seat-key rotation on a registration-managed outing, and the real sign-in screens (the gate writes the account module's storage and event). Chromium only; not verified on an iPhone |
| Side-game picks on an outing | Now need a golfer seated in a group (or the host); a link visitor could change them before. A casual round keeps its open rule except for a golfer the host removed |
| Scores held on the phone for a round that is gone or closed, under another sign-in, on an unconfirmed seat, or that the phone could not store | Fixed on the review branch, NOT deployed. Each is said on the round and on Home, kept until delivered or discarded by the golfer; another sign-in's are only counted. `ux/held_scores_app_test.mjs` |
| Phones still on the live build after a deploy: an old press message only says "flip" | Refused when another phone changed the same press under 5 seconds earlier. Open: a flip delayed longer than that over another golfer's change is still applied; the old message carries nothing to tell by. Ends when the phone updates. Nothing forces an update |
| Reopening the app with no signal after its first visit, or after a deploy arrived during a round | Failed on the live build too. Fixed on the review branch, NOT deployed; `ux/perf8_pwa_test.mjs` now behaves like the hosting and is in the release gate. Open: raising `VERSION` in `public/sw.js` deletes the stored page on activation; a launch with no signal straight after could fail (from the code; `VERSION` is unchanged) |
| Separate test site for the iPhone acceptance | Not created: the owner decided on 2026-12-25 to test on the live app instead. The tools stay in the repository; the branch `test-site` publishes only when pushed |
| Maps drawn or edited on the live site since 2026-12-24 00:13 UTC | Possibly shifted by the old editor (most iPhone widths, and 1280 px); the owner's Activity screen lists them; not checked, nothing changed. `QA_REVIEW_FIXES.md` section 9 |
| `/mapper.html` replaces the app's offline copy until the next online start | Open, low; found while preparing the test site |
| Live scoring card cell width (28 px) and tee-card number boxes | Owner decision |
| Imagery: Esri licence and tracing permission; OSM share-alike | Not approved; owner to establish |
| Billing | Inactive by instruction |
| Administrator accounts mode | Inactive until owner access and recovery are confirmed |
| Running-app gates in CI | Wired into the release gate (`.github/workflows/gate.yml`: 73 gates in 8 shards (72 measured in one sequential run, plus the side-game pick gate added at integration), exactly-once proof, required before a deploy). Not yet run on GitHub Actions: the first push is the first real run, and the 708 fixed waits may flake on slower runners |
| WebKit run of the gates (Playwright WebKit; closer to Safari, still not an iPhone) | Not started; recommended in `docs/PROCESS_EFFICIENCY.md` |
| Test quality: 12 files with pass-on-skip branches, 75 conditional assertions in 21 files, 708 fixed waits in 51 gate files | Open; listed in `docs/PROCESS_EFFICIENCY.md` section 5 |
| Conflict panel: the "Recorded" confirmation can vanish on reload | P2, open |
| Course memory merges same-name same-town entries that have no ids | P3, open |
| Map workspace publishes a draft with no green | P3, open |
| Club displays / TV: hole-number markers overlap where tees adjoin; an unvalidated map is drawn without distances | P3, open |
| Release safeguards added in development (not deployed): deploy needs the release gate's verdict for the exact commit (suites, running-app gates, accessibility audit, premium audit); privacy deploy guard; build stamp `/version.json`; `tools/verify_live.sh` | Awaiting the first GitHub Actions run and owner authorisation to deploy. The live build `41550ee` has no build stamp, so the script cannot confirm it |
| Physical iPhone acceptance checklist | For the live app: 10 steps, `docs/review/p12/accept/IPHONE_CHECKLIST_LIVE.md`. For a test site: 25 steps, `IPHONE_CHECKLIST.md`. No step has been done on a device |
| Legacy verified-map sweep; Brandybrook correction; official scorecards for Greywalls, Heritage, Wanaki, Timber Ridge | Earlier owner decisions still open |
| Shot Tracker / Swing Sim | Deferred |
| `p0_tour_integrity_test` A1 (interrupted projection apply) failed 2 checks in CI shard 2 on `8af667b`, twice in a row, then passed on a re-run of the job; not reproducible locally at first (3 single runs, one full shard run). EXPLAINED: a test race, not an integrity defect. The injected fault is consumed by the intended apply and the parent does not acknowledge it; the parent's retry alarm then re-delivers 250 ms later (TOUR_RETRY_MS in the test; the designed recovery), and on a stalled runner that happened before the test read the interrupted state. Reproduced deterministically (`P0_STEP_DELAY_MS=400 node worker/p0_tour_integrity_test.mjs` on the old test: the same two A1 checks plus A2, F1, E1) and under CPU load (15 of 40 runs failed before, 0 of 40 after). Fix: the test holds the retry alarm (TEST_MODE flag `__tourHoldAlarm`) while it inspects an interrupted state and releases it afterwards; no assertion removed. The same race was found and closed in `tour4_integrity_test` (R1, R3, R9) and `integrity3_tour_gate_test` (S11) | Closed in development (not deployed) |
| First Actions run of the release gate (51732777391) failed 6 running-app gates that pass on the development machine (Inter there, DejaVu Sans on the runner) | FIXED in the app, all six reproduced locally. Five followed the system font, reproduced with the runner's font (`tools/ci_font.conf`) at the runner's exact pass/fail counts: join-sheet group picker under 44px (`rv1_golfer`), nine-total scorecard column too narrow at 320px (`live_scorecard`), Cup four-ball header wrapping and pushing the map down (`hole_parity`), Course Data Admin sign-in card unreachable on a phone on its side (`prem_ops`), Course Data Admin 3px wider than a 390px screen (`p12f_workspace_journey`). The sixth (`prem_golfer`, 9 checks) was a race, reproduced under CPU load: Resume / "Edit scores" could open the Leaderboard instead of the scorecard on a busy device, because the one-shot flag was cleared in a render React may run twice. Also fixed, found with other fonts: a tee pill 43px wide (narrow font), totals headings "Gross" and "Net" touching at 1.3x text (full premium audit). Seen once each in a three-at-a-time local run and fixed: the Course Management map placeholder had a fixed light background (1.46:1 in the dark appearances while the map code loads); `wslg_sync_report_test` read the round before the round had applied the report it had just watched being sent (test wait, same assertion). The gate runner now prints each failing check and the font in the job log. Not deployed; not yet re-run on Actions. |
| Map editor check `p12f_workspace_journey` that failed once in about 40 runs | FIXED on the review branch, NOT deployed. A real defect, present on the live site: when the autosave answered, its status text widened, the bar above the map wrapped and the map moved 50 px under a tap, so a point was stored in the wrong place or lost. Open: a map drawn before the fix may hold a tapped point about 50 screen pixels off (existing maps were not checked); the "taking a long time" imagery bar can still move the map between taps |
| Saving a tee or green pin with no connection lost it with no message | FIXED in development. The hole view now says the pin was not saved and Save works again. Found while tracing the second Actions run (51807128639), whose `p12r3_pins` failure was a test race: it read the phone's storage before the page had read the server's answer. |
| `prem_golfer`: clicks timed out after 8 s with a sheet open, in every GitHub run (51807128639, 51812169550 and a six-run probe) | FIXED, cause proven: a browser switch in the test moved all drawing onto software emulation on the runner; the wrapper on the development machine hid it. Not an app fault. Reproduced here with the unwrapped browser, gone without the switch, guarded by `netguard_static_test` (docs/PROCESS_EFFICIENCY.md section 12). |
| Chips for golfers already picked in Add golfers were 36px tall | FIXED: 44px, and `prem_golfer` now audits that screen (`setup_golferchips`; it failed before the fix). |
| `p12_sandbox`: "the socket opened with a one-time connect ticket ..." failed once with three gates at a time | FIXED, a test race: it read the connection log before the round's socket was up. Reproduced with a late first socket. It now waits for the socket and judges its three claims separately (ticket used, pass never in an address, no ticket stored); the last two never failed. |
| Ryder Cup hole view said "Distances aren't available for this course yet" while it was still looking up where the course is, then showed the loader, then the answer | FIXED: it says it is finding the course until the lookup ends, as everyday rounds do; the shared hole view no longer shows one frame of "not available" when a location arrives. Found by running every gate on an overloaded machine (`par9_app_test` moved on at the first message); the gate now checks the order of the messages. |
| `wsf_league_season`: "back in the league the one action is Resume My Round, thru 1 of 18" failed once on GitHub (51825608345) | FIXED, a test race: the card says "Saved on the round" until the round answers with the hole count. Reproduced with a slow answer, same message; the test waits for the count. |

### QA4 finding 4 — par order alone does not establish course identity (NOT deployed; integrated in development)
- Engine 10 (`src/lib/holeAssoc.ts`): the "par-tags" proof is removed; par agreement is necessary, never sufficient.
  Validation rests on yardage measured on the map, or on server-established identity evidence, or on a person's choice.
- Measured (`worker/qa4_parorder_test.mjs`, registered): re-ordered wrong pairings shown 51,235 of 76,250 before, 0 after.
- Cost: more own one-tee, far-forward and centreline-only nine cards are withheld pending verification (table in
  `docs/review/qa4/PAR_ORDER_IDENTITY.md`). Scoring is unaffected; one Mapping Center task per course and layout.
- Club displays never draw a rejected map; an unvalidated one only when its source carries exactly the course's name.
- Open owner decisions (same document, section 6): accept the withheld cost; accept identity evidence for pars-only
  cards; accept drawing an unvalidated same-named map on displays.
- Not verified on a physical iPhone; Chromium only.

### QA review integration (NOT deployed; development branch, local only)
- Four streams merged: tournament integrity test race, side-game pick operations, par-order identity (assoc engine 10),
  release gate. One conflict (this register); no source conflict.
- After the merge: typecheck 113 errors (baseline, unchanged); suite plan 236 of 236 in one shard each; gate plan 73 of 73
  in one shard each; workflows load as YAML; 36 targeted suites and 25 targeted running-app gates green (Chromium).
- Not done here: the full suite and full gate run on the merged commit. The release gate runs them on the first push;
  that run is the required evidence before any deploy.
- Not verified on a physical iPhone.

### QA review: adversarial verification of the integrated result (NOT deployed; local only)
- Own drivers, not the streams' tests. Chromium only; not an iPhone verification.
- **Fixed here:** a side-game pick request that arrived out of order was applied. One phone's older "press on", still
  in flight on a dropped connection, landing after its newer "press off" turned the press back on (11 of 32 arrival
  orders ended wrong). The round now remembers, per pick and per sender, the highest request number it has decided;
  an older one is answered as overtaken (`worker/roundPicks.ts` pickStale / pickNote, `GolfRound.applyPick`).
  `worker/pick_ops_test.mjs` section 10: 5 failed before, 60 of 60 after.
- Tournament A1: 30 of 30 unloaded and 30 of 30 with four cores saturated on the fixed test. With every step slowed
  to 400 ms and the alarm hold removed, the same two A1 checks fail (and four more); with the hold they pass. The
  original test did not fail in 3 runs under plain CPU load, so the CI failure itself was not reproduced by load alone.
- Pick queue, shared phone (account A, sign-out, account B, seat change, back to A): nothing sent under another
  identity or before the identify answer; nothing dropped without a notice. 17 of 17.
- Mapping: 0 of 82,928 wrong pairings shown from two independent sets (other fixtures' mapped lengths, random cards),
  100,751 of 150,768 on engine 9 for the same driver. Open, low: a card whose every hole is within about 10% of the
  mapped length, in the same order, can still pass (2 to 4% at 12% noise on eighteen holes).
- Deploy gate: 21 tampered-manifest cases all refused. Still never run on GitHub Actions.
- Open, low: if a phone loses its outbox storage but keeps its device id, its next pick on a key it used before can be
  answered "overtaken" until "Try again" passes the remembered number.

### Course data corrections after the review of 285e96a (LIVE, 2026-12-30 03:26 UTC, `75bb797`)
- Three findings reproduced and corrected: S20 (contradictory map tags), S21 (scan columns), S22 (course and layout identity) in `GS2_STABILIZATION.md`.
- Two connections found missing on the way: a first scan with one unread stroke index was refused by a course that had only the map's card; and a later,
  complete scan could not fill the cells an earlier one had left open. Both work; a scan never replaces a number that was read before.
- Wisconsin: plan only, in `GSS_COURSE_DATA_QA.md`. Nothing imported. GolfCourseAPI works; GolfCore has no key on the live site.
- Scan tests use set replies. Accuracy on a real photograph is a separate, owner-side check (iPhone checklist).
- `51038be` failed one check of 13,015 in one group on GitHub: `wsf_cup_final_app_test` read a Cup match while it still said "Loading hole". Recorded frame by
  frame with slow answers: loading, then the right hole, never a wrong number. The test now waits for the first hole named; its check is unchanged.
- Deployed on the owner's word ("Deploy"). GitHub release run 52668366646: success, first attempt. `verify_live.sh`: 13 of 13. Roll back to `9d89e81`.
  With it went the Hole View refinements and course search from the same branch (S11 to S19). Open: the owner's iPhone checks, real scorecard photos above all.

### Mapped water, on every course (LIVE, 2026-12-30 18:24 UTC, `87bffc1`)
- Reported: Glen Erin 15 blue all over. Reproduced with the live version on the real map data: not the satellite picture, WebGL, the iPhone or an old shape
  left behind. A piece of river bank was closed into a false lake (S23). Same picture on 17.
- Read-only audit, live builder against the new one, 80 maps and 1,279 holes. Reference courses (12): false water on Glen Erin, Blackwolf Run, TPC Sawgrass and
  Coeur d'Alene, 9 holes. Forty random Wisconsin courses: false water on one (Glen Erin, drawn by chance), 2 of 653 holes; real water missing on 54 holes
  of 21 courses. Wanaki, Merrill Hills, Brandybrook, Greywalls and Ironwood: no false shape; water added on Wanaki 3 and 4, Brandybrook 1 and 3, Ironwood 2
  and 6, Marquette Golf Club 3 (the facility of Greywalls). After: nothing in doubt on any of the 80, no real shape lost; 1,147 holes are byte for byte the
  same, the others gained water, lost a false lake or an outline of rough that never closed (Paraparaumu).
- Saved maps were made by the same builder, so they carry the same shapes. Production's own cannot be read from here without an administrator: once live, Course
  Data Admin, Mapping Center, stored-map check (dry run) names every one.
- The state import holds to the same rule; its plan now asks for water per course (`GSS_COURSE_DATA_QA.md`).

### Review of `ed9b5cf`: three findings, satellite loading, Wisconsin (LIVE, 2026-12-30 18:24 UTC, `87bffc1`)
- **Closed means closed.** A ring counts only when it ends in its own first point; never by tolerance. Missing pieces make a map unfinished (shown, kept ten
  minutes, never stored, no task); a gap in what was sent whole goes to a person. Hand-drawn shapes keep their tolerance. In the 80 recorded maps every real
  outline closes, so nothing was lost by it.
- **Crossing is exact**, down to 40 cm, and the course outline no longer throws away water or sand beside a hole. Against `ed9b5cf`, 1,279 holes: 1,237 the
  same, no shape lost, 42 changed: water added on 7 (Whistling Straits, TPC Sawgrass, Lake Geneva), the others sand: waste areas and bunkers with islands,
  which were never drawn (Sand Valley, TPC Sawgrass 11, Harbour Town), some by the outline of a links; the same sand twice is drawn once. Glen Erin unchanged.
- **Storage guards itself** (S24). Seven races, each held open while a person edits, verifies, pins, drafts, draws or stores: theirs stays.
- **Satellite picture on Hole View.** Measured with 0.4 s a tile, six at a time and unlimited: whole view on opening 1.5 / 1.2 s before, 0.6 / 0.7 s after; next
  hole 0.5 to 1.0 s before, under 0.2 s after. How: the same imagery from further out (at most four tiles) under the sharp picture, a shorter fade, all of a
  view's tiles asked for at once. Fully sharp on opening: 1.2 to 0.85 s with a modern connection; with six at a time one round trip later (1.5 to 1.8 s).
  Nothing is stored or fetched ahead. Phones on real networks: open, on the checklist.
- **Wisconsin.** The import job is now a survey (`worker/stateSurvey.ts`): `GSS_COURSE_DATA_QA.md`. The list was read once, live: 490 courses. The survey itself
  has not been run.

### Course Data Admin made simple, and Wisconsin (LIVE, 2026-12-30 18:24 UTC, `87bffc1`)
- **One place per course.** Four sections (Find a Course, Course Database, Needs Review, Statewide Imports) and one Course Workspace (Overview, Scorecard, Map)
  replace dashboard, database, review list, mapping center, duplicates, imports and activity as separate screens. What an administrator could do before is still
  there, where it is needed: history on the course, checks and service state behind the menu.
- **New:** courses started from OpenStreetMap or by hand, unpublished until ready; Auto-generate (one hole or all, never over a person's work); rough and course
  outline tools; PDF scorecards; drafts of unfinished scorecards.
- **Proof.** `ux/course_builder_app_test.mjs`: the seven workflows of the request at 1280, 768 and 390 wide, with pictures in `docs/review/p16/builder/`.
  `worker/course_builder_test.mjs`: the server half. Twenty older admin tests were moved to the new screens with their checks kept.
- **Wisconsin:** survey, ten courses taken through the real app on a private copy, 19 clubs' scorecards, OpenGolfAPI compared: `docs/review/p16/wisconsin/`.
- An OpenStreetMap relation with a whole outer ring and one that never came is unfinished, never complete (`7a80cdd`).
- Open: which Wisconsin courses GS2 already has (the live survey says); six more scorecards for a batch of 25; recognizing holes from satellite pictures: not
  started, no licensed imagery for it; a real iPhone.
