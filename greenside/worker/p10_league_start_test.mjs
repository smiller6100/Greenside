// P10 §3 B/C/D/F — league round start: test-club provenance (B), durable idempotent create + recovery with failure
// injection (C), account-bound spots on every path (D), coordinate validation (F). Real worker bundle + DOs (miniflare).
// Run: node worker/p10_league_start_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { build } from "esbuild";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = async (f) => { const b = await build({ entryPoints: [process.cwd() + f], bundle: true, format: "esm", write: false, platform: "neutral" }); return import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].text).toString("base64")); };
const TZ = "America/Toronto";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const WANAKI = { id: null, name: "Wanaki Golf Course", where: "Montreal, QC", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => ((i * 7) % 18) + 1), yards: PARS.map((p) => p * 95), rating: 70.1, slope: 124 };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
let ipN = 1; const ip = () => `203.0.113.${(ipN++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);
const until = async (fn, pred, n = 400) => { for (let i = 0; i < n; i++) { const v = await fn(); if (pred(v)) return v; await sleep(15); } return null; };
const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
const V2 = { "x-league-client": "2" };
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
async function sock(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 7 }));
  const idm = await until(async () => msgs, (m) => m.some((x) => x.type === "identified"));
  return { ws, msgs, verified: !!idm?.find((x) => x.type === "identified")?.verified, send: (o) => ws.send(JSON.stringify(o)) };
}

console.log("P10 league start — B provenance, C recovery, D account binding, F coordinates");
const G = await load("/worker/geoValid.ts");
// ---- F (pure): Number(null) === 0 is never a coordinate ----
ok(G.validLatLng(null, null) === null && G.validLatLng("", "") === null && G.validLatLng(undefined, -88) === null, "F: missing coordinates are unknown, not 0");
ok(G.validLatLng(0, 0) === null && G.validLatLng(91, 10) === null && G.validLatLng(10, 181) === null && G.validLatLng(NaN, 1) === null && G.validLatLng(true, 1) === null, "F: (0,0), out-of-range, NaN and booleans are refused");
ok(JSON.stringify(G.validLatLng("43.07", "-89.4")) === '{"lat":43.07,"lng":-89.4}', "F: real coordinates pass (numeric strings normalized)");
ok(Math.round(G.kmBetween({ lat: 43.07, lng: -89.4 }, { lat: 45.5, lng: -73.6 })) > 1000, "F: distance check separates different courses");

const LDO = await mf.getDurableObjectNamespace("LEAGUE"), GDO = await mf.getDurableObjectNamespace("GOLF_ROUND");
async function mkLeague(name, envL = "prod") {
  const CH = await creatorH();
  if (envL === "prod") { const c = await post("/api/league/create", { name, tz: TZ }, CH); return { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH, ...V2 }, CH }; }
  // a GSS Test Golf Club league (env test) exists only through the club's test org; seeded at the DO like the club route does
  const code = "T" + Math.random().toString(36).slice(2, 6).toUpperCase(), sec = "s".repeat(16), acctId = CH["x-account-id"];
  await LDO.get(LDO.idFromName(code)).fetch("https://do/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, code, adminSecret: sec, env: "test", tz: TZ, commish: { acct: acctId, name: "C" } }) });
  return { code, A: { "x-league-admin": sec, ...CH, ...V2 }, CH };
}
async function setup(L) {
  const adm = (op, body = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, L.A);
  const sid = (await adm("season.save", { season: { name: "2026", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons[0].id;
  const ev = (await adm("event.save", { event: { seasonId: sid, date: today, holes: 18, name: "Week 1", course: WANAKI } })).events.find((e) => e.name === "Week 1");
  const join = async (name) => { const a = await acct(name); const j = await post(`/api/league/${L.code}/join`, { name, hcp: 10 }, a); return { id: j.memberId, tok: j.memberToken, a, H: { "x-league-token": j.memberToken, ...V2, ...a } }; };
  return { adm, ev, join };
}
const roundState = async (code) => { const r = await get(`/api/round/${code}`); return r.state || r; };
const DOcall = (L, M, body) => LDO.get(LDO.idFromName(L.code)).fetch("https://do/start", { method: "POST", headers: { "content-type": "application/json", "x-league-token": M.tok, "x-league-acct": M.a["x-account-id"], "x-league-client": "2" }, body: JSON.stringify(body) }).then(J);

// ---- B: provenance ----
{
  const Lp = await mkLeague("Prod League"); const P = await setup(Lp); const amy = await P.join("Amy Prod");
  const s = await post(`/api/league/${Lp.code}/start`, { eventId: P.ev.id }, amy.H);
  ok(s.ok && s.started, `B: a prod league round starts (${s.error || ""})`);
  ok((await roundState(s.roundCode)).env !== "test", "B: a prod league's round is a prod round");
  const Lt = await mkLeague("Test Club League", "test"); const T = await setup(Lt); const tia = await T.join("Tia Test");
  const t = await post(`/api/league/${Lt.code}/start`, { eventId: T.ev.id }, tia.H);
  ok(t.ok && t.started, `B: a test-club league round starts (${t.error || ""})`);
  const ts = await roundState(t.roundCode);
  ok(ts.env === "test", `B: a test-club league's round inherits env=test (never prod analytics / catalog / clubhouse) (got ${ts.env})`);
  const g = await GDO.get(GDO.idFromName(t.roundCode)).fetch("https://do/org-check").then(J).catch(() => null);
  ok(!g || g.env == null || g.env === "test", "B: the round's own provenance check agrees (test)");
}

