// P12R §4 — ROLLBACK SAFETY, proven with the real Package 11 release.
// The data this package writes (the test course, an archived course, a deleted round's tombstone, a verified hole map)
// is created by the CURRENT worker; then the Package 11 worker (commit 20f054f, built from git history) is started on
// the SAME storage, as a rollback would; then the current worker again (roll forward).
//   Under Package 11: the test course and the archived course are in no search, no nearby list and cannot be opened by
//   id; the deleted round cannot be uploaded again; the verified map is still served and is not replaced.
//   After rolling forward: everything is exactly as it was (the test course for its testers, the archive restorable).
// The Package 11 sources come from `git archive`; when that commit is not in the checkout (a shallow CI clone) the test
// reports SKIPPED and asserts nothing — it never reports a pass it did not earn.
import mfpkg from "miniflare";
import { mkdtempSync, existsSync, symlinkSync, mkdirSync, rmSync } from "node:fs";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
const P11 = "20f054fc57e8d85390ace44630bca101a77d170b";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
console.log("P12R rollback safety (current -> Package 11 -> current, one storage)");
const WORK = mkdtempSync(join(tmpdir(), "p12r-rb-")); const OLD = join(process.cwd(), "p11rb_worker_bundle.mjs"); // beside the current bundle: the runtime cannot load a script from outside its start directory
rmSync(OLD, { force: true }); // never reuse a stale build
try {
  // A shallow checkout (CI) does not hold the Package 11 commit: fetch just that one commit so the path is exercised there too.
  try { execSync(`git cat-file -e ${P11}^{commit}`, { stdio: "ignore" }); } catch { try { execSync(`git fetch --quiet --depth=1 origin ${P11}`, { stdio: "ignore", timeout: 90000 }); } catch { /* reported below as SKIPPED */ } }
  execSync(`git cat-file -e ${P11}^{commit}`, { stdio: "ignore" });
  mkdirSync(join(WORK, "src")); execSync(`git archive ${P11} worker src | tar -x -C "${join(WORK, "src")}"`, { cwd: process.cwd(), stdio: "ignore", shell: "/bin/bash" });
  symlinkSync(join(process.cwd(), "node_modules"), join(WORK, "src", "node_modules"));
  execSync(`npx esbuild "${join(WORK, "src", "worker", "index.ts")}" --bundle --format=esm --outfile="${OLD}" --log-level=error`, { cwd: process.cwd(), stdio: "inherit" });
} catch { /* reported below */ }
if (!existsSync(OLD)) { console.log(`SKIPPED: the Package 11 commit ${P11.slice(0, 7)} is not available in this checkout, so the rollback path was not exercised here.`); console.log("P12R rollback safety: 0 passed, 0 failed (skipped)"); process.exit(0); }

const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost"; const PERSIST = join(WORK, "state");
const mk = (script, extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: script, compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "K", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const NEW = process.cwd() + "/worker_bundle.mjs";
let mf = mk(NEW); await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const req = (method) => (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method, headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, ...(b !== undefined && method !== "GET" ? { body: JSON.stringify(b) } : {}) });
const post = req("POST"), put = req("PUT"), get = req("GET"), del = req("DELETE");
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const OWN = await acct("Owner"), GOLF = await acct("Golfer");
await mf.dispose(); mf = mk(NEW, { PLATFORM_OWNERS: OWN.id }); await mf.ready;
const search = async (q, a) => (await J(await get(`/api/courses/search?q=${encodeURIComponent(q)}`, a))).courses || [];
const CAT = async () => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return ns.get(ns.idFromName("global")); };
const cat = async (path, body) => (await (await CAT()).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();

// ---- 1. current release writes the data ----
const tc = await J(await post("/api/org/test-club", OWN, {})); const sid = tc.course.id;
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const mkCourse = async (name, lat) => (await cat("upsert", { name, where: "Rollback, WI", lat, lng: -88.5, holes, tees: [{ name: "White", holes }], source: "admin" })).id;
const keepId = await mkCourse("Rollback Keep Golf Club", 44.10), arcId = await mkCourse("Rollback Archived Golf Club", 44.30);
ok(sid && keepId && arcId && (await J(await post("/api/admin/courses/archive", null, { id: arcId, reason: "duplicate record" }, { "x-admin-key": "K" }))).ok, "setup: test course created, one real course archived");
const vmap = { available: true, holes: holes.map((h, i) => ({ ref: h.num, par: 4, tee: [44.1 + i * 0.004, -88.5], greenC: [44.1031 + i * 0.004, -88.5], line: [[44.1 + i * 0.004, -88.5], [44.1031 + i * 0.004, -88.5]] })), counts: { found: 18, greens: 18, bunkers: 0, water: 0 } };
await cat("savemap", { coordkey: `cid:${keepId}`, name: "admin", map: vmap, force: true, provenance: "admin", verified: true });
{ const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); await ns.get(ns.idFromName("global")).fetch("https://do/__noop").catch(() => {}); }
const snap = { code: "RBACK1", me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "To delete", courseName: "Rollback Keep Golf Club", course: holes, players: [{ id: "p1", name: "G", hcp: 10 }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, 5])) }, source: "casual" };
await put("/api/account/round", GOLF, snap);
const dr = await J(await del("/api/account/round", GOLF, { code: "RBACK1" }));
const gm0 = await cat(`getmap?key=${encodeURIComponent("cid:" + keepId)}`);
ok((await search("GS2 Test", OWN)).some((c) => c.id === sid) && !(await search("Rollback Archived", GOLF)).length && (await search("Rollback Keep", GOLF)).some((c) => c.id === keepId) && dr.s === 200 && gm0.found, `setup: current release behaves as designed (delete ${dr.s}, verified map found ${gm0.found} verified ${gm0.verified})`);

