# Package 16, Phase A: premium golf and course intelligence

**Status:** built and tested on the development branch. **Not deployed.** Production stays on
Package 15 (`bb26492`), plus the small privacy fix `fab7f60` released alone.
Phase B and C are plans only (`docs/ROADMAP_FUTURE.md`). Not tested on a physical iPhone.

## Every capability, checked against the product directive

| Capability | Before | Problem it solves, and for whom | Decision |
|---|---|---|---|
| Round report | Partial: a finished round had its card and separate statistics | The golfer had to work out what the numbers meant | **Built.** Score, record, what was better, what cost shots, best and average at this course. The figures behind it open on request; the scorecard starts within the first phone screen |
| Course Intelligence | Partial: pace reports and a simple hole average | The professional could not see which holes, tees or groups of golfers need attention | **Built,** in Reports. Starts with six figures and "Holes to look at" |
| Report an issue | New | A golfer or staff member had no way to say something is wrong; the owner heard by text message | **Built.** One row in Settings, in the hole tools and in the Course Management menu |
| Issue management | Partial: Mapping Center for course data only | Scoring, sync and app errors had no list | **Built** in Platform Administration. Course data stays in the Mapping Center: a map report opens one task there, never a second queue |
| Issue button in the End round sheet | New | None that the other places do not already solve | **Removed:** ending a round is only about the round |
| Separate Hardest and Easiest panels, Events and Three-putts tiles, two event filters | New | Repeated what the same screen already said | **Removed or merged** |
| Smart Caddie improvements, saved shots | Partial | See Phase B | **Planned** |
| Clubhouse, printing, waitlist, templates | Partial | See Phase C | **Planned** |
| Strokes gained, wearables, elevation, course ownership, billing, camera Shot Tracker, Swing Sim | Mostly new | See the roadmap | **Deferred** |

After the directive the finished-round report is about half its earlier height, and Course Intelligence on a phone starts with
three choices, six figures and six holes. On a desktop the six figures are one row.

## Before and after

`compare/round_report.jpg`, `compare/course_reports.jpg`, `compare/course_reports_desktop.jpg`, `compare/settings.jpg`,
`compare/administration.jpg`. "Before" is the live version, built from its own commit. More sizes, and dark: `report/`, `intel/`,
`issues/`.

## Calculation rules

- **Round report** (`src/lib/roundReport.ts`): fixed rules on the golfer's own finished rounds. "Usual" is the average of up to
  ten earlier rounds of the same length, stroke play, and needs five that recorded that very thing and enough chances in them.
  Nine holes, eighteen, partial rounds, match play and simulator are never compared with each other. A difference is said only when it is
  larger than that golfer's own ordinary swing. "Cost you the most" is only said of the par that lost the most strokes in all;
  the highest average is "your toughest". The course comparison needs the same course and the same nines. At most three things better and three to work on. Nothing recorded
  is said as "Not recorded", never as zero. A scramble has no personal report.
- **Course Intelligence:** `docs/GSS_COURSE_INTELLIGENCE.md`. No figure under five different rounds by three golfers.

## Privacy rules

- The round report is worked out on the golfer's phone and sent nowhere.
- Course Intelligence gives totals only, and leaves out private rounds and rounds shared for pace.
- **Report an issue** sends the words written, a screenshot only if one is added (the sheet says that it shows everything on the
  screen, who can open it and for how long), and a fixed list shown line for line before sending: app version, screen, device and
  browser type, course, layout and hole, map and scoring status. Anything that is not one of the app's own values is dropped.
- **An app error** sends its kind, the app file and position, and the version. Its message is never sent: it can quote what was on
  the screen.
- Never sent by the app: position, round code, names, messages or credentials. Passwords, e-mail, phone numbers and links typed into the text are removed by
  the server before anything is stored. The reporter is kept only as a one-way code. The location data inside a photo is removed.
