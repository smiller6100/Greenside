# PERF8 benchmark: before vs after

before: 2026-12-18T00:12:55.133Z (75da8c4 (base dist snapshot; harness at b0756ef)) · after: 2026-12-18T01:05:04.903Z (3ee6d4b) · 5 runs per cell · median / p95 in ms

## Load (navigation -> meaningful content)

| Scenario | Profile | Cache | before med | before p95 | after med | after p95 | Δ med | JS kB (before → after, compressed) | CLS (before → after) | API (before → after) |
|---|---|---|---|---|---|---|---|---|---|---|
| home | none | cold | 62 | 114 | 56 | 83 | −10% | 351 → 189 | 0 → 0 | 1 → 1 |
| home | none | warm | 60 | 61 | 39 | 51 | −35% | 351 → 189 | 0 → 0 | 1 → 1 |
| home | cpu4 | cold | 193 | 202 | 187 | 190 | −3% | 351 → 189 | 0 → 0 | 1 → 1 |
| home | cpu4 | warm | 118 | 128 | 124 | 126 | +5% | 351 → 189 | 0 → 0 | 1 → 1 |
| home | mobile | cold | 2499 | 2509 | 1368 | 1379 | −45% | 351 → 136 | 0 → 0 | 1 → 1 |
| home | mobile | warm | 2439 | 2446 | 1421 | 1442 | −42% | 351 → 136 | 0 → 0 | 1 → 1 |
| round_open | none | cold | 92 | 103 | 83 | 97 | −10% | 574 → 413 | 0.081 → 0.081 | 5 → 4 |
| round_open | none | warm | 58 | 61 | 64 | 73 | +10% | 574 → 413 | 0.083 → 0.084 | 5 → 4 |
| round_open | cpu4 | cold | 288 | 315 | 306 | 312 | +6% | 574 → 413 | 0.081 → 0.083 | 5 → 4 |
| round_open | cpu4 | warm | 160 | 182 | 186 | 194 | +16% | 574 → 413 | 0.087 → 0.088 | 5 → 4 |
| round_open | mobile | cold | 2895 | 2906 | 2374 | 2380 | −18% | 351 → 190 | 0.078 → 0.078 | 5 → 4 |
| round_open | mobile | warm | 2443 | 2450 | 1962 | 1966 | −20% | 362 → 200 | 0.079 → 0.079 | 5 → 4 |
| round_hole | none | cold | 101 | 103 | 87 | 90 | −14% | 574 → 413 | 0.084 → 0.084 | 5 → 4 |
| round_hole | none | warm | 101 | 109 | 103 | 115 | +2% | 574 → 413 | 0.083 → 0.089 | 5 → 4 |
| round_hole | cpu4 | cold | 306 | 352 | 332 | 363 | +8% | 574 → 413 | 0.089 → 0.089 | 5 → 4 |
| round_hole | cpu4 | warm | 152 | 161 | 168 | 314 | +11% | 574 → 413 | 0.092 → 0.093 | 5 → 4 |
| round_hole | mobile | cold | 2933 | 2943 | 2408 | 2413 | −18% | 362 → 200 | 0.084 → 0.084 | 5 → 4 |
| round_hole | mobile | warm | 2456 | 2458 | 1989 | 1994 | −19% | 362 → 200 | 0.085 → 0.085 | 5 → 4 |
| history | none | cold | 68 | 71 | 82 | 90 | +21% | 351 → 123 | 0.101 → 0.009 | 2 → 2 |
| history | none | warm | 56 | 59 | 45 | 47 | −20% | 351 → 123 | 0 → 0 | 2 → 2 |
| history | cpu4 | cold | 231 | 235 | 261 | 268 | +13% | 351 → 123 | 0.101 → 0.009 | 2 → 2 |
| history | cpu4 | warm | 127 | 128 | 117 | 132 | −8% | 351 → 123 | 0 → 0 | 2 → 2 |
| history | mobile | cold | 2528 | 2538 | 1626 | 1637 | −36% | 351 → 123 | 0.101 → 0.009 | 2 → 2 |
| history | mobile | warm | 2438 | 2454 | 1311 | 1315 | −46% | 351 → 123 | 0 → 0 | 2 → 2 |
| stats | none | cold | 77 | 78 | 71 | 73 | −8% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | none | warm | 60 | 65 | 53 | 54 | −12% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | cpu4 | cold | 254 | 264 | 284 | 292 | +12% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | cpu4 | warm | 131 | 140 | 144 | 150 | +10% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | mobile | cold | 2553 | 2567 | 1637 | 1651 | −36% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | mobile | warm | 2437 | 2441 | 1529 | 1543 | −37% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| cup | none | cold | 81 | 97 | 77 | 98 | −5% | 351 → 210 | 0 → 0 | 2 → 2 |
| cup | none | warm | 63 | 70 | 54 | 68 | −14% | 351 → 210 | 0 → 0 | 1 → 1 |
| cup | cpu4 | cold | 260 | 269 | 278 | 290 | +7% | 351 → 210 | 0 → 0 | 2 → 2 |
| cup | cpu4 | warm | 142 | 146 | 160 | 165 | +13% | 351 → 210 | 0 → 0 | 1 → 1 |
| cup | mobile | cold | 2747 | 2794 | 2341 | 2345 | −15% | 351 → 210 | 0 → 0 | 2 → 2 |
| cup | mobile | warm | 2624 | 2634 | 2252 | 2261 | −14% | 351 → 210 | 0 → 0 | 1 → 1 |
| leagues | none | cold | 62 | 69 | 65 | 65 | +5% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | none | warm | 55 | 58 | 54 | 58 | −2% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | cpu4 | cold | 186 | 199 | 217 | 246 | +17% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | cpu4 | warm | 118 | 122 | 130 | 139 | +10% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | mobile | cold | 2489 | 2493 | 1894 | 1900 | −24% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | mobile | warm | 2438 | 2441 | 1844 | 1856 | −24% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| course_mgmt | none | cold | 64 | 67 | 71 | 86 | +11% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | none | warm | 57 | 65 | 58 | 61 | +2% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | cpu4 | cold | 196 | 224 | 248 | 259 | +27% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | cpu4 | warm | 123 | 124 | 159 | 179 | +29% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | mobile | cold | 2497 | 2508 | 2156 | 2169 | −14% | 351 → 207 | 0 → 0 | 4 → 4 |
| course_mgmt | mobile | warm | 2445 | 2465 | 2093 | 2097 | −14% | 351 → 207 | 0 → 0 | 4 → 4 |
| tour_watch | none | cold | 61 | 74 | 58 | 66 | −5% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | none | warm | 61 | 74 | 44 | 46 | −28% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | cpu4 | cold | 194 | 205 | 193 | 193 | −1% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | cpu4 | warm | 119 | 131 | 129 | 142 | +8% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | mobile | cold | 2495 | 2515 | 1622 | 1624 | −35% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | mobile | warm | 2433 | 2435 | 1573 | 1576 | −35% | 351 → 140 | 0 → 0 | 0 → 0 |
| club_tv | none | cold | 73 | 89 | 61 | 67 | −16% | 351 → 146 | 0.001 → 0 | 0 → 0 |
| club_tv | none | warm | 67 | 74 | 45 | 61 | −33% | 351 → 146 | 0 → 0 | 0 → 0 |
| club_tv | cpu4 | cold | 227 | 274 | 214 | 230 | −6% | 351 → 146 | 0.001 → 0.001 | 0 → 0 |
| club_tv | cpu4 | warm | 139 | 302 | 140 | 147 | +1% | 351 → 146 | 0.001 → 0 | 0 → 0 |
| club_tv | mobile | cold | 2503 | 2519 | 1711 | 1716 | −32% | 351 → 146 | 0.001 → 0.001 | 0 → 0 |
| club_tv | mobile | warm | 2442 | 2452 | 1673 | 1682 | −31% | 351 → 146 | 0 → 0 | 0 → 0 |

