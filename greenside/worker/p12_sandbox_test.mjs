// P12 §4 — the searchable GS2 Test Golf Club: a synthetic 18-hole course in the existing sandbox organization.
//   A. provisioning: platform owner only; display name "GS2 Test Golf Club"; internal org id unchanged
//   B. the course: 18 holes, par 72, three tees, a full hole map whose centerlines agree with the scorecard
//   C. who can find it: platform owner + sandbox-club staff (server-decided); nobody else, in search or nearby
//   D. server-side isolation: an everyday round on it is a TEST round (the client cannot choose); its saved record
//      goes to the sandbox namespace; a production competition on it is refused
//   E. reset: platform owner only, reason required, audited, restores the canonical map
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs && node worker/p12_sandbox_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
const A = await import(process.cwd() + "/assoc_bundle.mjs");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "p12sandbox-"));
const mk = (extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "K", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const put = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "PUT", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const OWN = await acct("Owner"), GOLF = await acct("Golfer");
await mf.dispose();
mf = mk({ PLATFORM_OWNERS: OWN.id }); await mf.ready;
const search = async (q, a) => (await J(await get(`/api/courses/search?q=${encodeURIComponent(q)}`, a))).courses || [];

// ---- A. provisioning ----
ok((await search("GS2 Test", GOLF)).every((c) => !c.sandbox), "A: before provisioning, an ordinary golfer's search has no test course");
ok((await J(await post("/api/org/test-club", GOLF, {}))).s === 403, "A: an ordinary golfer cannot provision the test club");
const tc = await J(await post("/api/org/test-club", OWN, {}));
ok(tc.ok && tc.orgId === "gss-test-club" && tc.name === "GS2 Test Golf Club" && tc.course && tc.course.id, `A: the platform owner provisions it; display name GS2, internal id unchanged (${tc.name} / ${tc.orgId})`);
const cid = tc.course?.id;
const tc2 = await J(await post("/api/org/test-club", OWN, {}));
ok(tc2.ok && tc2.created === false && tc2.course.id === cid, "A: provisioning again is idempotent (same club, same course)");
const meOwn = await J(await get("/api/account/me", OWN));
ok((meOwn.orgs || []).some((o) => o.orgId === "gss-test-club" && o.name === "GS2 Test Golf Club"), "A: the owner's club list shows the GS2 name");
const view = await J(await get("/api/org/gss-test-club/get", OWN));
ok(view.org && view.org.name === "GS2 Test Golf Club" && view.org.env === "test", `A: Course Management opens it as a sandbox club (${view.org?.name} / ${view.org?.env})`);

// ---- B. the course ----
const course = await J(await get(`/api/courses/${cid}`, OWN));
const holes = course.holes || course.course?.holes || [];
ok(holes.length === 18 && holes.reduce((s, h) => s + h.par, 0) === 72 && new Set(holes.map((h) => h.si)).size === 18, `B: 18 holes, par 72, stroke indexes 1-18 once each (${holes.length} / ${holes.reduce((s, h) => s + h.par, 0)})`);
const tees = course.tees || course.course?.tees || [];
ok(tees.length === 3 && tees.map((t) => t.name).join() === "Blue,White,Red" && tees.every((t) => t.holes.length === 18 && t.rating && t.slope), `B: three complete tees with rating and slope (${tees.map((t) => t.name).join()})`);
const hm = await J(await post("/api/holemap", OWN, { lat: tc.course.lat, lng: tc.course.lng, holes: 18, course: "GS2 Test Golf Club", courseId: cid }));
ok(hm.available && hm.holes.length === 18 && hm.guidance !== "withheld" && hm.trusted === true, `B: the hole map is served complete and trusted, with no outside map provider (${hm.holes?.length}, ${hm.guidance || "ok"})`);
const white = tees.find((t) => t.name === "White")?.holes || [];
const worst = Math.max(...(hm.holes || []).map((h) => { const m = A.measureHole(h); return Math.abs((m.lineYds ?? 0) - white[h.ref - 1].yards); }));
ok(worst <= 3, `B: every mapped centerline measures within 3 yards of its White-tee card yardage (worst ${worst})`);
const dog = (hm.holes || []).filter((h) => { const m = A.measureHole(h); return m.lineYds - m.straightYds >= 5; }).length;
ok(dog >= 10 && (hm.holes || []).filter((h) => h.par === 3).every((h) => h.line.length === 2), `B: par 4s and 5s are real doglegs (centerline longer than the straight line on ${dog} holes); par 3s are straight`);
const rep = A.assocReport(hm.holes, white.map((h) => ({ num: h.num, par: h.par, yards: [h.yards] })));
ok(rep.status === "ok" && !rep.suggestion, `B: the association engine finds every hole matches its own card row (${rep.status})`);

// ---- C. who can find it ----
const own = await search("GS2 Test", OWN);
ok(own[0] && own[0].id === cid && own[0].sandbox === true && own[0].name === "GS2 Test Golf Club", "C: the platform owner's search returns it first, labeled as the test course");
ok((await search("test golf", OWN)).some((c) => c.id === cid), "C: found by part of its name too");
ok(!(await search("GS2 Test", GOLF)).some((c) => c.id === cid || c.sandbox), "C: an ordinary signed-in golfer never sees it");
ok(!(await search("GS2 Test", null)).some((c) => c.id === cid || c.sandbox), "C: a signed-out visitor never sees it");
ok(!(await search("GS2 Test", { id: OWN.id, secret: "wrong" })).some((c) => c.id === cid), "C: the owner's id with a wrong secret gets nothing (the server authenticates the account)");
const near = await J(await get(`/api/courses/nearby?lat=${tc.course.lat}&lng=${tc.course.lng}`, GOLF));
ok(!JSON.stringify(near).includes(cid), "C: it is not in Nearby courses either");
const inv = await J(await post("/api/org/gss-test-club/invite", OWN, { role: "manager" }));
const STAFF = await acct("Staff"); await post("/api/org/gss-test-club/accept", STAFF, { code: inv.code });
ok((await search("GS2 Test", STAFF)).some((c) => c.id === cid), "C: staff of the test club can find it");

// ---- D. isolation ----
const cfg = (extra = {}) => ({ name: "Sandbox round", courseName: "GS2 Test Golf Club", courseId: cid, lat: tc.course.lat, lng: tc.course.lng, players: [{ id: "p1", name: "Golfer", hcp: 10 }, { id: "p2", name: "Friend", hcp: 18 }], course: white, env: "prod", ...extra });
// P12R §3 — the original gap: an ordinary golfer who KNOWS the course id could read its card and start a round on it.
const denied = await J(await post("/api/round", GOLF, cfg()));
ok(denied.s === 403 && denied.error === "sandbox-auth" && !denied.code, `D: an ordinary golfer cannot start a round on the test course by its id (${denied.s} ${denied.error})`);
ok((await J(await post("/api/round", null, cfg()))).s === 403, "D: nor can a signed-out request");
ok((await J(await post("/api/round", { id: OWN.id, secret: "wrong" }, cfg()))).s === 403, "D: nor the owner's id with a wrong secret");
ok((await J(await post("/api/round", GOLF, { ...cfg(), courseId: undefined }))).s === 403, "D: nor by its name and location without the id (fail closed on look-alikes)");
ok((await J(await get(`/api/courses/${cid}`, GOLF))).s === 404 && (await J(await get(`/api/courses/${cid}`, null))).s === 404, "D: direct course lookup by id answers not-found to everyone else");
{ const mine = await J(await get(`/api/courses/${cid}`, STAFF)); ok(mine.s === 200 && mine.name === "GS2 Test Golf Club" && (mine.holes || []).length === 18, `D: staff can open the test course's card directly (${mine.s})`); }
{ const q = `/api/holemap?lat=${tc.course.lat}&lng=${tc.course.lng}&holes=18&cid=${cid}&course=${encodeURIComponent("GS2 Test Golf Club")}`;
  const g1 = await J(await get(q, GOLF)), g2 = await J(await get(q, STAFF));
  ok(g1.available === false && g2.available === true && (g2.holes || []).length === 18, `D: the test course's hole map is served to testers only (golfer ${g1.available}, staff ${g2.available})`);
  const p1 = await J(await post("/api/holemap", GOLF, { lat: tc.course.lat, lng: tc.course.lng, holes: 18, courseId: cid, course: "GS2 Test Golf Club", card: [] }));
  ok(p1.available === false, "D: and the POST form of the hole map is refused the same way"); }
const R = await J(await post("/api/round", STAFF, cfg()));
ok(R.code && R.env === "test" && typeof R.sbx === "string" && R.sbx.length >= 32, `D: a tester's everyday round on the test course is created as a TEST round by the server (client asked for prod) (${R.env})`);
ok((await J(await get(`/api/round/${R.code}`, GOLF))).s === 403 && (await J(await get(`/api/round/${R.code}`, STAFF))).s === 403, "D: the round answers 403 to any read without a pass (an account alone is not a pass; a leaked code is not access)");
ok((await J(await get(`/api/round/${R.code}?sbx=${"0".repeat(32)}`, GOLF))).s === 403, "D: a made-up pass is refused");
{ const up = await mf.dispatchFetch(`${base}/api/round/${R.code}/connect?caps=delta`, { headers: { Upgrade: "websocket" } }); ok(up.status === 403 && !up.webSocket, `D: a socket without a pass is refused (${up.status})`);
  // P12R3 — the pass alone no longer opens a socket: it takes the single-use connect ticket minted for the account.
  const up1 = await mf.dispatchFetch(`${base}/api/round/${R.code}/connect?caps=delta&sbx=${R.sbx}`, { headers: { Upgrade: "websocket" } }); ok(up1.status === 403 && !up1.webSocket, `D: the pass by itself does not open a socket (${up1.status})`);
  const up2 = await mf.dispatchFetch(`${base}/api/round/${R.code}/connect?caps=delta&sbt=${R.sbt}`, { headers: { Upgrade: "websocket" } }); ok(up2.status === 101 && !!up2.webSocket, `D: with the account's connect ticket the socket opens (${up2.status})`); try { up2.webSocket.accept(); up2.webSocket.close(); } catch { /* */ } }
const st = await J(await get(`/api/round/${R.code}?sbx=${R.sbx}`, STAFF));
ok((st.env || st.state?.env) === "test", "D: the round itself carries env=test");
ok((await J(await post(`/api/round/${R.code}/sandbox-pass`, GOLF, {}))).s === 403 && (await J(await post(`/api/round/${R.code}/sandbox-pass`, null, {}))).s === 403, "D: an ordinary golfer cannot get a pass to join it");
{ const m2 = await J(await post(`/api/round/${R.code}/sandbox-pass`, OWN, {})); ok(m2.ok && m2.pass && m2.pass !== R.sbx && (await J(await get(`/api/round/${R.code}?sbx=${m2.pass}`, OWN))).s === 200 && (await J(await get(`/api/round/${R.code}?sbx=${m2.pass}`, null))).s === 403, "D: another tester (the owner) gets their own pass and can join; the pass without the account does nothing"); }
for (const [label, f] of [["skins", { formats: { skins: true } }], ["match play", { formats: { match: true } }], ["stableford", { formats: { stableford: true } }], ["scramble", { teamMode: "scramble" }], ["best ball", { teamMode: "bestball" }]]) {
  const r = await J(await post("/api/round", STAFF, cfg(f))); ok(r.code && r.env === "test", `D: ${label} on the test course is a test round`);
}
const snap = { code: R.code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "Sandbox round", courseName: "GS2 Test Golf Club", course: white, players: cfg().players, scores: { p1: Object.fromEntries(white.map((h) => [h.num, h.par])) }, env: "prod", source: "casual" };
const pr = await J(await put("/api/account/round", STAFF, snap));
const meG = await J(await get("/api/account/me", STAFF));
ok(pr.ok !== false && !(meG.rounds || []).some((r) => r.code === R.code) && (meG.testRounds || []).some((r) => r.code === R.code && r.env === "test"), "D: its saved record is kept apart from real history (stats and handicap never read it), whatever the client claims");
const real = await J(await post("/api/round", GOLF, { ...cfg(), courseId: undefined, courseName: "Somewhere Real", lat: 44.5, lng: -88.1, sbxRound: true }));
{ const rg = await J(await get(`/api/round/${real.code}`, null)); ok(real.code && real.env !== "test" && !real.sbx && rg.s !== 403 && rg.env === "prod", `D: a round anywhere else is an ordinary round (a client-sent sandbox flag does nothing) (${JSON.stringify(real).slice(0, 80)} ${rg.s} ${rg.env})`); }
// the sandbox dashboard's activity
{ const actG = await J(await get("/api/org/test-club/activity", GOLF)); const act = await J(await get("/api/org/test-club/activity", STAFF));
  ok(actG.s === 403 && act.ok && act.rounds.some((r) => r.code === R.code && r.players.length === 2) && !act.rounds.some((r) => r.code === real.code), `D: the test club's activity lists the test rounds (and no real round) for testers only (${act.rounds?.length})`); }
// revoked staff lose everything at once (search, card, new rounds, new passes)
{ const TEMP = await acct("Temp"); const inv2 = await J(await post("/api/org/gss-test-club/invite", OWN, { role: "manager" })); await post("/api/org/gss-test-club/accept", TEMP, { code: inv2.code });
  const before = (await J(await post(`/api/round/${R.code}/sandbox-pass`, TEMP, {}))).ok === true;
  const rv = await J(await post("/api/org/gss-test-club/revoke", OWN, { accountId: TEMP.id }));
  const after = await J(await post(`/api/round/${R.code}/sandbox-pass`, TEMP, {}));
  ok(before && after.s === 403 && (await J(await post("/api/round", TEMP, cfg()))).s === 403 && (await J(await get(`/api/courses/${cid}`, TEMP))).s === 404 && !(await search("GS2 Test", TEMP)).some((c) => c.id === cid), `D: revoked staff are refused a pass, a round, the card and the search result (revoke ${rv.s || 200}, pass ${after.s})`); }
const comp = await J(await post("/api/round", GOLF, cfg({ outing: true })));
ok(comp.s === 422 && comp.error === "sandbox-course", `D: a production outing on the test course is refused (${comp.s} ${comp.error})`);

// ---- E. reset ----
const adm = (p, b) => mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "x-admin-key": "K", "content-type": "application/json", "cf-connecting-ip": fip() }, body: b ? JSON.stringify(b) : undefined }).then(J);
const mv = await adm(`/api/admin/courses/mapview?id=${cid}`);
const h1 = mv.saved.map.holes.find((h) => h.ref === 1);
const ed = await adm("/api/admin/courses/mapedit", { id: cid, baseVersion: mv.saved.version, reason: "testing the editor", evidence: "sandbox exercise only", edits: [{ ref: 1, greenC: [h1.greenC[0] + 0.004, h1.greenC[1]] }] });
ok(ed.ok, "E: the test course's map can be edited in the admin workspace (that is what it is for)");
ok((await J(await post("/api/org/test-club/course-reset", GOLF, { reason: "x y z" }))).s === 403, "E: an ordinary golfer cannot reset it");
ok((await J(await post("/api/org/test-club/course-reset", STAFF, { reason: "x y z" }))).s === 403, "E: test-club staff cannot reset it (platform owner only)");
ok((await J(await post("/api/org/test-club/course-reset", OWN, {}))).s === 200, "E: the owner's reset asks for no written reason (P13)");
const rs = await J(await post("/api/org/test-club/course-reset", OWN, { reason: "after editor testing" }));
const mv2 = await adm(`/api/admin/courses/mapview?id=${cid}`);
const h1b = mv2.saved.map.holes.find((h) => h.ref === 1);
ok(rs.ok && rs.course.id === cid && Math.abs(h1b.greenC[0] - h1.greenC[0]) < 1e-9 && mv2.saved.version > ed.version && mv2.saved.verified, "E: the platform owner's reset restores the original map as a new version (same course id)");
const act = await adm(`/api/admin/courses/activity?id=${cid}`);
ok((act.items || act.activity || []).some((x) => x.op === "sandbox-reset" && JSON.stringify(x).includes("after editor testing")), "E: the reset is in the audit trail with its reason and who did it");
ok((await search("GS2 Test", OWN))[0]?.id === cid && !(await search("GS2 Test", GOLF)).some((c) => c.sandbox), "E: after the reset it is still found only by those allowed");

await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`P12 sandbox club + test course: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
