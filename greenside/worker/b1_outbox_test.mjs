// Package B B-1 — CLIENT durable outbox (real src/lib/outbox.ts, transaction backend). Exercises the
// hardened contract: commit-on-transaction persistence, storage-failure surfacing, ATOMIC seq allocation
// (serialized transactions — no cross-tab collision), identity-scoped pending/conflicts (no wildcard),
// terminal conflict retention (never a silent drop), and overhead.
//
// Build + run from greenside/:
//   npx esbuild src/lib/outbox.ts --bundle --format=esm --outfile=outbox_bundle.mjs
//   node worker/b1_outbox_test.mjs
import * as OB from "../outbox_bundle.mjs";

let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// A transaction backend that SERIALIZES transactions (like an IndexedDB object store) and resolves on
// commit. `fail` forces a commit failure (quota/abort) so enqueue surfaces it. `durable` is configurable.
function mkBackend(durable = true) {
  const m = new Map(); let failNext = false; let chain = Promise.resolve();
  const be = {
    durable,
    __fail: (v) => { failNext = v; },
    tx(_mode, fn) {
      // Serialize: each transaction runs after the previous completes (atomic allocation across callers).
      const run = chain.then(async () => {
        const snap = new Map(m);
        const kv = {
          get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null),
          getAll: async () => [...m.entries()].map(([key, val]) => ({ key, val: JSON.parse(JSON.stringify(val)) })),
          put: (k, v) => m.set(k, JSON.parse(JSON.stringify(v))),
          del: (k) => m.delete(k),
        };
        try { const r = await fn(kv); if (failNext) { m.clear(); for (const [k, v] of snap) m.set(k, v); throw new Error("quota"); } return r; }
        catch (e) { m.clear(); for (const [k, v] of snap) m.set(k, v); throw e; }
      });
      chain = run.catch(() => {});
      return run;
    },
  };
  return be;
}

