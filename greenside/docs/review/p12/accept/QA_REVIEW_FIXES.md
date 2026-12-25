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
