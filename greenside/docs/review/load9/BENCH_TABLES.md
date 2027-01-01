# LOAD9 benchmark tables: before vs after

before: 2026-12-18T04:47:11.666Z (0c6ecd5, dist /tmp/claude-0/s/019945020578/scratchpad/load9/dist_base) · after: 2026-12-18T04:48:21.372Z (0c6ecd5, dist /tmp/claude-0/s/019945020578/scratchpad/load9/dist_after) · 7 runs per cell · median / p95 in ms from navigation start

## Load: time to meaningful content

| Scenario | Profile | Cache | before med | before p95 | after med | after p95 | Δ med | CLS (before → after) | API (before → after) | JS kB (before → after) |
|---|---|---|---|---|---|---|---|---|---|---|
| course_mgmt | none | cold | 193 | 325 | 249 | 296 | +29% | 0 → 0 | 5 → 5 | 204 → 205 |
| course_mgmt | none | warm | 203 | 329 | 171 | 271 | −16% | 0 → 0 | 5 → 5 | 204 → 205 |
| course_mgmt | cpu4 | cold | 637 | 1087 | 611 | 795 | −4% | 0 → 0 | 5 → 5 | 204 → 205 |
| course_mgmt | cpu4 | warm | 372 | 791 | 438 | 591 | +18% | 0 → 0 | 5 → 5 | 204 → 205 |
| course_mgmt | mobile | cold | 2607 | 2704 | 2565 | 2717 | −2% | 0 → 0 | 5 → 5 | 204 → 205 |
| course_mgmt | mobile | warm | 2508 | 2633 | 2196 | 2336 | −12% | 0 → 0 | 5 → 5 | 204 → 205 |
| cup | none | cold | 259 | 371 | 215 | 342 | −17% | 0 → 0 | 2 → 2 | 214 → 216 |
| cup | none | warm | 190 | 233 | 155 | 175 | −18% | 0 → 0 | 2 → 2 | 214 → 216 |
| cup | cpu4 | cold | 756 | 1114 | 567 | 733 | −25% | 0 → 0 | 2 → 2 | 214 → 216 |
| cup | cpu4 | warm | 512 | 619 | 246 | 577 | −52% | 0 → 0 | 2 → 2 | 214 → 216 |
| cup | mobile | cold | 2642 | 2851 | 2297 | 2380 | −13% | 0 → 0 | 2 → 2 | 214 → 216 |
| cup | mobile | warm | 2483 | 2570 | 2172 | 2253 | −13% | 0 → 0 | 2 → 2 | 214 → 216 |
| home | none | cold | 141 | 218 | 178 | 250 | +26% | 0 → 0 | 1 → 1 | 192 → 194 |
| home | none | warm | 104 | 123 | 109 | 161 | +5% | 0 → 0 | 1 → 1 | 192 → 194 |
| home | cpu4 | cold | 487 | 538 | 377 | 423 | −23% | 0 → 0 | 1 → 1 | 192 → 194 |
| home | cpu4 | warm | 322 | 388 | 235 | 299 | −27% | 0 → 0 | 1 → 1 | 192 → 194 |
| home | mobile | cold | 1701 | 1868 | 1682 | 1818 | −1% | 0 → 0 | 1 → 1 | 140 → 129 |
| home | mobile | warm | 1611 | 1691 | 1563 | 1810 | −3% | 0 → 0 | 1 → 1 | 128 → 129 |
| leagues | none | cold | 174 | 222 | 129 | 202 | −26% | 0 → 0 | 2 → 2 | 166 → 167 |
| leagues | none | warm | 151 | 162 | 82 | 113 | −46% | 0 → 0 | 2 → 2 | 166 → 167 |
| leagues | cpu4 | cold | 464 | 682 | 382 | 692 | −18% | 0 → 0 | 2 → 2 | 166 → 167 |
| leagues | cpu4 | warm | 325 | 419 | 333 | 634 | +2% | 0 → 0 | 2 → 2 | 166 → 167 |
| leagues | mobile | cold | 2117 | 2270 | 1869 | 1954 | −12% | 0 → 0 | 2 → 2 | 166 → 167 |
| leagues | mobile | warm | 1979 | 2072 | 1680 | 1782 | −15% | 0 → 0 | 2 → 2 | 166 → 167 |
| round_hole | none | cold | 311 | 443 | 380 | 736 | +22% | 0.089 → 0.015 | 4 → 3 | 415 → 418 |
| round_hole | none | warm | 177 | 239 | 297 | 532 | +68% | 0.094 → 0.015 | 4 → 2 | 415 → 418 |
| round_hole | cpu4 | cold | 607 | 999 | 1170 | 1894 | +93% | 0.09 → 0.015 | 4 → 3 | 415 → 418 |
| round_hole | cpu4 | warm | 374 | 600 | 763 | 1082 | +104% | 0.095 → 0.015 | 4 → 2 | 415 → 418 |
| round_hole | mobile | cold | 2815 | 2975 | 3641 | 4783 | +29% | 0.09 → 0.015 | 4 → 3 | 415 → 418 |
| round_hole | mobile | warm | 2153 | 2262 | 3539 | 4462 | +64% | 0.091 → 0.015 | 4 → 2 | 415 → 418 |
| round_open | none | cold | 319 | 375 | 293 | 372 | −8% | 0.083 → 0.014 | 4 → 3 | 415 → 418 |
| round_open | none | warm | 313 | 458 | 322 | 789 | +3% | 0.089 → 0.006 | 4 → 2 | 415 → 418 |
| round_open | cpu4 | cold | 1016 | 1173 | 658 | 957 | −35% | 0.078 → 0.009 | 4 → 3 | 415 → 418 |
| round_open | cpu4 | warm | 664 | 1128 | 617 | 1112 | −7% | 0.083 → 0.006 | 4 → 2 | 415 → 418 |
| round_open | mobile | cold | 2873 | 3044 | 2243 | 2424 | −22% | 0.078 → 0 | 4 → 3 | 192 → 206 |
| round_open | mobile | warm | 2351 | 2469 | 1847 | 3965 | −21% | 0.079 → 0 | 4 → 2 | 192 → 418 |

