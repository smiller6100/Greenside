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
const merge = async (survivor, absorbed, opId) => { const b = { survivor, absorbed, reason: "same course", opId }, pre = await call("/api/admin/courses/merge", "admin", { ...b, preview: true }); return call("/api/admin/courses/merge", "admin", { ...b, previewToken: pre.previewToken, confirm: pre.expected, evidence: "The club confirmed the rename" }); };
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
const claim = (who, org, name, courseId) => call("/api/course-claims", who, { courseName: name, courseId, where: "Testville, WI", role: "General manager", contact: "shop@example.test", evidence: "My name is on the staff page of the course's website.", orgId: org });
const cl = await claim(boss, A, "Quarry Test Links", X);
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
{ const Z = (await seedCourse(mf, card("Quarry Test Golf Links", 43.1))).id, m = await merge(Z, X, "m1"); ok(m.ok && Z !== X, `the two records are joined (${m.error || "ok"})`);
  if (m.ok) { const l = await call(at(A), boss); ok(l.courses.length === 1 && l.courses[0].id === Z, "after a merge the club has the course it was joined into"); } }
// 7. The write itself asks who is writing. A role taken away while a save is on its way stops that save, whatever the club answered a moment before.
{ const P = (await seedCourse(mf, card("Harbor Test Links", 43.2))).id, C = (await call("/api/org/create", boss, { name: "Harbor Club" })).orgId, cat = await mf.getDurableObjectNamespace("COURSE_CATALOG"), orgs = await mf.getDurableObjectNamespace("ORG");
  const c2 = await claim(boss, C, "Harbor Test Links", P); await call("/api/admin/course-claims", "admin", { id: c2.id, decision: "approved", reason: "x" }); ok((await call("/api/admin/courses/access", "admin", { op: "grant", id: P, claim: c2.id })).ok, "setup: a second club and its course");
  const save = (who, v, par, over = {}) => cat.get(cat.idFromName("global")).fetch("https://do/correctcard", { method: "POST", body: JSON.stringify({ id: P, org: C, by: `club:${C}:${who.id}`, ...fix(v, par), ...over }) }).then((r) => r.status);
  const draft = (who, v) => cat.get(cat.idFromName("global")).fetch("https://do/carddraft", { method: "POST", body: JSON.stringify({ id: P, org: C, by: `club:${C}:${who.id}`, baseVersion: v, card: { holes, tees: [{ name: "White", holes }], defaultTee: "White" } }) }).then((r) => r.status);
  const hold = (ms) => orgs.get(orgs.idFromName(C)).fetch("https://do/__test_meta_hold", { method: "POST", body: JSON.stringify({ ms }) }), wait = (ms) => new Promise((r) => setTimeout(r, ms)), ver = async () => (await raw(P)).version;
  let v = await ver();
  for (const [what, end, write] of [["removed", (a) => call(`/api/org/${C}/revoke`, boss, { accountId: a.id }), save], ["given a lesser role", (a) => call(`/api/org/${C}/setrole`, boss, { accountId: a.id, newRole: "manager" }), save], ["removed while a draft is saved", (a) => call(`/api/org/${C}/revoke`, boss, { accountId: a.id }), draft]]) {
    const a = await join(C, boss, "admin"); await hold(700); const going = write(a, v, 5); await wait(150); const done = await end(a), st = await going; // the club has said "administrator"; then the owner is told it is done; then the save arrives
    ok(done.ok && st === 403 && (await ver()) === v && !(await raw(P)).cardDraft, `${what}: the save on its way is refused (${st})`); }
  const keep = await join(C, boss, "admin"); ok((await save(keep, v, 5)) === 200, "somebody who still runs the club can save after those changes"); v = await ver();
  ok((await save(golfer, v, 3)) === 403 && (await save(rival, v, 3)) === 403 && (await save(keep, v, 3, { by: `club:${C}` })) === 403 && (await save(keep, v, 3, { by: `club:${A}:${keep.id}` })) === 403 && (await save(keep, v, 3, { by: "admin" })) === 403 && (await ver()) === v, "a write that names nobody in the club, or another club's person, is refused by the catalog");
  await call(`/api/org/${C}/transfer-initiate`, boss, { toAccountId: keep.id }); await call(`/api/org/${C}/transfer-accept`, keep, {}); await call(`/api/org/${C}/transfer-apply`, boss, {}); ok((await save(boss, v, 3)) === 200 && (await save(keep, v + 1, 4)) === 200, "after ownership moves, the new owner and the former one (now an administrator) both can"); v = await ver();
  { const code = (await call(`/api/org/${C}/invite`, keep, { role: "viewer" })).code, r = await call(`/api/org/${C}/accept`, keep, { code }); ok(r.role === "owner" && (await call(at(C, P), keep)).ok, "an owner who opens their own viewer link stays the owner"); }

  // a claim is for the course it names
  const c3 = await claim(boss, C, "Lakeside Test Links"); await call("/api/admin/course-claims", "admin", { id: c3.id, decision: "approved", reason: "x" });
  { const of = await call(`/api/admin/courses/access?id=${Y}`, "admin"), mark = of.claims.find((x) => x.id === c3.id), r = await call("/api/admin/courses/access", "admin", { op: "grant", id: Y, claim: c3.id }); ok(mark?.other === true && r.s === 409 && r.error === "claim-names-another" && /Lakeside/.test(r.message) && /Meadow/.test(r.message), "a claim for another course is shown as one, and links nothing by itself");
    ok((await call("/api/admin/courses/access", "admin", { op: "grant", id: Y, claim: c3.id, sure: `other:${X}` })).s === 409 && (await call(at(C), boss)).courses.length === 1, "saying yes for one course does not say yes for another"); }
  // two clubs, one course
  const c4 = await claim(rival, B, "Harbor Test Links", P); await call("/api/admin/course-claims", "admin", { id: c4.id, decision: "approved", reason: "x" });
  { const r = await call("/api/admin/courses/access", "admin", { op: "grant", id: P, claim: c4.id }); ok(r.s === 409 && r.error === "other-club" && /Harbor Club/.test(r.message) && (await call(at(B, P), rival)).s === 403, "a second club is not added to a course by accident");
    ok((await call("/api/admin/courses/access", "admin", { op: "grant", id: P, claim: c4.id, also: true })).ok && (await call(at(B, P), rival)).ok, "GS2 can decide that two clubs keep it");
    await call("/api/admin/courses/access", "admin", { op: "end", id: P, org: B }); ok((await call(at(B, P), rival)).s === 403 && (await call(at(C, P), boss)).ok, "ending one club's access leaves the other's"); }
  // an approval whose person left since
  { const m2 = await join(B, rival, "admin"), c5 = await claim(m2, B, "Meadow Test Links"); await call("/api/admin/course-claims", "admin", { id: c5.id, decision: "approved", reason: "x" }); await call(`/api/org/${B}/revoke`, rival, { accountId: m2.id });
    const r = await call("/api/admin/courses/access", "admin", { op: "grant", id: Y, claim: c5.id }); ok(r.s === 409 && r.error === "not-in-club", "an approved claim is worth nothing once its person has left the club"); }
  // archived: closed to the club, open again when it is back
  { const x = await call("/api/admin/courses/archive", "admin", { id: P, reason: "closed" }); ok(x.ok && (await call(at(C), boss)).courses.length === 0 && (await call(at(C, P, "correct"), boss, fix(v, 5))).s === 403 && (await save(boss, v, 5)) === 409 && (await ver()) === v, "an archived course cannot be changed by its club, not even by a save on its way");
    const y = await call("/api/admin/courses/archive", "admin", { id: P, restore: true }); ok(y.ok && (await call(at(C), boss)).courses.length === 1, "and is the club's again when GS2 brings it back"); }
  // joined into another record while a save is on its way: the old record is not written, and the survivor is the club's
  { const Q = (await seedCourse(mf, card("Harbor Test Golf Links", 43.2))).id, w = await merge(Q, P, "m7"), st = await save(boss, v, 5);
    ok(w.ok && st === 409 && (await call(at(C), boss)).courses[0]?.id === Q && (await call(at(C, P, "correct"), boss, fix(v, 5))).s === 403, `a save for a record that was just joined into another is refused (${JSON.stringify(w).slice(0, 80)}, ${st})`); }
}

