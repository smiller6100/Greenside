# PERF8 benchmark: before vs after

before: 2026-12-18T00:12:55.133Z (75da8c4 (base dist snapshot; harness at b0756ef)) · after: 2026-12-17T23:56:33.348Z (b0756ef) · 5 runs per cell · median / p95 in ms

## Load (navigation -> meaningful content)

| Scenario | Profile | Cache | before med | before p95 | after med | after p95 | Δ med | JS kB (before → after, compressed) | CLS (before → after) | API (before → after) |
|---|---|---|---|---|---|---|---|---|---|---|
| home | none | cold | 62 | 114 | 59 | 98 | −5% | 351 → 191 | 0 → 0 | 1 → 1 |
| home | none | warm | 60 | 61 | 42 | 47 | −30% | 351 → 191 | 0 → 0 | 1 → 1 |
| home | cpu4 | cold | 193 | 202 | 181 | 197 | −6% | 351 → 191 | 0 → 0 | 1 → 1 |
| home | cpu4 | warm | 118 | 128 | 114 | 125 | −3% | 351 → 191 | 0 → 0 | 1 → 1 |
| home | mobile | cold | 2499 | 2509 | 1379 | 1384 | −45% | 351 → 136 | 0 → 0 | 1 → 1 |
| home | mobile | warm | 2439 | 2446 | 1397 | 1400 | −43% | 351 → 136 | 0 → 0 | 1 → 1 |
| round_open | none | cold | 92 | 103 | 108 | 118 | +17% | 574 → 414 | 0.081 → 0.078 | 5 → 4 |
| round_open | none | warm | 58 | 61 | 72 | 76 | +24% | 574 → 414 | 0.083 → 0.084 | 5 → 4 |
| round_open | cpu4 | cold | 288 | 315 | 404 | 430 | +40% | 574 → 414 | 0.081 → 0.083 | 5 → 4 |
| round_open | cpu4 | warm | 160 | 182 | 184 | 216 | +15% | 574 → 414 | 0.087 → 0.086 | 5 → 4 |
| round_open | mobile | cold | 2895 | 2906 | 2538 | 2541 | −12% | 351 → 202 | 0.078 → 0.078 | 5 → 4 |
| round_open | mobile | warm | 2443 | 2450 | 2090 | 2112 | −14% | 362 → 202 | 0.079 → 0.079 | 5 → 4 |
| round_hole | none | cold | 101 | 103 | 112 | 120 | +11% | 574 → 414 | 0.084 → 0.009 | 5 → 4 |
| round_hole | none | warm | 101 | 109 | 94 | 114 | −7% | 574 → 414 | 0.083 → 0.078 | 5 → 4 |
| round_hole | cpu4 | cold | 306 | 352 | 431 | 469 | +41% | 574 → 414 | 0.089 → 0.089 | 5 → 4 |
| round_hole | cpu4 | warm | 152 | 161 | 237 | 379 | +56% | 574 → 414 | 0.092 → 0.092 | 5 → 4 |
| round_hole | mobile | cold | 2933 | 2943 | 2557 | 2563 | −13% | 362 → 202 | 0.084 → 0.084 | 5 → 4 |
| round_hole | mobile | warm | 2456 | 2458 | 2113 | 2119 | −14% | 362 → 202 | 0.085 → 0.085 | 5 → 4 |
| history | none | cold | 68 | 71 | 79 | 81 | +16% | 351 → 124 | 0.101 → 0.009 | 2 → 2 |
| history | none | warm | 56 | 59 | 45 | 47 | −20% | 351 → 124 | 0 → 0 | 2 → 2 |
| history | cpu4 | cold | 231 | 235 | 264 | 266 | +14% | 351 → 124 | 0.101 → 0.009 | 2 → 2 |
| history | cpu4 | warm | 127 | 128 | 118 | 130 | −7% | 351 → 124 | 0 → 0 | 2 → 2 |
| history | mobile | cold | 2528 | 2538 | 1624 | 1639 | −36% | 351 → 124 | 0.101 → 0.009 | 2 → 2 |
| history | mobile | warm | 2438 | 2454 | 1316 | 1323 | −46% | 351 → 124 | 0 → 0 | 2 → 2 |
| stats | none | cold | 77 | 78 | 72 | 74 | −6% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | none | warm | 60 | 65 | 54 | 61 | −10% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | cpu4 | cold | 254 | 264 | 287 | 305 | +13% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | cpu4 | warm | 131 | 140 | 143 | 153 | +9% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | mobile | cold | 2553 | 2567 | 1660 | 1664 | −35% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| stats | mobile | warm | 2437 | 2441 | 1540 | 1561 | −37% | 351 → 133 | 0.001 → 0.001 | 2 → 2 |
| cup | none | cold | 81 | 97 | 86 | 90 | +6% | 351 → 211 | 0 → 0 | 2 → 2 |
| cup | none | warm | 63 | 70 | 70 | 75 | +11% | 351 → 211 | 0 → 0 | 1 → 1 |
| cup | cpu4 | cold | 260 | 269 | 306 | 338 | +18% | 351 → 211 | 0 → 0 | 2 → 2 |
| cup | cpu4 | warm | 142 | 146 | 176 | 194 | +24% | 351 → 211 | 0 → 0 | 1 → 1 |
| cup | mobile | cold | 2747 | 2794 | 2395 | 2410 | −13% | 351 → 211 | 0 → 0 | 2 → 2 |
| cup | mobile | warm | 2624 | 2634 | 2297 | 2299 | −12% | 351 → 211 | 0 → 0 | 1 → 1 |
| leagues | none | cold | 62 | 69 | 69 | 77 | +11% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | none | warm | 55 | 58 | 60 | 77 | +9% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | cpu4 | cold | 186 | 199 | 231 | 243 | +24% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | cpu4 | warm | 118 | 122 | 144 | 152 | +22% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | mobile | cold | 2489 | 2493 | 1916 | 1919 | −23% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| leagues | mobile | warm | 2438 | 2441 | 1852 | 1862 | −24% | 351 → 164 | 0.01 → 0.01 | 2 → 2 |
| course_mgmt | none | cold | 64 | 67 | 76 | 89 | +19% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | none | warm | 57 | 65 | 61 | 73 | +7% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | cpu4 | cold | 196 | 224 | 253 | 268 | +29% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | cpu4 | warm | 123 | 124 | 163 | 201 | +33% | 351 → 207 | 0 → 0 | 6 → 6 |
| course_mgmt | mobile | cold | 2497 | 2508 | 2156 | 2161 | −14% | 351 → 207 | 0 → 0 | 4 → 4 |
| course_mgmt | mobile | warm | 2445 | 2465 | 2093 | 2112 | −14% | 351 → 207 | 0 → 0 | 4 → 4 |
| tour_watch | none | cold | 61 | 74 | 53 | 64 | −13% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | none | warm | 61 | 74 | 45 | 46 | −26% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | cpu4 | cold | 194 | 205 | 181 | 194 | −7% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | cpu4 | warm | 119 | 131 | 124 | 133 | +4% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | mobile | cold | 2495 | 2515 | 1602 | 1610 | −36% | 351 → 140 | 0 → 0 | 0 → 0 |
| tour_watch | mobile | warm | 2433 | 2435 | 1566 | 1573 | −36% | 351 → 140 | 0 → 0 | 0 → 0 |
| club_tv | none | cold | 73 | 89 | 51 | 60 | −30% | 351 → 147 | 0.001 → 0 | 0 → 0 |
| club_tv | none | warm | 67 | 74 | 45 | 46 | −33% | 351 → 147 | 0 → 0 | 0 → 0 |
| club_tv | cpu4 | cold | 227 | 274 | 194 | 197 | −15% | 351 → 147 | 0.001 → 0.001 | 0 → 0 |
| club_tv | cpu4 | warm | 139 | 302 | 141 | 144 | +1% | 351 → 147 | 0.001 → 0 | 0 → 0 |
| club_tv | mobile | cold | 2503 | 2519 | 1709 | 1725 | −32% | 351 → 147 | 0.001 → 0.001 | 0 → 0 |
| club_tv | mobile | warm | 2442 | 2452 | 1672 | 1676 | −32% | 351 → 147 | 0 → 0 | 0 → 0 |

