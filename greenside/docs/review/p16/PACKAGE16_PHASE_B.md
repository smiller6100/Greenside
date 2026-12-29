# Package 16, Phase B: tracked shots that belong to the golfer

**Status: development only, not deployed.** Production is Phase A (`38b5b68`). Not tested on a physical iPhone. First part: B1, B2, B3 and B5
of `docs/ROADMAP_FUTURE.md`. B4, B7 and B8 are not started; elevation (B9) stays deferred.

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
  often another tee. When only that start is known the distance says "about" and is not learned from.

## The rules (`src/lib/shotRules.ts`)

1. A shot counts when it is from the last 12 months, its start is known, GPS was within 10 m at both ends, it is 20 to 420 yards and it
   was not played from rough, sand or a green.
2. The newest 30 per club are read. Under three quarters, or over a quarter more, of the club's longer shots (the 75th percentile) is a part swing, a
   mishit or a missed mark: listed, not counted.
3. The distance is the middle one; "usually" is the middle half. Under 5 shots nothing is said. **Learning:** 5 or more. **Reliable:** 15 or more
   from at least 3 rounds, because fifteen shots on one windy day are not fifteen proofs.
4. It is where the ball finished, roll included. "Use 152" sets the total to 152 and the carry to that less the club's usual roll (147).
5. It is offered when the bag has only an estimate, or differs by 5 yards or 3%, whichever is more. After "Keep mine", only when the shots move on.

## Whose shot is it

| On the phone | What happens |
|---|---|
| Marked while signed in | That account's. Sent to it once, under its own id. The app wrote that id with the shot, which is the evidence |
| Marked signed out, in a round this account has saved, from the same seat | Offered once in My Bag: Add them, or Not mine. Counts for no one until then |
| Marked signed out, anything else, or from before shots carried an owner | Counts for no account, is never sent, and can be deleted at the foot of My Bag |
| Another account's | Never read, never shown, never mentioned |

Signing out takes saved shots off the phone; unsent ones wait, unseen, for their owner. Test-club rounds never count.

## The account side (`worker/shots.ts`)

One record a round in the golfer's own existing account object. No new service, storage class, migration or cost. Only that account's sign-in
reads, saves or deletes them: no friend, club or administrator route touches them, and the account's ordinary read leaves them out. The golfer's own data export has them. Deleted
shots cannot come back from another phone. A deleted round's shots stop counting, return if it is restored, and go after 30 days. "Delete all"
is only said to be done when the account confirms it. Limits: 10,000 shots an account (the oldest rounds go first), 400 a round, 200 KB a request.

**Going back** to Phase A or `fab7f60` is safe: they ignore these records, and the records are still there afterwards.

## Proof

`worker/p16b_shots_test.mjs` (real server, several phones), `worker/p16_rollback_test.mjs`, `ux/p16_shots_app_test.mjs` (running app: marking, both golfers, second phone,
signed-out shots, caddie, Stats, 320 to 1280 px, both appearances). Screens: `docs/review/p16/shots/`.

## Decisions for the owner

1. **How long shots are kept.** Built as proposed: until the golfer deletes them.
2. **Signed-out golfers** keep shots on the phone only. Built as proposed.
3. **Reliable** needs 15 shots, and 3 rounds as well (the rounds are new).
4. **Shots already on a phone under the golfer's own account** are sent without asking, because the app recorded whose they were. If they should be offered
   first, as signed-out ones are, that is a small change.

## Known limits

- GPS cannot tell a missed mark from a long shot unless it is far off. Wind, slope and temperature are not taken out of a tracked distance.
- Rough and sand are known only where the map has them. Shots marked before this version have no lie, and a first shot of a hole from then is not used.
- A golfer without a bag tracks by club name; those shots do not move to a club added later.
