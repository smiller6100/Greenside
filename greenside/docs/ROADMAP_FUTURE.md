# GS2 future roadmap

Plans and ideas for later. **Nothing here is authorized for implementation.** Phase B and C below are plans written in
Package 16; each starts only when the owner says so. Labels: **Implemented**, **Partial**, **Improve**, **New**, **Deferred**.

## Phase B: Premium Smart Caddie (plan)

**B1, B2, B3 and B5 are live (`340eaa9`, 2026-12-29). B4, B7, B8 and B10 are live too (`9d89e81`, 2026-12-29). Phase B is closed:** `docs/review/p16/PACKAGE16_PHASE_B.md`. B9 stays deferred.

Everything stays on the phone or in the golfer's own account, worked out by fixed rules (`src/lib/caddie.ts`). No AI, no new
service. The scorecard and GPS distances are never changed by it.

**What the review of today's shot tracking found**

- A tracked shot is kept only in that phone's storage (`gs:shots:<round>:<golfer>`). **It does not follow the golfer to
  another phone, and it is lost if the phone's storage is cleared.** My Bag does follow the account.
- Club distances in Stats read every golfer's shots on that phone (register S3), leave out Ryder Cup shots, and use a plain
  average; My Bag uses the middle of the last 20. Two answers for one club.
- The tracked distance is where the ball was marked: it includes roll and mishits. It is **not carry**, and GPS cannot
  measure carry. The caddie keeps using the carry the golfer entered and shows the tracked figure beside it.

| # | Step | Today | Proposal |
|---|---|---|---|
| B1 | Shots belong to the golfer | Improve | Save shots to the account with the round (the existing account object, bounded: about 5,000 shots, oldest summarized first). Only the golfer can read them; never in a club's data, a shared card or a report. Delete one, a round's, or all. One calculation for Stats, My Bag and the caddie. The shared-phone fix is part of it |
| B2 | Learning a club's distance | Partial | From 5 good shots: middle distance and spread. Left out: recovery and partial shots, a poor GPS fix, impossible distances. Offered as "Use 152?" in My Bag; it never changes a club by itself |
| B3 | Confidence | Partial (estimate or entered) | Three words by number of shots: Estimate, Learning (5 to 14), Reliable (15 or more in the last 12 months) |
| B4 | Dispersion | **Built** | Left and right spread needs the aim point, so a shot marked with a target gives it and an old shot does not. Shown from 15 shots a club as a band on the map |
| B5 | Lie | Implemented (guessed from the map, one tap to change) | Keep the lie with the shot, so distances from rough are learned apart |
| B6 | Wind and temperature | Implemented (observed station, age shown) | No change. Tune only against B1 data |
| B7 | Safe and bold choice, layups | **Built** | Use the golfer's own spread instead of a fixed margin |
| B8 | Distance to carry and to run into a hazard | **Built** | A short list on demand: carry, reach, and what is left after |
| B9 | Elevation | Partial (the rule exists; no trusted source feeds it) | **Deferred** until a source is accepted, see below. Until then nothing is said about it |
| B10 | Competition | **Built** (advice off where an event forbids it) | Extend the event's one switch to B4 and B8 |

**Rules for B1, set by the Phase A review (not started)**

- Shots are saved under the signed-in account from the first shot. Two golfers on one phone never share a distance.
- **Shots already on a phone are never given to an account by themselves.** A round's shots are offered to the golfer only when
  that account's own saved round has the same round and the same player; anything else stays on the phone, marked "not yours or
  not known", counts in nobody's distances and can be deleted. No guess by name, phone or date.
- It improves My Bag, the hole map and the caddie that exist. No new screen beside them. Camera Shot Tracker and Swing Sim stay
  on this roadmap, not in Phase B.

**Order:** B1, B2 with B3, B5, B8, then B4 with B7. B1 comes first because everything else learns from it, and because shots
are being lost today. **Done when** the same golfer sees the same distances on two phones, a signed-out or shared phone shows
nobody else's, and each suggestion can be repeated by hand from the rules on record.

**Owner decisions:** keep shots for how long (proposed: until the golfer deletes them); may a golfer signed out keep them on
the phone only (proposed: yes); is "Reliable from 15 shots" right.

## Phase C: tournament, clubhouse and course operations (prioritized plan)

One display system (`src/screens/ClubTv.tsx`), one roster, one scoring record. No second leaderboard and no second queue.

