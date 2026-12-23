// SPECT — spectator cost + freshness benchmark on the comparable large field: 144 golfers / 36 groups on ONE
// tournament round, 36 scoring sockets (delta-capable, as in worker/delta_largefield_bench.mjs), plus N spectators of
// the event page (#/t/<code>) and optionally W spectator-link viewers (#/watch/…).
//   SPECT_MODE=poll  spectators behave like the shipped app before SPECT: GET the event view every 15 s (link viewers
//                    every 30 s), as signed-in members (SPECT_SIGNED fraction) or signed-out visitors.
//   SPECT_MODE=live  spectators behave like the SPECT app: one HTTP read (ticket), then one socket; deltas only.
// Phases: sustained (paced scoring, SUSTAINED_HOLES holes), burst (the rest of the round, a hole's 4 scores at once
// per group), idle (no scoring, IDLE_MS), then in live mode a reconnect storm (every spectator drops and reconnects
// with the client's backoff + jitter) and a simulated hibernation wake.
// Measures: scoring ack latency, leaderboard freshness (score ack -> a spectator's board shows it), Worker->DO requests
// (doMeter, by path), WebSocket messages in, HTTP requests, bytes to spectators, projection CPU in the object,
// storage calls, reconnect time. Run from greenside/ after building worker_bundle.mjs and spectdelta_bundle.mjs:
//   SPECT_MODE=poll BENCH_BUNDLE=before_spect_bundle.mjs node worker/spect_bench.mjs     (before: 3c3fbb2 + meter)
//   SPECT_MODE=live node worker/spect_bench.mjs                                          (after)
// Env: SPECT_N (40), SPECT_SIGNED (0.5), SPECT_WATCH (0), POLL_MS (15000), WATCH_POLL_MS (30000), SUSTAINED_HOLES (6),
//      PACE_MS (1500), IDLE_MS (20000), BENCH_JSON=path, BENCH_ASSERT (1 = correctness assertions).
import mfpkg from "miniflare";
import { writeFileSync } from "node:fs";
import { SpectTracker, backoffMs } from "../spectdelta_bundle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODE = process.env.SPECT_MODE || "live";
const N = Number(process.env.SPECT_N ?? 40), SIGNED = Number(process.env.SPECT_SIGNED ?? 0.5), NW = Number(process.env.SPECT_WATCH ?? 0);
const POLL_MS = Number(process.env.POLL_MS ?? 15000), WATCH_POLL_MS = Number(process.env.WATCH_POLL_MS ?? 30000);
const SUSTAINED_HOLES = Number(process.env.SUSTAINED_HOLES ?? 6), PACE_MS = Number(process.env.PACE_MS ?? 1500), IDLE_MS = Number(process.env.IDLE_MS ?? 20000);
const BUNDLE = process.env.BENCH_BUNDLE || "worker_bundle.mjs";
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/" + BUNDLE, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", DO_METER: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _len: t.length, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `203.0.113.${(++ipn) % 250 + 1}`;
let phase = "setup";
const http = {}; const countHttp = (k) => { const o = http[phase] || (http[phase] = {}); o[k] = (o[k] || 0) + 1; };
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const meter = async () => { const r = await mf.dispatchFetch(`${base}/__dometer`); return r.status === 200 ? r.json() : { total: 0, byPath: {} }; };
const meterReset = () => mf.dispatchFetch(`${base}/__dometer/reset`, { method: "POST" });
const storeStats = async (code) => { try { const r = await NS.get(NS.idFromName(code)).fetch("https://do/__store", { method: "POST", body: JSON.stringify({ stats: true, resetStats: true }) }); return r.status === 200 ? (await r.json()).stats : null; } catch { return null; } };
const hub = async (code, seg) => { try { const r = await NS.get(NS.idFromName(code)).fetch("https://do/spect/" + seg, { method: "POST", body: "{}" }); return r.status === 200 ? r.json() : null; } catch { return null; } };
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const pct = (arr, p) => { if (!arr.length) return null; const a = [...arr].sort((x, y) => x - y); return Math.round(a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]); };
const stats = (arr) => ({ n: arr.length, p50: pct(arr, 50), p95: pct(arr, 95), p99: pct(arr, 99), max: arr.length ? Math.round(arr.reduce((m, x) => (x > m ? x : m), -Infinity)) : null });
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { id: "wan1", name: "Wanaki Golf Course", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

console.log(`Spectator bench (${MODE}): 144 golfers / 36 groups; ${N} event-page spectators (${Math.round(SIGNED * 100)}% signed in), ${NW} link viewers; bundle ${BUNDLE}`);
const OWN = await acct("Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Big Club" }))).orgId;
const CODE = (await J(await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Club Open", startsAt: Date.now() + 3600000, course: COURSE, format: "both", flights: [{ name: "A", max: 10 }, { name: "B", max: 20 }, { name: "C", max: null }], start: { type: "shotgun" }, skins: { competition: "net" }, groupSize: 4, checkin: "off" } }))).code;
const adm = async (b) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, OWN, b));
await adm({ action: "publish" });
const leads = [], groupPids = [];
for (let g = 0; g < 36; g++) {
  const a = await acct(`Lead ${g + 1}`); const rr = await J(await post(`/api/tournament/${CODE}/register`, a, { name: a.name, hcpIndex: (g * 7) % 28 }));
  leads.push(a); const gp = [rr.pid];
  for (let k = 0; k < 3; k++) { const d = await adm({ action: "addPlayer", name: `Golfer ${g + 1}-${k + 1}`, hcpIndex: ((g + k) * 5) % 30, opId: `lf-${g}-${k}` }); gp.push(d.pid); }
  groupPids.push(gp);
}
ok((await adm({ action: "drawGroups", order: "registration" })).groups === 36, "36 groups drawn");
ok((await adm({ action: "start" })).ok, "started");
const tv0 = await J(await get(`/api/tournament/${CODE}`, OWN));
const startOf = {}; for (const g of tv0.groups) for (const p of g.players) startOf[p.pid] = Number(g.start.replace(/\D+$/, ""));
let watchKey = null;
if (NW) watchKey = (await J(await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "create" }))).key;

