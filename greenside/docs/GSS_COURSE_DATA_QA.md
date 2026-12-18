# GSS — Course Data QA/QC architecture (committed requirement)

**Status: committed product requirement — DESIGN / ROADMAP ONLY. Not implemented. No implementation phase
authorized by this document.** Owner directive 2026-12-14 (par-3 shown as par-5 reliability defect).
Basic scorecard integrity lands in B3 where it applies to course selection; comprehensive QA/QC is a
mandatory **B4 / Package C** deliverable and a **permanent acceptance gate** for every mapping provider and
the AutoMapper.

## Why
Course data drives scoring, handicaps, GPS and analytics. A single wrong field (a par-3 scanned/sourced as a
par-5, a duplicated stroke index, a mis-numbered hole) corrupts scores, differentials and course stats. GSS
must detect, surface and safely correct such errors at scale without the owner inspecting every course, and
without ever fabricating or silently overwriting data.

## Scope (fields under QA/QC)
Course identity & layout; hole numbering & sequence; par per hole + total; yardage per hole/tee/layout;
stroke index & handicap allocation; tee locations; green locations + front/center/back geometry; hole
direction & features; course rating & slope by tee/layout; 9 / 18 / multi-nine configurations.

## Principles (non-negotiable)
- **Never fabricate** a missing value. Missing stays missing (labeled), never invented.
- **Never silently overwrite** verified information. Verified fields change only via authorized correction.
- **Never auto-correct from estimated yardage alone.** Estimated distance is candidate evidence, not truth.
- **Distinguish** scorecard yardage vs mapped distance vs live GPS distance — three separate provenances.
- **Protect history & locked competitions:** a played round / locked event keeps the course-data version it
  used; QA/QC changes never rewrite the past (reuse the Package A/B "preserve the version played" principle).

## Architecture (reuse-first — no new services)
- **Per-field provenance record:** `{ value, source, confidence, verifiedStatus, version, observedAt }` for
  every field, stored with the course in the existing `CourseCatalog` DO. Reuse the existing mapping
  confidence / provenance / save-guard scheme (`do/getmap`/`do/savemap`, coverage checks).
- **Cross-source validation:** when ≥2 legally-permitted sources (catalog, GolfCore, GolfCourseAPI, scanned
  printed cards, OSM geometry) disagree on a field, raise a **discrepancy** record rather than picking one.
- **Structural & logical validation (candidate for B3-basic):** par in 3–6; total par plausible for hole
  count; stroke index a complete 1..N set per nine (existing `siReport`); hole numbers contiguous; yardages
  monotonic-ish and within sane bounds; tee set consistent across holes.
- **Geometry-to-scorecard consistency:** mapped hole distance vs scorecard yardage within tolerance; a large
  gap flags the hole (never auto-rewrites par/yardage from geometry).
- **Anomaly detection + discrepancy reporting:** a scalable queue of flagged fields with severity, source
  disagreement, and suggested (not applied) resolution.
- **Golfer reporting:** a safe "this looks wrong" report from the round/course view → a discrepancy record
  (never a direct write to verified data).
- **Authorized course-manager verification/correction:** scoped to the org that owns the course (reuse
  `Organization` DO permissions); every change is **auditable with rollback** and bumps the field version.
- **Automated revalidation** when a source changes; **version** every field so historical rounds pin theirs.

## B3-basic (this phase) vs B4/Package C (committed, not now)
- **B3 now:** `siReport` (stroke index) + new `parReport` (implausible par + unusual total) surfaced in the
  course-selection card for the golfer to verify/fix before starting — no auto-correct, no fabrication.
- **B4 / Package C:** the full cross-source, provenance, confidence, discrepancy-queue, geometry-consistency,
  course-manager-correction, audit/rollback, automated-revalidation system above.

## Privacy, cost, scale
Reuse Cloudflare Workers + the catalog DO; **no Firebase, no paid analytics/validation service, no new
recurring expense** without explicit owner approval. Bounded storage (per-field metadata is small);
incremental revalidation only when a source changes; a discrepancy **queue** instead of owner-by-owner manual
inspection. Legally-permitted sources only.

## Competitive standard & acceptance (dated evidence required at build time)
Benchmark data-quality + correction workflows against mapping/scorecard providers (GolfCore, GolfCourseAPI,
USGA/GHIN course database, 18Birdies/Golfshot course DBs). Each capability must independently hit **minimum
parity, target above-market**, with **dated evidence** and measurable criteria (e.g. discrepancy
detection/precision on a representative course set; zero silent overwrites of verified fields; 100% of played
rounds pinned to their course-data version). No averaging away weak fields.

## Release gates (permanent)
Comprehensive QA/QC is a **mandatory acceptance gate** for any new mapping provider and the AutoMapper: a
provider is not accepted until its data passes structural + cross-source validation and carries provenance.
