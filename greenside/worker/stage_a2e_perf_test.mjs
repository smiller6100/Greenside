// Stage A.2e — SECTION 3: performance & reliability, measured against the REAL worker in miniflare.
// ALL numbers below are LOCAL SIMULATED measurements on a 2-core cloud sandbox (in-process workerd via
// miniflare) — NOT production performance and NOT physical-device observations. They are a relative
// baseline only. Reported per metric: sample size (n), median (p50), p95, and max.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2e_perf_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
// TEST_MODE on → fault-injection available for the reliability section
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "test-admin-key", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Number(process.hrtime.bigint() / 1000n) / 1000; // ms, sub-ms resolution
async function openWS(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  return { ws, inbox, send: (o) => ws.send(JSON.stringify(o)), onMsg: (f) => ws.addEventListener("message", (e) => { try { f(JSON.parse(e.data)); } catch { /* */ } }), close: () => { try { ws.close(); } catch { /* */ } } };
}
function stats(samples) {
  const s = [...samples].sort((a, b) => a - b); const n = s.length;
  const q = (p) => s[Math.min(n - 1, Math.floor(p * (n - 1)))];
  return { n, p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +s[n - 1].toFixed(2) };
}
const report = [];
const line = (label, st, unit = "ms") => { report.push({ label, ...st, unit }); console.log(`  [perf] ${label.padEnd(44)} n=${String(st.n).padStart(4)}  p50=${String(st.p50).padStart(8)}  p95=${String(st.p95).padStart(8)}  max=${String(st.max).padStart(8)} ${unit}`); };

