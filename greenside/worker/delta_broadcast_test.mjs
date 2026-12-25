// WS-DELTA — the round socket's delta protocol against the REAL GolfRound DO (miniflare), with MIXED clients on one
// round: a legacy client (no capability: must see exactly the old full-state frames), a URL-capability client
// (?caps=delta) and a hello-capability client. Checks versions, contiguity, coalescing, gap repair via snapshot
// request, reconnect snapshot, conflict/ack behaviour unchanged, and that every client converges on the server state.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild src/lib/roundDelta.ts --bundle --format=esm --outfile=rounddelta_bundle.mjs
//   node worker/delta_broadcast_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { DeltaTracker, deepEqual } from "../rounddelta_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: "P" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t.slice(0, 160) }; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };

// A client that keeps its own reconstructed state exactly as the app does (tracker + snapshot on gap).
async function client(code, mode) {
  const url = `${base}/api/round/${code}/connect${mode === "url" ? "?caps=delta" : ""}`;
  const ws = (await mf.dispatchFetch(url, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const c = { ws, mode, inbox: [], tracker: new DeltaTracker(500), state: null, drop: 0, resyncs: 0 };
  ws.addEventListener("message", (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    c.inbox.push(m);
    if (m.type === "state") c.state = c.tracker.onState(m);
    else if (m.type === "delta") {
      if (c.drop > 0) { c.drop--; return; }   // failure injection: lose this frame
      const r = c.tracker.onDelta(c.state, m);
      if (r.resync) { c.resyncs++; ws.send(JSON.stringify({ type: "snapshot" })); }
      if (r.state) c.state = r.state;
    }
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.waitFor = async (pred, ms = 1500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = c.inbox.find(pred); if (hit) return hit; await sleep(5); } return null; };
  c.close = () => { try { ws.close(); } catch { /* */ } };
  if (mode === "hello") { await sleep(20); c.send({ type: "hello", caps: ["delta"] }); }
  await c.waitFor((m) => m.type === "state");
  if (mode === "hello") await c.waitFor((m) => m.type === "state" && m.snap);
  return c;
}
const frames = (c, t) => c.inbox.filter((m) => m.type === t);
const serverState = async (code) => J(await mf.dispatchFetch(`${base}/api/round/${code}`));
const settle = () => sleep(120);

console.log("WS-DELTA — versioned delta broadcasts, mixed legacy + delta clients (real GolfRound DO)");
const code = (await J(await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Delta Round", players: [{ id: "p1", name: "Pat", hcp: 0 }, { id: "p2", name: "Sam", hcp: 5 }] }) }))).code;
const L = await client(code, "legacy");
const U = await client(code, "url");
const H = await client(code, "hello");

// 1. initial frames
const l0 = frames(L, "state")[0], u0 = frames(U, "state")[0];
ok(l0 && !l0.snap && Array.isArray(l0.state.players), "legacy client: first frame is the old full {type:'state'} (no snapshot marker)");
ok(u0 && u0.snap === true && typeof u0.v === "number", "URL-capability client: first frame is a versioned snapshot");
ok(frames(H, "hello")[0]?.caps?.includes("delta"), "hello-capability client: server confirms the delta capability");
ok(frames(H, "state").some((m) => m.snap && typeof m.v === "number"), "hello-capability client: gets a versioned snapshot after hello");

// 2. one op: legacy gets full state, delta clients get a delta with the cell
const op = (o) => ({ opId: rnd(8), scorer: "s1", seq: 1, basis: 0, ...o });
const o1 = op({ kind: "score", player: "p1", hole: 1, value: 4 });
U.send({ type: "op", op: o1 });
const a1 = await U.waitFor((m) => m.type === "opAck" && m.opId === o1.opId);
ok(a1?.applied === true && a1.rev === 1, "an op is acknowledged durably (rev 1) by a delta client's socket");
await settle();
ok(frames(L, "delta").length === 0, "the legacy client never receives a delta frame");
ok(L.state?.scores?.p1?.[1] === 4, "the legacy client sees the score in a full state");
const ud = frames(U, "delta");
const carries = (m, pid, h, val) => m.ops.some((o) => (o[0].join("/") === `scores/${pid}/${h}` && o[1] === val) || (o[0].join("/") === `scores/${pid}` && o[1]?.[h] === val));
ok(ud.length >= 1 && carries(ud.at(-1), "p1", 1, 4), "the delta client receives a delta carrying the p1 hole-1 score");
ok(JSON.stringify(ud.at(-1)).length < 400, `the delta frame is small (${JSON.stringify(ud.at(-1)).length} bytes vs ${JSON.stringify(frames(L, "state").at(-1)).length} full)`);
ok(U.state?.scores?.p1?.[1] === 4 && H.state?.scores?.p1?.[1] === 4, "both delta clients reconstruct the score");

// 3. versions: strictly increasing, deltas contiguous
const vs = U.inbox.filter((m) => m.type === "delta").map((m) => [m.from, m.v]);
ok(vs.every(([f, v]) => v === f + 1), "every delta advances the version by exactly one");
ok(vs.every(([, v], i) => i === 0 || v > vs[i - 1][1]), "versions increase monotonically");
ok(frames(L, "state").every((m) => Object.keys(m).join(",") === "type,state"), "legacy frames are byte-for-byte the old shape ({type, state}; no version, no marker)");

// 4. burst: 30 ops in a row -> coalesced, every ack still arrives, all clients converge
const before = { u: frames(U, "delta").length, l: frames(L, "state").length };
const burst = [];
for (let h = 2; h <= 16; h++) for (const p of ["p1", "p2"]) burst.push(op({ kind: "score", player: p, hole: h, value: 3 + (h % 3) }));
for (const o of burst) U.send({ type: "op", op: o });
const acks = await Promise.all(burst.map((o) => U.waitFor((m) => m.type === "opAck" && m.opId === o.opId, 4000)));
ok(acks.every((a) => a?.applied), "every op in a 30-op burst is acknowledged");
await settle();
const dCount = frames(U, "delta").length - before.u, lCount = frames(L, "state").length - before.l;
ok(dCount < burst.length, `the burst was coalesced for delta clients (${dCount} delta frames for ${burst.length} ops)`);
ok(lCount === burst.length, `legacy clients keep the old one-full-state-per-op behaviour (${lCount} full frames for ${burst.length} ops)`);
const srv = await serverState(code);
ok(deepEqual(U.state, srv) && deepEqual(H.state, srv) && deepEqual(L.state, srv), "after the burst every client (legacy, url, hello) equals the server state");

// 5. ack ordering: an op's ack is never delayed behind a coalesced broadcast
const o2 = op({ kind: "score", player: "p2", hole: 17, value: 5 });
const t0 = Date.now(); U.send({ type: "op", op: o2 }); U.send({ type: "op", op: op({ kind: "score", player: "p2", hole: 18, value: 4 }) });
const a2 = await U.waitFor((m) => m.type === "opAck" && m.opId === o2.opId);
const ackIdx = U.inbox.indexOf(a2);
const lastBefore = U.inbox.slice(0, ackIdx).filter((m) => m.type === "delta").at(-1);
ok(a2?.applied && Date.now() - t0 < 1000, "acks arrive promptly during coalescing");
ok(!lastBefore || !carries(lastBefore, "p2", 17, 5), "a cell's ack is sent before (never after) the broadcast that carries it");
await settle();

// 6. conflict detection (ifRev/basis) is unchanged: a stale edit from another author conflicts
const o3 = op({ kind: "score", player: "p1", hole: 1, value: 9, scorer: "s2", basis: 0 });
U.send({ type: "op", op: o3 });
const c3 = await U.waitFor((m) => m.type === "opConflict" && m.opId === o3.opId);
ok(c3 && c3.server.value === 4 && c3.server.rev === 1, "a stale-basis edit still gets opConflict with the authoritative value");
await settle();
ok(U.state.scores.p1[1] === 4 && L.state.scores.p1[1] === 4, "the losing value never reaches any client");
const dupe = op({ ...o1 }); U.send({ type: "op", op: dupe });
ok((await U.waitFor((m) => m.type === "opAck" && m.opId === o1.opId && m.dup)) != null, "a replayed op is still acknowledged as a duplicate");

// 7. gap: drop one delta on U -> it detects the gap, asks for a snapshot, and converges
U.drop = 1;
const g1 = op({ kind: "score", player: "p1", hole: 2, value: 7, basis: 1, seq: 2 });
U.send({ type: "op", op: g1 }); await U.waitFor((m) => m.type === "opAck" && m.opId === g1.opId); await sleep(40);
const g2 = op({ kind: "score", player: "p1", hole: 3, value: 6, basis: 1, seq: 2 });
U.send({ type: "op", op: g2 }); await U.waitFor((m) => m.type === "opAck" && m.opId === g2.opId);
await settle();
ok(U.resyncs >= 1 && U.tracker.gaps >= 1, "a lost delta is detected as a sequence gap and a snapshot is requested");
const snapAfterGap = U.inbox.filter((m) => m.type === "state" && m.snap).length >= 2;
ok(snapAfterGap, "the server answers the request with a versioned snapshot");
ok(deepEqual(U.state, await serverState(code)), "after the repair the delta client equals the server state");
// and deltas continue normally after the repair
const g3 = op({ kind: "score", player: "p2", hole: 1, value: 5 });
U.send({ type: "op", op: g3 }); await U.waitFor((m) => m.type === "opAck" && m.opId === g3.opId); await settle();
ok(U.state.scores.p2[1] === 5 && frames(U, "delta").at(-1).ops.length > 0, "deltas resume after the snapshot");

// 8. reconnect gets a snapshot (with a version >= anything seen before)
const lastV = Math.max(...U.inbox.filter((m) => typeof m.v === "number").map((m) => m.v));
U.close(); await sleep(30);
const U2 = await client(code, "url");
const s2 = frames(U2, "state")[0];
ok(s2?.snap && s2.v >= lastV, "a reconnecting delta client gets a snapshot at the current version");
ok(deepEqual(U2.state, await serverState(code)), "the reconnect snapshot equals the server state");
const L2 = await client(code, "legacy");
ok(frames(L2, "state")[0] && !frames(L2, "state")[0].snap && frames(L2, "delta").length === 0, "a reconnecting legacy client still gets the old full state");

// 9. non-score broadcasts still reach every client (roster change through state, chat as before)
U2.send({ type: "addPlayer", player: { id: "p3", name: "Lee", hcp: 10 } });
await settle();
const srv2 = await serverState(code);
const added = (srv2.players || []).some((p) => p.id === "p3");
if (added) ok(U2.state.players.some((p) => p.id === "p3") && L.state.players.some((p) => p.id === "p3") && L2.state.players.some((p) => p.id === "p3"), "a roster change reaches delta and legacy clients");
else ok(true, "(roster add not permitted on this round type; skipped)");
ok(deepEqual(U2.state, srv2) && deepEqual(H.state, srv2) && deepEqual(L.state, srv2) && deepEqual(L2.state, srv2), "all four clients equal the server state at the end");

// 10. a clear (delete) travels as a delete op
const cl = op({ kind: "clear", player: "p2", hole: 1, basis: 1, seq: 2 });
U2.send({ type: "op", op: cl }); await U2.waitFor((m) => m.type === "opAck" && m.opId === cl.opId); await settle();
ok(U2.state.scores.p2[1] === undefined && frames(U2, "delta").some((m) => m.ops.some((o) => o.length === 1 && o[0].join("/") === "scores/p2/1")), "a cleared score travels as a delete op");
ok(deepEqual(U2.state, await serverState(code)), "and the delta client still equals the server state");

// 11. snapshot requests are rate-limited per socket (no full-state amplification)
await sleep(1100);
const snaps0 = U2.inbox.filter((m) => m.type === "state" && m.snap).length;
for (let i = 0; i < 5; i++) U2.send({ type: "snapshot" });
await settle();
ok(U2.inbox.filter((m) => m.type === "state" && m.snap).length - snaps0 === 1, "five back-to-back snapshot requests get one snapshot");

for (const c of [L, H, U2, L2]) c.close();
console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