## Interaction (real tap -> visible feedback, in-page)

| Interaction | Profile | before med | before p95 | after med | after p95 | Δ med | Notes (after) |
|---|---|---|---|---|---|---|---|
| hole_to_card | none | 22 | 23 | 15 | 19 | −32% |  |
| cell_to_editor | none | 17 | 23 | 14 | 14 | −18% |  |
| editor_score | none | 15 | 20 | 14 | 14 | −7% |  |
| editor_done_to_cell | none | 13 | 16 | 14 | 14 | +8% |  |
| card_to_hole | none | 111 | 121 | 14 | 14 | −87% | map rebuilt 0/5; pan kept 5/5 (before: map rebuilt 5/5; pan kept 0/5) |
| board_to_play | none | 18 | 19 | 14 | 14 | −22% |  |
| history_open_cup | none | 23 | 29 | 17 | 17 | −26% |  |
| home_to_round | none | 51 | 64 | 48 | 54 | −6% |  |
| hole_to_card | cpu4 | 83 | 86 | 68 | 70 | −18% |  |
| cell_to_editor | cpu4 | 78 | 93 | 44 | 45 | −44% |  |
| editor_score | cpu4 | 58 | 74 | 31 | 35 | −47% |  |
| editor_done_to_cell | cpu4 | 46 | 48 | 20 | 22 | −57% |  |
| card_to_hole | cpu4 | 198 | 207 | 24 | 25 | −88% | map rebuilt 0/5; pan kept 5/5 (before: map rebuilt 5/5; pan kept 0/5) |
| board_to_play | cpu4 | 53 | 54 | 41 | 45 | −23% |  |
| history_open_cup | cpu4 | 85 | 90 | 73 | 78 | −14% |  |
| home_to_round | cpu4 | 150 | 157 | 147 | 171 | −2% |  |

## Chunks (compressed)

