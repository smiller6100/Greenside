// XG — side-game picks on the phone (src/lib/pickQueue.ts + the pick part of src/lib/outbox.ts). A wolf / Bingo Bango
// Bongo / press tap is a desired-state operation held in the SAME durable outbox as a score: scoped to the round AND
// the identity it was made under, stored on commit or reported as not stored, ended only by the round's answer, and
// kept (flagged) when the round refuses it. Pure logic here; the round's side is worker/pick_ops_test.mjs and the
// running-app journeys are ux/xg_golfer_offline_app_test.mjs and ux/pickq_identity_app_test.mjs.
//   npx esbuild src/lib/pickQueue.ts --bundle --format=esm --outfile=pickqueue_bundle.mjs
//   npx esbuild src/lib/outbox.ts --bundle --format=esm --outfile=outbox_bundle.mjs && node worker/xg_pickqueue_test.mjs
import { overlayPicks, pickSatisfied, pickOpFields, intentOfEntry, pickWire, pickMapOf, pickWhat, pickWhy, pickRetryable, wolfIntent, bbbIntent, pressIntent } from "../pickqueue_bundle.mjs";
import * as OB from "../outbox_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const st = () => ({ players: [{ id: "p1" }, { id: "p2" }], wolf: { 1: "p2" }, bbb: { 1: { bingo: "p1" } }, presses: { nassau: [3] } });
// A transaction store like the app's IndexedDB one: serialized, all-or-nothing, and able to fail a commit (quota).
function mkBackend(durable = true) {
  const m = new Map(); let failNext = false; let chain = Promise.resolve();
  return { durable, m, __fail: (v) => { failNext = v; },
    tx(_mode, fn) {
      const run = chain.then(async () => {
        const snap = new Map(m);
        const kv = { get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null), getAll: async () => [...m.entries()].map(([key, val]) => ({ key, val: JSON.parse(JSON.stringify(val)) })), put: (k, v) => m.set(k, JSON.parse(JSON.stringify(v))), del: (k) => m.delete(k) };
        try { const r = await fn(kv); if (failNext) throw new Error("quota"); return r; }
        catch (e) { m.clear(); for (const [k, v] of snap) m.set(k, v); throw e; }
      });
      chain = run.catch(() => {}); return run;
    } };
}
const enq = (p, authId, code = "ABCD", basis = 0) => { const f = pickOpFields(p); return OB.enqueuePick({ code, env: "prod", scorer: "dev1", authId, kind: "pick", player: "", hole: f.hole, key: f.key, value: f.value, extra: f.extra, basis }); };

// satisfied (unchanged rules)
{ const s = st();
  ok(pickSatisfied(s, wolfIntent(1, "p2")) && !pickSatisfied(s, wolfIntent(1, "lone")) && pickSatisfied(s, wolfIntent(2, null)) && !pickSatisfied(s, wolfIntent(1, null)), "wolf: satisfied only when the round shows that partner (or none)");
  ok(pickSatisfied(s, bbbIntent(1, "bingo", "p1")) && !pickSatisfied(s, bbbIntent(1, "bango", "p1")) && pickSatisfied(s, bbbIntent(1, "bango", null)) && pickSatisfied(s, bbbIntent(7, "bongo", null)), "BBB: per hole and per award");
  ok(pickSatisfied(s, pressIntent("nassau", 3, true)) && !pickSatisfied(s, pressIntent("nassau", 3, false)) && pickSatisfied(s, pressIntent("sixes", 3, false)) && !pickSatisfied(s, pressIntent("nassau", 12, true)), "press: wanted on / wanted off against the round's list");
  ok(!pickSatisfied(null, wolfIntent(1, "p2")), "no state yet: nothing is satisfied"); }

