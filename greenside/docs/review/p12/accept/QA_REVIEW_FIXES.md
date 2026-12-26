# Independent QA review: fixes and evidence

Revision verified: `c8b81e6` (development branch, not deployed). Production remains `41550ee`.
All checks are Chromium or miniflare on Linux. Nothing here is a physical iPhone verification.

## 1. Fixes

| Finding | Result |
|---|---|
| Tournament integrity (intermittent A1) | Test race. The parent's retry alarm (250 ms in tests) healed the interrupted state before the test read it on a stalled runner. Tests now hold the alarm while they inspect an interrupted state. The same race was removed from `tour4_integrity` and `integrity3_tour_gate`. No product defect found: the parent acknowledges only on the child's echo of the sequence, after the child's single atomic write. |
| Offline side-game queue | Picks and presses now live in the scoring outbox: scoped to round and identity, stored before they are shown as saved, sent only after the round's identification answer, replayed until answered. Account switch, sign-out and seat change keep the earlier identity's picks held and say so. The round now authorises picks (host or seated golfer on outings). |
| Press synchronisation | A press is an explicit "on" or "off" with an operation id and a per-pick revision. Duplicates, lost answers, reconnects and two golfers converge. Out-of-order requests from one phone (found wrong in 10 of 32 orders by the independent check) are now answered as overtaken. Refused or overtaken picks are kept and shown with the reason. |
| Course mapping | Par order is necessary only (association engine 10). Validation rests on measured yardage, or on server-established identity (name, place, one whole course, every par tag), or an administrator's choice. Rejected or ambiguous maps are not drawn on club displays. Withheld guidance leaves scoring untouched and raises one Mapping Center task. |
| Release verification | A deploy now needs the 4 suite shards, 8 running-app gate shards, the accessibility audit and the premium audit, all on the commit being deployed, proven by manifests. A privacy guard refuses a tree with the old open account-card read. `/version.json` build stamp and `tools/verify_live.sh` (ten anonymous GETs) added. |
| iPhone checklist | `IPHONE_CHECKLIST.md`, 25 steps. |
| Register | All earlier rows kept, including the 113 TypeScript errors. |

## 2. Evidence

| Check on `c8b81e6` | Result |
|---|---|
| Full regression, CPU saturated | 12,783 passed, 0 failed, 237 suites |
| Running-app gates | 73 green, 30,445 checks |
| Accessibility audit | 145 passed, 0 failed |
| Premium audit | 16,808 passed, 0 failed |
| Capacity 400; mixed (local simulation) | 10/0; 39/0 |
| Imagery check | 12/0 |
| Tournament test repeated | 30 of 30 unloaded, 30 of 30 loaded; old test with a 400 ms step delay fails the same two A1 checks every time |
| Par-order adversarial set | wrong pairings shown 51,235 of 76,250 before, 0 after; independent set 0 of 82,928 |
| Deploy gate | 11 simulated job outcomes and 21 tampered manifests, all refused except all-green |

## 3. Remaining risks

- The new release workflows had not run on GitHub Actions when this was written; the running-app gates have never run on a GitHub runner and contain fixed waits.
- Mapping cost: a course's own one-tee card is shown on 8 of 27 eighteens and 6 of 54 nines in the corpus (was 24 and 44) until verified; far-forward and pars-only cards are withheld unless identity evidence holds. Expect more Mapping Center tasks.
- A wrong course whose every hole is within about 10% of the mapped length in the same order can still pass on yardage.
- Phones still on the live build send presses as flips; a duplicated flip from such a phone still flips twice.
- On casual rounds an unidentified socket can still set a press, the same open rule as scores.
- Scores held for a round that is gone, or under another sign-in, still give no notice (P2).
- Edit round, roster changes, contests and chat are not queued offline; they now say "not sent" instead of vanishing.
- The original CI failure was reproduced by mechanism (step delay), not from that run's logs.
- A push of an old tree to the live branch would use that tree's own workflow; only a GitHub branch rule can prevent it.

## 4. Recommendation

Do not deploy until the new release gate is green on GitHub for the pushed commit and the owner has decided the mapping trade-off. Deployment needs explicit owner authorisation.

## 5. Addendum: first GitHub run of the new release gate

The first run on GitHub (`f5d4ddc`, run 51732777391) failed 6 of 73 running-app gates. Suites, accessibility and premium audits passed there. All six were reproduced and fixed in the app; no assertion was weakened and no exception added.

- Five followed the system font. The development machine uses Inter, GitHub uses DejaVu Sans, iPhones use San Francisco: control sizes and column widths must not depend on it. Fixed: join-sheet group picker, nine-hole totals column, Cup header line, admin sign-in on a phone on its side, admin page width at 390 px, and label-sized buttons in narrow fonts.
- One was a real defect on slow devices: Resume or Edit scores could open the Leaderboard instead of the scorecard.
- Found while checking: event branding typed before the saved branding loaded was overwritten (fixed); three test timing or port faults (fixed).

