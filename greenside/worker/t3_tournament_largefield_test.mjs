// Tournaments — LARGE FIELD: 144 golfers in 36 groups (shotgun, 18 x A + 18 x B), full worker in workerd/miniflare.
// Measures (printed, and recorded in docs/review/tournament2/NOTES.md): registration/draw time, scoring
// throughput (2,592 hole scores over 36 concurrent group sockets), leaderboard latency during and after play
// (public + staff views), finalize latency, and payload / record sizes. Correctness checks ride along: every score
// lands exactly once, the board ranks all 144, and the official result covers the full field.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/t3_tournament_largefield_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _len: t.length, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `203.0.113.${(++ipn) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = new Map(); let ident = false;
  ws.accept(); ws.addEventListener("message", (e) => { try { const m = JSON.parse(e.data); if (m.type === "identified") ident = true; if (m.opId && (m.type === "opAck" || m.type === "opConflict")) inbox.set(m.opId, m); } catch { /* */ } });
  await sleep(10);
  const waitAck = async (id, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (inbox.has(id)) { const m = inbox.get(id); inbox.delete(id); return m; } await sleep(2); } return null; };
  const waitIdent = async () => { const t0 = Date.now(); while (!ident && Date.now() - t0 < 4000) await sleep(5); return ident; };
  return { send: (o) => ws.send(JSON.stringify(o)), waitAck, waitIdent, close: () => { try { ws.close(); } catch { /* */ } } };
}
const pct = (arr, p) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))]; };
const timed = async (fn) => { const t0 = performance.now(); const r = await fn(); return { ms: performance.now() - t0, r }; };