- Kept: reports 180 days, app errors 60 days, screenshots 45 days, history of an issue 40 lines and a year, with a ceiling on each.
  The limit holds on every read, also from a kept address, and a timer deletes when nobody looks. Titles, keys and map tasks
  hold no golfer's words after that. The same person sending the same words within a day counts once. 6 reports in 10 minutes and 20 a day each.

## Defects found in the live version

`docs/GS2_STABILIZATION.md`. S1, a privacy defect, was released alone on the owner's
authorization.

## Review corrections (after `6467819`)

The new tests, run on `6467819` with only a settable clock and a mid-request trigger added: **64 checks fail** (12, 29 and 23; a few of
them only because an answer has a new shape). On this version all pass.

| # | Root cause in `6467819` | Correction | Proof (before / after) |
|---|---|---|---|
| 1 Statistics | The minimum counted **holes** for fairways, greens and putts, so one or four rounds could show a figure. Scrambles and Ryder Cups were missing from the event list. "Events" looked filtered but was not | Every figure carries its number of different rounds and golfers, in every period, hole, tee, handicap range, layout and event. All events can be chosen; those without own scorecards say why there is no average. "All club activity" says what it covers. With too few rounds one line replaces a page of dashes | `worker/p16_intel_test.mjs` U4, U9, U15, U17 |
| 2 Identity | Rounds joined a course by name; a layout was its hole numbers, so three nines numbered 1 to 9 were one | One rule for Stats, round report, club reports, leagues and issues (`src/lib/playedLayout.ts`): record, or name with place; nines by name and order; unknown stays by itself. Rounds, imported cards and league weeks now keep their place and nines | U7, U16, U18, R9; report test G; `worker/ws_h_stats_test.mjs` |
| 3 Round report | "Usual" from three rounds, rates of nine and eighteen holes mixed, match play compared, the highest average called the biggest cost | See the rules above. A Scorecard button under the score. Strokes are not said twice | `worker/p16_report_test.mjs`, `ux/p16_report_app_test.mjs` |
| 4 Privacy | Consent was read again, and then the server waited once more (aliases) before answering; staff access was read only at the start. The screen kept the last report after a refusal | Consent and staff access are the last read before the answer. The screen forgets on refusal, sign-out, another account or another club; only a lost connection or a server fault keeps the last reading, marked | R6, R7 (withdrawn and removed in mid-request), R8; `ux/p16_intel_app_test.mjs` |
| 5 Issues | Old pictures and reports were deleted only when the list was opened. Error messages were sent as text. Holes were only numbers; the map task always opened the 18-hole layout | Limits on every read and by a timer. Errors send a kind, never a message. Issues, map tasks and links hold the physical hole (White 3) and open it, on the map or marked in the scorecard. A course or nine that is not known stays in Issues for a person; no task is guessed | `worker/p16_issues_test.mjs` U2 to U4, R7, R10 to R13; `ux/p16_issues_app_test.mjs` C, E |

**Older data** (`worker/p16_rollback_test.mjs`): one storage, the live version `fab7f60`, this version, `fab7f60` again and this version
again. Rounds, league weeks and courses are the same throughout. The new timer, due while the older version runs, does nothing there but one line
in the server log. A round without a town or record now stands by itself in Stats; it is not lost. League weeks saved before this version
at a course with several named nines are listed as "Nines not recorded".

**Test evidence of the corrected candidate,** once, on this machine: worker and calculation suites under full processor load, 270 files, 15,430 checks,
0 failing; browser gates, 157 files, 39,060 checks, 0 failing (Chromium only); type check, no new error. Package 16's own: calculation 77, 57, 49 and 16;
running app 57, 54 and 51. Picture: `compare/review_corrections.jpg`.

## Final corrections (after `95e60a3`)

The new and changed checks, run on `95e60a3`: **24 fail** (round report 14, course intelligence 6, issues 2, Stats 2). On this version all pass.

