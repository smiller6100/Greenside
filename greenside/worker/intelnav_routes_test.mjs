// [INTEL-NAV] Unified course intelligence + dashboard authorization, full worker (real worker/index.ts + GolfRound +
// CupEvent + Organization in workerd):
//   * every format reaches the club through ONE path: club outing, PRIVATE outing (organizer consent), multi-round
//     tournament (round 2 lives in its own object), Ryder Cup (commissioner consent), everyday group (host consent);
//   * de-duplication: a Ryder Cup match whose golfers also share an everyday round counts once (board counts, TV rows);
//   * separation of administration from intelligence: a shared projection never exposes its code (the code opens the
//     roster and scorecards), names, scores, GPS stamps or anything recorded before the share;
//   * the API distinguishes measured / reported / score-entry / estimate;
//   * dashboard data endpoints enforce authorization server-side: golfer refused, staff allowed, revoked staff and
//     revoked display links refused.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/intelnav_routes_test.mjs
import mfpkg from "miniflare";
import { createHash, createHmac } from "node:crypto";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
// [INTEL8] staff aliases are HMAC(club key, code); the club key lives in that club's Org DO (worker-internal), so the
// test reads it there once (loadAL) — it cannot be computed from the code and club id any more.
const ALK = {};
const AL = (o, c) => { if (!ALK[o]) throw new Error("alias key not loaded for " + o); return "S" + createHmac("sha256", Buffer.from(ALK[o], "hex")).update(`pace-alias:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase(); };
const AL_LEGACY = (o, c) => "S" + createHash("sha256").update(`pace-alias:${o}:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase();
const loadAL = async (o) => { const NS = await mf.getDurableObjectNamespace("ORG"); ALK[o] = (await (await NS.get(NS.idFromName(o)).fetch("https://do/alias-key", { method: "POST" })).json()).key; };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", PLATFORM_OWNERS: "" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `198.51.100.${(++ip) % 250 + 1}`;
const post = (p, a, b, extra = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...extra }, body: JSON.stringify(b || {}) });
const get = (p, a, extra = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return { ...m, role }; }
async function sock(path, ident) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  if (ident) { ws.send(JSON.stringify(ident)); await waitFor((m) => m.type === "identified" || m.type === "state"); }
  return { ws, inbox, waitFor, last: () => [...inbox].reverse().find((m) => m.type === "state")?.state };
}

console.log("INTEL-NAV — unified intelligence + dashboard authorization (full worker)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Meadowbrook" }))).orgId;
await loadAL(org); // [INTEL8]
const P = await member(org, A, "proshop"), V = await member(org, A, "viewer"), M = await member(org, A, "manager");
await post(`/api/org/${org}/pace-settings`, A, { acceptShared: true, targetMin18: 240 });
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const LOC = { customCard: { reason: "test scorecard" }, courseName: "Meadowbrook", customCard: { reason: "test scorecard" }, lat: 43.2, lng: -89.1 };
const board = async (a = A) => J(await get(`/api/org/${org}/board`, a));

// ---------------- 1. a club outing (organizer = the club) ----------------
const oc = (await J(await post(`/api/org/${org}/outing`, A, { name: "Member-Guest", ...LOC, course, groupCount: 1, players: [{ id: "pO", name: "Olive Ostrom", hcp: 7, group: "1" }] }))).code;
await post(`/api/org/${org}/outing/${oc}/schedule`, A, { startsAt: Date.now() - 40 * 60000, tz: "America/Chicago" });
const os = await sock(`/api/round/${oc}/connect`);
os.ws.send(JSON.stringify({ type: "join", player: { id: "pO", name: "Olive Ostrom", group: "1" } }));
await sleep(150);
os.ws.send(JSON.stringify({ type: "score", playerId: "pO", hole: 1, strokes: 4 }));
await sleep(200);

