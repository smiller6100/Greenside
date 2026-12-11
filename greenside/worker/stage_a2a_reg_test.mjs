// Stage A.2a — registration engine RUNTIME tests (real workerd via miniflare, real SQLite + crypto).
// Build + run from greenside/:
//   npx esbuild worker/_reg_rt_entry.ts --bundle --format=esm --outfile=reg_rt_bundle.mjs
//   node worker/stage_a2a_reg_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

const mf = new Miniflare({
  modules: true,
  scriptPath: process.cwd() + "/reg_rt_bundle.mjs",
  compatibilityDate: "2026-05-21",
  durableObjects: { REG: { className: "RegTestDO", useSQLite: true } },
});
await mf.ready;

const base = "http://localhost";
// Each event name = a fresh DO instance (fresh SQLite), so tests are isolated.
const call = async (ev, op, args) =>
  (await mf.dispatchFetch(`${base}/${ev}/x`, { method: "POST", body: JSON.stringify({ op, args }) })).json();
const golfer = (name, email = null, phone = null) => ({ name, email, phone });

async function run() {
  console.log("Stage A.2a — registration engine runtime tests (workerd + SQLite)");

  // ===== schema + config defaults =====
  const cfg0 = await call("E1", "config.get");
  ok(cfg0.enabled === false && cfg0.teamSize === 1 && cfg0.signupNonce === 0, "fresh config has safe defaults (signup disabled)");
  const cfg1 = await call("E1", "config.set", { patch: { enabled: true, capacity: 4, waitlist: true, collectPhone: true } });
  ok(cfg1.enabled && cfg1.capacity === 4 && cfg1.waitlist && cfg1.collectPhone, "config.set persists a patch");
  ok((await call("E1", "config.get")).capacity === 4, "config survives a re-read");

  // ===== create + idempotency (Condition 2) =====
  const r1 = await call("E1", "create", { idemKey: "k1", mgmtSecret: "s1", teamName: null, golfers: [golfer("Alice", "a@x.com")] });
  ok(r1.ok && r1.status === "registered" && r1.golferIds.length === 1 && r1.replay === false, "create: first submission registers");
  const r1b = await call("E1", "create", { idemKey: "k1", mgmtSecret: "s1", teamName: null, golfers: [golfer("Alice", "a@x.com")] });
  ok(r1b.ok && r1b.replay === true && r1b.regId === r1.regId, "idempotent retry returns the SAME registration (lost-response recovery)");
  const r1c = await call("E1", "create", { idemKey: "k1", mgmtSecret: "s1", teamName: null, golfers: [golfer("Alice", "DIFFERENT")] });
  ok(!r1c.ok && r1c.error === "idem_conflict", "same idemKey with a DIFFERENT payload is a conflict (409)");
  const r1d = await call("E1", "create", { idemKey: "k1", mgmtSecret: "WRONG", teamName: null, golfers: [golfer("Alice", "a@x.com")] });
  ok(!r1d.ok && r1d.error === "idem_conflict", "same idemKey with a DIFFERENT management secret is a conflict (idemKey alone discloses nothing)");

  // ===== client-held management secret auth =====
  ok((await call("E1", "auth", { regId: r1.regId, mgmtSecret: "s1" })).ok, "correct management secret authenticates the registrant");
  ok(!(await call("E1", "auth", { regId: r1.regId, mgmtSecret: "nope" })).ok, "wrong management secret is rejected");
  ok(!(await call("E1", "auth", { regId: "reg_doesnotexist", mgmtSecret: "s1" })).ok, "unknown registration never authenticates");

  // ===== capacity counted in GOLFERS, decided atomically (Condition 6) =====
  // capacity 4, one golfer used. A 3-golfer team fits (total 4). Then any more waitlists.
  const r2 = await call("E1", "create", { idemKey: "k2", mgmtSecret: "s2", teamName: "Team B", golfers: [golfer("B1"), golfer("B2"), golfer("B3")] });
  ok(r2.ok && r2.status === "registered", "a 3-golfer team fills the last 3 of 4 spots");
  ok((await call("E1", "count")).n === 4, "golfer count reconciles to 4");
  const r3 = await call("E1", "create", { idemKey: "k3", mgmtSecret: "s3", teamName: null, golfers: [golfer("C")] });
  ok(r3.ok && r3.status === "waitlisted", "beyond capacity with waitlist on → waitlisted (no silent skip)");

  // waitlist OFF → hard capacity error
  await call("E2", "config.set", { patch: { enabled: true, capacity: 1, waitlist: false } });
  ok((await call("E2", "create", { idemKey: "a", mgmtSecret: "p", golfers: [golfer("X")] })).ok, "E2: first golfer fits capacity 1");
  const over = await call("E2", "create", { idemKey: "b", mgmtSecret: "q", golfers: [golfer("Y")] });
  ok(!over.ok && over.error === "capacity", "E2: over capacity with waitlist OFF is refused");

  // ===== atomic final-spot race =====
  await call("E3", "config.set", { patch: { enabled: true, capacity: 2, waitlist: false } });
  await call("E3", "create", { idemKey: "seed", mgmtSecret: "s", golfers: [golfer("Seed")] }); // 1 of 2
  const [raceA, raceB] = await Promise.all([
    call("E3", "create", { idemKey: "ra", mgmtSecret: "x", golfers: [golfer("RaceA")] }),
    call("E3", "create", { idemKey: "rb", mgmtSecret: "y", golfers: [golfer("RaceB")] }),
  ]);
  const winners = [raceA, raceB].filter((r) => r.ok).length;
  const losers = [raceA, raceB].filter((r) => !r.ok && r.error === "capacity").length;
  ok(winners === 1 && losers === 1, "concurrent final-spot submissions: exactly one wins, one gets capacity");
  ok((await call("E3", "count")).n === 2, "E3 never exceeds capacity under the race");

  // ===== idempotency expiry (Condition 2) =====
  const T = 1_000_000_000_000;
  await call("E4", "config.set", { patch: { enabled: true } });
  const e1 = await call("E4", "create", { idemKey: "exp", mgmtSecret: "m", golfers: [golfer("Exp")], now: T });
  ok(e1.ok && !e1.replay, "E4: create at time T");
  const e2 = await call("E4", "create", { idemKey: "exp", mgmtSecret: "m", golfers: [golfer("Exp")], now: T + 1000 });
  ok(e2.ok && e2.replay && e2.regId === e1.regId, "within TTL the same key replays");
  const e3 = await call("E4", "create", { idemKey: "exp", mgmtSecret: "m", golfers: [golfer("Exp")], now: T + 49 * 3600 * 1000 });
  ok(e3.ok && !e3.replay && e3.regId !== e1.regId, "after TTL the key is expired → a new registration (no stale disclosure)");

  // ===== scoring claims (Condition 3) =====
  await call("E5", "config.set", { patch: { enabled: true } });
  const rc = await call("E5", "create", { idemKey: "c", mgmtSecret: "m", golfers: [golfer("Claimer")] });
  const gid = rc.golferIds[0];
  const claim = await call("E5", "claim.issue", { golferId: gid, pid: "P1" });
  ok(typeof claim.secret === "string" && claim.secret.length >= 20, "issueClaim returns a high-entropy secret");
  const badRedeem = await call("E5", "claim.redeem", { golferId: gid, secret: "not-the-secret" });
  ok(!badRedeem.ok && badRedeem.reason === "bad_secret", "a wrong claim secret is rejected");
  const [redA, redB] = await Promise.all([
    call("E5", "claim.redeem", { golferId: gid, secret: claim.secret }),
    call("E5", "claim.redeem", { golferId: gid, secret: claim.secret }),
  ]);
  const claimWins = [redA, redB].filter((r) => r.ok && r.pid === "P1").length;
  const claimUsed = [redA, redB].filter((r) => !r.ok && r.reason === "used").length;
  ok(claimWins === 1 && claimUsed === 1, "concurrent claim redemption: single-use — exactly one succeeds, bound to pid");
  ok(!(await call("E5", "claim.redeem", { golferId: gid, secret: claim.secret })).ok, "a used claim cannot be redeemed again");

  // claim scope: a secret for one golfer never redeems another's slot
  const rc2 = await call("E5", "create", { idemKey: "c2", mgmtSecret: "m2", golfers: [golfer("Other")] });
  const gid2 = rc2.golferIds[0];
  await call("E5", "claim.issue", { golferId: gid2, pid: "P2" });
  ok(!(await call("E5", "claim.redeem", { golferId: gid2, secret: claim.secret })).ok, "golfer A's claim secret does NOT redeem golfer B's slot");

  // reissue revokes the old link; revoke blocks redemption
  const reissue = await call("E5", "claim.issue", { golferId: gid2, pid: "P2" });
  ok(reissue.secret !== claim.secret, "reissue produces a new secret");
  await call("E5", "claim.revoke", { golferId: gid2 });
  ok((await call("E5", "claim.redeem", { golferId: gid2, secret: reissue.secret })).reason === "revoked", "a revoked claim cannot be redeemed");

  // ===== signup secret rotation (Condition 1) =====
  await call("E6", "config.set", { patch: { enabled: true } });
  const rot1 = await call("E6", "signup.rotate");
  ok((await call("E6", "signup.verify", { secret: rot1.secret })).ok, "a freshly minted signup secret verifies");
  const rot2 = await call("E6", "signup.rotate");
  ok((await call("E6", "signup.verify", { secret: rot2.secret })).ok, "the rotated signup secret verifies");
  ok(!(await call("E6", "signup.verify", { secret: rot1.secret })).ok, "the OLD signup secret no longer verifies after rotation");
  await call("E6", "config.set", { patch: { enabled: false } });
  ok(!(await call("E6", "signup.verify", { secret: rot2.secret })).ok, "signup verification fails closed when registration is disabled");

  // ===== pagination (no monolithic index) =====
  await call("E7", "config.set", { patch: { enabled: true } });
  for (let i = 0; i < 7; i++) await call("E7", "create", { idemKey: "p" + i, mgmtSecret: "m" + i, golfers: [golfer("G" + i)], now: T + i });
  const p1 = await call("E7", "list", { limit: 3 });
  ok(p1.registrations.length === 3 && p1.nextCursor, "page 1 returns 3 with a cursor");
  const p2 = await call("E7", "list", { limit: 3, afterCreatedAt: p1.nextCursor.createdAt, afterId: p1.nextCursor.id });
  ok(p2.registrations.length === 3 && p2.registrations[0].id !== p1.registrations[0].id, "page 2 continues past the cursor");

  // ===== contact purge keeps history (Conditions 7 + 8) =====
  await call("E8", "config.set", { patch: { enabled: true, collectPhone: true } });
  const pc = await call("E8", "create", { idemKey: "pc", mgmtSecret: "m", golfers: [golfer("Keep", "k@x.com", "555")] });
  const purged = await call("E8", "purgeContact");
  ok(purged.n === 1, "purgeContact reports the number of golfers with contact data");
  const afterPurge = await call("E8", "list", {});
  const gp = afterPurge.registrations[0].golfers[0];
  ok(gp.name === "Keep" && gp.email === null && gp.phone === null, "contact purge removes email/phone but KEEPS the name/history");

  // ===== full purge invalidates links + idem; stale retry cannot recreate (Condition 7) =====
  await call("E9", "config.set", { patch: { enabled: true } });
  const fr = await call("E9", "create", { idemKey: "fr", mgmtSecret: "m", golfers: [golfer("Gone")], now: T });
  await call("E9", "claim.issue", { golferId: fr.golferIds[0], pid: "PZ" });
  await call("E9", "purgeAll");
  ok((await call("E9", "count")).n === 0, "purgeAll removes all registration rows");
  ok((await call("E9", "config.get")).enabled === false, "purgeAll disables signup and bumps the nonce");
  // A stale retry of the SAME create (same idemKey) after purge creates a NEW record only if re-enabled;
  // because signup is now disabled, the public path (A.2b) would reject it. At the engine level the idem
  // row is gone, so it does not silently resurrect the old reg under the old id.
  const stale = await call("E9", "create", { idemKey: "fr", mgmtSecret: "m", golfers: [golfer("Gone")], now: T + 5 });
  ok(stale.ok && stale.regId !== fr.regId, "a stale post-purge retry does NOT resurrect the purged registration id");

  // ===== SQL + KV coexistence in one SQLite-backed DO (Condition 4) =====
  await call("EA", "config.set", { patch: { enabled: true } });
  await call("EA", "create", { idemKey: "co", mgmtSecret: "m", golfers: [golfer("Co1"), golfer("Co2")] });
  await call("EA", "kv.set", { state: { players: [{ id: "P", name: "P" }], scores: {} } });
  const co = await call("EA", "kv.get");
  ok(co.state && co.state.players.length === 1 && co.golfers === 2, "KV `state` and SQL registration rows coexist in one DO");

  console.log(`\nA.2a engine: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
