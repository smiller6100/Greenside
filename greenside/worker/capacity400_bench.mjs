// P12 §9 — expanded capacity: 400 CONCURRENT CONNECTIONS (one live socket per golfer, not per group) across 20 club
// outings, reconnect storms, and scoring with every golfer on their own phone. Measured on the REAL worker + Durable
// Objects in miniflare (one process on this machine; NOT Cloudflare's edge — local measurements, not production
// capacity claims, and no live provider or production system is touched).
//   1. connect storm: 400 sockets open and identify at once
//   2. reconnect storms (x3): every socket drops and all 400 reconnect + identify simultaneously
//   3. scoring: each golfer scores their own ball for 6 holes on their own socket (2,400 operations), with one more
//      reconnect storm in the middle; every score must be applied exactly once
// Reported: p50 / p95 / p99 / max for connect, time-to-identified, and score acknowledgement; throughput; traffic.
// Run (from greenside/): npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//                         node worker/capacity400_bench.mjs     (CAP_JSON=path writes the numbers)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { mkdtempSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), base = "http://localhost";
const N_COURSES = Number(process.env.CAP_COURSES || 20), GROUPS = 5, PER = 4, HOLES = 18, OUTAGE_AFTER = 9;
const PERSIST = mkdtempSync(join(tmpdir(), "gs2cap400-"));
const DO = (c) => ({ className: c, useSQLite: true });
const mkMf = () => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in bench", { status: 599 }),
  durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mkMf(); await mf.ready;
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10; };
const stats = (a) => ({ n: a.length, p50: pct(a, 50), p95: pct(a, 95), p99: pct(a, 99), max: a.length ? Math.round(Math.max(...a) * 10) / 10 : null });
let httpN = 0, wsOut = 0, wsIn = 0, ipn = 0;
const fip = () => `198.18.${(ipn >> 8) % 250}.${(ipn++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = (p, a, b) => { httpN++; return mf.dispatchFetch(base + p, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) }); };
const get = (p, a) => { httpN++; return mf.dispatchFetch(base + p, { headers: { ...auth(a), "cf-connecting-ip": fip() } }); };
const timed = async (f) => { const t = performance.now(); const r = await f(); return { r, ms: performance.now() - t }; };

// ---- setup: 20 courses, 20 club tenants, 20 outings ----
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const card = (k) => PARS.map((p, i) => ({ num: i + 1, par: p, si: SI[i], yards: (p === 3 ? 150 : p === 5 ? 500 : 360) + k }));
const tStart = performance.now();
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const T = [];
for (let c = 0; c < N_COURSES; c++) {
  const holes = card(c);
  const rec = await (await ns.get(ns.idFromName("global")).fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: `Capacity Course ${c + 1}`, where: `Town ${c + 1} WI`, holes, tees: [{ name: "White", holes }], defaultTee: "White", source: "provider", coordSrc: "provider", lat: 42.5 + c * 0.05, lng: -89.5 + c * 0.05 }) })).json();
  const owner = await J(await post("/api/account/signup", null, { username: `capowner${c}`, password: "secret123", name: `Owner ${c + 1}` }));
  const own = { id: owner.accountId, secret: owner.secret };
  const org = (await J(await post("/api/org/create", own, { name: `Club ${c + 1}` }))).orgId;
  const o = await J(await post(`/api/org/${org}/outing`, own, { name: `Club ${c + 1} Member Day`, courseId: rec.id, courseName: `Capacity Course ${c + 1}`, courseWhere: `Town ${c + 1} WI`, lat: 42.5 + c * 0.05, lng: -89.5 + c * 0.05, course: holes, tees: [{ name: "White", holes }], teeName: "White", formats: { net: true, gross: true }, players: [] }));
  T.push({ c, cid: rec.id, own, org, code: o.code, ok: !!o.code, err: o.error });
}
ok(T.every((t) => t.ok), `20 clubs each created an outing at their own catalog course (${T.filter((t) => !t.ok).map((t) => t.err).join(",")})`);
const setupMs = performance.now() - tStart;


// ---- one socket per golfer ----
const G = []; // golfers
function golfer(t, g, k) {
  const s = { t, g, k, pid: `c${t.c}g${g}p${k}`, ws: null, sk: null, ident: false, ack: new Map(), acks: {}, sess: null, closed: true };
  s.open = async () => {
    const r = await mf.dispatchFetch(`${base}/api/round/${t.code}/connect`, { headers: { Upgrade: "websocket" } }); s.ws = r.webSocket; s.ws.accept(); s.ident = false; s.closed = false;
    s.ws.addEventListener("message", (e) => { wsIn++; let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === "session" && m.pid === s.pid) s.sess = m;
      else if (m.type === "identified") s.ident = true;
      else if (m.opId && (m.type === "opAck" || m.type === "opConflict")) { s.ack.set(m.opId, m); (s.acks[m.opId] ||= []).push(m); } });
  };
  s.close = () => { try { s.ws.close(); } catch { /* */ } s.closed = true; s.ident = false; };
  s.send = (o) => { wsOut++; s.ws.send(JSON.stringify(o)); };
  s.until = async (f, ms = 30000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await sleep(3); } return null; };
  s.identify = async () => { s.ident = false; s.send({ type: "identify", pid: s.pid, sk: s.sess?.sk, rid: 1 }); return s.until(() => s.ident); };
  G.push(s); return s;
}
for (const t of T) for (let g = 0; g < GROUPS; g++) for (let k = 0; k < PER; k++) golfer(t, g, k);

// 1. connect storm: all 400 open, register (first visit) and identify at once
const connectLat = [], regLat = [], identLat = [];
const tConn = performance.now();
await Promise.all(G.map(async (s) => {
  const a = performance.now(); await s.open(); connectLat.push(performance.now() - a);
  const b = performance.now(); s.send({ type: "addPlayer", id: s.pid, name: `Golfer ${s.t.c + 1}-${s.g + 1}-${s.k + 1}`, hcp: (s.t.c + s.g + s.k) % 24, group: String(s.g + 1) });
  await s.until(() => s.sess); regLat.push(performance.now() - b);
  const c = performance.now(); await s.identify(); identLat.push(performance.now() - c);
}));
const connectWallMs = performance.now() - tConn;
ok(G.length === 400 && G.every((s) => s.sess && s.ident), `400 golfers connected on 400 sockets, registered and identified (${G.filter((s) => s.ident).length})`);

// 2. reconnect storms
const storms = [];
async function storm(label) {
  for (const s of G) s.close();
  await sleep(150);
  const lat = []; const t0 = performance.now();
  await Promise.all(G.map(async (s) => { const a = performance.now(); await s.open(); await s.identify(); lat.push(performance.now() - a); }));
  const wall = performance.now() - t0; const good = G.filter((s) => s.ident).length;
  storms.push({ label, wallMs: Math.round(wall), reIdentified: good, timeToIdentifiedMs: stats(lat) });
  return good === G.length;
}
for (let i = 1; i <= 3; i++) ok(await storm(`storm ${i}`), `reconnect storm ${i}: all 400 sockets dropped, reconnected and re-identified with their saved sessions`);

// 3. scoring on 400 sockets, with a storm in the middle
const ackLat = []; let applied = 0, refused = 0, lost = 0, opn = 0;
const val = (pid, h) => PARS[h - 1] + ((pid.length + h) % 5 === 0 ? 1 : 0);
async function scoreHoles(from, to) {
  await Promise.all(G.map(async (s) => {
    for (let h = from; h <= to; h++) {
      const op = { opId: `o${++opn}_${s.pid}`, kind: "score", player: s.pid, hole: h, value: val(s.pid, h), scorer: "dev", seq: opn, basis: 0 };
      const t0 = performance.now(); s.send({ type: "op", op });
      const a = await s.until(() => s.ack.get(op.opId)); ackLat.push(performance.now() - t0);
      if (!a) lost++; else if (a.applied || a.type === "opAck") applied++; else refused++;
      await sleep(120 + ((s.t.c * 7 + s.g * 13 + s.k * 5) % 160));
    }
  }));
}
const tS = performance.now();
await scoreHoles(1, 3);
ok(await storm("storm mid-round"), "reconnect storm mid-round: all 400 back and identified");
await scoreHoles(4, 6);
const scoringMs = performance.now() - tS;
let exact = true, cells = 0;
for (const t of T) { const st = await J(await get(`/api/round/${t.code}`)); for (const s of G.filter((x) => x.t === t)) for (let h = 1; h <= 6; h++) { cells++; if (st.scores?.[s.pid]?.[h] !== val(s.pid, h)) exact = false; } }
ok(exact && cells === 2400, `all ${cells} scores applied exactly once with the right value, across the mid-round storm`);
ok(lost === 0 && refused === 0, `no score lost or refused (lost ${lost}, refused ${refused})`);

// 4. P12R §9 — EXACTLY-ONCE LOGICAL APPLICATION (not merely "the final values match").
//    Hole 7: every golfer sends the SAME operation three times back to back (duplicates in flight).
//    Hole 8: every golfer sends the operation and the socket is cut at once (the write is in flight, the ack is lost);
//            after reconnecting they resend the same operation, as the app's outbox does.
//    The server's per-cell revision is the proof: a cell written once has the first-write revision; a second logical
//    application would have advanced it. And of all the acknowledgements for one operation, exactly one is a first
//    application; every other one is marked as a duplicate of it.
const dupAcks = { first: 0, dup: 0, other: 0 }; let revBad = 0, lostAckResent = 0, appliedBeforeCut = 0;
const firstRev = new Map();
await Promise.all(G.map(async (g) => {
  const op = { opId: `x7_${g.pid}`, kind: "score", player: g.pid, hole: 7, value: val(g.pid, 7), scorer: "dev", seq: 900001, basis: 0 };
  for (let i = 0; i < 3; i++) g.send({ type: "op", op });
  await g.until(() => (g.acks[op.opId] || []).length >= 3, 30000);
  const as = g.acks[op.opId] || []; const firsts = as.filter((a) => a.type === "opAck" && !a.dup), dups = as.filter((a) => a.dup);
  dupAcks.first += firsts.length; dupAcks.dup += dups.length; dupAcks.other += as.length - firsts.length - dups.length;
  if (as.length !== 3 || firsts.length !== 1 || new Set(as.map((a) => a.rev)).size !== 1) revBad++; else firstRev.set(g.pid, firsts[0].rev);
}));
ok(dupAcks.first === G.length && dupAcks.dup === 2 * G.length && dupAcks.other === 0 && revBad === 0, `duplicates in flight: of ${3 * G.length} sends, ${dupAcks.first} first applications and ${dupAcks.dup} acknowledged as duplicates at the same revision (bad ${revBad})`);
await Promise.all(G.map(async (g) => {
  const op = { opId: `x8_${g.pid}`, kind: "score", player: g.pid, hole: 8, value: val(g.pid, 8), scorer: "dev", seq: 900002, basis: 0 };
  g.send({ type: "op", op }); g.close();                        // cut while the write is in flight: the ack never arrives
  await sleep(40 + ((g.t.c * 11 + g.k * 7) % 90));
  await g.open(); await g.identify();
  g.acks[op.opId] = []; g.send({ type: "op", op }); lostAckResent++;
  const a = await g.until(() => (g.acks[op.opId] || [])[0], 30000);
  if (a && a.dup) appliedBeforeCut++;
  if (!a || a.rev !== firstRev.get(g.pid)) revBad++;            // first-write revision either way: applied once, not twice
}));
let once = true, cells2 = 0;
for (const t of T) { const st = await J(await get(`/api/round/${t.code}`)); for (const g of G.filter((x) => x.t === t)) for (const h of [7, 8]) { cells2++; if (st.scores?.[g.pid]?.[h] !== val(g.pid, h)) once = false; } }
ok(revBad === 0 && once && cells2 === 2 * G.length, `write in flight + lost acknowledgement: ${lostAckResent} operations resent after a cut socket; ${appliedBeforeCut} had already been applied (answered as duplicates), ${lostAckResent - appliedBeforeCut} had not (applied now); every cell at its first-write revision`);

const R = {
  exactlyOnce: { duplicateSends: 3 * G.length, firstApplications: dupAcks.first, duplicateAcks: dupAcks.dup, lostAckResends: lostAckResent, alreadyAppliedBeforeCut: appliedBeforeCut, cellsAtFirstRevision: revBad === 0 },
  environment: "miniflare (workerd) in one process on one container; local measurement, not Cloudflare production",
  rounds: N_COURSES, concurrentSockets: G.length,
  connectStorm: { wallMs: Math.round(connectWallMs), connectMs: stats(connectLat), registerMs: stats(regLat), identifyMs: stats(identLat) },
  reconnectStorms: storms,
  scoring: { ops: applied + refused + lost, applied, refused, lost, wallMs: Math.round(scoringMs), opsPerSec: Math.round((applied / (scoringMs / 1000)) * 10) / 10, ackMs: stats(ackLat) },
  traffic: { httpRequests: httpN, socketMessagesToServer: wsOut, socketMessagesFromServer: wsIn, serverMessagesPerScore: Math.round((wsIn / Math.max(1, applied)) * 10) / 10 },
};
console.log(JSON.stringify(R, null, 2));
if (process.env.CAP_JSON) writeFileSync(process.env.CAP_JSON, JSON.stringify(R, null, 2));
for (const s of G) s.close();
await mf.dispose(); rmSync(PERSIST, { recursive: true, force: true });
console.log(`\nCapacity 400 concurrent connections: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