// ---------------- 2. a PRIVATE outing (no organizing club) shared by its organizer ----------------
const pv = await J(await post("/api/round", null, { name: "Smith family outing", ...LOC, course, outing: true, groupCount: 1, players: [{ id: "v1", name: "Vera Smith", hcp: 9, group: "1" }, { id: "v2", name: "Vic Smith", hcp: 11, group: "1" }] }));
const PV = pv.code;
const ps = await sock(`/api/round/${PV}/connect`, { type: "identify", pid: "v1", token: pv.adminToken, rid: 1 });
ps.ws.send(JSON.stringify({ type: "score", playerId: "v1", hole: 1, strokes: 5 })); // BEFORE the share
ps.ws.send(JSON.stringify({ type: "score", playerId: "v2", hole: 1, strokes: 6 }));
await sleep(200);
let r = await J(await post(`/api/round/${PV}/pace-share`, null, { orgId: org, token: "WRONG", on: true }));
ok(r.s === 403, "a private outing can only be shared by its organizer");
r = await J(await post(`/api/round/${PV}/pace-share`, null, { orgId: org, token: pv.adminToken }));
ok(r.ok && r.shared, `the organizer shares a private outing with the club (${r.s} ${r.error || ""})`);
ps.ws.send(JSON.stringify({ type: "score", playerId: "v1", hole: 2, strokes: 4 }));
ps.ws.send(JSON.stringify({ type: "score", playerId: "v2", hole: 2, strokes: 4 }));
await sleep(250);
// a club-owned outing can never be "shared" (it is already the club's own event)
r = await J(await post(`/api/round/${oc}/pace-share`, null, { orgId: org, token: "x" }));
ok(r.s === 409 || r.s === 403, `a club-owned outing is refused by the share route (${r.s} ${r.error})`);

// ---------------- 3. multi-round tournament: round 2 is played in its own scoring object ----------------
const GR = await mf.getDurableObjectNamespace("GOLF_ROUND");
const ORGNS = await mf.getDurableObjectNamespace("ORG");
const TP = "TPAR7";
await GR.get(GR.idFromName(TP)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: TP, name: "Club Championship", ...LOC, course, outing: true, tournament: true, tourRounds: 2, orgId: org, env: "prod", adminToken: "t".repeat(20), players: [{ id: "c1", name: "Cara Chu", hcp: 3, group: "1" }] }) });
await GR.get(GR.idFromName(TP + "R2")).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: TP + "R2", name: "Club Championship · Round 2", ...LOC, course, outing: true, tournament: true, tourParent: TP, tourRound: 2, orgId: org, env: "prod", adminToken: "u".repeat(20), players: [{ id: "c1", name: "Cara Chu", hcp: 3, group: "1" }] }) });
await ORGNS.get(ORGNS.idFromName(org)).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": A.id, "content-type": "application/json" }, body: JSON.stringify({ type: "tournament", code: TP, name: "Club Championship" }) });
const t2 = await sock(`/api/round/${TP}R2/connect`);
const nowT = Date.now();
t2.ws.send(JSON.stringify({ type: "__test_prog", groups: { "1": { h: { "1": { s: nowT - 30 * 60000, c: nowT - 25 * 60000 }, "2": { s: nowT - 12 * 60000, c: nowT - 9 * 60000 } }, first: nowT - 30 * 60000, upd: nowT - 9 * 60000 } } }));
await t2.waitFor((m) => m.type === "__test_prog_ok");
const t1 = await sock(`/api/round/${TP}/connect`);
const yday = nowT - 26 * 3600000;
t1.ws.send(JSON.stringify({ type: "__test_prog", groups: { "1": { h: { "1": { s: yday, c: yday + 60000 } }, first: yday, upd: yday + 60000 } } }));
await t1.waitFor((m) => m.type === "__test_prog_ok");

