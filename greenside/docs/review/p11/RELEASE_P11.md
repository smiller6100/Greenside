# Release: Package 11 playable candidate (owner authorized: "deploy the last updates to live site so I can play")

## What is promoted
- **Dev tip:** `claude/cool-gates-flb7v7`. Promoted the same way as Package 9: a merge commit on `stage-a-live-course` whose tree is identical to the dev tip. Pushing that branch runs `deploy.yml`, which runs the full suite and then `wrangler deploy`.
- **Rollback target:** `2442a6d` (Package 9, the current production).
- **Config:** `wrangler.jsonc` and the workflows are byte-identical to production. No new Durable Object classes, no migrations, and no flag changes; STORE_JOURNAL and CUP_HISTORY stay OFF. Storage changes are additive `addColumnIfMissing` / `CREATE TABLE IF NOT EXISTS` only (holemaps provenance and mapaudit, course_ext, review tables), so existing data is untouched.

## Not included (needs separate confirmation)
- The production Brandybrook correction (PROD_CORRECTION_BRANDYBROOK.md). Not applied.
- Live-provider OSM acceptance, bulk imports, billing, paid services.

## Gates before promotion
- Full suite with all CPUs saturated, CI on the dev tip, full premium audit, accessibility.
- `ux/run_app_gates.sh`: 27 core journeys, covering course search, the scorecard and hole view, tee flow, leagues, Cup, tournaments, outings, invites, Stats, and the admin reconcile and mapper screens.

## Behaviour changes golfers and organizers will notice
- **Events need an identified course.** Tournaments, leagues, outings and Cups must use a catalog course (picked from search) or be explicitly marked as the organizer's own card. A course whose card is under review, or one that contradicts the catalog, is refused with a plain message. Everyday rounds are unaffected.
- **Nines printed with their own 1-9 stroke indexes** now give the correct number of strokes.
- **Admin:** a Course mapper is available in Course data admin. It is still the existing panel; the full-screen admin workspace is the next build.

## Recovery
- **If the deploy fails in CI:** production stays on 2442a6d automatically. Fix forward on the dev branch and re-promote.
- **If a defect shows up live:**
  - Prefer a forward fix.
  - To roll back: on `stage-a-live-course`, create a merge commit whose tree is 2442a6d (owner OK) and push it.
  - The additive columns and tables stay in place and are ignored by the older code, so no data is lost in either direction.
- **Service worker:** clients pick up the new build on the next load. The `gss-` cache scope is unchanged.