// ---- scorers ----
const scorers = [], creds = [];
for (let g = 0; g < 36; g++) {
  const pl = await J(await post(`/api/tournament/${CODE}/play`, leads[g], {})); creds.push(pl);
  const ws = (await mf.dispatchFetch(`${base}/api/round/${CODE}/connect?caps=delta`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const c = { ws, inbox: new Map(), ident: false };
  ws.addEventListener("message", (e) => { try { const m = JSON.parse(e.data); if (m.type === "identified") c.ident = true; if (m.opId) c.inbox.set(m.opId, m); } catch { /* */ } });
  ws.send(JSON.stringify({ type: "identify", pid: pl.pid, sk: pl.sk, rid: 1 }));
  scorers.push(c);
}
for (let i = 0; i < 400 && !scorers.every((c) => c.ident); i++) await sleep(10);
ok(scorers.every((c) => c.ident), "36 scoring sockets identified");

// ---- freshness bookkeeping: per pid, the ack time of its k-th scored hole ----
const ackAt = {};      // pid -> [t of 1st ack, t of 2nd ack, ...]
const sentN = {};      // pid -> scores sent
const fresh = {};      // phase -> [ms]
const phaseOfK = {};   // pid -> [phase of k-th]
function observe(sp, view, now) {
  const rows = (view?.boards || []).flatMap((b) => b.rows || []); if (!rows.length) return;
  for (const r of rows) {
    const thru = Number(r.thru) || 0; if (!thru || !r.pid) continue;
    const seen = sp.seen[r.pid] || 0; if (thru <= seen) continue;
    for (let k = seen; k < thru; k++) { const t = ackAt[r.pid]?.[k]; const ph = phaseOfK[r.pid]?.[k]; if (t != null && ph) (fresh[ph] || (fresh[ph] = [])).push(Math.max(0, now - t)); }
    sp.seen[r.pid] = thru;
  }
}

// ---- spectators ----
const signedAccts = [];
for (let i = 0; i < Math.round(N * SIGNED); i++) signedAccts.push(await acct(`Fan ${i + 1}`));
const specs = [];
const bytesIn = { spect: 0, frames: 0, snaps: 0, deltas: 0 };
let reconnectTimes = [];
function mkSpec(i) {
  const a = i < signedAccts.length ? signedAccts[i] : null;
  const sp = { i, a, seen: {}, data: null, tr: new SpectTracker(), ws: null, ticket: null, polls: 0, stop: false, attempt: 0, connectedAt: 0, lastSnapAt: 0, dropAt: 0 };
  sp.read = async (fresh = false) => {
    countHttp("event-view");
    const r = await get(`/api/tournament/${CODE}`, a, fresh ? {} : {});
    const d = await J(r); sp.polls++;
    if (d.ok) { sp.data = d; if (d.live) sp.ticket = d.live; observe(sp, d, performance.now()); bytesIn.spect += d._len || 0; }
    return d;
  };
  sp.connect = async () => {
    if (!sp.ticket || sp.ticket.exp < Date.now() + 5000) await sp.read(true);
    countHttp("event-connect");
    const res = await mf.dispatchFetch(`${base}/api/tournament/${CODE}/live`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": `gs2-spect.1, t.${sp.ticket.t}`, "cf-connecting-ip": `198.51.${100 + (i % 100)}.${(i % 250) + 1}` } });
    if (!res.webSocket) { sp.ws = null; return false; }
    const ws = res.webSocket; ws.accept(); sp.ws = ws; sp.connectedAt = performance.now();
    ws.addEventListener("message", (e) => {
      const s = typeof e.data === "string" ? e.data : ""; bytesIn.spect += s.length; bytesIn.frames++;
      let m; try { m = JSON.parse(s); } catch { return; }
      if (m.t === "bye") { sp.ws = null; if (m.why === "reauth") { sp.ticket = null; void sp.connect(); } return; }
      if (m.t === "snap") { bytesIn.snaps++; if (sp.dropAt) { reconnectTimes.push(performance.now() - sp.dropAt); sp.dropAt = 0; } } else bytesIn.deltas++;
      const r = sp.tr.onFrame(m);
      if (r.resync) ws.send(JSON.stringify({ t: "snap" }));
      if (r.data) { sp.data = r.data; observe(sp, r.data, performance.now()); }
    });
    return true;
  };
  sp.poller = async () => { await sleep(Math.random() * POLL_MS); while (!sp.stop) { if (phase !== "idle-skip") await sp.read(); await sleep(POLL_MS); } };
  return sp;
}
const watchers = [];
function mkWatch(i) {
  const w = { i, stop: false, ws: null, data: null, tr: new SpectTracker() };
  w.poller = async () => { await sleep(Math.random() * WATCH_POLL_MS); while (!w.stop) { countHttp("watch-view"); const r = await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": watchKey }); const t = await r.text(); bytesIn.spect += t.length; await sleep(WATCH_POLL_MS); } };
  w.connect = async () => {
    countHttp("watch-view"); { const r = await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": watchKey }); bytesIn.spect += (await r.text()).length; }
    countHttp("watch-connect");
    const res = await mf.dispatchFetch(`${base}/api/tournament/watch/${org}/live`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": `gs2-spect.1, k.${watchKey}`, "cf-connecting-ip": `192.0.2.${(i % 250) + 1}` } });
    if (!res.webSocket) return false;
    const ws = res.webSocket; ws.accept(); w.ws = ws;
    ws.addEventListener("message", (e) => { const s = String(e.data); bytesIn.spect += s.length; bytesIn.frames++; let m; try { m = JSON.parse(s); } catch { return; } const r = w.tr.onFrame(m); if (r.resync) ws.send(JSON.stringify({ t: "snap" })); if (r.data) w.data = r.data; });
    return true;
  };
  return w;
}
for (let i = 0; i < N; i++) specs.push(mkSpec(i));
for (let i = 0; i < NW; i++) watchers.push(mkWatch(i));

const meters = {}; const stores = {}; const hubs = {}; const phaseMs = {};
async function mark(ph) { meters[ph] = await meter(); await meterReset(); stores[ph] = await storeStats(CODE); hubs[ph] = (await hub(CODE, "__stats"))?.stats || null; await hub(CODE, "__reset"); }
await storeStats(CODE); await meterReset(); await hub(CODE, "__reset");

// ---- spectators join ----
phase = "join"; let t0 = performance.now();
if (MODE === "live") {
  const res = await Promise.all(specs.map((s) => s.connect()));
  ok(res.every(Boolean), `${N} spectator sockets connected`);
  const wres = await Promise.all(watchers.map((w) => w.connect()));
  ok(wres.every(Boolean), `${NW} link sockets connected`);
  for (let i = 0; i < 300 && !specs.every((s) => s.tr.v != null); i++) await sleep(10);
  ok(specs.every((s) => s.tr.v != null), "every spectator holds a snapshot");
} else { for (const s of specs) void s.poller(); for (const w of watchers) void w.poller(); }
phaseMs.join = performance.now() - t0;
await mark("join");

// ---- scoring ----
const playOrder = (s) => { const i = NUMS.indexOf(s); return NUMS.map((_, k) => NUMS[(i + k) % 18]); };
const valueFor = (p, h) => PARS[h - 1] + ((p.charCodeAt(5) + h) % 4 === 0 ? 1 : (p.charCodeAt(6) + h) % 7 === 0 ? -1 : 0);
const ackLat = {}; let applied = 0, refused = 0;
async function sendOp(g, pid, h, value) {
  const c = scorers[g];
  const op = { opId: "op_" + rnd(12), kind: "score", player: pid, hole: h, value, scorer: "dev", seq: 1, basis: 0 };
  const k = sentN[pid] = (sentN[pid] || 0) + 1; (phaseOfK[pid] || (phaseOfK[pid] = []))[k - 1] = phase;
  const t = performance.now(); c.ws.send(JSON.stringify({ type: "op", op }));
  while (!c.inbox.has(op.opId) && performance.now() - t < 30000) await sleep(2);
  const now = performance.now(); (ackLat[phase] || (ackLat[phase] = [])).push(now - t);
  (ackAt[pid] || (ackAt[pid] = []))[k - 1] = now;
  if (c.inbox.get(op.opId)?.applied) applied++; else refused++;
}
const orders = groupPids.map((gp) => playOrder(startOf[gp[0]]));
phase = "sustained"; t0 = performance.now();
await Promise.all(groupPids.map(async (gp, g) => {
  await sleep(Math.round((g / 36) * PACE_MS));
  for (const h of orders[g].slice(0, SUSTAINED_HOLES)) for (const p of gp) { const ts = performance.now(); await sendOp(g, p, h, valueFor(p, h)); await sleep(Math.max(0, PACE_MS - (performance.now() - ts))); }
}));
phaseMs.sustained = performance.now() - t0;
await mark("sustained");
phase = "burst"; t0 = performance.now();
// the last hole of the first golfer in groups 1-10 is held back for the paced phase below
const held = (g, p, h) => g < 10 && p === groupPids[g][0] && h === orders[g][17];
await Promise.all(groupPids.map(async (gp, g) => { for (const h of orders[g].slice(SUSTAINED_HOLES)) await Promise.all(gp.filter((p) => !held(g, p, h)).map((p) => sendOp(g, p, h, valueFor(p, h)))); }));
phaseMs.burst = performance.now() - t0;
// let the last updates land: polling needs up to one interval, sockets one flush gap
await sleep(MODE === "live" ? 3000 : POLL_MS + 2000);
await mark("burst");
// paced: real-round pacing (one score at a time, 2.5 s apart): what a spectator sees in normal play, and how big
// one change is on the wire
phase = "paced"; t0 = performance.now();
const bytesBeforePaced = bytesIn.spect, framesBeforePaced = bytesIn.frames;
for (let g = 0; g < 10; g++) { const p = groupPids[g][0], h = orders[g][17]; await sendOp(g, p, h, valueFor(p, h)); await sleep(2500); }
await sleep(MODE === "live" ? 2500 : POLL_MS + 2000);
phaseMs.paced = performance.now() - t0;
const pacedWire = { bytes_per_spectator: Math.round((bytesIn.spect - bytesBeforePaced) / Math.max(1, N + NW)), frames: bytesIn.frames - framesBeforePaced };
await mark("paced");
phase = "idle"; t0 = performance.now();
await sleep(IDLE_MS);
phaseMs.idle = performance.now() - t0;
await mark("idle");

// ---- live only: reconnect storm + hibernation wake ----
if (MODE === "live") {
  phase = "storm"; t0 = performance.now(); reconnectTimes = [];
  for (const s of specs) { s.dropAt = performance.now(); try { s.ws?.close(); } catch { /* */ } s.ws = null; s.tr.reset(); }
  await Promise.all(specs.map(async (s) => { await sleep(backoffMs(0, Math.random())); await s.connect(); }));
  for (let i = 0; i < 500 && specs.some((s) => s.dropAt); i++) await sleep(10);
  ok(specs.every((s) => !s.dropAt), "storm: every spectator is back with a snapshot");
  phaseMs.storm = performance.now() - t0;
  await mark("storm");
  phase = "wake"; t0 = performance.now();
  const framesBefore = bytesIn.frames;
  await hub(CODE, "__wake"); await hub(CODE, "bump"); await sleep(2500);
  const resentAfterWake = bytesIn.frames - framesBefore;
  const p = groupPids[0][1], h = orders[0][0];
  const st = await J(await get(`/api/round/${CODE}`, OWN));
  const basis = Number(st.cellMeta?.[`score:${p}:${h}`]?.rev) || 0;
  const op = { opId: "op_" + rnd(12), kind: "score", player: p, hole: h, value: valueFor(p, h) + 1, scorer: "dev", seq: 2, basis };
  const tw = performance.now(); scorers[0].ws.send(JSON.stringify({ type: "op", op }));
  while (!scorers[0].inbox.has(op.opId)) await sleep(2);
  const wakeAck = performance.now() - tw;
  const want = (s) => (s.data?.boards?.[0]?.rows || []).length > 0 && s.tr.v != null;
  for (let i = 0; i < 300 && bytesIn.frames - framesBefore < N; i++) await sleep(10);
  phaseMs.wake = performance.now() - t0;
  hubs.wakeNote = { resent_after_wake_without_change: resentAfterWake, ack_ms: Math.round(wakeAck), sockets_updated: specs.filter(want).length };
  await mark("wake");
}
for (const s of specs) { s.stop = true; try { s.ws?.close(); } catch { /* */ } }
for (const w of watchers) { w.stop = true; try { w.ws?.close(); } catch { /* */ } }

// ---- correctness ----
ok(applied === 2592 && refused === 0, `all 2,592 scores applied once (${applied} / ${refused})`);
const finalSeen = specs.filter((s) => groupPids.flat().every((p) => (s.seen[p] || 0) >= 18)).length;
ok(finalSeen === N, `every spectator's board reached every golfer's 18th hole (${finalSeen}/${N})`);

const sumPaths = (m) => m?.byPath || {};
const doReq = Object.fromEntries(Object.entries(meters).map(([k, m]) => [k, m.total]));
const nums = {
  config: { mode: MODE, bundle: BUNDLE, spectators: N, signed: SIGNED, link_viewers: NW, poll_ms: POLL_MS, sustained_holes: SUSTAINED_HOLES, pace_ms: PACE_MS, idle_ms: IDLE_MS },
  phase_ms: Object.fromEntries(Object.entries(phaseMs).map(([k, v]) => [k, Math.round(v)])),
  ack: { sustained: stats(ackLat.sustained || []), burst: stats(ackLat.burst || []) },
  freshness: { sustained: stats(fresh.sustained || []), burst: stats(fresh.burst || []), paced: stats(fresh.paced || []) },
  paced_wire: pacedWire, ack_paced: stats(ackLat.paced || []),
  do_requests: doReq, do_requests_by_path: Object.fromEntries(Object.entries(meters).map(([k, m]) => [k, sumPaths(m)])),
  http: http,
  spectator_bytes: bytesIn,
  hub: hubs,
  storage: Object.fromEntries(Object.entries(stores).map(([k, s]) => [k, s ? { getKeys: s.getKeys, putKeys: s.putKeys, deleteKeys: s.deleteKeys, listRows: s.listRows, alarmSets: s.alarmSets ?? 0 } : null])),
  reconnect: MODE === "live" ? stats(reconnectTimes) : null,
};
console.log("PERF " + JSON.stringify(nums));
if (process.env.BENCH_JSON) writeFileSync(process.env.BENCH_JSON, JSON.stringify(nums, null, 2));
console.log(`\n${pass} passed, ${fail} failed`);
try { for (const c of scorers) c.ws.close(); } catch { /* */ }
await mf.dispose();
process.exit(fail ? 1 : 0);
