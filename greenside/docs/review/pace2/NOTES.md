# Workstream F, phase 3 (WS-F): course intelligence, pace of play and course operations

Status: **merged into dev at `cf61054`; not deployed.** (WS-F landed on `claude/cool-gates-flb7v7` as the single
commit `cf61054` that adds this file, with no separate merge commit. Reconciled by WS-LG against git ancestry; production
remains `0c42f26`.) Nothing here is Owner accepted. Builds on phases 1 and 2
(`docs/review/pace/INTEL_NOTES.md`). All storage changes are additive. There are no new DO classes, no
migrations and no paid services. Styles are in one appended block in `src/styles.css`
(`/* WS-F ... */ ... /* WS-F end */`).

## 1. Provenance honesty

The provenance vocabulary now has eight values: `observed`, `gps`, `app-hole`, `score-time`, `scheduled`,
`est-position`, `est-wait` and `none`. `observed` is new.

| Tag (staff UI) | Meaning (tooltip + legend) |
|---|---|
| Staff sighting | A ranger or marshal saw the group on a hole and recorded it (new: physical observation) |
| GPS fix | A server-received, fresh (45 s) fix with 50 m accuracy or better (map markers only) |
| App hole | The hole open in the golfer's app, device-reported with a fresh fix, validated, not geofenced |
| Score times | When a score reached the server. **Never** called measured playing or waiting time |
| Tee sheet | The scheduled tee time |
| Estimated | Estimated from holes scored |
| Est. wait | Waiting estimated from completion order |

**Ranger list and Live Course group detail.** The sentence-long "basis" line is replaced by three tags: Pace,
Hole and Clock. Estimates use a dashed outline. One compact legend lists only the sources on screen.

**"Seen here" (new ranger action).** Pro-shop staff and above pick a hole and record a sighting. The server
stores `{hole, at, by}` in Organization `rangerSeen` and adds an audit row. If the group has no usable app
hole, a sighting is its position for 15 minutes. The sighting is ignored if it is behind the scorecard,
more than 4 holes ahead, off the route, future-dated, or from before the tee window.

**Bottleneck confirmation is stricter.** "Confirmed" now needs score submission times **and** a position
seen on the course (app hole or staff sighting). Score times alone give "Likely cause ... From score
submission times, position not seen on course; confirm on course." Confirmed wording names its evidence.

**Reports** carry a provenance legend and a source tag on each headline figure. They also carry the note
"Hole and round times are when scores reached the server, not when shots were played." The old
"Playing / waiting" tile is now "Waiting per round (~N min)". Its playing figure reads "between scores, less
waiting" and is tagged Score times + Est. wait. The word "measured" no longer appears anywhere on Reports or
the ranger list (asserted in the running app).

**TV.** The payload shape is unchanged. A sighting can change the `hole` shown; nothing about staff or
sightings is sent.

## 2. Coverage across formats

All five sources (outing, tournament, league, Ryder Cup, everyday) already record progression through the
shared `progWrite` / `cupProg` path and the shared field adapter (`computeField` / `roundPaceInputs`). This
phase adds:
- sightings, which work on every source, shared rounds included, through the same adapter (`seen` map keyed
  `code:group`) on the staff board, Clubhouse and the public TV;
- per-source coverage in the report banner ("Outing: 5 of 6 timed ...");
- a 180-day report period.

No new recording path was built.

## 3. Consent withdrawal (policy: delete stamps, de-identify the audit trail)

| Trigger | Effect (immediate, next read) |
|---|---|
| Host / commissioner stops sharing | Round/Cup deletes `paceAttach` and every `prog:` / `cprog:` stamp (as before). **New:** the Organization deletes ranger marks and sightings for that code, de-identifies audit rows (code becomes `WITHDRAWN`, group/hole dropped, staff action/time/actor kept), and re-keys tracking-registry entries to anonymous tombstones (`~wd:<random>`). A tombstone keeps the number reserved until its normal 36 h expiry, so the number is never handed to a new group while a screen may still show it, and nothing links it to the round. |
| Staff remove a shared round (`pace-links`) | The same org-side purge. **New:** the Worker then calls the round/Cup `pace-detach-org` (internal only), which deletes the attachment and stamps **only if the round is attached to that club**. Recording stops at once. |
| Golfer withdraws GPS sharing (outing) | As before, the stored fix is deleted. **New:** every GPS-derived arrival stamp (`gf`/`gl`) of that golfer's group is deleted. These stamps are group-level and cannot be attributed to one phone. Score-submission stamps (`s`/`c`) stay because they come from scoring, not location. |

Access is re-verified on every board, TV and report read (phase 2). Tests assert that the round leaves the
board, the public TV (display key) and reports in the same request cycle as the withdrawal.

## 4. TV tracking numbers

Tested (unit plus the full worker):
- a 5-day event with daily activity keeps its number;
- a 30-hour suspension keeps it;
- 36 h after the last activity the number is released;
- registry exhaustion (898 live groups) overflows to 1000 and 1001 with no renumbering, and new groups go
  back to 3 digits after expiry;
- withdrawal tombstones are not reused until they expire;
- serialized overlapping callers and 10 concurrent `tv-assign` requests on the real DO give one number per
  group and never two groups per number;
- rotation (the old link returns 403, the new one 200), viewers cannot rotate, and disable revokes the link.

## 5. Reports: samples and confidence

