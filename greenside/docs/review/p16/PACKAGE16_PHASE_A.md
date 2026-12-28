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
  ten earlier rounds of the same kind and length, and needs three. Simulator is compared only with simulator. A difference
  is said only when it is big enough to mean something. At most three things better and three to work on. Nothing recorded
  is said as "Not recorded", never as zero. A scramble has no personal report.
- **Course Intelligence:** `docs/GSS_COURSE_INTELLIGENCE.md`. No figure under five rounds by three golfers.

## Privacy rules

- The round report is worked out on the golfer's phone and sent nowhere.
- Course Intelligence gives totals only, and leaves out private rounds and rounds shared for pace.
- **Report an issue** sends the words written, a screenshot only if one is added, and a fixed list shown before sending:
  app version, screen, device and browser type, course and layout, map and scoring status. Never the position, round code,
  names, messages or credentials. Passwords, e-mail, phone numbers and links typed into the text are removed by
  the server before anything is stored. The reporter is kept only as a one-way code. The location data inside a photo is removed.
- Kept: reports 180 days, app errors 60 days, screenshots 45 days, with a ceiling on each. The same person sending the same
  words within a day counts once. 6 reports in 10 minutes and 20 a day each.

## Defects found in the live version

`docs/GS2_STABILIZATION.md`. S1, a privacy defect, was released alone on the owner's
authorization.

## Test evidence (this candidate, on this machine, once)

- Worker and calculation suites under full processor load: 268 files. One failure: the new Course Intelligence address was
  missing from the cross-tenant access table. Added; that suite is 693 / 0.
- Browser gates: 157 files, 39,047 checks, 0 failing. Chromium only.
- Package 16's own: calculation 37, 42 and 34; running app 49, 53 and 47. Type check: no new error.

- After that run: the order of held changes (S4) was fixed and three tests corrected. Run again here: 8 queue suites and 25 scoring,
  offline and Cup browser gates (1,835 checks), 0 failing. Then everything on GitHub for `6467819`: green.

## Performance and infrastructure

No new service, object class, migration, paid interface or timer. The round report asks the server only which course records
are the same one, once. Course Intelligence is read when opened or refreshed, never repeated by itself. Issues use four small
tables in the existing course catalog object, swept when used.

## Remaining limits

- Not tried on a physical iPhone. Real clubs have few recorded fairways and putts, so many figures will say how many more
  rounds are needed; that is intended.
- Club distances from tracked shots stay on one phone and can mix golfers on a shared phone (S3). First step of Phase B.
- League, Ryder Cup and outing boards are not on the clubhouse screen (Phase C).
