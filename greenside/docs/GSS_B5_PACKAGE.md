# GSS Package B — B-5: Everyday Golfer Journey, My Bag, Scanner (status)

Owner-authorized 2026-12-14 (Sam, in person — all of B5). Review branch `package-b-everyday`.
**No deploy / promotion / merge.** This is an in-progress consolidated status — **Package B is NOT represented
as complete**; open items are listed honestly below.

## Delivered, tested, committed (local)
| Area | What | Evidence |
|---|---|---|
| Retained B4 GPS/QA | Invalid-fix rejection, weak-signal **recovery** (no lockout), distance-source states, confirmed+layout-restricted progression, geometry QA/QC in the hole view, stable+bounded offline cache | `b4_holenav` 28, `b4_gpspolicy` 28, `b4_hole_experience` 9 |
| My Bag | Identity-scoped clubs (per-club versioning + tombstones), config UI (types/custom/carry/total/loft/reorder/remove/yd-m, standard set, no forced setup), synced via the shared prefs endpoint | `b5_bag` 23, `b5_mybag` 8 |
| Club recommendation | Compact suggested-club on the satellite hole view from the viewer's bag + aim-target distance (green-center default, updates on drag); layup/partial guidance on the chip; approximate caveat on weak GPS; competition/golfer disable | `b5_bag` 23 |
| Scorecard import | Scan (reuses existing Workers AI — no new service) OR manual → shared editable review grid (uncertain highlighted, **independent** total, duplicate handling); **no fabricated par**, **explicit** golfer-row identity, **honest** save | `b5_import` 24, `b5_import` browser 11 |
| Personal bests | Best 18 / best 9 / most birdies+ / first eagle from the viewer's eligible rounds; nulls when no data; gross-only imports excluded | `b5_highlights` 12 |
| History | Lifetime pagination (20/page + Show more) | `b2_history_journey` 15 |
| Handicap label | Entered index "golfer-reported" unless verified | `Stats.tsx` |

Full suite **1514 passed / 0 failed across 58 suites**; a11y 0 material; 0 net-new type errors.
Commits: `ef2fc2e` (B4 corr), `7f6f9cd` (My Bag), `427e1c8` (scanner), `2e6b759` (beta plan),
`e5e2e70` (PBs + pagination), `085ea88` (scanner correctness: par/identity/dup/save).

## Open items (NOT done — do not represent as complete)
- **Authoritative server-side reconciliation** for favorites + My Bag (currently client tombstone/versioned
  merge + full-list PUT). Durable retry/ack, equal-timestamp/clock-skew, app-termination tests.
- **Scanner course resolution** — select/confirm an existing catalog course before/after scanning so par is
  real (currently par stays unknown and the import is gross-only, correctly excluded from to-par/handicap);
  ambiguous names, multiple layouts, selected tees, front/back, multi-image cards; printed-total vs recomputed
  comparison; crossed-out/ambiguous handwriting; upload-size/rate/abuse limits + retention disclosure.
- **Scanner recognition accuracy** — real-photo measurement + Workers AI usage/cost (a real-data gate).
- **Round completion/review + summaries**, offline-completion authoritative reconciliation re-demonstration,
  shareable round summary, cross-device History/Stats convergence re-evidence.
- **Plays-like UI selection**, shot-tracking ↔ My Bag club association (model exists; UI wiring pending).
- **Periodic "distinct fresh GPS" confirmation** for progression (currently confirms over consecutive reads;
  spacing by real fix time is a refinement).

## Owner beta
`docs/GSS_OWNER_BETA_PLAN.md` — ChatGPT's review: Path A (promote to the existing public env) is **not** an
isolated beta and shares production state; prefer **Path B** (isolated Worker + separate DO namespaces, a
workers.dev URL to avoid DNS). That is a real setup and a **deploy/cost decision for the owner** — not done.
**No beta exposure until the data-integrity/identity items above are complete** (the critical ones — fabricated
par, assumed identity, silent overwrite, false "saved" — are now fixed).

## Release recommendation
Continue B5 to consolidated completion before any beta. The committed increments are review-ready at the
branch tip; no deploy/promotion/merge without Sam's explicit per-action authorization.