## Interaction (real tap -> visible feedback, in-page)

| Interaction | Profile | before med | before p95 | after med | after p95 | Δ med | Notes (after) |
|---|---|---|---|---|---|---|---|
| hole_to_card | none | 22 | 23 | 16 | 19 | −27% |  |
| cell_to_editor | none | 17 | 23 | 14 | 14 | −18% |  |
| editor_score | none | 15 | 20 | 13 | 14 | −13% |  |
| editor_done_to_cell | none | 13 | 16 | 14 | 14 | +8% |  |
| card_to_hole | none | 111 | 121 | 14 | 14 | −87% | map rebuilt 0/5; pan kept 5/5 (before: map rebuilt 5/5; pan kept 0/5) |
| board_to_play | none | 18 | 19 | 14 | 14 | −22% |  |
| history_open_cup | none | 23 | 29 | 17 | 17 | −26% |  |
| home_to_round | none | 51 | 64 | 44 | 53 | −14% |  |
| hole_to_card | cpu4 | 83 | 86 | 66 | 67 | −20% |  |
| cell_to_editor | cpu4 | 78 | 93 | 46 | 54 | −41% |  |
| editor_score | cpu4 | 58 | 74 | 32 | 36 | −45% |  |
| editor_done_to_cell | cpu4 | 46 | 48 | 22 | 23 | −52% |  |
| card_to_hole | cpu4 | 198 | 207 | 25 | 27 | −87% | map rebuilt 0/5; pan kept 5/5 (before: map rebuilt 5/5; pan kept 0/5) |
| board_to_play | cpu4 | 53 | 54 | 44 | 45 | −17% |  |
| history_open_cup | cpu4 | 85 | 90 | 80 | 86 | −6% |  |
| home_to_round | cpu4 | 150 | 157 | 145 | 164 | −3% |  |

## Chunks (compressed)

