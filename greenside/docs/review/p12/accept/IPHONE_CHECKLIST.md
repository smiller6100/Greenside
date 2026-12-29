# iPhone checklist

<!-- Made by `node tools/test_site.mjs doc` from tools/test_site_steps.mjs. Edit it there. -->

For release candidate `fb3ea6506b0b3b2099683885b496bcaf2be48eb8`. The same list is on the test site itself, where each step has a button that opens the
right screen: tap the brown TEST SITE label on the left edge. The test site has its own storage. Nothing done there can reach the live app.

Test address (works only after the owner has approved creating it): https://greenside-test.smiller6100.workers.dev

## Get ready (about 3 minutes)

1. Open the test address in Safari on your iPhone.
2. Tap the round button at the top right. Sign in with username pattest and the password you chose for the test site.
3. Do step 1 there, in Safari.
4. Then tap Safari's Share button, Add to Home Screen, Add. The icon is named GS2 TEST.
5. Open the GS2 TEST icon and sign in once more. Do all the other steps from this icon.
6. Tap the brown TEST SITE label on the left edge of any screen to come back to this list.

### Before the test site password is set

The practice sign-ins and Course Data Admin do not exist yet. On the test site, tap the round button at the top right,
then Create account, and use Pat Tester as your name. Skip steps 1, 2, 8, 9, 10, 13, 19, 20, 21, 22, 23, 25 until the password is set. The other
steps, 10 of the 12 must-pass ones among them, can be done now.

## If something goes wrong

Take a screenshot (side button and volume up together). On the step, tap Problem, then Send report. Send the screenshot
and the report to Claude. If you cannot do that, the screenshot and the step number are enough. The report adds technical
details by itself: iPhone version, screen size, connection, waiting scores and recent errors. It never includes your
password, names, scores or location.

## Must pass (12 steps, about 20 minutes)

The release stops if one of these fails.

**1. The map opens in Safari**

- Do: Do this one in Safari, not from the Home Screen icon.
- Do: Tap Open it. Type your test site password and tap Log in.
- Should happen: Within about 10 seconds you see a satellite picture with a golf hole drawn on it.
- It fails if: The map stays blank, grey or loading. If a Map diagnostics button is there, tap it, tap Copy, and paste that into your report too.

**2. The map opens from the Home Screen icon**

- Do: Open the GS2 TEST icon.
- Do: Tap Open it. Type your test site password and tap Log in.
- Should happen: The same map as in step 1.
- It fails if: The map is blank here, even if Safari was fine.

**3. Distances on a checked course**

- Do: Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.
- Do: Look at the yellow number (C, the middle of the green) on holes 1, 2 and 10. The arrows beside the hole number change the hole.
- Should happen: About 413 on hole 1, 523 on hole 2 and 425 on hole 10, give or take 15. Each hole shows a different picture with its own green.
- It fails if: Two holes show the same picture, a hole has no green, or a number is far from these.

**4. No distances on an unchecked course**

- Do: Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.
- Do: Enter a score for Pat on hole 1.
- Should happen: The message "Hole map awaiting verification. Scoring is unaffected." There is no map and no distance to the green. The score saves. (The yardage printed on the card is still shown. That is correct.)
- It fails if: A map or a distance to the green is shown, or the score does not save.

**5. Tapping scores on the scorecard**

- Do: Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.
- Do: Tap Scorecard at the bottom.
- Do: Enter scores for Pat and Robin on holes 3, 4 and 5.
- Should happen: Every tap opens the box you meant, every number is readable, and the totals add up.
- It fails if: The wrong box opens, a number is cut off, or a total is wrong.

**6. Buttons on the hole map**

- Do: Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.
- Do: Tap Hole at the top and go to hole 6.
- Do: Use the minus and plus buttons to enter a score, then go to hole 7.
- Should happen: The score is there when you go back to hole 6. The iPhone's own bar at the bottom covers nothing.
- It fails if: A button is covered or hard to tap, or the score is missing.

**14. Large text**

- Do: In the iPhone's Settings: Display & Brightness, Text Size. Slide it all the way to the right.
- Do: Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.
- Do: Look at Hole and at Scorecard. Put the text size back afterwards.
- Should happen: You can still read and use everything.
- It fails if: Words sit on top of each other, or a button cannot be reached.

**15. No signal, part 1: get ready**

- Do: Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.
- Do: Go to hole 2 and tap the score number to record it.
- Should happen: The score stays, and the top of the screen says nothing about saving.
- It fails if: The top of the screen says Saving, Offline or unsynced for more than a minute.

**16. No signal, part 2: play without it**

