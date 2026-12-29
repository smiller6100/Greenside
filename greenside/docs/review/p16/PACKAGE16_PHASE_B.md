# Package 16, Phase B: tracked shots that belong to the golfer

**Status: the first part (B1, B2, B3, B5) is live since 2026-12-29 (`340eaa9`).** Not tested on a physical iPhone. **The second part
(the full-screen hole, one navigation, B4, B7, B8) is live too, since 2026-12-29 (`9d89e81`). Phase B is closed:** see "Second part" at the end. Elevation (B9) stays deferred.
Reviewed as `6ac17d3` and `b5608e6`; the corrections are under "Independent review" and "Second review".

## What a golfer gets

- **Their shots follow them.** A shot marked on the hole is saved to their account and counts on every phone they sign in on.
  Without signal it waits on the phone and goes later.
- **Nobody else's shots count.** Two golfers sharing a phone each see only their own. The released build shows 127 from both golfers'
  shots, this one 152 from the golfer's five.
- **My Bag says what the shots show:** "Tracked 152", Learning or Reliable, and "Use 152?" when it would change something. One tap
  takes it; the bag never changes by itself. The club's form shows the usual range, why the level is what it is, and the shots, each of which can be deleted.
- **The caddie says when the shots disagree** with the bag, and shows Learning or Reliable on a distance that came from them.
  Stats, My Bag and the caddie give one number. No new screen and no new setting.
- **A drive is measured from where the golfer stood** on the tee while GPS was on, not from the start of the mapped hole, which is
  often another tee. When only a point on the map is known (the start of the hole or the mapped tee box) the distance says "about" and is not learned from.

## The rules (`src/lib/shotRules.ts`)

1. A shot counts when it is from a real round, from the last 12 months, GPS measured both ends within 10 m (a point on the map is not a measurement), it is 20 to 420 yards and it
   was not played from rough, sand or a green.
2. The newest 30 per club are read. Under three quarters, or over a quarter more, of the club's longer shots (the 75th percentile) is a part swing, a
   mishit or a missed mark: listed, not counted.
3. The distance is the middle one; "usually" is the middle half. Under 5 shots nothing is said. **Learning:** 5 or more. **Reliable:** 15 or more
   from at least 3 rounds, because fifteen shots on one windy day are not fifteen proofs.
4. It is where the ball finished, roll included: a **total**, never a carry. "Use 152" sets the total. A carry the golfer entered stays as it is.
   Without one, the carry is worked out from the total by the club's usual roll (147) and marked "est.". The caddie gives an estimated carry more
   room over water and sand and never offers it as the bold line. An entered carry longer than the measured total cannot be right for that club: the caddie uses the
   worked-out one, as an estimate, and the club's form says so in one line. Learning and Reliable stand beside the tracked shots, never beside a carry.
5. It is offered when the bag has only an estimate, or differs by 5 yards or 3%, whichever is more. After "Keep mine", only when the shots move on.

## Whose shot is it

| On the phone | What happens |
|---|---|
| Marked while signed in | That account's. Sent to it once, under its own id. The app wrote that id with the shot, which is the evidence |
| Marked signed out, in a round this account has saved, from the same seat | Offered once in My Bag: Add them, or Not mine. Counts for no one until then |
| Marked signed out, anything else, or from before shots carried an owner | Counts for no account, is never sent, and can be deleted at the foot of My Bag |
| Another account's | Never read, never shown, never mentioned |

Signing out takes saved shots off the phone; unsent ones wait, unseen, for their owner.

**Real rounds only.** The round or the Cup itself is asked whether it is a real one; the phone's word is not taken. "Test" moves the shots out of the way
(the test round still shows them). "Cannot tell" is not "real": they stay on the phone, count for nothing, are asked about again once a day, and can be deleted at the foot of
My Bag. A shot marked on the test course's own ground never counts, whatever its round's record says. This covers shots from before this version, Ryder Cup matches included.

## The account side (`worker/shots.ts`)