// ---------------- 4. Ryder Cup match AND an everyday round of the same golfers (overlapping projections) ----------------
const H = await acct("Hal"), K = await acct("Kim");
const CREATOR = await acct("Cup Creator"); // P10-A: creating a Cup requires a signed-in account
const cc = await J(await post("/api/cup/create", CREATOR, { name: "Members Cup", course: { customCard: { reason: "test scorecard" }, name: "Meadowbrook", lat: 43.2, lng: -89.1, holes: course }, roster: [{ id: "acct_" + H.id, name: "Hal Hunt", hcp: 5, team: "A" }, { id: "acct_" + K.id, name: "Kim Kerr", hcp: 6, team: "B" }] }));
const CUPC = cc.code, CTOK = cc.adminToken;
const cws = await sock(`/api/cup/${CUPC}/connect`);
await sleep(120);
cws.ws.send(JSON.stringify({ type: "sessionAdd", token: CTOK, name: "Singles", format: "singles" }));
await sleep(150);
const sessId = cws.last()?.sessions?.[0]?.id;
cws.ws.send(JSON.stringify({ type: "matchAdd", token: CTOK, sessionId: sessId, sideA: ["acct_" + H.id], sideB: ["acct_" + K.id] }));
await sleep(150);
const mid = cws.last()?.matches?.[0]?.id;
ok(sessId && mid, `Cup session and singles match with account seats (${sessId}, ${mid})`);
ok((await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: CTOK }))).ok, "commissioner shares the Cup");
cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: mid, slot: "acct_" + H.id, hole: 0, value: 4, reqId: "c1" }));
cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: mid, slot: "acct_" + K.id, hole: 0, value: 5, reqId: "c2" }));
await sleep(200);
// Hal ALSO keeps an everyday round of the same two golfers and shares it signed in (verified account).
const ev = await J(await post("/api/round", null, { name: "Hal & Kim", ...LOC, course, players: [{ id: "p1", name: "Hal Hunt", hcp: 5 }, { id: "p2", name: "Kim Kerr", hcp: 6 }] }));
const EVC = ev.code;
const es = await sock(`/api/round/${EVC}/connect`, { type: "identify", pid: "p1", token: ev.adminToken, rid: 1 });
r = await J(await post(`/api/round/${EVC}/pace-share`, H, { orgId: org, token: ev.adminToken }));
ok(r.ok, "the host shares the everyday round signed in");
es.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: 1, strokes: 4 }));
es.ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: 1, strokes: 5 }));
await sleep(250);
// [INTEL8] one shared golfer and ONE common hole is not proof: both groups stay on the board, marked uncertain.
// (INTEL-NAV folded here on one hole; the assertions below now run after three aligned holes.)
{
  const b1 = await board();
  ok(b1.rounds.some((x) => x.code === AL(org, EVC)) && b1.rounds.some((x) => x.code === AL(org, CUPC)) && b1.intel.dedup.groups === 0, "[INTEL8] after one hole: the Cup match and the everyday round are both kept (not proven)");
  ok(b1.intel.dedup.uncertain === 1 && b1.intel.groups.filter((g) => g.assoc === "uncertain").length === 2, `[INTEL8] both groups marked 'uncertain' for staff (${JSON.stringify(b1.intel.dedup)})`);
  const e1 = b1.rounds.find((x) => x.code === AL(org, EVC));
  ok(e1 && Object.values(e1.maybe || {}).flat().includes("cup") && !JSON.stringify(b1).includes(EVC) && !JSON.stringify(b1).includes(CUPC), "[INTEL8] the board round says 'maybe Ryder Cup' and still carries no code");
}
for (const h of [1, 2]) {
  cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: mid, slot: "acct_" + H.id, hole: h, value: 4, reqId: "c" + h + "a" }));
  cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: mid, slot: "acct_" + K.id, hole: h, value: 5, reqId: "c" + h + "b" }));
  es.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: h + 1, strokes: 4 }));
  es.ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: h + 1, strokes: 5 }));
}
await sleep(300);

