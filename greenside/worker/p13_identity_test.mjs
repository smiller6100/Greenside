// P13 — one canonical course identity across every entry point, and a golfer who selects a course never gains
// administrative access to anything.
//  A. Every way a course reaches the catalog (search pick, typed name, import/scan contribution, a club's outing)
//     ends on ONE record when the evidence says it is the same course; and stays separate when it does not.
//  B. Search shows one listing for it, with a consistent name and place; no duplicate record is created to list.
//  C. Selecting / playing / importing a course gives the golfer no role at a club of the same name.
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true }); const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 200) }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}); let ipn = 0;
const ip = () => `198.51.${100 + (++ipn >> 7)}.${ipn % 120 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(base + p, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": ip() }, body: JSON.stringify(b || {}) }).then(J);
const get = (p, a, h = {}) => mf.dispatchFetch(base + p, { headers: { ...auth(a), ...h, "cf-connecting-ip": ip() } }).then(J);
const acct = async (n) => { const d = await post("/api/account/create", null, { name: n }); return { id: d.accountId, secret: d.secret }; };
const until = async (fn, ms = 4000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t0 > ms) return v; await new Promise((r) => setTimeout(r, 25)); } };
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 5, 3, 4, 4], SI = [7, 3, 15, 1, 11, 17, 5, 13, 9, 8, 16, 4, 2, 12, 6, 18, 10, 14];
const card = (dy = 0, si = SI) => PARS.map((par, i) => ({ num: i + 1, par, si: si[i], yards: (par === 3 ? 150 : par === 4 ? 380 : 510) + i + dy }));
const holes = card(), tees = [{ name: "White", holes }];
const records = async () => ((await get("/api/admin/courses", null, { "x-admin-key": "K" })).courses || []);
const named = async (re) => (await records()).filter((c) => re.test(c.name));
const players = [{ id: "p1", name: "Golfer", hcp: 10 }];
const round = async (a, cfg) => post("/api/round", a, { name: "R", players, course: holes, tees, teeName: "White", ...cfg });
const search = async (q, a) => ((await get(`/api/courses/search?q=${encodeURIComponent(q)}`, a)).courses || []);

const G = await acct("Golfer"), STAFF = await acct("Club Owner");

console.log("== A. one identity across entry points ==");
// a record put there with its card (a record from before course authority): the identity rules hold for whatever writes to the catalog
const bank = (cfg) => seedCourse(mf, { name: cfg.courseName, where: cfg.courseWhere || "", holes: cfg.course || holes, tees: cfg.tees || tees, defaultTee: "White" });
const C = await bank({ courseName: "Ordinary Park Golf Club", courseWhere: "Anytown, WI" });
ok(/^c_/.test(C.id), `the course is on record (${C.id})`);
const N = async () => (await named(/^ordinary park/i)).length;
ok(await N() === 1, "one record");
const C2 = await bank({ courseName: "ORDINARY PARK GOLF-CLUB", courseWhere: "anytown wi" });
ok(C2.id === C.id && await N() === 1, `the same course written again in another spelling is the same record (${C2.id})`);
// entry point 2: search then pick (round carries the catalog id)
const hit = (await search("ordinary park", G)).filter((c) => /ordinary park/i.test(c.name));
ok(hit.length === 1 && hit[0].id === C.id && hit[0].name === "Ordinary Park Golf Club" && hit[0].where === "Anytown, WI", `search returns the one record with its name and place (${JSON.stringify(hit.map((h) => [h.id, h.name, h.where]))})`);
const r1 = await round(G, { courseId: C.id, courseName: "Ordinary Park Golf Club", courseWhere: "Anytown, WI" });
ok(r1.s === 200 && !!r1.code, "an everyday round starts from the picked course");
const st1 = await get(`/api/round/${r1.code}`);
ok(st1.courseId === C.id, `the round carries the catalog identity (${st1.courseId})`);
// picked by id but the client's label is another spelling: still that record, and its name is not rewritten
const r2 = await round(G, { courseId: C.id, courseName: "Ordinary Pk GC", courseWhere: "Anytown" });
ok(r2.s === 200 && await N() === 1 && (await named(/^ordinary park/i))[0].name === "Ordinary Park Golf Club", "a picked course labelled with another spelling stays one record and keeps its catalog name");
// entry point 3: typed name + town, same card (no id)
await round(G, { courseName: "Ordinary Park Golf Club", courseWhere: "Anytown, WI" });
ok(await N() === 1, "typed name + town with the same card is the same record");
// entry point 4 (P13): typed NAME ONLY, same card -> the existing record, not a placeless duplicate
await bank({ courseName: "Ordinary Park Golf Club" }); await round(G, { courseName: "Ordinary Park Golf Club" });
ok(await N() === 1, `typed name only (no town) with the identical card is the same record (${(await named(/^ordinary park/i)).map((c) => c.id + ":" + c.name + "|" + c.where).join(" ; ")})`);
// another spelling, name only, identical card
await bank({ courseName: "Ordinary Park GC" });
await bank({ courseName: "The Ordinary Park Golf Course" });
ok(await N() === 1 && (await records()).filter((c) => /ordinary/i.test(c.name)).length === 1, `"Ordinary Park GC" / "The Ordinary Park Golf Course" typed with the identical card are the same record (${(await records()).filter((c) => /ordinary/i.test(c.name)).map((c) => c.name + "|" + c.where).join(" ; ")})`);
// entry point 5: a club's outing on the picked course (Course Management)
const org = await post("/api/org/create", STAFF, { name: "Ordinary Park Golf Club" });
ok(org.s === 200 && !!org.orgId, `a club is created in Course Management (${org.s})`);
const out = await post(`/api/org/${org.orgId}/outing`, STAFF, { name: "Member-Guest", players: [{ id: "a", name: "A", hcp: 5 }, { id: "b", name: "B", hcp: 9 }], course: holes, tees, teeName: "White", courseId: C.id, courseName: "Ordinary Park Golf Club", courseWhere: "Anytown, WI", outing: true });
ok(out.s === 200 && !!out.code, `the club runs an outing on the same picked course (${out.s} ${out.error || ""})`);
const stO = out.code ? await get(`/api/round/${out.code}`, STAFF) : {};
ok(stO.courseId === C.id && await N() === 1, `the club's outing and the golfer's everyday round name the SAME catalog course (${stO.courseId}); still one record`);
const canon = await get(`/api/courses/canonical?ids=${C.id}`);
ok(canon.ok === true && canon.ids[C.id] === C.id, "the canonical-id lookup answers that record for itself");
// the catalog record's scorecard was not rewritten by any of those rounds
const det = await get(`/api/courses/${C.id}`, G);
ok(det.s === 200 && det.holes.length === 18 && det.holes.every((h, i) => h.par === PARS[i] && h.si === SI[i]), "the record's par and stroke index are exactly the card on record after every entry point");

console.log("== A2. what must NOT merge ==");
// a different card under the same name with no town is NOT assumed to be the same course
const otherSI = [...SI].reverse();
await round(G, { courseName: "Ordinary Park Golf Club", course: card(0, otherSI), tees: [{ name: "White", holes: card(0, otherSI) }] }); await round(G, { courseName: "Ordinary Park Golf Club", courseWhere: "Elsewhere, TX" }); await round(G, { courseName: "A Course Nobody Knows", courseWhere: "Nowhere, WI" });
ok(await N() === 1 && !(await records()).some((c) => /nobody knows/i.test(c.name)), "a golfer's round adds no record, whatever it is called and whatever its card says");
await bank({ courseName: "Ordinary Park Golf Club", course: card(0, otherSI), tees: [{ name: "White", holes: card(0, otherSI) }] });
ok(await N() === 2, `typed name only with a DIFFERENT card is kept as its own record, never merged by name (${await N()})`);
// the same name in another town is another course
await bank({ courseName: "Ordinary Park Golf Club", courseWhere: "Elsewhere, TX" });
ok(await N() === 3, `the same name in another town is its own record even with the same card (${await N()})`);
// two placed namesakes exist now: a name-only typed entry is ambiguous and is not attached to either
const before = await records();
await bank({ courseName: "Ordinary Park Golf Course" });
const after = await records();
ok(after.length === before.length + 1, `with two same-named courses in different towns, a name-only entry attaches to neither (records ${before.length} -> ${after.length})`);
ok((await get(`/api/courses/${C.id}`, G)).holes.every((h, i) => h.si === SI[i]), "none of those changed the first record's card");

console.log("== B. search: one listing per course, consistent name and place ==");
{ const mf2recs = await records(); const placeless = mf2recs.filter((c) => /ordinary/i.test(c.name) && !c.where);
  ok(placeless.length === 2, `fixture: two placeless records exist (${placeless.length})`);
  const s = (await search("ordinary park", G)).filter((c) => /ordinary/i.test(c.name));
  // two placed namesakes (Anytown, Elsewhere) are both shown; the placeless ones cannot be attributed to one of two, so stay
  ok(s.filter((c) => c.where === "Anytown, WI").length === 1 && s.filter((c) => c.where === "Elsewhere, TX").length === 1, `each placed course is listed exactly once (${JSON.stringify(s.map((c) => [c.name, c.where]))})`);
  ok(new Set(s.map((c) => c.id)).size === s.length, "no record appears twice in the results"); }
// the entry that used to create a placeless duplicate (name typed with no town, identical card) creates none, so search
// has one listing; a placeless namesake with a DIFFERENT card is a separately saved course and is never hidden by name.
await bank({ courseName: "Lonely Pines Golf Club", courseWhere: "Pinetown, MN" });
await bank({ courseName: "Lonely Pines GC" });
await bank({ courseName: "lonely pines golf club" });
{ const recs = (await records()).filter((c) => /lonely pines/i.test(c.name));
  ok(recs.length === 1 && recs[0].where === "Pinetown, MN", `name-only entries of a known course with its card leave ONE record (${recs.map((c) => c.name + "|" + c.where).join(" ; ")})`);
  const s = (await search("lonely pines", G)).filter((c) => /lonely/i.test(c.name));
  ok(s.length === 1 && s[0].name === "Lonely Pines Golf Club" && s[0].where === "Pinetown, MN", `search shows ONE listing with the catalog name and place (${JSON.stringify(s.map((c) => [c.name, c.where]))})`);
  const s3 = (await search("Lonely Pines GC", G)).filter((c) => /lonely/i.test(c.name));
  ok(s3.length === 1 && s3[0].id === s[0].id, `searching the other spelling the golfer typed finds the same single record (${s3.length})`);
  await bank({ courseName: "Lonely Pines GC", course: card(0, otherSI), tees: [{ name: "White", holes: card(0, otherSI) }] });
  const s4 = (await search("lonely pines", G)).filter((c) => /lonely/i.test(c.name));
  ok(s4.length === 2 && new Set(s4.map((c) => c.id)).size === 2 && s4.some((c) => c.id === s[0].id), `a placeless namesake with a different card is its own listing, not hidden and not merged (${JSON.stringify(s4.map((c) => [c.name, c.where]))})`); }
// availability is told truthfully: a record without a card answers 404 for its scorecard, never a made-up card
ok((await get("/api/courses/c_doesnotexist", G)).s === 404, "a course with no scorecard on file answers 404 (the picker says none is on file)");

console.log("== C. selecting a course grants no administrative access ==");
{ // G searched, picked, played, imported and typed the club's course. G holds no role at the club of that name.
  const v = await get(`/api/org/${org.orgId}/get`, G);
  ok(v.s === 403, `the golfer cannot open the club's Course Management: 403 (${v.s})`);
  ok(!v.events && !v.staff && !v.members, "and receives none of its events or staff");
  // every route answers 403 to a signed-in non-member; the display-key read has no GET for a golfer at all (404)
  for (const [m, p, b, want = 403] of [["GET", "board"], ["GET", "reports"], ["GET", "tv-key", undefined, 404], ["POST", "outing", { name: "x", players, course: holes }], ["POST", "invite", { role: "admin" }], ["POST", "branding", { name: "Mine now" }], ["POST", "reset", {}], ["POST", "setrole", { accountId: G.id, role: "owner" }], ["POST", "sim", { action: "start" }]]) {
    const r = m === "GET" ? await get(`/api/org/${org.orgId}/${p}`, G) : await post(`/api/org/${org.orgId}/${p}`, G, b);
    ok(r.s === want, `golfer ${m} /api/org/:id/${p} is refused with ${want} (${r.s})`);
  }
  // a golfer cannot attach an everyday round to the club by naming its id
  const sneaky = await round(G, { courseId: C.id, courseName: "Ordinary Park Golf Club", orgId: org.orgId, outing: true });
  ok(sneaky.s === 200, "a round that names a club id still starts as an ordinary round");
  const board = await get(`/api/org/${org.orgId}/board`, STAFF);
  ok(board.s === 200 && Array.isArray(board.rounds) && board.rounds.every((r) => r.code !== sneaky.code) && board.rounds.some((r) => r.code === out.code), `the club's board lists its own outing and not the golfer's round (${(board.rounds || []).map((r) => r.code).join(",")})`);
  const view = await get(`/api/org/${org.orgId}/get`, STAFF);
  ok(view.s === 200 && (view.events || []).length === 1 && (view.events || [])[0].code === out.code, "the club's event list is exactly its one outing");
  const staff = JSON.stringify(view.staff || view.members || view);
  ok(!staff.includes(G.id), "the golfer's account appears nowhere in the club's record");
  // the catalog's own admin tools stay closed to a golfer who uses the course
  { const a1 = await get("/api/admin/courses", G), a2 = await post(`/api/admin/courses/${C.id}/verify`, G, { verified: true });
    ok(a1.s === 401, `the catalog admin list is refused to the golfer: 401 (${a1.s})`);
    ok(a2.s === 401, `the golfer cannot verify the course: 401 (${a2.s})`); }
  // creating a club with a course's name creates a separate, empty club: it does not inherit rounds played there
  const squat = await post("/api/org/create", G, { name: "Ordinary Park Golf Club" });
  // Club names are not unique: the product answers 200 and makes a separate club. (A refusal here would be a
  // product change, and this test would say so.)
  ok(squat.s === 200 && typeof squat.orgId === "string" && squat.orgId !== org.orgId, `registering a second club under the same name makes a separate club (${squat.s})`);
  { const sv = await get(`/api/org/${squat.orgId}/get`, G); const sb = await get(`/api/org/${squat.orgId}/board`, G);
    ok(sv.s === 200 && sb.s === 200 && Array.isArray(sv.events) && sv.events.length === 0 && Array.isArray(sb.rounds) && sb.rounds.length === 0, "and it is empty: no events, no rounds, nothing of the first club"); }
  { const again = await get(`/api/org/${org.orgId}/get`, G); ok(again.s === 403, `and the golfer still cannot open the first club: 403 (${again.s})`); }
}

await mf.dispose();
console.log(`\nP13 canonical course identity + no admin by selection: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