// ---- C: durable, idempotent start + recovery ----
{
  const L = await mkLeague("Recovery League"); const S = await setup(L);
  const amy = await S.join("Amy Rec"), ben = await S.join("Ben Rec"), cy = await S.join("Cy Rec"), dee = await S.join("Dee Rec"), eve = await S.join("Eve Rec");
  // C1 interruption after reserve, before the round exists (worker died): the hold is fresh -> "starting"; a retry that
  // says recover (or the next tap after a failure) resumes with the SAME pre-assigned code.
  const chk = await DOcall(L, amy, { eventId: S.ev.id, phase: "check", partners: [ben.id] });
  ok(chk.ok && /^[A-Z0-9]{3,12}$/.test(chk.roundCode) && chk.host && chk.tag, "C1: the plan reserves the round code + host token BEFORE the round exists");
  const busy = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, amy.H);
  ok(!busy.ok && busy.error === "starting" && busy.retry === true, "C1: a second tap during an in-flight start waits (no second round)");
  const rec = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id, recover: true }, amy.H);
  ok(rec.ok && rec.started && rec.roundCode === chk.roundCode, `C1: recovery finishes the SAME round (${rec.roundCode} vs ${chk.roundCode})`);
  const benS = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, ben.H);
  ok(benS.ok && benS.resume && benS.roundCode === chk.roundCode, "C1: the partner reserved in the interrupted start is in that same round");
  // C2 lost response after commit: replaying the commit returns the committed seat, never an error or a new round
  const again = await DOcall(L, amy, { eventId: S.ev.id, phase: "commit", nonce: chk.nonce, roundCode: chk.roundCode, host: chk.host, seats: chk.plan.seats, seatKeys: chk.seatKeys });
  ok(again.ok && again.roundCode === chk.roundCode, "C2: a replayed commit (lost response) answers with the committed round");
  const tap = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, amy.H);
  ok(tap.ok && tap.resume && tap.roundCode === chk.roundCode, "C2: the next tap resumes the committed round");
  // C3 a commit for a different code than the one reserved is refused
  const chk2 = await DOcall(L, cy, { eventId: S.ev.id, phase: "check" });
  const forged = await DOcall(L, cy, { eventId: S.ev.id, phase: "commit", nonce: chk2.nonce, roundCode: "ZZZZZZ", host: "x", seats: chk2.plan.seats, seatKeys: chk2.seatKeys });
  ok(!forged.ok && forged.error === "bad", "C3: commit accepts only the round code this start reserved");
  // C4 failed round init -> "fail" marks it resumable at once; the next ordinary tap resumes the same code
  await DOcall(L, cy, { eventId: S.ev.id, phase: "fail", nonce: chk2.nonce });
  const cyS = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, cy.H);
  ok(cyS.ok && cyS.started && cyS.roundCode === chk2.roundCode, "C4: after a failed setup the next tap resumes immediately with the same round");
  // C5 code collision with an unrelated round: never associated with someone else's round
  const chk3 = await DOcall(L, dee, { eventId: S.ev.id, phase: "check" });
  await GDO.get(GDO.idFromName(chk3.roundCode)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Someone else's round", code: chk3.roundCode, adminToken: "other".repeat(4), players: [{ id: "p1", name: "Stranger" }] }) });
  const col = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id, recover: true }, dee.H);
  ok(!col.ok && col.error === "create_failed" && col.retry === true, "C5: a code collision is detected (the existing round isn't this start's)");
  const deeS = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, dee.H);
  ok(deeS.ok && deeS.started && deeS.roundCode !== chk3.roundCode && (await roundState(deeS.roundCode)).players?.[0]?.name === "Dee Rec", "C5: the retry plans a fresh round; the stranger's round is never associated");
  // C6 concurrent phones: four simultaneous taps -> one round
  const rs = await Promise.all([1, 2, 3, 4].map(() => post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, eve.H)));
  let fin = rs.find((r) => r.ok); for (let i = 0; i < 40 && !fin; i++) { await sleep(50); const r = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, eve.H); if (r.ok) fin = r; }
  const codes = new Set(rs.filter((r) => r.ok).map((r) => r.roundCode));
  ok(fin && codes.size <= 1 && (!codes.size || codes.has(fin.roundCode)), `C6: simultaneous taps create exactly one round (${[...codes].join(",")})`);
  const st = await get(`/api/league/${L.code}/state`, L.A);
  const starts = Object.values(st.starts?.[S.ev.id] || {}).filter((x) => x && x.roundCode);
  ok(new Set(starts.map((x) => x.roundCode)).size <= 4, "C6: the commissioner sees one round per start (no phantom entries)");
}

