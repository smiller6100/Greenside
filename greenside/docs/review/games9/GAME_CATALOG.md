# GS2 Game Catalog — implementation register (GAMES9)

Source of truth: `src/lib/games/catalog.ts` (`GAMES`). This register is generated from that module
(`node <dump script> games9_bundle.mjs`), so every "playable" claim below is the same boolean the app uses.

A game is **playable in a context only when all six pillars exist there**: engine, input, handicap,
results, UX and tests (`isPlayable(def, ctx)`). Anything missing a pillar is listed honestly as
**not playable** and is never offered in a picker. Points only — no wagering, no stakes in the catalog.

Contexts: `everyday` (casual round, Home setup + Edit round), `outing`, `league`, `tournament`
(test-env gated), `cup` (Ryder Cup). Non-everyday pillars point at the EXISTING engines that already
deliver that format there (leagueCore / leagueMatch / tournament / tourTeams / cup / golf.ts); GAMES9
did not change those engines.

## Summary

| | Count |
|---|---|
| Games registered (memo §9: Individual, Match, Team, Social/side) | 38 |
| Playable in at least one context | 30 |
| Playable in an everyday round (new searchable picker) | 25 |
| Registered but not playable (a pillar is missing) | 8 |

Phase 1 (this package, everyday): all 25 everyday games above are wired end to end — picker, settings,
scoring through `scoreGame`, leaderboard tab, stored on the round DO.
Phase 2 (next): wire the same picker/`scoreGame` into league event config (LGSCHED9) and outing scoring
assignment; align outing best-N handicaps to Appendix C (outing engine uses full Course Handicap today).
Phase 3: games that need new input UX — team-ball entry for everyday scrambles/alternate shot/greensomes/
Chapman, Texas-scramble drive counts, shamble, longest putt, mystery hole draw.

## Handicap allowances (WHS Rules of Handicapping, Appendix C)

usga.org / randa.org could not be fetched from this environment on 2026-12-18 (proxy 403, same as WHS8
on 2026-12-17). Values marked **confirmed** match the reviewer-confirmed list already used in
`src/lib/whs.ts` (`WHS_ALLOWANCES`): individual stroke play 95%, singles match 100%, four-ball stroke 85%,
four-ball match 90%, foursomes 50% of combined, scramble 2 = 35/15, scramble 4 = 25/20/15/10.
Values marked **(unconfirmed)** are the commonly published Appendix C recommendations (Stableford, Par/Bogey,
Maximum Score 95%; best 1/2/3 of 4 = 75/85/100%; greensomes and Chapman 60/40) and carry
`confirmed:false` in the catalog until a reviewer verifies them against the official text.
"App C (applied)" = an Appendix C figure applied to a game Appendix C does not name (e.g. Nassau uses the
singles/four-ball match figure). "GS2 custom" = not in Appendix C; the settings sheet labels it
"GS2 custom (not in Appendix C)". Everyday rounds keep the WHS8 casual default of 100% where stated.

## Register

Columns: engine / input / results / UX = pillar present in the first registered context;
"Playable in" = contexts where all six pillars exist.

