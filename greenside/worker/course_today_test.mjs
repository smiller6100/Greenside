// The course as it is today: who may set it, what ends by itself, what golfers get with their map, and that neither the scorecard nor the map changes.
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare";
import { dayOf, holeToday, markFits, saidToday, todayNow } from "../course_today_bundle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true }), H = 3600000, G = [43.1, -88.1], near = (dLat, dLng = 0) => [G[0] + dLat, G[1] + dLng];

// 1. The rules, by themselves
{ const now = Date.now(), m = (k, n, g, x = {}) => ({ k, n, g, at: g, till: now + H, set: now, ...x }), hole = (ref, greenC, x = {}) => ({ ref, greenC, tee: near(0.004), green: [near(0.0001), near(-0.0001), near(0, 0.0001)], line: [near(0.004), near(0.002), greenC], ...x });
  const three = hole(3, G), twelve = hole(12, G), other = hole(7, near(0.003)), double = hole(15, near(0.0001));
  ok(markFits(m("pin", 3, G), three, [three, other]) && !markFits(m("pin", 3, G), other, [three, other]), "a mark belongs to the green it stands on");
  ok(markFits(m("pin", 3, G), twelve, [twelve, other]), "the same hole is 12 on another layout");
  ok(markFits(m("pin", 6, G), double, [three, double]) && !markFits(m("pin", 6, G), three, [three, double]), "holes that share a green are told apart by their number in the nine");
  ok(!markFits(m("pin", 5, G), three, [three, double]), "and when that does not tell, nothing is claimed");
  const t = { marks: [m("pin", 3, G, { at: near(0.00005) }), m("green", 7, near(0.003), { at: near(0.0026) }), m("closed", 7, near(0.003), { till: now - 1 })], cond: [{ v: "lift", till: now + H, set: now }, { v: "closed", till: now + H, set: now }, { v: "frost", till: now - 1, set: 1 }], cart: { v: "path", till: now + H, set: now }, notice: { v: "Water on 4", till: now + H, set: now } };
  const p = dayOf(three, [three, other], t, now), same = holeToday(three, p); ok(p.pin && same === three && same.greenC === G, "a pin leaves the hole and the center of its green exactly as they are");
  const tg = dayOf(other, [three, other], t, now), h = holeToday(other, tg); ok(tg.green && !tg.closed && h !== other && h.green === null && h.line.at(-1) === h.greenC && other.green && other.line.at(-1) !== h.greenC, "a temporary green is played to on a copy; no front or back is made up; what ended is gone");
  ok(saidToday(t, now).join("|") === "Course closed|Preferred lies|Carts on paths only|Water on 4", `the words, the weightiest first (${saidToday(t, now).join("|")})`); ok(todayNow(t, now + 2 * H) === null, "and all of it ends by itself"); }

// 2. The running worker
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", outboundService: () => new Response("no network in test", { status: 599 }), bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 0;
const call = async (p, who, body) => { const h = { "cf-connecting-ip": `198.51.100.${(++ip % 250) + 1}`, "content-type": "application/json", ...(who === "admin" ? { "x-admin-key": "K" } : who ? { "x-account-id": who.id, "x-account-secret": who.secret } : {}) };
  const r = await mf.dispatchFetch("http://localhost" + p, { method: body ? "POST" : "GET", headers: h, ...(body ? { body: JSON.stringify(body) } : {}) }), t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = {}; } return { s: r.status, ...j }; };