// P12R3 — data written by the mapping workflow: a map published from a draft that carries the optional fields this
// build added (point / line marks, a tee-set point), its revision history, and a second, UNPUBLISHED draft.
const AK = { "x-admin-key": "K" };
const wfId = await mkCourse("Rollback Workflow Golf Club", 44.50);
const r4 = (x) => Number(x.toFixed(4));
const wfHoles = holes.map((h, i) => ({ ref: h.num, o: null, tee: [r4(44.5 + i * 0.004), -88.5], greenC: [r4(44.5031 + i * 0.004), -88.5], line: [[r4(44.5 + i * 0.004), -88.5], [r4(44.5031 + i * 0.004), -88.5]], ...(i === 6 ? { marks: [{ kind: "bunker", pts: [[44.5270, -88.4998]] }, { kind: "water", pts: [[44.5260, -88.5003], [44.5265, -88.5004]] }], teePts: { White: [44.5241, -88.5] } } : {}) }));
const wd = await J(await post("/api/admin/courses/mapdraft", null, { id: wfId, op: "save", baseVersion: 0, holes: wfHoles }, AK));
const wp = await J(await post("/api/admin/courses/mappublish", null, { id: wfId, baseVersion: 0, reason: "hand-mapped for the rollback test" }, AK));
const wfDraft2 = wfHoles.map((h) => ({ ...h, o: h.ref })); wfDraft2[6] = { ...wfDraft2[6], greenC: [44.5275, -88.5] };
const wd2 = await J(await post("/api/admin/courses/mapdraft", null, { id: wfId, op: "save", baseVersion: 1, holes: wfDraft2 }, AK));
const wg0 = await cat(`getmap?key=${encodeURIComponent("cid:" + wfId)}`);
ok(wd.ok && wp.ok && wp.version === 1 && wd2.ok && wg0.found && wg0.map.holes[6].marks.length === 2 && wg0.map.holes[6].teeSets.White && JSON.stringify(wg0.map.holes[6].greenC) === JSON.stringify(wfHoles[6].greenC), "setup: a workflow-published map with marks and a tee-set point, plus an unpublished draft");

// ---- 2. ROLL BACK: the Package 11 worker on the same storage ----
await mf.dispose(); mf = mk(OLD, { PLATFORM_OWNERS: OWN.id }); await mf.ready;
for (const [who, a] of [["signed-out", null], ["an ordinary golfer", GOLF], ["the owner", OWN]]) {
  const s1 = await search("GS2 Test", a), s2 = await search("Test Golf", a), s3 = await search("Rollback Archived", a);
  ok(!s1.some((c) => c.id === sid) && !s2.some((c) => c.id === sid) && !/GS2 Test/i.test(JSON.stringify(s1) + JSON.stringify(s2)), `P11: the test course is in no search result for ${who}`);
  ok(!s3.some((c) => c.id === arcId), `P11: the archived course is in no search result for ${who}`);
}
{ const near = await J(await get(`/api/courses/near?lat=43.2204&lng=-89.7012`, GOLF)), nearby = await J(await get(`/api/courses/nearby?lat=43.2204&lng=-89.7012`, GOLF));
  ok(!JSON.stringify(near).includes(sid) && !JSON.stringify(nearby).includes(sid), "P11: the test course is not in Nearby at its own location");
  const n2 = await J(await get(`/api/courses/nearby?lat=44.30&lng=-88.5`, GOLF)); ok(!JSON.stringify(n2).includes(arcId), "P11: the archived course is not in Nearby");
  const d1 = await J(await get(`/api/courses/${sid}`, GOLF)), d2 = await J(await get(`/api/courses/${arcId}`, GOLF)), d3 = await J(await get(`/api/courses/${keepId}`, GOLF));
  ok(d1.s === 404 && d2.s === 404, `P11: neither can be opened by its id (${d1.s} / ${d2.s})`);
  ok(d3.s === 200 && d3.name === "Rollback Keep Golf Club", `P11: an ordinary course still opens (${d3.s})`); }
