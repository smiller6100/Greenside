// WS-DELTA — pure unit tests for src/lib/roundDelta.ts: diff/apply round trips, immutability, deletes, arrays,
// undefined handling, and the client tracker's version/gap/snapshot logic.
// Build + run from greenside/:
//   npx esbuild src/lib/roundDelta.ts --bundle --format=esm --outfile=rounddelta_bundle.mjs && node worker/delta_unit_test.mjs
import { diffState, applyDelta, deepEqual, DeltaTracker } from "../rounddelta_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const json = (x) => JSON.parse(JSON.stringify(x));

// 1. basic score change is a single deep op
const s0 = { code: "AB", players: [{ id: "p1", name: "Pat" }, { id: "p2", name: "Sam" }], scores: { p1: { 1: 4 }, p2: {} }, cellMeta: { "score:p1:1": { rev: 1 } }, chat: [] };
const s1 = json(s0); s1.scores.p2[3] = 5; s1.cellMeta["score:p2:3"] = { rev: 1 };
const d1 = diffState(s0, s1);
ok(d1.length === 2, `a new score + its revision are two ops (${d1.length})`);
ok(d1.some((o) => o[0].join("/") === "scores/p2/3" && o[1] === 5), "the score op targets scores/p2/3");
ok(deepEqual(applyDelta(s0, d1), s1), "apply(diff) reproduces the next state");
ok(s0.scores.p2[3] === undefined, "apply never mutates the base");
const a1 = applyDelta(s0, d1);
ok(a1.players === s0.players && a1.scores.p1 === s0.scores.p1, "unchanged subtrees keep their identity (cheap React updates)");
ok(a1.scores !== s0.scores && a1.scores.p2 !== s0.scores.p2, "changed paths get new objects");

// 2. deletes, arrays replaced whole, nested new objects
const s2 = json(s1); delete s2.scores.p1[1]; delete s2.cellMeta["score:p1:1"]; s2.players.push({ id: "p3", name: "Lee" }); s2.scores.p3 = { 2: 3 }; s2.chat.push({ t: 1, m: "hi" });
const d2 = diffState(s1, s2);
ok(d2.some((o) => o.length === 1 && o[0].join("/") === "scores/p1/1"), "a cleared score is a delete op");
ok(d2.some((o) => o[0].join("/") === "players" && Array.isArray(o[1]) && o[1].length === 3), "a changed array is replaced whole");
ok(deepEqual(applyDelta(s1, d2), s2), "deletes + arrays + new subtrees round trip");
ok(diffState(s2, json(s2)).length === 0, "identical states produce no ops");

// 3. undefined is absent (as on the wire)
const u0 = { a: 1, b: undefined, c: { x: 1 } }; const u1 = { a: 1, c: { x: 1, y: undefined } };
ok(diffState(u0, u1).length === 0, "undefined-valued keys are treated as absent");
ok(deepEqual(json(applyDelta(u0, diffState(u0, { a: 2 }))), { a: 2 }), "removing a key with a defined value deletes it");

// 4. depth limit: below maxDepth a changed object is replaced whole
const deep0 = { a: { b: { c: { d: { e: 1, f: 2 } } } } }; const deep1 = json(deep0); deep1.a.b.c.d.e = 9;
const dd = diffState(deep0, deep1);
ok(dd.length === 1 && dd[0][0].length === 4, "objects deeper than maxDepth are replaced at the cut-off");
ok(deepEqual(applyDelta(deep0, dd), deep1), "and still round trip");

// 5. type changes and root replacement
ok(deepEqual(applyDelta({ a: { b: 1 } }, diffState({ a: { b: 1 } }, { a: 5 })), { a: 5 }), "object -> primitive");
ok(deepEqual(applyDelta({ a: 5 }, diffState({ a: 5 }, { a: { b: 1 } })), { a: { b: 1 } }), "primitive -> object");
ok(deepEqual(applyDelta({ a: 1 }, [[["x", "y", "z"], 3]]), { a: 1, x: { y: { z: 3 } } }), "a set through missing parents creates them");

