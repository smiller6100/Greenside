# GS2 future roadmap

Items here are **ideas for later**. Nothing in this document is built, designed in detail, scheduled or part of any
current package. An item moves out of this file only when the owner authorizes a design phase for it.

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