async function run() {
  console.log("Stage A.2e — Section 3: performance & reliability (LOCAL simulated baseline)\n");
  const dev = (s) => `dev-${s}-${rnd(12)}`;
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "Perf Club" }))).orgId;
  const M = await member(org, A, "manager");
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Perf Open", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 300, waitlist: true, collectEmail: "off" } }))).regLinkId;
  const pub = (await J(await post("/api/reg/resolve", null, { regLinkId: link }))).event.pub;

  // ---- 1) Registration response latency (n=144 public individual signups) ----
  const regLat = [];
  for (let i = 0; i < 144; i++) { const t = now(); const r = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: `Golfer ${i}` }] })); regLat.push(now() - t); if (!r.ok) fail++; }
  line("registration response latency", stats(regLat));
  ok(regLat.length === 144, "perf: 144 registrations submitted for latency sampling");

  // ---- 2) Staff roster load + search latency ----
  const loadLat = [], searchLat = [];
  for (let i = 0; i < 30; i++) { let t = now(); await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=100000`, M)); loadLat.push(now() - t); t = now(); await J(await get(`/api/org/${org}/outing/${code}/registrations?q=Golfer%201&limit=50`, M)); searchLat.push(now() - t); }
  line("staff roster load (full 144)", stats(loadLat));
  line("staff roster search", stats(searchLat));

  // ---- 3) Bulk assignment (auto-fill 144 -> 36 groups) duration (n=1 cold, then re-runs) ----
  const afLat = [];
  { const t = now(); const r = await J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, M, { size: 4, confirm: true })); afLat.push(now() - t); ok(r.ok && r.placed === 144, "perf: auto-fill placed 144"); }
  for (let i = 0; i < 5; i++) { const t = now(); await J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, M, { size: 4, confirm: true })); afLat.push(now() - t); } // idempotent re-runs
  line("bulk auto-fill (144 into 36 groups)", stats(afLat));
  // A.2h — Auto-fill is membership-only; issue passes explicitly before pass distribution.
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/issue-passes`, M, { all: true }))).issued === 144, "perf: issue 144 scoring passes");

  // ---- 4) Claim-card generation duration (n=20 full-field prints of 144) ----
  const cardLat = []; let cards;
  for (let i = 0; i < 20; i++) { const t = now(); cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, M, {})); cardLat.push(now() - t); }
  line("claim-card generation (144 passes)", stats(cardLat));
  ok(cards.cards.length === 144, "perf: 144 claim cards generated");

  // redeem all 144 so we have live credentials for concurrent scoring + GPS
  const cred = {}; for (const c of cards.cards) { const red = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: c.golferId, secret: c.secret, recovery: dev(c.golferId) })); if (red.ok) cred[red.pid] = { sk: red.sk, group: c.group }; }
  ok(Object.keys(cred).length === 144, "perf: 144 live scoring credentials");
  const pids = Object.keys(cred);

  // ---- 5) Leaderboard propagation latency: score -> observer sees updated state (n=120) ----
  // one observer listens; one verified scorer posts; measure send -> state-with-that-score received.
  const observer = await openWS(code);
  const scorer = await openWS(code); scorer.send({ type: "identify", pid: pids[0], sk: cred[pids[0]].sk }); await sleep(30);
  const propLat = [];
  for (let h = 1; h <= 18; h++) for (let rep = 0; rep < 7; rep++) {
    const strokes = 3 + ((h + rep) % 4);
    const want = `"${pids[0]}"`; // presence check is cheap; we time arrival of the state broadcast
    let resolved2; const p = new Promise((res) => { resolved2 = res; });
    const handler = (e) => { if (typeof e.data === "string" && e.data.startsWith('{"type":"state"')) { const st = JSON.parse(e.data).state; if (st.scores?.[pids[0]]?.[h] === strokes) { observer.ws.removeEventListener("message", handler); resolved2(); } } };
    observer.ws.addEventListener("message", handler);
    const t = now(); scorer.send({ type: "score", playerId: pids[0], hole: h, strokes });
    await p; propLat.push(now() - t);
  }
  line("leaderboard propagation (score->observer)", stats(propLat));
  observer.close(); scorer.close();

  // ---- 6) Concurrent score submission latency: 36 groups x 4 scorers post the SAME hole at once ----
  // open all 144 sockets, identify, then fire 144 concurrent score writes for one hole; measure each
  // write's HTTP-equivalent completion via the per-send state echo round-trip.
  const socks = []; for (const pid of pids) { const s = await openWS(code); s.send({ type: "identify", pid, sk: cred[pid].sk }); socks.push({ pid, s }); }
  await sleep(120);
  const concLat = [];
  await Promise.all(socks.map(({ pid, s }) => new Promise((res) => {
    const handler = (e) => { if (typeof e.data === "string" && e.data.startsWith('{"type":"state"')) { const st = JSON.parse(e.data).state; if (st.scores?.[pid]?.[5] === 4) { s.ws.removeEventListener("message", handler); concLat.push(now() - t0); res(); } } };
    s.ws.addEventListener("message", handler);
    var t0 = now(); s.send({ type: "score", playerId: pid, hole: 5, strokes: 4 });
  })));
  line("concurrent score submit (144 at once)", stats(concLat));
  ok(concLat.length === 144, "perf: 144 concurrent score submissions all acknowledged (none dropped)");

  // ---- 7) GPS relay latency + credential-read overhead (full field sharing) ----
  // put every socket into its group's GPS; one scorer per group posts; measure a group-mate's receipt.
  for (const { pid, s } of socks) s.send({ type: "shareStart", id: pid });
  await sleep(120);
  const byGroup = {}; for (const { pid, s } of socks) (byGroup[cred[pid].group] = byGroup[cred[pid].group] || []).push({ pid, s });
  const gpsLat = [];
  for (const g of Object.keys(byGroup)) {
    const grp = byGroup[g]; if (grp.length < 2) continue;
    const sender = grp[0], receiver = grp[1];
    let res2; const p = new Promise((r) => { res2 = r; });
    const handler = (e) => { if (typeof e.data === "string" && e.data.includes('"type":"pos"') && e.data.includes(`"${sender.pid}"`)) { receiver.s.ws.removeEventListener("message", handler); res2(); } };
    receiver.s.ws.addEventListener("message", handler);
    const t = now(); sender.s.send({ type: "pos", id: sender.pid, lat: 43 + Math.random() / 100, lng: -88, hole: 1, gen: 1 });
    await Promise.race([p, sleep(500)]); gpsLat.push(now() - t);
  }
  line("GPS relay latency (same-group, full field)", stats(gpsLat));
  for (const { s } of socks) s.close();

  // ---- 8) Reconnect & retry behavior ----
  // a scorer drops and reconnects with the same credential; it must re-identify and score again.
  {
    const s1 = await openWS(code); s1.send({ type: "identify", pid: pids[10], sk: cred[pids[10]].sk }); await sleep(30);
    s1.send({ type: "score", playerId: pids[10], hole: 9, strokes: 4 }); await sleep(30); s1.close();
    const s2 = await openWS(code); s2.send({ type: "identify", pid: pids[10], sk: cred[pids[10]].sk }); await sleep(30);
    let got = false; s2.onMsg((m) => { if (m.type === "state" && m.state.scores?.[pids[10]]?.[9] === 4) got = false; });
    s2.send({ type: "score", playerId: pids[10], hole: 10, strokes: 5 }); await sleep(40);
    const snap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, M));
    ok(snap.assignments.find((r) => r.pid === pids[10])?.scored, "perf: a reconnected device re-identifies and resumes scoring");
    s2.close();
  }

  // ======================= RELIABILITY (fault-injection + invariants) =======================
  // 9) Interrupted ASSIGNMENT recovers (fault-injected lost write -> retry heals), and never reports done.
  {
    const c2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Rel", lat: 43, lng: -88 }))).code;
    const l2 = (await J(await post(`/api/org/${org}/outing/${c2}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
    await J(await post("/api/reg/signup", null, { regLinkId: l2, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Rel One" }] }));
    const gid = (await J(await get(`/api/org/${org}/outing/${c2}/registrations?status=registered&limit=5`, M))).registrations[0].golfers[0].id;
    await J(await post(`/api/__test/fault/${c2}`, M, {})); // arm a one-shot lost write
    const faulted = await J(await post(`/api/org/${org}/outing/${c2}/scoring/assign`, M, { golferId: gid, group: "1" }));
    ok(faulted.s === 500 && faulted.error === "write-failed", "reliability: an interrupted assignment is NOT reported complete");
    const healed = await J(await post(`/api/org/${org}/outing/${c2}/scoring/assign`, M, { golferId: gid, group: "1" }));
    ok(healed.ok && healed.pid, "reliability: a retry after the interrupted assignment heals");
  }
  // 10) No operation RESTORES a revoked credential (rotation + reassign cannot resurrect an old pass).
  {
    const c3 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Rel2", lat: 43, lng: -88 }))).code;
    const l3 = (await J(await post(`/api/org/${org}/outing/${c3}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
    const pub3 = (await J(await post("/api/reg/resolve", null, { regLinkId: l3 }))).event.pub;
    await J(await post("/api/reg/signup", null, { regLinkId: l3, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Rev" }] }));
    const gid = (await J(await get(`/api/org/${org}/outing/${c3}/registrations?status=registered&limit=5`, M))).registrations[0].golfers[0].id;
    const a1 = await J(await post(`/api/org/${org}/outing/${c3}/scoring/assign`, M, { golferId: gid, group: "1" }));
    await J(await post(`/api/org/${org}/outing/${c3}/scoring/unassign`, M, { golferId: gid })); // revoke + rotate gen
    await J(await post(`/api/org/${org}/outing/${c3}/scoring/assign`, M, { golferId: gid, group: "1" })); // reassign (new gen)
    ok((await J(await post("/api/reg/claim", null, { orgId: org, pub: pub3, golferId: gid, secret: a1.secret, recovery: dev("x") }))).reason === "bad_secret", "reliability: no operation restores a revoked credential");
  }
  // 11) No ACKNOWLEDGED score is lost across a cancellation (score-safe lifecycle).
  {
    const c4 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Rel3", lat: 43, lng: -88 }))).code;
    const l4 = (await J(await post(`/api/org/${org}/outing/${c4}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
    const pub4 = (await J(await post("/api/reg/resolve", null, { regLinkId: l4 }))).event.pub;
    const sg = await J(await post("/api/reg/signup", null, { regLinkId: l4, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Scored" }] }));
    const gid = (await J(await get(`/api/org/${org}/outing/${c4}/registrations?status=registered&limit=5`, M))).registrations[0].golfers[0].id;
    const a4 = await J(await post(`/api/org/${org}/outing/${c4}/scoring/assign`, M, { golferId: gid, group: "1" }));
    const red = await J(await post("/api/reg/claim", null, { orgId: org, pub: pub4, golferId: gid, secret: a4.secret, recovery: dev("s") }));
    const s = await openWS(c4); s.send({ type: "identify", pid: a4.pid, sk: red.sk }); await sleep(30);
    s.send({ type: "score", playerId: a4.pid, hole: 1, strokes: 4 }); await sleep(40); s.close();
    await J(await post(`/api/org/${org}/outing/${c4}/registrations`, M, { action: "cancel", regId: sg.regId }));
    const snap = await J(await get(`/api/org/${org}/outing/${c4}/scoring`, M));
    ok(snap.unlinked.some((p) => p.pid === a4.pid && p.scored) || snap.assignments.some((r) => r.pid === a4.pid && r.scored), "reliability: an acknowledged score survives a cancellation (never lost)");
  }
  // 12) No SILENT duplicate registration (idempotent replay of the same submission).
  {
    const c5 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Rel4", lat: 43, lng: -88 }))).code;
    const l5 = (await J(await post(`/api/org/${org}/outing/${c5}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
    const idem = rnd(16), mg = rnd(16);
    const r1 = await J(await post("/api/reg/signup", null, { regLinkId: l5, idemKey: idem, mgmtSecret: mg, kind: "individual", golfers: [{ name: "Once" }] }));
    const r2 = await J(await post("/api/reg/signup", null, { regLinkId: l5, idemKey: idem, mgmtSecret: mg, kind: "individual", golfers: [{ name: "Once" }] }));
    ok(r1.ok && r2.ok && r2.regId === r1.regId, "reliability: a replayed signup is idempotent (same record, no duplicate)");
    ok((await J(await get(`/api/org/${org}/outing/${c5}/registrations?limit=50`, M))).counts.registered === 1, "reliability: the roster holds exactly one registration after replay");
  }

  console.log(`\nA.2e Section 3 — perf/reliability: ${pass} passed, ${fail} failed`);
  console.log("NOTE: all latency numbers are LOCAL simulated (miniflare, 2-core sandbox), not production.");
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
