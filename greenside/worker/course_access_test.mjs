// Who may change a course's shared scorecard: a GS2 administrator, or the owner and administrators of a club that GS2 linked to that
// one course on an approved claim. A golfer never. Everything is asked of the running worker, over the routes the app uses.
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mk = (x = {}) => new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", outboundService: () => new Response("no network in test", { status: 599 }), bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...x },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = mk(); await mf.ready; let ip = 0;
const call = async (p, who, body, method) => { const h = { "cf-connecting-ip": `198.51.100.${(++ip % 250) + 1}`, "content-type": "application/json", ...(who === "admin" ? { "x-admin-key": "K" } : who ? { "x-account-id": who.id, "x-account-secret": who.secret } : {}) };
  const r = await mf.dispatchFetch("http://localhost" + p, { method: method || (body ? "POST" : "GET"), headers: h, ...(body ? { body: JSON.stringify(body) } : {}) }), t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = {}; } return { s: r.status, ...j }; };
const acct = async (name) => { const d = await call("/api/account/create", null, { name }); return { id: d.accountId, secret: d.secret }; };
const join = async (org, by, role) => { const a = await acct(role), inv = await call(`/api/org/${org}/invite`, by, { role }); await call(`/api/org/${org}/accept`, a, { code: inv.code }); return a; };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: [4, 5, 3][i % 3], si: ((i * 7) % 18) + 1, yards: 300 + i * 7 })), card = (name, lat) => ({ name, where: "Testville, WI", lat, lng: -88.1, holes, tees: [{ name: "White", holes }], defaultTee: "White" });
const X = (await seedCourse(mf, card("Quarry Test Links", 43.1))).id, Y = (await seedCourse(mf, card("Meadow Test Links", 43.4))).id;
const [boss, rival, golfer] = [await acct("Boss"), await acct("Rival"), await acct("Golfer")];
const A = (await call("/api/org/create", boss, { name: "Quarry Club" })).orgId, B = (await call("/api/org/create", rival, { name: "Meadow Club" })).orgId;
const [admin, manager, shop] = [await join(A, boss, "admin"), await join(A, boss, "manager"), await join(A, boss, "proshop")];
const raw = (id) => call(`/api/admin/courses/qa?id=${id}`, "admin"), at = (org, id, what) => `/api/org/${org}/course-data${id ? "/" + id : ""}${what ? "/" + what : ""}`;
const fix = (v, par) => ({ baseVersion: v, holes: [{ num: 1, tee: "White", par }] }), par1 = (q) => q.cardFull.tees[0].holes[0].par;
ok(X && Y && A && B, "setup: two courses, two clubs");

// 1. Nobody but GS2 before a club is linked, and a golfer never.
{ const v = (await raw(X)).version, tries = [];
  for (const [w, who] of [["signed out", null], ["a golfer", golfer], ["the club's owner before it is linked", boss], ["another club's owner", rival]]) { const l = await call(at(A, X), who), c = await call(at(A, X, "correct"), who, fix(v, 5)), d = await call(at(A, X, "carddraft"), who, { baseVersion: v, card: { holes, tees: [] } }), s = await call(at(A, X, "scan"), who, {}); tries.push([w, l.s, c.s, d.s, s.s]); }
  ok(tries.every(([, ...s]) => s.every((x) => x === 401 || x === 403)), `refused to read, correct, draft and scan: ${JSON.stringify(tries)}`);
  const g = []; for (const p of ["correct", "carddraft", "scan", "verify", "publish", "create", "rename", "access", "package", "merge", "location", "archive"]) g.push([p, (await call(`/api/admin/courses/${p}`, golfer, { id: X })).s]);
  ok(g.every(([, s]) => s === 401 || s === 403), `a golfer is refused on every administrator route: ${JSON.stringify(g)}`);
  ok((await call("/api/courses/scan", golfer, {})).s === 403 && (await call("/api/courses/contribute", golfer, card("Mine", 43.9))).s === 403, "a golfer cannot have a course card read or add a course (an older app is told so)");
  const q = await raw(X); ok(q.version === v && par1(q) === 4 && !q.cardDraft, "and nothing changed"); }

// 2. A claim, approved or not, opens nothing until GS2 links the course; only an approved claim of that club can be used.
const claim = (who, org, name) => call("/api/course-claims", who, { courseName: name, where: "Testville, WI", role: "General manager", contact: "shop@example.test", evidence: "My name is on the staff page of the course's website.", orgId: org });
const cl = await claim(boss, A, "Quarry Test Links");
ok(cl.ok && (await call("/api/admin/courses/access", "admin", { op: "grant", id: X, claim: cl.id })).s === 409, "a claim that is only waiting links nothing");
await call("/api/admin/course-claims", "admin", { id: cl.id, decision: "approved", reason: "Confirmed by phone" });
ok((await call(at(A, X), boss)).s === 403, "an approved claim by itself opens nothing");
{ const of = await call(`/api/admin/courses/access?id=${X}`, "admin"); ok(of.ok && of.clubs.length === 0 && of.claims.length === 1 && of.claims[0].org === A, "the course's page offers the approved claim"); }
{ const bad = await claim(golfer, A, "Quarry Test Links again"); await call("/api/admin/course-claims", "admin", { id: bad.id, decision: "approved", reason: "x" }); const r = await call("/api/admin/courses/access", "admin", { op: "grant", id: X, claim: bad.id }); ok(r.s === 409 && r.error === "not-in-club", "a claim that names somebody else's club links nothing"); }
ok((await call("/api/admin/courses/access", boss, { op: "grant", id: X, claim: cl.id })).s === 401, "a club cannot link itself");
ok((await call("/api/admin/courses/access", "admin", { op: "grant", id: X, claim: cl.id })).ok, "GS2 links the club to the course");