// 7b. The club takes somebody's right away and the catalog does not hear it: no answer, an error, twice, or the owner's phone never got the reply.
{ const R = (await seedCourse(mf, card("Ridge Test Links", 43.7))).id, D = (await call("/api/org/create", boss, { name: "Ridge Club" })).orgId, orgs = await mf.getDurableObjectNamespace("ORG"), cat = await mf.getDurableObjectNamespace("COURSE_CATALOG"), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const c = await claim(boss, D, "Ridge Test Links", R); await call("/api/admin/course-claims", "admin", { id: c.id, decision: "approved", reason: "x" }); ok((await call("/api/admin/courses/access", "admin", { op: "grant", id: R, claim: c.id })).ok, "setup: a third club and its course");
  const say = async (b) => (await cat.get(cat.idFromName("global")).fetch("https://do/courseaccess", { method: "POST", body: JSON.stringify(b) })).json(), toOrg = (p, b, by) => orgs.get(orgs.idFromName(D)).fetch(`https://do/${p}`, { method: "POST", ...(by ? { headers: { "x-actor": by } } : {}), body: JSON.stringify(b) });
  const save = (who, v) => cat.get(cat.idFromName("global")).fetch("https://do/correctcard", { method: "POST", body: JSON.stringify({ id: R, org: D, by: `club:${D}:${who.id}`, ...fix(v, 5) }) }).then((r) => r.status), ver = async () => (await raw(R)).version, v = await ver();
  const heard = async (rev, ms) => { const until = Date.now() + ms; for (;;) { const r = (await say({ op: "__test_heard", org: D })).rev; if (r >= rev || Date.now() > until) return r; await wait(200); } };
  let rev = 0;
  for (const [what, mode] of [["the catalog answers with an error", "error"], ["the catalog does not answer", "hang"]]) {
    const a = await join(D, boss, "admin"); rev++; await say({ op: "__test_fault", mode, n: 99 }); // for as long as the save is on its way
    let landed = null; const t0 = Date.now(); await toOrg("__test_meta_hold", { ms: 3500 }); const early = save(a, v).then((s) => { landed = Date.now(); return s; }); await wait(150); // the club said "administrator" just before; its answer is slow
    const done = await call(`/api/org/${D}/revoke`, boss, { accountId: a.id }), told = Date.now(), st = await early; await say({ op: "__test_fault", n: 0 }); // that save may still count, but only before anybody is told "done"
    ok(done.ok && (st !== 200 || landed <= told) && told - t0 < 14000, `${what}: nothing is written after the removal is confirmed, and that takes no longer than it must (save ${st} at ${landed - t0} ms, confirmed at ${told - t0} ms)`);
    ok((await save(a, await ver())) === 403 && (await call(at(D, R), a)).s === 403, `${what}: the person has no access`); ok((await heard(rev, 9000)) === rev, `${what}: and the catalog hears of it as soon as it can`);
  }
  { const a = await join(D, boss, "admin"), v2 = await ver(); await toOrg("__test_meta_hold", { ms: 8600 }); const st = await save(a, v2); ok(st === 409 && (await ver()) === v2, `an answer about a person that is too old is not used (${st})`); await call(`/api/org/${D}/revoke`, boss, { accountId: a.id }); rev++; }
  // the reply was lost and the owner taps again; or removes somebody who was never there
  { const a = await join(D, boss, "admin"); rev++; await say({ op: "__test_fault", mode: "error", n: 3 }); const first = call(`/api/org/${D}/revoke`, boss, { accountId: a.id }); await wait(300); const again = await call(`/api/org/${D}/revoke`, boss, { accountId: a.id }); await first;
    ok(again.ok && (await say({ op: "__test_heard", org: D })).rev === rev, "removing again after a lost reply finishes the removal"); ok((await call(`/api/org/${D}/revoke`, boss, { accountId: golfer.id })).error === "not-member", "somebody who was never there is not removed"); }
  // two changes together: a slow change of one person's role must not bring back another who was removed meanwhile
  { const a = await join(D, boss, "admin"), b = await join(D, boss, "viewer"), text = JSON.stringify({ accountId: b.id, newRole: "manager" }), body = new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(text.slice(0, 10))); await wait(600); c.enqueue(new TextEncoder().encode(text.slice(10))); c.close(); } });
    const slow = mf.dispatchFetch(`http://localhost/api/org/${D}/setrole`, { method: "POST", duplex: "half", headers: { "content-type": "application/json", "x-account-id": boss.id, "x-account-secret": boss.secret }, body }).then((r) => r.json()); await wait(200);
    const gone = await call(`/api/org/${D}/revoke`, boss, { accountId: a.id }), s = await slow, m = (await call(`/api/org/${D}/get`, boss)).members || {}; ok(gone.ok && s.ok && !m[a.id] && m[b.id] === "manager", `both changes stand (${JSON.stringify([gone.ok, s.ok, m[a.id] || null, m[b.id]])})`); }
  // a club is not handed to somebody who was removed after they had accepted
  { const a = await join(D, boss, "admin"); await call(`/api/org/${D}/transfer-initiate`, boss, { toAccountId: a.id }); await call(`/api/org/${D}/transfer-accept`, a, {}); await call(`/api/org/${D}/revoke`, boss, { accountId: a.id }); const r = await call(`/api/org/${D}/transfer-apply`, boss, {}), m = (await call(`/api/org/${D}/get`, boss)).members || {}; ok(!r.ok && !m[a.id] && m[boss.id] === "owner", "an accepted transfer ends when its person is removed"); }

  // two courses with one name in two towns: the claim is for the one that was picked, and a name alone links nothing
  const T1 = (await seedCourse(mf, card("Twin Test Links", 43.8))).id, T2 = (await seedCourse(mf, { ...card("Twin Test Links", 46.8), where: "Northville, WI" })).id; ok(T1 && T2 && T1 !== T2, "setup: two courses, one name");
  const picked = await claim(boss, D, "Something else", T2), named = await claim(rival, B, "Twin Test Links"); for (const x of [picked, named]) await call("/api/admin/course-claims", "admin", { id: x.id, decision: "approved", reason: "x" });
  { const o1 = (await call(`/api/admin/courses/access?id=${T1}`, "admin")).claims, o2 = (await call(`/api/admin/courses/access?id=${T2}`, "admin")).claims, of = (l, x) => l.find((k) => k.id === x.id); ok(of(o1, picked)?.match === "other" && of(o2, picked)?.match === "same" && of(o2, picked).course === "Twin Test Links" && of(o2, picked).where === "Northville, WI" && of(o1, named)?.match === "name", "the picked claim is for its own course only, under that course's own name and place"); }
  { const g = (id, x, sure) => call("/api/admin/courses/access", "admin", { op: "grant", id, claim: x.id, sure }); const no = await g(T1, picked), ask = await g(T2, named); ok(no.s === 409 && no.error === "claim-names-another", "it does not link the other course of that name"); ok(ask.s === 409 && ask.error === "claim-by-name" && /Testville/.test(ask.message) && /Northville/.test(ask.message) && (await call(at(B, T2), rival)).s === 403, "a name alone links nothing: GS2 is shown both places and asked");
    ok((await g(T2, picked)).ok && (await call(at(D, T2), boss)).ok && (await call(at(D, T1), boss)).s === 403, "the club gets the course it picked, and not its namesake"); ok((await g(T1, named, ask.sure)).s === 409 && (await g(T1, named, `other:${T1}`)).ok, "a yes for one record is not a yes for the other"); }
  ok((await claim(boss, D, "Twin Test Links", "c_nothere")).s === 404 && (await call("/api/course-claims", boss, { courseName: "Twin Test Links", role: "General manager", contact: "shop@example.test", evidence: "My name is on the staff page of the site." })).error === "place-required", "a course that is not there, or a name without a place, is not a claim");
}