| # | Root cause in `95e60a3` | Correction | Proof |
|---|---|---|---|
| 1 Incomplete rounds | A round was "nine holes" when it had nine scores, whichever holes they were | One rule for a complete round, the one the handicap has: whole nines of the card (`history.wholeHoles`). It decides Stats averages, all round records, the round report, simulator bests and what friends see. An incomplete round keeps its scores, its own report and its figures by hole; it is compared with nothing and holds no record. A first eagle is one hole and still counts | Report tests Z1 to Z3, X1; running app 4b |
| 1b Same holes | Found on the way: on an eighteen-hole card the front and the back nine were "the same holes" at a course | The holes that were played are compared, not the card | Z4 |
| 2 Unknown courses | Rounds with only a name shared one key per name. An unknown course or layout was held under its event, so the rounds of one tournament, or the groups of one league week, were added up | A name alone gives no key. Such a round is a course, or a layout, of its own, shown with its day. Records, merged records, and name with place join as before. All scores stay in the golfer's own averages and bests | Report tests Y1, Y2; course intelligence U18 to U20 |
| 3 Issue titles | The first line of the first report was copied into the issue and stayed when that report expired and newer ones remained; so did a typed course name | Nothing a person wrote is stored on the issue. The title, and a course the catalog does not know, are read from the oldest report still kept, else "Map problem". Counts, dates, place, state and task stay | Issues test R14 |

Older checks that asserted the old rules were changed, not removed: a bare name used to filter Stats, and a league week used to be one unknown layout.

**Test evidence of the final candidate,** once, on this machine: worker and calculation suites under full processor load, 270 files, 15,461 checks,
0 failing. Browser gates, 157 files (Chromium only): 156 passed and one failed, `stats_fairway_test`: its two Wanaki rounds had only a name
and were expected to be one course, which is the behaviour removed above. They now carry their town; no check was changed, and it passes.
Speed: club report at its limit 0.14 s, round report 5 ms and Stats 10 ms with 500 saved rounds.

## Test evidence of the first candidate, `6467819`

- Worker and calculation suites under full processor load: 268 files. One failure: the new Course Intelligence address was
  missing from the cross-tenant access table. Added; that suite is 693 / 0.
- Browser gates: 157 files, 39,047 checks, 0 failing. Chromium only.
- Package 16's own: calculation 37, 42 and 34; running app 49, 53 and 47. Type check: no new error.

- After that run: the order of held changes (S4) was fixed and three tests corrected. Run again here: 8 queue suites and 25 scoring,
  offline and Cup browser gates (1,835 checks), 0 failing. Then everything on GitHub for `6467819`: green.

## Performance and infrastructure

No new service, object class, migration or paid interface. One timer, in the existing course catalog object, only while reports are kept.
Measured here: the round report takes 5 ms with 500 saved rounds; a club report at its limit (80 events, 5,760 cards) 0.22 s, was 0.65 s in
`6467819`, and its answer is 20 kB. The round report asks the server only which course records
are the same one, once. Course Intelligence is read when opened or refreshed, never repeated by itself. Issues use four small
tables in the existing course catalog object, swept when used.

## Remaining limits

- A round that only has a course name can be chosen in Stats by its day, not together with others of that name. Picking the course from the list, or
  adding its town, makes it a known course.
- In a league week whose course has several nines and did not record which, no course figure can be shown; the week still counts as activity.

- Not tried on a physical iPhone: `IPHONE_CHECKLIST.md`. All browser tests are Chromium on a computer.
- A screenshot is not looked at by GS2 before it is sent; the golfer is told what it may show. Free text is cleaned of passwords, addresses,
  numbers and links, but a name someone types stays until the report expires.
- Real clubs have few recorded fairways and putts, so many figures will not be shown yet; that is
  intended.
- Club distances from tracked shots stay on one phone and can mix golfers on a shared phone (S3). First step of Phase B.
- League, Ryder Cup and outing boards are not on the clubhouse screen (Phase C).
