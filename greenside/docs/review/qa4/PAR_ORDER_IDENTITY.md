# QA4 finding 4 — par order alone does not establish course identity (engine 10)

Owner ruling: par order alone must not establish physical course identity. This note records what was measured, what
the engine now requires, what it costs, and the decisions left to the owner. Test: `worker/qa4_parorder_test.mjs`
(registered in `run_all_tests.sh`; `QA4_ASSOC=<bundle of an earlier engine>` prints the same tables for that engine).

## 1. What was wrong (engine 9, development `537c86c`)

`assocProof` accepted a "par-tags" proof: any scorecard whose pars equal the map's own par tags was validated. A card
of another course whose holes are simply taken in a different order satisfies that. The loose one-tee yardage rules
behind it also passed once pars were aligned.

Adversarial corpus: for each of the 53 mapped eighteens and nines of the 28 OpenStreetMap fixtures that carry a par tag
on every hole, and each of the four official Legend cards of another course, that course's real holes (par, stroke
index and every tee's yardage kept together) re-ordered so its pars equal the map's par tags; five orders per pairing;
tee boxes as mapped and centrelines only. "Same facility" is the other nine of the same course, re-ordered likewise.

| Wrong pairings shown with distances | Engine 9 | Engine 10 |
|---|---|---|
| Other course: whole official card | 569 of 1,500 | 0 |
| Other course: one tee as a catalog card | 3,008 of 10,120 | 0 |
| Other course: one tee as the golfer's selected tee | 4,704 of 10,120 | 0 |
| Other course: that tee scaled to 50-90% | 39,733 of 50,600 | 0 |
| Other course: pars only | 1,500 of 1,500 | 0 |
| Same facility, other nine: whole card | 38 of 50 | 0 |
| Same facility, other nine: one tee (catalog / selected) | 140 / 188 of 330 | 0 / 0 |
| Same facility, other nine: scaled | 1,305 of 1,650 | 0 |
| Same facility, other nine: pars only | 50 of 50 | 0 |
| **Total** | **51,235 of 76,250** | **0 of 76,250** |
| Stress bound: an oracle that also sorts the other course's holes to the mapped lengths | 12,093 of 15,250 | 14 of 15,250 |

By proof under engine 9: par-tags 50,651, tee-sequence 293, tee-positions 291.

The stress bound is not a real scorecard: it picks, within each par, the other course's holes whose yardages best match
the mapped lengths. The 14 that remain are all nine-hole maps, all by the "tee-line" proof; none on eighteen holes.

## 2. What engine 10 requires (`src/lib/holeAssoc.ts`, `assocProof`)

Par agreement is necessary for every proof and sufficient for none. A map whose own par tags disagree with the card on
more than `max(2, 20%)` of its tagged holes is given no proof at all (own cards disagree on 0, 0, 0 and 3 of 18;
different eighteens on 5 or more).

Positive validation is one of:

| Proof | Evidence |
|---|---|
| tee-positions (several tees) | each printed tee is the playing distance of a distinct mapped tee position, within 5 yards, at least two a hole on average and on two thirds of the holes |
| tee-positions (one tee, 12+ holes) | that tee is within 5 yards of a mapped tee position on 60% of holes and the lengths follow it at one scale |
| tee-line | a printed tee is within 8 yards of the mapped centreline length on 60% of holes at a scale of 0.97-1.03 |
| tee-sequence (12+ holes) | the mapped lengths follow one tee at one scale: 88% of holes within 8%, median error 3.5% or less |
| identity | see below; for a card the yardages cannot prove |

Identity evidence, decided by the server only, never by anything the client sends:

1. the catalog record's name is the name of the OpenStreetMap course boundary the holes came from, and no other
   boundary nearby matches the name as well;
2. the catalog's coordinate lies inside that boundary or within 1,500 m of it, and that coordinate was not derived from
   the name (a geocoded coordinate does not count);
3. that boundary holds exactly one course, whole, with its own hole numbers (no loops, nothing blended, numbers not
   taken from the card);
4. every hole of the card has a mapped hole whose own par tag equals the card's par.