// ================= the board: every format, once =================
let b = await board();
ok(b.ok && b.intel, "board carries the unified intel summary");
const srcs = b.rounds.map((x) => x.src);
ok(srcs.filter((s) => s === "outing").length === 2, `club outing and private outing both on the board, both Outing (${srcs})`);
ok(b.rounds.some((x) => x.code === TP) && b.rounds.some((x) => x.code === TP + "R2" && x.src === "tournament"), "multi-round tournament: round 1 (parent) and round 2 (child object) are both on the board");
ok(b.rounds.some((x) => x.code === AL(org, CUPC) && x.src === "cup"), "Ryder Cup on the board under its alias");
ok(!b.rounds.some((x) => x.code === AL(org, EVC)), "the everyday round that duplicates the Cup match is NOT a second board round");
ok(b.intel.dedup.groups === 1 && b.intel.dedup.merged.some((m) => m.kept === "cup" && m.also === "everyday"), `de-dup reported: Cup match kept, everyday projection folded (${JSON.stringify(b.intel.dedup)})`);
const cupG = b.intel.groups.find((g) => g.key === `${AL(org, CUPC)}:${mid}`);
ok(cupG && cupG.also.includes("everyday"), "the Cup match group says it is also scored as an everyday round");
ok(b.intel.counts.bySource.cup?.golfers === 2 && !b.intel.counts.bySource.everyday, `Hal and Kim counted once (cup: ${JSON.stringify(b.intel.counts.bySource)})`);
// each format contributes exactly once. P15: yesterday's tournament round (last heard from 26 hours ago) is not on the
// course now, so round 2 is the tournament's one group in the live summary (both rounds stay readable on the board above).
const bySrc = b.intel.groups.reduce((a, g) => ({ ...a, [g.src]: (a[g.src] || 0) + 1 }), {});
ok(bySrc.cup === 1 && bySrc.tournament === 1 && b.intel.groups.some((g) => g.key === `${TP}R2:1`) && bySrc.outing === 2 && !bySrc.everyday, `each format contributes exactly once: cup 1, tournament 1 (today's round 2, not yesterday's round 1), outing 2 (club + private), everyday 0 (folded) (${JSON.stringify(bySrc)})`);
ok(new Set(b.intel.groups.map((g) => g.key)).size === b.intel.groups.length, "no group key appears twice");
const active = b.intel.groups.filter((g) => g.status !== "done" && g.status !== "notstarted");
ok(b.intel.counts.groups === active.length, "count of active groups equals the de-duplicated group list");
// measured vs score-entry vs estimate, never measured from score times
ok(b.intel.groups.every((g) => ["measured", "reported", "score-entry", "scheduled", "estimate", "none"].includes(g.holeEvidence) && ["measured", "reported", "score-entry", "scheduled", "estimate", "none"].includes(g.paceEvidence)), "every group carries an evidence class for its hole and pace");
ok(!b.intel.groups.some((g) => g.paceEvidence === "measured"), "no pace figure is labelled measured (pace comes from score-entry timing or estimates)");
ok(b.intel.groups.filter((g) => g.src === "cup" || g.src === "tournament").every((g) => g.paceEvidence !== "measured" && g.paceEvidence !== "reported"), "competition formats use the same vocabulary");