One record a round in the golfer's own existing account object. No new service, storage class, migration or cost. Only that account's sign-in
reads, saves or deletes them: no friend, club or administrator route touches them, and the account's ordinary read leaves them out. The golfer's own data export has them. Deleted
shots cannot come back from another phone.

- **Deleting** is written down on the phone before anything is removed or sent, and stays written until the account confirms it. "Delete all" without
  a signal says "Deleted on this phone. Your account and other phones follow when you have signal." Shots marked after it are kept.
- **What came before Delete all** is decided by a number the account keeps, never by a clock. Each Delete all adds one. A phone sends the number it knew when its shots were
  marked; new shots with an older number are not taken, however long the request was on its way. Requests are safe to repeat, in any order. The phone that sent
  them keeps such shots, uncounted; under Tracked shots, which stays closed, the golfer can count or delete them. Nothing is sent again by itself.
- **Delete all said without a signal** removes everything that phone knew of or had sent. Shots another phone sent meanwhile are kept on that phone, uncounted, the same way. The one use of a
  clock is to spare: golf the account received more than an hour after it was said stays counted.
- **Late answers.** Every answer carries the account's revision; one older than an answer already seen is ignored.
- **Limits, exact:** 400 shots a round, 40 a hole, 10,000 an account, 200 KB a request, and 400 ids of deleted shots a round (10,000 an account), one check for every request that writes. When ids must make
  room, the oldest rounds' are replaced by a date in that round, and nothing from before it returns; no stored shot is lost for them. What is stored keeps
  its place. What is not taken is named in the answer: it stays on the phone, uncounted, and My Bag says how many. The tracker stops at 40 and 400 and says so. At 10,000
  the account's oldest rounds make room for newer golf.
- **A deleted round's** shots stop counting at once, return if it is restored within 30 days, and are erased after that: at every request, and by the
  account's own timer when nobody asks. A phone that still has them drops them and cannot send them back.

**Going back.** First to Phase A (`38b5b68`, live before it); `fab7f60` is the fallback before it. Both are tested on one storage: they ignore these records, a timer that comes due under
them does no harm, and shots marked while they were live are found and sent afterwards.

## Independent review of `6ac17d3`

`worker/p16b_sync_test.mjs` was run on both versions. On `6ac17d3` 45 checks fail, some in every section; on this version all 73 pass.

| Finding | Cause | Now |
|---|---|---|
| A deleted shot came back when the next question failed | The confirmation cleared the deletion, the list still had the shot | The round's part of the list is replaced by the confirmation itself |
| A late answer after Delete all restored shots | Answers were applied in the order they arrived | Revisions; Delete all is an intent, sent until confirmed, safe to send twice |
| 439 shots in a round of 400 | The limit was read once a hole | Counted shot by shot; the rest named, kept on the phone |
| Positions readable after 30 days; "anything new?" skipped the clean-up | Only the full list cleaned up | Every request first, and a timer |
| Phase A's test rounds and test Cups counted | They were stored under ordinary keys | The round or Cup is asked; the ground is checked |
| A tracked total became a verified carry | "Use" wrote both | Total and carry kept apart, as above |
| A mapped tee box counted as an exact position | Its error was taken as 0 | Shown as "about", never learned from |

Found by us on the way: more than 200 deletions without a signal were forgotten; shots a phone could not send were lost at sign-out; a phone with a slow clock lost shots marked
after Delete all; shots marked while an older version was live again would have been replaced by the account's copy.

## Second review, of `b5608e6`

The same file, sections 7 and 8. On `b5608e6` 32 checks fail; on this version all 117 pass.

| Finding | Cause | Now |
|---|---|---|
| An upload prepared before Delete all and received after it was accepted and counted | The time a request spent on its way was taken for a difference between two clocks | The account's own number decides, as above. The clock estimate is gone |
| 26 deletions of 400 shots stored 10,400 records | Only saving checked the account's limit, not deleting | One check for both; 10,000 at most |

Found by us on the way: a round too big for the account's 10,000 shots removed older rounds before it was turned away; the shots another phone had not sent yet were erased there by Delete all;
a phone closed in the middle of Delete all could have kept some of its copies.

## Proof

