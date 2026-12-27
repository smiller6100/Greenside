// Package A — unit tests for the shared history/attribution projection contract (src/lib/history.ts):
// canonical record identity, revision-safe merge (older never overwrites newer), format eligibility
// (scramble = participation only), finalized gating, and the eligible-stats / display filters.
//
// Build + run from greenside/:
//   npx esbuild src/lib/history.ts --bundle --format=esm --outfile=/tmp/history.mjs && node worker/package_a_history_test.mjs
import { execSync } from "node:child_process";
execSync("npx esbuild src/lib/history.ts --bundle --format=esm --outfile=/tmp/gss_history.mjs", { cwd: process.cwd(), stdio: "ignore" });
const H = await import("/tmp/gss_history.mjs");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

console.log("Package A — history/attribution projection contract");

// recordId — the played round + participant within its env is the identity; competition associations are
// SEPARATE (so the same round in multiple competitions is ONE personal record, not duplicated)
ok(H.recordId({ code: "AB12", me: "p1" }) === "prod:AB12:p1", "casual recordId = env:code:participant");
ok(H.recordId({ code: "CD34", me: "g9", outing: true, eventId: "org1", env: "test" }) === "test:CD34:g9", "env isolates; eventId is NOT in the identity key");
ok(H.recordId({ code: "X", me: "p1" }) !== H.recordId({ code: "X", me: "p2" }), "same round, different participant -> different records");
// same played round associated with two competitions collapses to ONE record
{
  const league = { code: "MULTI", me: "g1", env: "prod", rev: 2, associations: ["league9"], lifecycle: "finalized", source: "league" };
  const cup = { code: "MULTI", me: "g1", env: "prod", rev: 2, associations: ["cup7"], lifecycle: "finalized", source: "cup" };
  const m = H.mergeRecords([league], [cup]);
  ok(m.length === 1, "a round linked to a league AND a cup is one personal record, not two");
}

// revision-safe merge — an OLDER snapshot never overwrites a NEWER record
{
  const older = { code: "R1", me: "p1", savedAt: 100, endedAt: 0 };
  const newer = { code: "R1", me: "p1", savedAt: 200, endedAt: 200 };
  const m1 = H.mergeRecords([newer], [older]);
  ok(m1.length === 1 && m1[0].savedAt === 200, "merge keeps the newer record (older cloud copy can't clobber it)");
  // a managed revision outranks a later client savedAt
  const managed = { code: "R2", me: "g1", rev: 5, savedAt: 100, outing: true, eventId: "o1" };
  const clientLater = { code: "R2", me: "g1", rev: 3, savedAt: 999, outing: true, eventId: "o1" };
  const m2 = H.mergeRecords([clientLater], [managed]);
  ok(m2.length === 1 && m2[0].rev === 5, "a higher authoritative revision beats a later client savedAt");
  // equal authoritative revision is idempotent — a conflicting same-rev copy does NOT silently overwrite
  const v1 = { code: "R3", me: "g1", rev: 7, gross: 80, outing: true };
  const v2 = { code: "R3", me: "g1", rev: 7, gross: 99, outing: true };
  const m3 = H.mergeRecords([v1], [v2]);
  ok(m3.length === 1 && m3[0].gross === 80, "equal authoritative revision is idempotent (first kept; no silent overwrite)");
}

// managed finalization — an outing round is finalized only by its authoritative lifecycle, not endedAt
ok(H.isFinalized({ code: "a", outing: true, source: "outing", endedAt: 123 }) === false, "a managed round ended on the device is NOT finalized without the authoritative lifecycle");
ok(H.isFinalized({ code: "a", outing: true, source: "outing", lifecycle: "finalized" }) === true, "a managed round is finalized by its lifecycle");
ok(H.isFinalized({ code: "a", source: "casual", endedAt: 123 }) === true, "a casual round finalizes when the golfer ends it");

