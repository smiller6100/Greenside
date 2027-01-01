// P11 review 4 §5G — commercial capacity: 20 separate courses (20 club tenants) and 400 golfers, measured on the REAL
// worker + Durable Objects in miniflare (one process on this machine; NOT Cloudflare's edge — these are measured
// local numbers, not production capacity claims).
// Each course: a catalog course, a club organization with its own owner, one outing on that course (5 groups x 4).
// Every golfer: opens the course (GET /api/courses/:id), joins on the group's live socket (registration), and the
// group scores all 18 holes for its 4 golfers. Each club's live display polls its org board throughout.
// Measured: course retrieval, registration (addPlayer -> session), score ack latency (p50/p95/p99/max), board
// latency, throughput, HTTP requests / socket messages, storage. Checked: tenant isolation (a club can't read or
// write another club's events; each board lists only its own outing); every score applied exactly once.
// Recovery: mid-round the whole runtime is stopped (outage) and restarted from its persisted storage; all sockets
// reconnect, nothing scored before the outage is lost, scoring completes.
// Run (from greenside/): npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//                         node worker/capacity20_bench.mjs     (CAP_JSON=path writes the numbers)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { mkdtempSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = process.cwd(), base = "http://localhost";
const N_COURSES = Number(process.env.CAP_COURSES || 20), GROUPS = 5, PER = 4, HOLES = 18, OUTAGE_AFTER = 9;
const PERSIST = mkdtempSync(join(tmpdir(), "gs2cap-"));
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

// ---- tenant isolation ----
{ const a = T[0], b = T[1];
  const bd = await J(await get(`/api/org/${b.org}/board`, a.own));
  ok(bd.s === 403 || bd.s === 401 || bd.ok === false, `club 1's owner cannot read club 2's board (${bd.s})`);
  const wr = await J(await post(`/api/org/${b.org}/outing`, a.own, { name: "intruder", courseId: b.cid, courseName: "x", course: card(1) }));
  ok(wr.s === 403 && !wr.code, `club 1's owner cannot create an event in club 2 (${wr.s})`);
  const own = await J(await get(`/api/org/${a.org}/board`, a.own));
  const codes = JSON.stringify(own).match(/[A-Z0-9]{5,8}/g) || [];
  ok(own.s === 200 && JSON.stringify(own).includes(a.code) && !T.slice(1).some((t) => codes.includes(t.code)), "club 1's board lists its own outing and no other club's");
}

// ---- sockets ----
const sockets = [];
function sock(t, g) {
  const s = { t, g, ws: null, inbox: [], sessions: {}, pids: [], lead: null, ack: new Map(), ident: false };
  s.open = async () => {
    const r = await mf.dispatchFetch(`${base}/api/round/${t.code}/connect`, { headers: { Upgrade: "websocket" } }); s.ws = r.webSocket; s.ws.accept(); s.ident = false;
    s.ws.addEventListener("message", (e) => { wsIn++; let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === "session" && m.pid) s.sessions[m.pid] = m;
      else if (m.type === "identified") s.ident = true;
      else if (m.opId && (m.type === "opAck" || m.type === "opConflict")) s.ack.set(m.opId, m); });
  };
  s.send = (o) => { wsOut++; s.ws.send(JSON.stringify(o)); };
  s.until = async (f, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await sleep(3); } return null; };
  s.identify = async () => { s.ident = false; s.send({ type: "identify", pid: s.lead, sk: s.sessions[s.lead]?.sk, rid: 1 }); return s.until(() => s.ident); };
  sockets.push(s); return s;
}
// golfers: open the course (retrieval), then join through their group's socket (registration)
const retrieval = [], regLat = [];
await Promise.all(T.map(async (t) => {
  for (let g = 0; g < GROUPS; g++) {
    const s = sock(t, g); await s.open();
    for (let k = 0; k < PER; k++) {
      const pid = `c${t.c}g${g}p${k}`;
      const rr = await timed(() => get(`/api/courses/${t.cid}`).then((x) => x.json())); retrieval.push(rr.ms);
      if (!(rr.r && rr.r.holes && rr.r.holes.length === 18)) t.retrBad = (t.retrBad || 0) + 1;
      const t0 = performance.now(); s.send({ type: "addPlayer", id: pid, name: `Golfer ${t.c + 1}-${g + 1}-${k + 1}`, hcp: (t.c + g + k) % 24, group: String(g + 1) });
      const got = await s.until(() => s.sessions[pid]); regLat.push(performance.now() - t0);
      if (got) s.pids.push(pid);
    }
    s.lead = s.pids[0]; await s.identify();
  }
}));
ok(sockets.length === N_COURSES * GROUPS && sockets.every((s) => s.pids.length === PER && s.ident), `400 golfers registered on 100 group sockets, every socket identified (${sockets.reduce((a, s) => a + s.pids.length, 0)})`);
ok(T.every((t) => !t.retrBad), "every course retrieval returned its 18-hole card");

// ---- live displays: one org board poller per club ----
const boardLat = []; let polling = true;
const pollers = T.map(async (t) => { while (polling) { const b = await timed(() => get(`/api/org/${t.org}/board`, t.own).then((x) => x.text())); boardLat.push(b.ms); await sleep(1000); } });