console.log("Large field: 144 golfers, 36 groups (shotgun)");
const OWN = await acct("Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Big Club" }))).orgId;
const cr = await J(await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Club Open", startsAt: Date.now() + 3600000, course: COURSE, format: "both", flights: [{ name: "A", max: 10 }, { name: "B", max: 20 }, { name: "C", max: null }], start: { type: "shotgun" }, skins: { competition: "net" }, groupSize: 4, checkin: "off" } }));
const CODE = cr.code;
const adm = async (b) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, OWN, b));
await adm({ action: "publish" });
const N_GROUPS = 36;
const leads = []; const pids = []; const groupPids = [];
const tReg = performance.now();
for (let g = 0; g < N_GROUPS; g++) {
  const a = await acct(`Lead ${g + 1}`);
  const rr = await J(await post(`/api/tournament/${CODE}/register`, a, { name: a.name, hcpIndex: (g * 7) % 28 }));
  leads.push(a); const gp = [rr.pid];
  for (let k = 0; k < 3; k++) { const d = await adm({ action: "addPlayer", name: `Golfer ${g + 1}-${k + 1}`, hcpIndex: ((g + k) * 5) % 30, opId: `lf-${g}-${k}` }); gp.push(d.pid); }
  groupPids.push(gp); pids.push(...gp);
}
const regMs = performance.now() - tReg;
ok(pids.length === 144 && pids.every(Boolean), "144 golfers entered (36 account golfers + 108 desk entries)");
const draw = await timed(() => adm({ action: "drawGroups", order: "registration" }));
ok(draw.r.ok && draw.r.groups === 36, "36 groups drawn");
let v = await J(await get(`/api/tournament/${CODE}`, OWN));
ok(v.groups.length === 36 && v.groups.filter((g) => /A$/.test(g.start)).length === 18 && v.groups.filter((g) => /B$/.test(g.start)).length === 18, "shotgun: 18 A groups + 18 B groups");
const start = await timed(() => adm({ action: "start" }));
ok(start.r.ok, "started (rules + 144 handicaps frozen)");
v = await J(await get(`/api/tournament/${CODE}`, OWN));
const startOf = {}; const grpOf = {};
for (const g of v.groups) for (const p of g.players) { startOf[p.pid] = Number(g.start.replace(/\D+$/, "")); grpOf[p.pid] = g.group; }
// one socket per group (the account golfer marks the group's cards)
const conns = [];
for (let g = 0; g < N_GROUPS; g++) {
  const pl = await J(await post(`/api/tournament/${CODE}/play`, leads[g], {}));
  const c = await connect(CODE); c.send({ type: "identify", pid: pl.pid, sk: pl.sk, rid: 1 }); await c.waitIdent();
  conns.push(c);
}
ok(conns.length === 36, "36 group sockets identified");
const playOrder = (s) => { const i = NUMS.indexOf(s); return NUMS.map((_, k) => NUMS[(i + k) % 18]); };
const valueFor = (p, h) => PARS[h - 1] + ((p.charCodeAt(5) + h) % 4 === 0 ? 1 : (p.charCodeAt(6) + h) % 7 === 0 ? -1 : 0);
// leaderboard sampler running DURING scoring
const during = []; let scoring = true;
const sampler = (async () => { while (scoring) { const t = await timed(() => get(`/api/tournament/${CODE}`, null).then((x) => x.text())); during.push(t.ms); await sleep(50); } })();
let applied = 0, refused = 0;
const tScore = performance.now();
await Promise.all(groupPids.map(async (gp, g) => {
  const c = conns[g]; const order = playOrder(startOf[gp[0]]);
  for (const h of order) for (const p of gp) {
    const op = { opId: "op_" + rnd(12), kind: "score", player: p, hole: h, value: valueFor(p, h), scorer: "dev", seq: 1, basis: 0 };
    c.send({ type: "op", op }); const a = await c.waitAck(op.opId);
    if (a?.applied) applied++; else refused++;
  }
}));
const scoreMs = performance.now() - tScore;
scoring = false; await sampler;
ok(applied === 2592 && refused === 0, `all 2,592 hole scores applied exactly once (${applied} applied, ${refused} refused)`);
const state = await J(await get(`/api/round/${CODE}`));
const stored = Object.values(state.scores || {}).reduce((a, m) => a + Object.keys(m).length, 0);
ok(stored === 2592, "the authoritative card holds 2,592 scores");
// leaderboard latency after play (public + staff), 20 samples each
const pub = [], stf = []; let pubLen = 0, stfLen = 0;
for (let i = 0; i < 20; i++) { const a = await timed(() => get(`/api/tournament/${CODE}`, null).then((x) => x.text())); pub.push(a.ms); pubLen = a.r.length; }
for (let i = 0; i < 20; i++) { const a = await timed(() => get(`/api/tournament/${CODE}`, OWN).then((x) => x.text())); stf.push(a.ms); stfLen = a.r.length; }
v = await J(await get(`/api/tournament/${CODE}`, OWN));
const net = v.boards.filter((b) => b.competition === "net");
ok(net.reduce((a, b) => a + b.rows.length, 0) === 144 && net.every((b) => b.rows.every((r) => r.complete)), "net boards rank all 144 golfers, every card complete");
ok(v.skins && v.skins.settled === 18, "skins settled on all 18 holes across 144 golfers");
const fin = await timed(() => adm({ action: "finalize" }));
ok(fin.r.ok && fin.r.version === 1, "finalized: official result over 144 golfers");
const off = await J(await get(`/api/tournament/${CODE}`, null));
ok(off.official.boards.reduce((a, b) => a + b.rows.length, 0) === 288, "official boards cover gross + net for all 144 (288 rows)");
for (const c of conns) c.close();

const R = (x) => Math.round(x);
const nums = {
  registration_144_ms: R(regMs), draw_ms: R(draw.ms), start_freeze_ms: R(start.ms),
  scoring_ms: R(scoreMs), scoring_ops_per_s: Math.round(2592 / (scoreMs / 1000)),
  board_during_play_p50_ms: R(pct(during, 50)), board_during_play_p95_ms: R(pct(during, 95)), board_samples_during: during.length,
  board_public_p50_ms: R(pct(pub, 50)), board_public_p95_ms: R(pct(pub, 95)), staff_view_p50_ms: R(pct(stf, 50)), staff_view_p95_ms: R(pct(stf, 95)),
  finalize_ms: R(fin.ms),
  public_view_kb: Math.round(pubLen / 102.4) / 10, staff_view_kb: Math.round(stfLen / 102.4) / 10, official_view_kb: Math.round(off._len / 102.4) / 10,
  round_state_kb: Math.round(state._len / 102.4) / 10,
};
console.log("PERF " + JSON.stringify(nums));
ok(nums.board_public_p95_ms < 2000, `public leaderboard p95 under 2 s on the test machine (${nums.board_public_p95_ms} ms)`);
console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
