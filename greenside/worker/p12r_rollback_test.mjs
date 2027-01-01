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
if (!existsSync(OLD)) { console.log(`SKIPPED: the Package 11 worker could not be built here (commit ${P11.slice(0, 7)} ${(() => { try { execSync(`git cat-file -e ${P11}^{commit}`, { stdio: "ignore" }); return "is in this checkout, so the build itself failed"; } catch { return "is not in this checkout"; } })()}), so the rollback path was not exercised.`); console.log("P12R rollback safety: 0 passed, 0 failed (skipped)"); process.exit(0); }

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
const wp = await J(await post("/api/admin/courses/mappublish", null, { id: wfId, baseVersion: 0, reason: "hand-mapped for the rollback test", geoOverride: "synthetic fixture: 18 holes in one straight 7.5 km line from the course's location" /* the far-from-course rule: the last holes lie over 5 km out */ }, AK));
const wfDraft2 = wfHoles.map((h) => ({ ...h, o: h.ref })); wfDraft2[6] = { ...wfDraft2[6], greenC: [44.5275, -88.5] };
const wd2 = await J(await post("/api/admin/courses/mapdraft", null, { id: wfId, op: "save", baseVersion: 1, holes: wfDraft2 }, AK));
const wg0 = await cat(`getmap?key=${encodeURIComponent("cid:" + wfId)}`);
ok(wd.ok && wp.ok && wp.version === 1 && wd2.ok && wg0.found && wg0.map.holes[6].marks.length === 2 && wg0.map.holes[6].teeSets.White && JSON.stringify(wg0.map.holes[6].greenC) === JSON.stringify(wfHoles[6].greenC), "setup: a workflow-published map with marks and a tee-set point, plus an unpublished draft");

