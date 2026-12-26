# iPhone checklist for the live app

10 steps, about 20 minutes. Do them in order, on your iPhone, from the GS2 icon on your Home Screen.

This is your real app. Use a new practice round, and leave your old rounds, leagues and events alone.

## If something goes wrong

1. Take a screenshot (side button and volume up together).
2. Send it to Claude with the step number, for example "Step 6 failed".

## Get ready

1. With signal, open GS2, wait 10 seconds, then swipe up and flick it away. Open it again. This loads the new version.
2. Check that you are signed in.

## Must pass

**1. Your things are still there**

- Do: open History, then Stats, then a league or event you use.
- Should happen: your rounds and numbers are as you remember them.
- It fails if: anything is missing or different, or you were signed out.

**2. Start a practice round**

- Do: on the first screen, search for a course you know well and choose it. Add three made-up golfers. Tap Add side game and choose Wolf. Tap Create round.
- Should happen: the round opens, and the top right corner says LIVE.
- It fails if: it does not open, or does not say LIVE within a minute.

**3. The hole map and distances**

- Do: tap Play, then Hole. Look at holes 1, 2 and 10. The arrows beside the hole number change the hole.
- Should happen: each hole shows its own picture, tee and green, and a believable distance. If you see "Hole map awaiting verification. Scoring is unaffected." instead, that also passes: the course has not been checked yet, so no distance is shown on purpose. Tell Claude which course.
- It fails if: the map stays blank, two holes show the same picture, or a distance is clearly wrong for that hole.

**4. Tapping scores**

- Do: tap Scorecard. Enter scores for two golfers on holes 1, 2 and 3. Tap Done after each one.
- Should happen: every tap opens the box you meant, every number is readable, and the totals add up.
- It fails if: the wrong box opens, a number is cut off, or a total is wrong.

**5. Turning the phone, and large text**

- Do: turn the phone sideways and back, on Hole and on Scorecard. Then in the iPhone's Settings, Display & Brightness, Text Size, slide all the way to the right and look at both again. Put the text size back afterwards.
- Should happen: everything redraws properly, and you can still read and tap everything.
- It fails if: part of the screen is missing, words sit on top of each other, or a button cannot be reached.

**6. No signal: keep playing**

- Do: turn on Airplane Mode and make sure Wi-Fi is off. Go back to the round. On hole 4, enter a score and choose a partner under "Wolf this hole". On hole 5, enter a score.
- Should happen: everything stays on the screen. The top right corner says Saved, with a number and the word offline.
- It fails if: anything you entered disappears, or the corner still says LIVE after a minute.

**7. No signal: close the app**

- Do: still in Airplane Mode, swipe up and flick GS2 away. Open it again and tap Resume round.
- Should happen: the app opens, and everything from step 6 is still there.
- It fails if: the app does not open, or anything is missing.

**8. Signal is back**

- Do: turn Airplane Mode off, go back to the round and wait one minute.
- Should happen: the corner goes back to LIVE by itself. Both scores and the partner are there, once each.
- It fails if: something is missing or doubled, or it still does not say LIVE after two minutes.

**9. The admin map**

- Do: open Course Data Admin the way you usually do, choose a course and open its map. Look only. Do not save anything.
- Should happen: within about 10 seconds you see a satellite picture with the holes drawn on it.
- It fails if: the map stays blank, grey or loading. If a Map diagnostics button is there, tap it, tap Copy, and send that text too.

**10. Clean up**

- Do: open History, find the practice round and tap its bin.
- Should happen: only that round goes away.
- It fails if: it does not go away, or another round changes.

## One question about maps

Between the evening of December 23 (US time) and this release, the map editor could shift a drawing while you tapped. If
you drew or edited a map in that time, send Claude the course name. Not sure? In Course Data Admin, open Activity and
send a screenshot. No map has been changed.