`worker/p16b_shots_test.mjs` and `worker/p16b_sync_test.mjs` (real server, several phones), `worker/p16b_rollback_test.mjs` (Phase A) and `worker/p16_rollback_test.mjs` (`fab7f60`), `ux/p16_shots_app_test.mjs` (running app: marking, both golfers, second phone,
signed-out shots, an upgraded phone with a test round, Delete all without a signal, caddie, Stats, 320 to 1280 px, both appearances). Screens: `docs/review/p16/shots/`.

## Decisions for the owner

1. **How long shots are kept.** Built as proposed: until the golfer deletes them.
2. **Signed-out golfers** keep shots on the phone only. Built as proposed.
3. **Reliable** needs 15 shots, and 3 rounds as well (the rounds are new).
4. **Shots already on a phone under the golfer's own account** are sent without asking, because the app recorded whose they were. If they should be offered
   first, as signed-out ones are, that is a small change.

## Known limits

- GPS cannot tell a missed mark from a long shot unless it is far off. Wind, slope and temperature are not taken out of a tracked distance.
- Rough and sand are known only where the map has them. Shots marked before this version have no lie, and a first shot of a hole from then is not used.
- A Ryder Cup match from before this version is found through the golfer's own list of Cups, or when they open that Cup. Until then its shots are held, not counted.
- Shots of a round that is no longer on the server and not saved to the account cannot be proven real. They stay on the phone, uncounted.
- A carry worked out from a total uses the usual roll of such a club, not the ground of the day.
- If Phase A is live when a deleted round's 30 days end, its shots are erased at the golfer's first request after coming forward again, not on the day itself. Phase A never shows them.
- A phone that has not heard of a Delete all cannot say whether what it marked is older or newer. Those shots wait on that phone, uncounted, until the golfer counts or deletes them.
- After more than 10,000 deletions, unsent shots older than a round's newest forgotten deletion are not taken in that round. They stay on the phone and are named.
- A golfer without a bag tracks by club name; those shots do not move to a club added later.

# Second part: the course is the screen

**Live since 2026-12-29 19:12 UTC** (`9d89e81`). Rollback: `340eaa9`. Pictures, before and after: `docs/review/p16/course/` (arcs: `arcs.jpg`, `arcs_tablet_landscape.jpg`).

## What a golfer gets

- **The course fills the screen** in everyday golf, leagues, tournaments, outings and the Ryder Cup. The mark, Share, Chat and Settings, the hole, the distances, the
  totals, the score bar and the navigation float over it. No header band, no tab row, no LIVE. On a 390 by 844 phone the map was 390 by 680, partly behind the navigation; it is now the whole 390 by 844.
- **Nothing about the connection while it works.** "Offline" after two and a half seconds away, "Saved · 3 offline", "Saving 2…" when it takes longer than a
  second, and what needs the golfer (a refused score, storage full), each in one short label. Synchronization itself is unchanged.
- **Leave, Scorecard, Hole.** Going to the Scorecard and back keeps the hole, the camera, the target, GPS and the selected golfer: the same map stays loaded.
- **One Scorecard with only the sections that mean something:** Scorecard, Net, Gross, Games.
- **Scoring did not get longer.** One tap records par, plus and minus, putts and fairway on the hole; Wolf and Bingo Bango Bongo are one tray above the score bar.
- **Hazards when asked.** The distance panel opens the caddie; the list says Reach, Clear and what is Then left. "Show on the map" draws them on this hole only.
- **The golfer's own spread.** From five shots marked with a target it says left or right and how far; from fifteen over three rounds their typical shot range can be drawn on the map.
- **Distance arcs, if they want them.** One switch in the hole's settings, off by default. See "Distance arcs".

## Sections by format

