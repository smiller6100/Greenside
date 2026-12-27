# PAR9 — Course catalog accuracy audit

Generated 2026-12-18 by `node worker/par9_catalog_audit.mjs worker/fixtures/par9/catalog` (the scorecard trust
validator, `src/lib/scorecardTrust.ts`, run over production catalog records).

## Method and coverage

- **Source:** the 17 production catalog records reachable without credentials on 2026-12-18. They were read through
  the public `GET /api/courses/:id` route (each read bumps that course's `plays` counter by one; no other side
  effect) after the course ids were found with `/api/courses/nearby` (a grid over the Upper Midwest plus a coarse
  continental-US pass) and about 20 `/api/courses/search` queries. They are saved verbatim, unedited, in
  `worker/fixtures/par9/catalog/` so the audit can be re-run and reviewed.
- **Limits:** this is **not** the whole stored catalog. A course with no coordinates never appears in `nearby`,
  and searches only find names that were tried. Admins get the complete audit from
  `GET /api/admin/courses/audit` (also the Course data review queue on Home) once this build is deployed; it runs the
  same validator over every stored row and stamps the result on each.
- **Map evidence:** saved OSM hole maps for Merrill Hills and Wanaki were compared (par tags only, as evidence; map
  geometry never changes card par or yardage).
- **Nothing was changed.** Every finding is queued for review. Par is never "fixed" from distance alone.

## What the statuses mean

- `consistent`: no contradictions; not yet checked by a person against the published card.
- `review`: at least one contradiction (par vs distance on a full-length tee, adjacent-hole transposition, placeholder
  pars, map/source par conflict). Holes in doubt are listed. A competition snapshot cannot be taken from a hole in doubt.
- `invalid`: structurally unusable (missing or duplicate holes, bad totals). None found.
- `confidence` is provenance confidence (provider 0.7, admin 0.95 and so on) less a penalty per contradiction.

## Summary

17 courses audited: 10 consistent, 7 need review, 0 invalid.

| Finding | Courses |
|---|---|
| Yardage columns transposed (adjacent holes) | Sweetgrass (6/7, 14/15), Currie Park (17/18), Wanaki (2/3, 5/6). Ironwood was listed here in error: its par row is wrong, not its yardages |
| Tee row stored out of column order | Sweetgrass (Gold), Wanaki (Red), Naga Waukee (Blue) |
| Placeholder pars (every hole par 4, the provider fallback) | Pewaukee |
| Card par conflicts with map par tags | Merrill Hills hole 17 (card par 4, OSM and published card par 5; course total 71 vs 72) |
| Wrong location | Ironwood (coordinates in Ohio) |