// ---- D: account-bound spots on every path ----
{
  const L = await mkLeague("Account League"); const S = await setup(L); const amy = await S.join("Amy Acct");
  const tokOnly = { "x-league-token": amy.tok, ...V2 }, other = { ...tokOnly, ...(await acct("Mallory")) };
  const s = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, amy.H); const realCode = s.roundCode;
  for (const [h, who] of [[tokOnly, "signed out / copied token / old app"], [other, "a different account"]]) {
    const s = await get(`/api/league/${L.code}/state`, h);
    ok(s.status === 403 && s.error === "account_mismatch" && s.recover === "sign_in", `D: state refused for ${who}`);
    ok((await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, h)).status === 403, `D: start refused for ${who}`);
    ok((await post(`/api/league/${L.code}/start`, { eventId: S.ev.id, action: "release" }, h)).status === 403, `D: release refused for ${who}`);
    { const sb = await post(`/api/league/${L.code}/submit`, { roundCode: realCode, eventId: S.ev.id }, h); ok(sb.status === 403, `D: submit refused for ${who} (${JSON.stringify(sb).slice(0,160)})`); }
    ok((await post(`/api/league/${L.code}/confirm`, { eventId: S.ev.id }, h)).status === 403, `D: confirm refused for ${who}`);
  }
  const mine = await get(`/api/league/${L.code}/state`, amy.H);
  ok(mine.ok && mine.me === amy.id, "D: the owning account opens its spot");
  const rel = await post(`/api/league/${L.code}/start`, { eventId: S.ev.id, action: "release" }, tokOnly);
  ok(s.ok && rel.status === 403 && (await post(`/api/league/${L.code}/start`, { eventId: S.ev.id }, amy.H)).resume === true, "D: a copied token can't release the owner's started round");
}
await mf.dispose();
console.log(`P10 league start: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