- Do: Turn on Airplane Mode, and make sure Wi-Fi is off too. Go back to the round.
- Do: On hole 3: enter a score, choose a partner beside "Wolf", then tap the Nassau line under the hole number and tap "Press from hole 3".
- Do: On hole 4: enter a score.
- Should happen: Everything you entered stays on the screen. The top of the screen says Saved, with a number and the word offline.
- It fails if: A score, the partner or the press disappears, or the top of the screen still says nothing after a minute.

**17. No signal, part 3: close the app**

- Do: Still in Airplane Mode: swipe up and flick GS2 TEST away to close it.
- Do: Open it again from its icon and tap Resume round.
- Should happen: The app opens. The scores on holes 3 and 4, the partner and the press are still there.
- It fails if: The app does not open, or anything from step 16 is missing.

**18. No signal, part 4: signal is back**

- Do: Turn Airplane Mode off, go back to the round and wait one minute.
- Should happen: The word offline goes away by itself. Both scores, the partner and the press are there, once each.
- It fails if: Something is missing or doubled, or it still says offline after two minutes.

**24. Turning the phone**

- Do: Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.
- Do: Turn the phone sideways and back, on Hole and then on Scorecard.
- Should happen: The screen redraws properly both ways.
- It fails if: Part of the screen is missing, or a button cannot be reached.

## Extra checks (13 steps)

These already passed in a computer's browser. A failure is recorded and judged; it does not stop the release by itself,
unless a score is lost or wrong.

**7. Typing in an old round**

- Do: Tap Open it, then Add a past round, then Enter it by hand.
- Do: Tap Search for the course and choose Test Map Verified and a tee.
- Do: Type all 18 scores, then tap Save to my history.
- Should happen: It moves to the next hole by itself, and the total matches what you typed.
- It fails if: A box is cut off, it stops moving on, or the total is wrong.

**8. Correcting an old round**

- Do: Tap Open it. Find the finished round with score 78 and tap its pencil.
- Do: Tap Edit scores, putts and fairways. Change one score, one putts number and one fairway.
- Should happen: The round shows your new numbers, and its total in History has changed to match.
- It fails if: A change is lost.

**9. Changing the tee of an old round**

- Do: Tap Open it. Find the finished round with score 79 and tap its pencil.
- Do: Under Course and tee, choose another tee and save it.
- Should happen: The new tee shows. The score is still 79.
- It fails if: Any score changed or disappeared.

**10. Delete and undo**

- Do: Tap Open it. Find the finished round with score 80, tap its bin, then Delete round.
- Do: Tap Undo straight away.
- Should happen: The round disappears, then comes back with its score of 80.
- It fails if: It does not come back, or comes back without its score.

**11. Recently searched courses**

- Do: Tap Open it. Tap Search for a course, type Test Map, and choose Test Map Verified.
- Do: Go back to the first screen and tap Search for a course again.
- Should happen: Test Map Verified is listed under Recently searched.
- It fails if: It is not listed.

**12. Using a recent course**

- Do: Tap Open it, tap Search for a course, and choose Test Map Verified under Recently searched.
- Should happen: It is ready to play, with its tees.
- It fails if: It asks you to scan or photograph a scorecard.

**13. Stats fit the screen**

- Do: Tap Open it and scroll down to Recent rounds.
- Should happen: Every number and word is complete.
- It fails if: Something is cut off at the edge.

**19. The same round on another device**

- Do: On a second phone or a computer, open the test address and sign in as robintest with the same password.
- Do: Open this list there, tap Open it on this step, and choose Robin Tester.
- Should happen: The same scores, partner and press as on your iPhone.
- It fails if: Anything is different.

**20. Clubhouse TV with nobody playing**

- Do: Tap Open it. It is made for a big screen, so a computer shows it best.
- Should happen: A course map, or a calm message that no groups are out.
- It fails if: A blank screen or an error.

**21. The four TV layouts**

- Do: Tap Open it, then the Display layout button.
- Do: Choose each of the four layouts in turn.
- Should happen: Each one fills the screen.
- It fails if: Something is cut off or empty.

**22. A group on the TV**

- Do: Tap Open it, tap Join Group 1, then Hole. Enter scores on holes 1 and 2.
- Do: Open the TV from step 20 again and wait a minute.
- Should happen: The TV counts one group out, and its list shows the group on the hole you are playing. The group is drawn on the map only if a golfer shares location.
- It fails if: The group is missing from the list, or on the wrong hole.

**23. Hole numbers on the TV map**

- Do: Tap Open it and look at the hole numbers.
- Should happen: You can read each one. Two numbers touching where tees are close together is a known fault.
- It fails if: A number is missing. Say which holes.

**25. League, tournament and Ryder Cup**

- Do: Open each one with its button on this step.
- Should happen: The league shows Week 1, the tournament says you're in, and the Ryder Cup shows a live match, Pat against Robin.
- It fails if: One of them does not open, or is empty.