// overlay never mutates, lays every intent over the state (unchanged rules)
{ const s = st(), frozen = JSON.stringify(s);
  const o = overlayPicks(s, Object.fromEntries([wolfIntent(1, null), wolfIntent(2, "lone"), bbbIntent(1, "bingo", null), bbbIntent(2, "bongo", "p2"), pressIntent("nassau", 3, false), pressIntent("sixes", 7, true)].map((p) => [p.k, p])));
  ok(JSON.stringify(s) === frozen, "the server's state object is not changed");
  ok(o.wolf[1] === undefined && o.wolf[2] === "lone", "wolf: a cleared pick is removed, a new one added");
  ok(o.bbb[1].bingo === undefined && o.bbb[2].bongo === "p2", "BBB: same");
  ok(JSON.stringify(o.presses) === JSON.stringify({ nassau: [], sixes: [7] }), "press: off removes the hole, on adds it once");
  ok(overlayPicks(s, {}) === s && overlayPicks(null, { x: wolfIntent(1, "p1") }) === null, "nothing pending, or no state: returned as is"); }

// the operation a pick becomes: an explicit value, never "flip"
{ const w = pickOpFields(wolfIntent(4, "lone")), b = pickOpFields(bbbIntent(4, "bango", null)), on = pickOpFields(pressIntent("nassau", 12, true)), off = pickOpFields(pressIntent("nassau", 12, false));
  ok(w.key === "w:4" && w.value === "lone" && w.extra.t === "wolf", "wolf operation: key w:<hole>, the partner as the value");
  ok(b.key === "b:4:bango" && b.value === null && b.extra.which === "bango", "BBB operation carries a clear as null");
  ok(on.key === "p:nassau:12" && on.value === true && off.value === false && on.key === off.key && on.extra.game === "nassau", "a press is the value wanted, on or off, for one key: the same wish twice is the same operation value");
  const wire = pickWire({ opId: "x", kind: "pick", hole: 12, key: on.key, value: true, seq: 3, basis: 2, extra: on.extra });
  ok(wire.kind === "pick" && wire.t === "press" && wire.game === "nassau" && wire.hole === 12 && wire.value === true && wire.opId === "x" && wire.seq === 3 && wire.basis === 2, "on the wire: the operation id, the value, its sequence and basis, and which pick");
  ok(OB.cellKeyFor("pick", "", 12, on.key) === "pick:p:nassau:12" && OB.cellKeyFor("pick", "", 4, "w:4") === "pick:w:4", "the outbox names a pick by the round's own key (so the round's revision for it is the basis)"); }

// damaged storage: an entry that is not a well-formed pick is never shown or sent as one
{ const good = { kind: "pick", hole: 2, key: "w:2", value: "lone", savedAt: 5, extra: { t: "wolf" } };
  ok(JSON.stringify(intentOfEntry(good)) === JSON.stringify(wolfIntent(2, "lone", 5)), "a stored pick reads back as the intent it was");
  for (const bad of [null, { ...good, kind: "score" }, { ...good, key: "w:9" }, { ...good, hole: 0 }, { ...good, extra: { t: "nope" } }, { ...good, value: 7 }, { kind: "pick", hole: 2, key: "p:nassau:2", value: "yes", extra: { t: "press", game: "nassau" } }, { kind: "pick", hole: 2, key: "b:2:bungle", value: "p1", extra: { t: "bbb", which: "bungle" } }])
    ok(intentOfEntry(bad) === null, `not a pick: ${JSON.stringify(bad)}`);
  ok(Object.keys(pickMapOf([good, { ...good, key: "w:9" }, { ...good, rejected: "forbidden" }])).join() === "w:2" && Object.keys(pickMapOf([{ ...good, rejected: "superseded" }])).length === 0, "the overlay takes waiting picks only: damaged and refused entries are left out"); }

