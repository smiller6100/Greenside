// P12F — the authoritative course check on LEAGUE starts.
// Before this change no league start was ever validated: the check phase always reserves a round code, and the gate
// was skipped whenever a code was reserved. Switching it on naively refused every league on an uncatalogued course.
//   A. a week on a CATALOGUED course (it carries the catalog id) is validated like every other competition:
//      the right card starts and the round records the catalog id + revision; a par that is not the catalog's, a tee
//      the catalog does not have, an id the catalog does not know and a record flagged for review are refused, with
//      the commissioner named as the way out, and nothing is left reserved (the corrected week starts at once)
//   B. a week on the league's OWN card (no catalog id) keeps working, is clearly not validated (courseCheck "custom",
//      courseSource "custom"), never writes the shared catalog — also when the catalog happens to know the name
//   C. the test course is still refused
// Run: node worker/p12f_league_gate_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const TZ = "America/Toronto";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = PARS.map((_, i) => ((i * 7) % 18) + 1);
const rows = (yf) => PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: Math.round(par * yf) }));
const CAT_TEES = [{ name: "Blue", holes: rows(100) }, { name: "White", holes: rows(92) }];

const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipN = 1; const ip = () => `203.0.113.${(ipN++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: n }) })); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const V2 = { "x-league-client": "2" };

console.log("P12F league start: authoritative course validation");
const REC = await cat("upsert", { name: "Gatewood Golf Club", where: "Gatewood, ON", holes: CAT_TEES[0].holes, tees: CAT_TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 45.5, lng: -75.5 });
ok(typeof REC.id === "string" && REC.id.startsWith("c_"), "setup: an authoritative catalog course with Blue and White tees");
const CH = await acct("Commissioner");
const c = await post("/api/league/create", { name: "Gate League", tz: TZ }, CH);
const L = { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH, ...V2 } };
const adm = (op, body = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, L.A);
const sid = (await adm("season.save", { season: { name: "2026", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons[0].id;
const course = (o = {}) => ({ id: REC.id, name: "Gatewood Golf Club", where: "Gatewood, ON", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: CAT_TEES[1].holes.map((h) => h.yards), rating: 70.1, slope: 124, ...o });
const mkEv = async (name, crs) => (await adm("event.save", { event: { seasonId: sid, date: today, holes: 18, name, course: crs } })).events.find((e) => e.name === name);
const join = async (name) => { const h = await acct(name); const j = await post(`/api/league/${L.code}/join`, { name, hcp: 10 }, h); return { id: j.memberId, H: { "x-league-token": j.memberToken, ...V2, ...h } }; };
const start = (M, body) => post(`/api/league/${L.code}/start`, body, M.H);
const roundOf = async (code) => { const r = await get(`/api/round/${code}`); return r.state || r; };
const catalogCount = async () => ((await (await mf.dispatchFetch(`${base}/api/admin/courses/list`, { headers: { "x-admin-key": "ADMINKEY" } })).json()).courses || []).length;

console.log("A. catalogued course");
const AMY = await join("Amy Day"), BEN = await join("Ben Ross"), CY = await join("Cy Young"), DEE = await join("Dee Park"), EVE = await join("Eve Hall"), FAY = await join("Fay Wood"), GUS = await join("Gus Lane"), HAL = await join("Hal Reed");
const E1 = await mkEv("Right card", course());
const s1 = await start(AMY, { eventId: E1.id });
ok(s1.ok && s1.started && s1.courseCheck === "catalog", `the catalog's own White card starts and is reported validated (${s1.status} ${s1.error || ""} ${s1.courseCheck})`);
{ const st = await roundOf(s1.roundCode); ok(st.courseSource === "catalog" && st.courseId === REC.id && Number.isInteger(st.courseRev) && st.courseCheck === "catalog" && st.teeName === "White", `the round snapshot carries the catalog id, card revision and tee (${st.courseSource} ${st.courseId} rev ${st.courseRev})`); }
{ const again = await start(AMY, { eventId: E1.id }); ok(again.ok && again.resume === true && again.roundCode === s1.roundCode, "a second tap resumes the same round (the gate does not start another)"); }