| | before | after |
|---|---|---|
| Entry JS (gzip kB) | 351 | 123 |
| Entry JS (brotli kB) | 286 | 106 |
| Entry CSS (gzip kB) | 68 | 68 |
| JS chunks | 9 | 61 |
| All JS (gzip kB) | 600 | 627 |

### after chunk list

| Chunk | raw kB | gzip kB | brotli kB |
|---|---|---|---|
| maplibre-gl-BOZ7jM1z.js | 783 | 212 | 177 |
| index-YD9Dy6tT.js | 385 | 123 | 106 |
| index-L5ZV4kax.css | 393 | 68 | 55 |
| CourseMgmt-I_l4T-Nt.js | 154 | 44 | 38 |
| Cup-CPbJz4Ep.js | 136 | 42 | 36 |
| Round-DBAI4y9S.js | 79 | 24 | 21 |
| Tournament-VAhf0WQh.js | 71 | 21 | 18 |
| Leagues-D8tIjApL.js | 62 | 18 | 16 |
| TourManage-Cla_e_b_.js | 52 | 16 | 14 |
| useHoleGps-rygbN3RB.js | 42 | 15 | 14 |
| HoleMapGL-iEQP6uA-.js | 29 | 10 | 9 |
| ImportRound-DhFXArBd.js | 25 | 9 | 8 |
| maplibre-gl-CuCRB34y.css | 64 | 9 | 7 |
| Stats-BhtLRfHB.js | 22 | 7 | 7 |
| TourSetup-DGNGq5E5.js | 23 | 7 | 6 |
| MyBag-BY6j8Vl1.js | 17 | 6 | 5 |
| PaceTvBoard-CDyxsPO5.js | 15 | 6 | 5 |
| TourPrimitives-DGauZbFS.js | 17 | 6 | 5 |
| index-B4JniUiT.js | 16 | 6 | 5 |
| Profile-JLqTa8tV.js | 18 | 5 | 5 |
| PublicSignup-D8jpfQQr.js | 16 | 5 | 4 |
| ScoreEditor-DDQCMtSL.js | 16 | 5 | 5 |
| CommishPanel-D07KsI-j.js | 10 | 4 | 3 |
| OutingDash-WAh86TAE.js | 12 | 4 | 4 |
| tournamentApi-mHH0h9XM.js | 11 | 4 | 3 |
| leagues-Cvjsy8-f.js | 7 | 3 | 2 |
| CourseMapGL-D-zxTcTE.js | 4 | 2 | 1 |
| GroupCheckin-BT9Tai5M.js | 7 | 2 | 2 |
| JoinOuting-BT0YPNse.js | 6 | 2 | 2 |
| OrgTournaments-S3HneGVf.js | 5 | 2 | 2 |
| PaceShare-Bv98A5cC.js | 5 | 2 | 2 |
| PublicBoard-LeMCsbpb.js | 5 | 2 | 1 |
| facilityComp-CljZ28Ot.js | 3 | 2 | 1 |
| index-C4FLxICd.js | 4 | 2 | 2 |
| useSpectLive-odLCJQ58.js | 5 | 2 | 2 |
| ClubTv-CZU6LEtf.js | 2 | 1 | 1 |
| Friends-BgdbyPgU.js | 4 | 1 | 1 |
| LeagueReadiness-lv6d_GoK.js | 2 | 1 | 1 |
| TourWatch-CG4aTDbA.js | 2 | 1 | 1 |
| handicap--dyNgWtj.js | 2 | 1 | 1 |
| org-XXs7qXGF.js | 5 | 1 | 1 |
| tourT6-BBgjZaoJ.js | 3 | 1 | 1 |
| calendar-iKQnb8j2.js | 0 | 0 | 0 |
| chevron-up-CbfH8n7b.js | 0 | 0 | 0 |
| clipboard-list-DxVfLTWW.js | 1 | 0 | 0 |
| copy-M7NFY-cy.js | 0 | 0 | 0 |
| crosshair-ByBjbGdL.js | 1 | 0 | 0 |
| eye-HfUCURyC.js | 0 | 0 | 0 |
| grip-vertical-CHRx9rz7.js | 1 | 0 | 0 |
| link-2-BiwTjlCU.js | 0 | 0 | 0 |
| lock-open-elk-zIts.js | 0 | 0 | 0 |
| log-in-DqHG0Kk7.js | 0 | 0 | 0 |
| log-out-CNryKlgQ.js | 0 | 0 | 0 |
| mail-zrB_8l-o.js | 0 | 0 | 0 |
| pencil-BLAPzdZm.js | 0 | 0 | 0 |
| send-n1nGGxh3.js | 0 | 0 | 0 |
| sliders-horizontal-B_r-H3Ze.js | 1 | 0 | 0 |
| smartphone-t-bZH0FC.js | 1 | 0 | 0 |
| target-wsArBhZ6.js | 0 | 0 | 0 |
| timer-DqinNiCs.js | 0 | 0 | 0 |
| tv-BBlaF94v.js | 0 | 0 | 0 |
