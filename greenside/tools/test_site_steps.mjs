// The owner's iPhone checklist, in one place: the panel on the test site (tools/test_site_panel.js) and the printed copy
// (docs/review/p12/accept/IPHONE_CHECKLIST.md, `node tools/test_site.mjs doc`) are both made from it.
// must: a failure stops the release. open: which prepared screen the step's button opens (tools/test_site_data.mjs).
export const LOGIN = "pattest", LOGIN2 = "robintest";
export const SETUP = [
  "Open the test address in Safari on your iPhone.",
  `Tap the round button at the top right. Sign in with username ${LOGIN} and the password you chose for the test site.`,
  "Do step 1 there, in Safari.",
  "Then tap Safari's Share button, Add to Home Screen, Add. The icon is named GS2 TEST.",
  "Open the GS2 TEST icon and sign in once more. Do all the other steps from this icon.",
  "Tap the brown TEST SITE label on the left edge of any screen to come back to this list.",
];
// Until the owner has chosen a password there are no practice sign-ins to give out: the owner uses an account of their own,
// and the steps in WAITS (admin password, the test club, or the practice golfer's own history and events) wait for it.
export const OWN_SETUP = [
  "Open the test address in Safari on your iPhone.",
  "Tap Safari's Share button, Add to Home Screen, Add. The icon is named GS2 TEST. Do everything from this icon.",
  "Tap the round button at the top right, then Create account. Choose a username and a new password just for this test site. Use Pat Tester as your name.",
  "Tap the brown TEST SITE label on the left edge of any screen to come back to this list.",
  "Steps marked Waits need the test site password, which has not been set yet. Skip them for now.",
];
export const WAITS = [1, 2, 8, 9, 10, 13, 19, 20, 21, 22, 23, 25];
const JOIN = "Tap Open it. If it asks for your name, tap Pat Tester. Then tap Hole at the bottom.";
export const STEPS = [
  { n: 1, must: true, open: "adminMap", title: "The map opens in Safari", do: ["Do this one in Safari, not from the Home Screen icon.", "Tap Open it. Type your test site password and tap Log in."], expect: "Within about 10 seconds you see a satellite picture with a golf hole drawn on it.", fail: "The map stays blank, grey or loading. If a Map diagnostics button is there, tap it, tap Copy, and paste that into your report too." },
  { n: 2, must: true, open: "adminMap", title: "The map opens from the Home Screen icon", do: ["Open the GS2 TEST icon.", "Tap Open it. Type your test site password and tap Log in."], expect: "The same map as in step 1.", fail: "The map is blank here, even if Safari was fine." },
  { n: 3, must: true, open: "roundVerified", title: "Distances on a checked course", do: [JOIN, "Look at the yellow number (C, the middle of the green) on holes 1, 2 and 10. The arrows beside the hole number change the hole."], expect: "About 413 on hole 1, 523 on hole 2 and 425 on hole 10, give or take 15. Each hole shows a different picture with its own green.", fail: "Two holes show the same picture, a hole has no green, or a number is far from these." },
  { n: 4, must: true, open: "roundWithheld", title: "No distances on an unchecked course", do: [JOIN, "Enter a score for Pat on hole 1."], expect: "The message \"Hole map awaiting verification. Scoring is unaffected.\" There is no map and no distance to the green. The score saves. (The yardage printed on the card is still shown. That is correct.)", fail: "A map or a distance to the green is shown, or the score does not save." },
  { n: 5, must: true, open: "roundLive", title: "Tapping scores on the scorecard", do: [JOIN, "Tap Scorecard at the bottom.", "Enter scores for Pat and Robin on holes 3, 4 and 5."], expect: "Every tap opens the box you meant, every number is readable, and the totals add up.", fail: "The wrong box opens, a number is cut off, or a total is wrong." },
  { n: 6, must: true, open: "roundLive", title: "Buttons on the hole map", do: [JOIN, "Tap Hole at the top and go to hole 6.", "Use the minus and plus buttons to enter a score, then go to hole 7."], expect: "The score is there when you go back to hole 6. The iPhone's own bar at the bottom covers nothing.", fail: "A button is covered or hard to tap, or the score is missing." },
  { n: 7, must: false, open: "history", title: "Typing in an old round", do: ["Tap Open it, then Add a past round, then Enter it by hand.", "Tap Search for the course and choose Test Map Verified and a tee.", "Type all 18 scores, then tap Save to my history."], expect: "It moves to the next hole by itself, and the total matches what you typed.", fail: "A box is cut off, it stops moving on, or the total is wrong." },
  { n: 8, must: false, open: "history", title: "Correcting an old round", do: ["Tap Open it. Find the finished round with score 78 and tap its pencil.", "Tap Edit scores, putts and fairways. Change one score, one putts number and one fairway."], expect: "The round shows your new numbers, and its total in History has changed to match.", fail: "A change is lost." },
  { n: 9, must: false, open: "history", title: "Changing the tee of an old round", do: ["Tap Open it. Find the finished round with score 79 and tap its pencil.", "Under Course and tee, choose another tee and save it."], expect: "The new tee shows. The score is still 79.", fail: "Any score changed or disappeared." },
  { n: 10, must: false, open: "history", title: "Delete and undo", do: ["Tap Open it. Find the finished round with score 80, tap its bin, then Delete round.", "Tap Undo straight away."], expect: "The round disappears, then comes back with its score of 80.", fail: "It does not come back, or comes back without its score." },
  { n: 11, must: false, open: "home", title: "Recently searched courses", do: ["Tap Open it. Tap Search for a course, type Test Map, and choose Test Map Verified.", "Go back to the first screen and tap Search for a course again."], expect: "Test Map Verified is listed under Recently searched.", fail: "It is not listed." },
  { n: 12, must: false, open: "home", title: "Using a recent course", do: ["Tap Open it, tap Search for a course, and choose Test Map Verified under Recently searched."], expect: "It is ready to play, with its tees.", fail: "It asks you to scan or photograph a scorecard." },
  { n: 13, must: false, open: "stats", title: "Stats fit the screen", do: ["Tap Open it and scroll down to Recent rounds."], expect: "Every number and word is complete.", fail: "Something is cut off at the edge." },
  { n: 14, must: true, open: "roundLive", title: "Large text", do: ["In the iPhone's Settings: Display & Brightness, Text Size. Slide it all the way to the right.", JOIN, "Look at Hole and at Scorecard. Put the text size back afterwards."], expect: "You can still read and use everything.", fail: "Words sit on top of each other, or a button cannot be reached." },
  { n: 15, must: true, open: "roundOffline", title: "No signal, part 1: get ready", do: [JOIN, "Go to hole 2 and tap the score number to record it."], expect: "The score stays, and the top of the screen says nothing about saving.", fail: "The top of the screen says Saving, Offline or unsynced for more than a minute." },
  { n: 16, must: true, open: null, title: "No signal, part 2: play without it", do: ["Turn on Airplane Mode, and make sure Wi-Fi is off too. Go back to the round.", "On hole 3: enter a score, choose a partner beside \"Wolf\", then tap the Nassau line under the hole number and tap \"Press from hole 3\".", "On hole 4: enter a score."], expect: "Everything you entered stays on the screen. The top of the screen says Saved, with a number and the word offline.", fail: "A score, the partner or the press disappears, or the top of the screen still says nothing after a minute." },
  { n: 17, must: true, open: null, title: "No signal, part 3: close the app", do: ["Still in Airplane Mode: swipe up and flick GS2 TEST away to close it.", "Open it again from its icon and tap Resume round."], expect: "The app opens. The scores on holes 3 and 4, the partner and the press are still there.", fail: "The app does not open, or anything from step 16 is missing." },
  { n: 18, must: true, open: null, title: "No signal, part 4: signal is back", do: ["Turn Airplane Mode off, go back to the round and wait one minute."], expect: "The word offline goes away by itself. Both scores, the partner and the press are there, once each.", fail: "Something is missing or doubled, or it still says offline after two minutes." },
  { n: 19, must: false, open: "roundOffline", title: "The same round on another device", do: [`On a second phone or a computer, open the test address and sign in as ${LOGIN2} with the same password.`, "Open this list there, tap Open it on this step, and choose Robin Tester."], expect: "The same scores, partner and press as on your iPhone.", fail: "Anything is different." },
  { n: 20, must: false, open: "tv", title: "Clubhouse TV with nobody playing", do: ["Tap Open it. It is made for a big screen, so a computer shows it best."], expect: "A course map, or a calm message that no groups are out.", fail: "A blank screen or an error." },
  { n: 21, must: false, open: "tv", title: "The four TV layouts", do: ["Tap Open it, then the Display layout button.", "Choose each of the four layouts in turn."], expect: "Each one fills the screen.", fail: "Something is cut off or empty." },
  { n: 22, must: false, open: "outing", title: "A group on the TV", do: ["Tap Open it, tap Join Group 1, then Hole. Enter scores on holes 1 and 2.", "Open the TV from step 20 again and wait a minute."], expect: "The TV counts one group out, and its list shows the group on the hole you are playing. The group is drawn on the map only if a golfer shares location.", fail: "The group is missing from the list, or on the wrong hole." },
  { n: 23, must: false, open: "tv", title: "Hole numbers on the TV map", do: ["Tap Open it and look at the hole numbers."], expect: "You can read each one. Two numbers touching where tees are close together is a known fault.", fail: "A number is missing. Say which holes." },
  { n: 24, must: true, open: "roundLive", title: "Turning the phone", do: [JOIN, "Turn the phone sideways and back, on Hole and then on Scorecard."], expect: "The screen redraws properly both ways.", fail: "Part of the screen is missing, or a button cannot be reached." },
  { n: 25, must: false, open: null, title: "League, tournament and Ryder Cup", do: ["Open each one with its button on this step."], expect: "The league shows Week 1, the tournament says you're in, and the Ryder Cup shows a live match, Pat against Robin.", fail: "One of them does not open, or is empty.", links: [["League", "league"], ["Tournament", "tournament"], ["Ryder Cup", "cup"]] },
];
/** The printed copy. */
export function checklistDoc(url, sha) {
  const line = (s) => [`**${s.n}. ${s.title}**`, "", ...s.do.map((d) => `- Do: ${d}`), `- Should happen: ${s.expect}`, `- It fails if: ${s.fail}`, ""].join("\n");
  const part = (m) => STEPS.filter((s) => s.must === m).map(line).join("\n");
  return `# iPhone checklist

<!-- Made by \`node tools/test_site.mjs doc\` from tools/test_site_steps.mjs. Edit it there. -->

For release candidate \`${sha}\`. The same list is on the test site itself, where each step has a button that opens the
right screen: tap the brown TEST SITE label on the left edge. The test site has its own storage. Nothing done there can reach the live app.

Test address (works only after the owner has approved creating it): ${url}

## Get ready (about 3 minutes)

${SETUP.map((s, i) => `${i + 1}. ${s}`).join("\n")}

### Before the test site password is set

The practice sign-ins and Course Data Admin do not exist yet. On the test site, tap the round button at the top right,
then Create account, and use Pat Tester as your name. Skip steps ${WAITS.join(", ")} until the password is set. The other
steps, ${STEPS.filter((s) => s.must && !WAITS.includes(s.n)).length} of the ${STEPS.filter((s) => s.must).length} must-pass ones among them, can be done now.

## If something goes wrong

Take a screenshot (side button and volume up together). On the step, tap Problem, then Send report. Send the screenshot
and the report to Claude. If you cannot do that, the screenshot and the step number are enough. The report adds technical
details by itself: iPhone version, screen size, connection, waiting scores and recent errors. It never includes your
password, names, scores or location.

## Must pass (${STEPS.filter((s) => s.must).length} steps, about 20 minutes)

The release stops if one of these fails.

${part(true)}
## Extra checks (${STEPS.filter((s) => !s.must).length} steps)

These already passed in a computer's browser. A failure is recorded and judged; it does not stop the release by itself,
unless a score is lost or wrong.

${part(false)}`;
}