ok((await search("Rollback Keep", GOLF)).some((c) => c.id === keepId), "P11: ordinary courses are still found");
{ const again = await J(await put("/api/account/round", GOLF, { ...snap, savedAt: Date.now() + 5000 })); const me = await J(await get("/api/account/me", GOLF));
  ok(again.ok === false && again.error === "deleted" && !(me.rounds || []).some((r) => r.code === "RBACK1"), `P11: the deleted round cannot be uploaded again (${again.error})`); }
{ const hm = await J(await get(`/api/holemap?lat=44.10&lng=-88.5&holes=18&cid=${keepId}&course=${encodeURIComponent("Rollback Keep Golf Club")}`, GOLF));
  const gm = await cat(`getmap?key=${encodeURIComponent("cid:" + keepId)}`);
  ok(hm.available && hm.holes.length === 18 && gm.found && !!gm.verified === !!gm0.verified && JSON.stringify(gm.map.holes[6].tee) === JSON.stringify(vmap.holes[6].tee), "P11: the saved (verified) hole map is still served for its course and is unchanged"); }

{ const hm = await J(await get(`/api/holemap?lat=44.50&lng=-88.5&holes=18&cid=${wfId}&course=${encodeURIComponent("Rollback Workflow Golf Club")}`, GOLF));
  const h7 = (hm.holes || []).find((h) => h.ref === 7);
  ok(hm.available && hm.holes.length === 18 && h7 && JSON.stringify(h7.greenC) === JSON.stringify(wfHoles[6].greenC) && JSON.stringify(h7.tee) === JSON.stringify(wfHoles[6].tee), "P11: a map published by the mapping workflow (with fields P11 does not know) is served whole, and the unpublished draft is not"); }

// ---- 3. ROLL FORWARD: the current worker again ----
await mf.dispose(); mf = mk(NEW, { PLATFORM_OWNERS: OWN.id }); await mf.ready;
ok((await search("GS2 Test", OWN)).some((c) => c.id === sid) && !(await search("GS2 Test", GOLF)).some((c) => c.id === sid), "forward: the test course is back for its testers only");
ok((await J(await get(`/api/courses/${sid}`, OWN))).s === 200 && (await J(await get(`/api/courses/${sid}`, GOLF))).s === 404, "forward: and opens by id for testers only");
{ const list = await J(await get("/api/admin/courses/list", null, undefined, { "x-admin-key": "K" })); const a = (list.courses || []).find((c) => c.id === arcId);
  ok(a && a.archived && !(await search("Rollback Archived", GOLF)).length, "forward: the archived course is still archived (and listed for the administrator)");
  ok((await J(await post("/api/admin/courses/archive", null, { id: arcId, restore: true, reason: "restored after review" }, { "x-admin-key": "K" }))).ok && (await search("Rollback Archived", GOLF)).some((c) => c.id === arcId), "forward: and can be restored to search"); }
{ const me = await J(await get("/api/account/me", GOLF)); ok((me.tombs || []).includes("RBACK1") && (me.deleted || []).some((r) => r.code === "RBACK1"), "forward: the deleted round is still deleted and still restorable"); }
{ const v = await J(await get(`/api/admin/courses/mapview?id=${wfId}`, null, undefined, AK)), rv = await J(await get(`/api/admin/courses/maprevs?id=${wfId}`, null, undefined, AK));
  ok(v.saved && v.saved.version === 1 && v.saved.map.holes[6].marks.length === 2 && v.draft && !v.draft.stale && JSON.stringify(v.draft.holes[6].greenC) === JSON.stringify([44.5275, -88.5]) && rv.revisions.length === 1, "forward: the published map, its optional fields, the draft and the revision history all survived the rollback"); }
await mf.dispose();
console.log(`P12R rollback safety: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