const wrongPars = [...PARS]; wrongPars[1] = 4; // the catalog says hole 2 is a par 5
const E2 = await mkEv("Wrong par", course({ pars: wrongPars }));
const s2 = await start(BEN, { eventId: E2.id });
ok(!s2.ok && s2.status === 422 && s2.error === "tee-card-mismatch" && s2.recover === "commissioner" && /hole 2\b/.test(s2.message || ""), `a par that is not the catalog's is refused, naming the hole and the commissioner (${s2.status} ${s2.error}: ${s2.message})`);
ok(!s2.roundCode && !s2.sk, "no round and no seat key are handed out with a refusal");
{ // the commissioner corrects the week: the same golfer starts at once (nothing was left reserved)
  const cur = (await get(`/api/league/${L.code}/state`, L.A)).events.find((e) => e.id === E2.id);
  const sv = await adm("event.save", { event: { ...cur, course: course() }, ifRev: cur.rev }); ok(sv.ok !== false && sv.status === 200, `the commissioner re-picks the course (${sv.status} ${sv.error || ""})`);
  const ok2 = await start(BEN, { eventId: E2.id }); ok(ok2.ok && ok2.started && ok2.courseCheck === "catalog", `after the commissioner's correction the start works immediately (${ok2.status} ${ok2.error || ""})`); }

const E3 = await mkEv("Unknown tee", course({ teeName: "Purple" }));
{ const r = await start(CY, { eventId: E3.id }); ok(!r.ok && r.status === 422 && r.error === "tee-unknown" && r.recover === "commissioner", `a tee the catalog's card does not have is refused (${r.error})`); }
const E4 = await mkEv("Unknown id", course({ id: "c_doesnotexist" }));
{ const r = await start(DEE, { eventId: E4.id }); ok(!r.ok && r.status === 422 && r.error === "course-id-unknown", `a catalog id the catalog does not hold is refused, never treated as a custom card (${r.error})`); }
const wrongSi = [...SI]; [wrongSi[0], wrongSi[1]] = [wrongSi[1], wrongSi[0]];
const E5 = await mkEv("Wrong SI", course({ si: wrongSi }));
{ const r = await start(EVE, { eventId: E5.id }); ok(!r.ok && r.error === "tee-card-mismatch", `a stroke index that is not the catalog's is refused in a net league (${r.error})`); }

console.log("B. the league's own card (no catalog id)");
const n0 = await catalogCount();
const OWN = { id: null, name: "Back Forty Farm Course", where: "Nowhere, ON", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map((p) => p * 90), rating: 69.2, slope: 118 };
const E6 = await mkEv("Own card", OWN);
const s6 = await start(FAY, { eventId: E6.id });
ok(s6.ok && s6.started && s6.courseCheck === "custom", `a league on an uncatalogued course still starts, reported as NOT validated (${s6.status} ${s6.error || ""} ${s6.courseCheck})`);
{ const st = await roundOf(s6.roundCode); ok(st.courseSource === "custom" && st.courseCheck === "custom" && !st.courseRev && st.courseName === "Back Forty Farm Course" && st.course.length === 18 && st.course[1].par === 5, "its round plays the league's own card and is stamped custom (no catalog revision)"); }
await new Promise((r) => setTimeout(r, 200));
ok((await catalogCount()) === n0, "a custom league card never writes a course into the shared catalog");
// the catalog knows this NAME (an authoritative record), the league has its own card for it and picked no catalog id
const OWN2 = { ...OWN, name: "Gatewood Golf Club", where: "Gatewood, ON", pars: wrongPars };
const E7 = await mkEv("Own card, known name", OWN2);
const s7 = await start(GUS, { eventId: E7.id });
ok(s7.ok && s7.courseCheck === "custom", `a league's own card under a name the catalog knows is still the league's card, not validated (${s7.status} ${s7.error || ""} ${s7.courseCheck})`);
{ const st = await roundOf(s7.roundCode); ok(st.courseSource === "custom" && st.course[1].par === 4, "it plays the league's par, and is not presented as the catalog course");
  const rec = await cat(`get?id=${REC.id}`).catch(() => null); const list = (await (await mf.dispatchFetch(`${base}/api/admin/courses/list`, { headers: { "x-admin-key": "ADMINKEY" } })).json()).courses.find((x) => x.id === REC.id);
  ok(list && list.version === 1, `the authoritative record is untouched by it (version ${list?.version})`); void rec; }

console.log("C. the test course");
const E8 = await mkEv("Test course", { ...OWN, name: "GS2 Test Golf Club" });
{ const r = await start(HAL, { eventId: E8.id }); ok(!r.ok && r.error === "sandbox-course", `the test course is refused for a production league (${r.error})`); }
await mf.dispose();
console.log(`\nP12F league course gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
