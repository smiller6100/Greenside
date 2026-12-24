// P12 final — CROSS-STREAM integration. Each final workstream was built and tested alone; this suite proves the places
// where two of them meet, on the real Worker (Miniflare), with every stream merged.
//   1. Displays x sandbox (B x D): the test club's display draws its synthetic course (labelled as a test course) and
//      the simulated groups are markers ON that drawing; the pace display (/tv) and the course display (/display) carry
//      the same simulated field and the same on-screen note; nothing simulated reaches another club; a display key
//      reads the test club's own tester-only event; stopping the simulation leaves the course drawn.
//   2. Workspace x audit x displays x Mapping Center (A x C x B): a map published without imagery (audited statement)
//      is judged ONCE whoever meets it: a clubhouse display, a golfer and the stored-maps check file the same tasks,
//      never a second copy; the check leaves the stored map, its revision and the statement byte-identical.
//   3. League start gate x league journeys x round correction (C x F x E): a week on a catalogued course starts
//      validated, the commissioner who plays files their own card from it, the card counts; a wrong card is refused;
//      a league round can never have its course or tee "corrected" after play, while an everyday round on the same
//      course can, and that correction changes neither the catalog nor the league result.
//   4. Sandbox x friends x history x export (D x G x E x H): an ACCEPTED friend with every control switched on sees the
//      tester's real round and nothing of a test event; the account export keeps the two apart and carries no secret.
//   5. Sandbox default gate x registration links x canonical identity (D x G): a test-club event's registration link
//      does not resolve for a guest, an ordinary club's link on the same course does; a course typed by name only with
//      the identical card joins the existing record (one course, not two).
//   6. Entitlements x everything a club reads (H x B, C, F): a club (or a commissioner) whose entitlement was withdrawn
//      cannot CREATE, and loses nothing it already has: displays still draw, the league week still starts and files.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node worker/p12f_integration_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
console.log("P12 final: cross-stream integration (displays, sandbox, Mapping Center, league gate, corrections, friends, entitlements)");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "p12fint-"));
let osmCalls = 0;
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST,
  // The map provider answers "nothing is drawn here" for every course (no real network); everything else is refused.
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname) || u.hostname === "api.openstreetmap.org") { osmCalls++; return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { const d = JSON.parse(t); return { s: r.status, _text: t, ...(d && typeof d === "object" && !Array.isArray(d) ? d : { _v: d }) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250) % 100}.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) }).then(J);
const put = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "PUT", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) }).then(J);
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } }).then(J);
const adm = (p, b) => mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "x-admin-key": "K", "content-type": "application/json", "cf-connecting-ip": fip() }, body: b ? JSON.stringify(b) : undefined }).then(J);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await sleep(40); } };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const hav = (a, b) => { const R = 6371000, t = Math.PI / 180, x = Math.sin((b[0] - a[0]) * t / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin((b[1] - a[1]) * t / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
// distance (m) from a point to a polyline
const toLine = (p, line) => { let best = Infinity; for (let i = 0; i < line.length - 1; i++) for (let k = 0; k <= 20; k++) { const f = k / 20, q = [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f]; best = Math.min(best, hav(p, q)); } return best; };

// ================================================================ setup
const OWN = await acct("Owner"), GOLF = await acct("Golfer"), FRIEND = await acct("Friend"), GUEST = await acct("Guest golfer");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWN.id }); await mf.ready;
const catNs = async () => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return ns.get(ns.idFromName("global")); };
const cat = async (path, body) => (await (await catNs()).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const SBO = "gss-test-club", SBX_NAME = "GS2 Test Golf Club";
const tc = await post("/api/org/test-club", OWN, {});
const joinAs = async (org, owner, name, role) => { const a = await acct(name); const inv = await post(`/api/org/${org}/invite`, owner, { role }); const r = await post(`/api/org/${org}/accept`, a, { code: inv.code }); if (!r.ok) throw new Error("join failed " + r._text); return a; };
const STAFF = await joinAs(SBO, OWN, "Staff", "manager");
const ORD = (await post("/api/org/create", GOLF, { name: "Ordinary Golf Club" })).orgId;
const sbxCard = await get(`/api/courses/${tc.course.id}`, OWN); const white = sbxCard.tees.find((t) => t.name === "White").holes;
ok(tc.ok && !!tc.course?.id && !!ORD && white.length === 18, "setup: the test club with its synthetic course, and an ordinary club");

// ================================================================ 1. displays x sandbox (B x D)
console.log("1. course displays x the test club (B x D)");
const SIM_NOTE = "Simulated groups are shown for testing. They are not real golfers.";
const skey = (await post(`/api/org/${SBO}/tv-key`, STAFF, {})).key, okey = (await post(`/api/org/${ORD}/tv-key`, GOLF, {})).key;
const cmS = await get(`/api/org/${SBO}/course-map`, STAFF), cmK = await get(`/api/org/${SBO}/course-map`, null, { "x-tv-key": skey });
ok(cmS.s === 200 && cmS.state === "mapped" && cmS.course.test === true && cmS.course.name === SBX_NAME && cmS.map.holes.length === 18, `1: the test club's display course is its synthetic course, flagged as a test course, all 18 holes drawn (${cmS.state} ${cmS.course?.test} ${cmS.map?.holes?.length})`);
ok(cmK.s === 200 && cmK.state === "mapped" && cmK.course.test === true && JSON.stringify(cmK.map) === JSON.stringify(cmS.map), "1: the shared display link gets the same drawing with the same test flag");
ok(osmCalls === 0, `1: the synthetic course is never asked of a map provider (${osmCalls} requests)`);
{ const d0 = await get(`/api/org/${SBO}/display`, null, { "x-tv-key": skey });
  ok(d0.s === 200 && d0.rows.length === 0 && d0.groups === 0 && d0.markers.length === 0 && !("simulated" in d0), "1: with no simulation and nobody out the overlay is empty and says nothing about a simulation"); }
const st = await post(`/api/org/${SBO}/sim`, STAFF, { action: "start", groups: 4, speed: 60 });
ok(st.s === 200 && st.sim?.running === true, "1: staff start 4 simulated groups at 60x");
const dsp = await until(async () => { const d = await get(`/api/org/${SBO}/display`, null, { "x-tv-key": skey }); return d.s === 200 && Array.isArray(d.markers) && d.markers.length >= 1 ? d : null; }, 15000);
ok(!!dsp, "1: the course display shows simulated groups as markers (before the merge fix the course display knew nothing of the simulation)");
if (dsp) {
  const tv = await get(`/api/org/${SBO}/tv`, null, { "x-tv-key": skey });
  ok(dsp.simulated === true && dsp.notes[0] === SIM_NOTE && tv.simulated === true && tv.notes[0] === SIM_NOTE, "1: both the pace display and the course display say on screen that the groups are simulated");
  const extra = Object.keys(dsp).filter((k) => !(k in tv) && k !== "s" && k !== "_text").sort().join(",");
  ok(extra === "groups,markerHoles,markers", `1: the course display is the pace display's payload plus only groups, markers and the hole each marker is drawn on (${extra})`);
  const nos = dsp.rows.map((r) => r.no);
  ok(dsp.groups >= 1 && dsp.groups <= 4 && dsp.rows.length === dsp.groups && dsp.markers.every((m) => nos.includes(m)) && new Set(dsp.markers).size === dsp.markers.length, `1: every marker is the tracking number of a group on the list, once (${JSON.stringify(dsp.markers)} of ${JSON.stringify(nos)})`);
  const drawn = new Map(cmS.map.holes.map((h) => [h.n, h]));
  ok(dsp.rows.filter((r) => dsp.markers.includes(r.no)).every((r) => drawn.has(r.hole)), "1: each marked group's hole is a hole of the drawn course");
  ok(!/Sim [A-Z]|GS2SIM|"lat"|"lng"|Simulated group \d/.test(dsp._text), "1: the display payload stays anonymous: no simulated names, no code, no coordinate");
  // ONE geometry: where the simulation says a group is standing lies on the centre line the display draws for that hole
  const b = await get(`/api/org/${SBO}/board`, STAFF); const simR = (b.rounds || []).find((x) => x.code === "GS2SIM");
  const pos = simR ? Object.values(simR.positions) : [];
  const off = pos.map((p) => (drawn.has(p.hole) ? toLine([p.lat, p.lng], drawn.get(p.hole).line) : Infinity));
  ok(pos.length >= 1 && off.every((m) => m < 5), `1: each simulated position is on the drawn centre line of its hole: the simulation and the display share one test geometry (${off.map((m) => m.toFixed(1)).join(", ")} m)`);
  const od = await get(`/api/org/${ORD}/display`, null, { "x-tv-key": okey }), ocm = await get(`/api/org/${ORD}/course-map`, GOLF);
  ok(od.s === 200 && od.rows.length === 0 && od.markers.length === 0 && !("simulated" in od) && !/Simulated/.test(od._text), "1: an ordinary club's display carries nothing simulated");
  ok(ocm.s === 200 && ocm.state === "unset" && ocm.course === null, "1: and no course it did not choose: never the test course");
  ok((await get(`/api/org/${SBO}/display`, GOLF)).s === 403 && (await get(`/api/org/${SBO}/course-map`, GOLF)).s === 403 && (await get(`/api/org/${SBO}/display`, null, { "x-tv-key": okey })).s === 403, "1: a golfer outside the test club, and another club's display key, read neither route of the test club");
  ok((await post(`/api/org/${ORD}/display-course`, GOLF, { courseId: tc.course.id })).s === 422, "1: an ordinary club cannot be pointed at the test course");
  ok((await post(`/api/org/${SBO}/display-course`, STAFF, { courseId: tc.course.id })).s === 409 && (await post(`/api/org/${SBO}/display-course`, GOLF, { courseId: tc.course.id })).s === 403, "1: the test club's course cannot be changed by its staff (409), and an outsider is refused before that is even said (403)");
}
{ const sp = await post(`/api/org/${SBO}/sim`, STAFF, { action: "stop" });
  const d = await get(`/api/org/${SBO}/display`, null, { "x-tv-key": skey }), cm = await get(`/api/org/${SBO}/course-map`, null, { "x-tv-key": skey });
  ok(sp.ok && d.rows.length === 0 && d.markers.length === 0 && !("simulated" in d) && !d.notes.includes(SIM_NOTE), "1: stopped: no group, no marker, no note");
  ok(cm.state === "mapped" && cm.map.holes.length === 18 && cm.course.test === true, "1: and the course is still drawn (the course is permanent, activity is an overlay)"); }
// a display key reads the test club's own tester-only event (D's default gate) on the course display too
const TEV = await post(`/api/org/${SBO}/outing`, STAFF, { name: "Zqx Tester Day", courseName: SBX_NAME, courseId: tc.course.id, lat: tc.course.lat, lng: tc.course.lng, course: white, teeName: "White", players: [{ id: "p1", name: "Zqx One", hcp: 5, group: "1" }, { id: "p2", name: "Zqx Two", hcp: 9, group: "1" }] });
{ await post(`/api/org/${SBO}/outing/${TEV.code}/schedule`, STAFF, { startsAt: Date.now() - 20 * 60000, tz: "America/Chicago" });
  const closed = await get(`/api/round/${TEV.code}`, null), closedG = await get(`/api/round/${TEV.code}`, GOLF);
  ok(TEV.ok && TEV.env === "test" && closed.s === 403 && closedG.s === 403, `1: a test-club event is tester-only by default (guest ${closed.s}, non-tester golfer ${closedG.s})`);
  const bS = await get(`/api/org/${SBO}/board`, STAFF);
  const onBoard = (bS.rounds || []).some((r) => r.code === TEV.code);
  const dK = await get(`/api/org/${SBO}/display`, null, { "x-tv-key": skey }), tK = await get(`/api/org/${SBO}/tv`, null, { "x-tv-key": skey });
  ok(onBoard && dK.s === 200 && tK.s === 200 && dK.rows.length === 1 && tK.rows.length === 1 && dK.rows[0].no === tK.rows[0].no, `1: the test club's own board, pace display and course display all read that tester-only event (board ${onBoard}, display rows ${dK.rows?.length}, tv rows ${tK.rows?.length})`);
  ok(!/Zqx/.test(dK._text) && !dK._text.includes(TEV.code) && dK.markers.length === 0, "1: anonymously (no name, no code), and with no marker for a group that shares no location"); }

// ================================================================ 2. workspace x audit x displays x Mapping Center (A x C x B)
console.log("2. publish without imagery x stored-maps check x display x golfer: one task per problem (A x C x B)");
const nine = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const hole = (at, ref, dn = 0) => ({ ref, o: null, par: null, tee: [at.lat + dn, at.lng], greenC: [at.lat + dn + 0.0031, at.lng], line: [[at.lat + dn, at.lng], [at.lat + dn + 0.0031, at.lng]], green: null, tees: [], fairways: [], hazards: [], marks: [], teePts: {} });
const up = (name, at) => cat("upsert", { name, where: "Gridtown, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider", coordSrc: "provider", ...at });
const tasksOf = async (cid) => { const out = []; for (const status of ["active", "outage"]) { const r = await adm(`/api/admin/courses/mapcenter?status=${status}&id=${cid}&limit=400`); for (const c of r.courses || []) for (const l of c.layouts) for (const h of l.holes) for (const t of h.tasks) out.push(t); } return out.sort((a, b) => a.id - b.id); };
const sig = (ts) => ts.map((t) => `${t.code}@${t.hole ?? "-"}`).sort().join(" ");
const auditAll = async () => { const tot = { filed: 0, pages: 0 }; let cursor; for (let i = 0; i < 40; i++) { const r = await adm("/api/admin/courses/mapcenter/audit", { cursor, limit: 25 }); if (!r.ok) throw new Error("audit failed " + r._text); tot.pages++; tot.last = r; if (r.done) return tot; cursor = r.next; } throw new Error("audit did not finish"); };
const rawMaps = async () => { const out = []; let after = ""; for (;;) { const d = await cat("mc", { op: "rawmaps", after, limit: 50 }); out.push(...d.rows); if (d.rows.length < 50) return JSON.stringify({ rows: out, revs: d.revs, drafts: d.drafts }); after = d.rows[d.rows.length - 1].coordkey; } };
const ACK = "GPS survey by the greenkeeper, March";
const publishBlind = async (c, at) => {
  const s = await adm("/api/admin/courses/mapdraft", { id: c.id, layout: null, op: "save", baseVersion: 0, holes: [hole(at, 1), hole(at, 2, 0.004)], noRef: true });
  const refused = await adm("/api/admin/courses/mappublish", { id: c.id, layout: null, baseVersion: 0, reason: "two holes" });
  const done = await adm("/api/admin/courses/mappublish", { id: c.id, layout: null, baseVersion: 0, reason: "two holes", refAck: ACK });
  return { s, refused, done };
};
const AT1 = { lat: 44.61, lng: -90.21 }, AT2 = { lat: 45.31, lng: -91.47 };
const C1 = await up("Audit First Golf Club", AT1), C2 = await up("Display First Golf Club", AT2);
const P1 = await publishBlind(C1, AT1), P2 = await publishBlind(C2, AT2);
ok(P1.refused.s === 409 && P1.refused.error === "reference-ack-required" && P1.done.ok && P1.done.noRef === true && P2.done.ok, `2: (A) a draft placed without imagery publishes only with the administrator's statement (${P1.refused.s} then ${P1.done.s})`);
const rawBefore = await rawMaps();
// --- course 1: the stored-maps check meets it first
const a1 = await auditAll();
const t1 = await tasksOf(C1.id);
ok(a1.last.done === true && t1.length >= 1 && t1.every((t) => t.n === 0), `2: (C) the stored-maps check files what is wrong with the two-hole map of a nine-hole course, as "found by a check" (${sig(t1)})`);
await post(`/api/org/${ORD}/display-course`, GOLF, { courseId: C1.id });
const cm1 = await get(`/api/org/${ORD}/course-map`, GOLF);
ok(cm1.state === "mapped" && cm1.map.holes.map((h) => h.n).join() === "1,2" && cm1.map.missing.join() === "3,4,5,6,7,8,9" && cm1.course.test === false, `2: (B) the club's display draws the two published holes and lists the seven that are not mapped (${cm1.state} ${cm1.map?.holes?.map((h) => h.n)} / ${cm1.map?.missing})`);
const golfer = (c, at) => get(`/api/holemap?lat=${at.lat}&lng=${at.lng}&holes=9&hv=1&course=${encodeURIComponent(c.name)}&cid=${c.id}`, GUEST);
const g1 = await golfer(C1, AT1);
ok((g1.holes || []).some((h) => h.ref === 1 && Array.isArray(h.greenC)), "2: a golfer on that course receives the published hole");
await sleep(600); // the display's and the golfer's observations are filed after their responses
const t1b = await until(async () => { const t = await tasksOf(C1.id); return t.some((x) => x.n > 0) ? t : null; }, 6000) || await tasksOf(C1.id);
ok(t1b.length === t1.length && t1b.map((t) => t.id).join() === t1.map((t) => t.id).join() && sig(t1b) === sig(t1), `2: after a display and a golfer met the same map there is still ONE task per problem: the same task ids, none added (${t1.length} -> ${t1b.length})`);
ok(t1b.some((t) => t.n > 0), "2: the existing tasks were counted as met, not duplicated");
// --- course 2: a display meets it first, then the check
await post(`/api/org/${ORD}/display-course`, GOLF, { courseId: C2.id });
const cm2 = await get(`/api/org/${ORD}/course-map`, null, { "x-tv-key": okey });
const t2 = await until(async () => { const t = await tasksOf(C2.id); return t.length ? t : null; }, 8000) || [];
ok(cm2.state === "mapped" && t2.length >= 1 && sig(t2) === sig(t1), `2: a display that meets the problem first files it by itself, and files exactly what the check filed for the same kind of map (${sig(t2)})`);
const a2 = await auditAll();
const t2b = await tasksOf(C2.id);
ok(t2b.map((t) => t.id).join() === t2.map((t) => t.id).join(), `2: the stored-maps check then files nothing more for it (${t2.length} -> ${t2b.length})`);
const a3 = await auditAll();
ok(a3.last.done === true && (await tasksOf(C1.id)).length === t1.length && (await tasksOf(C2.id)).length === t2.length, "2: a second full check is idempotent");
ok((await rawMaps()) === rawBefore, "2: (A x C) the checks, the displays and the golfer left every stored map row, revision and draft byte-identical");
{ const rv = await adm(`/api/admin/courses/maprevs?id=${C1.id}`); const r1 = (rv.revisions || []).find((r) => r.version === 1);
  ok(!!r1 && r1.override === `placed without imagery; checked against: ${ACK}`, `2: the revision still records what the positions were checked against (${r1 && r1.override})`);
  ok(osmCalls >= 0 && a2.pages >= 1, "2: (the check ran in pages)"); }
// a display cannot make a provider storm: re-reading the course asks the provider nothing further
{ const n0 = osmCalls; for (let i = 0; i < 4; i++) await get(`/api/org/${ORD}/course-map`, null, { "x-tv-key": okey }); ok(osmCalls === n0, `2: re-reading a published course from a display makes no provider request (${osmCalls - n0})`); }

// ================================================================ 3. league start gate x league journeys x round correction (C x F x E)
console.log("3. league week on a catalogued course x commissioner plays x card correction (C x F x E)");
const TZ = "UTC"; const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = PARS.map((_, i) => ((i * 7) % 18) + 1);
const rows = (yf) => PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: Math.round(par * yf) }));
const CAT_TEES = [{ name: "Blue", holes: rows(100), rating: 72.4, slope: 130 }, { name: "White", holes: rows(92), rating: 70.1, slope: 124 }];
const REC = await cat("upsert", { name: "Gatewood Golf Club", where: "Gatewood, ON", holes: CAT_TEES[0].holes, tees: CAT_TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 45.5, lng: -75.5 });
const V2 = { "x-league-client": "2" };
const CH = await acct("Commissioner");
const lg = await post("/api/league/create", CH, { name: "Gate League", tz: TZ });
const LA = { "x-league-admin": lg.adminSecret, ...V2 };
const ladm = (op, body = {}) => post(`/api/league/${lg.code}/admin`, CH, { op, ...body }, LA);
const sid = (await ladm("season.save", { season: { name: "Season", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons[0].id;
const lcourse = (o = {}) => ({ id: REC.id, name: "Gatewood Golf Club", where: "Gatewood, ON", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: CAT_TEES[1].holes.map((h) => h.yards), rating: 70.1, slope: 124, ...o });
const mkEv = async (name, crs, date = today) => (await ladm("event.save", { event: { seasonId: sid, date, holes: 18, name, course: crs } })).events.find((e) => e.name === name);
const cj = await post(`/api/league/${lg.code}/join`, CH, { name: "Commissioner", hcp: 9 }, V2); // the commissioner plays
const CHH = { ...LA, "x-league-token": cj.memberToken };
ok(lg.ok !== false && !!lg.code && !!REC.id && !!sid && cj.ok && !!cj.memberToken, "3: (setup) a league, its commissioner on the roster, and a catalogued course with Blue and White tees");
const wrongPars = [...PARS]; wrongPars[1] = 4;
const EBAD = await mkEv("Wrong par", lcourse({ pars: wrongPars }));
{ const r = await post(`/api/league/${lg.code}/start`, CH, { eventId: EBAD.id }, CHH);
  ok(r.ok !== true && r.s === 422 && r.error === "tee-card-mismatch" && r.recover === "commissioner" && !r.roundCode, `3: (C) a week whose card is not the catalog's is refused at the start, with the commissioner as the way out (${r.s} ${r.error})`); }
const E1 = await mkEv("Right card", lcourse());
const s1 = await post(`/api/league/${lg.code}/start`, CH, { eventId: E1.id }, CHH);
ok(s1.ok && s1.started && s1.courseCheck === "catalog" && !!s1.roundCode && !!s1.sk && !!s1.playerId, `3: (C) the catalog's own card starts validated (${s1.s} ${s1.error || ""} ${s1.courseCheck})`);
const LR = s1.roundCode;
const strokes = PARS.map((p) => p + 1); // 90
{ const res = await mf.dispatchFetch(`${base}/api/round/${LR}/connect`, { headers: { Upgrade: "websocket" } }); const ws = res.webSocket; ws.accept();
  ws.send(JSON.stringify({ type: "identify", pid: s1.playerId, sk: s1.sk, rid: 1 }));
  await sleep(150);
  strokes.forEach((v, i) => ws.send(JSON.stringify({ type: "score", playerId: s1.playerId, hole: i + 1, strokes: v })));
  const done = await until(async () => { const r = await get(`/api/round/${LR}`); const sc = (r.scores || r.state?.scores || {})[s1.playerId] || {}; return Object.keys(sc).length === 18 ? r : null; });
  ok(!!done, "3: the commissioner plays all 18 holes in their own seat");
  try { ws.close(); } catch { /* */ } }
const stR = await get(`/api/round/${LR}`); const stRs = stR.state || stR;
ok(stRs.courseId === REC.id && stRs.courseSource === "catalog" && Number.isInteger(stRs.courseRev) && stRs.teeName === "White", `3: the league round carries the catalog id, card revision and tee (${stRs.courseId} rev ${stRs.courseRev} ${stRs.teeName})`);
// (F) the commissioner files their OWN card from the round: no week revision is sent
const sub = await post(`/api/league/${lg.code}/submit`, CH, { roundCode: LR, eventId: E1.id, localDate: today, asPlayerId: s1.playerId, playerKey: s1.sk, idem: "int-c1" }, CHH);
ok(sub.ok === true && sub.eventId === E1.id && sub.recorded.length + sub.updated.length + sub.unchanged.length === 1 && sub.offdate.length === 0, `3: (F) the commissioner who plays files their own card from the validated round, no "refresh the league" (${sub.s} ${sub.error || ""} ${JSON.stringify(sub.recorded)})`);
const resOf = async () => { const S = await get(`/api/league/${lg.code}/state`, CH, LA); const ev = (S.events || []).find((e) => e.id === E1.id); return JSON.stringify(ev?.results || null); };
const res0 = await resOf();
ok(res0.includes(LR) && /"gross":90|"total":90|90/.test(res0), `3: the card (90) is on the week (${res0.slice(0, 120)})`);
// (E) a league round's course / tee can never be "corrected" after play: not by the account that started it, not with its host token
{ const byAcct = await post(`/api/round/${LR}/card-correction`, CH, { tee: "Blue" }), byHost = await post(`/api/round/${LR}/card-correction`, CH, { tee: "Blue", token: s1.host });
  ok(byAcct.s === 403 && byHost.s === 409 && byAcct.ok !== true && byHost.ok !== true, `3: (E) correcting the course or tee of a league round is refused: 403 for the commissioner's account alone, 409 (a competition round) even with the round's host token (${byAcct.s}/${byHost.s})`);
  const stA = await get(`/api/round/${LR}`); const a = stA.state || stA;
  ok(a.teeName === "White" && !a.cardFix && JSON.stringify(a.course) === JSON.stringify(stRs.course) && (await resOf()) === res0, "3: the league round's card and the week's result are unchanged by the refused attempts"); }
// control: an everyday round on the SAME catalogued course is corrected by the account that started it
const EV1 = await post("/api/round", CH, { name: "Casual", courseName: "Gatewood Golf Club", courseId: REC.id, lat: 45.5, lng: -75.5, players: [{ id: "p1", name: "Commissioner", hcp: 9 }], course: CAT_TEES[1].holes, tees: CAT_TEES, teeName: "White" });
{ const recBefore = JSON.stringify(await get(`/api/courses/${REC.id}`, CH).then((r) => ({ tees: r.tees, name: r.name })));
  const c = await post(`/api/round/${EV1.code}/card-correction`, CH, { tee: "Blue" });
  ok(c.ok === true && c.kind === "tee" && c.current.teeName === "Blue" && c.current.rating === 72.4, `3: (E) an everyday round on the same course is corrected to the Blue tees by the account that started it (${c.s} ${c.error || ""})`);
  const other = await post(`/api/round/${EV1.code}/card-correction`, GOLF, { tee: "White" });
  ok(other.s === 403, `3: another golfer cannot (${other.s})`);
  ok(JSON.stringify(await get(`/api/courses/${REC.id}`, CH).then((r) => ({ tees: r.tees, name: r.name }))) === recBefore, "3: the correction wrote nothing to the shared catalog record");
  ok((await resOf()) === res0, "3: and did not touch the league week played on that course");
  const again = await post(`/api/league/${lg.code}/start`, CH, { eventId: E1.id }, CHH);
  ok(again.ok && again.resume === true && again.roundCode === LR, "3: the league start still resumes its own validated round"); }

// ================================================================ 4. sandbox x friends x history x export (D x G x E x H)
console.log("4. a tester's friend, with everything shared, sees real golf only (D x G); the export keeps them apart (H)");
const scoresP = Object.fromEntries(white.map((h) => [h.num, h.par + 1]));
const realCourse = await post("/api/courses/contribute", GOLF, { confirmed: true, course: { name: "Ordinary Park Golf Club", where: "Anytown, WI", lat: 44.2, lng: -88.3, holes: white, tees: [{ name: "White", holes: white }] } });
const Q = await post("/api/round", STAFF, { name: "Real round", courseName: "Ordinary Park Golf Club", courseId: realCourse.id, lat: 44.2, lng: -88.3, players: [{ id: "p1", name: "Staff", hcp: 10 }], course: white, teeName: "White" });
const snapOf = (code, name, courseName, env) => ({ code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), name, courseName, course: white, players: [{ id: "p1", name: "Staff", hcp: 10 }], scores: { p1: scoresP }, stats: { p1: Object.fromEntries(white.map((h) => [h.num, { putts: 2 }])) }, env, source: "casual" });
const upQ = await put("/api/account/round", STAFF, snapOf(Q.code, "Real round", "Ordinary Park Golf Club", "prod"));
// the tester's device claims the test-club event is an ordinary round; and a test record is stored the honest way too
const upT = await put("/api/account/round", STAFF, snapOf(TEV.code, "Zqx Tester Day", "Zqx Claimed Real Course", "prod"));
const upT2 = await put("/api/account/round", STAFF, snapOf(TEV.code, "Zqx Tester Day", SBX_NAME, "test"));
{ const fr = await post("/api/friends/request", FRIEND, { code: STAFF.id });
  const frU = fr.ok ? fr : await post("/api/friends/request", FRIEND, { id: STAFF.id });
  const acc = await post("/api/friends/respond", STAFF, { id: FRIEND.id, accept: true });
  const pv = await put("/api/friends/privacy", STAFF, { rounds: true, stats: true });
  ok((fr.ok || frU.ok) && acc.ok === true && pv.ok && pv.privacy.rounds === true && pv.privacy.stats === true, `4: (G) the tester and a friend are ACCEPTED friends and the tester shares rounds and statistics (${fr.s}/${frU.s}/${acc.s})`);
  const v = await get(`/api/friends/view/${STAFF.id}`, FRIEND), c = await get(`/api/account/card/${STAFF.id}`, FRIEND);
  const total = white.reduce((n, h) => n + h.par + 1, 0);
  ok(v.s === 200 && Array.isArray(v.rounds) && v.rounds.length === 1 && v.rounds[0].courseName === "Ordinary Park Golf Club" && v.rounds[0].gross === total, `4: the friend sees the tester's one real round with its score (control: the view is open) (${v.s} ${JSON.stringify(v.rounds || v._text).slice(0, 140)})`);
  ok(!/Zqx|GS2 Test/.test(v._text) && !v._text.includes(TEV.code) && v.stats.rounds === 1, `4: (D x G) nothing of the test-club event is in the friend's round list or statistics (${v.stats?.rounds} round counted)`);
  ok(c.s === 200 && !/Zqx|GS2 Test/.test(c._text) && !c._text.includes(TEV.code), "4: nor on the earlier card route");
  const me = await get("/api/account/me", STAFF);
  ok((me.rounds || []).length === 1 && me.rounds[0].code === Q.code && !JSON.stringify(me.rounds).includes("Zqx"), `4: the tester's own history (what statistics and the handicap estimate use) holds the real round only (uploads: real ${upQ.s}, claimed-real ${upT.s}, test ${upT2.s})`);
  const stranger = await get(`/api/friends/view/${STAFF.id}`, GUEST);
  ok(stranger.s === 403 && !/Ordinary Park/.test(stranger._text), "4: someone who is not a friend sees neither");
  // (H) the account's own export: real and test records are kept apart, the secret is not in it, the friendship is
  const ex = await get("/api/account/export", STAFF);
  ok(ex.s === 200 && ex.format === "gs2-account-export-1" && ex.accountId === STAFF.id && !ex._text.includes(STAFF.secret), "4: (H) the tester's account export answers, for that account, without the account secret");
  ok((ex.data.rounds || []).length === 1 && ex.data.rounds[0].code === Q.code && !JSON.stringify(ex.data.rounds).includes("Zqx"), "4: the export's history is the real round only");
  ok(ex._text.includes(FRIEND.id), "4: the export includes the friendship (G) the account holds");
  ok((await get("/api/account/export", null)).s === 401, "4: nobody else can ask for it"); }

// ================================================================ 5. sandbox default gate x registration links x canonical identity (D x G)
console.log("5. registration links: the test club's stay with testers, an ordinary club's work for guests; one course record (D x G)");
{ const mkLink = async (org, owner, code) => (await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } })).regLinkId;
  // the test club runs an event on a REAL course's ground
  const TREAL = await post(`/api/org/${SBO}/outing`, STAFF, { name: "Zqx Real Ground Day", courseName: "Ordinary Park Golf Club", courseId: realCourse.id, lat: 44.2, lng: -88.3, course: white, teeName: "White" });
  const tl = await mkLink(SBO, STAFF, TREAL.code);
  const rG = await post("/api/reg/resolve", null, { regLinkId: tl }), rN = await post("/api/reg/resolve", GUEST, { regLinkId: tl }), rT = await post("/api/reg/resolve", STAFF, { regLinkId: tl });
  const sg = await post("/api/reg/signup", GUEST, { regLinkId: tl, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Outsider" }] });
  ok(TREAL.ok && TREAL.env === "test" && !!tl && rG.ok !== true && !rG.event && rN.ok !== true && !rN.event && sg.ok !== true, `5: (D) a test-club event on real ground: its registration link neither resolves nor takes a sign-up for a guest or a non-tester (${rG.s}/${rN.s}/${sg.s})`);
  ok(rT.ok === true && !!rT.event?.pub, "5: the same link resolves for an authorised tester");
  // an ordinary club on the same catalogued course: the guest flow is untouched
  const OREAL = await post(`/api/org/${ORD}/outing`, GOLF, { name: "Member Guest Day", courseName: "Ordinary Park Golf Club", courseId: realCourse.id, lat: 44.2, lng: -88.3, course: white, teeName: "White" });
  const ol = await mkLink(ORD, GOLF, OREAL.code);
  const oG = await post("/api/reg/resolve", null, { regLinkId: ol });
  const osg = await post("/api/reg/signup", null, { regLinkId: ol, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Walk Up Guest" }] });
  ok(OREAL.ok && OREAL.env !== "test" && oG.ok === true && !!oG.event && osg.ok === true, `5: an ordinary club's link on that same course resolves and registers a guest (${oG.s}/${osg.s} ${osg.error || ""})`);
  ok((await get(`/api/round/${OREAL.code}`, null)).s === 200 && (await get(`/api/round/${TREAL.code}`, null)).s === 403, "5: and its round is readable by code, while the test club's is not");
  // one link never opens the other event
  const cross = await post("/api/reg/signup", null, { regLinkId: ol, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Wrong Door" }], code: TREAL.code });
  const regsT = await get(`/api/org/${SBO}/outing/${TREAL.code}/registrations?limit=10`, STAFF);
  ok((regsT.registrations || []).length === 0, `5: (G) nothing registered through the ordinary club's link landed in the test club's event (${cross.s})`);
  // (D) canonical identity: the same course typed by NAME ONLY with the identical card is the existing record
  const count = async () => ((await adm("/api/admin/courses/list")).courses || []).filter((c) => /ordinary park/i.test(c.name)).length;
  const n0 = await count();
  const typed = await post(`/api/org/${ORD}/outing`, GOLF, { name: "Typed Course Day", customCard: { reason: "typed by the pro shop" }, courseName: "Ordinary Park Golf Club", course: white, tees: [{ name: "White", holes: white }], teeName: "White" });
  await sleep(500);
  ok(typed.ok && n0 === 1 && (await count()) === 1, `5: an outing whose course was typed by name only, with the identical card, did not create a second course record (${n0} -> ${await count()})`);
  const tl2 = await mkLink(ORD, GOLF, typed.code); const tr = await post("/api/reg/resolve", null, { regLinkId: tl2 });
  ok(!!tl2 && tr.ok === true && !!tr.event, "5: and its registration link works for a guest like any other"); }

// ================================================================ 6. entitlements x what already exists (H x B, C, F)
console.log("6. a withdrawn entitlement stops creation only (H x B, C, F)");
{ const ent = (b) => adm("/api/admin/entitlements", b);
  const sx = await ent({ action: "set", subject: "org:" + SBO, feature: "course.management", granted: false, reason: "should be refused" });
  ok(sx.s === 400 && sx.error === "sandbox-subject" && (await post(`/api/org/${SBO}/outing`, STAFF, { name: "Still allowed", courseName: SBX_NAME, courseId: tc.course.id, lat: tc.course.lat, lng: tc.course.lng, course: white, teeName: "White" })).ok === true, "6: the test club cannot be suspended through entitlements, and still creates its test events");
  const s1e = await ent({ action: "set", subject: "org:" + ORD, feature: "course.management", granted: false, reason: "integration test: suspended club" });
  const mk = (name) => post(`/api/org/${ORD}/outing`, GOLF, { name, customCard: { reason: "club card" }, courseName: "Ordinary Golf Club", lat: 44.3, lng: -88.4, course: white, players: [] });
  const refused = await mk("Refused Day");
  ok(s1e.ok === true && refused.s === 403 && refused.error === "not-entitled" && refused.feature === "course.management", `6: a suspended club cannot create an outing (${refused.s} ${refused.error})`);
  const cm = await get(`/api/org/${ORD}/course-map`, null, { "x-tv-key": okey }), d = await get(`/api/org/${ORD}/display`, null, { "x-tv-key": okey }), bd = await get(`/api/org/${ORD}/board`, GOLF);
  ok(cm.s === 200 && cm.state === "mapped" && cm.map.holes.length === 2 && d.s === 200 && Array.isArray(d.rows) && bd.s === 200, `6: (B) its clubhouse display still draws its course and its board still reads (${cm.s} ${cm.state} / ${d.s} / ${bd.s})`);
  ok((await post(`/api/org/${SBO}/sim`, STAFF, { action: "start", groups: 2, speed: 60 })).ok === true && (await post(`/api/org/${SBO}/sim`, STAFF, { action: "stop" })).ok === true, "6: (D) the test club's simulation is unaffected by another club's suspension");
  const outsider = await mk("x"); const anon = await post(`/api/org/${ORD}/outing`, null, { name: "x" }), foreign = await post(`/api/org/${ORD}/outing`, STAFF, { name: "x", customCard: { reason: "x" }, courseName: "x", course: white, players: [] });
  ok(outsider.s === 403 && anon.s === 401 && foreign.s === 403 && foreign.error !== "not-entitled", `6: the club's entitlement state is not disclosed to someone outside it (${anon.s}/${foreign.s} ${foreign.error})`);
  await ent({ action: "clear", subject: "org:" + ORD, feature: "course.management", reason: "integration test: restored" });
  ok((await mk("Restored Day")).ok === true, "6: restored: the club creates again");
  // a commissioner whose personal-league entitlement is withdrawn keeps running the league they have
  const s2e = await ent({ action: "set", subject: "acct:" + CH.id, feature: "league.personal", granted: false, reason: "integration test: suspended commissioner" });
  const nl = await post("/api/league/create", CH, { name: "Second League", tz: TZ });
  ok(s2e.ok === true && nl.s === 403 && nl.error === "not-entitled", `6: a suspended commissioner cannot create another league (${nl.s} ${nl.error})`);
  const E2 = await mkEv("Second card", lcourse());
  const P2j = await acct("Second Golfer"); const pj = await post(`/api/league/${lg.code}/join`, P2j, { name: "Second Golfer", hcp: 14 }, V2);
  const s2 = await post(`/api/league/${lg.code}/start`, P2j, { eventId: E2.id }, { ...V2, "x-league-token": pj.memberToken });
  ok(!!E2 && pj.ok && s2.ok && s2.started && s2.courseCheck === "catalog", `6: (C x F) the existing league still schedules a week, takes a new member and starts a validated round (${s2.s} ${s2.error || ""})`);
  const re = await post(`/api/league/${lg.code}/join`, CH, { attachOnly: true }, V2);
  ok(re.ok === true && re.memberId === cj.memberId, `6: (F) and the commissioner's account still re-attaches to its own roster spot on another device (${re.s} ${re.error || ""})`);
  await ent({ action: "clear", subject: "acct:" + CH.id, feature: "league.personal", reason: "integration test: restored" }); }

await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