| Game (`id`) | Family | Players | Input | Handicap allowance | Engine | Input UX | Results | Picker UX | Playable in | Rule variants exposed |
|---|---|---|---|---|---|---|---|---|---|---|
| Net stroke play (`stroke-net`) | individual | Any number | strokes | 95% App C; everyday 100% | yes | yes | yes | yes | everyday, league, tournament, outing | Handicap allowance: 100/95/90/85/80; Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Gross stroke play (`stroke-gross`) | individual | Any number | strokes | none | yes | yes | yes | yes | everyday, league, tournament, outing | Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Stableford (`stableford`) | individual | Any number | strokes | 95% App C (unconfirmed); everyday 100% | yes | yes | yes | yes | everyday, league | Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80; Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Modified Stableford (`stableford-modified`) | individual | Any number | strokes | 95% App C (unconfirmed); everyday 100% | yes | yes | yes | yes | everyday | Scoring: Net/Gross; Points; Handicap allowance: 100/95/90/85/80; Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Quota (`quota`) | individual | Any number | strokes | 100% GS2 custom | yes | yes | yes | yes | everyday | Quota base: 36/39; Points; Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Chicago (`chicago`) | individual | Any number | strokes | 100% GS2 custom | yes | yes | yes | yes | everyday | Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Par / Bogey (`par-bogey`) | individual | Any number | strokes | 95% App C (unconfirmed); everyday 100% | yes | yes | yes | yes | everyday | Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80; Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Maximum Score (`max-score`) | individual | Any number | strokes | 95% App C (unconfirmed); everyday 100% | yes | yes | yes | yes | everyday | Maximum: Net double bogey/Par + 3/Double par/8/10; Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80; Ties: Share the position/Card-off (last 9, 6, 3, 1) |
| Singles match play (`match-singles`) | match | 2 golfers, teams of 1 | strokes | 100% App C | yes | yes | yes | yes | everyday, league, tournament, cup | Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80 |
| Four-ball match play (`match-fourball`) | match | 4 golfers, teams of 2 | strokes | 90% App C | yes | yes | yes | yes | everyday, league, tournament, cup | Teams; Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80 |
| Foursomes match play (`match-foursomes`) | match | 4 golfers, teams of 2 | team-ball | 50% App C | yes | yes | yes | yes | tournament, cup | - |
| Nassau (`nassau`) | match | 2 or 4 golfers, teams of 2 | strokes | auto 100% App C (applied) | yes | yes | yes | yes | everyday | Teams; Overall match: 1 point/2 points; Level segment: Halved/Hardest hole won; Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80 |
| Round robin (`round-robin`) | match | 3 or 4 golfers | strokes | 100% App C (applied) | yes | yes | yes | yes | everyday | Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80 |
| Nine Points (`nine-points`) | match | 3 golfers | strokes | 100% GS2 custom | yes | yes | yes | yes | everyday | Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80 |
| 6-6-6 (`six-six-six`) | match | 4 golfers | strokes | 90% App C (applied) | yes | yes | yes | yes | everyday | Points for: Each hole won/Each six-hole match won; Scoring: Net/Gross; Handicap allowance: 100/95/90/85/80 |
| 2-person scramble (`scramble-2`) | team | Teams of 2, teams of 2 | team-ball | 35/15% App C | yes | yes | yes | yes | tournament, outing | - |
| 3-person scramble (`scramble-3`) | team | Teams of 3, teams of 3 | team-ball | % GS2 custom (unconfirmed) | yes | yes | yes | yes | **not playable** | - |
| 4-person scramble (`scramble-4`) | team | Teams of 4, teams of 4 | team-ball | 25/20/15/10% App C | yes | yes | yes | yes | tournament, outing | - |
| Texas scramble (`texas-scramble`) | team | Teams of 4, teams of 4 | team-ball, drive-count | % GS2 custom (unconfirmed) | no | no | no | no | **not playable** | - |
| Shamble (`shamble`) | team | Teams of 2 to 4, teams of 4 | strokes | % GS2 custom (unconfirmed) | no | no | no | no | **not playable** | - |
| Better ball (four-ball) (`better-ball`) | team | Teams of 2, teams of 2 | strokes | 85% App C | yes | yes | yes | yes | everyday, tournament | Teams; Scoring: Net/Gross; Handicap allowance: 100/90/85/80/75 |
| Best 1 of 4 (`best-1-of-4`) | team | Teams of 4, teams of 4 | strokes | 75% App C (unconfirmed) | yes | yes | yes | yes | everyday, outing | Scoring: Net/Gross; Handicap allowance: 100/90/85/80/75 |
| Best 2 of 4 (`best-2-of-4`) | team | Teams of 4, teams of 4 | strokes | 85% App C (unconfirmed) | yes | yes | yes | yes | everyday, outing | Scoring: Net/Gross; Handicap allowance: 100/90/85/80/75 |
| Best 3 of 4 (`best-3-of-4`) | team | Teams of 4, teams of 4 | strokes | 100% App C (unconfirmed) | yes | yes | yes | yes | everyday | Scoring: Net/Gross; Handicap allowance: 100/90/85/80/75 |
| Team aggregate (`aggregate`) | team | Teams of 2 or 4, teams of 2 | strokes | auto 95% GS2 custom | yes | yes | yes | yes | everyday, tournament | Team size: 2/4; Teams; Scoring: Net/Gross; Handicap allowance: 100/95/90/85 |
| Alternate shot (foursomes stroke play) (`alternate-shot`) | team | Teams of 2, teams of 2 | team-ball | 50% App C | no | no | no | no | **not playable** | - |
| Greensomes (`greensomes`) | team | Teams of 2, teams of 2 | team-ball | 60/40% App C (unconfirmed) | no | no | no | no | **not playable** | - |
| Chapman / Pinehurst (`chapman`) | team | Teams of 2, teams of 2 | team-ball | 60/40% App C (unconfirmed) | no | no | no | no | **not playable** | - |
| Irish four-ball (`irish-fourball`) | team | Teams of 4, teams of 4 | strokes | 85% App C (applied) (unconfirmed) | yes | yes | yes | yes | everyday | Handicap allowance: 100/90/85/80/75 |
| Skins (gross) (`skins-gross`) | side | 2 or more | strokes | none | yes | yes | yes | yes | everyday, tournament | Tied holes: Carry over/No skin; Validation: Off/Back it up next hole |
| Skins (net) (`skins-net`) | side | 2 or more | strokes | 100% GS2 custom | yes | yes | yes | yes | everyday, tournament, outing | Tied holes: Carry over/No skin; Validation: Off/Back it up next hole; Handicap allowance: 100/90/85/80 |
| Wolf (`wolf`) | side | 3 or 4 golfers | strokes, wolf-pick | 100% GS2 custom | yes | yes | yes | yes | everyday | - |
| Vegas (`vegas`) | side | 4 golfers, teams of 2 | strokes | 100% GS2 custom | yes | yes | yes | yes | everyday | Teams; Birdie flip: On/Off; Scoring: Net/Gross; Handicap allowance: 100/90/80 |
| Bingo Bango Bongo (`bbb`) | side | 2 or more | bbb-awards | none | yes | yes | yes | yes | everyday | - |
| Closest to the pin (`ctp`) | side | Field | distance | none | yes | yes | yes | yes | outing | - |
| Longest drive (`longest-drive`) | side | Field | distance | none | yes | yes | yes | yes | outing | - |
| Longest putt (`longest-putt`) | side | Field | putt-length | none | no | no | no | no | **not playable** | - |
| Mystery hole (`mystery-hole`) | side | Field | strokes, mystery-draw | none | no | no | no | no | **not playable** | - |

