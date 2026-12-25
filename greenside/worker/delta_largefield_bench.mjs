// WS-DELTA — large-field live-update benchmark: 144 golfers / 36 groups on ONE tournament round, 36 scoring
// sockets (one per group) plus spectator sockets (BENCH_SPEC_DELTA delta-capable + BENCH_SPEC_LEGACY legacy
// full-state clients), with an HTTP leaderboard poller running throughout.
// Phases: (1) sustained scoring at a paced rate, (2) burst scoring (each group fires a hole's 4 scores at once),
// (3) a reconnect storm (every socket drops and reconnects at once, while scoring continues), (4) a forced
// sequence gap on one delta spectator. Measures: ack latency, op -> spectator update latency, HTTP board latency
// (p50/p95/p99), throughput, bytes per op and per viewer, storage sizes. Correctness rides along: every score
// applied once, every delta spectator's reconstructed state equals the server's state, every legacy spectator's
// last full state equals it too.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild src/lib/roundDelta.ts --bundle --format=esm --outfile=rounddelta_bundle.mjs
//   node worker/delta_largefield_bench.mjs
// Env: BENCH_SPEC_DELTA (default 40), BENCH_SPEC_LEGACY (default 0), BENCH_SCORER_DELTA (1 = scorers opt in;
// default 1), BENCH_SUSTAINED_HOLES (default 3), BENCH_PACE_MS (per-group gap between ops; default 1500),
// BENCH_JSON=path (write the numbers as JSON), BENCH_ASSERT=0 (skip the latency target assertions).
// STORE additions (the scenarios above are unchanged, so results stay comparable with docs/review/delta/bench):
//   BENCH_BUNDLE=file   worker bundle to run (default worker_bundle.mjs; must sit under greenside/). A "before" bundle
//                       is built from an older commit with roundStore.ts in passthrough mode — see docs/review/storage.
//   BENCH_STORE_BYTES=1 also count approximate storage bytes (JSON length; costs CPU, so latency runs leave it off).
//   BENCH_STORE_JOURNAL=on  run the journal storage mode (STORE2: the default is now the legacy layout).
//   Reports per phase: storage get/put/delete calls and keys (and bytes), client->server bytes, HTTP requests,
//   WebSocket messages received by the object; at the end the physical storage size by key kind.
import mfpkg from "miniflare";
import { writeFileSync } from "node:fs";
import { applyDelta, DeltaTracker, deepEqual } from "../rounddelta_bundle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SPEC_DELTA = Number(process.env.BENCH_SPEC_DELTA ?? 40);
const SPEC_LEGACY = Number(process.env.BENCH_SPEC_LEGACY ?? 0);
const SCORER_DELTA = (process.env.BENCH_SCORER_DELTA ?? "1") === "1";
const SUSTAINED_HOLES = Number(process.env.BENCH_SUSTAINED_HOLES ?? 3);
const PACE_MS = Number(process.env.BENCH_PACE_MS ?? 1500);
const ASSERT = (process.env.BENCH_ASSERT ?? "1") === "1";
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const BUNDLE = process.env.BENCH_BUNDLE || "worker_bundle.mjs";
const STORE_BYTES = process.env.BENCH_STORE_BYTES === "1";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/" + BUNDLE, compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", ...(STORE_BYTES ? { STORE_STATS: "1" } : {}), ...(process.env.BENCH_STORE_JOURNAL ? { STORE_JOURNAL: process.env.BENCH_STORE_JOURNAL } : {}) },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
// STORE — storage counters of the round object (null if the bundle has no counting layer)
const storeCall = async (code, body) => { try { const r = await NS.get(NS.idFromName(code)).fetch("https://do/__store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); if (r.status !== 200) return null; return await r.json(); } catch { return null; } };
const storeByPhase = {};
const takeStore = async (code, ph) => { const r = await storeCall(code, { stats: true, resetStats: true }); storeByPhase[ph] = r ? r.stats : null; };
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _len: t.length, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `203.0.113.${(++ipn) % 250 + 1}`;
const httpReq = {}; let phaseForReq = "setup";
const countReq = () => { httpReq[phaseForReq] = (httpReq[phaseForReq] || 0) + 1; };
const post = (p, a, b) => countReq() || mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => countReq() || mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const pct = (arr, p) => { if (!arr.length) return null; const a = [...arr].sort((x, y) => x - y); return Math.round(a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]); };
const stats = (arr) => ({ n: arr.length, p50: pct(arr, 50), p95: pct(arr, 95), p99: pct(arr, 99), max: arr.length ? Math.round(Math.max(...arr)) : null });
const timed = async (fn) => { const t0 = performance.now(); const r = await fn(); return { ms: performance.now() - t0, r }; };

// ---- sockets ----------------------------------------------------------------------------------------------
// Every op that was sent: key "pid:hole" -> { t, value }. Each viewer records when it first SEES that value.
const sent = new Map();
const inbound = {};   // phase -> { msgs, bytes } client -> server WebSocket messages
const allSockets = [];
let phase = "setup";
const phaseBytes = {};   // phase -> { delta: bytes to delta viewers, legacy: bytes to legacy viewers, scorers }
function bump(ph, kind, n) { const o = phaseBytes[ph] || (phaseBytes[ph] = { scorer: 0, delta: 0, legacy: 0, scorerMsgs: 0, deltaMsgs: 0, legacyMsgs: 0 }); o[kind] += n; o[kind + "Msgs"]++; }
async function openSocket(code, role, deltaCap) {
  const url = `${base}/api/round/${code}/connect${deltaCap ? "?caps=delta" : ""}`;
  const res = await mf.dispatchFetch(url, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; ws.accept();
  return ws;
}
const rec = (v, want, now) => { (v.lat[want.ph] || (v.lat[want.ph] = [])).push(now - want.t); };
function makeViewer(code, role, deltaCap) {
  const v = { role, deltaCap, ws: null, tracker: new DeltaTracker(), base: null, unseen: new Map(), lat: {}, bytes: 0, msgs: 0, snaps: 0, deltas: 0, fulls: 0, resyncs: 0,
    inbox: new Map(), ident: false, firstSnapAt: 0, connectAt: 0, dropNext: false, sawDelta: false };
  const onMsg = (e) => {
    const s = typeof e.data === "string" ? e.data : ""; v.bytes += s.length; v.msgs++;
    let m; try { m = JSON.parse(s); } catch { return; }
    if (m.type === "identified") { v.ident = true; return; }
    if (m.opId && (m.type === "opAck" || m.type === "opConflict")) { v.inbox.set(m.opId, m); return; }
    if (m.type === "state") {
      bump(phase, role === "scorer" ? "scorer" : (deltaCap ? "delta" : "legacy"), s.length);
      v.fulls++; if (m.snap) v.snaps++;
      if (!v.firstSnapAt) v.firstSnapAt = performance.now();
      v.base = v.tracker.onState(m);
      const now = performance.now();
      for (const [k, want] of v.unseen) { const [pid, h] = k.split(":"); if (v.base?.scores?.[pid]?.[h] === want.value) { rec(v, want, now); v.unseen.delete(k); } }
      return;
    }
    if (m.type === "delta") {
      bump(phase, role === "scorer" ? "scorer" : (deltaCap ? "delta" : "legacy"), s.length);
      v.sawDelta = true;
      if (v.dropNext) { v.dropNext = false; return; }  // failure injection: this frame is "lost"
      const r = v.tracker.onDelta(v.base, m);
      if (r.resync) { v.resyncs++; try { v.ws.send(JSON.stringify({ type: "snapshot" })); } catch { /* */ } }
      if (!r.state) return;
      v.deltas++; v.base = r.state;
      const now = performance.now();
      for (const op of m.ops) {
        const p = op[0];
        if (p[0] === "scores" && p.length === 3) { const k = `${p[1]}:${p[2]}`; const want = v.unseen.get(k); if (want && op[1] === want.value) { rec(v, want, now); v.unseen.delete(k); } }
        else if (p[0] === "scores" && p.length === 2) { for (const [k, want] of v.unseen) { const [pid, h] = k.split(":"); if (pid === p[1] && op[1]?.[h] === want.value) { rec(v, want, now); v.unseen.delete(k); } } }
      }
    }
  };
  v.connect = async () => {
    v.connectAt = performance.now(); v.firstSnapAt = 0; v.tracker = new DeltaTracker(); v.ident = false;
    v.ws = await openSocket(code, role, deltaCap); v.ws.addEventListener("message", onMsg);
  };
  v.close = () => { try { v.ws.close(); } catch { /* */ } };
  v.send = (o) => { const t = JSON.stringify(o); inbound[phase] = inbound[phase] || { msgs: 0, bytes: 0 }; inbound[phase].msgs++; inbound[phase].bytes += t.length; v.ws.send(t); };
  v.waitAck = async (id, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (v.inbox.has(id)) { const m = v.inbox.get(id); v.inbox.delete(id); return m; } await sleep(2); } return null; };
  v.waitIdent = async () => { const t0 = Date.now(); while (!v.ident && Date.now() - t0 < 8000) await sleep(5); return v.ident; };
  allSockets.push(v);
  return v;
}

// ---- setup: 144 golfers, 36 groups, shotgun -------------------------------------------------------------
console.log(`Delta bench: 144 golfers / 36 groups; spectators ${SPEC_DELTA} delta + ${SPEC_LEGACY} legacy; scorers ${SCORER_DELTA ? "delta" : "legacy"}`);
const OWN = await acct("Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Big Club" }))).orgId;
const cr = await J(await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Club Open", startsAt: Date.now() + 3600000, course: COURSE, format: "both", flights: [{ name: "A", max: 10 }, { name: "B", max: 20 }, { name: "C", max: null }], start: { type: "shotgun" }, skins: { competition: "net" }, groupSize: 4, checkin: "off" } }));
const CODE = cr.code;
const adm = async (b) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, OWN, b));
await adm({ action: "publish" });
const N_GROUPS = 36;
const leads = []; const groupPids = [];
for (let g = 0; g < N_GROUPS; g++) {
  const a = await acct(`Lead ${g + 1}`);
  const rr = await J(await post(`/api/tournament/${CODE}/register`, a, { name: a.name, hcpIndex: (g * 7) % 28 }));
  leads.push(a); const gp = [rr.pid];
  for (let k = 0; k < 3; k++) { const d = await adm({ action: "addPlayer", name: `Golfer ${g + 1}-${k + 1}`, hcpIndex: ((g + k) * 5) % 30, opId: `lf-${g}-${k}` }); gp.push(d.pid); }
  groupPids.push(gp);
}
ok(groupPids.flat().length === 144, "144 golfers entered");
ok((await adm({ action: "drawGroups", order: "registration" })).groups === 36, "36 groups drawn");
ok((await adm({ action: "start" })).ok, "started");
let tv = await J(await get(`/api/tournament/${CODE}`, OWN));
const startOf = {}; for (const g of tv.groups) for (const p of g.players) startOf[p.pid] = Number(g.start.replace(/\D+$/, ""));