const acct = async (name) => { const d = await call("/api/account/create", null, { name }); return { id: d.accountId, secret: d.secret }; };
const join = async (org, by, role) => { const a = await acct(role), inv = await call(`/api/org/${org}/invite`, by, { role }); await call(`/api/org/${org}/accept`, a, { code: inv.code }); return a; };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 })), card = (name, lat) => ({ name, where: "Testville, WI", lat, lng: -88.1, holes, tees: [{ name: "White", holes }], defaultTee: "White" });
const X = (await seedCourse(mf, card("Quarry Test Links", 43.1))).id, Y = (await seedCourse(mf, card("Meadow Test Links", 43.4))).id;
const [boss, rival, golfer] = [await acct("Boss"), await acct("Rival"), await acct("Golfer")], A = (await call("/api/org/create", boss, { name: "Quarry Club" })).orgId, B = (await call("/api/org/create", rival, { name: "Meadow Club" })).orgId;
const day = (org, id) => `/api/org/${org}/course-data/${id}/today`, T = () => Date.now() + 5 * H, pin = (n, dLat = 0.00005, x = {}) => ({ op: "mark", k: "pin", n, g: G, at: near(dLat), till: T(), ...x });
const mapped = Array.from({ length: 18 }, (_, i) => { const a = [43.1 + i * 0.004, -88.1], b = [43.1 + i * 0.004 - 0.00347, -88.1]; return { ref: i + 1, par: 4, tee: b, greenC: a, line: [b, a], green: [[a[0] + 0.0001, a[1]], [a[0], a[1] + 0.0001], [a[0] - 0.0001, a[1]], [a[0], a[1] - 0.0001]], fairways: [], tees: [], hazards: [] }; });
const cl = await call("/api/course-claims", boss, { courseName: "Quarry Test Links", courseId: X, where: "Testville, WI", role: "General manager", contact: "shop@example.test", evidence: "My name is on the staff page of the course's website.", orgId: A }); await call("/api/admin/course-claims", "admin", { id: cl.id, decision: "approved", reason: "x" });
ok((await call(day(A, X), boss)).s === 403, "before GS2 links the club to the course, nobody there sets anything"); ok((await call("/api/admin/courses/access", "admin", { op: "grant", id: X, claim: cl.id })).ok, "setup: the club has its course");
const crew = {}; for (const r of ["admin", "manager", "proshop", "superintendent", "starter", "ranger", "viewer"]) crew[r] = await join(A, boss, r);
{ const s = {}; for (const r of Object.keys(crew)) s[r] = [(await call(day(A, X), crew[r])).s, (await call(day(A, X), crew[r], pin(1))).s, (await call(`/api/org/${A}/course-data/${X}`, crew[r])).s];
  ok(["admin", "manager", "proshop", "superintendent"].every((r) => s[r][0] === 200 && s[r][1] === 200) && ["starter", "ranger", "viewer"].every((r) => s[r].every((x) => x === 403)), `who sets the course: ${JSON.stringify(s)}`);
  ok(s.superintendent[2] === 403 && s.proshop[2] === 403 && (await call(`/api/org/${A}/course-data/${X}/correct`, crew.superintendent, { baseVersion: 1, holes: [{ num: 1, tee: "White", par: 5 }] })).s === 403, "and the scorecard stays with the owner and administrators"); }
{ const l = await call(`/api/org/${A}/course-data`, crew.superintendent); ok(l.ok && l.courses.length === 1 && l.courses[0].id === X, "the superintendent sees the club's course"); }
ok([(await call(day(A, X), null)).s, (await call(day(A, X), golfer, pin(1))).s, (await call(day(A, X), rival, pin(1))).s, (await call(day(B, X), rival, pin(1))).s, (await call(day(A, Y), boss, pin(1))).s].join() === "401,403,403,403,403", "signed out, golfers, another club and another course are refused");
const S = crew.superintendent, put = (b, w = S) => call(day(A, X), w, b);
{ const bad = [pin(0), pin(55), pin(1, 0.01), pin(1, 0.00005, { till: Date.now() - 1 }), pin(1, 0.00005, { at: null }), pin(1, 0.00005, { g: "x" }), pin(1, 0.00005, { k: "__proto__" }), { op: "say", what: "cond", v: "constructor", till: T() }, { op: "say", what: "cart", v: "fly", till: T() }, { op: "task", text: "   " }, { op: "launch" }, { op: "done", id: "nope" }], s = []; for (const b of bad) s.push((await put(b)).s); ok(s.every((x) => x === 400), `nonsense is refused (${s})`); }
{ const far = await put(pin(2, 0.00005, { till: Date.now() + 90 * 24 * H })); ok(far.ok && far.today.marks.find((m) => m.n === 2).till <= Date.now() + 48 * H + 5000, "a pin counts for two days at most, whatever was asked"); const again = await put(pin(2, -0.00005)); ok(again.today.marks.filter((m) => m.n === 2).length === 1, "a hole has one pin"); }
await put({ op: "mark", k: "closed", n: 5, g: mapped[4].greenC, till: T() }); await put({ op: "say", what: "cond", v: "frost", till: T() }); await put({ op: "say", what: "cart", v: "path", till: T() }); await put({ op: "say", what: "notice", v: "  Range \u202e closed\nuntil noon " + "x".repeat(300), till: T() });
const t1 = await put({ op: "task", text: "Rake 7", n: 7 }); ok(t1.tasks.length === 1 && t1.tasks[0].n === 7 && !JSON.stringify(t1).includes(S.id) && t1.today.notice.v.length === 120 && t1.today.notice.v.startsWith("Range closed until noon"), "a notice is one short plain line, a task has its hole, and no account is named");
{ const d = await put({ op: "done", id: t1.tasks[0].id }, crew.manager); ok(d.tasks[0].done > 0, "a colleague ticks it off"); ok(!(await put({ op: "done", id: t1.tasks[0].id, on: false })).tasks[0].done && (await put({ op: "drop", id: t1.tasks[0].id })).tasks.length === 0, "opens it again, removes it"); }

