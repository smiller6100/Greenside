# WS-CID: stable course/layout identity for saved maps, and course intelligence consent hardening

Status: committed in worktree 3bd7a6f (worktree `agent-a35e707cc87ffe341`, base `claude/cool-gates-flb7v7` @ effa842;
this status line was added in the docs commit on top); not merged/deployed. Nothing here is owner accepted. Storage changes are additive. No new
DO classes, no migrations, no paid services. No visible UI changes. The only new staff-facing text is the course
QA map-source line, which now says why an earlier map was not assigned.

## Part 1: immutable course/layout identity for map keys

### Reviewer finding (confirmed)
WS-G keyed saved hole maps as `lat,lng|<scope>`, where scope is the normalized course name truncated to 48
characters. A name is not an identity:
- Two catalog courses with the same name at one facility produced the same key.
- A rename changed the key.
- Two long names that share their first 48 normalized characters collided.
- Names that differ only in punctuation collided.

The test `cid_map_identity_routes_test` ("control") reproduces the long-name collision on the WS-G path.

### Change
New `src/lib/courseMapIdentity.ts` (pure; shared by the worker, the CourseCatalog DO and the client).

| Layout | Key |
|---|---|
| Course's own numbering (18, front 9, back 9, a 9-hole course) | `cid:<catalogId>` |
| Composed nines at a 27/36-hole facility, in play order | `cid:<catalogId>/n:<nine>+<nine>` |

Red+White, Red+Blue and White+Red are separate maps, because the holes are numbered in play order. The key
contains no coordinate and no name, so a rename or re-geocode doesn't change it.

**Where the identity comes from:**
- Rounds already store `courseId` / `courseLayout` / `nines` from the shared CoursePicker.
- Cup snapshots store `catalogCourseId` / `layout` / `nines`.
- `useHoleGeometry` sends them to `/api/holemap` and `/api/savehole`. Round.tsx and Cup.tsx each got a one-line
  edit labelled `WS-CID`. Locked snapshots are only read, never changed.

**Validation (worker `mapIdentFor` → catalog `/courseident`).** A client-claimed id is used only if:
- the catalog course exists;
- it lies within 5 km of the map coordinate (when both are known);
- for composed nines, the nines are this course's.

Otherwise the request falls back to the WS-G name-scoped key, unchanged.

**Rounds with no catalog id** (created before this change, or typed by name) resolve to an id only when exactly
one catalog course at the facility (within 1.5 km) has that normalized name and the course has no named nines.
Otherwise they keep the WS-G behaviour.

**Migration (read old, write new; legacy rows are never modified).** If an id-keyed map doesn't exist yet, the
catalog DO (`resolveIdMap`) copies one earlier map into it. It tries the WS-G name-scoped row first, then the
coordinate-only row. `idAdoptable` refuses the copy in these cases:
- The map is stamped for another course id.
- The map was already copied into another id key.
- Composed nines, unless the map is stamped with exactly those nines.
- A nines map offered to a whole-course key.
- More holes than the layout can use.
- A name-scoped map when another catalog course at the facility has the same normalized name (ambiguous).
- An unidentified coordinate map at a multi-course facility.
- A coordinate map whose hand-mapped name or OSM boundary name fits another course there.

Admin course QA reads without copying, and its map-source line states the refusal reason.

**Admin escape hatch.** `POST /api/admin/courses/claimmap` (admin key) explicitly assigns an earlier name-keyed or
coordinate-keyed map to a course id. It copies only, and refuses if the id already has a map, if the source is
stamped for another course, or if the source was already assigned elsewhere.

**Verified-map protection:**
- A copied map keeps its `verified` flag, so the existing savemap precedence still protects it.
- Copies use `INSERT OR IGNORE`.
- Crowd `savehole` never clears `verified`.
- `claimmap` never overwrites.

**Writers:** savemap, savehole, setteeassoc, holeMapPersist, admin coursemap, and the OSM re-bank in
`/api/holemap` all write the id key when there is an identity. Maps written under an id are stamped `cid` /
`layout`.

**Client offline cache:**
- Key: `gs:holemap:cid:<id>[/n:..]:<holes>`.
- Fallback reads of the WS-G and coordinate entries only when the cached map is not stamped for another id /
  nines. An unstamped entry is never used for composed nines.
- Old entries are not rewritten.

**Admin tee confirmation** (WS-G `teeassoc`) now lands on the course's id key, because course QA knows the catalog
id. Golfers reach it through their round's `courseId`, or through name resolution for rounds without an id.

**Legends hole 8 is still not resolved.** It needs an admin to confirm the White tee box on the real map. The
screenshots below use the synthetic "Fixture Legends" fixture and only show that a confirmation stored under the
id key still reaches the golfer ("From White tee", center ≈345).

**Scorecard recognition** was not extended. The import flow already carries the confirmed catalog course id into
the round. Uncertain OCR associations still require the golfer to confirm.