// ---- scoring ----
const ackLat = []; let applied = 0, refused = 0, lost = 0; let opn = 0;
const val = (pid, h) => PARS[h - 1] + ((pid.length + h) % 5 === 0 ? 1 : 0);
async function scoreHoles(from, to) {
  await Promise.all(sockets.map(async (s) => {
    for (let h = from; h <= to; h++) {
      await Promise.all(s.pids.map(async (pid) => {
        const op = { opId: `o${++opn}_${s.t.c}_${s.g}`, kind: "score", player: pid, hole: h, value: val(pid, h), scorer: "dev", seq: opn, basis: 0 };
        const t0 = performance.now(); s.send({ type: "op", op });
        const a = await s.until(() => s.ack.get(op.opId), 30000); ackLat.push(performance.now() - t0);
        if (!a) lost++; else if (a.applied || a.type === "opAck") applied++; else refused++;
      }));
      await sleep(250 + ((s.t.c * 7 + s.g * 13) % 200)); // a group enters a hole's scores together, then walks on
    }
  }));
}
const tScore = performance.now();
await scoreHoles(1, OUTAGE_AFTER);
const phase1Ms = performance.now() - tScore;

// ---- outage + recovery: stop the whole runtime, restart from persisted storage ----
polling = false; await Promise.all(pollers);
const before = {}; for (const t of T) before[t.code] = await J(await get(`/api/round/${t.code}`));
const tDown = performance.now();
await mf.dispose(); await sleep(500);
mf = mkMf(); await mf.ready;
const tUp = performance.now();
for (const s of sockets) { s.ack = new Map(); await s.open(); }
await Promise.all(sockets.map((s) => s.identify()));
const recoveryMs = performance.now() - tUp, outageMs = tUp - tDown;
ok(sockets.every((s) => s.ident), "after the restart every group socket reconnected and identified with its saved session");
let kept = true;
for (const t of T) { const a = await J(await get(`/api/round/${t.code}`)); const sc = (st) => JSON.stringify(st.scores || {});
  if (sc(a) !== sc(before[t.code])) kept = false; }
ok(kept, "every score entered before the outage is still there after it");
polling = true; const pollers2 = T.map(async (t) => { while (polling) { const b = await timed(() => get(`/api/org/${t.org}/board`, t.own).then((x) => x.text())); boardLat.push(b.ms); await sleep(1000); } });
const tScore2 = performance.now();
await scoreHoles(OUTAGE_AFTER + 1, HOLES);
const phase2Ms = performance.now() - tScore2;
polling = false; await Promise.all(pollers2);

// ---- correctness ----
let exact = true, totalCells = 0;
for (const t of T) { const st = await J(await get(`/api/round/${t.code}`));
  for (const s of sockets.filter((x) => x.t === t)) for (const pid of s.pids) for (let h = 1; h <= HOLES; h++) { totalCells++; if (st.scores?.[pid]?.[h] !== val(pid, h)) exact = false; } }
ok(exact && totalCells === N_COURSES * GROUPS * PER * HOLES, `all ${totalCells} scores (400 golfers x 18 holes) applied exactly once with the right value`);
ok(lost === 0 && refused === 0, `no score lost or refused (lost ${lost}, refused ${refused})`);
// a club's board shows only its own outing, after the restart too
{ const b = await J(await get(`/api/org/${T[3].org}/board`, T[3].own)); ok(JSON.stringify(b).includes(T[3].code) && !JSON.stringify(b).includes(T[4].code), "after recovery each board still lists only its own club's event"); }

// storage on disk
let bytes = 0; const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); const s = statSync(p); if (s.isDirectory()) walk(p); else bytes += s.size; } }; walk(PERSIST);
const scoringMs = phase1Ms + phase2Ms;
const R = {
  environment: "miniflare (workerd) on one container CPU set; local measurement, not Cloudflare production",
  courses: N_COURSES, clubs: N_COURSES, golfers: N_COURSES * GROUPS * PER, groupSockets: sockets.length, holes: HOLES,
  setupMs: Math.round(setupMs),
  courseRetrievalMs: stats(retrieval), registrationMs: stats(regLat), scoreAckMs: stats(ackLat), liveBoardMs: stats(boardLat),
  scores: { applied, refused, lost, total: totalCells, scoringWallMs: Math.round(scoringMs), opsPerSec: Math.round((applied / (scoringMs / 1000)) * 10) / 10 },
  recovery: { outageMs: Math.round(outageMs), reconnectAllSocketsMs: Math.round(recoveryMs), scoresKept: kept },
  traffic: { httpRequests: httpN, socketMessagesToServer: wsOut, socketMessagesFromServer: wsIn },
  persistedStorageBytes: bytes,
};
console.log(JSON.stringify(R, null, 2));
if (process.env.CAP_JSON) writeFileSync(process.env.CAP_JSON, JSON.stringify(R, null, 2));
const P95 = Number(process.env.CAP_P95_MS || 3000); // generous: the suite also runs with every CPU saturated
ok(R.scoreAckMs.p95 != null && R.scoreAckMs.p95 < P95, `score acknowledgement p95 under ${P95} ms (${R.scoreAckMs.p95} ms)`);
await mf.dispose(); rmSync(PERSIST, { recursive: true, force: true });
console.log(`\nCapacity 20 courses / 400 golfers: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