// 8. Whatever a golfer sends, over every route that ever took course data, the shared scorecard and map stay as they are.
{ const Z = (await seedCourse(mf, card("Prairie Test Links", 43.6))).id, look = async () => { const q = await raw(Z), m = await call(`/api/admin/courses/map-details?id=${Z}`, "admin"); return JSON.stringify([q.version, q.course, q.cardDraft, m.map || null, m.version || null]); }, before = await look(), bad = holes.map((h) => ({ ...h, par: 5, yards: 111 }));
  const at2 = { lat: 43.6, lng: -88.1 }, more = { courseName: "Prairie Test Links", courseWhere: "Testville, WI", courseId: Z, teeName: "White", course: bad, catalogHoles: bad, catalogTees: [{ name: "White", holes: bad }], customCard: { reason: "mine" }, onFile: true, source: "admin", by: "admin", admin: true, provenance: "admin", verified: true, ...at2 };
  const tries = [["/api/round", { name: "R", players: [{ id: "p1", name: "G", hcp: 5 }], formats: { net: true }, ...more }], ["/api/courses/contribute", { ...card("Prairie Test Links", 43.6), holes: bad, id: Z }], ["/api/courses/scan", { id: Z, image: "data:image/png;base64,AAAA" }], ["/api/courses/identify", { ...more, name: "Prairie Test Links", holes: bad }], ["/api/courses/wanted", { name: "Prairie Test Links", id: Z, holes: bad, ...at2 }], ["/api/courses/upsert", { ...more, name: "Prairie Test Links", holes: bad }],
    ["/api/savehole", { holeNum: 1, par: 5, mapCourse: "Prairie Test Links", ...more, green: { lat: 43.601, lng: -88.1 }, tee: { lat: 43.604, lng: -88.1 } }], ["/api/coursemap", { course: "Prairie Test Links", holes: [], ...more }], ["/api/holemap", { ...more, course: "Prairie Test Links", holes: 18, card: bad }], ["/api/correctcard", { id: Z, ...fix(1, 5) }], ["/upsert", { ...more, holes: bad }], ["/savemap", { coordkey: `cid:${Z}` }], [`/api/org/${A}/course-data/${Z}/correct`, fix(1, 5)]], said = [];
  for (const [p, b] of tries) for (const who of [golfer, null]) said.push(`${p} ${(await call(p, who, b)).s}`);
  const r = await call("/api/round", golfer, { name: "R2", players: [{ id: "p1", name: "G", hcp: 5 }], formats: { net: true }, ...more }); if (r.code) { said.push(`fix ${(await call(`/api/round/${r.code}/card-correction`, golfer, { ...more, holes: bad, tee: "White", reason: "mine", baseVersion: 1 })).s}`); }
  await new Promise((x) => setTimeout(x, 400)); ok((await look()) === before, `nothing a golfer sends changes the shared course (${said.join(", ")})`); ok(r.code, "and the golfer's own round starts as usual"); }
await mf.dispose(); console.log(`course access: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