const scorers = []; const creds = [];
for (let g = 0; g < N_GROUPS; g++) {
  const pl = await J(await post(`/api/tournament/${CODE}/play`, leads[g], {})); creds.push(pl);
  const c = makeViewer(CODE, "scorer", SCORER_DELTA); await c.connect(); c.send({ type: "identify", pid: pl.pid, sk: pl.sk, rid: 1 }); await c.waitIdent();
  scorers.push(c);
}
ok(scorers.every((c) => c.ident), "36 scoring sockets identified");
const specs = [];
// TOUR7: a tournament round sends nothing to a socket until it identifies; a spectator socket identifies with
// no golfer (pid "") and receives the visitor projection (initials, no statistics, no chat).
for (let i = 0; i < SPEC_DELTA; i++) { const v = makeViewer(CODE, "spec", true); await v.connect(); v.send({ type: "identify", pid: "", rid: 1 }); specs.push(v); }
for (let i = 0; i < SPEC_LEGACY; i++) { const v = makeViewer(CODE, "spec", false); await v.connect(); v.send({ type: "identify", pid: "", rid: 1 }); specs.push(v); }
await sleep(200);
ok(specs.every((v) => v.base && Array.isArray(v.base.players)), `${specs.length} spectator sockets hold a snapshot`);
const viewers = () => allSockets;