// ---- the outbox: identity, durability, one pick per key, refusals kept ----
{ const be = mkBackend(); OB.__setBackend(be);
  const A = "acctA:p1", B = "acctB:p1", G = "guest:p1";
  const e1 = await enq(wolfIntent(2, "lone"), A), e2 = await enq(bbbIntent(2, "bingo", "p1"), A), e3 = await enq(pressIntent("nassau", 5, true), A);
  ok(e1.kind === "pick" && e1.authId === A && e1.code === "ABCD" && !!e1.opId && e1.seq === 1 && e3.value === true, "a pick is stored with an operation id, under the round and the identity it was made under");
  const pa = await OB.pending("ABCD", A, "picks");
  ok(pa.length === 3 && JSON.stringify(pa.map((e) => e.key)) === JSON.stringify(["w:2", "b:2:bingo", "p:nassau:5"]), "three picks wait, oldest first");
  ok((await OB.pending("ABCD", B, "picks")).length === 0 && (await OB.pending("ABCD", G, "picks")).length === 0 && (await OB.pending("ABCD", "", "picks")).length === 0, "another account, the signed-out identity and no identity at all see none of them");
  ok((await OB.pending("ABCD", "acctA:p2", "picks")).length === 0, "nor does the same account in another seat");
  ok((await OB.pending("WXYZ", A, "picks")).length === 0, "another round's queue is separate");
  ok(await OB.picksHeldElsewhere("ABCD", B) === 3 && await OB.picksHeldElsewhere("ABCD", A) === 0, "the other identity is told only that three picks are held on this phone, not what they are");
  // score-facing readers never count a pick
  ok((await OB.pending("ABCD", A)).length === 0 && (await OB.pendingCount("ABCD", A)) === 0 && (await OB.unsettledRoundCodes()).length === 0, "picks are not scores: the scorecard's pending list, count and statistics gate leave them out");
  ok((await OB.pending("ABCD", A, "all")).length === 3 && (await OB.pendingRoundCodes()).some((r) => r.code === "ABCD" && r.authId === A) && (await OB.unsettledRoundCodes(true)).join() === "ABCD", "the replay and the background flush do include them");
  // a newer pick for the same key replaces the older one, for this identity only
  // (both are one phone, so one author to the round: each newer tap is numbered above every one still held for the key)
  const eB = await enq(wolfIntent(2, "p2"), B);
  const e1b = await enq(wolfIntent(2, null), A);
  const pa2 = await OB.pending("ABCD", A, "picks");
  ok(pa2.length === 3 && pa2.filter((e) => e.key === "w:2").length === 1 && pa2.find((e) => e.key === "w:2").value === null && eB.seq === 2 && e1b.seq === 3, "tapping the same pick again keeps only the newest wish, numbered above every tap this phone still holds for it");
  ok((await OB.pending("ABCD", B, "picks")).length === 1 && (await OB.pending("ABCD", B, "picks"))[0].value === "p2", "the other identity's pick for the same key is untouched");
  // rapid on / off / on for one press: one entry, the last wish
  await enq(pressIntent("nassau", 5, false), A); const last = await enq(pressIntent("nassau", 5, true), A);
  const pr = (await OB.pending("ABCD", A, "picks")).filter((e) => e.key === "p:nassau:5");
  ok(pr.length === 1 && pr[0].value === true && pr[0].opId === last.opId && last.seq === 3, "press on, off, on: one waiting operation, value on, sequence 3");
  // storage failure (quota): nothing is stored, nothing that was stored is lost, and the caller is told
  be.__fail(true); let threw = false; try { await enq(bbbIntent(9, "bongo", "p2"), A); } catch { threw = true; } be.__fail(false);
  ok(threw && (await OB.pending("ABCD", A, "picks")).length === 3, "a failed store throws (the app says so) and leaves the queue exactly as it was");
  be.__fail(true); threw = false; try { await enq(wolfIntent(2, "lone"), A); } catch { threw = true; } be.__fail(false);
  ok(threw && (await OB.pending("ABCD", A, "picks")).find((e) => e.key === "w:2").value === null, "a failed replacement does not remove the pick it would have replaced");
  // the round's answers
  await OB.markAcked(last.opId);
  ok(!(await OB.pending("ABCD", A, "picks")).some((e) => e.key === "p:nassau:5"), "answered as held: done, removed");
  await OB.markSuperseded(e1b.opId, "p2", 4); await OB.markRejected(e2.opId, "not-in-round");
  const ref = await OB.refusedPicks("ABCD", A);
  ok(ref.length === 2 && ref.some((e) => e.rejected === "superseded" && e.serverValue === "p2") && ref.some((e) => e.rejected === "not-in-round"), "refused picks are KEPT, with the reason and the value the round holds");
  ok((await OB.pending("ABCD", A, "all")).length === 0 && (await OB.rejections("ABCD", A)).length === 0 && (await OB.conflicts("ABCD", A)).length === 0, "they are never replayed, and never listed as refused scores");
  ok((await OB.refusedPicks("ABCD", B)).length === 0, "another identity is not shown them");
  ok(!(await OB.pendingRoundCodes()).some((r) => r.authId === A), "a refused pick does not keep the background flush running");
  // retry replaces the refused record in one transaction; dismiss removes it
  const again = await enq(wolfIntent(2, null), A, "ABCD", 4);
  ok((await OB.refusedPicks("ABCD", A)).length === 1 && (await OB.pending("ABCD", A, "picks")).length === 1 && again.basis === 4, "try again: a new operation against the current revision replaces the refused one");
  await OB.discardRejected(e2.opId);
  ok((await OB.refusedPicks("ABCD", A)).length === 0, "dismiss: gone");
  // the round ended: what this identity still holds is flagged, not dropped; other identities' picks are not touched
  const n = await OB.refusePendingPicks("ABCD", A, "round-gone");
  ok(n === 1 && (await OB.refusedPicks("ABCD", A))[0].rejected === "round-gone" && (await OB.pending("ABCD", B, "picks")).length === 1, "round gone: this identity's waiting pick becomes a kept refusal; the other identity's stays as it was");
  // a score in the same outbox is unaffected by all of the above
  const sc = await OB.enqueueOp({ code: "ABCD", env: "prod", scorer: "dev1", authId: A, kind: "score", player: "p1", hole: 2, value: 5, basis: 0 });
  await enq(wolfIntent(2, "lone"), A); await OB.refusePendingPicks("ABCD", A, "round-gone");
  ok((await OB.pending("ABCD", A)).length === 1 && (await OB.pending("ABCD", A))[0].opId === sc.opId && (await OB.refusedPicks("ABCD", A)).every((e) => e.kind === "pick"), "scores and picks share the store without touching each other"); }