### Tests
- `worker/cid_map_identity_test.mjs` (pure), **44/0**:
  - keys for each layout, and composed nines in play order;
  - rename invariance;
  - long-name and punctuation collisions (control vs id);
  - each adoption rule;
  - offline-cache fit.
- `worker/cid_map_identity_routes_test.mjs` (real worker and DOs), **52/0**:
  1. Identically named layouts at one facility: the ambiguous name-keyed map is not given to either; each layout
     maps and reads only its own holes; the earlier row is unchanged; the admin claim works once and never
     overwrites.
  2. Rename: the same id map is served under the new name, and contributions continue into it.
  3. Long names and normalized-name collisions, with a control showing the WS-G defect.
  4. 27-hole facility: Red+White, Red+Blue and White+Red are kept apart; an unknown nine is refused (WS-G
     fallback); an unstamped earlier map is not given to a nines layout.
  5. Unidentified legacy maps: adopted when the course is alone at the coordinate (source row untouched); refused
     at a two-course facility (QA explains why, read-only); a hand-mapped map named for one course goes only to
     that course; old clients are unchanged.
  6. Verified maps: copied as verified; OSM and higher-confidence unverified saves are refused; crowd saves don't
     unverify; claim can't replace.
  7. Client-claimed ids are validated (far or unknown ids fall back; nothing is written under them).
  8. The round stores its id, and the hole view banks under it.
  9. Name-only rounds resolve when unambiguous, never for a shared name, never for multi-nine courses.

**Corrected existing assertions** (they asserted the defective name-as-identity behaviour):
- `worker/p3b_map_keys_routes_test.mjs`, three assertions: the admin confirmation is stored on `cid:<id>`, not
  `lat,lng|fixturelegends`. The golfer request and the refresh use the course id.
- `worker/p3_catalog_routes_test.mjs`, one setup step: the crowd hole-8 placement was sent with no course, and
  course QA attributed that unidentified map to "Fixture Hills" although "Fixture Hills North" shares the
  coordinate. That is a guess at a multi-course facility. The placement is now sent with the catalog id, as the
  current client sends it.

## Part 2: course intelligence consent hardening

### Design (durable withdrawal epoch / tombstone, checked on every write path)

**Round (`GolfRound`, `[WS-CID consent]` next to the `[F2/WS-F pace-attach]` paths) and Cup (`CupEvent`):**
- `paceWd = { epoch, at, pending }`.
- A withdrawal (host or commissioner stops sharing, staff detach, or moving to another club) runs on the
  progression lock:
  1. The epoch bump and the attachment delete are submitted as one atomic batch.
  2. Every `prog:` / `cprog:` key is deleted.
  3. `pending` is cleared.
- **Every stamp write re-checks consent under the same lock:**
  - Score-time stamps need the attachment present, an epoch equal to the one captured when the operation started,
    and no pending purge.
  - GPS arrival stamps need location sharing still on, at the generation the fix was sent under.
  - Cup stamps follow the same rule; `cupProg` now runs on a lock (it used to be an unlocked get then put).
- **Interrupted purge.** `pending: true` survives a crash. The next withdrawal retry, re-attach, detach or
  progress read completes it. Every step is idempotent.

**Club (`Organization`):**
- `paceWd[code] = { epoch, at, pending, type }` plus an org-wide `paceWdEpoch`.
- The tombstone and the link removal are written in one atomic `put`, followed by the existing purge (now
  step-wise and idempotent), then `pending` is cleared.
- **Write paths that refuse a tombstoned code:**
  - ranger contact (410 `withdrawn`);
  - sighting (410 `withdrawn`);
  - tracking-number assignment, where stale keys are dropped. Without this, a board or TV refresh that read the
    round before the withdrawal recreated `CODE:group` registry entries.
- **Completing interrupted purges:**
  - `/get` (board and reports) and `/tv-key-check` finish pending purges first.
  - Staff `pace-links` retries still report `removed` after the link is gone, so the Worker re-sends the detach.
  - `pace-link-add` (a new explicit share) finishes a pending purge and then lifts the tombstone.

**Worker:**
- **In-flight re-check:** board, public TV and reports capture `paceWdEpoch` when they start. Right before
  responding they ask `/pace-wd-since` and drop every round withdrawn since. If the re-check itself fails,
  shared rounds are dropped (fail closed).
- **Self-heal:** if a round or Cup reports that it is no longer shared with this club while the club still lists
  it (for example, the club-side step was interrupted), the club-side withdrawal is completed in the background.

**Estimates and public payloads:** unchanged from WS-F. The TV row shape is asserted unchanged during withdrawal
bursts, and reports never call score timing "measured".

**Test seams (TEST_MODE only, inert otherwise; the last test checks this):**
- the round's `__test_purge_crash` / `__test_stale_stamp` WebSocket messages;
- the Cup's `/__test_purge_crash` / `/__test_stale_stamp` (DO-internal hostname);
- the org `x-test-crash-after` header;
- the Worker `x-test-midflight-withdraw` header.