Merrill Hills **hole 9** (the owner's hole): the catalog says par 3 on every tee (White 170 yds, Black 192 yds), OSM
says par 3, and the published card says par 3. The catalog is correct for hole 9. The par 5 came from the Cup's
immutable snapshot. See NOTES.md for the root cause.

## Full report

| Course | Id | Holes | Tees | Par | Status | Confidence | Holes in doubt | Errors | Warnings |
|---|---|---|---|---|---|---|---|---|---|
| Sweetgrass Golf Club | c_05a78a26 | 18 | 5 | 72 | review | 0.05 | 4 | 5 | 8 |
| Songbird Hills Golf Club — Songbird Hills Golf Club | c_0684376d | 18 | 3 | 70 | consistent | 0.5 | 0 | 0 | 0 |
| Currie Park Golf Course | c_16304f05 | 18 | 3 | 72 | review | 0.35 | 2 | 1 | 0 |
| Western Lakes — Western Lakes | c_2a01222b | 18 | 4 | 72 | consistent | 0.5 | 0 | 0 | 0 |
| Wanaki Golf Course | c_2c27eec4 | 18 | 4 | 71 | review | 0.05 | 4 | 4 | 8 |
| Whistling Straits — Irish | c_3aa87c34 | 18 | 6 | 72 | consistent | 0.5 | 0 | 0 | 0 |
| Westmoor Country Club — Westmoor Country Club | c_68f55578 | 18 | 7 | 71 | consistent | 0.44 | 0 | 0 | 2 |
| Naga Waukee Golf Course | c_8a1cdd88 | 18 | 3 | 72 | review | 0.05 | 6 | 6 | 6 |
| Pewaukee Golf Club | c_91ac6fc4 | 18 | 3 | 72 | review | 0.05 | 18 | 4 | 26 |
| The Golf Courses Of Lawsonia — Links Course | c_953d4225 | 18 | 5 | 72 | consistent | 0.5 | 0 | 0 | 0 |
| The Legends at Bristlecone | c_aac29b94 | 18 | 6 | 71 | consistent | 0.41 | 0 | 0 | 3 |
| Sand Valley Golf Resort — Sand Valley | c_bb872ec1 | 18 | 10 | 72 | consistent | 0.5 | 0 | 0 | 0 |
| Blue Mound Golf And Country Club — Blue Mound Golf And Country Club | c_d2f69ea6 | 18 | 4 | 70 | consistent | 0.5 | 0 | 0 | 0 |
| The Legends At  Merrill Hills | c_d33c5b93 | 18 | 7 | 71 | review | 0.47 | 1 | 0 | 1 |
| Ironwood Golf Club | c_d9ffb1d8 | 27 | 4 | 108 | review | 0.05 | 2 | 3 | 8 |
| Broadmoor Country Club — Broadmoor Country Club | c_de802a0e | 18 | 7 | 72 | consistent | 0.5 | 0 | 0 | 0 |
| Oconomowoc Golf Club — Oconomowoc Golf Club | c_ff78cf7c | 18 | 7 | 70 | consistent | 0.5 | 0 | 0 | 0 |

### Sweetgrass Golf Club (c_05a78a26) — review
4 holes need review: Hole 7: par 3 at 414 yds — plays like a par 4 (Gold tee).

- **warn** `yards-par` Black hole 14: 346 yds is implausible for a par 3.
- **warn** `yards-par` Black hole 18: 550 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 14: 330 yds is implausible for a par 3.
- **warn** `yards-par` Gold hole 6: 125 yds is implausible for a par 5.
- **warn** `yards-par` Gold hole 7: 414 yds is implausible for a par 3.
- **warn** `tee-order` Gold tee is longer than White on holes 2, 7 — check the tee rows were read in the right order.
- **warn** `tee-order` Red tee is longer than Gold on holes 5, 6 — check the tee rows were read in the right order.
- **error** `par-distance` Hole 7: par 3 at 414 yds — plays like a par 4 (Gold tee).
- **error** `par-distance` Hole 14: par 3 at 346 yds — plays like a par 4 (Black tee).
- **error** `par-distance` Hole 15: par 4 at 168 yds — plays like a par 3 (Black tee).
- **error** `par-swap` Holes 6 and 7: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- **error** `par-swap` Holes 14 and 15: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- **warn** `tee-row-order` Gold tee orders the holes differently from Red (12 strongly inverted hole pairs) — the row was likely read or stored out of column order.
- Holes in doubt: 6 (par 5, 630 yds Black); 7 (par 3, 414 yds Gold); 14 (par 3, 346 yds Black); 15 (par 4, 168 yds Black)

### Songbird Hills Golf Club — Songbird Hills Golf Club (c_0684376d) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

### Currie Park Golf Course (c_16304f05) — review
2 holes need review: Holes 17 and 18: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.

- **error** `par-swap` Holes 17 and 18: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- Holes in doubt: 17 (par 4, 391 yds Blue); 18 (par 5, 366 yds Blue)

### Western Lakes — Western Lakes (c_2a01222b) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

### Wanaki Golf Course (c_2c27eec4) — review
4 holes need review: Hole 3: par 3 at 396 yds — plays like a par 4 (Blue tee). Map par tags compared (evidence only).

- **warn** `yards-par` Gold hole 3: 315 yds is implausible for a par 3.
- **warn** `yards-par` Gold hole 6: 309 yds is implausible for a par 3.
- **warn** `yards-par` White hole 3: 366 yds is implausible for a par 3.
- **warn** `yards-par` White hole 6: 381 yds is implausible for a par 3.
- **warn** `yards-par` Blue hole 3: 396 yds is implausible for a par 3.
- **warn** `yards-par` Blue hole 6: 392 yds is implausible for a par 3.
- **warn** `tee-order` Red tee is longer than Gold on holes 2, 5 — check the tee rows were read in the right order.
- **error** `par-distance` Hole 3: par 3 at 396 yds — plays like a par 4 (Blue tee).
- **error** `par-distance` Hole 6: par 3 at 392 yds — plays like a par 4 (Blue tee).
- **error** `par-swap` Holes 2 and 3: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- **error** `par-swap` Holes 5 and 6: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- **warn** `tee-row-order` Red tee orders the holes differently from Gold (4 strongly inverted hole pairs) — the row was likely read or stored out of column order.
- Holes in doubt: 2 (par 4, 300 yds Red); 3 (par 3, 396 yds Blue); 5 (par 4, 246 yds Red); 6 (par 3, 392 yds Blue)

### Whistling Straits — Irish (c_3aa87c34) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

### Westmoor Country Club — Westmoor Country Club (c_68f55578) — consistent
No inconsistencies found; not yet verified by a person.

- **warn** `tee-order` Black & Blue tee is longer than Hybrid on holes 1, 2, 5, 7, 9, 10 — check the tee rows were read in the right order.
- **warn** `tee-order` Silver tee is longer than Black & Blue on holes 4, 6, 8, 11, 13, 14 — check the tee rows were read in the right order.

### Naga Waukee Golf Course (c_8a1cdd88) — review
6 holes need review: Hole 8: par 3 at 409 yds — plays like a par 4 (Blue tee).

- **warn** `yards-par` Blue hole 8: 409 yds is implausible for a par 3.
- **warn** `yards-par` Blue hole 13: 542 yds is implausible for a par 3.
- **warn** `yards-par` Blue hole 16: 351 yds is implausible for a par 3.
- **warn** `tee-order` White tee is longer than Blue on holes 6, 7, 11, 12, 14 — check the tee rows were read in the right order.
- **warn** `tee-order` Red tee is longer than White on hole 16 — check the tee rows were read in the right order.
- **error** `par-distance` Hole 8: par 3 at 409 yds — plays like a par 4 (Blue tee).
- **error** `par-distance` Hole 13: par 3 at 542 yds — plays like a par 5 (Blue tee). _(possible misread: par 5 fits 542 yds)_
- **error** `par-distance` Hole 16: par 3 at 351 yds — plays like a par 4 (Blue tee).
- **error** `par-swap` Holes 7 and 8: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- **error** `par-swap` Holes 12 and 13: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- **error** `par-swap` Holes 13 and 14: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- **warn** `tee-row-order` Blue tee orders the holes differently from White (19 strongly inverted hole pairs) — the row was likely read or stored out of column order.
- Holes in doubt: 7 (par 4, 346 yds White); 8 (par 3, 409 yds Blue); 12 (par 4, 367 yds White); 13 (par 3, 542 yds Blue); 14 (par 5, 525 yds White); 16 (par 3, 351 yds Blue)

### Pewaukee Golf Club (c_91ac6fc4) — review
18 holes need review: 18 of 18 holes are par 4 — the par row looks like a placeholder, not the published card.

- **warn** `yards-par` Yellow hole 2: 575 yds is implausible for a par 4.
- **warn** `yards-par` Yellow hole 3: 654 yds is implausible for a par 4.
- **warn** `yards-par` Yellow hole 6: 570 yds is implausible for a par 4.
- **warn** `yards-par` Yellow hole 7: 572 yds is implausible for a par 4.
- **warn** `yards-par` Yellow hole 8: 618 yds is implausible for a par 4.
- **warn** `yards-par` Yellow hole 11: 589 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 2: 610 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 3: 677 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 4: 567 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 6: 585 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 7: 586 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 8: 619 yds is implausible for a par 4.
- **warn** `yards-par` Blue hole 11: 589 yds is implausible for a par 4.
- **warn** `yards-par` Red hole 2: 572 yds is implausible for a par 4.
- **warn** `yards-par` Red hole 3: 575 yds is implausible for a par 4.
- **warn** `yards-par` Red hole 8: 577 yds is implausible for a par 4.
- **warn** `tee-order` Red tee is longer than Yellow on hole 12 — check the tee rows were read in the right order.
- **error** `par-placeholder` 18 of 18 holes are par 4 — the par row looks like a placeholder, not the published card.
- **warn** `par-distance` Hole 2: par 4 at 610 yds — unusually long (Blue tee).
- **warn** `par-distance` Hole 3: par 4 at 677 yds — unusually long (Blue tee).
- **warn** `par-distance` Hole 4: par 4 at 567 yds — unusually long (Blue tee).
- **error** `par-distance` Hole 5: par 4 at 117 yds — plays like a par 3 (Blue tee).
- **warn** `par-distance` Hole 6: par 4 at 585 yds — unusually long (Blue tee).
- **warn** `par-distance` Hole 7: par 4 at 586 yds — unusually long (Blue tee).
- **warn** `par-distance` Hole 8: par 4 at 619 yds — unusually long (Blue tee).
- **error** `par-distance` Hole 9: par 4 at 107 yds — plays like a par 3 (Blue tee).
- **warn** `par-distance` Hole 11: par 4 at 589 yds — unusually long (Yellow tee).
- **error** `par-distance` Hole 13: par 4 at 156 yds — plays like a par 3 (Blue tee).
- **warn** `par-distance` Hole 16: par 4 at only 216 yds (Yellow tee).
- **warn** `par-distance` Hole 17: par 4 at only 199 yds (Yellow tee).
- Holes in doubt: 1 (par 4, 510 yds Blue); 2 (par 4, 610 yds Blue); 3 (par 4, 677 yds Blue); 4 (par 4, 567 yds Blue); 5 (par 4, 117 yds Blue); 6 (par 4, 585 yds Blue); 7 (par 4, 586 yds Blue); 8 (par 4, 619 yds Blue); 9 (par 4, 107 yds Blue); 10 (par 4, 536 yds Blue); 11 (par 4, 589 yds Yellow); 12 (par 4, 457 yds Blue); 13 (par 4, 156 yds Blue); 14 (par 4, 533 yds Yellow); 15 (par 4, 261 yds Yellow); 16 (par 4, 216 yds Yellow); 17 (par 4, 199 yds Yellow); 18 (par 4, 529 yds Yellow)

### The Golf Courses Of Lawsonia — Links Course (c_953d4225) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

### The Legends at Bristlecone (c_aac29b94) — consistent
No inconsistencies found; not yet verified by a person.

- **warn** `yards-par` Teal hole 3: 95 yds is implausible for a par 5.
- **warn** `yards-par` Teal hole 7: 90 yds is implausible for a par 5.
- **warn** `yards-par` Teal hole 16: 70 yds is implausible for a par 5.

### Sand Valley Golf Resort — Sand Valley (c_bb872ec1) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

### Blue Mound Golf And Country Club — Blue Mound Golf And Country Club (c_d2f69ea6) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

### The Legends At  Merrill Hills (c_d33c5b93) — review
1 hole needs review: The course map tags hole 17 as par 5; the card says otherwise. The card stays authoritative until an admin checks the published scorecard. Map par tags compared (evidence only).

- **warn** `map-par-conflict` The course map tags hole 17 as par 5; the card says otherwise. The card stays authoritative until an admin checks the published scorecard.
- Holes in doubt: 17 (par 4, 527 yds Black)

### Ironwood Golf Club (c_d9ffb1d8) — review
**Corrected 2026-12-27 from the club's card:** the yardages are right; the par row of The Meath is wrong on holes 5 to 8 (`docs/GS2_PROGRESS_REGISTER.md`, Package 14).

2 holes need review: Hole 6 (The Meath): par 3 at 547 yds — plays like a par 5 (Black tee).

- **warn** `yards-par` Black hole 6: 547 yds is implausible for a par 3.
- **warn** `yards-par` Black hole 7: 149 yds is implausible for a par 5.
- **warn** `yards-par` Blue hole 6: 541 yds is implausible for a par 3.
- **warn** `yards-par` Blue hole 7: 144 yds is implausible for a par 5.
- **warn** `yards-par` White hole 6: 498 yds is implausible for a par 3.
- **warn** `yards-par` White hole 7: 129 yds is implausible for a par 5.
- **warn** `yards-par` Red hole 6: 374 yds is implausible for a par 3.
- **warn** `yards-par` Red hole 7: 97 yds is implausible for a par 5.
- **error** `par-distance` Hole 6 (The Meath): par 3 at 547 yds — plays like a par 5 (Black tee). _(possible misread: par 5 fits 547 yds)_
- **error** `par-distance` Hole 7 (The Meath): par 5 at 149 yds — plays like a par 3 (Black tee). _(possible misread: par 3 fits 149 yds)_
- **error** `par-swap` Holes 6 and 7 (The Meath): the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.
- Holes in doubt: The Meath 6 (par 3, 547 yds Black); The Meath 7 (par 5, 149 yds Black)

### Broadmoor Country Club — Broadmoor Country Club (c_de802a0e) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

### Oconomowoc Golf Club — Oconomowoc Golf Club (c_ff78cf7c) — consistent
No inconsistencies found; not yet verified by a person.

No errors or warnings.