| Check on `152c57c`, in GitHub's font | Result |
|---|---|
| Full regression | 12,783 passed, 0 failed, 237 suites |
| Running-app gates, one at a time | 73 green, 30,445 checks |
| Accessibility audit | 145 passed, 0 failed |
| Premium audit | 16,808 passed, 0 failed |

One map-editor check failed once in about 40 runs: explained and fixed in section 7. San Francisco and Roboto metrics are untested. The small visual changes above have not been seen on a device.

## 6. Addendum: later GitHub runs

| Commit (run) | Gates failing | Cause |
|---|---|---|
| `0d12799` (51807128639) | `p12r3_pins`, `prem_golfer` | A test race, and clicks timing out. Tracing the first showed that a pin lost to a dropped connection was not reported: fixed in the app. |
| `be44ee5` (51812169550) | `prem_golfer` | The test browser stopped drawing for 10 to 86 seconds under a graphics switch the tests set. Switch removed, with a guard against its return. |
| `7b3973f` (51825608345) | `wsf_league_season` | The test read the week card before the round had answered. Reproduced with a slow answer. The test now waits. |

All 73 gates were then run on a deliberately overloaded machine to find the remaining timing faults in one pass. It found one more, a real one: the Ryder Cup hole view said "Distances aren't available for this course yet" while it was still looking up the course's location. Fixed in the app; the gate now checks the order of the messages (5 failures without the fix, none with it).

| Check on this revision, in GitHub's font | Result |
|---|---|
| Running-app gates | 73 green, 30,573 checks |
| Related suites | 1,719 passed, 0 failed |
| Accessibility audit | 145 passed, 0 failed |
| Premium audit | 9,168 passed, 0 failed |

## 7. Release closeout after the review of `32a4929`

Nothing here is deployed. Everything was checked in Chromium and in the worker test runtime; none of it on an iPhone.

### 1. Offline scores

| Situation | Before | Now |
|---|---|---|
| Round gone, or closed by its organizer | "Saving" for good, no reason | The round lists golfer, hole and score, with Try again and Discard; Home names the round. Sent by itself if the round answers again |
| Another account signed in | The score stayed on the card, uncounted | Off the card, never sent under the other account. Round and Home say only that something is kept: no name, round, hole or value |
| Sign out with scores held | No warning | Asks first, and says they stay on the phone |
| Phone storage full | Shown as entered; the warning went away with the next score that saved | Taken off the card, listed until entered again |
| Outing organizer without a seat; golfer whose phone lost its seat key | "Saving" for good although the round would have taken the score | Saved |
| Seat assigned by the club, phone not confirmed for it | "Saving" for good | Says it was not sent, with Find my name |
| Three rounds on one phone that are gone, or need a check-in | Blocked sending for every other round | They no longer do |
| Phone drops its storage connection in the background | Nothing could be stored until a reload, and the screen said LIVE | Opened again; the score is saved. If storage stays unreadable, the round and Home say so |
| Score entered without a seat, or under an earlier seat | Never sent in the background | Sent after leaving the round; listed until then |
| Change to review on a round that is gone; "Keep mine" on a closed round | A notice leading nowhere; "Saving" for good | Listed with Discard |
| Older score held under an earlier seat, sent after a newer one was saved for the same hole | Replaced the newer score, with no notice | The newer score stays; the older ones are listed to review, also when they were queued by an earlier build |
| Phone storage that never answers | Shown as entered, under LIVE; stored nowhere | "Save error" within seconds, naming the score |

`ux/held_scores_app_test.mjs` covers each row (58 checks). The last six rows came from independent
review of this work, which reproduced them on the running app.

### 2. TypeScript

113 client errors, and 38 on the server, which had never been type-checked. None affects scoring, sign-in, map choice or
payments. The ones that could misbehave are fixed, chiefly: an account save with an unreadable answer counted as saved.
Now 107 and 19, held by a baseline in the release gate that refuses any new error. `docs/TYPESCRIPT_HEALTH.md` has every
category and the remaining plan. No error was suppressed or cast away.

### 3. The map editor check that failed once in about 40 runs

