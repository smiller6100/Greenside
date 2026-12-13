// Package B B-1 — CLIENT durable outbox logic (real src/lib/outbox.ts with an injected in-memory backend):
// persist-before-present, storage-failure handling, per-cell seq + basis, ordered pending replay, identity
// scoping (no replay under a different identity after account switch), ack drop + basis advance, conflict
// retention for recovery, and durability of many pending ops.
//
// Build + run from greenside/:
//   npx esbuild src/lib/outbox.ts --bundle --format=esm --outfile=outbox_bundle.mjs
//   node worker/b1_outbox_test.mjs
import * as OB from "../outbox_bundle.mjs";

let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// Injectable in-memory backend with a fail switch (to simulate a storage quota/write failure).
function mkBackend() {
  const m = new Map(); let fail = false;
  return {
    __fail: (v) => { fail = v; },
    get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null),
    set: async (k, v) => { if (fail) throw new Error("quota"); m.set(k, JSON.parse(JSON.stringify(v))); },
    del: async (k) => { m.delete(k); },
    keys: async (p) => [...m.keys()].filter((k) => k.startsWith(p)),
  };
}

async function run() {
  console.log("Package B B-1 — client durable outbox");
  const be = mkBackend(); OB.__setBackend(be);
  const CODE = "RND1", ENV = "prod", DEV = "devA", AUTH = "acct1:p1";

  // 1. persist-before-present: makeOp advances seq; enqueue persists durably.
  const o1 = await OB.makeOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 1, value: 4 });
  ok(o1.seq === 1 && o1.basis === 0, "1: first op for a cell has seq 1, basis 0");
  ok((await OB.enqueue(o1)) === true, "1: enqueue persists the op durably (true)");
  ok((await OB.pending(CODE, AUTH)).some((e) => e.opId === o1.opId), "1: the op is retrievable as pending");

  // 2. storage failure must NOT be swallowed as success.
  be.__fail(true);
  const oBad = await OB.makeOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 2, value: 5 });
  ok((await OB.enqueue(oBad)) === false, "2: a storage write failure returns false (never a false 'saved')");
  be.__fail(false);

  // 3. ack drops the op and advances the cell basis; a later edit is based on the acked revision.
  await OB.markAcked(CODE, o1.opId, 1);
  ok(!(await OB.pending(CODE, AUTH)).some((e) => e.opId === o1.opId), "3: an acked op is dropped from the outbox");
  const o1b = await OB.makeOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 1, value: 5 });
  ok(o1b.seq === 2 && o1b.basis === 1, "3: the next edit on that cell has seq 2 and basis = acked rev 1");

  // 4. ordered pending + identity SCOPING: ops under a different authId are never replayed under this one.
  await OB.enqueue(o1b);
  const oOther = await OB.makeOp({ code: CODE, env: ENV, scorer: "devB", authId: "acct2:p9", kind: "score", player: "p9", hole: 3, value: 3 });
  await OB.enqueue(oOther);
  const mine = await OB.pending(CODE, AUTH).then((l) => l.map((e) => e.opId));
  ok(mine.includes(o1b.opId) && !mine.includes(oOther.opId), "4: pending is scoped to the current identity (other account's op excluded)");
  const theirs = await OB.pending(CODE, "acct2:p9").then((l) => l.map((e) => e.opId));
  ok(theirs.includes(oOther.opId) && !theirs.includes(o1b.opId), "4: the other identity still sees ONLY its own op (not lost)");

  // 5. conflict is retained for recovery and advances basis.
  await OB.markConflict(CODE, o1b.opId, 7);
  ok(!(await OB.pending(CODE, AUTH)).some((e) => e.opId === o1b.opId), "5: a conflicted op stops being replayed");
  ok((await OB.conflicts(CODE)).some((e) => e.opId === o1b.opId && e.serverRev === 7), "5: the conflict is retained with the server revision for a recovery path");
  const o1c = await OB.makeOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 1, value: 6 });
  ok(o1c.basis === 7, "5: after a conflict, the next edit is based on the authoritative revision (7)");

  // 6. offline burst -> ordered replay -> all ack -> empty.
  const be2 = mkBackend(); OB.__setBackend(be2);
  const burst = [];
  for (let i = 0; i < 18; i++) { const e = await OB.makeOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: i + 1, value: 4 }); await OB.enqueue(e); burst.push(e); }
  let p = await OB.pending(CODE, AUTH);
  ok(p.length === 18, "6: 18 offline holes are all durably queued");
  ok(p.every((e, i) => i === 0 || e.savedAt >= p[i - 1].savedAt), "6: pending replays in save order");
  for (const e of burst) await OB.markAcked(CODE, e.opId, 1);
  ok((await OB.pendingCount(CODE, AUTH)) === 0, "6: after all acks, nothing remains pending (0 lost)");

  // 7. repeated same-cell corrections advance seq monotonically (same author supersedes).
  const be3 = mkBackend(); OB.__setBackend(be3);
  const seqs = [];
  for (let i = 0; i < 4; i++) { const e = await OB.makeOp({ code: CODE, env: ENV, scorer: DEV, authId: AUTH, kind: "score", player: "p1", hole: 1, value: 3 + i }); await OB.enqueue(e); seqs.push(e.seq); }
  ok(JSON.stringify(seqs) === JSON.stringify([1, 2, 3, 4]), "7: repeated corrections on one cell advance seq 1->4");

  // 8. durable() reflects the backend: the in-memory/test backend is NOT durable (so the UI won't show a
  //    false durable-save); a backend injected as durable reports durable.
  const beX = mkBackend(); OB.__setBackend(beX, false);
  ok(OB.durable() === false, "8: the in-memory fallback reports durable=false (no false durable-save)");
  OB.__setBackend(beX, true);
  ok(OB.durable() === true, "8: a durable backend reports durable=true");

  // 9. Multiple browser TABS sharing one durable store: concurrent same-cell allocation yields DISTINCT
  //    opIds (never a lost write); exact server convergence is then resolved by revision gating + opId
  //    dedup (see the DO protocol test). Simulate two tabs reading the cell before either enqueues.
  const beTabs = mkBackend(); OB.__setBackend(beTabs, true);
  const tabA = await OB.makeOp({ code: CODE, env: ENV, scorer: "sharedDevice", authId: AUTH, kind: "score", player: "p1", hole: 1, value: 4 });
  const tabB = await OB.makeOp({ code: CODE, env: ENV, scorer: "sharedDevice", authId: AUTH, kind: "score", player: "p1", hole: 1, value: 5 });
  await OB.enqueue(tabA); await OB.enqueue(tabB);
  ok(tabA.opId !== tabB.opId, "9: two tabs editing the same cell concurrently produce DISTINCT opIds (no lost write)");
  const bothPending = (await OB.pending(CODE, AUTH)).filter((e) => e.opId === tabA.opId || e.opId === tabB.opId).length;
  ok(bothPending === 2, "9: both tab ops are durably queued (server revision gating + opId dedup resolve the winner)");

  // 10. Overhead measurement: a single op's serialized payload is small (well within a WS frame), and the
  //     durable store holds one small record per pending op.
  const sample = JSON.stringify({ type: "op", op: tabA });
  ok(sample.length < 600, `10: an op payload is small (${sample.length} bytes < 600) — negligible live-scoring + storage overhead`);

  console.log(`Package B B-1 outbox: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
run().catch((e) => { console.error(e); process.exit(1); });
