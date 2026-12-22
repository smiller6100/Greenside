// [INTEL8] Unified course intelligence — full-worker routes (real worker/index.ts + GolfRound + Organization in workerd):
//   * protected per-club aliases: HMAC(club key, code); the key lives only in the club's Org DO, is never returned by
//     any public route, is stable across reads, differs between clubs; the INTEL-NAV public-input alias is no longer
//     emitted but is still accepted inbound for an authorized staff action (transition);
//   * tournament child rounds past R8 are loaded (a 10-round field seeded directly), each once, in parallel;
//   (successive / partial-participation / dual-projection matching is covered by worker/intel8_test.mjs and the
//   uncertain -> proven Cup/everyday transition through the routes by worker/intelnav_routes_test.mjs.)
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/intel8_routes_test.mjs
import mfpkg from "miniflare";
import { createHash, createHmac } from "node:crypto";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", PLATFORM_OWNERS: "" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `198.51.100.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const GR = await mf.getDurableObjectNamespace("GOLF_ROUND"), ORGNS = await mf.getDurableObjectNamespace("ORG");
const keyOf = async (o) => (await (await ORGNS.get(ORGNS.idFromName(o)).fetch("https://do/alias-key", { method: "POST" })).json()).key;
const HM = (k, c) => "S" + createHmac("sha256", Buffer.from(k, "hex")).update(`pace-alias:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase();
const LEG = (o, c) => "S" + createHash("sha256").update(`pace-alias:${o}:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase();
async function sock(path, ident) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  if (ident) { ws.send(JSON.stringify(ident)); await waitFor((m) => m.type === "identified" || m.type === "state"); }
  return { ws, inbox, waitFor };
}

console.log("INTEL8 — protected aliases, child rounds past R8 (full worker)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Meadowbrook" }))).orgId;
await post(`/api/org/${org}/pace-settings`, A, { acceptShared: true, targetMin18: 240 });
const B = await acct("Owner2");
const org2 = (await J(await post("/api/org/create", B, { name: "Hilltop" }))).orgId;
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const LOC = { customCard: { reason: "test scorecard" }, courseName: "Meadowbrook", customCard: { reason: "test scorecard" }, lat: 43.2, lng: -89.1 };
const board = async () => J(await get(`/api/org/${org}/board`, A));

// ---------------- 1. protected aliases ----------------
const pv = await J(await post("/api/round", null, { name: "Smith family outing", ...LOC, course, outing: true, groupCount: 1, players: [{ id: "v1", name: "Vera Smith", hcp: 9, group: "1" }] }));
const PV = pv.code;
ok((await J(await post(`/api/round/${PV}/pace-share`, null, { orgId: org, token: pv.adminToken }))).ok, "organizer shares a private outing with the club");
const ps = await sock(`/api/round/${PV}/connect`, { type: "identify", pid: "v1", token: pv.adminToken, rid: 1 });
ps.ws.send(JSON.stringify({ type: "score", playerId: "v1", hole: 1, strokes: 4 }));
await sleep(250);
let b = await board();
const k1 = await keyOf(org), k2 = await keyOf(org2);
ok(/^[0-9a-f]{64}$/.test(k1) && /^[0-9a-f]{64}$/.test(k2) && k1 !== k2, "each club has its own random 256-bit alias key (lazily created in its Org DO)");
ok(k1 === await keyOf(org), "the club key is stable (created once, never rotated)");
const al = HM(k1, PV);
ok(b.rounds.some((x) => x.code === al), `the board shows the shared round under HMAC(club key, code) (${al})`);
ok(!b.rounds.some((x) => x.code === LEG(org, PV)) && !JSON.stringify(b).includes(LEG(org, PV)), "the INTEL-NAV public-input alias is no longer emitted");
ok(!JSON.stringify(b).includes(PV), "no shared code on the board");
const b2 = await board();
ok(b2.rounds.some((x) => x.code === al), "stable: the same alias on the next read");
ok(HM(k2, PV) !== al, "unlinkable across clubs: the same code under another club's key gives an unrelated alias");
// the key is never reachable or echoed
for (const p of [`/api/org/${org}/alias-key`, `/api/org/${org}/aliasKey`]) {
  const r = await mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(A), "content-type": "application/json" }, body: "{}" });
  const t = await r.text();
  ok(!t.includes(k1), `no public route returns the club key (${p} -> ${r.status})`);
}
const gv = await J(await get(`/api/org/${org}/get`, A));
const rp = await J(await get(`/api/org/${org}/reports?days=30`, A));
ok(gv.ok && !JSON.stringify(gv).includes(k1) && !JSON.stringify(b).includes(k1) && !JSON.stringify(rp).includes(k1), "org view, board and reports never carry the club key");
ok((gv.paceLinks || []).some((l) => l.code === al), "org view lists the shared link under the protected alias");
// staff actions by the new alias, and (transition) by the legacy alias
let r = await J(await post(`/api/org/${org}/ranger`, A, { code: al, group: "1", action: "contacted" }));
ok(r.ok && !JSON.stringify(r).includes(PV), `ranger contact by the protected alias (${r.s} ${r.error || ""})`);
r = await J(await post(`/api/org/${org}/ranger`, A, { code: LEG(org, PV), group: "1", action: "seen", hole: 2 }));
ok(r.ok && !JSON.stringify(r).includes(PV), `transition: a ranger action sent with an already-displayed legacy alias still resolves (${r.s} ${r.error || ""})`);
b = await board();
ok(b.ranger[`${al}:1`] && b.seen[`${al}:1`] && !Object.keys(b.seen).some((k) => k.startsWith(LEG(org, PV))), "both marks are stored under the club's code and shown under the protected alias");
ok(b.tv[`${al}:1`] >= 101, "the tracking number (keyed by code inside the club) is unchanged by the alias scheme");
// another club's staff cannot use this club's alias
const r2 = await J(await post(`/api/org/${org2}/ranger`, B, { code: al, group: "1", action: "contacted" }));
const bo2 = await J(await get(`/api/org/${org2}/board`, B));
ok(!JSON.stringify(bo2).includes(PV) && !(bo2.ranger && Object.keys(bo2.ranger).some((k) => k.startsWith(PV))), `another club's alias input resolves to nothing there (${r2.s})`);