A defect in the app, not in the test. When the autosave answered, its status changed from "Saving draft" to "Draft saved
Dec 25, 12:57 PM". At some widths the longer text made the bar above the map wrap, and the map moved 50 px just as the
next point was tapped: the point was stored in the wrong place, or lost. Reproduced on the unmodified app (2 of 100
runs; 5 of 5 with the save's answer held). It needed a two-digit hour, which is why later runs passed. The status now
keeps its width, and a press is measured by the finger's own movement. The gate forces the case: 6 failures before, none
now. The original run did not print its positions, so the match is strong evidence, not a reading of that run. Maps drawn
before the fix were not checked for such points.

### 4. Withheld maps

The rule is unchanged. `ux/wca_wrongcourse_app_test.mjs` walks it on the running app: the round is created, scores save
hole by hole, the scorecard is the official one, no distance is shown, and one Mapping Center task is waiting.

### 5. Phones still on the live build after a deploy

- The real live client was run against the new server, and one browser profile was upgraded and rolled back. No score was
  lost, doubled or given to someone else; the golfer stayed signed in.
- The old press message only says "flip". The server now refuses it over another phone's change to the same press made
  under 5 seconds earlier, and sends that phone the true state. A flip delayed longer is still applied.
- **Found on the way, and present on the live site today:** after its first visit, or after a deploy arrived during a
  round, the app could not be reopened without signal. Fixed. The update test missed it because its server did not
  redirect as the hosting does, and it was not in the release gate. Both corrected.
- Nothing forces an update: a page left open can stay on the old build.

### 6. Test site

Prepared, not created. A second Worker, `greenside-test`, with its own empty storage. `tools/test_site.mjs` refuses to
publish anything carrying the live name, storage or domain, and the workflow runs only for a commit whose release gate is
green. Setup and the order of the steps: `IPHONE_CHECKLIST.md`. Revised in section 9.

### 7. Rollback

The live build `41550ee` stays the rollback target. The privacy guard accepts it only through its deliberate
`--earlier-consent-build` option. After a rollback, scores queued on the new build are delivered; side-game picks queued
on it are refused and listed, not applied. The reopening defect above would come back with it. So would
the live build's numbering per seat: on a phone that changed seats, a score held from the new build could then replace a
later one.

### 8. What is left

- Two seats on one phone that both queued a score for the same hole on the old build: the phone cannot tell which is
  newer. One is saved and the others are listed to review.
- A new check of the old-phone press rule failed in about 1 run of 10: it assumed which of two simultaneous taps arrives
  first. Both orders are now made, and it passed 60 of 60 runs under load.
- The premium audit passes and lists the same 7 P1 notes as on `32a4929`: three are server errors the audit causes on
  purpose, two are menu steps at desktop width and two are screens it takes for dead ends (a wrong join code, the
  tournament watch page). The last four were not looked into again here.

### 9. Release acceptance of `fb3ea65`

The app is unchanged: `src`, `public`, `worker/*.ts` and both Worker configurations are identical to `fb3ea65`. Only the
tools around the test site, its checklist and its tests changed.

**Test site.** The workflow builds the commit named in `CANDIDATE` and nothing else. The owner sets one repository
secret, `TEST_SITE_PASSWORD`; the two practice accounts, courses, rounds, league, tournament, Ryder Cup and test club are
made automatically through the public API. A tab on the left edge opens the checklist inside the app. It is not a page of
its own because the app's offline copy keeps whatever page was opened last (see below). `ux/test_site_app_test.mjs`
follows the written steps in the running app, in Chromium.

**The four P1 notes. None blocks the release.**

| Note | What happens in the running app | Verdict |
|---|---|---|
| Wrong join code, 390 px | "Round not found" and "Back to start" appear within 1.5 s | Audit fault: its relay drops the server's 4404 close code |
| Open the menu, signed out and in, 1280 px (2 notes) | A sidebar with every destination replaces the menu button, which is hidden | Audit fault: it clicks a hidden button |
| Tournament watch page | A read-only board, by design | Not a fault |

**Maps edited before the editor fix.** The old editor moved the map under a drawing tap when the "Saving" line changed
height. Measured in Chromium: 30 px at widths 375, 390, 393, 402, 414 and 667, and 50 px at 1280; none at 430, 440, 768 to
1180 and 1366 and wider. Section 3 described only computer widths; most iPhones are affected too. 30 px is about 14 yards
at zoom 18 and 28 at zoom 17, so the scorecard comparison does not always catch it. The fault went live with `19749e4`
(2026-12-24 00:13 UTC) and is still live. Only maps drawn or edited after that time can be affected. They are listed in
Course Data Admin, Activity, which needs the owner's sign-in, so they have not been checked. No map was changed.

**Delayed press from a phone still on the old build.** Accepted, not contained. It needs a tap held up for more than 5
seconds and another golfer changing the same press meanwhile; everybody sees the result and one tap corrects it. On the
live build every such tap is applied, so the candidate is already better. A containment exists (refuse the first old tap
over another phone's change whatever its age) but makes an old phone tap twice to undo another golfer's press.

**TypeScript.** Unchanged: 107 client and 19 server findings, listed and staged in `docs/TYPESCRIPT_HEALTH.md`.

**New, low.** Opening `/mapper.html` online replaces the app's offline copy with the mapper page until the app is next
opened online. Not fixed here: it would change the candidate.