// wording
{ const nm = (id) => ({ p1: "Sam", p2: "Bo" }[id] || "a golfer");
  ok(pickWhat(wolfIntent(4, "p2"), nm) === "Wolf partner on hole 4: Bo" && pickWhat(wolfIntent(4, "lone"), nm) === "Wolf partner on hole 4: Lone Wolf" && pickWhat(bbbIntent(2, "bango", null), nm) === "Bango on hole 2: none" && pickWhat(pressIntent("nassau", 5, true), nm) === "Nassau press from hole 5: on" && pickWhat(pressIntent("sixes", 7, false), nm) === "Sixes press from hole 7: off", "what was tried, in words");
  const reasons = ["superseded", "press-live", "no-player", "not-in-round", "forbidden", "not-allowed", "round-ended", "round-gone", "anything-else", undefined];
  ok(reasons.every((r) => { const w = pickWhy(r); return typeof w === "string" && w.length > 10 && !/undefined|null/.test(w); }) && new Set(reasons.slice(0, 8).map(pickWhy)).size === 8, "every refusal has its own plain reason");
  ok(pickRetryable("superseded") && pickRetryable("press-live") && !pickRetryable("forbidden") && !pickRetryable("not-in-round") && !pickRetryable("round-gone"), "try again is offered only where asking again can work"); }

console.log(`XG pick queue: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