// cancelled/superseded (authoritative) is excluded from display + stats, distinct from personal hide
{
  const rounds = [
    { code: "1", me: "p1", savedAt: 1, endedAt: 1, teamMode: null, env: "prod", source: "casual" },
    { code: "2", me: "p1", savedAt: 2, endedAt: 2, env: "prod", source: "outing", lifecycle: "cancelled" },
  ];
  ok(H.historyForDisplay(rounds, "prod").every((r) => r.code !== "2"), "a cancelled authoritative record is not shown");
  ok(H.eligibleForIndividualStats(rounds, "prod").every((r) => r.code !== "2"), "a cancelled record never counts in stats");
}

// de-duplication — the same round across two lists collapses to one record
{
  const a = { code: "DUP", me: "p1", savedAt: 50 };
  const b = { code: "DUP", me: "p1", savedAt: 60 };
  ok(H.mergeRecords([a], [b]).length === 1, "same round de-duplicates to one record");
  // but two participants in the same round are two records
  ok(H.mergeRecords([{ code: "T", me: "p1" }], [{ code: "T", me: "p2" }]).length === 2, "two participants = two records");
}

// format eligibility — explicit allowlist, fail-closed for unknown
ok(H.isIndividualEligible({ code: "a", teamMode: "scramble" }) === false, "scramble is NOT eligible (shared ball)");
ok(H.isIndividualEligible({ code: "a", teamMode: "altshot" }) === false, "alternate-shot/foursomes is NOT eligible (shared ball)");
ok(H.isIndividualEligible({ code: "a", teamMode: "bestball" }) === true, "best-ball IS eligible (own ball)");
ok(H.isIndividualEligible({ code: "a", teamMode: "best2" }) === true, "best2 IS eligible (own ball)");
ok(H.isIndividualEligible({ code: "a", teamMode: null }) === true, "individual is eligible");
ok(H.isIndividualEligible({ code: "a", teamMode: "mystery-format" }) === false, "an UNKNOWN format fails closed (not eligible)");

// authority tier — a client timestamp never outranks a server revision
{
  const authoritative = { code: "AUTH", me: "g1", rev: 3, outing: true };
  const clientLaterTs = { code: "AUTH", me: "g1", savedAt: 9e12 }; // huge client timestamp, no server rev
  const m = H.mergeRecords([clientLaterTs], [authoritative]);
  ok(m.length === 1 && m[0].rev === 3, "A-03: a client savedAt (even huge) never outranks an authoritative server revision");
}

const CARD18 = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4].map((par, i) => ({ num: i + 1, par, si: i + 1, yards: { 3: 170, 4: 390, 5: 520 }[par] })); // P15: a round without its scorecard has no par, so it is no handicap round
// handicap-differential eligibility is stricter: complete rounds only, and excludes shared-ball
{
  const full = { code: "h1", me: "p1", course: CARD18, endedAt: 1, teamMode: null, env: "prod", source: "casual", scores: { p1: Object.fromEntries(Array.from({ length: 18 }, (_, i) => [i + 1, 4])) } };
  const partial = { code: "h2", me: "p1", course: CARD18, endedAt: 1, teamMode: null, env: "prod", source: "casual", scores: { p1: { 1: 4, 2: 5 } } };
  const scr = { code: "h3", me: "p1", endedAt: 1, teamMode: "scramble", env: "prod", source: "outing", lifecycle: "finalized" };
  const hin = H.eligibleForHandicapInput([full, partial, scr], "prod").map((r) => r.code);
  ok(hin.length === 1 && hin[0] === "h1", "A-06: handicap input = complete individual rounds only (excludes partial + scramble)");
  ok(!H.eligibleForHandicapInput([{ ...full, course: undefined }], "prod").length && H.historyForDisplay([{ ...full, course: undefined }], "prod").length === 1, "P15: the same round without its scorecard stays in history but is not handicap input");
}