// P12R3 (review) — the other kinds of record round 3 writes, so the rollback is proven over them too: a card/map
// conflict on a verified map and its recorded resolution (with its validation stamp), a golfer's queued pin bound to
// what it was made against, a nine-to-loop assignment, Mapping Center tasks (one assigned), and an administrator
// account granted with account administration on.
const DATA = await acct("Data admin");
const cfId = await mkCourse("Rollback Conflict Golf Club", 44.70);
const cfMap = { available: true, holes: holes.map((h, i) => { const y = i === 4 ? 120 : 380, la = 44.7 + i * 0.006; return { ref: h.num, par: 4, tee: [la, -88.5], greenC: [la + (y * 0.9144) / 111320, -88.5], line: [[la, -88.5], [la + (y * 0.9144) / 111320, -88.5]] }; }), counts: { found: 18, greens: 18, bunkers: 0, water: 0 } };
await cat("savemap", { coordkey: `cid:${cfId}`, name: "admin", map: cfMap, force: true, provenance: "admin", verified: true });
const cfQ = `/api/holemap?lat=44.70&lng=-88.5&holes=18&hv=1&cid=${cfId}&course=${encodeURIComponent("Rollback Conflict Golf Club")}`;
const cf0 = await J(await get(cfQ, GOLF)); const cfView = await J(await get(`/api/admin/courses/mapview?id=${cfId}`, null, undefined, AK));
const cfRes = await J(await post("/api/admin/courses/mapresolve", null, { id: cfId, holes: [5], reason: "hole 5 is a temporary short hole this season", evidence: "club notice, December 2026 (test)", cardRev: cfView.integrity.cardRev, geoSig: cfView.integrity.geoSig }, AK));
const cf1 = await J(await get(cfQ, GOLF));
const pinGreen = [cfMap.holes[1].greenC[0] + 0.0002, -88.5];
const pinPost = await J(await post("/api/savehole", GOLF, { lat: 44.70, lng: -88.5, holeNum: 2, par: 4, courseName: "Rollback Conflict Golf Club", mapCourse: "Rollback Conflict Golf Club", holes: 18, courseId: cfId, green: { lat: pinGreen[0], lng: pinGreen[1], src: "tap" }, seen: { cardRev: cf1.validation.cardRev, geoSig: cf1.validation.geoSig } }));
const sug0 = ((await J(await get(`/api/admin/courses/suggestions?cid=${cfId}`, null, undefined, AK))).suggestions || [])[0];
await cat("looplink", { id: keepId, nine: "", loop: "loop1", label: "loop 1", start: [44.1, -88.5], reason: "rollback test: a stored assignment", by: "test" });
const links0 = (await cat(`looplinks?id=${keepId}`)).links || [];
await cat("mc", { op: "report", report: { cid: wfId, layout: null, src: "system", basis: { map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs: [1] }, issues: [{ code: "green-missing", hole: 4, severity: "review", detail: "no green drawn (rollback test)" }] } });
const mcTasks = async () => ((await J(await get("/api/admin/courses/mapcenter", null, undefined, AK))).courses || []).flatMap((c) => c.layouts.flatMap((l) => l.holes.flatMap((h) => h.tasks.map((t) => ({ ...t, cid: c.cid })))));
const t0 = await mcTasks(); const gmT = t0.find((t) => t.code === "green-missing" && t.cid === wfId);
const started = gmT ? await J(await post("/api/admin/courses/mapcenter/task", null, { id: gmT.id, action: "start" }, AK)) : {};
await mf.dispose(); mf = mk(NEW, { PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on" }); await mf.ready;
const admTok = (await J(await post("/api/admin/session", OWN, {}))).token;
const grant = await J(await post("/api/admin/administrators", null, { action: "grant", accountId: DATA.id, role: "data-admin", reason: "course data contractor (rollback test)" }, { "x-admin-key": admTok }));
const admins0 = ((await J(await get("/api/admin/administrators", null, undefined, { "x-admin-key": admTok }))).admins || []).filter((a) => a.active).map((a) => `${a.account}:${a.role}`).sort();
await mf.dispose(); mf = mk(NEW, { PLATFORM_OWNERS: OWN.id }); await mf.ready;
const t1 = await mcTasks(); const kinds0 = t1.map((t) => `${t.cid}|${t.code}|${t.hole}|${t.status}`).sort();
const revsCf0 = ((await J(await get(`/api/admin/courses/maprevs?id=${cfId}`, null, undefined, AK))).revisions || []).map((r) => `${r.version}:${r.op}`);
ok(JSON.stringify(cf0.holdHoles) === "[5]" && cfRes.ok && !cf1.holdHoles && JSON.stringify(cf1.conflict) === "[5]" && cf1.validation.stamp === "current" && pinPost.ok && pinPost.pending === true && sug0 && sug0.hole === 2 && sug0.stale === false && sug0.bound.cardRev && sug0.bound.geoSig,
  `setup: a verified map whose hole 5 was held, resolved by an administrator (stamp ${cf1.validation?.stamp}), and a golfer's pin queued against that state`);
ok(links0.length === 1 && gmT && started.ok && t1.some((t) => t.code === "pin-suggestion" && t.cid === cfId) && t1.some((t) => t.code === "green-missing" && t.status === "in-progress") && grant.ok && admins0.some((a) => a === `${DATA.id}:data-admin`),
  `setup: a loop assignment, Mapping Center tasks (${kinds0.length}: one in progress, one waiting pin) and a granted administrator account (${admins0.length} on record)`);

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

// P12R3 (review) — Package 11 over the round-3 records. It knows none of them: it serves the stored geometry as it
// always did (its own behaviour: no holds), its administrator key still works, and nothing it does not know is touched.
{ const hm = await J(await get(cfQ.replace("&hv=1", ""), GOLF)); const lst = await J(await get("/api/admin/courses/audit", null, undefined, AK)), noKey = await J(await get("/api/admin/courses/audit", GOLF));
  ok(hm.available && hm.holes.length === 18 && JSON.stringify(hm.holes.find((h) => h.ref === 5).greenC) === JSON.stringify(cfMap.holes[4].greenC) && JSON.stringify(hm.holes.find((h) => h.ref === 2).greenC) === JSON.stringify(cfMap.holes[1].greenC), "P11: the resolved-conflict map is served whole and the golfer's QUEUED pin is not in it");
  ok(lst.s === 200 && noKey.s === 401, `P11: the administrator key still opens the administrator routes, and only the key does (${lst.s} / ${noKey.s})`);
  // a WRITE during the rollback window: Package 11 merges a golfer's pin straight into the verified map (its behaviour)
  const w = await J(await post("/api/savehole", GOLF, { lat: 44.70, lng: -88.5, holeNum: 2, par: 4, courseName: "Rollback Conflict Golf Club", mapCourse: "Rollback Conflict Golf Club", holes: 18, courseId: cfId, green: { lat: cfMap.holes[1].greenC[0] - 0.0002, lng: -88.5, src: "tap" } }));
  const g = await cat(`getmap?key=${encodeURIComponent("cid:" + cfId)}`);
  ok(w.ok && g.found && Math.abs(g.map.holes[1].greenC[0] - (cfMap.holes[1].greenC[0] - 0.0002)) < 1e-6, "P11: (setup for the roll-forward) a golfer's pin written during the rollback window changes the stored verified map"); }

// ---- 3. ROLL FORWARD: the current worker again ----
await mf.dispose(); mf = mk(NEW, { PLATFORM_OWNERS: OWN.id }); await mf.ready;
{ // the round-3 records are all still there
  const t2 = await mcTasks(); const kinds1 = t2.map((t) => `${t.cid}|${t.code}|${t.hole}|${t.status}`).sort();
  ok(kinds0.every((k) => kinds1.includes(k)) && t2.some((t) => t.code === "green-missing" && t.status === "in-progress" && t.cid === wfId), `forward: every Mapping Center task survived with its state (${kinds0.length} before, ${kinds1.length} after)`);
  const sg = ((await J(await get(`/api/admin/courses/suggestions?cid=${cfId}`, null, undefined, AK))).suggestions || []).find((x) => x.id === sug0.id);
  ok(sg && sg.hole === 2 && sg.bound.cardRev === sug0.bound.cardRev && sg.bound.geoSig === sug0.bound.geoSig, "forward: the golfer's queued pin is still waiting, still bound to what it was made against");
  ok(sg && sg.stale === true && sg.staleWhy.length > 0, `forward: and because the map changed under it during the rollback it now needs a fresh look (${JSON.stringify(sg && sg.staleWhy)})`);
  ok(JSON.stringify(((await cat(`looplinks?id=${keepId}`)).links || []).map((l) => [l.nine, l.loop, l.start])) === JSON.stringify(links0.map((l) => [l.nine, l.loop, l.start])), "forward: the loop assignment is unchanged");
  const revs = ((await J(await get(`/api/admin/courses/maprevs?id=${cfId}`, null, undefined, AK))).revisions || []).map((r) => `${r.version}:${r.op}`);
  ok(revsCf0.every((r) => revs.includes(r)), `forward: the map's revision history is intact (${revs.join(", ")})`);
  // the write made during the rollback window: the resolution was bound to the geometry it reviewed, so it no longer
  // applies; the contradicted hole is held again (fail closed) until an administrator reviews the map as it now is
  const hm = await J(await get(cfQ, GOLF)), plain = await J(await get(cfQ.replace("&hv=1", ""), GOLF)); const v = await J(await get(`/api/admin/courses/mapview?id=${cfId}`, null, undefined, AK));
  ok(JSON.stringify(hm.holdHoles) === "[5]" && JSON.stringify(hm.conflict) === "[5]" && hm.validation.stamp !== "current" && plain.holes.find((h) => h.ref === 5).held === true && plain.holes.find((h) => h.ref === 5).greenC == null,
    `forward: the earlier resolution does not cover the map Package 11 changed: hole 5 is held again, for old clients too (stamp ${hm.validation?.stamp})`);
  ok(v.saved.version > 1 && JSON.stringify(v.integrity.hold) === "[5]" && v.integrity.resolved.length === 0 && v.issues.some((i) => i.code === "verified-conflict" && i.hole === 5 && i.severity === "block"), `forward: the administrator is shown the conflict again, to review against the map as it now is (${v.issues.map((i) => i.code).join(", ")})`);
  const res2 = await J(await post("/api/admin/courses/mapresolve", null, { id: cfId, holes: [5], reason: "reviewed again after the rollback", evidence: "club notice, December 2026 (test)", cardRev: v.integrity.cardRev, geoSig: v.integrity.geoSig }, AK));
  const hm2 = await J(await get(cfQ, GOLF)); ok(res2.ok && !hm2.holdHoles, "forward: a fresh review of the current map releases the hole again"); }
{ await mf.dispose(); mf = mk(NEW, { PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on" }); await mf.ready;
  const dTok = (await J(await post("/api/admin/session", DATA, {}))).token, oTok = (await J(await post("/api/admin/session", OWN, {}))).token;
  const admins1 = ((await J(await get("/api/admin/administrators", null, undefined, { "x-admin-key": oTok }))).admins || []).filter((a) => a.active).map((a) => `${a.account}:${a.role}`).sort();
  ok(JSON.stringify(admins1) === JSON.stringify(admins0) && dTok && (await J(await get("/api/admin/courses/list", null, undefined, { "x-admin-key": dTok }))).s === 200 && (await J(await get("/api/admin/administrators", null, undefined, { "x-admin-key": dTok }))).s === 403, "forward: the granted administrator account is still on record with its role, and signs in with it");
  await mf.dispose(); mf = mk(NEW, { PLATFORM_OWNERS: OWN.id }); await mf.ready; }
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