// ---- board poller (HTTP public view) ----------------------------------------------------------------------
const board = {}; let polling = true;
const poller = (async () => { while (polling) { const ph = phase; const t = await timed(() => get(`/api/tournament/${CODE}`, null).then((x) => x.text())); (board[ph] || (board[ph] = [])).push(t.ms); await sleep(100); } })();

// ---- scoring -------------------------------------------------------------------------------------------------
const playOrder = (s) => { const i = NUMS.indexOf(s); return NUMS.map((_, k) => NUMS[(i + k) % 18]); };
const valueFor = (p, h) => PARS[h - 1] + ((p.charCodeAt(5) + h) % 4 === 0 ? 1 : (p.charCodeAt(6) + h) % 7 === 0 ? -1 : 0);
const ackLat = {}; let applied = 0, refused = 0;
const track = (pid, h, value) => { const t = performance.now(); const w = { t, value, ph: phase }; sent.set(`${pid}:${h}`, w); for (const v of viewers()) v.unseen.set(`${pid}:${h}`, w); return t; };
async function sendOp(g, pid, h, value) {
  const c = scorers[g];
  const op = { opId: "op_" + rnd(12), kind: "score", player: pid, hole: h, value, scorer: "dev", seq: 1, basis: 0 };
  const t = track(pid, h, value);
  c.send({ type: "op", op }); const a = await c.waitAck(op.opId);
  (ackLat[phase] || (ackLat[phase] = [])).push(performance.now() - t);
  if (a?.applied) applied++; else refused++;
}
const orders = groupPids.map((gp) => playOrder(startOf[gp[0]]));
const phaseTime = {};
// (1) sustained: each group posts one score every PACE_MS
await takeStore(CODE, "setup");
phase = "sustained"; phaseForReq = "sustained"; let t0 = performance.now();
await Promise.all(groupPids.map(async (gp, g) => {
  await sleep(Math.round((g / N_GROUPS) * PACE_MS));     // stagger the groups across the pace window
  for (const h of orders[g].slice(0, SUSTAINED_HOLES)) for (const p of gp) { const ts = performance.now(); await sendOp(g, p, h, valueFor(p, h)); await sleep(Math.max(0, PACE_MS - (performance.now() - ts))); }
}));
phaseTime.sustained = performance.now() - t0;
const sustainedOps = SUSTAINED_HOLES * 144;
// (2) burst: the rest of the round, each group fires a whole hole (4 scores) at once, no pacing
await takeStore(CODE, "sustained");
phase = "burst"; phaseForReq = "burst"; t0 = performance.now();
await Promise.all(groupPids.map(async (gp, g) => {
  const holes = orders[g].slice(SUSTAINED_HOLES);
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    await Promise.all(gp.map((p) => sendOp(g, p, h, valueFor(p, h))));
  }
}));
phaseTime.burst = performance.now() - t0;
const burstOps = (18 - SUSTAINED_HOLES) * 144;
await sleep(300);
// (3) reconnect storm: every socket drops and reconnects at once; scorers re-identify and post a correction each
await takeStore(CODE, "burst");
phase = "storm"; phaseForReq = "storm"; t0 = performance.now();
for (const v of viewers()) v.close();
await sleep(50);
// TOUR7: each socket re-identifies on reconnect (scorers with their key, spectators as visitors); the first
// snapshot now follows the identify, so this latency includes the identify round trip.
const storm = await Promise.all(viewers().map(async (v) => { await v.connect(); const g = scorers.indexOf(v); v.send(g >= 0 ? { type: "identify", pid: creds[g].pid, sk: creds[g].sk, rid: 2 } : { type: "identify", pid: "", rid: 2 }); const t = performance.now(); while (!v.firstSnapAt && performance.now() - t < 30000) await sleep(2); return v.firstSnapAt ? v.firstSnapAt - v.connectAt : null; }));
const stormSnap = storm.filter((x) => x != null);
ok(stormSnap.length === viewers().length, `reconnect storm: all ${viewers().length} sockets got a snapshot`);
await Promise.all(scorers.map(async (c) => { await c.waitIdent(); })); // TOUR7: identified in the storm loop above
const corr = await Promise.all(groupPids.map(async (gp, g) => {
  const p = gp[1], h = orders[g][0]; const st = (await J(await get(`/api/round/${CODE}`))); // fresh basis from the server
  const basis = Number(st.cellMeta?.[`score:${p}:${h}`]?.rev) || 0;
  const op = { opId: "op_" + rnd(12), kind: "score", player: p, hole: h, value: valueFor(p, h) + 1, scorer: "dev", seq: 2, basis };
  const t = track(p, h, op.value); scorers[g].send({ type: "op", op }); const a = await scorers[g].waitAck(op.opId); (ackLat.storm || (ackLat.storm = [])).push(performance.now() - t); return a?.applied;
}));
ok(corr.every(Boolean), "36 corrections applied right after the storm (basis from the authoritative revision)");
phaseTime.storm = performance.now() - t0;
await sleep(500);
// (4) forced gap on one delta spectator: the next delta is dropped; the tracker must detect it and resync
await takeStore(CODE, "storm");
phase = "gap"; phaseForReq = "gap";
const gapV = specs.find((v) => v.deltaCap);
let gapOk = true;
if (gapV && SPEC_DELTA) {
  const before = gapV.resyncs; gapV.dropNext = true;
  const p = groupPids[0][2], h = orders[0][1];
  const st = await J(await get(`/api/round/${CODE}`)); const basis = Number(st.cellMeta?.[`score:${p}:${h}`]?.rev) || 0;
  for (const [i, val] of [[1, valueFor(p, h) + 2], [2, valueFor(p, h) + 1]]) {
    const op = { opId: "op_" + rnd(12), kind: "score", player: p, hole: h, value: val, scorer: "dev", seq: 2 + i, basis: basis + i - 1 };
    track(p, h, val); scorers[0].send({ type: "op", op }); await scorers[0].waitAck(op.opId); await sleep(60);
  }
  await sleep(400);
  gapOk = !gapV.sawDelta || gapV.resyncs > before;
}
polling = false; await poller;
await sleep(300);
await takeStore(CODE, "gap");
phaseForReq = "end";