| | before | after |
|---|---|---|
| Entry JS (gzip kB) | 351 | 123 |
| Entry JS (brotli kB) | 286 | 106 |
| Entry CSS (gzip kB) | 68 | 68 |
| JS chunks | 9 | 63 |
| All JS (gzip kB) | 600 | 628 |

### after chunk list

| Chunk | raw kB | gzip kB | brotli kB |
|---|---|---|---|
| maplibre-gl-DFTMO2EH.js | 783 | 212 | 177 |
| index-C-ABdJ7n.js | 385 | 123 | 106 |
| index-L5ZV4kax.css | 393 | 68 | 55 |
| CourseMgmt-LyhBy-px.js | 154 | 44 | 38 |
| Cup-CoDVOHqi.js | 136 | 42 | 36 |
| Round-BMA8uKwR.js | 80 | 24 | 21 |
| Tournament-BZezcxku.js | 71 | 21 | 18 |
| Leagues-BgV0MI4P.js | 62 | 18 | 16 |
| TourManage-BcnHgB3d.js | 52 | 16 | 14 |
| useHoleGps-D7t5CIHa.js | 40 | 15 | 13 |
| HoleMapGL-DqxRgPqT.js | 29 | 10 | 9 |
| ImportRound-DVFOGKg4.js | 25 | 9 | 8 |
| maplibre-gl-CuCRB34y.css | 64 | 9 | 7 |
| Stats-BoxCpQSq.js | 22 | 7 | 7 |
| TourSetup-CnOmKarb.js | 23 | 7 | 6 |
| MyBag-DKUzM-jT.js | 17 | 6 | 5 |
| PaceTvBoard-CXmkdk2j.js | 15 | 6 | 5 |
| TourPrimitives-sbRudJQY.js | 17 | 6 | 5 |
| index-Djn3xa5m.js | 16 | 6 | 5 |
| Profile-e4jTWDgH.js | 18 | 5 | 5 |
| PublicSignup-BxXYA8ol.js | 16 | 5 | 4 |
| ScoreEditor-BjIZParj.js | 16 | 5 | 5 |
| CommishPanel-C_1dVcpK.js | 10 | 4 | 3 |
| OutingDash-CtasnBmG.js | 12 | 4 | 4 |
| tournamentApi-CAKapKr6.js | 11 | 4 | 3 |
| leagues-DClTwe6v.js | 7 | 3 | 2 |
| CourseMapGL-BnKGaSDG.js | 4 | 2 | 1 |
| GroupCheckin-LxczeGeS.js | 7 | 2 | 2 |
| JoinOuting-Cxu3vHsF.js | 6 | 2 | 2 |
| OrgTournaments-inSn5YU8.js | 5 | 2 | 2 |
| PaceShare-B_Y4yIRa.js | 5 | 2 | 2 |
| PublicBoard-CI7YxuNt.js | 5 | 2 | 1 |
| facilityComp-CNmCkqUi.js | 3 | 2 | 1 |
| index-Bl6c2hTJ.js | 4 | 2 | 2 |
| useSpectLive-DgkEVIs2.js | 5 | 2 | 2 |
| ClubTv-eYa91Bx4.js | 2 | 1 | 1 |
| Friends-CnUdQEKw.js | 4 | 1 | 1 |
| LeagueReadiness-DhiTnMgd.js | 2 | 1 | 1 |
| TourWatch-DO5pUR-a.js | 2 | 1 | 1 |
| handicap-BFGGvZms.js | 2 | 1 | 1 |
| org-MQPBxGr4.js | 5 | 1 | 1 |
| tourT6-DDz_5L4d.js | 3 | 1 | 1 |
| useHoleViewport-CMbjlDFc.js | 2 | 1 | 1 |
| calendar-D3meCkNV.js | 0 | 0 | 0 |
| chevron-up-C9L_gMbI.js | 0 | 0 | 0 |
| clipboard-list-BenMwflu.js | 1 | 0 | 0 |
| copy-UpQY9JAC.js | 0 | 0 | 0 |
| crosshair-Ca-SbUCe.js | 1 | 0 | 0 |
| eye-Bs08kSRb.js | 0 | 0 | 0 |
| grip-vertical-3RRu4IjM.js | 1 | 0 | 0 |
| link-2-DkaGt7kQ.js | 0 | 0 | 0 |
| lock-open-CUpk_Jp3.js | 0 | 0 | 0 |
| log-in-DnLyChh3.js | 0 | 0 | 0 |
| log-out-CODXYsY5.js | 0 | 0 | 0 |
| mail-n_8pj-az.js | 0 | 0 | 0 |
| minus-JTMUHsGS.js | 1 | 0 | 0 |
| pencil-DLVjfjwr.js | 0 | 0 | 0 |
| send-C7tWBiuE.js | 0 | 0 | 0 |
| sliders-horizontal-cbb4CSgW.js | 1 | 0 | 0 |
| smartphone-WeIKn0f4.js | 1 | 0 | 0 |
| target-DokUbuqe.js | 0 | 0 | 0 |
| timer-BoJ2veZg.js | 0 | 0 | 0 |
| tv-D1wN4Mr3.js | 0 | 0 | 0 |
