// FINAL §J — one realistic MIXED capacity scenario on the REAL worker + Durable Objects in miniflare.
// LOCAL SIMULATION: one workerd process on one machine. Not Cloudflare's network, not a production measurement.
//
// Per course (CAPM_COURSES, default 20) there is one club tenant running, all at the same time:
//   Everyday Golf   one casual round, 4 golfers, one socket each
//   Outing          one club outing, 4 golfers (one group), one socket each
//   League night    one league (season + weekly schedule) and its round, 4 members; every card is filed to the league
//   Tournament      one club tournament, 4 registered accounts, one socket each, 2 spectators on the event socket
//   Ryder Cup       one Cup, 4 seated golfers, two singles matches, one socket each
//   Staff           the club owner polls the Course Management board
//   Clubhouse TV    one display: board list + one live socket per tournament board + pace board polls
// 20 courses x 20 golfers = 400 concurrent golfers on 400 sockets.
//
// Every golfer is a small model of the app's outbox: an operation keeps its id, is resent after a reconnect until it
// is acknowledged, and is never given a new id. The phases inject the faults:
//   A  holes 1-3    simultaneous scoring burst (all 400 at once)
//   B  holes 4-5    every operation is sent twice back to back (duplicate operations)
//   C  holes 6-7    every socket is cut right after the send (write in flight, acknowledgement lost), then resent
//   D  hole 8       reconnection storm (all sockets drop and return together), then score
//   E  holes 9-11   INDIVIDUAL OBJECT FAILURE: one scoring object in every five is aborted mid-burst (TEST_MODE seam
//                   /__abort -> DurableObjectState.abort()); its golfers reconnect and resend, the others carry on
//   F  holes 12-13  EXTERNAL PROVIDER OUTAGE: providers refuse (HTTP 599) and then fail at the network level while
//                   golfers score and other golfers search for courses / read weather / ask for hole maps
//   G  hole 14      WHOLE RUNTIME OUTAGE: the runtime is stopped and restarted from its saved storage
//   H  holes 15-18  finish; league cards filed (each twice: duplicate submission); cross-tenant attempts
// Verification is exact and independent: the expected card of every golfer is computed here from a formula the
// server never sees, and the final state of every object must equal it cell for cell (no lost score, no extra
// score); every acknowledgement of every operation must carry the cell's FIRST revision (a second logical
// application would have advanced it); every Cup match's revision counter must equal the number of cells written.
//
// Usage metering (TEST_MODE + DO_METER): Worker -> Durable Object requests by binding and path, storage calls of the
// scoring objects (roundStore stats), socket messages both ways by audience, HTTP requests, outbound provider calls.
//
// Run from greenside/:  npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//                       npx esbuild src/lib/spectDelta.ts --bundle --format=esm --outfile=spectdelta_bundle.mjs --log-level=error
//                       node worker/capacity_mixed_bench.mjs
// Env: CAPM_COURSES (20), CAPM_JSON=path (write the result), CAPM_BUNDLE (worker_bundle.mjs), CAPM_BASELINE=0 (skip
//      the clean per-round / per-display usage measurement).
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SpectTracker } from "../spectdelta_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), base = "http://localhost";
const N = Number(process.env.CAPM_COURSES || 20), HOLES = 18;
// How a phone reports its outbox to the round (syncReport, see worker/roundSync.ts):
//   settled     one report once the outbox is empty again (the app from FINAL §J on)
//   per-change  a report when a score is queued and another when it is acknowledged (the app before FINAL §J)
let REPORTS = process.env.CAPM_REPORTS === "per-change" ? "per-change" : "settled";
const BUNDLE = process.env.CAPM_BUNDLE || "worker_bundle.mjs";
const PERSIST = mkdtempSync(join(tmpdir(), "gs2capm-"));
const DO = (c) => ({ className: c, useSQLite: true });
// ---- external providers: every outbound request is counted by host; the mode decides how it fails ----
const outbound = { mode: "refuse", byHost: {}, total: 0 };
const outboundService = (req) => {
  let h = "?"; try { h = new URL(req.url).host; } catch { /* */ }
  outbound.total++; outbound.byHost[h] = (outbound.byHost[h] || 0) + 1;
  if (outbound.mode === "network") throw new Error("simulated network failure");
  return new Response("provider unavailable (bench)", { status: 599 });
};
const mkMf = () => new Miniflare({ modules: true, scriptPath: join(ROOT, BUNDLE), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", DO_METER: "1", GOLF_API_KEY: "bench-key", GOLFCORE_KEY: "bench-key" }, outboundService,
  durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mkMf(); await mf.ready;
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] * 10) / 10; };
const stats = (a) => ({ n: a.length, p50: pct(a, 50), p95: pct(a, 95), p99: pct(a, 99), max: a.length ? Math.round(a.reduce((m, x) => (x > m ? x : m), 0) * 10) / 10 : null });
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100;

// ---- counters ----
const C = { http: {}, wsOut: {}, wsIn: {}, wsInBytes: {} };
const bump = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
let ipn = 0; const fip = () => `198.18.${(ipn >> 8) % 250}.${(ipn++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { const v = JSON.parse(t); return v && typeof v === "object" && !Array.isArray(v) ? { s: r.status, ...v } : { s: r.status, _v: v }; } catch { return { s: r.status, _t: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const post = (p, a, b, h = {}, who = "setup") => { bump(C.http, who); return mf.dispatchFetch(base + p, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }); };
const get = (p, a, h = {}, who = "setup") => { bump(C.http, who); return mf.dispatchFetch(base + p, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } }); };
const acct = async (n) => { const d = await J(await post("/api/account/create", null, { name: n })); return { id: d.accountId, secret: d.secret, name: n }; };
const meter = async () => (await mf.dispatchFetch(`${base}/__dometer`)).json();
const meterReset = () => mf.dispatchFetch(`${base}/__dometer/reset`, { method: "POST" });
const roundNs = () => mf.getDurableObjectNamespace("GOLF_ROUND"), cupNs = () => mf.getDurableObjectNamespace("CUP_EVENT");
const roundDo = async (code, path, body) => { const ns = await roundNs(); return ns.get(ns.idFromName(code)).fetch("https://do/" + path, { method: "POST", body: JSON.stringify(body || {}) }); };
const storeStats = async (code, reset = false) => { try { const r = await roundDo(code, "__store", { stats: true, resetStats: reset }); return r.status === 200 ? (await r.json()).stats : null; } catch { return null; } };

// ---- the scorecard and the INDEPENDENT expected card ----
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const card = (k) => PARS.map((p, i) => ({ num: i + 1, par: p, si: SI[i], yards: (p === 3 ? 150 : p === 5 ? 500 : 360) + k }));
// golfer number u (0..399), hole h (1..18): par, with a spread of birdies, bogeys and doubles
const want = (u, h) => PARS[h - 1] + [0, 1, 0, -1, 0, 2, 1, 0][(u * 5 + h * 3) % 8];
const wantTotal = (u) => { let t = 0; for (let h = 1; h <= HOLES; h++) t += want(u, h); return t; };

// ================= setup =================
const tSetup = performance.now();
const T = [];
let un = 0; // golfer numbering
{ const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
  await Promise.all(Array.from({ length: N }, async (_, c) => {
    const holes = card(c), name = `Mixed Course ${c + 1}`, where = `Town ${c + 1} WI`, lat = 42.5 + c * 0.05, lng = -89.5 + c * 0.05;
    const rec = await (await ns.get(ns.idFromName("global")).fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name, where, holes, tees: [{ name: "White", holes }], defaultTee: "White", source: "provider", coordSrc: "provider", lat, lng }) })).json();
    const own = await acct(`Owner ${c + 1}`);
    const org = (await J(await post("/api/org/create", own, { name: `Club ${c + 1}` }))).orgId;
    const t = { c, cid: rec.id, own, org, name, where, lat, lng, holes, golfers: [] };
    // Everyday Golf
    t.every = (await J(await post("/api/round", null, { name: `Saturday four ${c + 1}`, courseName: name, courseWhere: where, courseId: rec.id, lat, lng, players: [], course: holes, formats: { net: true, gross: true } }))).code;
    // Outing
    t.outing = (await J(await post(`/api/org/${org}/outing`, own, { name: `Club ${c + 1} Member Day`, courseId: rec.id, courseName: name, courseWhere: where, lat, lng, course: holes, tees: [{ name: "White", holes }], teeName: "White", formats: { net: true, gross: true }, players: [] }))).code;
    // League: creator, season, weekly schedule, round
    { const ch = await acct(`Commissioner ${c + 1}`);
      const lg = await J(await post("/api/league/create", ch, { name: `Club ${c + 1} Tuesday`, tz: "UTC" }));
      const today = new Date().toISOString().slice(0, 10);
      const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
      const mon = addDays(today, -((new Date(today + "T12:00:00Z").getUTCDay() + 6) % 7));
      const LA = { "x-league-admin": lg.adminSecret, "x-league-client": "2" };
      const sv = await J(await post(`/api/league/${lg.code}/admin`, ch, { op: "season.save", season: { name: "Summer", start: addDays(mon, -7), end: addDays(mon, 20), format: "net", points: [10, 8, 6, 4], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true, schedule: { frequency: "weekly", playMode: "window", weekday: 2, partial: "include", holes: 18 }, play: { makeup: false, advance: false } } }, LA));
      const sid = sv.seasons?.[0]?.id;
      const ap = await J(await post(`/api/league/${lg.code}/admin`, ch, { op: "schedule.apply", seasonId: sid, schedule: { frequency: "weekly", playMode: "window", weekday: 2, partial: "include", holes: 18 } }, LA));
      const ev = (ap.events || []).find((e) => e.windowStart <= today && today <= e.windowEnd);
      const rc = (await J(await post("/api/round", null, { noClubAssist: true, name: `League night ${c + 1}`, courseName: name, players: [], course: holes, formats: { net: true }, handicapMode: "perHole" }))).code;
      t.league = { code: lg.code, ch, LA, today, sid, eventId: ev?.id, round: rc, members: [] };
    }
    // Tournament
    { const COURSE = { customCard: { reason: "capacity scorecard" }, id: "capm" + c, name, teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: holes.map((h) => h.yards), rating: 71.4, slope: 126 };
      const code = (await J(await post(`/api/org/${org}/tournament`, own, { cfg: { name: `Club ${c + 1} Open`, startsAt: Date.now() + 3600000, course: COURSE, format: "both", groupSize: 4, checkin: "off" } }))).code;
      await post(`/api/org/${org}/tournament/${code}/admin`, own, { action: "publish" });
      t.tour = { code, accts: [] };
    }
    // Ryder Cup
    { const ch = await acct(`Cup captain ${c + 1}`);
      const cup = await J(await post("/api/cup/create", ch, { name: `Club ${c + 1} Cup`, course: { customCard: { reason: "capacity scorecard" }, name, holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] })) } }));
      t.cup = { code: cup.code, adm: cup.adminToken, ch, matches: [] };
    }
    T[c] = t;
  }));
}
ok(T.every((t) => t.every && t.outing && t.league.code && t.league.eventId && t.league.round && t.tour.code && t.cup.code && t.cup.adm), `${N} clubs each created an everyday round, an outing, a league with this week's event, a tournament and a Cup`);