## Why each non-playable game is not playable

| Game | Missing pillar | What is needed |
|---|---|---|
| 3-person scramble | handicap | Appendix C has no 3-person scramble figure; GS2 will not invent one silently. Outing (gross) engine exists. |
| Texas scramble | engine, input, handicap | Team ball entry plus per-golfer drive-count tracking in the Hole view. |
| Shamble | engine, input, handicap | Per-hole "drive chosen" marker, then best-ball engine on individual scores. |
| Alternate shot (stroke) | input (everyday), engine | Team-ball entry in an everyday round (exists only for tournaments via teamBall.ts as match play). |
| Greensomes / Chapman | input, engine, confirmed handicap | Team-ball entry; 60/40 allowance unconfirmed. |
| Longest putt | input | A putt-length entry sheet (contest sheet only supports CTP / long drive). |
| Mystery hole | input | A hidden-draw mechanism revealed after play. |

## Ties

Individual stroke formats: "Share the position" (T2) or card-off on last 9, 6, 3, 1 (configurable).
Match formats: halved matches share points; Nassau level segment halved or hardest-hole-won.
Skins: carry over or no skin; optional validation (winner must at least tie the next hole).
Team formats: shared positions.

## Legacy compatibility

Wolf and Bingo Bango Bongo reuse the existing Round `games` flags and Hole-view input, so old SPAs keep
showing them. Legacy-only side games already stored on rounds (nines, sixes, vegas, nassau, bestball from
the old Games disclosure) are preserved as "(classic)" sides in Edit round and never silently dropped.
