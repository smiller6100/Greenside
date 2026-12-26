// Simulator golf on the server: scanning (the vision model is a stand-in, ux/ai_stub.mjs; everything around it is real),
// storing on the golfer's account, editing, deleting, restoring, who can read it, and that no course data changes.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { withAi } from "../ux/ai_stub.mjs";
import * as M from "../sim_bundle.mjs";
import { CARDS, PAR, AVA, BO } from "./fixtures/sim_cards.mjs";
let pass = 0, fail = 0; const T = (n, c, d) => { if (c) pass++; else { fail++; console.log("FAIL:", n, d === undefined ? "" : JSON.stringify(d).slice(0, 400)); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const DO = (c) => ({ className: c, useSQLite: true });
let answer = () => CARDS[0].reply;
const { options, seen } = withAi({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, outboundService: () => { outside++; return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }, (x) => answer(x));
let outside = 0; const mf = new Miniflare(options); await mf.ready; const base = "http://localhost"; let ipn = 0;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, text: t, ...JSON.parse(t) }; } catch { return { s: r.status, text: t }; } };
const rq = (method) => (p, a, b, ip) => mf.dispatchFetch(base + p, { method, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": ip || `198.51.100.${(++ipn % 250) + 1}` }, body: b ? JSON.stringify(b) : undefined }).then(J);
const put = rq("PUT"), get = rq("GET"), post = rq("POST"), del = rq("DELETE");
const signup = async (username, name) => { const d = await post("/api/account/signup", null, { username, password: "secret-pw-1", name }); if (!d.ok) throw new Error("signup " + d.text); return { id: d.accountId, secret: d.secret }; };
const ANA = await signup("ana_sim", "Ana Ruiz"), BEN = await signup("ben_sim", "Ben Ross"), EVE = await signup("eve_sim", "Eve Stone");
const png = (n = 400) => { const b = new Uint8Array(n).fill(7); b.set([0x89, 0x50, 0x4e, 0x47]); return b; };
const scan = (bytes, q = "?holes=18&kind=sim", ip) => mf.dispatchFetch(base + "/api/scorecard/scan" + q, { method: "POST", headers: { "content-type": "application/octet-stream", "cf-connecting-ip": ip || `198.51.100.${(++ipn % 250) + 1}` }, body: bytes }).then(J);
const rounds = async (a) => { const d = await get("/api/account/me", a); return d.rounds || []; };
const catalog = async () => { const o = []; for (const q of ["Harbor", "Cedar", "Glacier", "Virtual"]) o.push((await get(`/api/courses/search?q=${q}`)).text.replace(/"(took|ms|ts)":\d+/g, "")); return JSON.stringify(o); };

const before = await catalog(); const outsideStart = outside;
// ---- scan
{
  const r = await scan(png()); T("a scanned card comes back read", r.s === 200 && r.kind === "sim" && eq(r.players[0].scores, AVA), r);
  T("the model got the picture itself, once", seen.length === 1 && seen[0].size === 400 && seen[0].mime === "image/png", seen);
  answer = () => null; const u = await scan(png()); T("nothing readable: a plain refusal, no scores", u.s === 422 && u.error === "unreadable" && !u.players);
  answer = () => CARDS[1].reply; const three = await scan(png()); T("a card with three golfers lists all three to choose from", three.players?.length === 3);
  answer = () => '{"course":"Old Card","players":[{"name":"Ana","scores":[4,5,3,4,4,4,3,5,4,4,3,4,5,4,4,3,4,5]}]}';
  const old = await scan(png(), "?holes=18"); T("the finished-card scan is unchanged", old.s === 200 && old.kind === undefined && old.players[0].scores[0] === 4);
  T("too small to be a picture", (await scan(new Uint8Array(20))).s === 422);
  T("too large is refused before it is read", (await scan(new Uint8Array(8 * 1024 * 1024 + 1))).s === 413);
  answer = () => CARDS[0].reply; let last = 0, n = 0; for (; n < 45 && last !== 429; n++) last = (await scan(png(), "?kind=sim", "198.51.100.251")).s; T("the same limit applies: 40 scans in ten minutes", last === 429 && n === 41, n);
}
// ---- store
const NUMS = PAR.map((_, i) => i + 1), by = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v]));
const mk = (course, scores, at, over = {}, o = {}) => M.recordFromDraft({ ...M.emptyDraft("18"), course, par: by(PAR), scores: by(scores), ...over }, { whenTs: at, name: "Ana Ruiz", acct: ANA.id, ...o });
const t1 = Date.parse("2026-12-14T17:00:00Z"); const a = mk("Harbor Links (Virtual)", AVA, t1, { stats: { 1: { putts: 2, fir: true } }, platform: "Studio 9" });
{
  const r = await put("/api/account/round", ANA, a); T("the round is stored on the account", r.ok === true, r);
  const s = (await rounds(ANA)).find((x) => x.code === a.code);
  T("with its whole card", s && eq(s.sim, a.sim) && s.playedAt === t1 && s.courseName === "Harbor Links (Virtual)", s);
  T("and nothing an older reader could count", s && eq(s.course, []) && eq(s.scores, {}) && eq(s.stats, {}) && s.handicapExcluded === true);
  const o = M.openSim(a); // a client that sends the opened card, with someone else's row beside it
  const dirty = { ...o, code: "sim_dirty00001", players: [...o.players, { id: "ip2", name: "Secretpartner" }], scores: { ...o.scores, ip2: by(BO) } };
  T("an opened card is accepted", (await put("/api/account/round", ANA, dirty)).ok === true); const d = (await rounds(ANA)).find((x) => x.code === "sim_dirty00001");
  T("but stored sealed, without the other golfer", d && eq(d.scores, {}) && d.players.length === 1 && !JSON.stringify(d).includes("Secretpartner"), d);
  T("a deleted round is gone", (await del("/api/account/round", ANA, { code: "sim_dirty00001" })).s === 200 && !(await rounds(ANA)).some((x) => x.code === "sim_dirty00001"));
  await put("/api/account/round", ANA, dirty); T("a late copy does not bring it back", !(await rounds(ANA)).some((x) => x.code === "sim_dirty00001"));
  const p = await put("/api/account/round", ANA, { ...a, code: "sim_bad0000001", sim: { ...a.sim, stats: { 1: { putts: 12 } } } }); T("more putts than strokes is refused", p.s === 422 && p.error === "stats-invalid", p);
  const b = await put("/api/account/round", ANA, { ...a, code: "sim_bad0000002", sim: { holes: 18 } }); T("an empty simulator round is refused", b.s === 422 && b.error === "bad-sim", b);
  T("neither was stored", !(await rounds(ANA)).some((x) => /sim_bad/.test(x.code)));
  T("signed out, nothing is stored", (await put("/api/account/round", null, a)).s === 401);
}
// ---- a round played live stays what it is
{
  const live = await post("/api/round", null, { name: "Live", formats: { gross: true }, players: [{ name: "Ana", hcp: 0 }], course: NUMS.map((n) => ({ num: n, par: 4, si: n })) });
  const code = live.code; T("setup: a live round exists", !!code, live);
  if (code) { await put("/api/account/round", ANA, { ...M.openSim(a), code }); const s = (await rounds(ANA)).find((x) => x.code === code); T("a live round cannot be relabelled as a simulator round", !s || s.sim === undefined, s); await del("/api/account/round", ANA, { code }); }
}
// ---- edit, delete, restore
{
  const d = M.draftFromRecord((await rounds(ANA)).find((x) => x.code === a.code)); d.scores[1] = 4; const e = M.recordFromDraft(d, { whenTs: t1 + 86400000, name: "", orig: a }, Date.now() + 5);
  T("an edit is stored under the same round", (await put("/api/account/round", ANA, e)).ok === true); const l = (await rounds(ANA)).filter((x) => x.sim);
  T("one round, corrected", l.length === 1 && l[0].sim.scores[1] === 4 && l[0].playedAt === t1 + 86400000, l.map((x) => x.code));
  await put("/api/account/round", ANA, a); T("a late copy of the older version does not undo it", (await rounds(ANA)).find((x) => x.code === a.code).sim.scores[1] === 4);
  T("another golfer cannot read it", !(await rounds(EVE)).some((x) => x.code === a.code));
  await del("/api/account/round", EVE, { code: a.code }); T("or delete it", (await rounds(ANA)).some((x) => x.code === a.code));
}
// ---- who else sees it, and what it does to outdoor figures
{
  const outdoorRound = { code: "OUTDR1", me: "p1", savedAt: t1, endedAt: t1, name: "Real Course", courseName: "Zqx Real Links", course: NUMS.map((n) => ({ num: n, par: 4, si: n })), players: [{ id: "p1", name: "Ana" }], scores: { p1: by(NUMS.map(() => 5)) }, stats: {}, teamMode: "individual" };
  await put("/api/account/round", ANA, outdoorRound); await post("/api/friends/request", BEN, { username: "ana_sim" }); const acc = await post("/api/friends/respond", ANA, { id: BEN.id, accept: true }); T("setup: Ben and Ana are friends", acc.ok === true, acc);
  const view = () => get(`/api/friends/view/${ANA.id}?v=2`, BEN); const names = /Harbor Links|Studio 9/;
  let v = await view(); T("a friend sees no simulator round until rounds are shared", v.ok === true && !names.test(v.text), v);
  await put("/api/friends/privacy", ANA, { rounds: false, stats: true }); v = await view(); T("the friend's statistics are outdoor golf only", v.stats?.full18?.n === 1 && v.stats.full18.best === 90 && !names.test(v.text), v);
  await put("/api/friends/privacy", ANA, { rounds: true, stats: true }); v = await view(); T("a listed simulator round is always marked as one, and the settings are not shown", (v.rounds || []).filter((r) => names.test(r.courseName)).every((r) => r.sim === true) && !/Studio 9/.test(v.text) && !v.text.includes(a.code), v);
  T("a stranger sees nothing", (await get(`/api/friends/view/${ANA.id}`, EVE)).s === 403);
}
T("a virtual course never reached the course catalog, and no map or address service was asked", (await catalog()) === before && outside === outsideStart, { outside, outsideStart });
console.log(`sim routes: ${pass} passed, ${fail} failed`); await mf.dispose(); process.exit(fail ? 1 : 0);
