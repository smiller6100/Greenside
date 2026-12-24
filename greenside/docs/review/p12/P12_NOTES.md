# Package 12 notes (root causes, evidence, decisions)

Scope: the owner / ChatGPT memo "GS2 Package 12 — Course Intelligence, Administration, Product Experience, and Business Readiness" (production 20f054f, dev baseline 1e16b47). Priority order: P0 geometry association, security, full-screen admin; P1 sandbox course, history editing, course architecture; P2 the rest.

## §2 Greywalls — root cause (observed, with evidence)
- **Owner report:** Marquette Golf Club — Greywalls. The card looked right, but hole 7 (par 4, 347, SI 5) showed about 129 yds and hole 13 (par 5, 514, SI 4) about 316 yds.
- **Evidence:** OSM data fetched 2026-12-23 from api.openstreetmap.org and kept as `worker/fixtures/osm/marquette_gc.json`.
  - The facility has TWO mapped 18-hole courses, with boundaries named "Marquette Golf Club" (the northern 18, Heritage) and "Marquette Golf Club Greywalls" (the southern 18).
  - Northern hole 7 is a 132-yd par 3 and hole 13 a 318-yd par 4. These are the owner's two numbers.
  - Southern hole 7 is tagged par 4 / handicap 5 and hole 13 par 5 / handicap 4. These are the owner's card rows.
- **So:** the scorecard was right. The MAP was the other course's.
- **Why:**
  1. The catalog coordinate for "Marquette Gc — Greywalls" is the shared clubhouse (46.5337, -87.4239). It lies inside the Heritage boundary, about 1 km from Greywalls' first tee.
  2. `parseHoleMap` only considered courses containing the point or within 400 m, so Greywalls was not a candidate at all.
  3. The name match was a yes/no test. "Marquette Golf Club" is a token SUBSET of "Marquette Gc — Greywalls", so the Heritage boundary also "matched" and nothing preferred the exact name.
  4. Nothing compared the chosen geometry with the scorecard, so the wrong 18 was saved and reused, and cached on the phone.
- **Not the cause:** scorecard ingestion, hole indexing, orientation, the tee/green choice within a hole, or OSM ref tags. Both courses carry correct refs 1-18.

## §2 Fix
- **`src/lib/holeAssoc.ts`:** a pure engine shared by the worker and the client.
  - `measureHole`: geodesic tee->green, centerline (dogleg-aware) distance, every mapped tee box, bearing.
  - `holeFit`: one mapped hole against one card hole. It uses the card's whole tee range, a wider band when the card has one yardage, and par plausibility. An OSM par tag is weak evidence only.
  - `assocReport`: the whole course, one-to-one. It reports duplicates and missing holes, compares the stored numbering with the best assignment (Hungarian), and classifies the result as shift, reverse, swap or permutation. Status is ok / review / mismatch / unknown.
- **Course choice:** a graded name match (exact beats subset). With a card, a candidate whose holes can be that card beats one that cannot. A course is a candidate by name or card fit even when far from the catalog point.
- **A map that cannot be this card is never banked.** A saved automatic map that fails is not reused; it is re-derived with the card and replaced. A verified or hand-drawn map is never replaced.
- **When no reliable geometry exists,** the response carries `guidance: "withheld"`. The app keeps scoring and hides distances. The phone re-validates its own cached copy before showing it.
- **Edge cache key** bumped (v17) and includes the card signature.
- **Not validated yet:** layouts made of nines (27-hole selections). They report no verdict rather than "ok".