// ================= separation of administration from intelligence =================
const bj = JSON.stringify(b);
ok(!bj.includes(PV) && !bj.includes(CUPC) && !bj.includes(EVC), "ADVERSARIAL: no shared code anywhere in the board response (codes open rosters and scorecards)");
ok(!/Vera|Vic Smith|Smith family|Hal Hunt|Kim Kerr|acct_|a:a_/.test(bj), "ADVERSARIAL: no shared golfer names, event names, account seats or identity tokens on the board");
ok(!/"_ids"|"_ref"|"_real"|"_auth"|"_also"|"_dedup"/.test(bj), "server-only fields never leave the Worker");
const pvr = b.rounds.find((x) => x.code === AL(org, PV));
ok(pvr && pvr.paceOnly && pvr.src === "outing" && /Private outing/.test(pvr.name), `private outing: pace-only, labelled Private outing (${pvr?.name})`);
ok(pvr && !pvr.progress?.["1"]?.h?.["1"] && pvr.progress?.["1"]?.h?.["2"]?.s > 0, `consent is not retroactive: hole 1 (scored before the share) is not passed on, hole 2 is (${JSON.stringify(pvr?.progress)})`);
ok(pvr && !JSON.stringify(pvr.progress).includes('"gf"') && !JSON.stringify(pvr.progress).includes('"gl"'), "private outing: no GPS arrival stamps reach the club");
ok(pvr && Object.values(pvr.state.scores || {}).every((row) => Object.values(row).every((v) => v === 0)), "private outing: which holes were scored, never the scores");
// the alias opens nothing
ok((await mf.dispatchFetch(`${base}/api/round/${AL(org, PV)}`)).status !== 200 || !(await (await mf.dispatchFetch(`${base}/api/round/${AL(org, PV)}`)).text()).includes("Vera"), "the alias is not a round code (opens nothing)");
// org get + reports scrub too
const gv = await J(await get(`/api/org/${org}/get`, P));
ok(gv.ok && !JSON.stringify(gv).includes(PV) && !JSON.stringify(gv).includes(CUPC) && (gv.paceLinks || []).some((l) => l.code === AL(org, PV)), "org view: shared links listed by alias, never by code");
const rp = await J(await get(`/api/org/${org}/reports?days=30`, P));
ok(rp.ok && !JSON.stringify(rp).includes(PV) && !JSON.stringify(rp).includes(CUPC) && !JSON.stringify(rp).includes(EVC), "reports: no shared code");
ok(rp.dedup && rp.dedup.groups >= 1, `reports run over the same de-duplicated field (${JSON.stringify(rp.dedup)})`);
// staff actions by alias still work (ranger contact, sighting, removal)
r = await J(await post(`/api/org/${org}/ranger`, P, { code: AL(org, PV), group: "1", action: "contacted" }));
ok(r.ok && !JSON.stringify(r).includes(PV), `ranger contact on a shared group by alias (${r.s} ${r.error || ""})`);
r = await J(await post(`/api/org/${org}/ranger`, P, { code: AL(org, PV), group: "1", action: "seen", hole: 3 }));
ok(r.ok, "staff sighting on a shared group by alias");
b = await board();
ok(b.ranger[`${AL(org, PV)}:1`] && b.seen[`${AL(org, PV)}:1`] && b.tv[`${AL(org, PV)}:1`] >= 101, "board returns the mark, the sighting and the tracking number under the alias");
const pvG = b.intel.groups.find((g) => g.key === `${AL(org, PV)}:1`);
ok(pvG && pvG.holeEvidence === "measured" && pvG.hole === 3, `a staff sighting makes the position measured (${pvG?.holeEvidence} ${pvG?.hole})`);
const tvNoBefore = b.tv[`${AL(org, CUPC)}:${mid}`];
// the TV shows every group once, no codes, no names
const tvA = await J(await get(`/api/org/${org}/tv`, P));
ok(tvA.ok && tvA.rows.length === b.intel.groups.filter((g) => g.tvNo != null).length, `TV rows = de-duplicated groups (${tvA.rows.length})`);
ok(!/Vera|Hal|Kim|Olive|Cara|Smith|Championship|Members Cup/.test(JSON.stringify(tvA).replace(/"club":"[^"]*"/, "")) && !JSON.stringify(tvA).includes(CUPC) && !JSON.stringify(tvA).includes(PV), "TV: no names, event names or codes");
ok(new Set(tvA.rows.map((x) => x.no)).size === tvA.rows.length, "TV: one number per group");
ok(tvA.rows.filter((x) => x.kind === "Ryder Cup").length === 1 && !tvA.rows.some((x) => x.kind === "Everyday group"), "TV: the Cup match appears once; its everyday duplicate does not");

// ================= dashboard endpoint authorization =================
const G = await acct("Golfer"); // ordinary golfer, no club role
for (const [p, label] of [[`/api/org/${org}/board`, "board"], [`/api/org/${org}/reports?days=30`, "reports"], [`/api/org/${org}/get`, "org view"], [`/api/org/${org}/tv`, "TV (signed-in preview)"], [`/api/org/${org}/outing/${oc}/detail`, "outing detail"]]) {
  const x = await get(p, G);
  ok(x.status === 403, `golfer refused: ${label} (${x.status})`);
  const y = await get(p, null);
  ok(y.status === 401, `no account refused: ${label} (${y.status})`);
}
ok((await J(await post(`/api/org/${org}/pace-links`, G, { code: AL(org, PV) }))).s === 403, "golfer cannot remove a shared round");
ok((await J(await post(`/api/org/${org}/ranger`, G, { code: oc, group: "1", action: "contacted" }))).s === 403, "golfer cannot record ranger contacts");
ok((await J(await post(`/api/org/${org}/tv-key`, G, {}))).s === 403, "golfer cannot mint a display link");
for (const [who, a] of [["viewer", V], ["pro-shop", P], ["manager", M], ["owner", A]]) {
  const x = await J(await get(`/api/org/${org}/board`, a));
  ok(x.ok && x.intel, `staff allowed: ${who} reads the board`);
}
ok((await J(await get(`/api/org/${org}/reports?days=7`, V))).ok, "staff allowed: viewer reads reports");
// revoked staff
await post(`/api/org/${org}/revoke`, A, { accountId: V.id });
ok((await get(`/api/org/${org}/board`, V)).status === 403 && (await get(`/api/org/${org}/reports?days=7`, V)).status === 403 && (await get(`/api/org/${org}/tv`, V)).status === 403, "revoked staff refused on board, reports and TV at once");
// revocable clubhouse display link
const k1 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k1 }))).ok, "display link works without sign-in");
const k2 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
ok((await get(`/api/org/${org}/tv`, null, { "x-tv-key": k1 })).status === 403, "rotated display link refused");
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 }))).ok, "new display link works");
await post(`/api/org/${org}/tv-key`, P, { action: "disable" });
ok((await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 })).status === 403, "turned-off display link refused");
ok((await get(`/api/org/${org}/board`, null, { "x-tv-key": k1 })).status === 401, "a display key never opens the staff board");

