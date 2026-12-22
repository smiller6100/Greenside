# Production correction — The Legends of Brandybrook (prepared, NOT applied)

Status: prepared and proven on a reproduction of the production record (`worker/p11_corpus_test.mjs`).
**Not applied.** It needs (1) an owner-authorized deploy of a build that contains the hardened correction route
and (2) the admin key, entered by the owner in the admin screen. The key is never pasted into chat.

## Evidence
- Official 2026 scorecard: thelegendclubs.com/_filelib/FileCabinet/Scorecard/2026/Brandybrook_2026.pdf (owner photo of the
  same card). Transcribed in `worker/fixtures/corpus/legend_brandybrook_2026.json`; every row is checked against the
  printed OUT/IN/TOT and both handicap rows are checked as permutations.
- The production record's pars differ from the men's row on holes 2, 3, 6, 7, 8, 13, 14, 15 and 16. Its stroke
  indexes equal the men's row. Its "Elders"/"Junior" tees are not on the 2026 card.

## Procedure
1. **Confirm the target record.** In the admin course list, search "brandybrook". Open GET
   `/api/admin/courses/duplicates` and check whether more than one Brandybrook record exists. If one does, decide
   which record survives (the one rounds already reference — usually the most played) BEFORE correcting, and merge
   the other into it with the reconciliation tool (preview first). Note the surviving record's id.
2. **Read its version.** GET `/api/admin/courses/qa?id=<id>` returns `version` and the correction history. Keep the
   version number.
3. **Preview.** POST `/api/admin/courses/correct` with `docs/review/p11/brandybrook_correction.json` `body`, the id and
   that version filled in, and `preview: true`. Check that `proposed.tees` lists Black, Blue, White, Gold, Red,
   Orange and Teal; that Blue hole 8 is par 4 and Red hole 8 is par 5; and that Black hole 9 is par 3. Nothing is
   written by a preview.
4. **Apply.** Send the same body without `preview`. It is refused if anyone changed the card since step 2
   (`version-conflict`). A retry of the same request is answered from the log (`opId`), never applied twice.
5. **Verify.** GET `/api/courses/<id>`: `verified: true`, `needsReview: false`, 7 tees.
6. **History stays.** Rounds, leagues, tournaments and Cups already played keep their own course copy; nothing in
   them changes.

## Recovery
- Undo: POST `/api/admin/courses/correct` with `{ id, baseVersion: <current>, reason, evidence, revertTo: <the
  version the correction was made from> }`. It restores the previous card from the correction log as a new version,
  unverified. The log keeps the complete previous card for the last 12 corrections.
- Full rollback of the code: redeploy the previous production build. The added catalog columns and tables
  (`coord_src`, `ext_ids`, `aliases`, `merged_into`, `course_ext`, `course_merge`) are additive and ignored by older
  builds; the corrected card stays valid data for them. An older build does not hide merged records, so a merged duplicate would reappear in its search until the newer build is redeployed.
