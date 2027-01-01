// P13 — NOTHING IS LOST WHILE A COURSE IS BEING CHECKED. Adding a course to a Ryder Cup asks the course catalog first, and
// the Cup keeps answering other messages while it waits. It used to save the copy it had read BEFORE the wait: golfers the
// commissioner was told were added were gone. Found by the re-registered ux/cup_commish_test.mjs; here at the server, for
// both course messages, both orders, many Cups. The same for an outing: a handicap entered for a golfer who has a seat but
// no scoring pass yet is covered in ux/a2d_browser_test.mjs.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
const DO = (c) => ({ className: c, useSQLite: true }), b = "http://localhost", N = 12;
const mf = new Miniflare({ outboundService: () => new Response("x", { status: 599 }), modules: true, scriptPath: "worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { ADMIN_KEY: "K" }, r2Buckets: ["BACKUPS"],
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const post = async (p, body, h = {}) => (await mf.dispatchFetch(b + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(body) })).json();
const SI = [7, 3, 11, 1, 15, 5, 17, 13, 9, 8, 4, 12, 2, 16, 6, 18, 14, 10], PAR = [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4];
const course = { customCard: { reason: "test scorecard" }, name: "Pine Ridge GC", where: "Asheville, NC", catalogCourseId: "pr1", teeName: "Blue", holes: PAR.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: par === 3 ? 170 : par === 5 ? 520 : 400 })) };
console.log("P13 Ryder Cup changes made while a course is being checked");
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await new Promise((r) => setTimeout(r, 20)); } return false; };
let ip = 0;
for (const type of ["addCourse", "course"]) for (const first of ["course", "roster"]) {
  let gone = 0, acked = 0, noCourse = 0, noName = 0;
  await Promise.all(Array.from({ length: N }, async (_, i) => {
    const a = await post("/api/account/create", { name: "Race" + i }, { "cf-connecting-ip": `203.0.113.${++ip}` });
    const r = await post("/api/cup/create", { name: "Race Cup", teams: { A: { name: "A" }, B: { name: "B" } } }, { "x-account-id": a.accountId, "x-account-secret": a.secret });
    const ws = (await mf.dispatchFetch(`${b}/api/cup/${r.code}`, { headers: { Upgrade: "websocket" } })).webSocket; const got = []; ws.addEventListener("message", (e) => got.push(JSON.parse(e.data).type)); ws.accept();
    const send = (o) => ws.send(JSON.stringify({ ...o, token: r.adminToken })), C = () => send({ type, setDefault: true, course }), P = () => { send({ type: "rosterAdd", reqId: "s" + i, players: [{ name: "Ann Able", hcp: 4 }, { name: "Ben Bright", hcp: 12 }] }); send({ type: "meta", name: "Renamed" }); };
    if (first === "course") { C(); P(); } else { P(); C(); }
    const read = async () => { const j = await (await mf.dispatchFetch(`${b}/api/cup/${r.code}`)).json(); return j.state || j; };
    await until(async () => got.includes("rosterAdded") && Object.keys((await read()).courses || {}).length > 0); await new Promise((x) => setTimeout(x, 60));
    const s = await read(); if (got.includes("rosterAdded")) { acked++; if ((s.roster || []).length !== 2) gone++; } if (!Object.keys(s.courses || {}).length) noCourse++; if (s.name !== "Renamed") noName++; ws.close();
  }));
  ok(acked === N && gone === 0, `${type}, ${first} first: every golfer the commissioner was told is added is there (${acked} of ${N} told, ${gone} Cups lost them)`);
  ok(noCourse === 0 && noName === 0, `${type}, ${first} first: the course and the new name are there too (${noCourse} without the course, ${noName} with the old name)`);
}
await mf.dispose(); console.log(`\nP13 Cup changes during a course check: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