Or a person tied the ground to the course: an administrator's loop assignment, or "Use this OpenStreetMap course" in
the workspace (both audited). Par must still not contradict it.

Measured: 15 of the 21 named fixtures with a full par order are shown as their own course with a pars-only card (the
other 6 have several loops or more than one course on the ground). Every other fixture's name and pars placed at each
of them: 0 shown, including the two courses that share the name Timber Ridge Golf Club. The same pars and place under
a name the map does not carry: withheld.

`ASSOC_ENGINE` is 10, so every stored validation stamp is judged again. Administrator verifications and resolutions
are not stamps and survive (`worker/rv1_upgrade_test.mjs`, `worker/p12r3_upgrade_test.mjs`).

## 3. Cost: legitimate pairings now withheld

Withheld means "review": no distances, scoring untouched, one Mapping Center task for the course and layout, shown
again when the map is positively validated or a person verifies it. Nothing below is rejected as a mismatch.

| Own card on its own map | Engine 9 | Engine 10 |
|---|---|---|
| Official multi-tee card, 18, tee boxes / centrelines only | 4/4, 4/4 | 4/4, 4/4 |
| Official multi-tee card, nine, tee boxes | 8/8 | 8/8 |
| Official multi-tee card, nine, centrelines only | 8/8 | 6/8 (Brandybrook's two nines) |
| One tee only, 18, tee boxes / centrelines | 24/27, 24/27 | 8/27, 7/27 |
| One tee only, nine, tee boxes / centrelines | 44/54, 41/54 | 6/54, 6/54 |
| Far-forward family tee alone, 18 / nine | 3/4, 5/7 | 0/4, 0/7 |
| Pars only, 18 / nine (card alone) | 3/4, 6/8 | 0/4, 0/8 (shown with identity evidence: section 2) |

Why: one tee's yardages against several mapped tee positions is met by chance on nine holes; a forward tee does not
follow the centreline at one scale; and the cases engine 9 showed here were shown on par tags, which is the defect.
In practice a catalog course with its official multi-tee card is unaffected. The cost falls on courses whose catalog
card has one tee or none, and on a course that has no catalog card at all, where the golfer's selected tee is all
there is: those need identity evidence, a fuller card, or an administrator's verification.

## 4. Cards with pars and no yardages

Withheld until an administrator verifies the map, unless the identity evidence of section 2 holds. This keeps the
owner's own Greywalls course shown (pars and two yardages; one named boundary at the catalog's place; every par tag
agrees) and withholds Heritage at the same club (its card names a course the boundary is not named for).

## 5. Club displays (verifier's P3)

`worker/displayCourse.ts`: a map the scorecard rejects (mismatch), an ambiguous one, or one numbered from the card is
never drawn; the display says the map is being checked. An unvalidated map that is not rejected is drawn only when its
source boundary carries exactly this course's name, or an administrator saved it under this course's own record, and no
mapped hole fails its scorecard row; a drawing carries no
distance. A partial name match (another eighteen of the same club) is not drawn.

## 6. Owner decisions

1. Accept the cost in section 3 (more one-tee, far-forward and nine-hole cards withheld pending verification) as the
   price of zero wrong pairings. The alternative is to accept a measured non-zero wrong-course rate.
2. Accept identity evidence (name + place + one whole course + every par tag) as sufficient for a pars-only card. It
   is measured on 28 fixtures only. The stricter alternative, withholding every pars-only card until an administrator
   verifies it, would take Greywalls and similar courses off the map until verified.
3. Accept drawing an unvalidated, same-named map on club displays, or require "checking" for every unvalidated map.

## 7. Remaining risk

- The thresholds are derived from 28 fixtures and four official cards; margins on nine holes are thin.
- The oracle stress case (14 of 15,250) shows a nine-hole card can in principle match by yardage; not seen with any
  real ordering.
- Identity evidence trusts OpenStreetMap naming and the catalog's coordinate provenance.
- More Mapping Center tasks will be raised after deployment as engine-9 stamps are judged again; the catalog caps new
  tasks per hour, so the queue fills over time rather than at once.
