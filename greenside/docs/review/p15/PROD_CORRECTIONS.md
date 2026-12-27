# Production corrections: Merrill Hills and Ironwood (prepared, NOT applied)

Nothing here has been sent to production. Each part needs the owner's approval, and Package 15 live first. Until then both courses stay as
questions in Course Data Admin; only a corrected record closes them (`worker/p12f_mapaudit_test.mjs`, section L, on copies of the stored records).
The live release (Package 14) does not ask about hole 17 or the position yet. After a Package 15 release they appear at the next course check or audit.

| Part | Now | Correction | Evidence | Status |
|---|---|---|---|---|
| Merrill Hills `c_d33c5b93`, scorecard | hole 17 par 4 in every tee; most hole handicaps, many yardages and all ratings differ from the club's card | the whole official 2026 card: hole 17 par 5, total 72 | the club's PDF (address and checksum in `worker/fixtures/corpus/legend_merrillhills_2026.json`); OpenStreetMap says par 5; the owner confirmed par 5 | ready: `merrillhills_correction.json` |
| Ironwood `c_d9ffb1d8`, position | 41.543, -84.164: farmland in Fulton County, Ohio | 43.1317, -88.2792 | OpenStreetMap way 292388754, "Ironwood Golf Course", Sussex, Wisconsin | ready: `ironwood_location.json` |
| Ironwood, The Meath pars | holes 5 to 8: 5 3 5 4 | 4 5 3 5 | the owner's photo of the card only (undated). The yardages prove 6 and 7 wrong; nothing automatic proves 5 and 8 | waits for the owner to confirm that the card is current; then on the scorecard screen |
| Ironwood, other rows | some Callow and Birr yardages and hole handicaps differ from the photo (register, "Ironwood") | none | sources disagree | not resolved; not prepared |

## Applying one (after approval)
1. Course Data Admin, open the course, note its version. Fill it in as `baseVersion` (scorecard only).
2. Send `body` with `preview: true` to `/api/admin/courses/correct` (scorecard) or `/api/admin/courses/location` (position). A preview changes nothing. The key is typed in the admin screen, never in chat.
3. Check it: hole 17 is par 5 in all seven tees; or the pin is on the course in Sussex. Send it again with `preview: false`. A record that somebody changed meanwhile is refused.
4. Run the course check. The question closes by itself.

Rounds already played keep the card they were played on; nothing in anyone's history changes. A golfer can bring a round to the corrected card from History.
Undo: the same address with `revertTo` (scorecard), or the old position (location).