// ================= withdrawal still works through the unified path =================
r = await J(await post(`/api/round/${EVC}/pace-share`, null, { orgId: org, token: ev.adminToken, on: false }));
b = await board();
ok(r.ok && b.intel.dedup.groups === 0 && b.rounds.some((x) => x.code === AL(org, CUPC)), "the everyday share withdrawn: nothing to fold, the Cup match stays");
ok(b.tv[`${AL(org, CUPC)}:${mid}`] === tvNoBefore, "the Cup match keeps its anonymous tracking number through the change");
r = await J(await post(`/api/org/${org}/pace-links`, P, { code: AL(org, PV) }));
b = await board();
ok(r.ok && !b.rounds.some((x) => x.code === AL(org, PV)) && !JSON.stringify(r).includes(PV), "staff remove the private outing by alias (response carries no code)");
const pr = await J(await GR.get(GR.idFromName(PV)).fetch("https://do/progress"));
ok(!pr.attach && Object.keys(pr.groups || {}).length === 0, "removal detached the private outing and deleted its stamps");

// ================= x COURSE-COMP: club-owned vs private competitions feed intelligence exactly once =================
{
  const b0 = await board();
  const cupG0 = b0.intel.groups.filter((g) => g.src === "cup").length, tourG0 = b0.intel.groups.filter((g) => g.src === "tournament").length;
  // a CLUB Ryder Cup (COURSE-COMP owner marker = this club): no share needed, the club's own event
  const cc2 = await J(await post(`/api/org/${org}/cup`, M, { cfg: { name: "Club Cup", course: { customCard: { reason: "test scorecard" }, name: "Meadowbrook", lat: 43.2, lng: -89.1, holes: course } } }));
  ok(cc2.ok && cc2.code && cc2.adminToken, "manager creates a club-owned Ryder Cup (COURSE-COMP route)");
  const ccs = await sock(`/api/cup/${cc2.code}/connect`); await sleep(120);
  // P10-G: a staff grant works only on a socket that has proven the grant's own account.
  { const n0 = ccs.inbox.length; ccs.ws.send(JSON.stringify({ type: "staffHello", token: cc2.adminToken, acctId: M.id, acctSecret: M.secret }));
    const t0 = Date.now(); while (!ccs.inbox.slice(n0).some((m) => m.type === "state" || m.type === "denied") && Date.now() - t0 < 3000) await sleep(15); }
  ccs.ws.send(JSON.stringify({ type: "rosterAdd", token: cc2.adminToken, reqId: "r1", players: [{ name: "Gus Green", team: "A" }, { name: "Gil Gray", team: "B" }] })); await sleep(200);
  const ros = ccs.last()?.roster || [];
  ccs.ws.send(JSON.stringify({ type: "sessionAdd", token: cc2.adminToken, name: "Singles", format: "singles" })); await sleep(150);
  const s2 = ccs.last()?.sessions?.[0]?.id;
  ccs.ws.send(JSON.stringify({ type: "matchAdd", token: cc2.adminToken, sessionId: s2, sideA: [ros[0]?.id], sideB: [ros[1]?.id] })); await sleep(150);
  const m2 = ccs.last()?.matches?.[0]?.id;
  ccs.ws.send(JSON.stringify({ type: "score", token: cc2.adminToken, matchId: m2, slot: ros[0]?.id, hole: 0, value: 4, reqId: "x1" }));
  ccs.ws.send(JSON.stringify({ type: "score", token: cc2.adminToken, matchId: m2, slot: ros[1]?.id, hole: 0, value: 4, reqId: "x2" }));
  await sleep(250);
  ok(ros.length === 2 && s2 && m2, `club Cup roster, session and match (${ros.length}, ${s2}, ${m2})`);
  let bx = await board();
  const clubRows = bx.rounds.filter((x) => x.code === cc2.code);
  ok(clubRows.length === 1 && clubRows[0].src === "cup" && clubRows[0].paceOnly, `the club Cup feeds the board once, without a share, pace-only (${clubRows.length})`);
  ok(bx.intel.groups.filter((g) => g.src === "cup").length === cupG0 + 1, "intel: one more Ryder Cup group, no more");
  ok(!/Gus Green|Gil Gray/.test(JSON.stringify(bx)), "club Cup on the board: same privacy rules as a shared Cup (no golfer names)");
  // the commissioner (staff) ALSO shares it: two projections of one object -> counted once, the owned one kept
  r = await J(await post(`/api/cup/${cc2.code}/pace-share`, M, { orgId: org, token: cc2.adminToken })); // P10-G: presented by its account
  ok(r.ok, "the club Cup is also shared through the commissioner route");
  bx = await board();
  ok(bx.rounds.filter((x) => x.code === cc2.code || x.code === AL(org, cc2.code)).length === 1 && bx.intel.groups.filter((g) => g.src === "cup").length === cupG0 + 1, "owned + shared projections of the club Cup count once");
  ok(bx.intel.dedup.objects >= 1, `object de-dup reached through the routes (${JSON.stringify(bx.intel.dedup)})`);
  ok(!bx.rounds.some((x) => x.code === AL(org, cc2.code)), "the club's own code is never aliased (its console needs it)");
  // facility routes go through the same staff scrub: the list carries the club's own code, never a golfer-shared one
  const cl = await J(await get(`/api/org/${org}/competitions`, M));
  ok(cl.ok && cl.competitions.some((c) => c.code === cc2.code) && !JSON.stringify(cl).includes(CUPC) && !JSON.stringify(cl).includes(EVC), "competitions list: club code kept, no golfer-shared code");
  // a PRIVATE (golfer-organized) tournament: only its organizer can share it; then it counts once, pace-only, aliased
  const G1 = await acct("Org Golfer"), G2 = await acct("Reg One"), G3 = await acct("Reg Two");
  const pt = await J(await post("/api/tournaments/private", G1, { cfg: { name: "Buddies Open", startsAt: Date.now() + 3600000, checkin: "off", course: { customCard: { reason: "test scorecard" }, id: "mb", name: "Meadowbrook", where: "WI", lat: 43.2, lng: -89.1, teeName: "Blue", layout: "9", holeNums: course.map((h) => h.num), pars: PARS, si: course.map((h) => h.si), yards: PARS.map(() => 360) } }, lat: 43.2, lng: -89.1 }));
  ok(pt.ok && pt.owner?.kind === "golfer", "a golfer creates a private tournament at the club's course");
  await post(`/api/tournament/${pt.code}/organize`, G1, { action: "publish" });
  for (const g of [G2, G3]) await post(`/api/tournament/${pt.code}/register`, g, { name: g === G2 ? "Rex Reed" : "Ria Rowe", hcpIndex: 9 });
  await post(`/api/tournament/${pt.code}/organize`, G1, { action: "drawGroups", order: "registration" });
  await post(`/api/tournament/${pt.code}/organize`, G1, { action: "start" });
  bx = await board();
  ok(!bx.rounds.some((x) => x.code === pt.code || x.code === AL(org, pt.code)), "an unshared private tournament gives the club nothing");
  r = await J(await post(`/api/round/${pt.code}/pace-share`, G2, { orgId: org, organize: true }));
  ok(!r.ok && r.s === 403, `a registrant (not the organizer) cannot share it (${r.s} ${r.error})`);
  r = await J(await post(`/api/round/${pt.code}/pace-share`, M, { orgId: org, organize: true }));
  ok(!r.ok && r.s === 403, `club staff cannot share a private tournament (${r.s} ${r.error})`);
  r = await J(await post(`/api/round/${pt.code}/pace-share`, G1, { orgId: org, organize: true }));
  ok(r.ok && r.shared, `the organizer shares the private tournament (${r.s} ${r.error || ""})`);
  const pts = await sock(`/api/round/${pt.code}/connect`); const nP = Date.now();
  pts.ws.send(JSON.stringify({ type: "__test_prog", groups: { "1": { h: { "1": { s: nP - 600000, c: nP - 300000 } }, first: nP - 600000, upd: nP - 300000 } } }));
  await pts.waitFor((m2) => m2.type === "__test_prog_ok");
  bx = await board();
  const ptRows = bx.rounds.filter((x) => x.code === AL(org, pt.code));
  ok(ptRows.length === 1 && ptRows[0].src === "tournament" && ptRows[0].paceOnly && /^Private tournament/.test(ptRows[0].name), `the private tournament feeds the club once, pace-only, under its alias (${JSON.stringify(ptRows.map((x) => [x.src, x.name]))})`);
  ok(bx.intel.groups.filter((g) => g.src === "tournament").length >= tourG0 + 1, "intel: the private tournament's group is in the tournament format");
  ok(!JSON.stringify(bx).includes(pt.code) && !/Rex Reed|Ria Rowe|Buddies Open/.test(JSON.stringify(bx)), "no code, registrant names or event name reach staff");
  r = await J(await post(`/api/round/${pt.code}/pace-share`, G1, { orgId: org, organize: true, on: false }));
  bx = await board();
  ok(r.ok && !bx.rounds.some((x) => x.code === AL(org, pt.code)), "the organizer withdraws it: gone at once");
  try { ccs.ws.close(); pts.ws.close(); } catch { /* */ }
}

try { os.ws.close(); ps.ws.close(); t1.ws.close(); t2.ws.close(); cws.ws.close(); es.ws.close(); } catch { /* */ }
await mf.dispose();
console.log(`INTEL-NAV routes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
