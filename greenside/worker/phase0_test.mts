// Phase 0 unit + scenario tests. These import the REAL extracted/new modules (not mirror copies),
// so they exercise the actual production logic. Run: node worker/phase0_test.mts
//
// Covers: competition identity/authz + snapshots; unbiased RNG distribution; versioned password
// hashing incl. migrate-on-login and the rollback boundary; one-time recovery codes (single-use,
// normalization); sliding-window rate limiting (account+IP, no permanent lockout); org action-based
// permissions, guards, and test-data isolation.

import {
  isCommissioner, resolveActor, isParticipant, canScoreMatch, shouldIssueToken, mintToken,
  holesSig, makeSnapshot, snapshotToLegacy,
} from "./competition.ts";
import {
  randChars, genCode, CODE_ALPHABET,
  hashPassword, verifyPassword, needsRehash, CURRENT_PW_VERSION, LEGACY_PW_VERSION,
  genRecoveryCode, hashRecoveryCode, genRecoveryCodeSet, matchRecoveryCode, timingSafeEqualHex,
  rlCheck,
} from "./security.ts";
import {
  can, canChangeRole, wouldRemoveLastOwner, canApplyOwnershipTransfer,
  isTest, excludeTest, assertTestResource, canReclassify, normEnv,
  type OrgRole, type OrgAction,
} from "./org.ts";