## Hole view: first USABLE map frame and map idle (all tiles in view drawn)

| Profile | Cache | usable before med / p95 | usable after med / p95 | Δ usable | idle before med / p95 | idle after med / p95 | Δ idle | tiles before idle (before → after) |
|---|---|---|---|---|---|---|---|---|
| none | cold | 1171 / 1374 | 526 / 837 | −55% | 1814 / 2269 | 1344 / 1781 | −26% | 20 → 13 |
| none | warm | 785 / 1039 | 504 / 561 | −36% | 1520 / 1759 | 1338 / 1509 | −12% | 20 → 13 |
| cpu4 | cold | 1872 / 2730 | 1343 / 1966 | −28% | 2994 / 3788 | 2153 / 2997 | −28% | 20 → 13 |
| cpu4 | warm | 1508 / 2048 | 838 / 1127 | −44% | 2544 / 3380 | 1838 / 1989 | −28% | 20 → 13 |
| mobile | cold | 7137 / 7829 | 3687 / 4992 | −48% | 8283 / 9361 | 5580 / 6777 | −33% | 20 → 13 |
| mobile | warm | 6377 / 6560 | 3578 / 4540 | −44% | 7696 / 8041 | 5477 / 6182 | −29% | 20 → 13 |

## Interaction (real tap -> visible feedback, in-page)

| Interaction | Profile | before med | before p95 | after med | after p95 | Δ med | Notes (after) |
|---|---|---|---|---|---|---|---|
| board_to_play_map | none | 518 | 639 | 12 | 24 | −98% | map rebuilt 0/5; pan kept 5/5 (before: map rebuilt 5/5; pan kept 0/5) |
| next_hole_map | none | 13 | 48 | 18 | 24 | +38% |  |
| board_to_play_map | cpu4 | 627 | 870 | 39 | 64 | −94% | map rebuilt 0/5; pan kept 5/5 (before: map rebuilt 5/5; pan kept 0/5) |
| next_hole_map | cpu4 | 31 | 46 | 27 | 54 | −13% |  |
| board_to_play_map | mobile | 2405 | 2454 | 33 | 54 | −99% | map rebuilt 0/5; pan kept 5/5 (before: map rebuilt 5/5; pan kept 0/5) |
| next_hole_map | mobile | 93 | 130 | 31 | 33 | −67% |  |

## /api waterfall, cold, profile mobile (start → end ms; overlapping rows ran in parallel)

- **course_mgmt** before: /api/tournaments/private 2182→2343; /api/account/me 2183→2350; /api/org/:id/get 2372→2536; /api/org/:id/competitions 2379→2545; /api/org/:id/board 2541→2715
  - after: /api/tournaments/private 2121→2288; /api/account/me 2124→2294; /api/org/:id/board 2312→2475; /api/org/:id/get 2313→2481; /api/org/:id/competitions 2320→2488
- **cup** before: /api/cup/:id/account 2424→2600; /api/account/cup 2516→2694
  - after: /api/cup/:id/account 2291→2466; /api/account/cup 2414→2578
- **home** before: /api/account/me 1541→1710
  - after: /api/account/me 1759→1949
- **leagues** before: /api/account/me 2125→2292; /api/cup/:id/history 2126→2310
  - after: /api/account/me 1814→1992; /api/cup/:id/history 1820→1999
- **round_hole** before: /api/round/:id 2189→2361; /api/account/round 2714→2890; /api/holemap 2715→2878; /api/weather 2718→2727
  - after: /api/account/round 2659→2843; /api/holemap 2664→2820; /api/weather 2666→2684
- **round_open** before: /api/round/:id 2293→2478; /api/account/round 2901→3085; /api/holemap 2909→3084; /api/weather 2918→2948
  - after: /api/account/round 2457→2661; /api/holemap 2479→2643; /api/weather 2482→2493

## Chunks (compressed)

| | before | after |
|---|---|---|
| Entry JS (gzip kB) | 127 | 128 |
| Entry CSS (gzip kB) | 70 | 71 |
| JS chunks | 62 | 64 |
| All JS (gzip kB) | 636 | 641 |