New pure helpers: `src/lib/paceConsent.ts` (`pruneTombs`, `consentedKeys`, `withdrawnSince`).

### Failure-injection evidence: `worker/cid_consent_routes_test.mjs` (full worker), **70/0**

1. **Round purge crashes after one of two stamp records:**
   - The round is already off the board.
   - The next read completes the purge.
   - The club side is self-healed (mark, sighting, numbers and audit de-identified).
   - Two retries are idempotent.
2. **Club purge crashes after two of four steps:**
   - While pending: sightings and contacts are refused, and a stale tracking-number assignment is dropped.
   - The next board read completes the purge.
   - The host's retry finishes the round side.
   - The withdrawn number is not reused.
   - Staff removal crashing mid-purge: the retry still reports `removed` and detaches the round.
3. **Three bursts with the withdrawal in the middle:** 8 sightings or contacts, 8 board reads, 8 TV reads and 8
   scores each. Afterwards there is no mark, sighting, tracking number or stamp, and no audit row names the
   round. Later observations are refused. The TV payload stays minimal.
4. **Stale operations:**
   - A score-time stamp captured at the old epoch is dropped, including after the round is shared again; fresh
     scores in the new period are stamped.
   - A GPS stamp under a withdrawn sharing generation is dropped, including after sharing restarts; a stamp under
     the current generation is recorded.
   - Cup: a crash mid-purge is completed on the next read; the retry succeeds; a stale Cup stamp is dropped
     before and after re-sharing.
5. **In-flight requests:** a withdrawal that lands mid-read is honoured in the same response for the board (no
   number assigned), the public TV and reports.

**Mutation check:** with the in-lock guard, the tracking-number filter and the in-flight re-check disabled, 9 of
these assertions fail. The guards are what make them pass.

`worker/cid_consent_test.mjs` (pure tombstone helpers): **8/0**.

## Results (this worktree)

**Full suite (`bash run_all_tests.sh`):**

| Run | Result |
|---|---|
| Final | **3929 passed, 0 failed, 105 suites green** (baseline 3755 / 101; four new WS-CID suites) |
| First run, before the `p3_catalog_routes` correction | 3923 / 3 |
| Intermediate run | 3928 / 1 |

The intermediate failure was the `b1_dclosure` suite, which then passed 34/0 three times standalone and in the
final full run. It is a load-related flake in a scoring suite this workstream did not touch.

**Running-app gates (0 failed each):**

| Gate | Result |
|---|---|
| p3_course | 43/0 (`P3_PORT` override added; port 8963 was held by another agent) |
| p3b_course_geometry | 39/0 |
| rshared3_coursepicker | 86/0 |
| b8_import_course | 28/0 |
| p5_pace | 105/0 (`P5_PORT` override added) |
| hole_parity | **2099/0** |

About hole_parity:
- The first run, on a loaded machine, gave 2095/4. All four failures were "WS-A2 fill cup fourball 320x568"
  hit-target samples.
- The re-run gave 2099/0.
- A baseline effa842 run at the same time also flaked (3 different WS-A2 fill failures).
- `/api/holemap` is mocked in that test, so the map-identity change cannot affect it.

## Screenshots
No UI changed. Evidence captured from the running app:
- `fixture_hole8_confirmed_idkey_390.png` / `_1280.png`: the synthetic fixture. An admin tee confirmation now
  stored on the course's id key still reaches the golfer ("From White tee").
- `pace_ranger_after_consent_hardening_1280.png`: the ranger list (unchanged UI) after the consent changes.

## Limitations
1. **Ambiguous earlier maps are hidden, not guessed.** An earlier map is withheld from every course whose
   attribution is ambiguous: identically named catalog rows at one facility, or an unidentified coordinate map at
   a multi-course facility. Duplicate catalog rows for the same physical course (for example, `where` spelled two
   ways) count as ambiguous too. Those courses show no saved map, and fall back to live OSM or crowd mapping,
   until an admin uses `claimmap`. There is no admin UI button yet; it is an API route.
2. **Live OSM can't tell layouts apart.** It parses by coordinate and name, so identically named layouts, or nine
   combinations, can bank the same OSM-derived geometry under each id. Those copies are low-confidence `osm` rows
   that crowd or admin mapping overrides.
3. **Composed nines have no shared map.** Each combination is mapped separately; there is no shared per-nine
   geometry.
4. **Old clients** (no course id or name) keep reading and writing the coordinate and name-scoped keys. They don't
   see maps or tee confirmations written only under id keys.
5. **Some interleavings are simulated.** Production DO input gates already serialize most of them; the tests use
   TEST_MODE seams to inject them deterministically (stale epoch, mid-read withdrawal, crash after N steps).
6. **A board response can still lag a withdrawal very slightly.** One that lands after the final re-check but
   before the response is sent can still show the round once. The window is a single DO round trip, and the
   tracking-number guard and the purge still apply.
7. **Real-world acceptance is outstanding:** Legends hole 8 tee confirmation, and real scorecard photos.