// ---- golfer devices ----
const G = [];        // all golfers
const ackLat = [];
// A scoring-object golfer (everyday / outing / league / tournament): GolfRound socket + outbox.
function roundGolfer(t, kind, code, k, creds) {
  const u = un++;
  const g = { u, t, kind, code, k, pid: creds ? creds.pid : `${kind[0]}${t.c}p${k}`, sk: creds ? creds.sk : null, dev: `bench-dev-${u}`, held: 0, ws: null, closed: true, ident: false, sess: null, acks: {}, sent: {}, reopen: 0 };
  g.report = () => g.send({ type: "syncReport", dev: g.dev, pend: g.held ? { [g.pid]: g.held } : {} });
  g.open = async () => {
    bump(C.http, "golfer-connect");
    const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect?caps=delta`, { headers: { Upgrade: "websocket", "cf-connecting-ip": fip() } });
    const ws = r.webSocket; if (!ws) { g.closed = true; return false; }
    ws.accept(); g.ws = ws; g.closed = false; g.ident = false;
    ws.addEventListener("message", (e) => { if (g.ws !== ws) return; const s = String(e.data); bump(C.wsIn, "golfer"); bump(C.wsInBytes, "golfer", s.length); let m; try { m = JSON.parse(s); } catch { return; }
      if (m.type === "session" && m.pid === g.pid) { g.sess = m; g.sk = m.sk; }
      else if (m.type === "identified") g.ident = true;
      else if (m.opId && (m.type === "opAck" || m.type === "opConflict")) (g.acks[m.opId] ||= []).push(m); });
    const gone = () => { if (g.ws === ws) { g.closed = true; g.ident = false; } };
    ws.addEventListener("close", gone); ws.addEventListener("error", gone);
    return true;
  };
  g.send = (o) => { bump(C.wsOut, "golfer"); try { g.ws.send(JSON.stringify(o)); return true; } catch { g.closed = true; return false; } };
  g.cut = () => { const w = g.ws; g.ws = null; g.closed = true; g.ident = false; try { w && w.close(); } catch { /* */ } };
  g.until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await sleep(4); } return null; };
  // like the app: identify carries the device id, and every (re)identify is followed by a sync report
  g.identify = async () => { g.ident = false; if (!g.send({ type: "identify", pid: g.pid, sk: g.sk, dev: g.dev, rid: 1 })) return false; const r = !!(await g.until(() => g.ident || g.closed, 20000)) && g.ident; if (r) g.report(); return r; };
  g.connect = async () => { for (let i = 0; i < 12; i++) { try { if (await g.open() && await g.identify()) return true; } catch { /* runtime restarting */ } g.cut(); await sleep(50 + i * 40); } return false; };
  g.op = (h) => ({ opId: `${g.kind}_${g.pid}_h${h}`, kind: "score", player: g.pid, hole: h, value: want(g.u, h), scorer: g.dev, seq: h, basis: 0 });
  g.isAck = (opId) => (g.acks[opId] || []).length > (g.sent[opId]?.seenAcks || 0);
  // deliver one operation the way the outbox does: same id, resend after every reconnect, until acknowledged
  g.deliver = async (h, opt = {}) => {
    const op = g.op(h); const st = (g.sent[op.opId] = { sends: 0, seenAcks: 0 }); const t0 = performance.now();
    g.held = 1;
    for (let attempt = 0; attempt < 12; attempt++) {
      if (g.closed) { g.reopen++; if (!(await g.connect())) continue; }
      st.seenAcks = (g.acks[op.opId] || []).length;
      const copies = attempt === 0 && opt.dup ? opt.dup : 1;
      let sentOk = true; for (let i = 0; i < copies; i++) { st.sends++; sentOk = g.send({ type: "op", op }) && sentOk; }
      if (attempt === 0 && REPORTS === "per-change") g.report();
      if (attempt === 0 && opt.cut) { g.cut(); await sleep(20 + (g.u % 60)); continue; }       // the acknowledgement is lost with the socket
      if (!sentOk) continue;
      const got = await g.until(() => g.isAck(op.opId)  || g.closed, 15000);
      if (g.isAck(op.opId)) { if (opt.dup) await g.until(() => (g.acks[op.opId] || []).length >= st.seenAcks + copies || g.closed, 4000); ackLat.push(performance.now() - t0); g.held = 0; g.report(); return true; }
      if (!got) g.cut();                                                                           // no answer: drop the socket and retry
    }
    return false;
  };
  G.push(g); t.golfers.push(g); return g;
}
// A Cup golfer: CupEvent socket; credentials travel with each message (ptoken), so a reconnect needs no handshake.
function cupGolfer(t, k) {
  const u = un++;
  const g = { u, t, kind: "cup", code: t.cup.code, k, id: `g_c${t.c}k${k}_cupseat`, tok: null, matchId: null, ws: null, closed: true, acks: {}, sent: {}, msgs: [], reopen: 0 };
  g.open = async () => {
    bump(C.http, "golfer-connect");
    const r = await mf.dispatchFetch(`${base}/api/cup/${g.code}`, { headers: { Upgrade: "websocket", "cf-connecting-ip": fip() } });
    const ws = r.webSocket; if (!ws) { g.closed = true; return false; }
    ws.accept(); g.ws = ws; g.closed = false;
    ws.addEventListener("message", (e) => { if (g.ws !== ws) return; const s = String(e.data); bump(C.wsIn, "golfer"); bump(C.wsInBytes, "golfer", s.length); let m; try { m = JSON.parse(s); } catch { return; }
      if (m.type === "youare") g.tok = m.token;
      if (m.type === "ack" && m.reqId) (g.acks[m.reqId] ||= []).push(m); });
    const gone = () => { if (g.ws === ws) g.closed = true; };
    ws.addEventListener("close", gone); ws.addEventListener("error", gone);
    return true;
  };
  g.send = (o) => { bump(C.wsOut, "golfer"); try { g.ws.send(JSON.stringify(o)); return true; } catch { g.closed = true; return false; } };
  g.cut = () => { const w = g.ws; g.ws = null; g.closed = true; try { w && w.close(); } catch { /* */ } };
  g.until = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await sleep(4); } return null; };
  g.connect = async () => { for (let i = 0; i < 12; i++) { try { if (await g.open()) return true; } catch { /* */ } await sleep(50 + i * 40); } return false; };
  g.isAck = (opId) => (g.acks[opId] || []).length > (g.sent[opId]?.seenAcks || 0);
  g.deliver = async (h, opt = {}) => {
    const opId = `cup_${g.id}_h${h}`;
    const msg = { type: "score", matchId: g.matchId, slot: g.id, hole: h - 1, value: want(g.u, h), opId, reqId: opId, ptoken: g.tok, scorer: "dev" + g.u, seq: h, basis: 0 };
    const st = (g.sent[opId] = { sends: 0, seenAcks: 0 }); const t0 = performance.now();
    for (let attempt = 0; attempt < 12; attempt++) {
      if (g.closed) { g.reopen++; if (!(await g.connect())) continue; }
      st.seenAcks = (g.acks[opId] || []).length;
      const copies = attempt === 0 && opt.dup ? opt.dup : 1;
      let sentOk = true; for (let i = 0; i < copies; i++) { st.sends++; sentOk = g.send(msg) && sentOk; }
      if (attempt === 0 && opt.cut) { g.cut(); await sleep(20 + (g.u % 60)); continue; }
      if (!sentOk) continue;
      const got = await g.until(() => g.isAck(opId)  || g.closed, 15000);
      if (g.isAck(opId)) { if (opt.dup) await g.until(() => (g.acks[opId] || []).length >= st.seenAcks + copies || g.closed, 4000); ackLat.push(performance.now() - t0); return true; }
      if (!got) g.cut();
    }
    return false;
  };
  G.push(g); t.golfers.push(g); return g;
}

// ---- register everybody (the connect storm): 400 golfers join at once ----
const regLat = [];
const tJoin = performance.now();
await Promise.all(T.map(async (t) => {
  // everyday, outing, league round: join on the socket (addPlayer -> session), then identify
  const joiners = [];
  for (const [kind, code] of [["every", t.every], ["outing", t.outing], ["league", t.league.round]]) for (let k = 0; k < 4; k++) joiners.push(roundGolfer(t, kind, code, k, null));
  await Promise.all(joiners.map(async (g) => {
    const a = performance.now(); await g.open();
    g.send({ type: "addPlayer", id: g.pid, name: `Golfer ${t.c + 1}-${g.kind}-${g.k + 1}`, hcp: (g.u * 3) % 24, group: "1" });
    await g.until(() => g.sess, 30000); regLat.push(performance.now() - a);
    await g.identify();
  }));
  // league members: a GS2 account each, joined to the league
  for (const g of t.golfers.filter((x) => x.kind === "league")) { const a = await acct(`Member ${t.c + 1}-${g.k + 1}`); const j = await J(await post(`/api/league/${t.league.code}/join`, a, { name: a.name })); g.acct = a; g.member = j; t.league.members.push(g); }
  // tournament: four accounts register, the organiser draws and starts, each golfer takes their seat
  for (let k = 0; k < 4; k++) { const a = await acct(`Entrant ${t.c + 1}-${k + 1}`); const rr = await J(await post(`/api/tournament/${t.tour.code}/register`, a, { name: a.name, hcpIndex: (k * 7 + t.c) % 28 })); t.tour.accts.push({ a, pid: rr.pid }); }
  const adm = async (b) => J(await post(`/api/org/${t.org}/tournament/${t.tour.code}/admin`, t.own, b));
  t.tour.drawn = (await adm({ action: "drawGroups", order: "registration" })).groups; t.tour.started = (await adm({ action: "start" })).ok;
  await post(`/api/org/${t.org}/tournament/${t.tour.code}/share`, t.own, { action: "settings", display: true });
  t.tvKey = (await J(await post(`/api/org/${t.org}/tv-key`, t.own, {}))).key;
  await Promise.all(t.tour.accts.map(async (e, k) => { const a = performance.now(); const pl = await J(await post(`/api/tournament/${t.tour.code}/play`, e.a, {}, {}, "golfer")); const g = roundGolfer(t, "tour", t.tour.code, k, { pid: pl.pid, sk: pl.sk }); g.acct = e.a; await g.open(); await g.identify(); regLat.push(performance.now() - a); }));
  // Cup: the captain seats four golfers on their own devices, two singles matches
  { const cu = t.cup; const admin = cupGolfer(t, 99); G.pop(); t.golfers.pop(); un--; cu.admin = admin; await admin.open();
    const A = (o) => admin.send({ ...o, token: cu.adm });
    A({ type: "meta", method: "gross" });
    const seats = []; for (let k = 0; k < 4; k++) seats.push(cupGolfer(t, k));
    await Promise.all(seats.map(async (g) => { const a = performance.now(); await g.open(); g.send({ type: "join", id: g.id, name: `Cup ${t.c + 1}-${g.k + 1}`, hcp: 4 + g.k * 3, token: cu.adm, nonce: "nonce_" + g.id + "_abcdefghijklmn" }); await g.until(() => g.tok, 30000); regLat.push(performance.now() - a); }));
    for (const g of seats) A({ type: "rosterUpdate", id: g.id, team: g.k % 2 ? "B" : "A" });
    A({ type: "sessionAdd", name: "Singles", format: "singles" });
    const st1 = await (async () => { for (let i = 0; i < 400; i++) { const s = await J(await get(`/api/cup/${cu.code}`)); if ((s.sessions || []).length === 1 && (s.roster || []).filter((p) => p.team).length === 4) return s; await sleep(15); } return null; })();
    const sidd = st1?.sessions?.[0]?.id;
    A({ type: "matchAdd", sessionId: sidd, sideA: [seats[0].id], sideB: [seats[1].id] });
    A({ type: "matchAdd", sessionId: sidd, sideA: [seats[2].id], sideB: [seats[3].id] });
    const st2 = await (async () => { for (let i = 0; i < 400; i++) { const s = await J(await get(`/api/cup/${cu.code}`)); if ((s.matches || []).length === 2) return s; await sleep(15); } return null; })();
    for (const m of st2?.matches || []) { cu.matches.push(m.id); for (const g of seats) if (m.sideA.includes(g.id) || m.sideB.includes(g.id)) g.matchId = m.id; }
    admin.cut();
  }
}));
const joinMs = performance.now() - tJoin;
const roundG = G.filter((g) => g.kind !== "cup"), cupG = G.filter((g) => g.kind === "cup");
ok(G.length === N * 20 && new Set(G.map((g) => g.u)).size === G.length, `${N * 20} golfers created, one device each (${G.length})`);
ok(roundG.every((g) => g.ident && g.sk), `every everyday / outing / league / tournament golfer holds a session and is identified (${roundG.filter((g) => g.ident).length}/${roundG.length})`);
ok(cupG.every((g) => g.tok && g.matchId), `every Cup golfer is seated in a singles match (${cupG.filter((g) => g.tok && g.matchId).length}/${cupG.length})`);
ok(T.every((t) => t.tour.drawn === 1 && t.tour.started && t.tvKey), "every tournament drew its group and started; every club has a display key");
const setupMs = performance.now() - tSetup;

// ---- spectators (2 per tournament, event socket) and clubhouse displays (1 per club) ----
const viewers = [];
function liveSock(kind, path, protos, refresh) {
  const v = { kind, ws: null, closed: true, tr: new SpectTracker(), data: null, frames: 0, snaps: 0, bye: null };
  v.open = async () => {
    const pr = await protos(); if (!pr) return false;
    bump(C.http, kind + "-connect");
    const res = await mf.dispatchFetch(base + path, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": pr.join(", "), "cf-connecting-ip": fip() } });
    v.status = res.status; const ws = res.webSocket; if (!ws) return false;
    ws.accept(); v.ws = ws; v.closed = false; v.tr = new SpectTracker(); v.data = null; v.bye = null;
    ws.addEventListener("message", (e) => { if (v.ws !== ws) return; const s = String(e.data); bump(C.wsIn, kind); bump(C.wsInBytes, kind, s.length); v.frames++; let m; try { m = JSON.parse(s); } catch { return; }
      if (m.t === "bye") { v.bye = m.why; return; } if (m.t === "snap") v.snaps++;
      const r = v.tr.onFrame(m); if (r.resync) { bump(C.wsOut, kind); try { ws.send(JSON.stringify({ t: "snap" })); } catch { /* */ } } if (r.data) v.data = r.data; });
    const gone = () => { if (v.ws === ws) v.closed = true; };
    ws.addEventListener("close", gone); ws.addEventListener("error", gone);
    return true;
  };
  v.ensure = async () => { for (let i = 0; i < 10 && (v.closed || v.bye); i++) { try { if (refresh) await refresh(); if (await v.open()) break; } catch { /* */ } await sleep(80 + i * 60); } const t0 = Date.now(); while (!v.data && Date.now() - t0 < 15000) await sleep(10); return !!v.data; };
  viewers.push(v); return v;
}
await Promise.all(T.map(async (t) => {
  t.spect = [];
  for (let i = 0; i < 2; i++) {
    const sp = { ticket: null };
    const read = async () => { const d = await J(await get(`/api/tournament/${t.tour.code}`, null, {}, "spectator")); if (d.live) sp.ticket = d.live; return d; };
    const v = liveSock("spectator", `/api/tournament/${t.tour.code}/live`, async () => { if (!sp.ticket || sp.ticket.exp < Date.now() + 5000) await read(); return sp.ticket ? ["gs2-spect.1", "t." + sp.ticket.t] : null; }, async () => { sp.ticket = null; });
    await v.ensure(); t.spect.push(v);
  }
  // the display: board list over HTTP (ClubTv re-reads it every 5 min), one socket per board, pace board over HTTP
  const tt = await J(await get(`/api/org/${t.org}/tv-tour`, null, { "x-tv-key": t.tvKey }, "tv"));
  t.tvSid = tt.boards?.[0]?.sid;
  t.tv = liveSock("tv", `/api/org/${t.org}/tv-live`, async () => ["gs2-spect.1", "k." + t.tvKey, "s." + t.tvSid]);
  await t.tv.ensure();
}));
ok(T.every((t) => t.spect.every((v) => v.data) && t.tv.data && /^[0-9a-f]{20}$/.test(t.tvSid || "")), `${N * 2} spectators and ${N} clubhouse displays hold a live snapshot`);

// staff board + display pace board polling for the whole day (compressed: every 1.5 s here; the app polls every 20 s / 60 s)
let polling = false; const boardLat = [], tvLat = []; let pollers = [];
const startPolling = () => { polling = true; pollers = T.flatMap((t) => [
  (async () => { await sleep((t.c * 71) % 1500); while (polling) { const a = performance.now(); try { const r = await get(`/api/org/${t.org}/board`, t.own, {}, "staff"); const x = await r.text(); if (r.status === 200) { boardLat.push(performance.now() - a); t.lastBoard = x; } } catch { /* restarting */ } await sleep(1500); } })(),
  (async () => { await sleep((t.c * 113) % 1500); while (polling) { const a = performance.now(); try { const r = await get(`/api/org/${t.org}/tv`, null, { "x-tv-key": t.tvKey }, "tv"); await r.text(); if (r.status === 200) tvLat.push(performance.now() - a); } catch { /* */ } await sleep(1500); } })(),
]); };
const stopPolling = async () => { polling = false; await Promise.all(pollers); };

// ---- usage accounting per phase ----
const phases = {}; let phaseT = performance.now(), snapC = JSON.stringify(C), snapOut = outbound.total;
const allRoundCodes = () => T.flatMap((t) => [t.every, t.outing, t.league.round, t.tour.code]);
const sumStore = async (reset) => { const tot = {}; for (const code of allRoundCodes()) { const s = await storeStats(code, reset); if (s) for (const [k, v] of Object.entries(s)) if (typeof v === "number") tot[k] = (tot[k] || 0) + v; } return tot; };
async function mark(name, extra = {}) {
  const m = await meter(); await meterReset(); const st = await sumStore(true);
  const before = JSON.parse(snapC), d = {};
  for (const k of Object.keys(C)) { d[k] = {}; for (const [kk, v] of Object.entries(C[k])) { const dv = v - (before[k]?.[kk] || 0); if (dv) d[k][kk] = dv; } }
  phases[name] = { ms: Math.round(performance.now() - phaseT), doRequests: m.total, doByBinding: m.byBinding, doByPath: m.byPath, http: d.http, wsToServer: d.wsOut, wsFromServer: d.wsIn, wsFromServerBytes: d.wsInBytes,
    roundStorage: { putCalls: st.putCalls || 0, putKeys: st.putKeys || 0, getCalls: st.getCalls || 0, getKeys: st.getKeys || 0, deleteCalls: st.deleteCalls || 0, listCalls: st.listCalls || 0 }, outboundProviderRequests: outbound.total - snapOut, ...extra };
  phaseT = performance.now(); snapC = JSON.stringify(C); snapOut = outbound.total;
}
await mark("setup+join");

// ================= the round =================
const failed = [];
const play = async (holes, opt = {}, only = G) => { for (const h of holes) { const res = await Promise.all(only.map((g) => g.deliver(h, typeof opt === "function" ? opt(g, h) : opt))); res.forEach((r, i) => { if (!r) failed.push(`${only[i].kind}:${only[i].u}:h${h}`); }); } };
startPolling();
const tPlay = performance.now();

// A — simultaneous scoring burst
await play([1, 2, 3]);
await mark("A burst");

// B — duplicate operations: each sent twice back to back
await play([4, 5], { dup: 2 });
await mark("B duplicates");

// C — write in flight + lost acknowledgement: socket cut right after the send, operation resent on a new socket
await play([6, 7], { cut: true });
await mark("C lost-ack");

// D — reconnection storm: everybody drops and returns together (golfers, spectators, displays), then scores
const stormLat = [];
{ for (const g of G) g.cut(); for (const v of viewers) { try { v.ws && v.ws.close(); } catch { /* */ } v.closed = true; }
  await sleep(150);
  const res = await Promise.all([...G.map(async (g) => { const a = performance.now(); const r = await g.connect(); stormLat.push(performance.now() - a); return r; }), ...viewers.map((v) => { v.data = null; return v.ensure(); })]);
  ok(res.every(Boolean), `reconnection storm: all ${G.length} golfers, ${N * 2} spectators and ${N} displays dropped and came back together (${res.filter(Boolean).length}/${res.length})`);
}
await play([8]);
await mark("D reconnect storm");

// E — individual object failure mid-burst: one scoring object in five is aborted while its golfers are writing
const victims = [];
{ const kinds = ["every", "outing", "league", "tour", "cup"];
  T.forEach((t) => { const kind = kinds[t.c % 5]; victims.push({ t, kind, code: kind === "every" ? t.every : kind === "outing" ? t.outing : kind === "league" ? t.league.round : kind === "tour" ? t.tour.code : t.cup.code }); });
  const abortOne = async (v) => { try { if (v.kind === "cup") { const ns = await cupNs(); await ns.get(ns.idFromName(v.code)).fetch("https://do/__abort", { method: "POST" }); } else await roundDo(v.code, "__abort"); } catch { /* the object died answering: that is the point */ } v.aborts = (v.aborts || 0) + 1; };
  const hit = new Set(victims.map((v) => v.code)); const re0 = new Map(G.map((g) => [g, g.reopen]));
  for (const h of [9, 10, 11]) {
    const p = play([h]);
    await Promise.all(victims.map(async (v) => { await sleep(3 + (v.t.c * 7) % 25); await abortOne(v); }));   // while the hole's writes are in flight
    await p;
  }
  const hitG = G.filter((g) => hit.has(g.code)), otherG = G.filter((g) => !hit.has(g.code));
  const reopened = hitG.reduce((a, g) => a + g.reopen - re0.get(g), 0), others = otherG.reduce((a, g) => a + g.reopen - re0.get(g), 0);
  ok(victims.every((v) => v.aborts === 3), `individual object failure: ${victims.length} scoring objects (everyday, outing, league, tournament and Cup alike) were aborted three times mid-burst`);
  ok(hitG.length === victims.length * 4 && hitG.every((g) => g.reopen - re0.get(g) >= 1) && others === 0, `individual object failure: all ${hitG.length} golfers of the aborted objects lost their socket and reconnected (${reopened} reconnects); the ${otherG.length} golfers on other objects were not disconnected (${others})`);
  phases._abort = { objectsAborted: victims.length, abortsEach: 3, golfersOnAbortedObjects: hitG.length, reconnectsByTheirGolfers: reopened, reconnectsByOtherGolfers: others };
  // spectators / displays of an aborted tournament lose their socket too: they come back to a fresh snapshot
  const back = await Promise.all(viewers.map((v) => v.ensure())); ok(back.every(Boolean), "every spectator and display is live again after the object failures");
}
await mark("E object failures");

// F — external provider outage while golfers score: providers refuse, then fail at the network level
const provider = { calls: [], statuses: {} };
{ const before = outbound.total;
  const probe = async (label, p) => { const a = performance.now(); let s; try { const r = await get(p, null, {}, "golfer"); s = r.status; await r.text(); } catch { s = "threw"; } provider.calls.push({ label, status: s, ms: Math.round(performance.now() - a) }); bump(provider.statuses, `${label}:${s}`); };
  const probes = (tag) => Promise.all(T.map(async (t) => {
    await probe(`${tag} course search`, `/api/courses/search?q=${encodeURIComponent("Nowhere Links " + tag + t.c)}&lat=${t.lat}&lng=${t.lng}`);
    await probe(`${tag} weather`, `/api/weather?lat=${t.lat}&lng=${t.lng}`);
    await probe(`${tag} saved course`, `/api/courses/${t.cid}`);
  }));
  outbound.mode = "refuse"; { const p = play([12]); await probes("refused"); await p; }
  outbound.mode = "network"; { const p = play([13]); await probes("network-down"); await p; }
  outbound.mode = "refuse";
  provider.outbound = outbound.total - before; provider.byHost = { ...outbound.byHost };
  const saved = provider.calls.filter((c) => c.label.endsWith("saved course"));
  ok(saved.length === 2 * N && saved.every((c) => c.status === 200), `provider outage: every saved course still opens from GS2's own catalog (${saved.filter((c) => c.status === 200).length}/${saved.length})`);
  ok(provider.calls.every((c) => c.status !== "threw" && c.status < 500 || c.status === 502 || c.status === 503 || c.status === 504), `provider outage: no request crashed the Worker (statuses ${JSON.stringify(provider.statuses)})`);
}
await mark("F provider outage");

// G — whole runtime outage and restart from persisted storage, then one hole
await stopPolling();
const gBefore = {}; for (const t of T) for (const code of [t.every, t.outing, t.league.round]) gBefore[code] = JSON.stringify((await J(await get(`/api/round/${code}`))).scores || {});
const tDown = performance.now();
for (const g of G) g.cut(); for (const v of viewers) v.closed = true;
await mf.dispose(); await sleep(400);
mf = mkMf(); await mf.ready;
const tUp = performance.now();
{ const res = await Promise.all(G.map((g) => g.connect())); const recMs = performance.now() - tUp;
  ok(res.every(Boolean), `runtime outage: after the restart all ${G.length} golfers reconnected and identified with their saved sessions (${res.filter(Boolean).length})`);
  let kept = true; for (const [code, s] of Object.entries(gBefore)) if (JSON.stringify((await J(await get(`/api/round/${code}`))).scores || {}) !== s) kept = false;
  ok(kept, "runtime outage: every score entered before it is still there after it");
  phases._outage = { outageMs: Math.round(tUp - tDown), reconnectAllGolfersMs: Math.round(recMs) };
  const back = await Promise.all(viewers.map((v) => { v.data = null; return v.ensure(); })); ok(back.every(Boolean), "runtime outage: every spectator and display reconnected to a fresh snapshot");
}
await meterReset(); startPolling();
await play([14]);
await mark("G runtime restart");

// H — finish the round
await play([15, 16, 17, 18]);
const playMs = performance.now() - tPlay;
await stopPolling();
await sleep(1200); // spectator / display frames are batched by the hub (flush gap)
await mark("H finish");
ok(failed.length === 0, `every operation was acknowledged in the end (${failed.length} gave up: ${failed.slice(0, 5).join(" ")})`);

// league: every member files their card, twice (the second is a duplicate submission with the same idempotency key)
const leagueOut = { filed: 0, replayed: 0, bad: [] };
await Promise.all(T.map(async (t) => { for (const g of t.league.members) {
  const H = { "x-league-token": g.member.memberToken };
  const body = { roundCode: t.league.round, localDate: t.league.today, asPlayerId: g.pid, playerKey: g.sk, idem: `idem-${g.pid}` };
  const a = await J(await post(`/api/league/${t.league.code}/submit`, g.acct, body, H, "golfer"));
  const b = await J(await post(`/api/league/${t.league.code}/submit`, g.acct, body, H, "golfer"));
  if (a.ok && !a.replayed) leagueOut.filed++; else leagueOut.bad.push(`${g.pid}:${a.s}:${a.error}:${JSON.stringify(a.golfers || a.message || "")}`);
  if (b.ok && b.replayed === true) leagueOut.replayed++; else leagueOut.bad.push(`${g.pid}:dup:${b.s}:${b.error}`);
} }));
await mark("league filing");

// ================= verification: final state == independently computed expected state =================
let cells = 0, wrong = 0, extra = 0; const wrongEx = [];
const roundState = {};
for (const t of T) for (const [kind, code] of [["every", t.every], ["outing", t.outing], ["league", t.league.round]]) {
  const st = await J(await get(`/api/round/${code}`)); roundState[code] = st;
  const mine = t.golfers.filter((g) => g.kind === kind);
  for (const g of mine) for (let h = 1; h <= HOLES; h++) { cells++; if (st.scores?.[g.pid]?.[h] !== want(g.u, h)) { wrong++; if (wrongEx.length < 5) wrongEx.push(`${code}/${g.pid}/h${h}=${st.scores?.[g.pid]?.[h]} want ${want(g.u, h)}`); } }
  const pids = new Set(mine.map((g) => g.pid));
  for (const [pid, row] of Object.entries(st.scores || {})) { if (!pids.has(pid)) extra += Object.keys(row).length; else extra += Object.keys(row).filter((h) => !(Number(h) >= 1 && Number(h) <= HOLES)).length; }
  if ((st.players || []).length !== 4) extra++;
}
ok(cells === N * 12 * HOLES && wrong === 0, `everyday / outing / league rounds: all ${cells} cells equal the independently computed card (${wrong} wrong ${wrongEx.join("; ")})`);
ok(extra === 0, `and hold no score, player or hole that was never entered (${extra} extra)`);
// tournaments: the organiser's export of the round (scores by player) and the public board totals
let tCells = 0, tWrong = 0, tBoardBad = 0; const tEx = [];
for (const t of T) {
  const ns = await roundNs(); const st = await (await ns.get(ns.idFromName(t.tour.code)).fetch("https://do/state")).json().catch(() => ({}));
  const mine = t.golfers.filter((g) => g.kind === "tour");
  for (const g of mine) for (let h = 1; h <= HOLES; h++) { tCells++; if (st.scores?.[g.pid]?.[h] !== want(g.u, h)) { tWrong++; if (tEx.length < 5) tEx.push(`${t.tour.code}/${g.pid}/h${h}=${st.scores?.[g.pid]?.[h]}`); } }
  if (Object.keys(st.scores || {}).length !== 4 || Object.values(st.scores || {}).some((r) => Object.keys(r).length !== HOLES)) tWrong++;
  // public board (what every spectator and display shows): gross board rows = the expected gross totals, all through 18
  const view = await J(await get(`/api/tournament/${t.tour.code}`));
  const gross = (view.boards || []).find((b) => /gross/i.test(b.key || b.name || b.title || "")) || (view.boards || [])[0];
  const rows = (gross?.rows || []);
  const expect = mine.map((g) => wantTotal(g.u)).sort((a, b) => a - b);
  const got = rows.map((r) => Number(r.gross ?? r.total ?? r.strokes)).sort((a, b) => a - b);
  t.tour.board = { rows: rows.length, thru: rows.map((r) => String(r.thru)), got, expect };
  if (rows.length !== 4 || JSON.stringify(got) !== JSON.stringify(expect) || !rows.every((r) => String(r.thru) === "18" || String(r.thru) === "F")) tBoardBad++;
}
ok(tCells === N * 4 * HOLES && tWrong === 0, `tournaments: all ${tCells} cells equal the expected card and nothing else was written (${tWrong} wrong ${tEx.join("; ")})`);
ok(tBoardBad === 0, `tournaments: every public gross board shows four finished golfers with the expected totals (${tBoardBad} bad; e.g. ${JSON.stringify(T[0].tour.board)})`);
// spectators and displays converge on that same board
{ let bad = 0; for (const t of T) { const view = await J(await get(`/api/tournament/${t.tour.code}`)); const key = (d) => JSON.stringify((d?.boards || []).map((b) => (b.rows || []).map((r) => [r.name, r.thru, r.gross ?? r.total ?? null, r.net ?? null, r.pos ?? null])));
    for (const v of t.spect) { const okv = await (async () => { for (let i = 0; i < 300; i++) { if (key(v.data) === key(view)) return true; await sleep(10); } return false; })(); if (!okv) bad++; }
    const tt = await J(await get(`/api/org/${t.org}/tv-tour`, null, { "x-tv-key": t.tvKey })); const rowsKey = (b) => JSON.stringify((b?.rows || []).map((r) => [r.name, r.thru, r.gross ?? r.total ?? null, r.net ?? null, r.pos ?? null]));
    const hb = (tt.boards || [])[0]; const lb = (t.tv.data?.boards || [])[0] || t.tv.data;
    const okt = await (async () => { for (let i = 0; i < 300; i++) { const cur = (t.tv.data?.boards || [])[0]; if (cur && hb?.boards ? JSON.stringify(t.tv.data.boards.map(rowsKey)) === JSON.stringify(hb.boards.map(rowsKey)) : rowsKey(lb) === rowsKey(hb)) return true; await sleep(10); } return false; })(); if (!okt) bad++; }
  ok(bad === 0, `synchronisation: all ${N * 2} spectator sockets and ${N} display sockets show the same final board as a fresh read (${bad} differ)`); }
// Cups: scores exact, and the match revision counter equals the number of cells written (36): nothing applied twice
let cCells = 0, cWrong = 0, cRevBad = 0; const cEx = [];
for (const t of T) { const st = await J(await get(`/api/cup/${t.cup.code}`));
  for (const m of st.matches || []) { const pl = t.golfers.filter((g) => g.kind === "cup" && g.matchId === m.id);
    for (const g of pl) for (let h = 1; h <= HOLES; h++) { cCells++; if (m.scores?.[g.id]?.[h - 1] !== want(g.u, h)) { cWrong++; if (cEx.length < 5) cEx.push(`${t.cup.code}/${g.id}/h${h}=${m.scores?.[g.id]?.[h - 1]}`); } }
    if (Object.keys(m.scores || {}).length !== 2 || m.rev !== 2 * HOLES) { cRevBad++; if (cEx.length < 5) cEx.push(`${t.cup.code} match rev ${m.rev} slots ${Object.keys(m.scores || {}).length}`); } }
  if ((st.matches || []).length !== 2) cRevBad++; }
ok(cCells === N * 4 * HOLES && cWrong === 0, `Ryder Cups: all ${cCells} cells equal the expected card (${cWrong} wrong ${cEx.join("; ")})`);
ok(cRevBad === 0, `Ryder Cups: every match was written exactly ${2 * HOLES} times (revision counter = cells), despite duplicates, cuts, aborts and restarts (${cRevBad} bad ${cEx.join("; ")})`);
// exactly-once, per operation: every acknowledgement carries the cell's first revision; first applications <= 1
{ let ops = 0, firstApps = 0, noFirstSeen = 0, multiFirst = 0, revNot1 = 0, refused = 0, dupAcks = 0, sends = 0;
  for (const g of roundG) for (let h = 1; h <= HOLES; h++) { const id = g.op(h).opId, as = g.acks[id] || []; ops++; sends += g.sent[id]?.sends || 0;
    const first = as.filter((a) => a.type === "opAck" && a.applied === true).length; firstApps += first; if (first > 1) multiFirst++; if (first === 0) noFirstSeen++;
    dupAcks += as.filter((a) => a.dup).length; if (as.some((a) => a.type !== "opAck" || (!a.applied && !a.dup))) refused++; if (as.some((a) => a.rev !== 1)) revNot1++; }
  ok(ops === roundG.length * HOLES && multiFirst === 0 && revNot1 === 0 && refused === 0, `exactly-once (scoring objects): ${ops} operations sent ${sends} times; no operation was applied twice, none refused, and every one of the ${firstApps + dupAcks} acknowledgements carries the cell's first revision (applied twice ${multiFirst}, later revision ${revNot1}, refused ${refused})`);
  let cOps = 0, cSends = 0, cOk1 = 0, cMulti = 0, cRef = 0, cDup = 0;
  for (const g of cupG) for (let h = 1; h <= HOLES; h++) { const id = `cup_${g.id}_h${h}`, as = g.acks[id] || []; cOps++; cSends += g.sent[id]?.sends || 0;
    const first = as.filter((a) => a.ok && !a.dup && !a.same).length; cOk1 += first; if (first > 1) cMulti++; cDup += as.filter((a) => a.ok && (a.dup || a.same)).length; if (as.some((a) => !a.ok)) cRef++; }
  ok(cOps === cupG.length * HOLES && cMulti === 0 && cRef === 0, `exactly-once (Cups): ${cOps} operations sent ${cSends} times; none applied twice, none refused (${cOk1} first applications seen, ${cDup} answered as already applied)`);
  phases._exactlyOnce = { scoringObjects: { operations: ops, sends, firstApplicationsSeen: firstApps, firstApplicationAckLost: noFirstSeen, duplicateAcks: dupAcks, appliedTwice: multiFirst, ackAtLaterRevision: revNot1, refused }, cups: { operations: cOps, sends: cSends, firstApplicationsSeen: cOk1, answeredAsAlreadyApplied: cDup, appliedTwice: cMulti, refused: cRef } };
}
// leagues: each event holds exactly its four cards, each with the expected gross total
{ let bad = 0; const ex = [];
  for (const t of T) { const st = await J(await get(`/api/league/${t.league.code}/state`, t.league.ch, t.league.LA)); const ev = (st.events || []).find((e) => e.id === t.league.eventId); const res = ev?.results || {};
    if (Object.keys(res).length !== 4) { bad++; ex.push(`${t.league.code}: ${Object.keys(res).length} cards`); continue; }
    for (const g of t.league.members) { const r = res[g.member.memberId]; const tot = r && (r.gross ?? r.total ?? (Array.isArray(r.scores) ? r.scores.reduce((a, b) => a + (b || 0), 0) : Array.isArray(r.holes) ? r.holes.reduce((a, b) => a + (Number(b?.strokes ?? b) || 0), 0) : null));
      if (tot !== wantTotal(g.u)) { bad++; if (ex.length < 4) ex.push(`${g.pid}: ${tot} want ${wantTotal(g.u)} keys ${r ? Object.keys(r).join(",") : "none"}`); } } }
  ok(leagueOut.filed === N * 4 && leagueOut.replayed === N * 4 && leagueOut.bad.length === 0, `leagues: ${leagueOut.filed} cards filed once, ${leagueOut.replayed} duplicate submissions answered as replays (${leagueOut.bad.slice(0, 3).join(" ")})`);
  ok(bad === 0, `leagues: every event holds exactly its four cards with the expected gross totals (${bad} bad ${ex.join("; ")})`); }

// ================= cross-tenant access attempts (exact refusals) =================
{ const a = T[0], b = T[1 % N], x = [];
  const two = N > 1;
  const st = async (label, want, p) => { const r = await p; const s = r.status ?? r.s; await (r.text ? r.text().catch(() => "") : null); x.push({ label, status: s, want }); return s; };
  if (two) {
    await st("club A owner reads club B staff board", [403], get(`/api/org/${b.org}/board`, a.own));
    await st("club A owner creates an outing in club B", [403], post(`/api/org/${b.org}/outing`, a.own, { name: "intruder", courseId: b.cid, courseName: "x", course: card(1) }));
    await st("club A owner administers club B tournament", [403], post(`/api/org/${b.org}/tournament/${b.tour.code}/admin`, a.own, { action: "addPlayer", name: "Intruder", hcpIndex: 1, opId: "x-1" }));
    await st("club A owner mints club B display key", [403], post(`/api/org/${b.org}/tv-key`, a.own, {}));
    await st("club A display key on club B display", [403], get(`/api/org/${b.org}/tv`, null, { "x-tv-key": a.tvKey }));
    await st("signed-out read of club B staff board", [401], get(`/api/org/${b.org}/board`, null));
    { const res = await mf.dispatchFetch(`${base}/api/org/${b.org}/tv-live`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": ["gs2-spect.1", "k." + a.tvKey, "s." + b.tvSid].join(", "), "cf-connecting-ip": fip() } }); x.push({ label: "club A display key on club B live board socket", status: res.status, want: [403] }); try { res.webSocket?.accept(); res.webSocket?.close(); } catch { /* */ } }
    { const res = await mf.dispatchFetch(`${base}/api/org/${a.org}/tv-live`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": ["gs2-spect.1", "k." + a.tvKey, "s." + b.tvSid].join(", "), "cf-connecting-ip": fip() } }); x.push({ label: "club B board id asked through club A display", status: res.status, want: [404] }); try { res.webSocket?.accept(); res.webSocket?.close(); } catch { /* */ } }
    // a golfer of club A's round tries to write into club B's objects with their own credentials
    { const ga = a.golfers.find((g) => g.kind === "outing"), tb = b.golfers.find((g) => g.kind === "tour");
      const tBefore = await (await (await roundNs()).get((await roundNs()).idFromName(b.tour.code)).fetch("https://do/state")).json();
      const intr = async (code, victim) => { const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect?caps=delta`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = []; ws.addEventListener("message", (e) => { try { got.push(JSON.parse(e.data)); } catch { /* */ } });
        ws.send(JSON.stringify({ type: "identify", pid: victim.pid, sk: ga.sk, rid: 9 }));            // club A golfer's key, club B golfer's seat
        const op = { opId: `intruder_${code}`, kind: "score", player: victim.pid, hole: 1, value: 15, scorer: "intruder", seq: 99, basis: 1 };
        ws.send(JSON.stringify({ type: "op", op })); for (let i = 0; i < 300 && !got.some((m) => m.opId === op.opId); i++) await sleep(10);
        try { ws.close(); } catch { /* */ } return { identified: got.some((m) => m.type === "identified"), ack: got.find((m) => m.opId === op.opId) || null }; };
      const o2 = await intr(b.tour.code, tb);
      const tAfter = await (await (await roundNs()).get((await roundNs()).idFromName(b.tour.code)).fetch("https://do/state")).json();
      ok(o2.ack && o2.ack.applied === false && o2.ack.error === "forbidden" && JSON.stringify(tBefore.scores) === JSON.stringify(tAfter.scores), `cross-tenant: a golfer of club A, holding only their own session key, cannot score for a golfer in club B's tournament: refused "forbidden", nothing written (${JSON.stringify(o2.ack)})`);
      // Cup: a seated golfer of club A's Cup sends their token to club B's Cup
      const ca = a.golfers.find((g) => g.kind === "cup"), cb = b.golfers.find((g) => g.kind === "cup");
      const cBefore = JSON.stringify((await J(await get(`/api/cup/${b.cup.code}`))).matches.map((m) => [m.scores, m.rev]));
      const res = await mf.dispatchFetch(`${base}/api/cup/${b.cup.code}`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept(); const got = []; ws.addEventListener("message", (e) => { try { got.push(JSON.parse(e.data)); } catch { /* */ } });
      ws.send(JSON.stringify({ type: "score", matchId: cb.matchId, slot: cb.id, hole: 0, value: 15, opId: "intruder_cup", reqId: "intruder_cup", ptoken: ca.tok, scorer: "intruder", seq: 99, basis: 99 }));
      for (let i = 0; i < 300 && !got.some((m) => m.reqId === "intruder_cup"); i++) await sleep(10); try { ws.close(); } catch { /* */ }
      const ack = got.find((m) => m.reqId === "intruder_cup"); const cAfter = JSON.stringify((await J(await get(`/api/cup/${b.cup.code}`))).matches.map((m) => [m.scores, m.rev]));
      ok(ack && ack.ok === false && cBefore === cAfter, `cross-tenant: a Cup token from club A is refused by club B's Cup and nothing changes (${ack?.reason})`);
      // League: club A's commissioner secret on club B's league
      const lr = await J(await post(`/api/league/${b.league.code}/admin`, a.league.ch, { op: "season.save", season: { name: "Hijack", start: "2026-01-01", end: "2026-02-01", format: "net" } }, a.league.LA));
      x.push({ label: "club A league commissioner administers club B league", status: lr.s, want: [403] });
      const lsub = await J(await post(`/api/league/${b.league.code}/submit`, a.league.members[0].acct, { roundCode: a.league.round, localDate: a.league.today, asPlayerId: a.league.members[0].pid, playerKey: a.league.members[0].sk, idem: "x-idem" }, { "x-league-token": a.league.members[0].member.memberToken }));
      x.push({ label: "club A league member files a card in club B league", status: lsub.s, want: [403] });
    }
    const bad = x.filter((r) => !r.want.includes(r.status));
    ok(bad.length === 0, `cross-tenant: every attempt refused with the expected status (${x.map((r) => r.status).join(",")}${bad.length ? " UNEXPECTED: " + bad.map((r) => `${r.label}=${r.status}`).join("; ") : ""})`);
  }
  // each club's staff board lists its own events only
  let leak = 0; for (const t of T) { const txt = await (await get(`/api/org/${t.org}/board`, t.own)).text(); for (const o of T) if (o !== t && (txt.includes(o.outing) || txt.includes(o.tour.code) || txt.includes(`Club ${o.c + 1} `))) leak++; }
  ok(leak === 0, `tenant isolation: no club's staff board contains another club's event code or name (${leak} leaks)`);
  phases._crossTenant = x;
}
await mark("verification+cross-tenant");

// ================= clean usage baselines (no faults): one golfer-round, one display =================
let baseline = null;
if (process.env.CAPM_BASELINE !== "0") {
  baseline = {};
  // (1) one everyday round, 4 golfers, 18 holes, each golfer scoring their own ball, no faults; measured twice:
  //     with the app's sync reports as they are now ("settled") and as they were before FINAL §J ("per-change")
  const cleanRound = async (mode) => {
    const was = REPORTS; REPORTS = mode;
    await sleep(500);
    const code = (await J(await post("/api/round", null, { name: "Baseline four", courseName: "Baseline", lat: 42.1, lng: -89.1, players: [], course: card(0), formats: { net: true, gross: true } }))).code;
    const t = { c: 900, golfers: [] }; const gs = []; for (let k = 0; k < 4; k++) gs.push(roundGolfer(t, "base" + mode[0], code, k, null));
    await sleep(300); await meterReset(); await storeStats(code, true); const c0 = JSON.parse(JSON.stringify(C));
    for (const g of gs) { await g.open(); g.send({ type: "addPlayer", id: g.pid, name: `Base ${g.k}`, hcp: 10, group: "1" }); await g.until(() => g.sess, 10000); await g.identify(); }
    let all = true; for (let h = 1; h <= HOLES; h++) all = (await Promise.all(gs.map((g) => g.deliver(h)))).every(Boolean) && all;
    await sleep(300);
    const m = await meter(), st = await storeStats(code, true);
    const final = await J(await get(`/api/round/${code}`)); const exact = all && gs.every((g) => Array.from({ length: HOLES }, (_, i) => final.scores?.[g.pid]?.[i + 1] === want(g.u, i + 1)).every(Boolean));
    const d = (k, a) => (C[k][a] || 0) - (c0[k][a] || 0);
    for (const g of gs) g.cut(); G.splice(G.length - 4, 4); REPORTS = was;
    return { syncReports: mode, golfers: 4, holes: HOLES, scores: 72, exact,
      perRound: { workerRequests: d("http", "golfer-connect"), doRequests: m.total, wsMessagesToServer: d("wsOut", "golfer"), wsMessagesFromServer: d("wsIn", "golfer"), wsBytesFromServer: d("wsInBytes", "golfer"), storagePutCalls: st?.putCalls, storagePutKeys: st?.putKeys, storageGetCalls: st?.getCalls, storageGetKeys: st?.getKeys },
      perGolferRound: { workerRequests: d("http", "golfer-connect") / 4, doRequests: m.total / 4, wsMessagesToServer: d("wsOut", "golfer") / 4, wsMessagesFromServer: d("wsIn", "golfer") / 4, wsKBFromServer: r1(d("wsInBytes", "golfer") / 4 / 1024), storagePutCalls: (st?.putCalls || 0) / 4, storagePutKeys: (st?.putKeys || 0) / 4, storageGetKeys: (st?.getKeys || 0) / 4 } };
  };
  baseline.everydayRound = await cleanRound("settled");
  baseline.everydayRoundBeforeFix = await cleanRound("per-change");
  { const a = baseline.everydayRound.perRound, b = baseline.everydayRoundBeforeFix.perRound;
    ok(baseline.everydayRound.exact && baseline.everydayRoundBeforeFix.exact, "baseline: both clean rounds ended with exactly the expected card");
    ok(a.doRequests === 4 && a.workerRequests === 4, `baseline: a clean round costs one Worker request and one Durable Object request per golfer (the socket); everything else travels on the socket (${a.workerRequests} / ${a.doRequests})`);
    ok(a.wsMessagesToServer === 156 && b.wsMessagesToServer === 228, `baseline: socket messages to the round object per four-ball: ${a.wsMessagesToServer} now, ${b.wsMessagesToServer} with the earlier per-change sync reports`);
    ok(b.storagePutCalls - a.storagePutCalls === 72 && b.storageGetCalls - a.storageGetCalls === 144, `baseline: one report fewer per score saves one storage write and two storage reads per score (writes ${b.storagePutCalls} -> ${a.storagePutCalls}, reads ${b.storageGetCalls} -> ${a.storageGetCalls})`);
    ok(a.storagePutCalls <= 160 && a.storagePutKeys <= 376, `baseline budget: at most 160 storage writes / 376 keys written for a four-ball's 72 scores (${a.storagePutCalls} / ${a.storagePutKeys})`); }
  // (2) one clubhouse display, measured per call; the app's cadences turn the calls into an hour
  const tt = T[0]; await sleep(600); await meterReset();
  const one = async (label, f) => { await meterReset(); await f(); await sleep(150); const mm = await meter(); return { doRequests: mm.total, doByPath: mm.byPath }; };
  baseline.display = {
    boardListRead: await one("tv-tour", async () => { await (await get(`/api/org/${tt.org}/tv-tour`, null, { "x-tv-key": tt.tvKey }, "tv")).text(); }),
    paceBoardRead: await one("tv", async () => { await (await get(`/api/org/${tt.org}/tv`, null, { "x-tv-key": tt.tvKey }, "tv")).text(); }),
    liveSocketConnect: await one("tv-live", async () => { const v = liveSock("tv", `/api/org/${tt.org}/tv-live`, async () => ["gs2-spect.1", "k." + tt.tvKey, "s." + tt.tvSid]); await v.ensure(); try { v.ws.close(); } catch { /* */ } }),
    staffBoardRead: await one("board", async () => { await (await get(`/api/org/${tt.org}/board`, tt.own, {}, "staff")).text(); }),
    idleSocketFor2s: await one("idle", async () => { await sleep(2000); }),
    eventsOnTheBoard: 2 };
  { const d = baseline.display;
    ok(d.idleSocketFor2s.doRequests === 0, "baseline: an open display socket with nothing happening costs no Durable Object request");
    ok(d.paceBoardRead.doRequests === 5 + d.eventsOnTheBoard && d.staffBoardRead.doRequests === 4 + d.eventsOnTheBoard, `baseline budget: one pace-board read = 5 requests + one per event; one staff-board read = 4 + one per event (${d.paceBoardRead.doRequests}, ${d.staffBoardRead.doRequests} with ${d.eventsOnTheBoard} events)`);
    ok(d.boardListRead.doRequests === 2 && d.liveSocketConnect.doRequests === 2, `baseline budget: the display's board list and its socket connect cost 2 requests each (${d.boardListRead.doRequests}, ${d.liveSocketConnect.doRequests})`);
    // an hour of one display / one staff console, from the measured per-call cost and the app's own timers
    // (ClubTv: board list every 5 min, pace board every 60 s while there is play; CourseMgmt: board every 20 s while visible)
    const ev = d.eventsOnTheBoard;
    baseline.perHour = {
      assumptions: `timers from src/screens/ClubTv.tsx (list 300 s, pace 60 s active / 300 s idle) and src/screens/CourseMgmt.tsx (board 20 s, visible only); ${ev} events on the board; one tournament board socket`,
      displayActive: { workerRequests: 12 + 60 + 1, doRequests: 12 * d.boardListRead.doRequests + 60 * d.paceBoardRead.doRequests + d.liveSocketConnect.doRequests },
      displayIdle: { workerRequests: 12 + 12 + 1, doRequests: 12 * d.boardListRead.doRequests + 12 * d.paceBoardRead.doRequests + d.liveSocketConnect.doRequests },
      staffConsoleVisible: { workerRequests: 180, doRequests: 180 * d.staffBoardRead.doRequests },
      staffConsoleHidden: { workerRequests: 0, doRequests: 0, beforeFix: { workerRequests: 180, doRequests: 180 * d.staffBoardRead.doRequests } } }; }
}

// ================= result =================
const tot = (k) => Object.entries(phases).filter(([n]) => !n.startsWith("_")).reduce((a, [, p]) => a + (typeof p[k] === "number" ? p[k] : 0), 0);
const sumObj = (k) => { const o = {}; for (const [n, p] of Object.entries(phases)) if (!n.startsWith("_")) for (const [kk, v] of Object.entries(p[k] || {})) o[kk] = (o[kk] || 0) + v; return o; };
const playPhases = Object.entries(phases).filter(([n]) => /^[A-H] /.test(n)).map(([, p]) => p);
const playSum = (f) => playPhases.reduce((a, p) => a + (f(p) || 0), 0);
const R = {
  syncReports: REPORTS,
  environment: "LOCAL SIMULATION: miniflare (workerd) in one process on one machine, TEST_MODE + DO_METER bound. Not Cloudflare production; not a production measurement.",
  bundle: BUNDLE,
  scenario: { courses: N, clubs: N, golfers: G.length, golferSockets: G.length, everydayRounds: N, outings: N, leagueRounds: N, leagues: N, tournaments: N, cups: N, cupMatches: 2 * N, spectatorSockets: 2 * N, displaySockets: N, staffConsoles: N, holes: HOLES, scoreOperations: G.length * HOLES },
  timings: { setupMs: Math.round(setupMs), joinMs: Math.round(joinMs), playMs: Math.round(playMs), registrationMs: stats(regLat), scoreAckMs: stats(ackLat), reconnectStormMs: stats(stormLat), staffBoardMs: stats(boardLat), displayPaceBoardMs: stats(tvLat), opsPerSec: r1((G.length * HOLES) / (playMs / 1000)) },
  integrity: { ...phases._exactlyOnce, gaveUp: failed.length, objectFailures: phases._abort, runtimeOutage: phases._outage, league: { filed: leagueOut.filed, duplicateSubmissionsReplayed: leagueOut.replayed }, crossTenant: phases._crossTenant },
  providerOutage: { outboundRequests: provider.outbound, byHost: provider.byHost, statuses: provider.statuses, slowestMs: provider.calls.reduce((a, c) => Math.max(a, c.ms), 0) },
  usage: {
    note: "Counts for the whole stress scenario, faults included (duplicates, cuts, aborts, restarts). Staff and display polling is compressed to every 1.5 s. See usage.baseline for a clean round and a display.",
    whileScoring: { doRequests: playSum((p) => p.doRequests), wsToServer: playSum((p) => Object.values(p.wsToServer || {}).reduce((a, b) => a + b, 0)), wsFromServer: playSum((p) => Object.values(p.wsFromServer || {}).reduce((a, b) => a + b, 0)), roundStoragePutCalls: playSum((p) => p.roundStorage.putCalls), roundStoragePutKeys: playSum((p) => p.roundStorage.putKeys) },
    totals: { doRequests: tot("doRequests"), doByBinding: sumObj("doByBinding"), http: sumObj("http"), wsToServer: sumObj("wsToServer"), wsFromServer: sumObj("wsFromServer"), wsFromServerBytes: sumObj("wsFromServerBytes"), outboundProviderRequests: outbound.total, outboundByHost: outbound.byHost },
    phases: Object.fromEntries(Object.entries(phases).filter(([n]) => !n.startsWith("_"))),
    baseline,
  },
};
console.log(JSON.stringify({ ...R, usage: { ...R.usage, phases: Object.fromEntries(Object.entries(R.usage.phases).map(([n, p]) => [n, { ms: p.ms, doRequests: p.doRequests, roundStorage: p.roundStorage, wsToServer: p.wsToServer, wsFromServer: p.wsFromServer, http: p.http }])) } }, null, 1));
if (process.env.CAPM_JSON) writeFileSync(process.env.CAPM_JSON, JSON.stringify(R, null, 2));
for (const g of G) g.cut(); for (const v of viewers) { try { v.ws && v.ws.close(); } catch { /* */ } }
await mf.dispose(); rmSync(PERSIST, { recursive: true, force: true });
console.log(`\nCapacity mixed (${N} courses / ${N * 20} golfers, LOCAL SIMULATION): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