// ---- correctness ---------------------------------------------------------------------------------------------
ok(applied === 2592 && refused === 0, `all 2,592 hole scores applied exactly once (${applied} applied, ${refused} refused)`);
// T6: an anonymous read of a tournament round now applies the organizer's name setting (initials), so the
// authoritative state is read as the organizer, who sees exactly what the scoring sockets hold.
const server = await J(await get(`/api/round/${CODE}`, OWN));
const { s: _s, _len, ...serverState } = server;
const stored = Object.values(serverState.scores || {}).reduce((a, m) => a + Object.keys(m).length, 0);
ok(stored === 2592, "the authoritative card holds 2,592 scores");
// TOUR7: tournament sockets hold a per-audience projection (names by the organizer's policy, no registration ids,
// statistics/chat only for the golfer's circle), so a socket's state is compared with the server's on what this
// bench measures: the same players in the same order and every score and score revision. The projection itself
// is asserted frame by frame in worker/tour7_live_privacy_test.mjs.
const scoreView = (st) => ({ ids: (st?.players || []).map((p) => p.id), scores: st?.scores || {}, meta: Object.fromEntries(Object.entries(st?.cellMeta || {}).filter(([k]) => k.startsWith("score:"))), holes: st?.holes });
const mismatched = viewers().filter((v) => !deepEqual(scoreView(v.base), scoreView(serverState)));
ok(mismatched.length === 0, `every socket's players and scores equal the server state (${mismatched.length} differ)`);
ok(gapOk, "a lost delta is detected as a gap and repaired by a snapshot request");
const unseen = viewers().reduce((a, v) => a + v.unseen.size, 0);
ok(unseen === 0, `every viewer saw every final score value (${unseen} unseen)`);