// 3. What golfers get
const cat = await mf.getDurableObjectNamespace("COURSE_CATALOG"), C = cat.get(cat.idFromName("global"));
const asked = (x = {}) => call("/api/holemap", null, { lat: 43.1, lng: -88.1, holes: 18, card: holes, hv: 1, course: "Quarry Test Links", courseId: X, ...x });
{ const m = await asked(); ok(m.today && m.today.marks.length === 3 && m.today.cart.v === "path" && !JSON.stringify(m.today).includes("club:") && !JSON.stringify(m).includes("Rake"), `the map request carries today, without names or tasks (${JSON.stringify(m.today || m).slice(0, 160)})`);
  ok(!(await asked({ courseId: Y, lat: 43.4, course: "Meadow Test Links" })).today, "another course has nothing of it");
  ok(!(await call(`/api/admin/courses/qa?id=${X}`, "admin")).corrections?.length, "the scorecard has no change"); }
{ await put({ op: "clearpins" }); await put({ op: "say", what: "cart", on: false }); await put({ op: "say", what: "cond", v: "frost", on: false }); await put({ op: "say", what: "notice", v: "" }); const e = await put({ op: "unmark", k: "closed", n: 5, g: mapped[4].greenC }); ok(!e.today.marks.length && !e.today.cond.length && !e.today.cart && !e.today.notice && !(await asked()).today, "everything taken back: golfers get nothing"); }

// 4. A role taken away counts for the write on its way
{ const orgs = await mf.getDurableObjectNamespace("ORG"), hold = (ms) => orgs.get(orgs.idFromName(A)).fetch("https://do/__test_meta_hold", { method: "POST", body: JSON.stringify({ ms }) }), write = (w) => C.fetch("https://do/coursetoday", { method: "POST", body: JSON.stringify({ ...pin(9), id: X, org: A, by: `club:${A}:${w.id}` }) }).then((r) => r.status);
  await hold(700); const going = write(S); await new Promise((r) => setTimeout(r, 150)); const done = await call(`/api/org/${A}/setrole`, boss, { accountId: S.id, newRole: "ranger" }), st = await going; ok(done.ok && st === 403 && !(await call(day(A, X), boss)).today.marks.length, `a change already on its way is refused (${st})`);
  ok((await put(pin(9), S)).s === 403 && (await put(pin(9), crew.proshop)).ok, "and only that person's"); }
{ const t = Date.now(), l = await call(`${day(A, X)}?from=${t - 3 * H}&to=${t + H}`, crew.manager), old = await call(`${day(A, X)}?from=${t - 90 * H}&to=${t - 50 * H}`, crew.manager); // for the club's report
  ok(l.ok && l.log.length > 5 && l.log.some((x) => /^pin /.test(x[1])) && l.log.every((x) => x.length === 2 && x[0] > t - 3 * H) && !JSON.stringify(l).includes(boss.id) && old.ok && old.log.length === 0, "the club's report gets what was done in its days, without who did it"); ok((await call(`${day(A, X)}?from=1&to=${t}`, crew.starter)).s === 403 && (await call(`${day(A, X)}?from=1&to=${t}`, rival)).s === 403, "and only for those who keep that course");
  const r = await call(`/api/org/${A}/reports?from=${t - 24 * H}&to=${t + 24 * H}`, boss), bad = await call(`/api/org/${A}/reports?from=${t + H}&to=${t + 2 * H}`, boss), far = await call(`/api/org/${A}/reports?from=1&to=${t}`, boss), plain = await call(`/api/org/${A}/reports?days=7`, boss); ok(r.ok && r.from === t - 24 * H && r.to <= Date.now() && r.capped === null && bad.s === 400 && t - far.from <= 186 * 24 * H && plain.ok && plain.to - plain.from === 7 * 24 * H, "a report for named days: never past now, at most half a year; the last N days as before"); }
await mf.dispose(); console.log(`\ncourse_today: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