// D-1 — a PROVISIONAL managed round is retained for display but EXCLUDED from verified stats + handicap, so
// a client-submitted managed scorecard can never be presented as verified individual play.
{
  const prov = { code: "pv1", me: "p1", course: CARD18, endedAt: 1, teamMode: null, env: "prod", source: "outing", lifecycle: "finalized", provisional: true, scores: { p1: Object.fromEntries(Array.from({ length: 18 }, (_, i) => [i + 1, 4])) } };
  const real = { code: "cv1", me: "p1", course: CARD18, endedAt: 1, teamMode: null, env: "prod", source: "casual", scores: { p1: Object.fromEntries(Array.from({ length: 18 }, (_, i) => [i + 1, 4])) } };
  const stats = H.eligibleForIndividualStats([prov, real], "prod").map((r) => r.code);
  ok(stats.length === 1 && stats[0] === "cv1", "D-1: a provisional managed round is EXCLUDED from individual stats");
  const hc = H.eligibleForHandicapInput([prov, real], "prod").map((r) => r.code);
  ok(hc.length === 1 && hc[0] === "cv1", "D-1: a provisional managed round is EXCLUDED from handicap input");
  ok(H.historyForDisplay([prov, real], "prod").some((r) => r.code === "pv1"), "D-1: a provisional round is still RETAINED in history for display (verified participation)");
}

// finalized gating
ok(H.isFinalized({ code: "a", endedAt: 123 }) === true, "an ended round is finalized");
ok(H.isFinalized({ code: "a", endedAt: 0 }) === false, "an in-progress round is not finalized");
ok(H.isFinalized({ code: "a", lifecycle: "corrected" }) === true, "a corrected record is finalized");

// eligible-for-stats filter — excludes hidden, wrong env, scramble, and unfinalized
{
  const rounds = [
    { code: "1", me: "p1", savedAt: 1, endedAt: 1, teamMode: null, env: "prod" },      // eligible
    { code: "2", me: "p1", savedAt: 2, endedAt: 2, teamMode: "scramble", env: "prod" }, // participation only
    { code: "3", me: "p1", savedAt: 3, endedAt: 0, teamMode: null, env: "prod" },        // provisional
    { code: "4", me: "p1", savedAt: 4, endedAt: 4, teamMode: null, env: "test" },        // test env
    { code: "5", me: "p1", savedAt: 5, endedAt: 5, teamMode: null, env: "prod", hidden: true }, // hidden
  ];
  const elig = H.eligibleForIndividualStats(rounds, "prod");
  ok(elig.length === 1 && elig[0].code === "1", "eligible-for-stats excludes scramble, provisional, test-env and hidden");
  const disp = H.historyForDisplay(rounds, "prod");
  ok(disp.some((r) => r.code === "2") && !disp.some((r) => r.code === "4" || r.code === "5"), "display history includes scramble participation but not test-env or hidden");
}

// guest migration & account-switch isolation
{
  const rounds = [
    { code: "g1", me: "p1", source: "casual" },                 // untagged guest casual -> migratable
    { code: "g2", me: "p1", source: "casual", acct: "A" },      // owned by A
    { code: "g3", me: "p1", source: "casual", acct: "B" },      // owned by B (another account)
    { code: "o1", me: "g9", outing: true, source: "outing" },   // untagged MANAGED -> NOT migratable by possession
  ];
  const cand = H.unassociatedGuestCasual(rounds).map((r) => r.code);
  ok(cand.length === 1 && cand[0] === "g1", "only untagged guest CASUAL rounds are migration candidates (not managed, not other-account)");
  const isoA = H.isolateForAccount(rounds, "A").map((r) => r.code);
  ok(isoA.includes("g1") && isoA.includes("g2") && isoA.includes("o1") && !isoA.includes("g3"), "sign-in as A keeps A's + guest rounds, drops B's (no prior-account leakage)");
  const guest = H.guestRoundsOnly(rounds).map((r) => r.code);
  ok(guest.includes("g1") && guest.includes("o1") && !guest.includes("g2") && !guest.includes("g3"), "logout keeps only untagged guest rounds, drops every account-owned round");
}

console.log(`Package A history: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
