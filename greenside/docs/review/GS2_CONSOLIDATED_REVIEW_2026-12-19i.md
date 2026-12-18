# GS2 — Consolidated Review 9 (GS2 Review Package 9)

Responds to "GS2 — Package 9 — Premium Product Experience, Functional Completion and Integrity" (independent
reviewer, relayed by the owner), including the mandatory Addendum A1–A7 (course par, scorecard-first data, popup
dismissal). That directive authorizes development only. **It does not authorize a production deploy or a production
flag change, and none was made for Package 9.**

**Status: Package 9 is NOT DEPLOYED.** Production is `stage-a-live-course` `2ae0589` (= Package 8 dev `4c44a4e`).
Package 9 is merged on the development branch only. `STORE_JOURNAL` and `CUP_HISTORY` stay off in production.

Seven-state register used throughout (same form as `docs/GS2_PROGRESS_REGISTER.md`): **Des** designed · **Imp**
implemented · **FV** functionally verified (automated, including running-app gates and screenshots) · **IV**
integration verified (real worker under miniflare plus the running app; `◐` = not yet on the owner's device) · **IR**
independently reviewed (ChatGPT) · **Dep** deployed to production · **PA** physically accepted by the owner on his own
device. `✓` met, `—` not yet, `◐` partly met, `✗` failed or reopened, `n/a` not applicable. No automated gate ever sets PA.

Charter §11 completion-report map: exact SHA §1 · journeys §5, §6, §15 · screenshots §9 · walkthrough / running-app
evidence §4–§14 · tests §2, §16 · security and failure injection §17 · accessibility §17 · benchmark changes §10 ·
known limitations and deferred scope §22 · explicit release recommendation §23.

---

## 1. Exact SHAs and deployment reconciliation (memo §1, §15)

| | SHA | Notes |
|---|---|---|
| **Production** (`stage-a-live-course`) | `2ae0589` | = Package 8 dev `4c44a4e` (tree identical). Deploy run 50212957332: success. See reconciliation below. |
| Package 9 base (dev at the start of this package) | `0c6ecd5` | = `4c44a4e` plus a docs-only commit recording the Package 8 deploy |
| **Development tip (this package)** | `17fe648` (local, branch `claude/cool-gates-flb7v7`) | last merge (MODAL9); this document and the gate log follow as docs-only commits |
| **Exact remote SHA** | `98809f1` code (pushed; this report and its register are docs-only commits on top). GitHub "Regression (no deploy)" run 50370029413 on 98809f1: **success** | development pushes are regular per memo §15; no deploy |
| Production rollback target | `2ae0589` (then `921e9b8`) | see §19; both reopen security fixes made in Package 9 |

**Reconciliation.** The reviewer's memo states that Package 8 was not deployed and that production is `921e9b8`. That
was true when the memo was written. **After** the memo, the owner said "Deploy so I can see and wait for next
instructions", and Package 8 went live as `stage-a-live-course` `2ae0589` (= dev `4c44a4e`), Deploy run 50212957332,
success. Package 9 was then built on `0c6ecd5` (= `4c44a4e` + docs). Package 9 itself is not deployed.

**Production configuration.** `STORE_JOURNAL` and `CUP_HISTORY` stay off; no workflow sets either. `GET
/api/admin/store-status` still needs the admin key. **Outstanding owner step (later, through a secure workflow; the key
is never pasted into a message):** confirm `{"mode":"legacy", ..., "safeToRollback":true}` on production and that
`STORE_JOURNAL` and `CUP_HISTORY` are absent in the Cloudflare dashboard.

### Merge order on dev after `0c6ecd5` (first parent)

| SHA | Workstream | Memo items |
|---|---|---|
| `64aaa1f` | DESK8 gate flake root cause (History focus race, 2/6 failures → 0/6; raw failing outputs kept) | §1, §14 |
| `d0822d1` | CTX9 (P0): separate ownership, staff authority and golfer participation; account-bound staff grants; safe migration | §5, §15A |
| `cb5dbc7` | LGSCHED9: schedule generation, event series, makeup / advance play, locked per-event rules, points editor, season setup redesign | §7, §8, §10, §11 |
| `60164ea` | CUP9: Ryder Cup allowlists, versioned WHS strokes, full-credit contribution, concessions and stopped matches; clubhouse socket; private-tournament intelligence | §13 |
| `43a56db` | PAR9 (P0): scorecard-first course data, trust validator, competition snapshot gate, audited Cup course correction, catalog audit | A1–A4, A7 |
| `0e3d992` | LOAD9: faster first usable hole-map frame, map kept across Leaderboard / Play, 4404 socket close, durable-push skip, parallel CM init, branded `GsLoading` | §4, §13 |
| `1178e18` | LGDASH9: league Overview dashboard, server-authorized Start / Resume My Round | §6 |
| `4526598` | STATS9: fairway direction never lost, `endedAt` survives sync, honest complete vs partial round figures, Stats redesign | §12 |
| `de52d97` | GAMES9: 38-game typed catalog (30 playable), searchable format picker, `scoreGame` API, league id mapping | §9, §10 |
| `27f32c6` | DESIGN9: Coastal (light) / Apex (dark) design system app-wide, system-follow and low power, migrated appearance values, recoloured marks and icons, colour-blind-safe charts | §2, §3 |
| `17fe648` | MODAL9 (P0): shared Sheet / Dialog with mandatory 44 px X, Escape / Back / focus restore, no action on close; Invite your group fixed; native `prompt` / `confirm` replaced; static and running-app dismissal gates | A5, A6 |

All work: no new Durable Object classes, no Wrangler migrations, no renamed storage keys, no paid services, no new
recurring cost. New storage keys are additive (listed per workstream). Tournaments stay test-environment gated.
Aerial mapping, ML, LiDAR and bulk OSM extraction were not started.

---

## 2. Final-tip regression (memo §15) — exact logs

**Full suite on the final tip:** **7,992 passed, 0 failed, 164 suites green** on `c137b85` (exact log `docs/review/p9_final/full_suite_c137b85.log`). The only later code change, `98809f1`, is test-only (stage_a runtime waits instead of fixed sleeps).

**Running-app gates, premium gate and accessibility on the final tip:** **75 running-app gates on `c137b85`: 11,207 checks, 0 failed** (raw `docs/review/p9_final/gates_c137b85.txt`; the run was split by a container restart and resumed, skipping gates already recorded) — `premium_audit --gate` 2,130 passed / 0 failed (426 states; grouped findings P0 0 · P1 1 · P2 88); `a2f_a11y` 118 passed / 0 failed, 0 material violations.

Growth during the package (each workstream's own last merged-tree run; superseded by the final-tip numbers above):
6,528 passed / 150 suites at the base → 7,992 passed / 0 failed / 164 suites on the MODAL9 merged tree (dev `27f32c6`
+ MODAL9). Premium gate on that tree: 2,130 passed / 0 failed, grouped findings **P0 0 · P1 1 · P2 86** (426 states,
6 appearance / width combinations; Package 8 ended at P1 19 on 5 combinations). `a2f_a11y`: 118 passed / 0 failed,
0 material violations.

New suites registered in `run_all_tests.sh` this package:

| Suite | Checks (last workstream run) | Workstream |
|---|---|---|
| `worker/ctx9_test.mjs` (pure matrix + real backend; mutation check) | 73 | CTX9 |
| `worker/lgsched9_core_test.mjs` (pure) | 84 | LGSCHED9 |
| `worker/lgsched9_league_test.mjs` (real worker + League / GolfRound DOs) | 45 | LGSCHED9 |
| `worker/cup9_test.mjs` (pure + worker + raw wire) | 47 | CUP9 |
| `worker/cup9_tv_test.mjs` (failure injection) | 31 | CUP9 |
| `worker/cup9_intel_test.mjs` | 20 | CUP9 |
| `worker/cup9_intel_eval_test.mjs` (1,125 labelled pairs) | 9 | CUP9 |
| `worker/par9_scorecard_test.mjs` (validator + 17 production cards) | 68 | PAR9 |
| `worker/par9_routes_test.mjs` (pre-PAR9 storage → PAR9; + P9-INTEG allowlist check) | 26+ | PAR9 / integration |
| `worker/load9_unit_test.mjs` | 44 | LOAD9 |
| `worker/lgdash9_start_test.mjs` | 87 | LGDASH9 |
| `worker/stats9_test.mjs` | 49 | STATS9 |
| `worker/games9_test.mjs` (hand-computed fixtures) | 210 | GAMES9 |
| `worker/modal9_static_test.mjs` (permanent dismissal gate) | 654 | MODAL9 |

New running-app gates (Playwright on the real worker and built SPA): `ux/ctx9_app_test` 55, `ux/lgsched9_app_test` 59,
`ux/cup9_app_test` 113, `ux/par9_app_test` 48, `ux/load9_app_test` 67, `ux/load9_shots` 38, `ux/lgdash9_app_test` 49,
`ux/stats9_app_test` 64, `ux/games9_app_test` 75, `ux/design9_appearance_test` 87, `ux/modal9_app_test` 102, plus the
rewritten token contrast gate `ux/gs2_contrast_audit` 126 (42 pairs × 3 modes, chart palette included). Each 0 failed
on its workstream's final merged build; final-tip results are in §2.

---

## 3. Integration findings and cross-workstream defects

These were caught when the branches were combined, not by any single workstream.

1. **PAR9 × CUP9 — the par fix would not have reached golfers.** CUP9's new `CUP_PUBLIC` allowlist rebuilds every
   non-staff Cup payload. PAR9 stores the audited course correction as an overlay (`state.courseCorrections`), which
   the allowlist silently dropped. The commissioner would have seen par 3 and **every player and visitor would still
   have seen par 5** on the owner's hole 9. Fixed in merge `43a56db`: `courseCorrections` is allowlisted (id, time,
   reason, evidence, snapshot id, hole / field / from / to) with **no corrector id and no impact analysis**. New check
   `[P9-INTEG]` in `worker/par9_routes_test.mjs`: visitors and players get par 3 without `by` or `impact`.
2. **LGSCHED9 × CTX9 — `Leagues.tsx` imports** collided (both rewrote the import block). Resolved keeping both.
3. **LOAD9 × LGDASH9 — loading and offline resume.** League open uses the branded `GsLoading`; LGDASH9's offline
   "Resume My Round" (cached start record) is kept in the offline league card.
4. **LOAD9 × STATS9 — account push.** LOAD9 skips a redundant push only when durability is established; STATS9 pushes
   at once on End round so `endedAt` reaches the account. Both kept: End round's immediate push (`pushRoundNow`) is a
   content change, so the durable-push dedupe never suppresses it. MODAL9 later folded it into one shared
   `endRoundAndExit` path (leave sheet and invite sheet's Cancel round).
5. **Stale runner bundles.** Apparent failures of `cup9_intel_eval_test` and `ws_cupstats2_test` on a merged tree came
   from `*_bundle.mjs` files built before the merge. Rebuilding all runner bundles cleared them. Rule kept: rebuild
   every runner bundle after a merge before reading results.
6. **DESK8 flake root cause (memo §1).** See `docs/review/p9_integ/DESK8_FLAKE.md`: six runs under load reproduced the
   Package 8 failure twice, always `1440 History: focus moves to the review heading`. `History.tsx` moves focus in a
   `setTimeout(0)`; the test read `document.activeElement` before it ran. App behaviour correct; the assertion raced
   it. The check now waits up to 2 s and still fails if focus never moves: 2/6 → 0/6. Raw outputs kept
   (`desk8_flake_run1_fail.txt`, `desk8_flake_run4_fail.txt`). **A different one-off desk8 failure** (outing builder
   `.inav-builder` not visible within 12 s under load) was reported by LOAD9 and **not reproduced**; not root-caused.

Defects one workstream found in another's work (fixed):
- **MODAL9 → GAMES9:** the GAMES9 format picker changes bypassed Edit round's unsaved-changes check (closing could
  discard a format change silently). The dirty check now includes picker state; the gate makes a real change and
  asserts that merely opening Edit round is not a change.
- **DESIGN9 → STATS9:** STATS9's score-distribution and trend charts used a red / green pairing. Moved to the
  colour-blind-safe chart palette (Okabe-Ito-derived categorical, blue↔orange ordinal), audited at ≥3:1 in all modes,
  with text labels so colour is never the only cue.
- **MODAL9 → LGDASH9 / STATS9 / GAMES9 / LGSCHED9 / CUP9 / PAR9:** every new sheet those workstreams added was brought
  under the shared `<Sheet>` (several had no Back handling; LGDASH9's window-wide Escape closed every sheet at once).
- **GAMES9 → CUP9:** CUP9's `import ... from "./whs"` broke the `stage_a GPS` suite under node strip-types once GAMES9
  linked GolfRound → games → cup; fixed with an explicit `.ts` extension.

---

### Final-tip verification findings (coordinator)
7. **Ryder Cup queued-score replay race (real defect, fixed `c137b85`).** `cupops_recovery` section M failed 2 of 3 full
   runs on the merged tip, with the machine idle; a diagnostic poll showed the score was never sent. Bisect: PAR9 merge
   0/6, LOAD9 merge 5/6. Root cause: a pre-existing race between the app-level Cup flusher's requeue of an
   upgrade-required op and the open Cup screen's mount-time replay; LOAD9's route preload made the losing order common.
   Fix: requeue raises a same-page event and the open screen replays. Section M 0/8 failures after; full gate 125/0
   twice. Write-up: `docs/review/p9_integ/CUPOPS_REPLAY_RACE.md`.
8. **CI-only `stage_a runtime` failure (test timing, fixed `98809f1`).** GitHub run 50363491381 on `c137b85` failed 4
   checks that read results after fixed 40–90 ms sleeps (also seen in Package 7 run 50163438580). Not reproducible
   locally (18/18 parallel runs pass on the old file); the four failing checks are exactly the fixed-sleep reads. They
   now wait for the condition (up to 3 s) and still fail if it never happens. Same write-up file.

## 4. A — P0 personal vs facility isolation (memo §5) — CTX9, `docs/review/ctx9/`

**Owner's defect reproduced and root-caused.** `facilityComp.keepLeague()` saved staff grants into `gs:leagues` (the
golfer's personal list that renders "My leagues"); `keepCup()` wrote the grant into the private commissioner slot and
an untagged (device-wide, survives sign-out) entry into `gs:cups`; `CupBoard` added every opened Cup to My cups and the
account's cloud list; three tournament paths remembered club events personally. Server side, `League.role()` verified
a presented grant for **its** account, not the presenter's: the grant was effectively a **bearer token** for up to
24 h, for another account or a signed-out device. The Cup socket had the same property.

**Changes.**
- `src/lib/compContext.ts`: one model. Personal lists keep their keys but hold only participation and personally
  organized events. Staff authority lives in `gs:staff9:<accountId>` (account-scoped, removed on logout). Management
  context is explicit and per tab (`sessionStorage`); a grant is presented only inside it and only for the account
  that entered it.
- Server actor binding (`worker/facsec8.ts`, `League.ts`, `CupEvent.ts`): a grant presented by anyone but its own
  account is refused (`staff-account`); grants issued to the CTX9 SPA are marked `bind: 1` and need account proof on
  every use; the Cup socket verifies `staffHello {acctId, acctSecret}` at the UserProfile.
- Golfer context header `x-gs-ctx: golfer` skips the staff lane, so staff who also play see the golfer view.
- **I'm playing too** is an explicit server join (5 taps + typing a code → 1 tap).
- Tournaments hub: one "Club tournaments · N in Course Management" link instead of N per-event fetches.
- Safe, idempotent migration of Package 7/8 phones: grants move to the staff store; entries with a roster position
  stay; staff-only records leave the personal list; private-league secrets and commissioner entries untouched;
  credentials that are a user's only access are never destroyed.

**Authorization and navigation matrix** (pure + real backend, `worker/ctx9_test.mjs` 73/0; with binding disabled 15
assertions fail):

| Who / event | My list | Course Management | Admin, personal context | Admin, CM context |
|---|---|---|---|---|
| Staff, club event, not playing | no | yes | no | yes (own grant, own account) |
| Staff, club event, playing | yes (golfer view) | yes | no | yes |
| Participant, club event | yes | staff only | no | no (even holding a copy of a grant) |
| Golfer organizer, private event | yes | no | yes | no |
| Course staff, golfer's private event | no | no | no | no |
| Another account / signed out holding a stored grant | no | n/a | no | no (server `staff-account`) |
| Demoted or revoked staff | golfer spot kept | per role | no | no (old grant dead) |

Running app (`ux/ctx9_app_test` 55/0): the owner's sequence; My leagues does NOT show the CM league; I'm playing too;
account switch with stale storage; copied grant plus forged management context refused by the server; guest mode; two
tabs on a club Cup with an account switch (setup drops within about 1 s); demotion with the league open; migration of a
seeded Package 7/8 phone; tournaments hub. Corrected assertions that validated the bearer-grant defect:
`facsec8_test`, `coursecomp_test`, `commish_test`, `coursecomp_app_test`, `commish_app_test` (each listed in the notes).

Limitations: a grant issued to the live Package 8 SPA is still honoured on an unproven Cup socket until it expires
(≤ 24 h), never for a different proven account; management context is per tab; legacy untagged private-league entries
stay device-visible; league membership is not synced to the account (pre-existing). Outings needed no change.

---

## 5. B — League dashboard and Start My Round (memo §6) — LGDASH9, `docs/review/lgdash9/`

**Root cause.** `Leagues.tsx` offered read-only standings plus "submit a round you already played". Nothing connected a
scheduled week to a new round; no record tied a started round to a league week, so a second tap or phone created a
second round and the league could not show "in progress".

**Overview (new default tab).** Phone: Overview / Standings / Schedule / Roster; ≥1024 px: Overview / Season / Roster.
Hero week card (course, tees, holes, format, when to play, window) with **one primary action chosen by state**: Start
My Round → Resume My Round → Submit my card → Submitted / Waiting for confirmation / Not accepted (Submit again) /
Removed. Every blocked state names the reason and the fix (not on roster → "Add me to the roster"; other account →
"Switch account"; before / after window; makeup deadline; cancelled; substitute; no course; missing par — never
invented; final; already filed; restart limit). Season strip (position, points, weeks, gap), standings snippet, recent
results, coming up; commissioner tools last.

**Start My Round (server-authorized, `worker/leagueStart.ts`).** check (League DO: identity from member token and
verified account; course / tees / pars / SI from the week's stored card, missing par only from the catalog card;
format from LGSCHED9's `eventRulesOf`; WHS course handicaps) → create (shared `createRound`, per-seat keys minted by the
League DO) → commit (nonce-checked `lgs:<eventId>`). Duplicate prevention (second tap / second phone get the same seat;
409 "starting" during setup), partner seats with their own keys, release ("Start over", refused once filed, blocked from
the 6th start). The round is the ordinary round (Play, hole, GPS, scorecard) plus a league link. `/api/round` strips
client-sent `lgStart` / `seatKeys`.

**Journey evidence** (`worker/lgdash9_start_test` 87/0, `ux/lgdash9_app_test` 49/0): create league → season → week →
invite → join → start (partner, substitute, guest) → seat-key verify → file (official) → standings → History → Stats.
Roles: commissioner, non-playing commissioner, registered golfer, partner, guest, substitute, group scoring. Failure
injection: double tap, second phone, wrong seat key, card without proof (pending → rejected → resubmit), every block,
account switch, offline start / offline resume, partners sheet X / Escape discard.

| Task | Before | After |
|---|---|---|
| League week → round open on hole 1 | about 8 taps plus typing, and knowing the course and tees | **1** (Start My Round); 4 from Home |
| Finished round → filed with the league | 3 plus finding the league | **2** |

Local timing: Overview ready about 0.7 s; start to round about 3.4 s **in the test environment only** (no DNS for name
geocoding); catalog courses never geocode, and the league now remembers coordinates after the first start.

Limitations: a missed week inside its makeup period is started from that week's page, not the Overview hero; no Home
"Today's league round" entry yet; partner cards wait for partner confirmation (existing rule).

---

## 6. B / C — Scheduling, makeup, event rules, points, season setup (memo §7, §8, §10, §11) — LGSCHED9

**Defects and root causes.**
- **Overlapping date controls on the owner's iPhone:** both `<input type=date>` sat in a `1fr 1fr` grid whose minimum
  is the control's intrinsic width; iOS WebKit does not shrink it. Dates are now full-width rows; never side by side.
- Default season dates invalid after September (end before start) → sensible `defaultRange()` plus in-place message.
- Comma-separated finish points → `PointsEditor` (labelled places, add / remove, presets, custom, participation
  points, tie rule, dropped weeks, live example).
- **Editing season defaults re-scored played weeks** → rules lock with an event's first accepted card; `season.save`
  also freezes rules onto any played week without a lock.
- A round could be credited to two weeks → `double_credit` (409) naming the event.

**Architecture: event series, not child rounds.** A recurring competition is one League with a season and a series of
normal events carrying optional playing windows (`src/lib/leagueSchedule.ts`, pure, shared by DO and UI): weekly
Mon–Sun default, every other week with an anchor, monthly by calendar day (29–31 fall on month end including leap
February) or first / second / third / fourth / last weekday, custom dates; partial first / last periods; skips; never
outside the season; DST-proof civil-date arithmetic in the league's zone. Regeneration never overwrites finalized,
carded, locked, closed, hand-made or hand-edited events. Makeup, advance play, approval, maximum advance, makeup
deadline and per-golfer exceptions toggle independently; off-date rounds assigned unambiguously; no cherry-picking;
optional withholding of advance results until the event opens. Per-event game, special-event label and multiplier,
cancel with reason, audited post-lock correction. Unified season points (finish points by place within flight → ties →
multiplier → participation → missed = 0 → drop worst N).

**Season setup:** progressive sections (Season · Schedule · Scoring · Makeup & playing ahead · Flights, handicaps &
subs), preview before confirm ("2 new · 1 moved · 5 kept"), primary action states the effect ("Create · 16 events").
**Taps to create a 16-week season: about 106 → about 4** with defaults.

Evidence: `lgsched9_core_test` 84/0 (DST weeks in America/Toronto, Feb 29 2028, five-Wednesday July 2026, …),
`lgsched9_league_test` 45/0 (preview = apply, idempotent, offline retry with idempotency key, rules lock, double
credit, approval flow with no self-approval, exception needs a reason), `ux/lgsched9_app_test` 59/0 (including
MODAL9's reason-dialog checks).

Limitations: **WebKit could not be run** (Playwright WebKit download blocked by the network policy); iOS checks used
Chromium with the iPhone 13 descriptor — the real iOS date picker and keyboard are owner checks. Late submission of a
round played inside its window is verified at pure level only. Per-event games are the four league engines (net,
gross, Stableford, match); catalog games beyond those join leagues in Phase 2.

---

## 7. C — Game catalog and format picker (memo §9) — GAMES9, `docs/review/games9/GAME_CATALOG.md`

38 typed definitions; a game is offered only when **all six pillars** exist in that context (engine, input,
handicap, results, UX, tests) — `isPlayable(def, ctx)` is the same boolean the picker uses. Points only; no wagering.

| | Count |
|---|---|
| Games registered | 38 |
| Playable in at least one context | 30 |
| Playable in an everyday round (searchable picker) | 25 |
| Registered but not playable (pillar missing; never offered) | 8 |

**Game catalog matrix (summary; full register in `GAME_CATALOG.md`):**

| Family | Playable (contexts) | Not playable yet (missing pillar) |
|---|---|---|
| Individual | Net stroke (everyday, league, tournament, outing); Gross stroke (same); Stableford (everyday, league); Modified Stableford, Quota, Chicago, Par / Bogey, Maximum Score (everyday) | — |
| Match | Singles and Four-ball (everyday, league, tournament, cup); Foursomes (tournament, cup); Nassau, Round robin, Nine Points, 6-6-6 (everyday) | — |
| Team | 2- and 4-person scramble (tournament, outing); Better ball (everyday, tournament); Best 1 / 2 of 4 (everyday, outing); Best 3 of 4, Irish four-ball (everyday); Team aggregate (everyday, tournament) | 3-person scramble (no Appendix C figure); Texas scramble, Shamble, Alternate shot (stroke), Greensomes, Chapman (team-ball / drive-count input, engine) |
| Social / side | Skins gross (everyday, tournament); Skins net (everyday, tournament, outing); Wolf, Vegas, Bingo Bango Bongo (everyday); Closest to the pin, Longest drive (outing) | Longest putt (putt-length input), Mystery hole (draw mechanism) |
| Ryder Cup | Cup formats kept as they are | — |

UI: setup row `Net` `Gross` `More formats` (one picker, family filter, search, one tap picks), rules and handicap
allowance with an honest badge ("WHS recommended", "GS2 everyday default", "GS2 custom (not in Appendix C)", "Custom ·
WHS N%"), side games row; leaderboard tab per catalog board. Extra input only when the game needs it. Old SPAs keep a
Net / Gross tab; legacy-only games are preserved as "(classic)".

Evidence: `games9_test` 210/0 hand-computed fixtures (9-hole, plus handicaps, ties / card-off, config cleaning);
`ux/games9_app_test` 75/0 (forged `gameId`, unplayable side game and junk settings refused or cleaned server-side; wrong
admin token changes nothing; picker / settings dismissal). Taps: Quota, Nassau, match play, Vegas, best N of 4 — not
available → 2.

Limitations: **six Appendix C figures unconfirmed** (usga.org returned 403 through the proxy): 95% for Stableford /
Par-Bogey / Maximum Score; 75%, 85%, 100% for best 1 / 2 / 3 of 4; 60/40 for greensomes; 60/40 for Chapman (Irish
four-ball applies 85%, also unconfirmed). League event config and outing scoring assignment still use their own
controls (Phase 2; API ready). Net and Gross can no longer both be chosen at creation. The pre-existing stakes /
settle-up UI is untouched and conflicts with "points-based only" (decision §18).

---

## 8. D — Coastal / Apex design system (memo §2, §3) — DESIGN9, `docs/review/design9/`

- **Appearance model:** stored `gs:appearance` (key unchanged) = `coastal` | `apex` | `system` | `lowpower`; Normal =
  Coastal is the default; Match system follows `prefers-color-scheme` live; Low power is a variant of Apex (true black,
  flat, no blur / shadow / animation), appearance only — GPS and scoring untouched. Forward migration on read:
  `signature`→`coastal`, `daylight`→`coastal`, `battery`→`lowpower`. Boot splash reads the stored choice before first
  paint; `theme-color` follows the resolved appearance.
- **Tokens:** owner palettes mapped onto the existing semantic token names, so every screen re-skinned without touching
  other workstreams' markup; type scale, spacing, radii, `--tap: 44px`, success / warn / error, sheet, segmented, nav,
  skeleton and chart tokens. Remaining literal greens hue-shifted (semantic under-par green kept); gold retired from
  labels and buttons.
- **One component language:** flat 50 px primary button; one segmented-control style across 14 previously divergent
  controls; one field-label style; sheet classes for MODAL9's shared `<Sheet>`; navy / cobalt navigation; one "mine"
  row tint.
- **Brand:** palette-matched wordmarks and G-mark, favicon by scheme, PWA icons on a navy tile, manifest #142640,
  service worker `VERSION` → `gss-gs2-v3` (cache scope `gss-` unchanged) so installed PWAs pick up the new shell.
- **Charts:** colour-blind-safe palette (§3).

Evidence: `ux/design9_appearance_test` 87/0 (9 stored-value cases including legacy and garbage, live system flip,
legacy attribute normalization, hole view and Full Card at 390 / 320 / 1280); `ux/gs2_contrast_audit` 126/0;
`gs2_rendered_contrast` 21 components, 0 below target. Real defects the gates caught and fixed: several Apex / Coastal
contrast failures (CM helper on cobalt 3.20:1, History badge 3.10, "mine" rows on navy tint 3.2–3.85, "You" tag 2.85,
sync pill 3.05, handicap dots 4.17, avatar disc measured against an invisible pseudo-element). Premium P1 19 → 1 (the
remaining P1 is the pre-existing `profile_privacy` "Friends" inline link, 43×17). The hole view layout (OWNER-3/4/5)
was re-verified unchanged (`owner5_hole` 1578/0, `hole_parity` 2099/0).

Limitations: iOS standalone status-bar style is static (dark text over Apex until the OS repaints from theme-color);
not verified on a device. Per-screen CSS split assessed and deferred (main CSS 80.4 kB gzip after all merges). Wordmark
recolouring is generated, not designer-exported. `CLAUDE.md` still describes Signature / Daylight / Battery Saver;
the coordinator will update that line (owner-governed file).

---

## 9. Screenshots — Coastal and Apex across major surfaces (memo §2, §14, §15)

| Folder | Count | Content |
|---|---|---|
| `docs/review/design9/early/` | 29 | the early representative screenshots (390×844, Coastal + Apex + before), produced first as the memo asked |
| `docs/review/design9/final/` | 297 | **merged tree**: 71 surfaces (every premium-audit route) at 390 Coastal and Apex, 1280 Coastal and Apex, plus 390 low power and 320 Coastal for the main surfaces; `stats_390_coastal_apex.jpg` |
| `docs/review/design9/compare/` | 41 | before / after composites (before = `0c6ecd5`): `<surface>_390.jpg` [before Daylight · after Coastal · before Signature · after Apex]; `<surface>_1280.jpg` |
| `docs/review/design9/shots/` | 16 | appearance gate: hole view, Full Card, Settings at 390 / 320 / 1280 |
| `docs/review/modal9/` | 22 | Invite your group before / after at 390×844, 844×390 landscape, 1280×800; after in Coastal / Apex / Low power; leave, join, edit-round discard ask, add golfers, start-new dialog |
| `docs/review/par9/` | 16 | hole 9 before (Par 5 · 170 yds) and after (Par 3 · 170 yds, no fairway control); commissioner "Par in doubt", correction sheet, "Card corrected" |
| `docs/review/lgdash9/` | 31 | Overview, partners sheet, in progress, offline, card complete, submit sheet, submitted, History, Stats, blocks, commissioner |
| `docs/review/lgsched9/` | 26 | season setup before (overlap) / after at 390, 320, 130% text, landscape, iPhone 13, 1280; schedule, points, makeup, event editor |
| `docs/review/stats9/` | 20 | Stats before / after (390, 1280, 320), owner sequence left 1 / right 1, excluded entry, method sheet, hole strip before / after |
| `docs/review/games9/` | 17 | setup before / after, picker, settings, boards (390, 320, 1280) |
| `docs/review/cup9/` | 30 | concede link and sheet, WHS line, finalize policy, Top points, ClubTv live and revoked |
| `docs/review/ctx9/` | 14 | management view, My leagues not listing the CM league, playing view, refusals, Cups, tournaments hub |
| `docs/review/load9/shots/` | 50 | route loader, round opening, slow 12 s state, offline state, hole loading frame, usable hole with tiles arriving, imagery unavailable chip, CM opening |

Honest note: the workstream folders other than DESIGN9 and MODAL9 were captured before DESIGN9 merged, so they show
the Package 8 appearances (named Signature / Daylight / Battery in the file names). `design9/final/` is the
authoritative Coastal / Apex record of the merged tree. Satellite tiles are blocked in the sandbox, so hole-view
screenshots show overlays on the map background, not imagery. Tablet (768) was not captured systematically this
package; standalone PWA states were exercised by `perf8_pwa_test` and `load9_app_test` in Chromium only.

---

## 10. E — Loading performance and branded loading (memo §4) — LOAD9, `docs/review/load9/BENCH.md`

**Root causes (measured first):** the hole was set up on MapLibre's `load` event, which waits for **every satellite
tile**; a throw-away tile wave (built at zoom 15.5, then jumped); the watchdog blanked a working view on one stalled
tile; a serial existence GET before every round socket; a redundant account push on open; Leaderboard unmounted Play;
round-open layout shift; four serial Course Management steps; route chunks fetched only after the entry ran; ad-hoc
loading UI with no timeout or offline state.

Harness `ux/load9_bench.mjs`: real worker, built SPA, 7 runs per cell, before (`0c6ecd5`) and after interleaved;
satellite tiles **simulated with a link model** (not aborted, so the slowest part is measured). Shared machine (load
10–15): compare columns, not absolute values.

**First USABLE hole-map frame** (style parsed, geometry in, camera framed, dock visible), median / p95 ms:

| Profile | Cache | before | after | Δ median |
|---|---|---|---|---|
| desktop | cold | 1171 / 1374 | 526 / 837 | −55% |
| 4x CPU | cold | 1872 / 2730 | 1343 / 1966 | −28% |
| 4x CPU | warm | 1508 / 2048 | 838 / 1127 | −44% |
| mobile (4x CPU + slow 4G) | cold | 7137 / 7829 | **3687** / 4992 | −48% |
| mobile | warm | 6377 / 6560 | **3578** / 4540 | −44% |

Tiles requested 20 → 13. Leaderboard → Play on mobile **2405 → 33 ms** (map rebuilt 5/5 → 0/5, pan kept). Next hole
mobile 93 → 31 ms. Round open on the Leaderboard, mobile: 2873 → 2243 ms cold, 2351 → 1847 ms warm; `/api` calls
4 → 3 (cold) / 2 (warm); **round-open CLS 0.078–0.095 → 0–0.015**. Course Management warm −12% (serial depth 3 → 1);
Ryder Cup −13%; Leagues −12% / −15%. Entry JS 127 → 128 kB gzip (loader lives in the entry).

A regression LOAD9 found in its own first version (round open on the Leaderboard 90–120% slower warm on fast profiles,
from evaluating maplibre at idle) was fixed before merge. Fast-network Course Management cold (+29%, 193 → 249 ms) and
Home cold (+26%, 141 → 178 ms) medians came out higher with overlapping p95; not reproduced as a pattern; no claim
either way. The Package 8 fast-network cold regressions were not reproduced as a consistent pattern.

**Branded loader (`GsLoading`):** the real GS2 G-mark; invisible for 150 ms (no flash), no artificial minimum, fade-in
only if seen; after 12 s "This is taking longer than usual" + Retry (+ Home); offline state with automatic retry;
`role="status"`; reduced motion static. Used only for committed navigations awaiting essential content. Imagery health
is separate: "Satellite view loading…" / "unavailable" + Retry / "Offline · course outline only" while scoring,
distances and geometry stay usable.

Licensing: Esri imagery is **not** stored by the service worker or IndexedDB and not prefetched (browser HTTP cache
only); course geometry (catalog + ODbL OSM) is cached stale-while-revalidate. Terms were not re-read online here.

Failure injection (`ux/load9_app_test` 67/0): slow / failed / aborted / stalled tiles; missing round (4404, and the
pre-4404 server fallback); intermittent network and reconnect with a queued score; standalone launch offline; account
switch (CM's speculative last club is account-scoped and re-verified); durable push skip.

Limitations: emulated CPU / network only; no real phone on a real course network; offline holes show the outline only;
the parked Play view keeps a live map in memory for the round.

---

## 11. F — Fairway direction integrity and Stats (memo §12) — STATS9, `docs/review/stats9/`

**Root cause 1 (the owner's numbers exactly).** Every layer from the map dock to Stats preserved `fwMiss`. The loss was
at entry: while the hole map was loading, with no map, or in diagram view, the older card strip offered only check
and cross; the cross sent `fir:false` with no side. Two real misses plus one more cross gave "3 side unknown, 0 left,
0 right". Fix: shared `FairwayPick` (Left · Hit · Right, 44 px, second tap clears) on every entry path; same wire values.
**Root cause 2.** End round set `endedAt` locally only; a second device's newer snapshot with `endedAt` 0 won the merge
and un-finished the round. Fix: client-tier `carryEnded`, account store keeps `endedAt`, immediate push on End round.

**Recovery:** directions entered with the old cross never reached any store and cannot be recovered; nothing was
invented. Production records were not inspected from this workstream.

**Wording and honest figures:** "Miss direction not tracked" (a recorded miss with no side) and "Not tracked: N" (no
result); denominator stated; par 3s excluded. Best 18 / Best 9 only from real complete rounds; putts per 18 only from
complete fully-putted 18s, otherwise per hole plus a labelled "≈ N per 18 (estimate)"; partial rounds listed as
"counted per hole only, never as a best round". Left-out entries named with hole and reason, with **Open round** to
History for correction. Played data is never rewritten.

**Redesign:** off the tee (headline, stacked L / Hit / R bar, tendency), greens and putting meters, scoring by par,
score distribution, recent trend with sr-only table; methodology behind an info control (44 px X sheet). Nothing
implies trajectories or GPS that were not recorded.

Evidence: `worker/stats9_test` 49/0 (ops, deltas, reconnect, PRIV8 and CUP9 public shapes keep `fwMiss`, account sync,
owner sequence); `ux/stats9_app_test` 64/0 drives the owner's sequence through ordinary UI (card strip while the map is
unavailable, map dock, reload, editor edits, offline putts, second device with real throttled upload, End round):
**Missed left 1, Missed right 1, Hit 4, direction not tracked 0** on the playing device and a fresh device; the 8-hole
round is partial and never a best round.

---

## 12. G / H — Ryder Cup completion, clubhouse, course intelligence (memo §13) — CUP9, `docs/review/cup9/`

- **Cup privacy allowlist:** `CUP_PUBLIC` rebuilds every non-staff Cup payload (GET, first frame, every broadcast,
  authority change). Raw-wire tests plant secret fields and prove visitors and players never receive them
  (`cup9_test` V1–V8). Commissioner `by` fields dropped from the public shape.
- **WHS strokes, versioned per match:** exact index kept; Course Handicap per WHS 6.1 from the session's tee; a
  scheduled 9-hole match uses the 9-hole handicap; Appendix C allowances with one rounding. First score locks
  `mt.calc`, unrounded CHs and once-rounded values for old SPAs; matches locked before CUP9 keep legacy arithmetic
  exactly; nothing recomputes a locked match.
- **Points:** each golfer on a side gets the side's full match points in "Top points" ("a pairs result counts for both
  partners"); team standings come from matches only — never double counted. Changes the personal list of Cups
  finalized earlier (display only).
- **Concessions (Rules 3.2a):** concede hole / match, own side only (commissioner either side), audited. Stated app
  deviation: a mistaken tap can be withdrawn (hole until decided; match 10 minutes), then commissioner only.
- **Stopped vs scheduled short matches:** a scheduled 9-hole match is complete at 9; an 18-hole match still running at
  finalize asks the commissioner "Halve them" or "Leader wins", stored and shown; strokes never re-allocated. Policy
  basis (Committee Procedures 5A) cited without online re-verification.
- **Clubhouse display:** tournament boards on hibernatable sockets (idle 0 DO requests); pace board one request per
  round instead of three, read every 60 s active / 5 min quiet; key rotation revokes open screens at once. DO requests
  per screen per day (2 boards): 48,960 → 11,424 (all-day play), 3,360 (quiet), 7,392 (half and half); old SPA 28,800.
- **Course intelligence:** child rounds of private multi-round tournaments shared with the club are read after the
  existing consent check, pace-only, only from the share time on; withdrawal drops them. Threshold validation on 1,125
  labelled pairs found 7 wrong merges with the shipped rule; a timing-ambiguity guard brought precision to **1.000**
  (recall 0.569, missed pairs kept as two groups and flagged uncertain where identity is shared).

Evidence: `cup9_test` 47/0, `cup9_tv_test` 31/0, `cup9_intel_test` 20/0, `cup9_intel_eval_test` 9/0, `ux/cup9_app_test`
113/0. Limitations: account-bound roster ids `acct_<id>` and `commissioners[].acct` remain public (structural; needs an
id migration); concession UI is on the match Scorecard tab only; no single-match "resume tomorrow".

---

## 13. A1–A4, A7 — Accurate course par, scorecard-first data (Addendum) — PAR9, `docs/review/par9/`

**Exact hole identified:** of 17 reachable production catalog records, only **The Legends at Merrill Hills
(`c_d33c5b93`), White tees, hole 9** fits "card 170 yds, mapped centre 192 yds". 192 is the Black tee's card yardage
(the map line starts at the back tee, the same mechanism as the Package 3 hole 8 finding).

**Authoritative par: 3.** Production catalog (par 3 on all 7 tee rows); OSM `par=3`; published front-nine par row
4,5,4,5,3,4,4,4,3 from GolfAdvisor / GolfPass search extracts and GolfLink (par 72); legacy repo seed par 3. **Not
reachable here:** the course's own site and the golfpass.com page itself — an admin should confirm against the printed
card and use **Verify card**.

**Root cause (par root cause, A7):** the par 5 is in the owner's Cup's **immutable competition snapshot**, not in the
catalog. Three gaps lined up: (1) before Package 3, unvalidated per-hole par edits on Home were upserted into the
catalog by every everyday round, so a snapshot taken in that window kept a bad par; (2) the snapshot gate only
**warned** (a par 5 was implausible only under 165 yds); (3) the legacy Cup `course` message had no gate at all. Ruled
out: hole-number association, wrong course / layout, tee association, OSM overwriting (OSM says par 3 and never wrote
card par). **The owner's Cup code is unknown**, so his snapshot was not inspected directly.

**Scorecard-first architecture:** `src/lib/scorecardTrust.ts` `assessCard` (placeholder pars, par vs distance on the
reference tee, adjacent-hole transposition, tee rows out of order, OCR digit suggestions, printed totals, source
conflicts, map par tags as evidence only, missing / duplicate holes, SI validity, 9 / 18 / 27 holes) → status
verified / consistent / review / invalid with confidence. Catalog precedence: geometry sources never write par or card
yardage; a verified card is never replaced; a worse card is refused and kept as a candidate. Competition snapshot
gate refuses par-in-doubt cards (`addCourse`, `/api/cup/create`, legacy `course` message). **Audited commissioner
correction** is an overlay: the stored snapshot is byte-identical before and after; impact preview lists affected
matches and likely "tapped par" scores (`parTapSuspects`) for review with the existing audited score correction —
scores are never changed automatically. Corrected par 3 offers no fairway control. Golfers are never interrupted
mid-round. Admin review queue and whole-catalog audit route (admin-key gated).

**Catalog audit (A4), 17 production records:** 10 consistent, 7 need review, 0 invalid — transposed yardage columns
(Sweetgrass, Currie Park, Wanaki, Ironwood), tee rows out of order (Sweetgrass, Wanaki, Naga Waukee), placeholder
all-par-4 (Pewaukee, the provider `|| 4` fallback), Merrill Hills hole 17 card par 4 vs OSM / published par 5, Ironwood
coordinates in Ohio. Nothing was changed; all queued for admin review. Full report `par9/CATALOG_AUDIT.md`. Run `GET
/api/admin/courses/audit` after deploy for the whole stored catalog.

**Historical impact:** gross match play results do not depend on par; to-par displays, par-type stats, Stableford and
the one-tap suggestion do. Everyday rounds store their own holes and are unaffected.

Evidence: `par9_scorecard_test` 68/0, `par9_routes_test` 26/0 plus the P9-INTEG allowlist check (pre-PAR9 gate
accepts the owner's card; after upgrade the snapshot is unchanged, the card is refused on every path, the correction
applies with a reason, a non-commissioner is refused, finalized Cups accept it), `ux/par9_app_test` 48/0 with
before / after hole 9 screenshots.

Limitations: leagues, tournaments and everyday official-use gating are not yet wired beyond the Cup and the competition
course picker; Home's `courseIntegrityReport` still duplicates part of the validator; the provider `par || 4` fallback is
flagged and refused, not altered; the snapshot gate judges the chosen tee (a plausible-looking bad par on a short tee is
not flagged); automatic retrieval of course-site scorecards is not automatable without per-site parsing (documented).

---

## 14. A5, A6 — Universal popup dismissal and navigation-trap audit (Addendum) — MODAL9, `docs/review/modal9/`

**Owner's defect root cause.** "Invite your group" was a hand-built overlay with no close control, no dialog role, no
Escape, no Back and an inert backdrop; the only exit was **Start scoring**, which in landscape (844×390) sat below the
fold — a true trap. Systemic cause: every screen hand-rolled its own overlay.

**Shared components:** `src/lib/overlay9.ts` (one overlay stack: Escape closes the topmost only; Back closes it without
leaving the screen; focus captured and restored to the opener; iOS-safe scroll lock; keyboard tracking; an `onClose`
that returns `false` keeps it open for unsaved-change questions); `src/components/ui/Sheet.tsx`, `Dialog.tsx` (fixed
header, X top-right 44×44 `aria-label="Close"`, scrolling body, `dirty` → "Discard …?", required steps without backdrop
close, `ConfirmDialog` whose X / Escape / Back always mean Cancel); `src/components/ui/ask9.tsx` (`askText` /
`askConfirm` replace all native `prompt()` and the league `confirm()` boxes).

**Invite your group now:** X / Escape / Back close to the round (nothing scored or started); **Back to Home** keeps the
round (Home shows Resume); **Cancel round** asks first and uses the existing End-round path; the auto-open flag is
consumed on first open, so a dismissed invite never reopens by itself.

**Audit:** 53 overlay rows in `POPUP_AUDIT.md` (Sheet / Hook / Dialog / Native / N/A). Before: 17 had no X or an
unnamed X, none supported Back, several silently discarded typed input. Required steps (join / claim, tournament entry)
no longer trap a visitor: X exits with nothing claimed, joined or set to "watching".

| Task | Before | After |
|---|---|---|
| Close the invite popup without scoring | impossible in landscape; portrait only via "Start scoring" | 1 |
| Leave the new round, keep it | 3 | 1 (Back to Home) |
| Cancel the new round | 3 | 2 |
| Decline to join a shared round | impossible without a selection | 1 |

**Permanent regression checks:** `worker/modal9_static_test` 654/0 (fails on hand-written overlay markup, a dialog
without "Close", lowercase "close", bare ✕, any native `prompt()`, a native `confirm()` outside three listed follow-up
files; verified to fail on injected violations); `ux/modal9_app_test` 102/0 (measures every dialog it meets; drives
Escape, Back, X, focus return; reads server state and local storage back to prove closing records no score, adds no
player and saves no rules; portrait, landscape, desktop; Coastal / Apex / Low power).

Limitations: emulated only — iOS standalone edge-swipe Back, the real keyboard and safe areas are owner checks;
bespoke hook-based overlays (Cup sheets, My Bag, Score editor) meet the size / name contract but not the identical
header position; league and tournament form sheets do not yet pass `dirty`; 7 native `confirm` calls remain (Round
outing admin 2, Registration 1, Scoring assignment 4) and informational `alert()`s in Leagues; a reload with a sheet
open leaves one same-URL history entry.

---

## 15. I — Premium QA: journey and visual-quality matrix (memo §2, §14)

| Journey / surface | Fundamental action discoverable | Taps before → after | Dismissal | Appearances evidenced | Physical |
|---|---|---|---|---|---|
| Course Management league → My leagues | CM chip; "I'm playing too" | join as golfer: ~5 + code → 1 | shared Sheet | Signature / Daylight (ctx9); Coastal / Apex (design9/final) | — |
| League week → round → file → standings | Start My Round on Overview | ~8 + typing → 1; file 3 → 2 | partners sheet X / Escape | three Package 8 modes (lgdash9); Coastal / Apex (design9/final) | — |
| Season with 16-week schedule | Set up season | ~106 → ~4 | shared Sheet, reason dialogs | Signature / Daylight (lgsched9); Coastal / Apex (design9/final) | — |
| Choose a game | More formats → row | Quota etc.: n/a → 2 | GameSheet on shared Sheet | Signature / Daylight (games9) | — |
| Fairway direction on the strip | Left · Hit · Right | impossible → 1 | n/a | three modes (stats9); Coastal / Apex chart | — |
| Hole 9 par correction (commissioner) | "Par in doubt on hole 9" › Review | new: 5 taps + reason | correction sheet asks before discard | three modes (par9) | — |
| Invite your group | X top-right | trap → 1 | shared Sheet | Coastal / Apex / Low power (modal9) | — |
| Course view load | branded loader, then usable map | usable mobile 7.1 s → 3.7 s | n/a | three Package 8 modes (load9) | — |

Contrast and touch targets: premium gate P0 0 · P1 1 · P2 86; token contrast 126/0; rendered contrast 0 below target;
`a2f_a11y` 0 material violations. Overlap / clipping: no horizontal scroll at 320 / 390 / 1280 in every new gate;
clean8 caught and fixed a four-tab overflow at 130% text. No dead ends: every new overlay exits; every blocked league
state names its fix. Unexplained disabled states: Create season and Done in game settings say why.

Not reconciled item by item: the Package 8 §14.2 "for review" list. Closed by Package 9: Ryder Cup allowlist and
rounding (CUP9), Cup pairs points (CUP9, full credit), clubhouse display cost (CUP9), round-open CLS and the PERF8
proposals — 4404, push skip, parallel CM, map kept across Leaderboard (LOAD9), league sheet X 40 → 44 px (MODAL9). The
rest are carried forward (§22).

---

## 16. Flaky and fail-once tests (memo §14) — recorded honestly

Root-caused: **desk8 History focus race** (§3.6), fixed. Real defects that first looked like flakes: modal9 vs GAMES9
picker (fixed); lgsched9 X measured 43.999996 during its entry animation and cup9 X 43.99998 at 320 (X now fixed
44×44); stats9 method-sheet check used a fixed 250 ms sleep (now waits).

Seen under heavy shared-machine load (load average 10–22, up to ten parallel workstreams), each passing on rerun.
**Root cause not proven for any of these; a passing rerun is not a root cause.** Recommended for dedicated
investigation on a quiet machine with traces:

| Test | Failure seen | Reported by |
|---|---|---|
| `T3 large field 144 (perf)` | "2,592 hole scores applied exactly once": 65 / 2 / 261 refused in three separate runs | LGSCHED9, GAMES9, PAR9 |
| `WS-DELTA large-field bench` | spectator update p95 1985 ms (limit 1 s) | STATS9 |
| `spect_test` E1 | "a forged ticket is refused" failed once | LGDASH9 |
| `owner5_hole_app_test` | Cup foursomes hole 3 after resize 375×667 (tee / green framing), later 8 then 57 map-camera checks | LGDASH9, MODAL9 |
| `hole_parity_test` | WS-A2 cup fourball 667×375: ≥44×44 hit-target samples landed on a transient overlay | STATS9 |
| `sv2_correction_app_test` E5 | offline queue not yet replayed after a fixed 5 s wait (twice) | MODAL9 |
| `p0_tour_integrity_test` A2 | same-version redelivery re-applies state, once | DESIGN9 |
| `round8_round_home_test` #27 | resume landed on hole 1, once | DESIGN9 |
| `perf8_pwa_test` | old `gss-` cache still present at the check, once; queued score 15 s poll, once | MODAL9, DESIGN9 |
| `desk8_app_test` | outing builder not visible within 12 s, once (different from the root-caused focus race) | LOAD9 |

Environment (not product): EADDRINUSE on fixed ports shared between worktrees (several gates now read a port variable);
gates attempting to reach the production workers.dev host were refused by the sandbox proxy (pre-existing behaviour,
every gate still passed); LGDASH9 used `pkill -f 'node ux/'` once, which may have killed other workstreams' gates around
04:20 UTC (rerun). Stale runner bundles (§3.5).

---

## 17. Security, failure injection and accessibility

**Security changes this package:**
- **CTX9:** staff grants bound to the presenting account (League and Cup socket); bind flag for new grants; account
  proof on the Cup socket; personal lists never hold grants; account-scoped staff store cleared on logout; per-tab
  management context. Closes the bearer-grant / account-switch authority leak in production `2ae0589`.
- **CUP9:** Ryder Cup state allowlisted (closes the Cup public-field leak); clubhouse sockets with key revocation;
  private tournament children only after consent, only from share time, dropped on withdrawal.
- **LGDASH9:** `/api/round` strips `lgStart` / `seatKeys`; seat keys stored only for existing players, ≥16 characters,
  never in state; `/state` lists starts without keys.
- **LGSCHED9:** no self-approval of off-date cards; double credit refused; locked-rules corrections audited.
- **PAR9:** admin-key-gated audit / correction routes; commissioner-only Cup correction; correction allowlisted without
  corrector id or impact (§3.1).
- **GAMES9:** server cleans catalog keys (forged / unplayable ids, unknown settings dropped).
- **LOAD9:** speculative Course Management open is account-scoped and re-verified by the server (FACSEC8); push-skip
  signature per account.
- **MODAL9:** closing never performs an action (server state asserted).

**Failure-injection evidence:** `ctx9_test` (another account, signed out, forged context, two tabs, demotion and
renewal, legacy grant; mutation check 15 failures); `cup9_test` V1–V8 raw wire; `cup9_tv_test` (wrong key / sid /
protocol, drop and reconnect, rotate, disable, stranger); `lgdash9_start_test` (double tap, second phone, wrong key,
no proof, blocks, account switch, offline); `lgsched9_league_test` (offline retry idempotency); `par9_routes_test`
(pre-PAR9 storage upgrade); `load9_app_test` (tiles fail / stall, socket refusal, 4404, reconnect, offline launch);
`stats9_app_test` (second device throttled upload, offline); `games9_app_test` (forged ids, wrong admin token);
`modal9_app_test` (no-action-on-close).

**Accessibility:** `a2f_a11y` 118/0, 0 material violations (Coastal / Apex / Low power); new X controls 44×44 named
"Close"; `FairwayPick` `aria-pressed`; loader `role="status"` with reduced motion; charts with legends and an sr-only
table; GAMES9 fixed a label-content-name mismatch; Home brand given `role="img"`.

---

## 18. Decisions and items for the owner

### 18.1 Decisions needed
1. **Deploy of Package 9:** not authorized by the review; needs the owner's explicit, per-action authorization.
2. **Admin key / `store-status`** on production (§1), later, through a secure workflow — never pasted into a message.
3. **Ryder Cup "Top points":** each partner credited the full pairs result (implemented; the list sums above the team
   total by design). Confirm.
4. **Concession undo:** 10-minute window for a match concession (hole: until decided) vs Rules 3.2a "cannot be
   withdrawn".
5. **Stopped matches:** offer "Halve them" / "Leader wins" at finalize, or a per-match decision.
6. **INTEL timing guard** added by CUP9 (precision 1.000, recall 0.569 on 1,125 pairs).
7. **Par in doubt:** block (current for Cup snapshots and the competition picker) vs flag; whether `officialUse` should
   hard-block to-par results; par / distance thresholds (par 3 > 280, par 4 < 180, par 5 < 250 = error; softer warn
   bands; yardage alert tolerance max(15 yds, 8%), alert above max(40, 15%)).
8. **Commissioner SI correction:** the server supports it; the sheet offers par only.
9. **Six unconfirmed Appendix C figures** (§7): 95% Stableford / Par-Bogey / Maximum Score; 75 / 85 / 100% best 1 / 2 / 3
   of 4; 60/40 greensomes; 60/40 Chapman. usga.org is blocked from this environment.
10. **Quota and Chicago at 100% Course Handicap, labelled "GS2 custom".**
11. **Removing "Net and Gross together"** at round creation (old rounds keep both).
12. **Stakes / settle-up / Venmo screens** vs "points-based only, no wagering".
13. **Esri satellite caching terms:** confirm before anyone adds service-worker or IndexedDB tile caching.
14. **Loader thresholds:** 2.5 s before the fallback hole header appears; 12 s "taking longer than usual" and its copy.
15. **LGDASH9:** non-playing commissioner copy; restart limit (6 per golfer per week); whether a partner's card in the
    starter's group round is official without partner confirmation; a Home "Today's league round" card; wide-layout tabs.
16. **CTX9:** keep the staff "Club tournaments" shortcut in the golfer hub or only in CM; a one-tap "Manage" link for
    staff in the golfer view of a club league.
17. **DESIGN9:** palette-to-token mapping (Coastal `--gold` #996000, `--mut` #56647A); Low power = Apex on true black;
    Settings copy (Normal / Dark / Match system / Low power); generated wordmarks vs a designer vector; CSS split plan.
18. **MODAL9:** delete Home's dead "My rounds" sheet; move the remaining native `confirm()` calls to `askConfirm`.
19. **CLAUDE.md** still describes Signature / Daylight / Battery Saver appearances; the coordinator will update that line.

### 18.2 For review (collected from each workstream)
- **LGSCHED9:** `league.today` falls back to UTC for a league without a zone; advance-play withholding hides
  not-yet-open results from members (commissioners see them); a named single-day event shows date and course meta
  without a separator (pre-existing); game option rows show their description only when selected.
- **LGDASH9:** makeup weeks start from the week page, not the Overview hero; "Removed" status depends on retained audit.
- **GAMES9:** league and outing wiring of `FormatPicker` / `scoreGame` (Phase 2); legacy everyday Net tab uses the full
  handicap on 9-hole rounds while catalog boards use half (both shown).
- **STATS9:** `Round.tsx` strip and End-round push; `UserProfile` `endedAt` client tier only; `Stats.tsx` fully
  rewritten keeping every gate hook.
- **LOAD9:** parked Play keeps a map in memory; bench on a real mid-range phone over a real course network.
- **PAR9:** fold Home's `courseIntegrityReport` into `assessCard`; Merrill Hills hole 17 and its SI row queued for admin.
- **CUP9:** opaque roster ids need an id migration first.
- **DESIGN9:** SW version bump refreshes installed PWAs on next launch.

---

## 19. Release and security-aware rollback plan

**Release (only on the owner's explicit authorization; not self-authorized):**
1. Push the review branch with the owner's OK; record the remote SHA and a green non-deploy CI run on it (done: 98809f1, run 50370029413 success).
2. Promote to `stage-a-live-course` with a `--no-ff` merge; verify the tree equals dev; the deploy workflow runs the
   full suite first.
3. Leave `STORE_JOURNAL` and `CUP_HISTORY` unset; the owner's `store-status` check with the admin key.
4. After deploy: run `GET /api/admin/courses/audit` (admin) for the whole catalog; the commissioner of the owner's Ryder
   Cup applies the hole 9 correction (Setup › Course & tees › Review).
5. Smoke: Coastal / Apex / system / low power; Invite your group close; league Overview → Start My Round → submit →
   standings; CM league not in My leagues; I'm playing too; Cup with corrected par; Stats fairway directions; game
   picker; course view load; PWA update prompt.
6. Expect on ship: **service worker `gss-gs2-v2` → `gss-gs2-v3`**; installed PWAs see the calm "Update available"
   prompt (Package 8 behaviour: never during scoring or offline) and then the new Coastal / Apex shell. Stored
   appearance values migrate forward once (`signature` / `daylight` → `coastal`, `battery` → `lowpower`): **every
   golfer who used Signature (dark green) lands on Coastal (light)** and can choose Dark or Match system in Settings.
   Club staff reopen club Leagues and Cups from Course Management after the CTX9 migration (grants move to the staff
   store). Grants issued to the Package 8 SPA keep working on their own unproven Cup socket for at most 24 h.

**Rollback (prefer a forward fix):**
- **To `2ae0589` (Package 8, current production)** reopens:
  - **CTX9 bearer-grant / account-switch authority leak:** the old worker does not know `bind` and verifies a grant
    for its own account, not the presenter's — a stored grant again acts as its owner for another signed-in account or
    a signed-out device for up to 24 h. The old SPA ignores `gs:staff9:*`, and opening a club event from CM writes the
    grant into `gs:leagues` again, so **the My Leagues defect returns**.
  - **Cup public-field leak:** the full Cup state again reaches visitors (no `CUP_PUBLIC`).
  - **Popup trap:** "Invite your group" again has no close control (landscape trap), and the other un-migrated overlays
    lose X / Escape / Back; native `prompt()` returns.
  - **PAR9:** the snapshot gate is warn-only again and the legacy `course` message ungated; the Cup `courseCorrections`
    overlay is ignored, so **players see par 5 on hole 9 again**; catalog precedence is lost (a worse provider card can
    overwrite). Stored data stays (additive `audit` column, overlay field).
  - **STATS9:** the card strip again records misses without direction; a second device can again un-finish a round.
  - **LGSCHED9 / LGDASH9:** rules lock, double-credit check, advance withholding and window assignment are lost
    (season-default edits again re-score unfinalized played weeks); scheduled events and `lgs:` start records are
    ignored (rounds already started stay ordinary rounds).
  - **CUP9:** concessions and stopped-match choices are ignored (results may display differently); Top points revert
    to split; old strokes are read from `lockedHcps` (rounded once); clubhouse displays return to 30 s polling.
  - **GAMES9:** catalog formats revert to the Net / Gross tab (`formats.net` is always set).
  - **Storage-safe:** all new keys and fields are additive and ignored by the old build.
- **Appearance on rollback (checked):** `git show 2ae0589:greenside/src/lib/prefs.ts` — the old `getAppearance()`
  returns `"daylight"` or `"battery"` only for those exact strings and **`"signature"` for anything else**. Migrated
  values `coastal`, `apex`, `system` and `lowpower` therefore all render as **Signature (dark green)**. Nothing breaks
  and no error is thrown, but former Daylight users (migrated to `coastal`) and Low power users (`lowpower`) lose their
  choice until they pick again in Settings; the old app does not rewrite the stored value unless the golfer changes it,
  so a later forward redeploy reads the Package 9 value again.
- **Service worker on rollback:** the old `sw.js` (`gss-gs2-v2`) is a new byte-different worker; it waits for the
  golfer's choice (PERF8) and its activate step clears the `v3` shell cache. Pages open across the rollback that request
  a missing chunk get the "GS2 was updated" card with Reload.
- **To `921e9b8` (Package 7)** additionally reopens everything listed in Package 8 §15 (shared facility credentials,
  PRIV8 organizer-id leak).
- Roll back only for an outage a forward fix cannot address quickly, with the owner's authorization, and redeploy
  forward as soon as possible.

---

## 20. Physical acceptance plan (memo §14, A7)

Emulation is not physical acceptance. All Package 9 verification is Playwright Chromium (WebKit could not be
downloaded here). The owner's real-world tasks are appended to `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md` as **Journey P
— Package 9 / OWNER-6**: appearances in daylight and at night (Coastal / Apex / system / low power), league season with
an automatic schedule, Start My Round, submit and standings, the Course Management league that must not appear in My
leagues and "I'm playing too", closing Invite your group and every other popup (X, swipe Back, landscape, keyboard),
the hole 9 Legends par correction in his Ryder Cup, a fairway missed left and right then Stats, the game picker, the
loading feel on the course, and the installed PWA. They can only be done after a deploy the owner authorizes.

---

## 21. Register — Package 9 / OWNER-6 items (seven states)

`IV ◐` = verified on the real worker under miniflare and in the running app, not on the owner's device. **Dep `—` for
every Package 9 row: Package 9 is not deployed.** IR `—`: awaiting the independent review of this package.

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

The coordinator will carry these rows into `docs/GS2_PROGRESS_REGISTER.md`.

---

## 22. Known limitations and deferred scope

- Everything in Package 9 is verified in emulation only (Chromium; WebKit blocked); physical acceptance outstanding.
- CTX9: legacy grant window ≤24 h on an unproven Cup socket; per-tab management context; legacy untagged
  private-league entries stay device-visible; league membership not synced to the account.
- LGDASH9: makeup weeks start from the week page; no Home entry; partner / substitute / guest cards wait for
  confirmation as before.
- LGSCHED9: late in-window submission verified at pure level only; league games limited to four engines until Phase 2;
  no separate "tournament series" entry point (series run as Leagues).
- GAMES9: 8 games not playable; six Appendix C figures unconfirmed; league / outing wiring Phase 2; stakes UI untouched.
- DESIGN9: iOS status-bar style static; CSS split deferred; generated wordmarks; Cup team colours are data.
- LOAD9: emulated network and simulated tiles; imagery never cached offline; split screens never opened online cannot
  open offline; durable push skip respects deletions made elsewhere.
- STATS9: directions entered with the old cross are irrecoverable; production records not inspected.
- CUP9: account ids in Cup roster ids remain public (structural); concession only on the Scorecard tab; pace board still
  polls; Rules references not re-verified online.
- PAR9: owner's Cup not inspected; leagues / tournaments / everyday official-use gating not wired; partial catalog
  audit (17 records); provider `par || 4` fallback flagged, not altered; golfpass.com needs network allowance.
- MODAL9: bespoke overlays keep their own header markup; form sheets not yet `dirty`-aware; 7 native confirms and
  informational alerts remain.
- Package 8 §14.2 items not listed as closed in §15 are carried forward.
- Not started (memo §15): aerial mapping, ML, LiDAR, bulk OSM extraction.
- Carried from earlier packages: Legends hole 8 tee boxes need admin confirmation; real scorecard photos outstanding.

---

## 23. Release recommendation

**Package 9 is ready for the owner's physical acceptance on a deploy the owner explicitly authorizes.** It is not
self-authorized: the directive does not authorize production promotion, and nothing in Package 9 was deployed or
flag-changed. Conditions before any promotion:
1. Final-tip suite and gates green: 7,992/0 suite and 75 gates 0 failed on c137b85; pushed as 98809f1 with CI run 50370029413 success with a green
   non-deploy CI run.
2. The owner's explicit, per-action authorization to deploy.
3. `STORE_JOURNAL` and `CUP_HISTORY` left off; the owner's `store-status` check with the admin key (secure workflow).
4. Physical acceptance (Journey P of the checklist) on the deployed pilot, with any defect fixed forward.

Production `2ae0589` still carries the CTX9 bearer-grant / account-switch authority leak, the Ryder Cup public-field
leak, the Invite your group trap and the par-5 snapshot path. Shipping Package 9 is the recommended way to close them
once the owner authorizes it; rolling back from Package 9 would reopen them (§19).