| Round | Sections |
|---|---|
| Stroke play and the individual formats | Scorecard, Net and Gross where that standing is played, Games when there are any |
| Match play, team formats, a scramble | Scorecard and Games; the match or team result stands in Games. No net or gross table is made up |
| League | Scorecard, and the league's own standing (net or gross); "Submit to league" above them |
| Tournament | Scorecard, Net and Gross as the event is played, and the link to the event's official board |
| Outing | Scorecard and Games (teams, skins, contests, flights, results), Net and Gross where golfers play their own ball |
| Ryder Cup | Scorecard (with the match's full status) and Games (every match of the Cup) |

The calculations are the ones that were there: `computeStandings`, the catalog's boards, `computeGames`, the Cup's own engine. `src/lib/roundSections.ts` only decides what is offered.

## The rules for hazards (`src/lib/caddie.ts`, `hazardList`)

1. Only mapped water and sand within 35 yards of the way to the green (by the landing spot, when one is chosen). None mapped: it says so. Nothing is guessed.
2. Reach and Clear are straight distances to two points **on the mapped outline**, and those two points are marked on the map. A hazard the line of play crosses: **Reach** is where the line enters it, **Clear** where it leaves it. A hazard beside the line: its nearest and farthest mapped point; it is never given an edge on the line. **Then left** is from
   the far edge to the middle of the green. With a landing spot, the list also says how far that spot is short of it or past it.
3. "Measured from you to the mapped edges" only with a current GPS position. Otherwise "Approximate": from the mapped tee, or because the position is not current.
4. It says that Clear is the far edge and not a club's carry.
5. A hazard is measured yard by yard along the line. More than ten yards of dry ground make two of it; bunkers of one side with less than ten yards between them are one line.

6. **The suggestion weighs every hazard a shot could find,** in any order: water behind a bunker counts as water. It looks across the width a shot can find, not at one edge, so a distance named in a reason says "about".
   A safer club is offered only when there is trouble in front that it clears and it finds none itself. When nothing is clear, no club is suggested.

## The rules for the typical shot range (`src/lib/shotRules.ts`)

1. **An aim is recorded only when the golfer set the target themselves** (a tap on the map or the end of a drag) while standing at the ball, on a good, current position, within 20 yards of where the shot
   started. The target must be at least 20 yards away, and a finish more than 45 degrees off it, or behind the golfer, has no side; its distance still counts. A target set at an earlier ball is not used for the next shot. The flag and the map's default target are never taken as an aim. A shot from before this version has none, and gets none.
2. Under five aimed shots of a club nothing is said about left and right. Five or more: Learning. Reliable: fifteen aimed shots over three rounds, counted by themselves, not with the distances.
3. Without enough aims the drawing shows two short edges, how far the ball usually finishes, and says "Typical distance".
4. The range is of **where the ball finished** (roll included). It never becomes a carry.
5. Distance and side each leave out the farthest tenth at either end, and they are read apart. Together they do not say how many shots finish in the area, so GS2 never does: it is a "typical shot range", and "est. for today" when wind, slope, temperature or the lie moved it.

## Distance arcs (`src/lib/distanceArcs.ts`, `src/components/hole/DistanceArcs.tsx`)

1. **One switch, "Distance arcs", in the settings that were already on the hole.** Off by default; kept on the phone for every round.
2. Every 50 yards, or every 50 meters for a golfer who uses meters, up to the green. Where two would stand closer than 42 pixels: every 100, then every 200.
3. Measured from the golfer on the GPS the hole already has. Before that from the mapped tee, and when the position is old or poor: each number then starts with "≈".
4. The same earth as Front, center and back, so 150 lies exactly where the hole measures 150, however the map is turned.
5. A label gives way to every control, the target, the golfer, hazards and the caddie. An arc without room for its number is not drawn.
6. No request, no polling, no new service: it listens to the map's own movements and the existing position.
7. They are plain distances, so they stay where club advice is off, exactly as Front, center and back do.

## Safe, bold, layup

- **Reliable:** the room kept from water and sand is the golfer's own short and long shots (one in ten is shorter, one in ten longer), at least six yards, and their own width at the target.
- **Learning or less:** never less room than the fixed margin of today.
- **An estimated carry** keeps the extra room it had and is never offered as the bold line. The bag is never changed.
- **Corrected on the way:** on a par 3 across a lake that also lies beside and behind the green, the lake was read as one hazard from 120 to 392 yards, and the caddie proposed laying up with a sand
  wedge. That is live today (register S10).
- **In a competition without advice** (tournaments, leagues unless they allow it, a Cup that says so) there is no club, no hazard list and no spread. Front, center and back stay. One switch: `adviceRestricted`.

## Decisions taken, open to the owner

| Decision | Why |
|---|---|
| Hazard distances are off where club advice is off | The Rules allow a device to give distances. They stand in the caddie's sheet beside a suggestion, so they follow the one existing switch. They could be allowed on their own later |
| A round opened without a score opens on the Scorecard, as it opened on the Leaderboard | Unchanged behavior: an unfinished round of the golfer's opens on their next hole |
| Aims are kept in memory while the hole is open | No new storage of where a golfer aims. If GS2 is closed between setting the target and marking, that shot has no side |
| On a phone on its side the navigation stands left and the score bar right | The hole runs down between them |

## Known limits

- After a rollback to `340eaa9`, shots saved meanwhile lose their aim (distances stay).
- The simple course outline shown without a satellite map has no target, so no aim.
- A hole without mapped hazards has an empty list, even if there is water in the picture.
- A course without hole maps keeps the page layout with cards, with the same header and navigation.
- A target set after the shot but before leaving the spot counts as that shot's aim: the phone cannot tell the two apart.
- On a small screen a hazard or an arc without room for its label is not drawn until the golfer zooms in.
- Distance arcs are flat distances, like Front, center and back. They do not include slope or wind.
- Not tested on a physical iPhone. Chromium at phone sizes, and WebKitGTK, are not Safari.

## Independent review of `e19d3f1`

| Finding | Cause | Correction | Proof (fails on `e19d3f1`, passes now) |
|---|---|---|---|
| The 7 iron into water, "Lands on the number" | The caddie looked at the first hazard a shot could find, and only then asked if it was water | Every hazard is weighed, for picks, safer and bolder choices, a golfer's own width and layups | The review's hole from real shapes; every order of four sets of hazards; 3,000 random holes |
| Also found: a "safer" club that itself found sand, or was offered for trouble behind the green | The same single look | Safer only when trouble in front is cleared and none is found | 177 of 3,000 random holes before, 0 now |
| Reach and Clear could be points beside the hazard | They were taken from the width of the shot, drawn on its center line | Points on the mapped outline, marked on the map | Every shown point within 0.6 yards of the outline (26 were not) |
| A shot straight back counted as on line | Only the distance across the line was used | Forward projection and angle; beyond 45 degrees there is no side. The distance stays | The review's coordinates; right, left, 44 and 46 degrees, back, stale, next hole |
| A ball that went a few yards kept the first target | The old target was near the new spot | A target belongs to the ball it was set at | A 12-yard shot, then the next |
| "8 of 10 finish here" | Two separate ranges do not say how many finish in both | "Typical shot range"; "est. for today" when adjusted | Twenty shots over three rounds, 12 inside |
| The bar over the tee | It stood above the score bar | Its lines are the last lines of the distance panel; the hole moves only if that panel would stand on it and the golfer has not moved the map | Three holes on eight screens: tee and green in the clear |

Found on the way: the distance in a reason ("Short of the water at 215") was in yards for golfers who use meters. Corrected.

## Cost

| | Live `340eaa9` | This version |
|---|---|---|
| All of the app's code, compressed | 948 KB | 957 KB |
| The hole and its map module, compressed | 15.5 KB | 19.0 KB |
| Map pictures when a hole opens (390 x 844, test imagery) | 12 | 12 |
| Three more holes | 17 to 19 | 17 to 19 |
| Hole, Scorecard and back | 0 | 0 |
| Fifteen seconds of standing still: map pictures and server requests | 0 and 0 | 0 and 0 |

No timer, service or background request was added. Hazards and spread are worked out on the phone when the caddie is opened. Counted in Chromium; battery on an iPhone was not measured.

## Test expectations that changed, and why

Every functional assertion stands. What changed is where a test looks, because the approved layout moved it:

| Before | Now |
|---|---|
| Tabs Leave, Leaderboard, Play; and Hole, Scorecard, Games on the hole | Leave, Scorecard, Hole; the sections on the Scorecard |
| "The map ends at the navigation, header to tabs at most 4 px" | "The map is the whole screen; no floating control touches another; all clear the home indicator" |
| The LIVE label as the proof that everything is saved | The header's own state (`data-sync="live"`) with nothing drawn |
| Match banner above the hole, at most 150 px | One line in the hole panel; the panel at most 96 px. The full status opens the Cup's Scorecard and is checked there, word for word as before |
| Group row above the map | The group is chosen in Settings; another group's hole says "View only" |
| "Saving 1 change" in a second banner | "Saving 1…" in the header |

| The standing line's own spoken label ("Sixes, Holes 1–6, Sam and Bruce 1 up") | The button is named by the text it shows, the hole and the standing, then "All standings". The accessibility audit found that the two differed |

The accessibility audit used to look at the hole without a map and by the old tabs. It now opens the full-screen hole itself in every format, with the caddie open and with hazards drawn (255 checks). It also
found the same naming fault, live today, on the Ryder Cup buttons that choose whose score is entered; corrected.

New: `worker/p16c_caddie_test.mjs` (the rules) and `ux/p16c_course_app_test.mjs` (every format and size in the running app; opening anything changes no score, shot, target or hole).

# Hole View refinements (owner, 2026-12-29)

On top of the live `9d89e81`. All six ways to play use the one hole view, so each change is made once. No server change, no new service, no new cost. Pictures: `course/track_shot.jpg`,
`track_shot_wide.jpg`, `away.jpg`, `top_edge.jpg` (the "before" pictures were taken without satellite tiles; the panels are what they compare).

## 67,624 yards: what it was

A true distance to a true position. A phone placed 38.4 miles from the same kind of hole gives exactly 67,624 in the live build, and a second, separate calculation agrees. The defect was that nothing
asked whether the golfer was at the course.

- **Away** means more than one mile from the nearest mapped tee, green or line of **any** hole of the round (`src/lib/courseRange.ts`). Never decided from the hole on screen or its fairway, so a wild shot or
  a partly mapped course is still golf. With nothing mapped, nothing is claimed.
- Away, everything is what it is before GPS: distances, target, caddie, hazards and arcs from the mapped tee, marked "From mapped tee", with "38 mi away" under it. No blue dot, no recorded shot.
- At the course every distance is the golfer's own. Over 1,000 yards the distance stays and the club is left out: no golfer plays that shot.

## Track Shot

- One section under the distances, same width and surface; on a phone on its side it stands beside them. One club field, one Mark button. After a shot: its number, distance and Undo.
- The wheel holds My Bag. The club under the line is the club: nothing to confirm. Mark works while it is open. The club is remembered for each golfer on the phone (`gs:shotclub`) and forgotten at sign-out.
- Recording, GPS checks, undo, sync, privacy and learning are untouched: `useShotTracking` and `shotRules` are the same code. The privacy line moved to Settings, "About distances and shots".
- On the smallest phones with a game's buttons on screen, only the distance to the center stays while Track Shot is open.

## The top edge

- The picture already ran to the edge the phone gives it. **In the installed app iOS gives the page the strip behind the clock only with one setting for the whole app** (`black-translucent`): it
  would put white clock digits on every light screen, needs the icon to be added again, and by several developers' reports newer iOS versions lay a blur over the top of every screen with it. It is not used.
- Instead the strip is the course's dark, the fallback the owner asked for. Where a phone does report a see-through bar, the picture runs behind it with a soft shade and the controls stay below.
- Other screens keep their colours. **Not proven on a physical iPhone:** how iOS picks that colour is known from reports, not from Apple. D9.

## Test expectations that changed, and why

`hole_parity`, `p16_shots_app`, `p16c_course_app`, `p12r3_mapcenter_app` and `p3b_course_geometry` looked for the old panel, its club buttons or the old name of the help entry. They now use Track Shot, the wheel and
"About distances and shots". What a shot must be, where it is kept and who sees it is asserted as before.