// ---------------- 2. tournament child rounds past R8 ----------------
const TP = "TPAR8";
const NR = 10;
await GR.get(GR.idFromName(TP)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: TP, name: "Long Series", ...LOC, course, outing: true, tournament: true, tourRounds: NR, orgId: org, env: "prod", adminToken: "t".repeat(20), players: [{ id: "c1", name: "Cara Chu", hcp: 3, group: "1" }] }) });
for (let n = 2; n <= NR; n++) {
  await GR.get(GR.idFromName(`${TP}R${n}`)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: `${TP}R${n}`, name: `Long Series · Round ${n}`, ...LOC, course, outing: true, tournament: true, tourParent: TP, tourRound: n, orgId: org, env: "prod", adminToken: "u".repeat(20), players: [{ id: "c1", name: "Cara Chu", hcp: 3, group: "1" }] }) });
}
// a child that names ANOTHER parent is never adopted (stable association)
await GR.get(GR.idFromName(`${TP}R11`)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: `${TP}R11`, name: "Stray", ...LOC, course, outing: true, tournament: true, tourParent: "OTHER", orgId: org, env: "prod", adminToken: "w".repeat(20), players: [{ id: "c1", name: "Cara Chu", group: "1" }] }) });
await ORGNS.get(ORGNS.idFromName(org)).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": A.id, "content-type": "application/json" }, body: JSON.stringify({ type: "tournament", code: TP, name: "Long Series" }) });
const t9 = await sock(`/api/round/${TP}R9/connect`);
const now = Date.now();
t9.ws.send(JSON.stringify({ type: "__test_prog", groups: { "1": { h: { "1": { s: now - 30 * 60000, c: now - 26 * 60000 }, "2": { s: now - 14 * 60000, c: now - 11 * 60000 } }, first: now - 30 * 60000, upd: now - 11 * 60000 } } }));
await t9.waitFor((m) => m.type === "__test_prog_ok");
const t0 = Date.now();
b = await board();
const ms = Date.now() - t0;
const codes = b.rounds.map((x) => x.code);
const kids = codes.filter((c) => c.startsWith(TP + "R"));
ok(kids.length === NR - 1 && codes.includes(TP + "R9") && codes.includes(TP + "R10"), `all ${NR - 1} child rounds are on the board, including R9 and R10 (${kids.sort().join(",")})`);
ok(!codes.includes(TP + "R11"), "a child naming another parent (or beyond the tournament's round count) is not adopted");
ok(new Set(codes).size === codes.length, "each round once");
const r9 = b.rounds.find((x) => x.code === TP + "R9");
ok(r9 && r9.progress?.["1"]?.h?.["2"]?.c > 0 && r9.src === "tournament", `round 9's own recorded progression is read (${JSON.stringify(r9?.progress?.["1"]?.h)})`);
ok(b.intel.groups.some((g) => g.key === `${TP}R10:1`), "round 10's group is in the unified summary");
ok(b.intel.dedup.groups === 0 && !b.intel.dedup.uncertain, "rounds of one tournament are never associated with each other (same event)");
console.log(`  board with a 10-round tournament: ${ms} ms`);

console.log(`INTEL8 routes: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
