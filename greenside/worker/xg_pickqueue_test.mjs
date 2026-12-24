// XG — side-game pick queue (src/lib/pickQueue.ts): a wolf / Bingo Bango Bongo / press tap is an intent kept on the
// phone until the round's own state shows it. Pure logic; the running-app journey is ux/xg_golfer_offline_app_test.mjs.
//   npx esbuild src/lib/pickQueue.ts --bundle --format=esm --outfile=pickqueue_bundle.mjs && node worker/xg_pickqueue_test.mjs
import { loadPicks, savePicks, overlayPicks, settlePicks, pickMessage, pickSatisfied, wolfIntent, bbbIntent, pressIntent, PICK_SETTLE_MS } from "../pickqueue_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const st = () => ({ players: [{ id: "p1" }, { id: "p2" }], wolf: { 1: "p2" }, bbb: { 1: { bingo: "p1" } }, presses: { nassau: [3] } });

// storage round trip; an empty queue leaves no key behind; rubbish is ignored
{ const s = mem(); const w = wolfIntent(2, "lone", 5), b = bbbIntent(2, "bango", "p2", 6), p = pressIntent("nassau", 12, true, 7);
  savePicks(s, "ABCD", { [w.k]: w, [b.k]: b, [p.k]: p });
  const back = loadPicks(s, "ABCD");
  ok(JSON.stringify(back) === JSON.stringify({ [w.k]: w, [b.k]: b, [p.k]: p }), "three intents survive a save and a load");
  ok(Object.keys(loadPicks(s, "WXYZ")).length === 0, "another round's queue is separate");
  savePicks(s, "ABCD", {}); ok(s.getItem("gs:picks:ABCD") === null, "an empty queue removes its key");
  s.setItem("gs:picks:ABCD", "{not json"); ok(Object.keys(loadPicks(s, "ABCD")).length === 0, "unreadable storage is an empty queue");
  s.setItem("gs:picks:ABCD", JSON.stringify({ "w:2": { k: "w:9", t: "wolf", hole: 2, v: "p1" }, x: 3, "b:1:bingo": { k: "b:1:bingo", t: "nope", hole: 1 } }));
  ok(Object.keys(loadPicks(s, "ABCD")).length === 0, "entries that are not intents are dropped");
  ok(Object.keys(loadPicks(null, "ABCD")).length === 0, "no storage at all is an empty queue"); }

// satisfied
{ const s = st();
  ok(pickSatisfied(s, wolfIntent(1, "p2")) && !pickSatisfied(s, wolfIntent(1, "lone")) && pickSatisfied(s, wolfIntent(2, null)) && !pickSatisfied(s, wolfIntent(1, null)), "wolf: satisfied only when the round shows that partner (or none)");
  ok(pickSatisfied(s, bbbIntent(1, "bingo", "p1")) && !pickSatisfied(s, bbbIntent(1, "bango", "p1")) && pickSatisfied(s, bbbIntent(1, "bango", null)) && pickSatisfied(s, bbbIntent(7, "bongo", null)), "BBB: per hole and per award");
  ok(pickSatisfied(s, pressIntent("nassau", 3, true)) && !pickSatisfied(s, pressIntent("nassau", 3, false)) && pickSatisfied(s, pressIntent("sixes", 3, false)) && !pickSatisfied(s, pressIntent("nassau", 12, true)), "press: wanted on / wanted off against the round's list");
  ok(!pickSatisfied(null, wolfIntent(1, "p2")), "no state yet: nothing is satisfied"); }

// overlay never mutates, lays every intent over the state
{ const s = st(), frozen = JSON.stringify(s);
  const o = overlayPicks(s, Object.fromEntries([wolfIntent(1, null), wolfIntent(2, "lone"), bbbIntent(1, "bingo", null), bbbIntent(2, "bongo", "p2"), pressIntent("nassau", 3, false), pressIntent("sixes", 7, true)].map((p) => [p.k, p])));
  ok(JSON.stringify(s) === frozen, "the server's state object is not changed");
  ok(o.wolf[1] === undefined && o.wolf[2] === "lone", "wolf: a cleared pick is removed, a new one added");
  ok(o.bbb[1].bingo === undefined && o.bbb[2].bongo === "p2", "BBB: same");
  ok(JSON.stringify(o.presses) === JSON.stringify({ nassau: [], sixes: [7] }), "press: off removes the hole, on adds it once");
  ok(overlayPicks(s, {}) === s && overlayPicks(null, { x: wolfIntent(1, "p1") }) === null, "nothing pending, or no state: returned as is"); }

// messages
{ const s = st();
  ok(JSON.stringify(pickMessage(wolfIntent(4, "lone"), null)) === JSON.stringify({ type: "wolfPick", hole: 4, partner: "lone" }), "wolf message (needs no state: a plain set)");
  ok(JSON.stringify(pickMessage(bbbIntent(4, "bango", null), s)) === JSON.stringify({ type: "bbbPick", hole: 4, which: "bango", player: null }), "BBB message carries a clear as null");
  ok(pickMessage(pressIntent("nassau", 12, true), null) === null, "a press is a toggle on the server: never sent against an unknown state");
  ok(pickMessage(pressIntent("nassau", 3, true), s) === null, "nor when the round already has it (a second toggle would undo it)");
  ok(JSON.stringify(pickMessage(pressIntent("nassau", 3, false), s)) === JSON.stringify({ type: "press", game: "nassau", hole: 3 }), "sent when the round differs from what the golfer wants"); }

// settle
{ const s = st(), now = 1e6; const a = wolfIntent(1, "p2"), b = wolfIntent(2, "lone"), c = bbbIntent(2, "bingo", "p1"), d = bbbIntent(3, "bongo", "p2");
  const q = { [a.k]: a, [b.k]: b, [c.k]: c, [d.k]: d };
  const left = settlePicks(q, s, { [b.k]: now - 200, [c.k]: now - PICK_SETTLE_MS - 1 }, now);
  ok(!(a.k in left), "an intent the round shows is done");
  ok(b.k in left, "one just sent and not shown yet keeps waiting (the state in hand may predate it)");
  ok(!(c.k in left), "one the round has had time to answer on this connection and still does not show is given up");
  ok(d.k in left, "one never sent on this connection (made offline) is kept for the next send");
  ok(Object.keys(q).length === 4, "the queue passed in is not changed"); }

console.log(`XG pick queue: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