let pass = 0, fail = 0;
const ok = (c: any, m: string) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };
const eq = (a: any, b: any, m: string) => ok(a === b, `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// ---------------------------------------------------------------- competition: identity & authz
{
  // Fail closed: no admin token ⇒ nobody is admin, even sending an empty token.
  eq(isCommissioner("", ""), false, "isCommissioner fail-closed on empty adminToken");
  eq(isCommissioner(undefined, "x"), false, "isCommissioner fail-closed on missing adminToken");
  eq(isCommissioner("ADMIN", "ADMIN"), true, "isCommissioner true on match");
  eq(isCommissioner("ADMIN", "nope"), false, "isCommissioner false on mismatch");

  const tokens = { p1: "tokA", p2: "tokB" };
  eq(resolveActor(tokens, "tokA"), "p1", "resolveActor maps private token to id");
  eq(resolveActor(tokens, "tokB"), "p2", "resolveActor maps second token");
  eq(resolveActor(tokens, "unknown"), "", "resolveActor rejects unknown token");
  eq(resolveActor(tokens, ""), "", "resolveActor rejects empty ptoken");
  eq(resolveActor(tokens, undefined), "", "resolveActor rejects missing ptoken");

  const match = { sideA: ["p1"], sideB: ["p2"] };
  eq(isParticipant("p1", match.sideA, match.sideB), true, "participant in sideA");
  eq(isParticipant("p3", match.sideA, match.sideB), false, "non-participant rejected");
  eq(canScoreMatch(true, "", match), true, "admin may score any match");
  eq(canScoreMatch(false, "p2", match), true, "player in match may score");
  eq(canScoreMatch(false, "p3", match), false, "outsider may not score");
  eq(canScoreMatch(false, "", match), false, "unverified actor may not score");

  // TOFU: issue only when unseen; never re-issue.
  eq(shouldIssueToken({}, "p1"), true, "TOFU issues first time");
  eq(shouldIssueToken({ p1: "x" }, "p1"), false, "TOFU never re-issues");
  const t1 = mintToken(), t2 = mintToken();
  ok(t1 !== t2 && t1.length >= 32, "mintToken unique + uuid-shaped");
}

// --------------------------------------------------------------- competition: course snapshots
{
  const courseA = { name: "Pebble", catalogCourseId: null, holes: [{ num: 1, par: 4, si: 5, yards: 380 }, { num: 2, par: 3, si: 17, yards: 150 }] };
  const courses: Record<string, any> = {};
  const s1 = makeSnapshot(courses, courseA); courses[s1.id] = s1;
  ok(s1.id.startsWith("cs_"), "snapshot gets a cs_ id");
  // identical scorecard + same name + no catalog id ⇒ reuse (no duplicate).
  const s2 = makeSnapshot(courses, courseA);
  eq(s2.id, s1.id, "identical course reuses snapshot");
  // different name ⇒ new snapshot.
  const s3 = makeSnapshot(courses, { ...courseA, name: "Spyglass" }); courses[s3.id] = s3;
  ok(s3.id !== s1.id, "different name ⇒ new snapshot");
  // same catalog id + same signature ⇒ reuse even if name differs.
  const withCat = { ...courseA, catalogCourseId: "cat-9" };
  const c1 = makeSnapshot(courses, withCat); courses[c1.id] = c1;
  const c2 = makeSnapshot(courses, { ...withCat, name: "Renamed" });
  eq(c2.id, c1.id, "same catalogId+signature reuses regardless of name");
  // changing the scorecard ⇒ new snapshot (so finished scores never re-anchor).
  const c3 = makeSnapshot(courses, { ...withCat, holes: [{ num: 1, par: 5, si: 1, yards: 520 }] });
  ok(c3.id !== c1.id, "different scorecard ⇒ new snapshot");
  eq(holesSig(courseA.holes), "1:4:5:380|2:3:17:150", "holesSig is stable");
  eq(snapshotToLegacy(s1).name, "Pebble", "snapshotToLegacy carries name");
}

// --------------------------------------------------------------------------- unbiased RNG
{
  // Every char must be drawn uniformly. The OLD code used `byte % alphabetLen`, which (256 not being
  // a multiple of the 31-char alphabet) biased the first 8 indices upward by ~12.5%. Draw a big
  // sample and confirm no character deviates far from uniform, and that the once-biased low indices
  // are balanced against the rest.
  const L = CODE_ALPHABET.length;
  const N = 300000;
  const s = randChars(N);
  const counts: number[] = new Array(L).fill(0);
  const idx: Record<string, number> = {}; for (let i = 0; i < L; i++) idx[CODE_ALPHABET[i]] = i;
  for (const ch of s) counts[idx[ch]]++;
  const exp = N / L;
  let maxDev = 0; for (const c of counts) maxDev = Math.max(maxDev, Math.abs(c - exp) / exp);
  ok(maxDev < 0.05, `RNG uniform: worst per-char deviation ${(maxDev * 100).toFixed(2)}% < 5% (old modulo bias was ~12%)`);
  // The exact locus of the old bias: indices 0..7 vs the rest.
  let lo = 0; for (let i = 0; i < 8; i++) lo += counts[i];
  let hi = 0; for (let i = 8; i < L; i++) hi += counts[i];
  const loAvg = lo / 8, hiAvg = hi / (L - 8);
  const skew = Math.abs(loAvg - hiAvg) / ((loAvg + hiAvg) / 2);
  ok(skew < 0.03, `RNG low-index group balanced (skew ${(skew * 100).toFixed(2)}% < 3%)`);
  eq(genCode(4).length, 4, "genCode length honored");
}

// ------------------------------------------------------- versioned password hashing + rollback
{
  const pw = "correct horse battery staple";
  // Hash at an explicit higher version, verify only succeeds at the SAME version.
  const h310 = await hashPassword(pw, "pbkdf2-sha256-310k");
  eq(h310.pwVer, "pbkdf2-sha256-310k", "hashPassword records its version");
  ok(await verifyPassword(pw, h310.hash, h310.salt, "pbkdf2-sha256-310k"), "verify succeeds at matching version");
  ok(!(await verifyPassword(pw, h310.hash, h310.salt, "pbkdf2-sha256-100k")), "verify FAILS at wrong version (version must travel with record)");
  ok(!(await verifyPassword("wrong", h310.hash, h310.salt, "pbkdf2-sha256-310k")), "verify fails on wrong password");

  // Legacy record (no stored version) ⇒ verified as 100k by default.
  const h100 = await hashPassword(pw, "pbkdf2-sha256-100k");
  ok(await verifyPassword(pw, h100.hash, h100.salt, undefined), "legacy record (no version) verifies as 100k");

  // Current default is the legacy value ⇒ shipping changes no hashes, needsRehash is false.
  eq(CURRENT_PW_VERSION, LEGACY_PW_VERSION, "CURRENT defaults to legacy (no-op migration, rollback-safe)");
  eq(needsRehash(undefined), false, "needsRehash false when current==legacy (no surprise upgrades)");
  eq(needsRehash("pbkdf2-sha256-600k"), true, "needsRehash true for a non-current version");

  // ROLLBACK BOUNDARY: a pre-versioning build only ever computes 100k. If a hash had been upgraded to
  // 600k, that old build could no longer verify it → login breaks. This is why we ship CURRENT=100k.
  const h600 = await hashPassword(pw, "pbkdf2-sha256-600k");
  const oldBuildVerify = async (p: string, hash: string, salt: string) => verifyPassword(p, hash, salt, "pbkdf2-sha256-100k");
  ok(!(await oldBuildVerify(pw, h600.hash, h600.salt)), "ROLLBACK: pre-versioning build canNOT verify an upgraded 600k hash (documented boundary)");
  ok(await oldBuildVerify(pw, h100.hash, h100.salt), "ROLLBACK: pre-versioning build still verifies a 100k record (safe while CURRENT=100k)");

  // Migrate-on-login simulation: verify at old version, re-hash at a new one, confirm new verifies.
  const upgraded = await hashPassword(pw, "pbkdf2-sha256-600k");
  ok(await verifyPassword(pw, upgraded.hash, upgraded.salt, upgraded.pwVer), "post-upgrade hash verifies at its new version");
}

// ------------------------------------------------------------------------- recovery codes
{
  const code = genRecoveryCode();
  const bare = code.replace(/-/g, "");
  ok(bare.length === 26 && /^[0-9A-HJKMNP-TV-Z]+$/.test(bare), "recovery code is 128-bit Crockford base32 (26 chars)");
  ok(/-/.test(code), "recovery code is grouped for readability");
  // Normalization: grouping + case don't matter.
  const hA = await hashRecoveryCode(code);
  const hB = await hashRecoveryCode(code.toLowerCase().replace(/-/g, ""));
  eq(hA, hB, "recovery hash ignores grouping + case");

  const { codes, hashes } = await genRecoveryCodeSet(10);
  eq(codes.length, 10, "generates 10 codes");
  eq(hashes.length, 10, "generates 10 hashes");
  const stored = hashes.map((h) => ({ hash: h, used: false }));
  const target = await hashRecoveryCode(codes[3]);
  const idx = matchRecoveryCode(target, stored);
  eq(idx, 3, "matchRecoveryCode finds the right unused code");
  stored[idx].used = true; // atomic single-use mark
  eq(matchRecoveryCode(target, stored), -1, "a used code never matches again (single-use)");
  eq(matchRecoveryCode(await hashRecoveryCode("ZZZZ-ZZZZ-ZZZZ"), stored), -1, "unknown code ⇒ no match");
  ok(timingSafeEqualHex("abcd", "abcd") && !timingSafeEqualHex("abcd", "abce"), "timingSafeEqualHex basic correctness");
}

// --------------------------------------------------------------------------- rate limiting
{
  const W = 1000, MAX = 3;
  let st: any = undefined; const t0 = 10_000;
  for (let i = 0; i < MAX; i++) { const r = rlCheck(st, t0 + i, W, MAX); st = r.state; ok(r.allowed, `attempt ${i + 1} allowed (under limit)`); }
  const blocked = rlCheck(st, t0 + 3, W, MAX); st = blocked.state;
  ok(!blocked.allowed && blocked.retryAfterMs > 0, "attempt over the limit is blocked with a retry-after");
  // No PERMANENT lockout: once the window passes, requests are allowed again.
  const later = rlCheck(st, t0 + W + 50, W, MAX);
  ok(later.allowed, "window slides ⇒ allowed again (no permanent lockout)");
}

// --------------------------------------------------------------- org: action-based permissions
{
  const rolesAll: OrgRole[] = ["owner", "admin", "manager", "proshop", "viewer"];
  for (const r of rolesAll) eq(can(r, "view"), true, `every role can view (${r})`);
  eq(can("viewer", "runBoard"), false, "viewer cannot run a board");
  eq(can("proshop", "runBoard"), true, "proshop can run a board");
  eq(can("proshop", "manageEvents"), false, "proshop cannot manage events");
  eq(can("manager", "manageEvents"), true, "manager can manage events");
  eq(can("manager", "editBranding"), false, "manager cannot edit branding");
  eq(can("admin", "editBranding"), true, "admin can edit branding");
  eq(can("admin", "transferOwnership"), false, "admin cannot transfer ownership");
  eq(can("owner", "transferOwnership"), true, "owner can transfer ownership");
  eq(can(null, "view"), false, "no role ⇒ no access");

  // Guards: no privilege escalation, protect the last owner, owner-only transfer.
  eq(canChangeRole("admin", "manager", "owner"), false, "admin cannot promote anyone to owner");
  eq(canChangeRole("admin", "owner", "admin"), false, "admin cannot demote an owner");
  eq(canChangeRole("owner", "manager", "owner"), true, "owner may grant owner");
  eq(canChangeRole("admin", "viewer", "manager"), true, "admin may set a non-owner staff role");
  const members = [{ accountId: "o1", role: "owner" as OrgRole }, { accountId: "a1", role: "admin" as OrgRole }];
  eq(wouldRemoveLastOwner(members, "o1"), true, "removing the only owner is blocked");
  eq(wouldRemoveLastOwner([...members, { accountId: "o2", role: "owner" as OrgRole }], "o1"), false, "with two owners, removing one is fine");
  eq(canApplyOwnershipTransfer("owner", true), true, "owner + accepted ⇒ transfer applies");
  eq(canApplyOwnershipTransfer("owner", false), false, "transfer needs target acceptance");
  eq(canApplyOwnershipTransfer("admin", true), false, "non-owner cannot apply a transfer");
}

// ---------------------------------------------------------- org: test-data classification/isolation
{
  eq(normEnv("test"), "test", "normEnv test");
  eq(normEnv(undefined), "prod", "normEnv defaults to prod");
  eq(isTest({ env: "test" }), true, "isTest true for test record");
  eq(isTest({ env: "prod" }), false, "isTest false for prod record");
  const recs = [{ env: "prod", x: 1 }, { env: "test", x: 2 }, { x: 3 }];
  eq(excludeTest(recs).length, 2, "excludeTest drops sandbox rows server-side (prod + untagged kept)");
  eq(assertTestResource({ env: "test" }), true, "reset guard allows a test resource");
  eq(assertTestResource({ env: "prod" }), false, "reset guard refuses a real resource");
  eq(canReclassify("test", "prod"), false, "no silent test→prod promotion");
  eq(canReclassify("prod", "prod"), true, "prod stays prod");
}

console.log(`\nPhase 0: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