// 3. The club's owner and administrators keep their own course. Nobody else in the club, and no other course.
{ const l = await call(at(A), boss); ok(l.ok && l.courses.length === 1 && l.courses[0].id === X, "the club sees its course");
  const q = await call(at(A, X), admin); ok(q.ok && q.cardFull.holes.length === 18 && !("sources" in q) && !("candidates" in q) && !JSON.stringify(q).includes("admin-key"), "its scorecard, without who at GS2 worked on it");
  ok((await call(at(A, X), manager)).s === 403 && (await call(at(A, X, "correct"), manager, fix(q.version, 5))).s === 403 && (await call(at(A, X, "correct"), shop, fix(q.version, 5))).s === 403, "an event manager and the pro shop cannot change it");
  ok((await call(at(A, Y), boss)).s === 403 && (await call(at(A, Y, "correct"), boss, fix(1, 5))).s === 403, "the club cannot open or change another course");
  ok((await call(at(B, X, "correct"), rival, fix(q.version, 5))).s === 403 && (await call(at(B, X), boss)).s === 403, "another club cannot change this one");
  const r = await call(at(A, X, "correct"), admin, { ...fix(q.version, 5), by: "admin-key:forged", asStored: true }); ok(r.ok && r.version === q.version + 1, "the club's administrator corrects a par");
  const after = await raw(X), e = after.corrections.at(-1); ok(par1(after) === 5 && e.by === `club:${A}:${admin.id}` && e.changes.length === 1, "the shared card has it, and the history says which club and who");
  ok((await call(at(A, X, "correct"), boss, fix(q.version, 3))).s === 409, "an old copy of the card is refused");
  const u = await call(at(A, X, "correct"), boss, { baseVersion: after.version, revertTo: q.version }); ok(!u.ok && par1(await raw(X)) === 5, "a club does not put earlier cards back");
  const back = await call("/api/admin/courses/correct", "admin", { id: X, baseVersion: after.version, revertTo: q.version }); ok(back.ok && par1(await raw(X)) === 4, "GS2 can"); }

// 4. An unfinished card belongs to whoever is working on it.
{ const v = (await raw(X)).version, d = { baseVersion: v, card: { holes, tees: [{ name: "White", holes }], defaultTee: "White" } };
  ok((await call(at(A, X, "carddraft"), boss, d)).ok && (await call(at(A, X), boss)).cardDraft && !(await call(at(A, X), boss)).cardDraft.by, "the club's unfinished card is kept for the club");
  await call("/api/admin/courses/carddraft", "admin", { id: X, ...d });
  ok((await call(at(A, X), boss)).cardDraft === null && (await call(at(A, X, "carddraft"), boss, { op: "discard" })).s === 409, "GS2's unfinished card is not shown to the club, and the club cannot throw it away");
  ok((await call(at(A, X, "correct"), boss, { ...fix(v, 5) })).ok && (await raw(X)).cardDraft, "nor does the club's save remove it"); }

// 5. Access ends at once: a person taken off the staff, a person given a lesser role, a club unlinked.
{ const v = (await raw(X)).version; await call(`/api/org/${A}/setrole`, boss, { accountId: admin.id, newRole: "viewer" });
  const s1 = (await call(at(A, X, "correct"), admin, fix(v, 3))).s; await call(`/api/org/${A}/setrole`, boss, { accountId: admin.id, newRole: "admin" }); const s2 = (await call(at(A, X), admin)).s;
  await call(`/api/org/${A}/revoke`, boss, { accountId: admin.id }); const s3 = (await call(at(A, X, "correct"), admin, fix(v, 3))).s;
  ok(s1 === 403 && s2 === 200 && s3 === 403, `a lesser role and a removal both count on the very next request (${s1}, ${s2}, ${s3})`);
  ok((await call("/api/admin/courses/access", "admin", { op: "end", id: X, org: A })).ok, "GS2 ends the club's access"); const s = [(await call(at(A, X), boss)).s, (await call(at(A, X, "correct"), boss, fix(v, 3))).s]; ok(s.every((x) => x === 403) && (await call(at(A), boss)).courses.length === 0 && (await raw(X)).version === v, `and the owner can no longer read or change it (${s})`);
  // the write itself asks again: a request that was let through just before the end is refused by the catalog
  const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"), late = await ns.get(ns.idFromName("global")).fetch("https://do/correctcard", { method: "POST", body: JSON.stringify({ id: X, org: A, by: `club:${A}:${boss.id}`, ...fix(v, 3) }) }); ok(late.status === 403 && (await raw(X)).version === v, "a save already on its way when access ended is refused by the catalog");
  const act = await call(`/api/admin/courses/activity?id=${X}`, "admin"), ops = JSON.stringify(act.activity || []); ok(ops.includes("club-access-given") && ops.includes("club-access-ended"), "both are in the course's history");
  ok((await call("/api/admin/courses/access", "admin", { op: "grant", id: X, claim: cl.id })).ok && (await call(at(A, X), boss)).ok, "and it can be given back"); }

// 6. Two records of one course joined into one: the club keeps its course.
{ const Z = (await seedCourse(mf, card("Quarry Test Golf Links", 43.1))).id, m = Z && Z !== X ? await call("/api/admin/courses/merge", "admin", { survivor: Z, absorbed: X, reason: "same course", opId: "m1", confirm: "Merge Quarry Test Links into Quarry Test Golf Links" }) : { skipped: true };
  if (m.ok) { const l = await call(at(A), boss); ok(l.courses.length === 1 && l.courses[0].id === Z, "after a merge the club has the course it was joined into"); } else console.log("  (merge not made:", JSON.stringify(m).slice(0, 160) + ")"); }
await mf.dispose(); console.log(`course access: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
