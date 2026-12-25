# iPhone acceptance checklist (owner)

For the build under review, on your own iPhone. About 30 minutes. Everything in this build was checked in Chromium
on a computer; none of it has been checked on an iPhone, so this list is that check.

For any step that goes wrong, send back: the step number, a screenshot, and what you tapped just before. Use test
rounds and the test club, so nothing real is changed.

## Before you start: the test site

These steps are for a separate test site, `https://greenside-test.smiller6100.workers.dev`. It exists only after the
owner has approved creating it. It has its own empty storage: nothing you do there can reach the live site or a real
golfer, and no live account, round or course appears there. Every page carries a small "TEST SITE" label and its Home
Screen icon is named "GS2 TEST", so it cannot be mistaken for the live app.

Set up once, about 10 minutes:

- a. In Cloudflare, open the Worker named `greenside-test` (not `greenside`), Settings, Variables and Secrets. Add
  `ADMIN_KEY` as a secret: a new password that is not the live one. Do not send it to anyone, including Claude.
- b. On the iPhone, open the address in Safari and create an account with a username and password. On the Friends
  screen, copy "Your friend code" (it starts with `a_`).
- c. In the same Cloudflare screen add `PLATFORM_OWNERS` with that code. Reload the test site, open Course Management
  and tap "Set up / open the test club".
- d. In Safari tap Share, Add to Home Screen. Sign in again from the icon: iPhone keeps the two separate.

Two courses are already there: "Test Map Verified" for step 3 and "Test Map Withheld" for step 4. For step 3, away
from the course the distances are measured from the tee. Search finds fewer real courses than the live site, and reading
a scorecard from a photo is switched off.

## If time is short: these first

Only a real iPhone can answer these. A computer's browser cannot stand in for them.

| Order | Steps | Why it needs the phone |
|---|---|---|
| 1 | 16, 17, 18 | Scores entered in Airplane Mode must survive closing the app and send themselves later. iPhone storage and app closing are its own. |
| 2 | 1, 2 | The blank map was reported on an iPhone and never reproduced elsewhere. |
| 3 | 5, 6 | Whether your thumb hits the right score cell, and whether the home bar covers a control. |
| 4 | 14, 24 | The iPhone's own font, text size and rotation. |
| 5 | 3, 4 | Location permission and distances where you stand. |

The other steps were exercised in a computer's browser and are less likely to differ on the phone, but the acceptance
is all 25.

## A. Mapping

1. In Safari, sign in and open Course Data Admin. Open a course and its map.
   Expect: the satellite picture and the hole lines appear within a few seconds.
   If not: tap Map diagnostics, tap Copy, and paste the text into your reply.
2. Open the app from its Home Screen icon and repeat step 1.
   Expect: the same map. If it is blank here but fine in Safari: send the Map diagnostics text and say "Home Screen".
3. Start a round on a course whose map is validated. Open the hole view on holes 1, 2 and 10.
   Expect: each hole shows its own tee and green, with distances that look right for where you stand.
   If not: send a screenshot and the course name, tee and hole number.
4. Start a round on a course marked "awaiting verification". Open the hole view.
   Expect: a plain message that the map is awaiting verification, no distances, and score entry working as usual.
   If distances are shown, or you cannot enter a score: send a screenshot and the course name.

## B. Score entry

5. On the live scorecard, enter scores for two golfers on three holes.
   Expect: every number is readable, each tap lands on the cell you meant, and the totals are right.
   If not: send a screenshot, and say which cell was hard to hit.
6. In the hole view, enter a score with the controls at the bottom of the screen, then go to the next hole.
   Expect: the score is saved and shows on the card; nothing is hidden behind the iPhone's home bar.
7. Open Add a past round, choose a course and tee, and type all 18 scores with quick entry.
   Expect: the keypad moves you from hole to hole, no box is cut off, and the total matches your card.
   If not: send a screenshot of the grid.

## C. History corrections

8. Open a finished round in History. Edit one score, one putts figure and one fairway, then save.
   Expect: the round shows the new values, and so do its totals.
9. On the same round, change the course or the tee, then save.
   Expect: the new course and tee show on the round; your scores are untouched.
10. Delete a test round, then tap Undo straight away.
    Expect: the round goes, then comes back complete.
    For 8 to 10, if anything is lost or a button does nothing: send a screenshot and the round's date.

## D. Recently searched courses

11. Start a new round, search for a course and pick it. Go back and open the course search again.
    Expect: the course is listed under Recently searched.
12. Tap it.
    Expect: it opens ready to play. It must not ask you to scan or photograph a scorecard.
    If it does: send a screenshot and the course name.

## E. Statistics

13. Open Stats and look at Recent rounds.
    Expect: every value and label is complete, with nothing cut off at the edge.
14. In iPhone Settings, Display & Brightness, Text Size, move the slider to the largest. Reopen Stats.
    Expect: larger text, still nothing cut off or overlapping. Put the text size back afterwards.
    If not: send a screenshot with the text size you used.

## F. Offline recovery

15. Start a test round with a Wolf or Bingo Bango Bongo game and a press available. Play one hole normally.
16. Turn on Airplane Mode. Enter scores for the next two holes, make the Wolf or Bingo Bango Bongo pick for one of
    them, and start a press.
    Expect: each one shows as saved on the phone and waiting to send. Nothing says it failed, and nothing vanishes.
17. Still in Airplane Mode, close the app fully (swipe it away), then open it again from the Home Screen.
    Expect: the app opens, the round is there, and the scores, the pick and the press are still shown as waiting.
18. Turn Airplane Mode off and wait up to a minute.
    Expect: the waiting marks clear by themselves; the scores, the pick and the press are all there, once each.
19. If you have a second phone or a computer, open the same round on it.
    Expect: the same scores, pick and press.
    For 16 to 19, if anything is missing, doubled or stuck waiting: send a screenshot from each device and the time.

## G. Clubhouse displays

20. With no round in play at the test club, open the clubhouse TV display.
    Expect: the course map or a calm "no groups on the course" message. Not a blank screen, and not an error.
21. In the display's options, choose each of the four layouts in turn: full-screen course map, map with
    leaderboard on the left, map with leaderboard on the right, leaderboard only.
    Expect: each one fills the screen with nothing cut off.
22. Start a test round at the test club and enter a few scores. Look at the display again in all four layouts.
    Expect: the group appears on the map and on the leaderboard within about a minute, on the right hole.
23. Look at the hole numbers on the map.
    Expect: each number can be read. Numbers that sit on top of each other where two tees are close is a known
    fault; tell us which holes.
    For 20 to 23, if anything is wrong: send a photo of the screen and say which layout.

## H. Finish

24. Turn the phone sideways and back on the scorecard and on the hole view.
    Expect: the screen redraws properly both ways.
25. Reply with the step numbers that passed and the ones that did not. "All 25 passed" is a complete answer.