// ---- numbers -------------------------------------------------------------------------------------------------
const layout = await storeCall(CODE, { rawKeys: true });
const sizeBy = {}; if (layout) for (const [k, n] of Object.entries(layout.sizes)) { const kind = k === "state" || k === "appliedOps" || k === "sconf" || k === "sjc" ? k : k.slice(0, k.indexOf(":") + 1) || k; sizeBy[kind] = (sizeBy[kind] || 0) + n; }
const perOp = (st, ops) => st ? { gets_per_op: +(st.getCalls / ops).toFixed(2), get_keys_per_op: +(st.getKeys / ops).toFixed(2), puts_per_op: +(st.putCalls / ops).toFixed(2), put_keys_per_op: +(st.putKeys / ops).toFixed(2), deletes_per_op: +((st.deleteCalls) / ops).toFixed(3), delete_keys_per_op: +(st.deleteKeys / ops).toFixed(3), list_rows_per_op: +(st.listRows / ops).toFixed(2), bytes_written_per_op: STORE_BYTES ? Math.round(st.bytesWritten / ops) : null, bytes_read_per_op: STORE_BYTES ? Math.round(st.bytesRead / ops) : null, journal_appends: st.journalAppends, checkpoints: st.checkpoints, alarm_sets: st.alarmSets ?? 0, written_by_kind: STORE_BYTES ? st.writtenByKind : null } : null;
const kb = (n) => Math.round(n / 102.4) / 10;
const latOf = (pred, ph) => specs.filter(pred).flatMap((v) => v.lat[ph] || []);
const upd = (ph) => ({ all: stats(latOf(() => true, ph)), delta: stats(latOf((v) => v.deltaCap, ph)), legacy: stats(latOf((v) => !v.deltaCap, ph)) });
const opsTotal = 2592 + 36 + 2;
const bytesTo = (pred) => viewers().filter(pred).reduce((a, v) => a + v.bytes, 0);
const perViewer = (pred) => { const vs = viewers().filter(pred); return vs.length ? Math.round(vs.reduce((a, v) => a + v.bytes, 0) / vs.length) : 0; };
const nums = {
  config: { spectators_delta: SPEC_DELTA, spectators_legacy: SPEC_LEGACY, scorers_delta: SCORER_DELTA, sustained_ops: sustainedOps, pace_ms: PACE_MS, burst_ops: burstOps },
  sustained: { ms: Math.round(phaseTime.sustained), ops_per_s: Math.round(sustainedOps / (phaseTime.sustained / 1000)), ack: stats(ackLat.sustained || []), board: stats(board.sustained || []) },
  burst: { ms: Math.round(phaseTime.burst), ops_per_s: Math.round(burstOps / (phaseTime.burst / 1000)), ack: stats(ackLat.burst || []), board: stats(board.burst || []) },
  storm: { sockets: viewers().length, snapshot: stats(stormSnap), ack: stats(ackLat.storm || []), board: stats(board.storm || []), bytes_delta_viewers: phaseBytes.storm?.delta || 0, bytes_legacy_viewers: phaseBytes.storm?.legacy || 0 },
  spectator_update: { sustained: upd("sustained"), burst: upd("burst"), storm: upd("storm") },
  bytes: {
    total_to_all_sockets: bytesTo(() => true), per_op_all_sockets: Math.round(bytesTo(() => true) / opsTotal),
    per_delta_viewer: perViewer((v) => v.role === "spec" && v.deltaCap), per_legacy_viewer: perViewer((v) => v.role === "spec" && !v.deltaCap), per_scorer: perViewer((v) => v.role === "scorer"),
    per_op_per_delta_viewer: Math.round(perViewer((v) => v.role === "spec" && v.deltaCap) / opsTotal), per_op_per_legacy_viewer: Math.round(perViewer((v) => v.role === "spec" && !v.deltaCap) / opsTotal),
    frames_per_delta_viewer: Math.round(specs.filter((v) => v.deltaCap).reduce((a, v) => a + v.msgs, 0) / Math.max(1, SPEC_DELTA)),
    frames_per_legacy_viewer: Math.round(specs.filter((v) => !v.deltaCap).reduce((a, v) => a + v.msgs, 0) / Math.max(1, SPEC_LEGACY)),
  },
  storage: { bundle: BUNDLE, round_state_kb: kb(_len), applied_ops_kb: kb((sizeBy.appliedOps || 0) + (sizeBy["ao:"] || 0)), stored_kb_by_kind: Object.fromEntries(Object.entries(sizeBy).map(([k, n]) => [k, kb(n)])),
    per_op: { sustained: perOp(storeByPhase.sustained, sustainedOps), burst: perOp(storeByPhase.burst, burstOps), storm: perOp(storeByPhase.storm, 36) }, raw_by_phase: storeByPhase },
  network: { inbound_by_phase: inbound, http_requests_by_phase: httpReq,
    inbound_bytes_per_op: Math.round(((inbound.sustained?.bytes || 0) + (inbound.burst?.bytes || 0)) / (sustainedOps + burstOps)),
    outbound_bytes_per_op_all_sockets: Math.round(bytesTo(() => true) / opsTotal) },
  resyncs: viewers().reduce((a, v) => a + v.resyncs, 0),
};
console.log("PERF " + JSON.stringify(nums));
if (process.env.BENCH_JSON) writeFileSync(process.env.BENCH_JSON, JSON.stringify(nums, null, 2));
if (ASSERT) {
  ok(nums.sustained.board.p95 < 1000, `sustained: public board p95 under 1 s (${nums.sustained.board.p95} ms)`);
  ok(nums.spectator_update.sustained.all.p95 < 1000, `sustained: spectator update p95 under 1 s (${nums.spectator_update.sustained.all.p95} ms)`);
}
for (const v of viewers()) v.close();
console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