Every section carries `n` and `conf` (good / partial / low / none, thresholds in `CONF_RULES`):
- round times, waiting, spacing;
- each hole row, with the middle half (p25 to p75) and the wait sample count;
- bottlenecks, where a bottleneck seen in only one event is capped at "partial";
- ranger effectiveness: a new panel with contacts, evaluated, not evaluable, improved / unchanged / worse,
  median change, p25/p75 and sightings;
- scoring per course and per hole, where withheld holes are "none".

The UI shows "n=12 · Indicative" chips.

## Files

- `src/lib/pace.ts`: Prov `observed`, `PROV_TAG`, `PROV_ORDER`, `OBS_FRESH_MS`, sightings in
  `computePace`, stricter confirmation, `causeBasis` / `causeSeen`
- `src/lib/paceField.ts`: `computeField(..., seen)`
- `src/lib/paceReport.ts`: `confOf`, `CONF_RULES`, per-section `n` / `conf`, hole p25/p75, ranger
  `notEvaluable` / `sightings`, provenance `playing` / `bottlenecks`
- `src/components/PaceProv.tsx` (new): `ProvTag`, `ProvTags`, `ProvLegend`, `ConfChip`
- `src/components/PaceReports.tsx`, `src/screens/CourseMgmt.tsx`, `src/screens/Clubhouse.tsx`,
  `src/lib/org.ts`
- `worker/Organization.ts`: `rangerSeen`, ranger `seen`, `purgeCode`, `/pace-link-remove` and
  `/pace-links` purge, `tv-key-check` returns sightings without the actor
- `worker/index.ts`: board `seen`, TV uses sightings, staff removal detaches
- `worker/GolfRound.ts`: `[WS-F pace-attach]` `/pace-detach-org`, GPS-withdrawal `gf`/`gl` purge
- `worker/CupEvent.ts`: `[WS-F cup-pace]` `/pace-detach-org`
- `src/styles.css`: the WS-F block
- Tests:
  - `worker/p5_intel3_test.mjs` (new);
  - `worker/p5_intel3_routes_test.mjs` (new);
  - `worker/p5_intel_test.mjs` (one provenance assertion updated);
  - `ux/p5_pace_test.mjs` (tags, legend, sighting flow, report n/conf, "never measured", daylight TV
    contrast, 390 reports overflow; screenshots now go to `docs/review/pace2/`);
  - `run_all_tests.sh` (two suites registered).

## Tests

| Suite | Result |
|---|---|
| `worker/p5_intel3_test.mjs` (new) | 47 passed, 0 failed |
| `worker/p5_intel3_routes_test.mjs` (new, full worker) | 50 passed, 0 failed |
| `worker/p5_intel_test.mjs` | 117 passed, 0 failed |
| `ux/p5_pace_test.mjs` (running app, 3 appearances) | 105 passed, 0 failed (was 79) |
| `ux/hole_parity_test.mjs` | 820 passed, 0 failed |
| `bash run_all_tests.sh` | 3161 passed, 0 failed, 88 suites green (baseline 3064 / 86) |

## Screenshots (docs/review/pace2/)

| Area | Signature | Daylight |
|---|---|---|
| Ranger list, staff 1280 | `desktop_1280_signature_ranger.png` | `desktop_1280_daylight_ranger.png` |
| Ranger list, 390x844 | `mobile_390_signature_ranger.png` | `mobile_390_daylight_ranger.png` |
| Reports, staff 1280 | `desktop_1280_signature_reports.png` | `desktop_1280_daylight_reports.png` |
| Reports, 390x844 | `mobile_390_signature_reports.png` | `mobile_390_daylight_reports.png` |
| Standalone TV, 1920x1080 | `tv_1920_signature_display_link.png` | `tv_1920_daylight_display_link.png` |

Also captured: `desktop_1280_ranger_contacted.png` (sighting recorded: "Hole Staff sighting" tag),
`desktop_1280_live_callout.png`, `desktop_1280_groups_pace.png`, `desktop_1280_clubhouse.png` and
`desktop_1280_clubhouse_tv.png`.

Fixed during the screenshot review: at 390 px the new "Seen here" control squeezed the group details into a
narrow column and clipped past the card edge. At 640 px and below the actions now wrap under the details
on one row.

## Limitations

1. A sighting is only as good as the hole the ranger picks. It is time-limited (15 min) and checked against
   the scorecard, but not against the ranger's own GPS. The ranger device position is not used.
2. GPS withdrawal deletes all GPS arrival stamps of the group, including stamps from members still sharing.
   The stamps carry no player id, so this is deliberately conservative; later fixes restamp new holes.
3. De-identified audit rows keep the staff actor and time. They still count as contacts in the report but
   cannot be evaluated (they show as "not evaluable").
4. The confidence thresholds (`CONF_RULES`) are judgement calls, not statistically derived, and need owner
   review.
5. The in-round "Share with the club" button in Round.tsx / Cup.tsx is still deferred to the UX workstream.
   Golfers use the club's share link.
6. The GPS hole is still device-reported, not geofenced (phase 1 limitation 1 stands).
7. Reports still fan out to at most 40 owned events per request; the audit trail is capped at 500 entries.

## Owner acceptance items

- Accept the stricter "Confirmed" rule (score times plus a position seen on course).
- Accept the "Seen here" ranger action and its 15-minute validity.
- Accept the withdrawal policy: stamps deleted, marks and sightings deleted, audit de-identified, tracking
  numbers tombstoned for 36 h.
- Accept that GPS withdrawal deletes the group's GPS arrival stamps but keeps its score stamps.
- Accept the confidence labels (Good / Indicative / Low / No data) and their thresholds.