| Priority | Capability | Today | Proposal |
|---|---|---|---|
| **1** | League, Ryder Cup and outing boards on the clubhouse screen | Partial: pace and tournaments only | Add the three as boards of the same display, each switched on by the event's organizer, with the event's own name privacy |
| **1** | Printable pairings, scorecards and cart signs | Partial: scoring passes only | One print sheet component; pairings by time or hole, a card a group, two signs a page. Made on the device, no service |
| **1** | Registration, check-in and waitlist | Partial: waitlist with a person promoting | Offer the place to the next golfer automatically when one opens, with a time limit; a check-in total by group |
| **2** | Course map with leaderboard at the side; rotating boards; layouts | Implemented for pace and tournaments | Comes to the new boards by itself; add seconds per board and which boards to show |
| **2** | Finish times, slow-play attention, ranger list | Implemented (estimates, "contacted" marks) | Improve: say how sure the time is; one alert per group per delay, inside Course Management only |
| **2** | Pace and event history | Implemented (Reports) | A printable page for one event, from Course intelligence |
| **2** | Event templates | Partial: tournament formats, duplicate a league season | "Save as template" and "Start from" for outings: format, tees, fees text, sponsors. Never golfers |
| **3** | Automatic flights | Partial: bands typed by hand, same in leagues | Suggest equal flights from the field's handicaps; a person confirms; locked at the first score |
| **3** | Sponsors on displays and holes | Partial: event banner and hole sponsors in the round | The same sponsor record on the clubhouse screen and printed sheets |
| **3** | Season summary | New | Final standings, most improved, best rounds, from final weeks only; a page to share |

**Order:** the league, Cup and outing boards first (most visible, all data exists), printing second, waitlist third.
**Cost:** none needs a new service. Waitlist messages use the app's own notices; text messages and paid e-mail stay out.
**Owner decisions:** may league results be shown by full name on a clubhouse screen; how long a waitlist offer stands.

## Separate roadmap entries (not authorized)

| Entry | Today | What it needs first |
|---|---|---|
| Strokes gained | New | B1 (saved shots with lie), then a published baseline table whose licence allows use. Without tracked shots it would be a guess |
| Apple Watch and wearables | Deferred | A native app; the installed web app cannot run on a watch. Scoring and distances would reuse the same round |
| Reliable elevation | Deferred | A source with known vertical accuracy, stored with the course (one reading a course, not a call a shot). The free national survey of the United States is the first candidate; outside it, none is chosen |
| Course ownership verification and onboarding | Partial: a course can be claimed, a person reviews, nothing is granted | What proves ownership, who approves, what the claim then allows |
| Subscriptions and billing | Built and **off** | Owner's prices, legal terms, and a separate release |
| Camera Shot Tracker, Swing Sim | Deferred | Below |

## Camera-based Shot Tracker / Swing Sim

**Status: not implemented. Not part of Package 12. No code, no design, no data model exists for it.**

The idea: use the phone's camera to follow a shot (launch direction, an estimate of carry) or to give a simple
swing simulation for practice, and feed the result into the shot tracking and club distances GS2 already keeps.

Why it is not being built now:

- It is a separate product area with its own accuracy bar. The standing rule is that GS2 never shows a golfer a
  fabricated or unreliable distance; a camera estimate would have to prove its accuracy before it could appear
  beside GPS and scorecard distances.
- It needs on-device computer vision. Running that in an installed web app on iPhone (camera access, frame rate,
  battery, heat) is unproven and may need a native app.
- Processing video on a server would add a recurring cost, which current guardrails rule out.
- Camera recordings of people are sensitive; retention, consent and deletion rules would have to be designed first.

Questions for the owner before any design work:

1. Practice aid only, or should results count in on-course shot tracking and club averages?
2. Is a native iPhone app acceptable if the installed web app cannot do it well?
3. What accuracy is good enough to show a number, and how would it be verified (launch monitor comparison)?
4. Is any recurring cost acceptable for this feature?

Dependencies that already exist and would be reused: manual shot tracking, My Bag and club distances, the hole map
and GPS position, the entitlement layer (`worker/entitlements.ts`) if it were ever a paid feature.

## Other deferred items

These are tracked in `docs/GS2_PROGRESS_REGISTER.md` and the package reports, not here. This file is only for ideas
that have no design and no package.