## §2 Evidence and its limits
- `worker/p12_assoc_test.mjs` 38/0; `ux/p12_greywalls_app_test.mjs` 13/0 (running app; screenshots `greywalls_hole7_after_390.png`, `greywalls_withheld_390.png`).
- Before/after on the engine:

  | Hole | Card | Before (Heritage geometry) | After (Greywalls geometry) |
  |---|---|---|---|
  | 7 | par 4, 347 (owner's tee) | 132 yds: fails | 489 yds centerline |
  | 13 | par 5, 514 | 318 yds: fails | 550 yds |

- **Brandybrook:** the OFFICIAL card (all tees) against its OSM map is ok, with 0 failing holes.
- **Greywalls card is not official.** The Greywalls card in the tests is the owner's two rows plus par. The club's site is not reachable from this environment. The tests prove course CHOICE, not a verified Greywalls scorecard.
- **Production:** the wrong saved map for Greywalls is replaced automatically the first time a golfer opens the course after this is deployed. No manual production correction is needed for the map.

## Found on the way
- The casual hole header showed "0 yds" when the card has no yardage for the hole. Fixed: the yardage is omitted.

## §2 Security hardening (found in self-review)
- A scorecard sent by the client is used only to judge the map **for that client** (withhold unreliable distances).
- Only the **catalog's** scorecard may steer which OSM course is chosen, discard a saved map, or decide what is banked for everyone. A crafted card can no longer poison the shared map.

## §3 Course Data Admin — what replaced the popup
- **Root cause of the owner's screenshots:** the admin lived in a phone-width bottom sheet. Each row was a flex line of name + four buttons, so names wrapped a word per line and the buttons overlapped.
- **Now:** its own full-screen workspace at `#/admin` (`src/screens/CourseDataAdmin.tsx`), not a sheet.
  - Dashboard: counts read from the database, each linking to its filtered list. Provider figures are the last 7 days of real lookups; nothing is estimated.
  - Course database: search plus status filters. Each row is name, town, layout and statuses, with actions beneath the name on a phone.
  - Course page: Scorecard, Map and History tabs. Rename, and Archive / Restore with a reason.
  - Review: maps that disagree with their card, courses with no location, the read-only geometry check, duplicates.
- **Mapping workspace** (`src/components/admin12/MapWorkspace.tsx`): imagery under the vectors, pan / zoom / rotate, whole-course and hole views, OSM courses at the facility judged against the card, tee / green / centerline / outline / fairway / bunker / water editing, measuring tape, undo / redo, renumber and swap with a suggested numbering, card beside map, review then save then verify.
- **Kept from P11:** version check on every save, reason required, evidence required to verify or to change a verified map, audit trail, verified maps never replaced by automation.
- **No Delete in the list.** Archive is recoverable: the record, card and maps are kept, and the course leaves golfer search.
- **Removed from the UI, still on the server:** the "check hole-map coverage" tool and hard delete (`/api/admin/coverage`, `/api/admin/courses/delete`). Owner decision whether to retire the endpoints.
- **Separation:** platform Course Data Admin is its own screen under a "Platform" menu heading; every `/api/admin/*` route requires the platform admin key on the server. The key is held in memory only, never stored on the device. Course Management (a club's own events) cannot reach these routes.
- **Imagery:** Esri World Imagery tiles, displayed with attribution and never stored or redistributed. No paid mapping service was added. Unverified by test: tiles are blocked in the headless test browser, so imagery rendering needs a look on a real device.
- **Schema:** three additive columns via in-DO `ALTER TABLE ... ADD COLUMN` (`holemaps.assoc`, `courses.archived`, `courses.archive_note`), plus `courses.sandbox` for §4. No Wrangler migration, no new Durable Object class. Rollback-safe: the previous release ignores columns it does not know.

## §5 Round history edit and delete
- **Root causes.**
  - The eye-slash only set a `hidden` flag on this device. It never reached the account, so the round stayed on other devices and in the cloud.
  - A round deleted on one device lingered on any other device that already held it: the server refused that device's upload, but nothing told the device to drop its copy.
  - Ending a round a second time (after reopening it to fix a score) overwrote its finish time, which moved its date.
- **Now.**
  - Pencil = Edit, trash = Delete, on each row and in the review. Delete asks first, worded per case: delete an own round, discard an unfinished one, remove a shared or competition round from my history only.
  - Delete uses the account's server tombstone. Ordinary uploads of a deleted round are refused, other devices drop their copy on the next sync, and Home stops offering a discarded round.
  - Recoverable for 30 days from "Recently deleted" on any device. Restore is the only way back.
  - Edit, entered or scanned round: reopens in its own review screen with scores, putts, fairways, date, course and tee prefilled, and saves as the same round.
  - Edit, round played in GS2: the date is corrected in History; scores, putts and fairways are corrected on the round's own live card, so every player sees it. Stats and the handicap estimate read the same list, so they recalculate at once.
- **Limit:** changing the course or tee of a round that was played live in GS2 is not offered yet (the live round owns its card). Entered and scanned rounds can change both.
- **Competition rounds:** no personal edit. Removing one affects my history only; the competition's official results are untouched.
- Evidence: `ux/p12_history_app_test.mjs` 43/0, two devices on one account.

## §4 GS2 Test Golf Club
- The existing sandbox organization (`gss-test-club`, internal id unchanged) now displays as **GS2 Test Golf Club**.
- It has a generated course (`worker/sandboxCourse.ts`): 18 holes, par 72, Blue / White / Red tees with rating and slope, and a full hole map. Par 4s and 5s are doglegs built to the White yardage, so map and card agree by construction. Nothing is copied from a real course, and it is labeled a test course wherever it appears.
- **Who finds it:** a platform owner or test-club staff, by searching "GS2 Test". The server decides from the signed-in account. It never appears in anyone else's search, in Nearby, or in card identification.
- **Isolation is server-side.** An everyday round on it is created with `env=test` whatever the client sends. The existing sandbox rules then apply: its record goes to the separate test namespace, and stats, handicap estimate, History, course popularity and Live Course never read it. A production competition on it is refused.
- **Simulated position:** a labeled strip on the play screen of a test round only (Off / Tee / Mid-hole / Green). It feeds the hole view and is never broadcast.
- **Reset:** platform owner only, reason required, audited in the map audit trail. It restores the course card and map; it does not touch rounds or events. The existing "Clear event list" reset is unchanged.
- **Limit:** test rounds are deliberately absent from History, so History edit / delete is exercised with ordinary rounds, not test rounds.
- Evidence: `worker/p12_sandbox_test.mjs` 36/0, `ux/p12_sandbox_app_test.mjs` 11/0.