async function run() {
  console.log("Package B B-1 — client durable outbox (hardened)");
  const be = mkBackend(true); OB.__setBackend(be);
  const CODE = "RND1", ENV = "prod", DEV = "devA", AUTH = "acct1:p1";

  // 1. enqueueOp persists atomically on commit; a first edit gets seq 1 with the passed basis.
  const o1 = await OB.enqueueOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 1, value: 4, basis: 0 });
  ok(o1.seq === 1 && o1.basis === 0, "1: first op gets seq 1 and the supplied basis");
  ok((await OB.pending(CODE, AUTH)).some((e) => e.opId === o1.opId), "1: the op is durably queued (committed)");

  // 2. A storage COMMIT failure throws (surfaced), and nothing is persisted.
  be.__fail(true);
  let threw = false;
  try { await OB.enqueueOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 2, value: 5, basis: 0 }); } catch { threw = true; }
  be.__fail(false);
  ok(threw, "2: a storage commit failure THROWS (never a silent false-save)");
  ok(!(await OB.pending(CODE, AUTH)).some((e) => e.hole === 2), "2: the failed op was not persisted");

  // 3. durable() reflects the backend.
  ok(OB.durable() === true, "3: a durable backend reports durable=true");
  OB.__setBackend(mkBackend(false)); ok(OB.durable() === false, "3: the in-memory fallback reports durable=false");
  OB.__setBackend(be);

  // 4. ATOMIC monotonic seq across CONCURRENT callers (two tabs). Fire several enqueues without awaiting
  //    between them; serialized transactions must allocate strictly increasing, unique sequences.
  const burst = await Promise.all([3, 4, 5, 6].map((v, i) => OB.enqueueOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p9", hole: 7, value: v, basis: 0 })));
  const seqs = burst.map((e) => e.seq).sort((a, b) => a - b);
  ok(JSON.stringify(seqs) === JSON.stringify([1, 2, 3, 4]), "4: concurrent enqueues allocate unique, monotonic sequences (atomic — no cross-tab collision)");
  ok(new Set(burst.map((e) => e.opId)).size === 4, "4: every concurrent op has a distinct opId");

  // 5. markAcked drops; markConflict KEEPS a terminal conflict with the server value (never a silent drop).
  await OB.markAcked(o1.opId);
  ok(!(await OB.pending(CODE, AUTH)).some((e) => e.opId === o1.opId), "5: an acked op is dropped");
  const o2 = await OB.enqueueOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 3, value: 6, basis: 2 });
  await OB.markConflict(o2.opId, 9, 8);
  ok(!(await OB.pending(CODE, AUTH)).some((e) => e.opId === o2.opId), "5: a conflicted op stops being replayed");
  const cf = await OB.conflicts(CODE, AUTH);
  ok(cf.some((e) => e.opId === o2.opId && e.serverRev === 9 && e.serverValue === 8), "5: the conflict retains the server rev AND value for recovery");

  // 6. Identity scoping — no wildcard. An op under a different authId is never returned for this one.
  const other = await OB.enqueueOp({ code: CODE, env: ENV, scorer: "devB", authId: "acct2:p9", kind: "score", player: "p9", hole: 4, value: 3, basis: 0 });
  ok(!(await OB.pending(CODE, AUTH)).some((e) => e.opId === other.opId), "6: pending is scoped to the identity (other account excluded)");
  ok((await OB.pending(CODE, "")).length === 0, "6: an EMPTY authId returns nothing (no wildcard leak)");
  ok((await OB.conflicts(CODE, "")).length === 0, "6: conflicts with an empty authId returns nothing");
  ok((await OB.pending(CODE, "acct2:p9")).some((e) => e.opId === other.opId), "6: the other identity still sees its own op (not lost)");

  // 7. resolveConflict drops the losing op (golfer accepted the server value).
  await OB.resolveConflict(o2.opId);
  ok(!(await OB.conflicts(CODE, AUTH)).some((e) => e.opId === o2.opId), "7: resolving a conflict drops it");

  // 8. Overhead.
  const sample = JSON.stringify({ type: "op", op: other });
  ok(sample.length < 700, `8: op payload small (${sample.length} B) — negligible overhead`);

  // 9. D01 — "Keep mine" conflict recovery is DURABLE: the replacement edit must be persisted BEFORE the
  // original conflict record is dropped, so a storage failure mid-recovery never loses the golfer's value.
  // This mirrors useRound.keepMine's ordering (enqueueOp replacement -> resolveConflict original).
  {
    const be = mkBackend(true); OB.__setBackend(be);
    const CODE2 = "DUR1", A2 = "acctX:p1";
    const orig = await OB.enqueueOp({ code: CODE2, env: ENV, scorer: DEV, authId: A2, kind: "score", player: "p1", hole: 5, value: 4, basis: 1 });
    await OB.markConflict(orig.opId, 2, 7);                       // server says 7 at rev 2; golfer wants to keep 4
    ok((await OB.conflicts(CODE2, A2)).some((e) => e.opId === orig.opId), "9: original conflict is recoverable before recovery");

    // keepMine, FAILURE path: the replacement enqueue fails. Because resolveConflict runs ONLY after a
    // successful enqueue, the original conflict record must SURVIVE (nothing lost).
    const keepMine = async (entry) => {
      const replacement = await OB.enqueueOp({ code: CODE2, env: ENV, scorer: DEV, authId: A2, kind: entry.kind, player: entry.player, hole: entry.hole, value: entry.value, basis: 2 });
      await OB.resolveConflict(entry.opId);                       // only reached if the line above resolved
      return replacement;
    };
    be.__fail(true);
    let failed = false;
    try { await keepMine({ opId: orig.opId, kind: "score", player: "p1", hole: 5, value: 4 }); } catch { failed = true; }
    be.__fail(false);                                            // the injected failure is one storage attempt; reads below are real
    ok(failed, "9: keepMine surfaces the storage failure (never a silent success)");
    ok((await OB.conflicts(CODE2, A2)).some((e) => e.opId === orig.opId), "9: on failure the ORIGINAL conflict is still recoverable (not dropped before durable replacement)");
    ok(!(await OB.pending(CODE2, A2)).some((e) => e.hole === 5 && e.basis === 2), "9: no half-written replacement is left pending");

    // SUCCESS path: storage recovers; keepMine persists the replacement and only then drops the original.
    be.__fail(false);
    const repl = await keepMine({ opId: orig.opId, kind: "score", player: "p1", hole: 5, value: 4 });
    ok(!(await OB.conflicts(CODE2, A2)).some((e) => e.opId === orig.opId), "9: after a durable replacement, the original conflict is cleared");
    ok((await OB.pending(CODE2, A2)).some((e) => e.opId === repl.opId && e.value === 4 && e.basis === 2), "9: the replacement edit is durably queued with the golfer's value at the current rev");
  }

  // 10. Obligation 3 — a TERMINAL rejection is kept (never silently dropped), stops being replayed (not
  // pending), is surfaced for discard, and never masquerades as a pending/"saving" op.
  {
    OB.__setBackend(mkBackend(true));
    const C3 = "REJ1", A3 = "acctZ:p1";
    const r = await OB.enqueueOp({ code: C3, env: ENV, scorer: DEV, authId: A3, kind: "score", player: "p1", hole: 9, value: 4, basis: 0 });
    ok((await OB.pending(C3, A3)).some((e) => e.opId === r.opId), "10: a fresh op is pending");
    await OB.markRejected(r.opId, "forbidden");
    ok(!(await OB.pending(C3, A3)).some((e) => e.opId === r.opId), "10: a rejected op stops being replayed (not pending)");
    const rej = await OB.rejections(C3, A3);
    ok(rej.some((e) => e.opId === r.opId && e.rejected === "forbidden"), "10: the rejection is retained with its reason for the recovery UI");
    await OB.discardRejected(r.opId);
    ok(!(await OB.rejections(C3, A3)).some((e) => e.opId === r.opId), "10: discarding a rejection clears it");
  }

  // 12. One phone is one author to the round: a new change is numbered above every change it still holds for that cell,
  //     whatever seat or sign-in those were made under, so an older one sent later can never win.
  {
    OB.__setBackend(mkBackend()); const base = { code: "SEATS", env: "prod", scorer: "d", player: "p1", basis: 0, kind: "score", hole: 1 };
    for (const v of [4, 5, 6]) await OB.enqueueOp({ ...base, authId: "guest:", value: v });
    const newer = await OB.enqueueOp({ ...base, authId: "guest:p2", value: 3 }), hole2 = await OB.enqueueOp({ ...base, authId: "guest:p2", hole: 2, value: 3 }), acct = await OB.enqueueOp({ ...base, authId: "acctA:p1", value: 7 });
    ok(newer.seq === 4 && acct.seq === 5 && hole2.seq === 1, `12: newer changes are numbered above the held ones, per hole (${newer.seq}, ${acct.seq}, ${hole2.seq})`);
    const pick = { code: "SEATS", env: "prod", scorer: "d", hole: 1, key: "w:1", basis: 0 }; await OB.enqueuePick({ ...pick, authId: "guest:", value: "a" }); ok((await OB.enqueuePick({ ...pick, authId: "guest:p2", value: "b" })).seq === 2, "12: side-game picks the same way");
  }

  // 13. Changes queued by an earlier build carry their own seat's number, which cannot be compared with another seat's.
  {
    const be = mkBackend(); OB.__setBackend(be); const base = { code: "OLDQ", env: "prod", scorer: "d", player: "p1", basis: 0, kind: "score", hole: 1 };
    for (const v of [4, 5, 6]) await OB.enqueueOp({ ...base, authId: "guest:", value: v }); await OB.enqueueOp({ ...base, authId: "guest:", hole: 2, value: 7 }); await OB.enqueueOp({ ...base, authId: "guest:p2", value: 3 });
    // per hole: two holes entered in the same millisecond have no order between them
    const by = (l) => [1, 2].map((h) => l.filter((e) => e.hole === h).map((e) => `${e.value}#${e.seq}`).join()).join(" | ");
    ok(by(await OB.toSend("OLDQ", "guest:")) === "4#1,5#2,6#3 | 7#1", "13: this build's changes go in order, as numbered");
    await be.tx("readwrite", async (s) => { for (const r of await s.getAll()) if (r.key.startsWith("op:") && r.val.authId === "guest:") { delete r.val.across; s.put(r.key, r.val); } });
    ok(by(await OB.toSend("OLDQ", "guest:")) === "6#0,5#0,4#0 | 7#1", `13: an earlier build's: lowest number where another seat wrote the cell, unchanged elsewhere (${by(await OB.toSend("OLDQ", "guest:"))})`);
    // putts are checked against the score they belong to, so that hole's score still goes first
    const st = { ...base, authId: "guest:", hole: 1, kind: "stat", key: "putts", value: 4 }; await OB.enqueueOp(st);
    await be.tx("readwrite", async (s) => { for (const r of await s.getAll()) if (r.key.startsWith("op:") && r.val.kind === "stat") { delete r.val.across; r.val.savedAt += 1000; s.put(r.key, r.val); } });
    const sent = await OB.toSend("OLDQ", "guest:"); ok(sent.length === 5 && sent[4].kind === "stat" && sent[4].seq === 1, "13: putts follow the score they were entered after"); await OB.discardOwn([sent[4].opId], "guest:");
    // a newest change is numbered above this phone's delivered ones too, whatever seat those were made under
    for (const e of await OB.pending("OLDQ", "guest:p2")) await OB.markAcked(e.opId, 1);
    const late = await OB.enqueueOp({ ...base, authId: "guest:p3", value: 2 }); ok(late.seq > 4 && (await OB.enqueueOp({ ...base, authId: "guest:p3", hole: 9, value: 2 })).seq === 1, `13: numbered above delivered changes under another seat, per hole (${late.seq})`);
    ok(by(await OB.pending("OLDQ", "guest:")) === "4#1,5#2,6#3 | 7#1", "13: and nothing stored is altered");
  }

  // 11. A round that cannot take changes (gone, closed): marked, still queued, never dropped; discarded only by its owner.
  {
    OB.__setBackend(mkBackend()); const c = "GONE1", me = "acctA:p1", other = "acctB:p1", base = { code: c, env: "prod", scorer: "d", player: "p1", basis: 0, kind: "score" };
    const a = await OB.enqueueOp({ ...base, authId: me, hole: 1, value: 5 }), b = await OB.enqueueOp({ ...base, authId: me, hole: 2, value: 4 }), x = await OB.enqueueOp({ ...base, authId: other, hole: 3, value: 9 });
    ok(await OB.markUnavailable(c, me, "round-gone") === 2, "11: both of this identity's changes are marked");
    const p = await OB.pending(c, me); ok(p.length === 2 && p.every((e) => e.unavailable === "round-gone" && !e.acked && !e.rejected), "11: they are still queued for sending, not refused");
    ok((await OB.pending(c, other))[0].unavailable === undefined, "11: another identity's change is not touched");
    const codes = await OB.pendingRoundCodes(); ok(codes.find((r) => r.authId === me).unavailableAt > 0 && codes.find((r) => r.authId === other).unavailableAt === undefined, "11: the background sender can tell which rounds to leave for later");
    ok(await OB.scoresHeldElsewhere(c, me) === 1 && await OB.scoresHeldElsewhere(c, other) === 2, "11: what is held for others is a count");
    ok(await OB.discardOwn([a.opId, x.opId], me) === 1 && (await OB.pending(c, me)).length === 1 && (await OB.pending(c, other)).length === 1, "11: discard removes only the listed changes of the identity asking");
    ok(await OB.markUnavailable(c, me, null) === 1 && (await OB.pending(c, me))[0].unavailable === undefined && (await OB.pending(c, me))[0].opId === b.opId, "11: when the round answers again the mark goes and the change is still there");
    const seatless = await OB.enqueueOp({ ...base, authId: "acctA:", hole: 4, value: 3 }), otherSeat = await OB.enqueueOp({ ...base, authId: "acctA:p2", hole: 5, value: 3 }); await OB.markConflict(otherSeat.opId, 2, 4);
    ok((await OB.heldUnderOtherSeats(c, me)).map((e) => e.opId).join() === [seatless.opId, otherSeat.opId].join(), "11: the same sign-in's changes under another seat, waiting or to review, are given to it");
    ok((await OB.heldUnderOtherSeats(c, other)).length === 0 && await OB.scoresHeldElsewhere(c, me) === 1, "11: another sign-in gets none of them, and is only counted");
    ok(await OB.discardOwn([otherSeat.opId, x.opId], me) === 1 && (await OB.heldUnderOtherSeats(c, me)).length === 1, "11: and can be discarded by that sign-in only");
    ok(await OB.markUnavailable(c, "", "round-gone") === 0 && await OB.discardOwn([b.opId], "") === 0, "11: no identity, no effect");
  }

  { // 12. Held changes keep the order they were made in, whatever the clock says (GitHub run 52378018636: strokes went before putts)
    OB.__setBackend(mkBackend()); const real = Date.now, t = real(), c = "ORDER", me = "acct:p1"; Date.now = () => t;
    const put = (kind, value, key, player = "p1") => OB.enqueueOp({ code: c, env: "prod", scorer: "dev", authId: me, kind, player, hole: 2, value, key, basis: 0 });
    try {
      for (const v of [3, 4]) await OB.markAcked?.((await put("stat", v, "putts")).opId); await OB.markAcked?.((await put("score", 6)).opId);   // the putts cell is numbered higher
      await put("stat", 3, "putts"); await put("score", 3); Date.now = () => t - 3600000; await put("score", 5, undefined, "p2");
      const l = (await OB.toSend(c, me)).slice(-3).map((e) => `${e.kind}:${e.player}:${e.value}`).join(" "); ok(l === "stat:p1:3 score:p1:3 score:p2:5", `12: putts, their strokes, then the change made after the clock was set back (${l})`);
      const at = (await OB.toSend(c, me)).map((e) => e.savedAt); ok(new Set(at).size === at.length, "12: no two held changes share a time");
      const other = await OB.enqueueOp({ code: "OTHER", env: "prod", scorer: "dev", authId: me, kind: "score", player: "p1", hole: 1, value: 4, basis: 0 }); ok(other.savedAt === t - 3600000, "12: another round's changes do not move it");
    } finally { Date.now = real; }
  }

  console.log(`Package B B-1 outbox: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