// 6. randomized round trips (state-shaped objects)
let seed = 7; const r = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const randState = () => { const s = { scores: {}, cellMeta: {}, stats: {}, players: [], name: "R" + Math.floor(r() * 3) }; for (let p = 0; p < 6; p++) { if (r() < 0.8) { s.players.push({ id: "p" + p }); s.scores["p" + p] = {}; for (let h = 1; h <= 18; h++) if (r() < 0.5) { s.scores["p" + p][h] = 3 + Math.floor(r() * 4); s.cellMeta[`score:p${p}:${h}`] = { rev: 1 + Math.floor(r() * 3) }; } if (r() < 0.3) s.stats["p" + p] = { 1: { putts: Math.floor(r() * 3), fir: r() < 0.5 ? "hit" : "l" } }; } } return s; };
let rtOk = true;
for (let i = 0; i < 300; i++) { const a = randState(), b = randState(); const out = applyDelta(a, diffState(a, b)); if (!deepEqual(json(out), json(b))) { rtOk = false; break; } }
ok(rtOk, "300 random state pairs round trip exactly");
// and a delta survives JSON transport
const a = randState(), b = randState();
ok(deepEqual(applyDelta(a, json(diffState(a, b))), b), "ops survive JSON encoding");

// 7. tracker: snapshot, in-order deltas, duplicates, gaps, snapshot repair
const t = new DeltaTracker(1000);
ok(t.onState({ type: "state", state: s0, v: 100, snap: true }) === s0 && t.v === 100, "snapshot sets the version");
let res = t.onDelta(s0, { type: "delta", from: 100, v: 101, ops: d1 }, 0);
ok(res.state && deepEqual(res.state, s1) && t.v === 101, "an in-order delta applies");
const base1 = res.state;
ok(Object.keys(t.onDelta(base1, { type: "delta", from: 100, v: 101, ops: d1 }, 1)).length === 0, "a duplicate/older delta is ignored");
res = t.onDelta(base1, { type: "delta", from: 102, v: 103, ops: [] }, 2);
ok(res.resync === true && t.gaps === 1, "a missing version is a gap -> request a snapshot");
ok(Object.keys(t.onDelta(base1, { type: "delta", from: 103, v: 104, ops: [] }, 3)).length === 0, "while a snapshot is outstanding, later deltas are not applied and not re-requested");
ok(t.onDelta(base1, { type: "delta", from: 104, v: 105, ops: [] }, 2000).resync === true, "the request is repeated if no snapshot arrives in time");
t.onState({ type: "state", state: s2, v: 105, snap: true });
ok(t.v === 105 && !t.awaiting, "the snapshot clears the outstanding request");
ok(t.onDelta(s2, { type: "delta", from: 105, v: 106, ops: [] }, 2001).state !== undefined, "deltas resume after the snapshot");
// a restarted server instance: versions jump and the first frame is a snapshot; a stray delta from an unknown base resyncs
ok(t.onDelta(s2, { type: "delta", from: 5000, v: 5001, ops: [] }, 2002).resync === true, "a delta from an unknown base (server restart) is a gap");

// 8. tracker before any snapshot (connect race) and with an old server (no versions)
const t2 = new DeltaTracker(1000);
ok(Object.keys(t2.onDelta(null, { type: "delta", from: 1, v: 2, ops: [] }, 0)).length === 0, "a delta before the first snapshot is ignored (the snapshot is in flight)");
ok(t2.onDelta(null, { type: "delta", from: 2, v: 3, ops: [] }, 1500).resync === true, "... and requested if it never comes");
const t3 = new DeltaTracker();
ok(t3.onState({ type: "state", state: s0 }) === s0 && t3.v === null, "an old server's unversioned full state is accepted as-is");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
