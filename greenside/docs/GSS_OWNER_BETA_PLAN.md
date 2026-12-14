# GSS Owner Beta — Preparation Plan (not a deployment)

Prepared 2026-12-14 per ChatGPT B5 memo §5. **This is a plan for owner decision — nothing here is deployed.**
A deploy / live promotion / `main` merge / DNS change still needs Sam's explicit, per-action authorization
(hard guardrail), and no new recurring expense is authorized.

## OWNER DECISION (2026-12-14): Path A chosen
Sam has explicitly chosen **Path A** — use the existing live site **greensidestrokes.com** as the ongoing
development pilot, promoted through `stage-a-live-course` via the existing deploy workflow. This supersedes
the Path B recommendation. Rationale the owner gave: he is essentially the only regular user; one or two
friends are actively testing the **simulator league**; there is no significant existing business data to
preserve; he accepts the reasonable risks of testing on the live site and wants hands-on access to all
implemented features ASAP. Therefore: **do NOT** create a separate beta Worker, separate DO namespaces, or a
beta subdomain, and do not spend time on duplicate infrastructure. No additional recurring expense.
Guardrails that remain: the owner's risk tolerance is **not** authorization to delete data; preserve
reasonable backward compatibility, security, existing data, and **especially the simulator-league
functionality friends are testing**. Actual deployment still requires the owner's explicit per-action go
after the consolidated release review.

## Goal
Get Sam hands-on with the B5 everyday-golfer experience (GPS hole view, My Bag + club tips, scorecard
import) on his own phone, on a real course, as fast and cheaply as possible — without risking the existing
owner-only pilot.

## Two paths (recommendation first)

### Path A — reuse the existing pilot deploy (recommended: fastest, zero new cost)
The repo already auto-deploys on push to **`stage-a-live-course`** via GitHub Actions `wrangler deploy`
(Cloudflare API token in the `CLOUDFLARE_API_TOKEN` repo secret). Everyday golf (casual rounds, GPS, My Bag,
import) is **open** and not gated to the pilot org, so it is already reachable on the deployed site without
exposing any course-management/pilot data.
- **What it needs:** promote the reviewed `package-b-everyday` tip to `stage-a-live-course` (one authorized
  action), which triggers the existing deploy. Sam opens the normal site URL on his phone and plays.
- **Isolation:** GSS Test Golf Club / course-management stays env-gated to the pilot as today — unchanged.
  The beta only exercises the golfer side, which is already public-by-design.
- **Cost:** none new. Same Worker, same plan ($5/mo Workers Paid, already paid). The only variable cost is
  Workers AI usage when Sam scans a scorecard (see below) — negligible at owner-test volume.
- **Rollback:** revert the deploy branch to the previous SHA and push → GitHub Actions redeploys the old
  build. Live baseline SHA is tracked on `stage-a-live-course`.

### Path B — a separate isolated beta Worker (more work, possible new cost)
A distinct Worker (e.g. `greenside-beta`) on its own route/subdomain, with its own Durable Object namespace
so beta data never touches production.
- **What it needs:** a new Worker + route in Cloudflare, a second deploy workflow, and a subdomain (DNS
  change — explicitly NOT authorized). New DO namespaces.
- **Cost:** a second Worker is still within the Workers Paid plan, but the separate DO namespaces and the DNS
  change are new moving parts; this is the heavier option.
- **When it's worth it:** only if Sam wants testers other than himself, or beta data kept fully separate from
  the (currently near-empty) production store.

**Recommendation:** Path A. Sam is the only tester today, the golfer side is already public-by-design, and it
costs nothing new. Reserve Path B for when there are real outside testers.

## Workers AI cost note (scorecard scanner)
The scanner reuses the existing `env.AI` binding already used for course scanning. Cloudflare Workers AI bills
per-request beyond the free daily allotment; a handful of owner test scans is well within typical free usage
and, if it tips over, costs cents. **No new service or subscription** is involved. If Sam scans heavily and it
becomes a real cost, that's a future owner decision — flagged here, not incurred silently.

## Security & data isolation (either path)
- Course-management / pilot remains env-gated; the beta exercises only the open golfer side.
- Accounts: the same username+password + link-code model; no new auth surface.
- Scorecard photos are sent to the scan endpoint, processed by Workers AI, and **not retained** server-side
  beyond the request (the client keeps only the extracted, user-reviewed scores). Confirm retention in the
  acceptance pass before any wider beta.
- No payments, no financial data (unchanged).

## Build identification & issue reporting
- **Build ID:** the exact commit SHA deployed (shown in the memo and tied to the deploy). Surface it in-app
  (a small build string in Profile) so Sam can report "what build" — a tiny add, queued.
- **Issue reporting:** for an owner-only beta, Sam relays issues the same way he relays memos (copy-paste),
  tagged with the build SHA. A lightweight in-app "report a problem" link is a nice-to-have, not required for
  a one-person beta.

## Owner testing checklist (on-course, real device)
1. Start a casual round; confirm the satellite hole view loads and distances look right.
2. Turn on "Show my distance"; walk the hole — do front/center/back and the aim-target yardages track?
3. Does the "you're on Hole N" suggestion appear when you reach the next tee, and does manual prev/next still
   win?
4. Battery: note drain over 9 holes with GPS on.
5. Set up My Bag (a few clubs + carries); does the suggested-club chip read sensibly as you move / drag the
   target? Does it say "approximate" under weak signal?
6. Finish the round; check it appears in History with the right scores.
7. Scan a finished paper scorecard; check how accurately handwriting is read, how much correcting it takes,
   and that the review grid highlights what it was unsure about.
8. Enter a past round by hand; confirm it lands in History.
9. Sign in on a second device; confirm courses, My Bag, and rounds sync.

## Acceptance gates still open before any WIDER (non-owner) beta
Physical-device GPS accuracy, satellite rendering, battery, scanner handwriting accuracy, team-card
authorization, and the retained B1/B2/B3 integration items — all tracked in `docs/GSS_B5_PACKAGE.md`.
