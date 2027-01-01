// Stage A.2a — registration engine RUNTIME tests (real workerd via miniflare, real SQLite + crypto).
// Covers the A.2a foundation-review corrections F1–F4. Build + run from greenside/:
//   npx esbuild worker/_reg_rt_entry.ts --bundle --format=esm --outfile=reg_rt_bundle.mjs
//   node worker/stage_a2a_reg_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }),
  modules: true,
  scriptPath: process.cwd() + "/reg_rt_bundle.mjs",
  compatibilityDate: "2026-05-21",
  durableObjects: { REG: { className: "RegTestDO", useSQLite: true } },
});
await mf.ready;

const base = "http://localhost";
const call = async (ev, op, args) =>
  (await mf.dispatchFetch(`${base}/${ev}/x`, { method: "POST", body: JSON.stringify({ op, args }) })).json();
const golfer = (name, email = null, phone = null) => ({ name, email, phone });
// Open an event for PUBLIC signup and return its current signup secret. `signup.rotate` both mints the
// secret AND enables signup (enabling is no longer a patchable config field — F3).
async function openEvent(ev, patch = {}) {
  if (Object.keys(patch).length) await call(ev, "config.set", { patch });
  return (await call(ev, "signup.rotate")).secret;
}

async function run() {
  console.log("Stage A.2a — registration engine runtime tests (workerd + SQLite) — F1–F4");

  // ===== F2: config defaults, validation, patch hygiene =====
  const d = await call("C1", "config.get");
  ok(d.enabled === false && d.mode === "both" && d.teamSize === 4 && d.collectEmail === "optional" && d.collectPhone === "off" && d.signupNonce === 0,
    "F2: fresh config defaults (disabled, both, team 4, email optional, phone off)");
  ok((await call("C1", "config.set", { patch: { mode: "team", teamSize: 2, capacity: 10, collectEmail: "required" } })).ok, "F2: valid patch accepted");
  ok((await call("C1", "config.set", { patch: { mode: "nope" } })).error === "bad_mode", "F2: invalid mode rejected");
  ok((await call("C1", "config.set", { patch: { teamSize: 0 } })).error === "bad_teamSize", "F2: teamSize 0 rejected");
  ok((await call("C1", "config.set", { patch: { teamSize: 9 } })).error === "bad_teamSize", "F2: teamSize 9 (over ceiling) rejected");
  ok((await call("C1", "config.set", { patch: { capacity: -1 } })).error === "bad_capacity", "F2: negative capacity rejected");
  ok((await call("C1", "config.set", { patch: { collectPhone: "banana" } })).error === "bad_contact", "F2: invalid contact policy rejected");
  // patch hygiene: signup hash/nonce are NOT externally settable
  const before = await call("C1", "config.get");
  await call("C1", "config.set", { patch: { signupSecretHash: "deadbeef", signupNonce: 999 } });
  const after = await call("C1", "config.get");
  ok(after.signupNonce === before.signupNonce && after.signupSecretHash === before.signupSecretHash, "F2: signup hash/nonce ignored in a staff config patch");

  // capacity reduction below occupied is rejected in-txn
  const sC = await openEvent("C2", { capacity: 10 });
  await call("C2", "create", { idemKey: "a", mgmtSecret: "ma", golfers: [golfer("A"), golfer("B"), golfer("C")], signupSecret: sC });
  ok((await call("C2", "config.set", { patch: { capacity: 2 } })).error === "capacity_below_occupied", "F2: capacity reduction below occupied is refused");
  ok((await call("C2", "config.set", { patch: { capacity: 3 } })).ok, "F2: capacity reduction to exactly occupied is allowed");
  // config change does not delete existing registrations
  await call("C2", "config.set", { patch: { mode: "individual" } });
  ok((await call("C2", "counts")).registered === 3, "F2: changing mode does not delete existing registrations");

  // ===== F2: authoritative submission validation at create =====
  const sV = await openEvent("V1", { mode: "individual" });
  ok((await call("V1", "create", { idemKey: "i1", mgmtSecret: "m", golfers: [golfer("X"), golfer("Y")], signupSecret: sV })).field === "mode",
    "F2: individual mode rejects a 2-golfer submission server-side");
  const sT = await openEvent("V2", { mode: "team", teamSize: 2, collectEmail: "required" });
  ok((await call("V2", "create", { idemKey: "t3", mgmtSecret: "m", golfers: [golfer("A", "a@x.com"), golfer("B", "b@x.com"), golfer("C", "c@x.com")], signupSecret: sT })).field === "team_size",
    "F2: team size over the configured limit is rejected");
  ok((await call("V2", "create", { idemKey: "t1", mgmtSecret: "m1", golfers: [golfer("Solo", "s@x.com")], signupSecret: sT })).ok, "F2: a partial team (1 of 2) is allowed");
  ok((await call("V2", "create", { idemKey: "tn", mgmtSecret: "m2", golfers: [golfer("", "n@x.com")], signupSecret: sT })).field === "name", "F2: empty name rejected");
  ok((await call("V2", "create", { idemKey: "te", mgmtSecret: "m3", golfers: [golfer("NoEmail")], signupSecret: sT })).field === "email", "F2: required email missing rejected");
  ok((await call("V2", "create", { idemKey: "tb", mgmtSecret: "m4", golfers: [golfer("Bad", "not-an-email")], signupSecret: sT })).field === "email", "F2: invalid email rejected");
  // phone off → provided phone is dropped, not an error
  const sP = await openEvent("V3", {});
  const vp = await call("V3", "create", { idemKey: "p", mgmtSecret: "m", golfers: [golfer("Keep", "k@x.com", "555-1212")], signupSecret: sP });
  ok(vp.ok, "F2: phone provided while phone=off still succeeds");
  ok((await call("V3", "list", {})).registrations[0].golfers[0].phone === null, "F2: phone-off value is dropped, never stored");

  // ===== F3: public gate requires enabled + current signup secret =====
  const sG = await openEvent("G1", {});
  ok((await call("G1", "create", { idemKey: "g", mgmtSecret: "m", golfers: [golfer("Ok", "o@x.com")], signupSecret: sG })).ok, "F3: valid public signup succeeds");
  ok((await call("G1", "create", { idemKey: "g2", mgmtSecret: "m2", golfers: [golfer("NoSecret")] })).error === "rotated", "F3: a public create with no signup secret is refused");
  await call("G1", "signup.disable");
  ok((await call("G1", "create", { idemKey: "g3", mgmtSecret: "m3", golfers: [golfer("Closed")], signupSecret: sG })).error === "closed", "F3: create refused when registration disabled");

  // authorized-then-rotated interleaving
  const sR1 = await openEvent("G2", {});
  const sR2 = (await call("G2", "signup.rotate")).secret; // rotate; old secret now stale
  ok((await call("G2", "create", { idemKey: "r", mgmtSecret: "m", golfers: [golfer("Stale")], signupSecret: sR1 })).error === "rotated", "F3: a stale (pre-rotation) signup secret is refused IN-TXN");
  ok((await call("G2", "create", { idemKey: "r2", mgmtSecret: "m2", golfers: [golfer("Fresh")], signupSecret: sR2 })).ok, "F3: the current signup secret works");

  // recovery survives closure (management of an already-committed submission)
  const sC2 = await openEvent("G3", {});
  const c3 = await call("G3", "create", { idemKey: "keep", mgmtSecret: "mk", golfers: [golfer("Committed")], signupSecret: sC2 });
  await call("G3", "signup.disable"); // close NEW signups
  const rec = await call("G3", "create", { idemKey: "keep", mgmtSecret: "mk", golfers: [golfer("Committed")], signupSecret: sC2 });
  ok(rec.ok && rec.replay && rec.regId === c3.regId, "F3: recovery of an already-committed registration still works after closure");

  // deadline
  const T = 1_700_000_000_000;
  const sD = await openEvent("G4", { deadline: T });
  ok((await call("G4", "create", { idemKey: "d1", mgmtSecret: "m", golfers: [golfer("InTime")], signupSecret: sD, now: T - 1000 })).ok, "F3: signup before the deadline succeeds");
  ok((await call("G4", "create", { idemKey: "d2", mgmtSecret: "m2", golfers: [golfer("TooLate")], signupSecret: sD, now: T + 1000 })).error === "deadline", "F3: signup after the deadline is refused");

  // purge cannot be bypassed by a stale retry
  const sPp = await openEvent("G5", {});
  const pc = await call("G5", "create", { idemKey: "purge", mgmtSecret: "mp", golfers: [golfer("Gone")], signupSecret: sPp, now: T });
  await call("G5", "purgeAll");
  ok(!(await call("G5", "recover", { mgmtSecret: "mp" })).ok, "F1: a PURGED registration cannot be recovered by its management secret");
  const resurrect = await call("G5", "create", { idemKey: "purge", mgmtSecret: "mp", golfers: [golfer("Gone")], signupSecret: sPp, now: T + 1 });
  ok(resurrect.error === "closed", "F3: a stale retry after purgeAll cannot resurrect the deleted registration");
  ok((await call("G5", "counts")).total === 0, "F3: purge left no registration rows");
  // recover finds a LIVE registration by its secret alone
  const recEv = await openEvent("REC", {});
  const recReg = await call("REC", "create", { idemKey: "rk", mgmtSecret: "recsecret", golfers: [golfer("Finder")], signupSecret: recEv });
  const recHit = await call("REC", "recover", { mgmtSecret: "recsecret" });
  ok(recHit.ok && recHit.regId === recReg.regId && recHit.registration.golfers[0].name === "Finder", "F1: recover locates a live registration by the management secret alone");

  // ===== F3 + idempotency expiry: expired key must not duplicate a recovery =====
  const sE = await openEvent("E1", {});
  const e1 = await call("E1", "create", { idemKey: "exp", mgmtSecret: "msame", golfers: [golfer("Exp", "e@x.com")], signupSecret: sE, now: T });
  const e2 = await call("E1", "create", { idemKey: "exp", mgmtSecret: "msame", golfers: [golfer("Exp", "e@x.com")], signupSecret: sE, now: T + 49 * 3600 * 1000 });
  ok(e2.ok && e2.replay && e2.regId === e1.regId, "F3: after idem TTL, SAME management secret recovers the record (no duplicate)");
  ok((await call("E1", "counts")).registered === 1, "F3: expired-key recovery did not create a duplicate");
  const e3 = await call("E1", "create", { idemKey: "new", mgmtSecret: "mdifferent", golfers: [golfer("Truly New", "tn@x.com")], signupSecret: sE, now: T + 50 * 3600 * 1000 });
  ok(e3.ok && !e3.replay && e3.regId !== e1.regId, "F3: a genuinely new submission (new key + new secret) creates a new record");

  // idem conflicts
  const sX = await openEvent("X1", {});
  const x1 = await call("X1", "create", { idemKey: "k", mgmtSecret: "s", golfers: [golfer("A", "a@x.com")], signupSecret: sX });
  ok((await call("X1", "create", { idemKey: "k", mgmtSecret: "s", golfers: [golfer("DIFFERENT", "a@x.com")], signupSecret: sX })).error === "idem_conflict", "F3: same key + different payload is a conflict");
  ok((await call("X1", "create", { idemKey: "k", mgmtSecret: "WRONG", golfers: [golfer("A", "a@x.com")], signupSecret: sX })).error === "idem_conflict", "F3: same key + different secret is a conflict (idemKey alone discloses nothing)");
  ok(x1.replay === false, "F3: original create was not a replay");

  // ===== F1: capacity accounting — registered vs waitlisted vs cancelled =====
  const sW = await openEvent("W1", { capacity: 4, waitlist: true });
  await call("W1", "create", { idemKey: "r1", mgmtSecret: "m1", golfers: [golfer("A"), golfer("B")], signupSecret: sW });
  await call("W1", "create", { idemKey: "r2", mgmtSecret: "m2", golfers: [golfer("C"), golfer("D")], signupSecret: sW }); // now 4/4
  const wl = await call("W1", "create", { idemKey: "r3", mgmtSecret: "m3", golfers: [golfer("E")], signupSecret: sW });
  ok(wl.status === "waitlisted", "F1: a golfer beyond capacity is waitlisted");
  let cnt = await call("W1", "counts");
  ok(cnt.registered === 4 && cnt.waitlisted === 1 && cnt.cancelled === 0, "F1: counts separate registered(4) / waitlisted(1)");
  // waitlisted does NOT consume capacity: another over-full signup still waitlists (doesn't error), and a
  // promotion is blocked while full
  const wl2 = await call("W1", "create", { idemKey: "r4", mgmtSecret: "m4", golfers: [golfer("F")], signupSecret: sW });
  ok(wl2.status === "waitlisted", "F1: still waitlists while full (waitlisted golfers never occupy capacity)");
  ok((await call("W1", "promote", { regId: wl.regId })).error === "capacity", "F1: cannot promote while occupied capacity is full");

  // cancel frees spots, then promote (FIFO)
  const regs = (await call("W1", "list", {})).registrations;
  const firstReg = regs.find((r) => r.status === "registered");
  ok((await call("W1", "cancel", { regId: firstReg.id })).changed, "F1: cancel a registered 2-golfer registration");
  cnt = await call("W1", "counts");
  ok(cnt.registered === 2 && cnt.cancelled === 2, "F1: cancelled golfers counted separately, freeing occupied capacity");
  // FIFO: wl (older) must go before wl2 (newer) without override
  ok((await call("W1", "promote", { regId: wl2.regId })).error === "fifo", "F1: promoting a newer waitlisted entry before an older one requires override");
  ok((await call("W1", "promote", { regId: wl.regId })).ok, "F1: the oldest waitlisted entry promotes (FIFO)");
  ok((await call("W1", "promote", { regId: wl2.regId })).ok, "F1: then the next waitlisted entry promotes");
  cnt = await call("W1", "counts");
  ok(cnt.registered === 4 && cnt.waitlisted === 0, "F1: promotions fill exactly to capacity, never beyond");

  // explicit override skips FIFO head
  const sO = await openEvent("W2", { capacity: 2, waitlist: true });
  await call("W2", "create", { idemKey: "s", mgmtSecret: "m", golfers: [golfer("Seed"), golfer("Seed2")], signupSecret: sO }); // 2/2
  const o1 = await call("W2", "create", { idemKey: "o1", mgmtSecret: "m1", golfers: [golfer("W1")], signupSecret: sO, now: 1 });
  const o2 = await call("W2", "create", { idemKey: "o2", mgmtSecret: "m2", golfers: [golfer("W2")], signupSecret: sO, now: 2 });
  await call("W2", "cancel", { regId: (await call("W2", "list", {})).registrations.find((r) => r.status === "registered").id });
  ok((await call("W2", "promote", { regId: o2.regId, override: true })).ok, "F1: explicit override promotes a later entry past the FIFO head");

  // ===== F1: concurrent staff + public submissions for the final spot =====
  const sR = await openEvent("R1", { capacity: 3, waitlist: false });
  await call("R1", "create", { idemKey: "seed", mgmtSecret: "m", golfers: [golfer("S1"), golfer("S2")], signupSecret: sR }); // 2/3
  const [pub, staff] = await Promise.all([
    call("R1", "create", { idemKey: "pub", mgmtSecret: "mp", golfers: [golfer("Pub")], signupSecret: sR }),
    call("R1", "create", { idemKey: "stf", mgmtSecret: "ms", golfers: [golfer("Walkin")], isStaff: true }),
  ]);
  const wins = [pub, staff].filter((r) => r.ok && r.status === "registered").length;
  const caps = [pub, staff].filter((r) => !r.ok && r.error === "capacity").length;
  ok(wins === 1 && caps === 1, "F1: concurrent staff+public final-spot — exactly one registers, one gets capacity");
  ok((await call("R1", "counts")).registered === 3, "F1: capacity never exceeded under the concurrent race");

  // ===== F4: claim primitive hardening =====
  const sK = await openEvent("K1", {});
  const rk = await call("K1", "create", { idemKey: "c", mgmtSecret: "m", golfers: [golfer("Claimer")], signupSecret: sK });
  const gid = rk.golferIds[0];
  ok((await call("K1", "claim.issue", { golferId: gid, pid: null })).error === "no_pid", "F4: issueClaim requires a non-null pid");
  const issued = await call("K1", "claim.issue", { golferId: gid, pid: "P1" });
  ok(issued.ok && issued.secret.length >= 20, "F4: issueClaim for a registered golfer returns a secret");
  // one-to-one pid
  const rk2 = await call("K1", "create", { idemKey: "c2", mgmtSecret: "m2", golfers: [golfer("Other")], signupSecret: sK });
  ok((await call("K1", "claim.issue", { golferId: rk2.golferIds[0], pid: "P1" })).error === "pid_taken", "F4: a pid already assigned to another golfer cannot be reused");
  // redeem: wrong secret; CLIENT-BOUND single-use recovery (A.2d/F1). A claim secret alone is not a bearer
  // credential: the first redemption BINDS the claiming device's recovery secret; only that device recovers,
  // and a different device presenting a copied QR (different recovery secret) is refused `already_claimed`.
  const recA = "dev-recovery-aaaaaaaaaaaaaaaaaaaa";
  const recB = "dev-recovery-bbbbbbbbbbbbbbbbbbbb";
  ok(!(await call("K1", "claim.redeem", { golferId: gid, secret: "nope", recovery: recA })).ok, "F4: wrong claim secret rejected");
  ok((await call("K1", "claim.redeem", { golferId: gid, secret: issued.secret, recovery: "short" })).reason === "no_recovery", "F1: a redemption with no device recovery secret is rejected");
  // concurrent first redemption from two devices → exactly one binds, the other is refused (no second slot)
  const [rA, rB] = await Promise.all([
    call("K1", "claim.redeem", { golferId: gid, secret: issued.secret, recovery: recA }),
    call("K1", "claim.redeem", { golferId: gid, secret: issued.secret, recovery: recB }),
  ]);
  const winners = [rA, rB].filter((r) => r.ok && r.firstUse === true);
  const losers = [rA, rB].filter((r) => !r.ok && r.reason === "already_claimed");
  ok(winners.length === 1 && losers.length === 1 && winners[0].pid === "P1", "F1: concurrent first redemption — exactly one device binds, the other is refused as already_claimed");
  const boundRec = winners[0] === rA ? recA : recB;
  const otherRec = boundRec === recA ? recB : recA;
  // the BOUND device recovers the same pid (reload / lost response / interrupted issuance) — firstUse:false
  const rRecover = await call("K1", "claim.redeem", { golferId: gid, secret: issued.secret, recovery: boundRec });
  ok(rRecover.ok && rRecover.pid === "P1" && rRecover.firstUse === false, "F1: the bound device recovers the same pid (legitimate recovery), firstUse:false");
  // a DIFFERENT device replaying the SAME valid claim QR is refused — no bearer replay, no sk disclosed
  ok((await call("K1", "claim.redeem", { golferId: gid, secret: issued.secret, recovery: otherRec })).reason === "already_claimed", "F1: a copied QR on another device cannot retrieve the credential (replay refused)");
  // reissue clears the binding + bumps the generation (old card stops working); a fresh device may bind
  const re = await call("K1", "claim.reissue", { golferId: gid });
  ok(re.ok && re.secret !== issued.secret && re.gen === issued.gen + 1, "F1: reissue mints a new pass secret and bumps the generation");
  ok((await call("K1", "claim.redeem", { golferId: gid, secret: issued.secret, recovery: boundRec })).reason === "bad_secret", "F1: the old pass secret no longer redeems after reissue");
  const rRebind = await call("K1", "claim.redeem", { golferId: gid, secret: re.secret, recovery: otherRec });
  ok(rRebind.ok && rRebind.pid === "P1" && rRebind.firstUse === true, "F1: after reissue a fresh device binds the new pass to the same pid");
  // R2-F5 — a re-assign (issueClaim) AFTER a reissue must NOT revert the generation or restore the old
  // secret: it keeps the current (reissued) generation, so the newer reissue is never undone.
  const reassignAfter = await call("K1", "claim.issue", { golferId: gid, pid: "P1" });
  ok(reassignAfter.ok && reassignAfter.gen === re.gen, "R2-F5: a re-assign keeps the reissued generation (never reverts to an older claim)");
  ok((await call("K1", "claim.info", { golferId: gid })).gen === re.gen, "R2-F5: the stored generation remains the reissued one after a re-assign");
  // cross-golfer scope
  const issued2 = await call("K1", "claim.issue", { golferId: rk2.golferIds[0], pid: "P2" });
  ok(!(await call("K1", "claim.redeem", { golferId: rk2.golferIds[0], secret: issued.secret, recovery: recA })).ok, "F4: golfer A's secret cannot redeem golfer B's slot");
  // waitlisted golfer is not eligible
  const sKw = await openEvent("K2", { capacity: 1, waitlist: true });
  await call("K2", "create", { idemKey: "f", mgmtSecret: "mf", golfers: [golfer("Full")], signupSecret: sKw });
  const wlReg = await call("K2", "create", { idemKey: "w", mgmtSecret: "mw", golfers: [golfer("Wait")], signupSecret: sKw });
  ok((await call("K2", "claim.issue", { golferId: wlReg.golferIds[0], pid: "PX" })).error === "not_eligible", "F4: a waitlisted golfer cannot be issued a claim");
  // cancelled registration: claim revoked on cancel, and reissue blocked
  await call("K1", "cancel", { regId: rk2.regId });
  ok((await call("K1", "claim.redeem", { golferId: rk2.golferIds[0], secret: issued2.secret, recovery: recA })).reason === "revoked", "F4: cancelling a registration revokes its golfers' claims");
  ok((await call("K1", "claim.issue", { golferId: rk2.golferIds[0], pid: "P2" })).error === "not_eligible", "F4: a cancelled registration's golfer cannot be re-issued a claim (no resurrection)");

  // ===== A.2d review F3: strict FIFO, no-queue-bypass, promoteNext no-skip, audit =====
  const sF = await openEvent("FIFO", { capacity: 2, waitlist: true });
  await call("FIFO", "create", { idemKey: "a", mgmtSecret: "ma", golfers: [golfer("A1"), golfer("A2")], signupSecret: sF }); // 2/2
  const fw1 = await call("FIFO", "create", { idemKey: "w1", mgmtSecret: "mw1", golfers: [golfer("W1")], signupSecret: sF, now: 1 }); // waitlist head
  // no-queue-bypass: cancel a registered golfer frees a spot, but a NEW signup must NOT jump the queue
  const fifoRegs = (await call("FIFO", "list", {})).registrations;
  await call("FIFO", "cancel", { regId: fifoRegs.find((r) => r.status === "registered").id });
  const jumper = await call("FIFO", "create", { idemKey: "j", mgmtSecret: "mj", golfers: [golfer("Jumper")], signupSecret: sF, now: 2 });
  ok(jumper.status === "waitlisted", "F3: a new signup cannot take a freed spot ahead of the waitlist (no bypass)");
  // strict FIFO: the newer waitlisted entry can't be promoted before the head without override
  ok((await call("FIFO", "promote", { regId: jumper.regId })).error === "fifo", "F3: promoting a later entry before the head needs override");
  const ov = await call("FIFO", "promote", { regId: jumper.regId, override: true, actor: "staff1" });
  ok(ov.ok && ov.overridden, "F3: explicit override promotes a later entry");
  ok((await call("FIFO", "audit", {})).rows.some((r) => r.action === "promote_override" && r.actor === "staff1" && r.reg_id === jumper.regId), "F3: override is audited (action+actor+reg)");
  // promoteNext no-skip: head (W1, still waitlisted) now fits the remaining spot → promoted; it is NOT skipped
  const pn = await call("FIFO", "promoteNext", {});
  ok(pn.promoted === fw1.regId, "F3: promoteNext fills the FIFO head, never skipping it");
  // promoteNext blocked when head can't fit
  const sB = await openEvent("BLK", { capacity: 1, waitlist: true });
  await call("BLK", "create", { idemKey: "s", mgmtSecret: "m", golfers: [golfer("Seed")], signupSecret: sB }); // 1/1
  const bigHead = await call("BLK", "create", { idemKey: "bh", mgmtSecret: "mbh", kind: "team", teamName: "Big", golfers: [golfer("B1"), golfer("B2")], signupSecret: sB, now: 1 }); // waitlist head needs 2
  await call("BLK", "create", { idemKey: "sm", mgmtSecret: "msm", golfers: [golfer("Small")], signupSecret: sB, now: 2 }); // waitlist, needs 1
  await call("BLK", "cancel", { regId: (await call("BLK", "list", {})).registrations.find((r) => r.status === "registered").id }); // free 1 spot
  const pnb = await call("BLK", "promoteNext", {});
  ok(pnb.promoted === null && pnb.blocked === bigHead.regId, "F3: promoteNext does NOT skip a non-fitting head to a smaller later entry");

  // ===== A.2d review F6: deterministic derivation + redisplay without rotation =====
  const admin = "test-admin-key-123";
  const r1 = await call("D1", "signup.rotate", { adminKey: admin, orgId: "o_1", code: "CODE1" });
  ok(r1.deterministic && r1.secret, "F6: rotate with an env key derives deterministically");
  const d1 = await call("D1", "signup.derive", { adminKey: admin, orgId: "o_1", code: "CODE1" });
  ok(d1.ok && d1.secret === r1.secret, "F6: the current link can be REDISPLAYED without rotation (same secret)");
  const r2 = await call("D1", "signup.rotate", { adminKey: admin, orgId: "o_1", code: "CODE1" });
  ok(r2.secret !== r1.secret && r2.nonce === r1.nonce + 1, "F6: rotation yields a NEW secret + bumped generation");
  ok((await call("D1", "signup.derive", { adminKey: admin, orgId: "o_1", code: "CODE1" })).secret === r2.secret, "F6: redisplay now returns the rotated secret");
  await call("D1", "signup.disable");
  ok((await call("D1", "signup.derive", { adminKey: admin, orgId: "o_1", code: "CODE1" })).enabled === false, "F6: redisplay returns nothing once signup is disabled");

  // ===== rotation + pagination + purge + coexistence (retained) =====
  const sRot = await openEvent("RO", {});
  ok((await call("RO", "signup.verify", { secret: sRot })).ok, "signup secret verifies");
  const sRot2 = (await call("RO", "signup.rotate")).secret;
  ok((await call("RO", "signup.verify", { secret: sRot2 })).ok && !(await call("RO", "signup.verify", { secret: sRot })).ok, "rotation invalidates only the old signup secret");
  await call("RO", "signup.disable");
  ok(!(await call("RO", "signup.verify", { secret: sRot2 })).ok, "signup verify fails closed when disabled");

  const sPg = await openEvent("PG", {});
  for (let i = 0; i < 7; i++) await call("PG", "create", { idemKey: "p" + i, mgmtSecret: "m" + i, golfers: [golfer("G" + i)], signupSecret: sPg, now: T + i });
  const p1 = await call("PG", "list", { limit: 3, offset: 0 });
  const p2 = await call("PG", "list", { limit: 3, offset: 3 });
  ok(p1.registrations.length === 3 && p1.total === 7 && p2.registrations.length === 3 && p2.registrations[0].id !== p1.registrations[0].id, "offset pagination reports total and continues to the next page");

  const sPc = await openEvent("PC", {});
  await call("PC", "create", { idemKey: "pc", mgmtSecret: "m", golfers: [golfer("Keep", "k@x.com")], signupSecret: sPc });
  ok((await call("PC", "purgeContact")).n === 1, "purgeContact reports purged count");
  const gp = (await call("PC", "list", {})).registrations[0].golfers[0];
  ok(gp.name === "Keep" && gp.email === null, "contact purge removes email but KEEPS name/history");
  // contact gating: includeContact=false drops PII from the roster read
  const sGate = await openEvent("GATE", { collectEmail: "optional" });
  await call("GATE", "create", { idemKey: "g", mgmtSecret: "m", golfers: [golfer("Hidden", "h@x.com")], signupSecret: sGate });
  ok((await call("GATE", "list", { includeContact: false })).registrations[0].golfers[0].email === null, "A.2c: a view-only roster read excludes contact PII");
  ok((await call("GATE", "list", { includeContact: true })).registrations[0].golfers[0].email === "h@x.com", "A.2c: a viewContact roster read includes PII");

  // ===== A.2c: search, corrections, delete, no-oversell, checkin, export =====
  const sMg = await openEvent("MG", { mode: "both", teamSize: 4, capacity: 3, waitlist: true });
  const t1 = await call("MG", "create", { idemKey: "t1", mgmtSecret: "m1", kind: "team", teamName: "Falcons", golfers: [golfer("Amy"), golfer("Ben")], signupSecret: sMg });
  await call("MG", "create", { idemKey: "t2", mgmtSecret: "m2", kind: "individual", golfers: [golfer("Zoe")], signupSecret: sMg });
  ok((await call("MG", "list", { search: "falcon" })).total === 1, "A.2c: search matches a team name"); ok((await call("MG", "list", { search: "a team name that is a good deal longer than fifty characters" })).total === 0, "A.2c: a long search finds nothing, and does not fail");
  ok((await call("MG", "list", { search: "zoe" })).total === 1, "A.2c: search matches a golfer name");
  ok((await call("MG", "list", { status: "registered" })).total === 2, "A.2c: status filter");
  // corrections (occupied = 3 of 3 now: Amy, Ben, Zoe)
  ok((await call("MG", "updateGolfer", { golferId: t1.golferIds[0], patch: { name: "Amy R." } })).ok, "A.2c: updateGolfer");
  ok((await call("MG", "updateTeam", { regId: t1.regId, teamName: "Falcons FC" })).ok, "A.2c: updateTeamName");
  // add a 3rd golfer to the team — capacity 3 is full → refused (no silent oversell)
  ok((await call("MG", "addGolfer", { regId: t1.regId, name: "Cara" })).error === "capacity", "A.2c: adding a golfer over capacity is refused (no silent oversell)");
  // staff walk-in while full → waitlisted (never silently oversold)
  const over = await call("MG", "create", { idemKey: "sx", mgmtSecret: "ms", isStaff: true, golfers: [golfer("Walkin")] });
  ok(over.status === "waitlisted", "A.2c: a staff walk-in over capacity is waitlisted, never silently oversold");
  // raise capacity explicitly, then the add succeeds
  await call("MG", "config.set", { patch: { capacity: 4 } });
  ok((await call("MG", "addGolfer", { regId: t1.regId, name: "Cara" })).ok, "A.2c: after an explicit capacity increase, the add succeeds");
  // remove the just-added golfer (not the last)
  const falcons = (await call("MG", "list", { search: "falcons" })).registrations[0];
  ok(falcons.golfers.length === 3 && (await call("MG", "removeGolfer", { golferId: falcons.golfers[2].id })).ok, "A.2c: removeGolfer");
  ok((await call("MG", "removeGolfer", { golferId: (await call("MG", "list", { search: "zoe" })).registrations[0].golfers[0].id })).error === "last_golfer", "A.2c: cannot remove the last golfer of a registration");
  // check-in
  ok((await call("MG", "checkin", { golferId: t1.golferIds[0], checkedIn: true })).ok, "A.2c: check-in a registered golfer");
  ok((await call("MG", "counts")).checkedIn === 1, "A.2c: counts report checked-in golfers");
  // safe deletion removes everything for that reg
  const zoeReg = (await call("MG", "list", { search: "zoe" })).registrations[0];
  ok((await call("MG", "deleteReg", { regId: zoeReg.id })).ok, "A.2c: deleteRegistration returns ok");
  ok((await call("MG", "list", { search: "zoe" })).total === 0, "A.2c: safe deletion removes the registration");
  // export CSV with injection-safe cells
  const sInj = await openEvent("INJ", {});
  await call("INJ", "create", { idemKey: "i", mgmtSecret: "m", golfers: [golfer("=cmd()", "a@x.com")], signupSecret: sInj });
  const csv = (await call("INJ", "exportRows", { includeContact: true })).csv;
  ok(csv.includes('"\'=cmd()"'), "A.2c: CSV export neutralizes a formula-injection name");
  ok((await call("INJ", "exportRows", { includeContact: false })).csv.indexOf("a@x.com") === -1, "A.2c: a no-contact export omits email");

  const sCo = await openEvent("CO", {});
  await call("CO", "create", { idemKey: "co", mgmtSecret: "m", golfers: [golfer("Co1"), golfer("Co2")], signupSecret: sCo });
  await call("CO", "kv.set", { state: { players: [{ id: "P", name: "P" }], scores: {} } });
  const co = await call("CO", "kv.get");
  ok(co.state && co.state.players.length === 1 && co.golfers === 2, "SQL registration rows and KV `state` coexist in one SQLite-backed DO");

  console.log(`\nA.2a engine (F1-F4): ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
