// P12R3 — sandbox and account security for the GS2 Test Golf Club (hardening round 3).
//   A. account-bound access: a pass works only with the account it was minted for; a socket needs that account's
//      single-use connect ticket; credentials left by the earlier build (bearer pass, account-less socket) are dead
//   B. immediate revocation: a tester removed from the test club loses the SAME pass at once and every open socket on a
//      test round is closed (push); a round the push never reached closes the socket itself (fail-closed backstop);
//      a platform owner dropped from the allowlist loses an issued pass
//   C. alternate routes: every route that could reveal or accept test-course data, as a non-tester
//   D. outages and malformed identity answers: catalog 5xx / non-JSON / missing field / wrong type / timeout, and the
//      test club's membership answer malformed: every decision refuses
//   E. non-contamination: a test round played end to end shows in Test activity and the account's test records and
//      nowhere in production history, usage counters, the live field or a friend's view; a real round is the control
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p12r3_sandbox_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "p12r3sbx-"));
const mk = (extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "pilot", ADMIN_KEY: "K", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { const d = JSON.parse(t); return { s: r.status, _text: t, ...(d && typeof d === "object" && !Array.isArray(d) ? d : { _v: d }) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const put = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "PUT", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const adm = (p, b) => mf.dispatchFetch(`${base}${p}`, { method: b ? "POST" : "GET", headers: { "x-admin-key": "K", "content-type": "application/json", "cf-connecting-ip": fip() }, body: b ? JSON.stringify(b) : undefined }).then(J);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
const fault = (b) => post("/api/__test/sbxfault", null, b);

const OWN = await acct("Owner"), OWN2 = await acct("Second owner"), GOLF = await acct("Golfer");
await mf.dispose();
mf = mk({ PLATFORM_OWNERS: `${OWN.id},${OWN2.id}` }); await mf.ready;

const tc = await J(await post("/api/org/test-club", OWN, {}));
const cid = tc.course.id, LAT = tc.course.lat, LNG = tc.course.lng, NAME = "GS2 Test Golf Club";
const card = await J(await get(`/api/courses/${cid}`, OWN));
const white = card.tees.find((t) => t.name === "White").holes;
const join1 = async (name) => { const a = await acct(name); const inv = await J(await post("/api/org/gss-test-club/invite", OWN, { role: "manager" })); await post("/api/org/gss-test-club/accept", a, { code: inv.code }); return a; };
const STAFF = await join1("Staff"), STAFF2 = await join1("Staff two");
const MARK = "Zqxmarker";
const cfg = (extra = {}) => ({ name: "Sandbox round", courseName: NAME, courseId: cid, lat: LAT, lng: LNG, players: [{ id: "p1", name: MARK, hcp: 10 }, { id: "p2", name: "Friend", hcp: 18 }], course: white, teeName: "White", ...extra });
const mint = async (code, a) => J(await post(`/api/round/${code}/sandbox-pass`, a, {}));
const read = (code, pass_, a, viaHeader) => get(`/api/round/${code}${viaHeader || !pass_ ? "" : `?sbx=${pass_}`}`, a, viaHeader && pass_ ? { "x-sbx-pass": pass_ } : {}).then(J);
// Open a socket with a connect ticket. Returns { status, ws, inbox, closed } (closed = the close event, when it comes).
const open = async (code, q) => {
  const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect?caps=delta${q || ""}`, { headers: { Upgrade: "websocket" } });
  const o = { status: r.status, ws: r.webSocket || null, inbox: [], closed: null };
  // Like the app, every socket identifies itself as soon as it is open. (A local-runtime detail: a client that has never
  // sent a frame is told of a server-side close only after a ten-second transport timeout; the app always sends this.)
  if (o.ws) { o.ws.accept(); o.ws.send(JSON.stringify({ type: "identify", pid: "", rid: 1 })); o.ws.addEventListener("message", (e) => { try { o.inbox.push(JSON.parse(e.data)); } catch { /* */ } }); o.ws.addEventListener("close", (e) => { o.closed = { code: e.code, reason: e.reason }; }); }
  return o;
};
const gotState = (o) => o.inbox.some((m) => m.type === "state" || m.type === "snap" || m.state || m.snapshot);

// ---------------------------------------------------------------- A. account-bound access
const R = await J(await post("/api/round", STAFF, cfg()));
ok(R.code && R.env === "test" && /^[0-9a-f]{32}$/.test(R.sbx || "") && /^[0-9a-f]{32}$/.test(R.sbt || "") && R.sbx !== R.sbt, `A: creating a test round returns a pass and a separate connect ticket (${R.env})`);
ok(R.sbxExp - Date.now() <= 15 * 60_000 && R.sbxExp > Date.now(), `A: the pass lives minutes, not hours (${Math.round((R.sbxExp - Date.now()) / 60000)} min)`);
ok((await read(R.code, R.sbx, STAFF)).s === 200 && (await read(R.code, R.sbx, STAFF, true)).s === 200, "A: the pass with its own account's credentials reads the round (query or header form)");
{ const a = await read(R.code, R.sbx, null), b = await read(R.code, R.sbx, GOLF), c = await read(R.code, R.sbx, STAFF2), d = await read(R.code, R.sbx, OWN), e = await read(R.code, R.sbx, { id: STAFF.id, secret: "x".repeat(24) }), f = await read(R.code, R.sbx, { id: STAFF.id, secret: "" });
  ok(a.s === 403 && !a._text.includes(MARK), `A: the pass in a signed-out browser does nothing (${a.s})`);
  ok(b.s === 403 && !b._text.includes(MARK), `A: the pass copied to an ordinary golfer's account does nothing (${b.s})`);
  ok(c.s === 403 && d.s === 403, `A: the pass copied to ANOTHER tester's account is refused too: it belongs to one account (${c.s}/${d.s})`);
  ok(e.s === 403 && f.s === 403, `A: the right account id with a wrong or empty secret is refused (${e.s}/${f.s})`); }
ok((await read(R.code, null, STAFF)).s === 403, "A: the account's credentials without a pass do not read the round");
{ const s0 = await open(R.code, `&sbx=${R.sbx}`); ok(s0.status === 403 && !s0.ws, `A: the pass does not open a socket (${s0.status})`);
  const s1 = await open(R.code, `&sbt=${R.sbt}`); ok(s1.status === 101 && !!(await until(() => gotState(s1))), `A: the connect ticket opens the socket and the round state arrives (${s1.status})`);
  const s2 = await open(R.code, `&sbt=${R.sbt}`); ok(s2.status === 403 && !s2.ws, `A: the same ticket a second time is refused: single use (${s2.status})`);
  const s3 = await open(R.code, `&sbt=${"0".repeat(32)}`), s4 = await open(R.code, "&sbt="); ok(s3.status === 403 && s4.status === 403, "A: a made-up or empty ticket is refused");
  try { s1.ws.close(); } catch { /* */ } }
{ const m = await mint(R.code, STAFF2); ok(m.ok && m.pass !== R.sbx && (await read(R.code, m.pass, STAFF2)).s === 200 && (await read(R.code, m.pass, STAFF)).s === 403, "A: a second tester gets their own pass; it does not work for the first tester's account either"); }
{ const g = await mint(R.code, GOLF), n = await mint(R.code, null), w = await mint(R.code, { id: OWN.id, secret: "nope" }); ok(g.s === 403 && n.s === 403 && w.s === 403 && !g.pass && !g.ticket, "A: an ordinary golfer, a signed-out browser and a wrong secret get no pass and no ticket"); }
{ const m = await J(await post("/api/round", GOLF, { ...cfg(), courseId: undefined, courseName: "Somewhere Real", lat: 44.5, lng: -88.1 })); const p = await mint(m.code, OWN);
  ok(m.code && p.s === 404 && (await J(await get(`/api/round/${m.code}`, null))).s === 200, `A: an ordinary round has no passes and stays openly readable as before (${p.s})`); }
// credentials an earlier build issued: a bearer pass bound to no account, and a socket that carries no account
{ const OLD = "ab".repeat(16); const w = await J(await post(`/api/__test/sbxlegacy/${R.code}?pass=${OLD}`, null, {}));
  const r1 = await read(R.code, OLD, null), r2 = await read(R.code, OLD, STAFF), r3 = await open(R.code, `&sbx=${OLD}`);
  ok(w.ok && r1.s === 403 && r2.s === 403 && r3.status === 403, `A: a pass issued by the earlier build (bearer, six hours) is refused, even with a tester's account (${r1.s}/${r2.s}/${r3.status})`);
  const lr = await mf.dispatchFetch(`${base}/api/__test/sbxlegacy/${R.code}`, { headers: { Upgrade: "websocket" } }); const ls = { closed: null, inbox: [] };
  lr.webSocket.accept(); lr.webSocket.addEventListener("message", (e) => ls.inbox.push(e.data)); lr.webSocket.addEventListener("close", (e) => { ls.closed = { code: e.code }; });
  lr.webSocket.send(JSON.stringify({ type: "identify", pid: "p1", rid: 1 })); // its first frame: swept before it is processed
  const c = await until(() => ls.closed);
  ok(lr.status === 101 && c && c.code === 4403 && !ls.inbox.some((x) => String(x).includes(MARK)), `A: a socket left open by the earlier build (no account) is closed on the next activity and is sent nothing (${c && c.code})`); }

// ---------------------------------------------------------------- B. immediate revocation
{ const TEMP = await join1("Temp");
  const m1 = await mint(R.code, TEMP), m2 = await mint(R.code, TEMP), m3 = await mint(R.code, TEMP);
  const a = await open(R.code, `&sbt=${m1.ticket}`), b = await open(R.code, `&sbt=${m2.ticket}`);
  const R2 = await J(await post("/api/round", TEMP, cfg())); const c = await open(R2.code, `&sbt=${R2.sbt}`);
  const other = await mint(R.code, STAFF); const keep = await open(R.code, `&sbt=${other.ticket}`);
  await until(() => gotState(a) && gotState(b) && gotState(c) && gotState(keep));
  ok(a.status === 101 && b.status === 101 && c.status === 101 && (await read(R.code, m3.pass, TEMP)).s === 200, "B: before revocation the tester's pass reads the round and three sockets are open (two rounds)");
  const nA = a.inbox.length;
  const rv = await J(await post("/api/org/gss-test-club/revoke", OWN, { accountId: TEMP.id }));
  ok(rv.ok && rv.sandboxRevocation && rv.sandboxRevocation.sockets === 3 && rv.sandboxRevocation.rounds >= 2, `B: the revoke answer reports the test rounds told and the sockets closed (${JSON.stringify(rv.sandboxRevocation)})`);
  const ca = await until(() => a.closed), cb = await until(() => b.closed), cc = await until(() => c.closed);
  ok(ca && ca.code === 4403 && cb && cb.code === 4403 && cc && cc.code === 4403, `B: every open socket of the revoked tester is closed, on both rounds (${ca && ca.code}/${cb && cb.code}/${cc && cc.code})`);
  const after = await read(R.code, m3.pass, TEMP), after2 = await read(R.code, m3.pass, TEMP, true);
  ok(after.s === 403 && after2.s === 403 && !after._text.includes(MARK), `B: the SAME pass that worked a moment ago is refused (${after.s})`);
  const t3 = await open(R.code, `&sbt=${m3.ticket}`); ok(t3.status === 403 && !t3.ws, `B: a connect ticket issued before the revocation is refused (${t3.status})`);
  ok((await mint(R.code, TEMP)).s === 403 && (await J(await post("/api/round", TEMP, cfg()))).s === 403, "B: and no new pass or round");
  // the other tester is untouched, and what they do next never reaches the revoked sockets
  keep.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: 1, strokes: 5 }));
  const st = await until(async () => { const s = await read(R.code, other.pass, STAFF); return s.scores && s.scores.p1 && s.scores.p1[1] ? s : null; });
  ok(!!st && !keep.closed, "B: another tester's socket stays open and keeps scoring");
  ok(a.inbox.slice(nA).every((m) => m.type === "sandboxRevoked"), `B: the revoked socket received nothing but the revocation notice (${a.inbox.slice(nA).map((m) => m.type).join() || "nothing"})`);
  try { keep.ws.close(); } catch { /* */ } }
// backstop: membership removed WITHOUT the Worker's push (the round was never told). The round object notices itself.
{ const T2 = await join1("Temp two"); const m = await mint(R.code, T2); const idle = await open(R.code, `&sbt=${m.ticket}`); const m2 = await mint(R.code, T2);
  const act = await mint(R.code, STAFF); const live = await open(R.code, `&sbt=${act.ticket}`); await until(() => gotState(idle) && gotState(live));
  const org = await mf.getDurableObjectNamespace("ORG"); const rr = await org.get(org.idFromName("gss-test-club")).fetch("https://do/revoke", { method: "POST", headers: { "x-actor": OWN.id, "content-type": "application/json" }, body: JSON.stringify({ accountId: T2.id }) });
  const rj = await rr.json(); const t0 = Date.now();
  const refused = await read(R.code, m2.pass, T2);
  ok(rj.ok && refused.s === 403, `B: with no push at all, the pass is refused on the very next read (eligibility is asked fresh every request) (${refused.s})`);
  let h = 1; const closed = await until(async () => { live.ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: (h++ % 18) + 1, strokes: 4 })); await new Promise((r) => setTimeout(r, 150)); return idle.closed; }, 12000);
  ok(closed && closed.code === 4403 && Date.now() - t0 < 9000, `B: and the idle socket is closed by the round itself within its re-check window, on other testers' activity (${closed && closed.code}, ${Date.now() - t0} ms)`);
  ok(!live.closed, "B: the active tester's socket is not affected");
  try { live.ws.close(); } catch { /* */ } }
// a membership answer the round cannot trust closes sockets too (fail closed), and recovers when it can
{ const m = await mint(R.code, STAFF2); const s = await open(R.code, `&sbt=${m.ticket}`); await until(() => gotState(s)); const m2 = await mint(R.code, STAFF2);
  await fault({ org: "text" });
  const r = await read(R.code, m2.pass, STAFF2);
  let h = 1; const closed = await until(async () => { try { s.ws.send(JSON.stringify({ type: "score", playerId: "p2", hole: (h++ % 18) + 1, strokes: 4 })); } catch { /* closed */ } await new Promise((x) => setTimeout(x, 150)); return s.closed; }, 12000);
  await fault({ org: "" });
  const back = await mint(R.code, STAFF2);
  ok(r.s === 403 && closed && closed.code === 4403 && back.ok && (await read(R.code, back.pass, STAFF2)).s === 200, `B: while the test club's membership answer is unreadable, reads are refused and the socket is closed; access returns when it is readable again (${r.s}/${closed && closed.code}/${back.s})`); }

// ---------------------------------------------------------------- D. outages and malformed identity answers
for (const mode of ["500", "text", "missing", "type", "role"]) {
  await fault({ org: mode });
  const m = await mint(R.code, STAFF), s = (await J(await get(`/api/courses/search?q=${encodeURIComponent("GS2 Test")}`, STAFF))).courses || [], c = await J(await get(`/api/courses/${cid}`, STAFF)), nr = await J(await post("/api/round", STAFF, cfg())), ac = await J(await get("/api/org/test-club/activity", STAFF));
  ok(m.s === 403 && !m.pass && !s.some((x) => x.sandbox || x.id === cid) && c.s === 404 && nr.s === 403 && !nr.code && ac.s === 403, `D: membership answer "${mode}": no pass, no search hit, no card, no round, no activity (${m.s}/${c.s}/${nr.s}/${ac.s})`);
}
await fault({ org: "500" });
ok((await mint(R.code, OWN)).ok === true, "D: a platform owner does not depend on the club's membership answer (allowlist), so the owner can still get in to investigate");
await fault({ org: "" });
ok((await mint(R.code, STAFF)).ok === true, "D: with the membership answer healthy again the tester is served");
const qMap = `/api/holemap?lat=${LAT}&lng=${LNG}&holes=18&cid=${cid}&course=${encodeURIComponent(NAME)}`;
for (const mode of ["500", "text", "missing", "type"]) {
  await fault({ catalog: mode });
  const c1 = await J(await get(`/api/courses/${cid}`, GOLF)), c2 = await J(await get(`/api/courses/${cid}`, null));
  const hg = await J(await get(qMap, GOLF)), hp = await J(await post("/api/holemap", GOLF, { lat: LAT, lng: LNG, holes: 18, courseId: cid, course: NAME, card: [] }));
  const r1 = await J(await post("/api/round", GOLF, cfg())), r2 = await J(await post("/api/round", GOLF, { ...cfg(), courseName: "Some Other Name", lat: 44.5, lng: -88.1 })), r3 = await J(await post("/api/round", GOLF, cfg({ outing: true, courseName: "Some Other Name", lat: 44.5, lng: -88.1 })));
  ok(c1.s >= 400 && c2.s >= 400 && !c1._text.includes("Blue") && !c1.holes, `D: catalog "${mode}": the card by id is not served (${c1.s}/${c2.s})`);
  ok(hg.available === false && hp.available === false && !hg.holes && !hp.holes, `D: catalog "${mode}": the hole map (GET and POST) is not served to a non-tester`);
  ok(r1.s === 403 && !r1.code, `D: catalog "${mode}": a round naming the test course is refused for a non-tester (${r1.s})`);
  ok(r2.s === 503 && !r2.code && r3.s === 503 && !r3.code, `D: catalog "${mode}": the test course's id under another name and place is NOT quietly created as a real round or a real outing (${r2.s}/${r3.s})`);
}
{ await fault({ catalog: "hang" }); const t0 = Date.now();
  const c1 = await J(await get(`/api/courses/${cid}`, GOLF)); const el = Date.now() - t0;
  // P12R3 (round 3 follow-up): the hole-map identity lookup has its own short timeout, so a hung catalog cannot hold a
  // hole-map request open; with no identity the test course is still refused by its name and ground.
  const t1 = Date.now(); const hh = await J(await post("/api/holemap", GOLF, { lat: LAT, lng: LNG, holes: 18, courseId: cid, course: NAME, card: [] })); const el2 = Date.now() - t1;
  ok(hh.available === false && !hh.holes && el2 < 2800, `D: with the catalog hung, the hole map for the test course is refused quickly, not after the hang (${el2} ms)`);
  await fault({ catalog: "" });
  ok(c1.s === 503 && !c1.holes && el < 7000, `D: a catalog that does not answer is given up on and the card is refused (${c1.s}, ${el} ms)`); }
await fault({ catalog: "" });
{ const c = await J(await get(`/api/courses/${cid}`, STAFF)); const hm = await J(await get(qMap, STAFF)); ok(c.s === 200 && c.holes.length === 18 && c.sandbox === undefined && hm.available === true && hm.private === true, `D: healthy again, testers get the card and the map (marked private) (${c.s}, ${hm.available}, ${hm.private})`); }

// ---------------------------------------------------------------- C. alternate routes, as a non-tester
const leak = (x) => { const t = typeof x === "string" ? x : (x && x._text) || JSON.stringify(x || ""); return t.includes(MARK) || t.includes(cid) || t.includes("GS2 Test") || t.includes('"Blue"'); };
for (const [who, a] of [["an ordinary golfer", GOLF], ["a signed-out visitor", null]]) {
  const rows = [];
  const add = async (label, p, expect) => { const d = await p; rows.push([label, d.s, leak(d), expect ? expect(d) : true]); };
  await add("round state", get(`/api/round/${R.code}`, a).then(J), (d) => d.s === 403);
  await add("round state with a stolen pass", get(`/api/round/${R.code}?sbx=${R.sbx}`, a).then(J), (d) => d.s === 403);
  await add("round sponsors", get(`/api/round/${R.code}/sponsors`, a).then(J), (d) => d.s === 403);
  await add("round sponsors write", post(`/api/round/${R.code}/sponsors`, a, { token: "x", sponsors: { banner: "x" } }).then(J), (d) => d.s >= 400);
  await add("pace share", post(`/api/round/${R.code}/pace-share`, a, { token: "x", orgId: "gss-test-club", on: true }).then(J), (d) => d.s >= 400 || d.ok === false);
  await add("outing join-info", get(`/api/outing/${R.code}/join-info`, a).then(J));
  await add("tournament view", get(`/api/tournament/${R.code}`, a).then(J));
  await add("tournament live board", get(`/api/tournament/${R.code}/live`, a).then(J));
  await add("tournament self", post(`/api/tournament/${R.code}/self`, a, {}).then(J));
  await add("registration resolve", post("/api/reg/resolve", a, { code: R.code }).then(J));
  await add("registration find", post("/api/reg/find", a, { code: R.code, name: MARK }).then(J));
  await add("league submit with this round", post("/api/league/ABCD/submit", a, { roundCode: R.code }).then(J));
  await add("org outing detail (wrong org)", get(`/api/org/gss-test-club/outing/${R.code}/detail`, a).then(J), (d) => d.s >= 400);
  await add("course card by id", get(`/api/courses/${cid}`, a).then(J), (d) => d.s === 404);
  await add("course card by id (upper-case)", get(`/api/courses/${cid.toUpperCase()}`, a).then(J), (d) => d.s >= 400);
  await add("canonical id lookup", get(`/api/courses/canonical?ids=${cid}`, a).then(J).then((d) => ({ ...d, _text: d._text.split(cid).join("") })));
  await add("search by name", get(`/api/courses/search?q=${encodeURIComponent("GS2 Test")}`, a).then(J));
  await add("search by place text", get(`/api/courses/search?q=${encodeURIComponent("not a real place")}`, a).then(J));
  await add("nearby", get(`/api/courses/nearby?lat=${LAT}&lng=${LNG}`, a).then(J));
  await add("nearest", get(`/api/courses/near?lat=${LAT}&lng=${LNG}`, a).then(J));
  await add("identify from a scorecard", post("/api/courses/identify", a, { holes: 18, signature: { name: NAME, town: "Test course", par: white.map((h) => h.par), tees: [{ name: "White", yards: white.map((h) => h.yards) }] } }).then(J).then((d) => ({ s: d.s, _text: JSON.stringify(d.candidates || []), n: (d.candidates || []).length })), (d) => d.n === 0);
  await add("contribute under its name", post("/api/courses/contribute", a, { confirmed: true, course: { name: NAME, where: "Test course (not a real place)", holes: white, tees: [{ name: "White", holes: white }] } }).then(J), (d) => d.ok !== true);
  await add("hole map by id (GET)", get(qMap, a).then(J), (d) => d.available === false);
  await add("hole map by id, no name (GET)", get(`/api/holemap?lat=${LAT}&lng=${LNG}&holes=18&cid=${cid}`, a).then(J), (d) => d.available === false);
  await add("hole map by name + coordinate (GET)", get(`/api/holemap?lat=${LAT}&lng=${LNG}&holes=18&course=${encodeURIComponent(NAME)}`, a).then(J), (d) => d.available === false);
  await add("hole map by coordinate only (GET)", get(`/api/holemap?lat=${LAT}&lng=${LNG}&holes=18`, a).then(J), (d) => d.available === false);
  await add("hole map by id (POST)", post("/api/holemap", a, { lat: LAT, lng: LNG, holes: 18, courseId: cid, course: NAME, card: white }).then(J), (d) => d.available === false);
  await add("hole map by name + coordinate (POST)", post("/api/holemap", a, { lat: LAT, lng: LNG, holes: 18, course: NAME, card: white }).then(J), (d) => d.available === false);
  await add("hole map by id from far away (POST)", post("/api/holemap", a, { lat: 10, lng: 10, holes: 18, courseId: cid, card: white }).then(J), (d) => !d.holes || !d.holes.length);
  await add("pin by id", post("/api/savehole", a, { lat: LAT, lng: LNG, holeNum: 1, par: 4, courseId: cid, holes: 18, green: { lat: LAT + 0.001, lng: LNG, src: "tap" } }).then(J), (d) => d.ok === false);
  await add("pin by name", post("/api/savehole", a, { lat: LAT, lng: LNG, holeNum: 1, par: 4, mapCourse: NAME, holes: 18, green: { lat: LAT + 0.001, lng: LNG, src: "tap" } }).then(J), (d) => d.ok === false);
  await add("pin from the round", post("/api/savehole", a, { lat: 44.5, lng: -88.1, holeNum: 1, par: 4, code: R.code, green: { lat: 44.501, lng: -88.1, src: "tap" } }).then(J), (d) => d.ok === false && d.reason === "sandbox");
  await add("test activity", get("/api/org/test-club/activity", a).then(J), (d) => d.s === 403);
  await add("course reset", post("/api/org/test-club/course-reset", a, { reason: "let me in" }).then(J), (d) => d.s === 401 || d.s === 403);
  await add("club view", get("/api/org/gss-test-club/get", a).then(J), (d) => d.s >= 400 || !d.org);
  await add("course map import (admin)", post("/api/coursemap", a, { lat: LAT, lng: LNG, holes: [] }).then(J), (d) => d.s === 401);
  await add("geometry QA (admin)", get(`/api/admin/courses/geoqa?id=${cid}`, a).then(J), (d) => d.s === 401);
  await add("map view (admin)", get(`/api/admin/courses/mapview?id=${cid}`, a).then(J), (d) => d.s === 401);
  await add("live field (admin)", get(`/api/clubhouse?lat=${LAT}&lng=${LNG}`, a).then(J), (d) => d.s === 401);
  if (a) await add("upload the round into my history", put("/api/account/round", a, { code: R.code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), courseName: NAME, course: white, players: cfg().players, scores: { p1: { 1: 4 } } }).then(J), (d) => d.s === 403 && d.error === "sandbox-auth");
  const bad = rows.filter((r) => r[2] || !r[3]);
  ok(rows.length >= 36 && !bad.length, `C: ${rows.length} routes tried as ${who}: none reveals or accepts test-course data${bad.length ? " — FAILED: " + bad.map((b) => `${b[0]} (${b[1]}${b[2] ? ", leaks" : ""})`).join("; ") : ""}`);
}
{ const me = await J(await get("/api/account/me", GOLF)); ok(!JSON.stringify([me.rounds, me.testRounds]).includes(R.code), "C: the refused upload left nothing in the golfer's history or test records"); }
// an alias id: a record merged INTO the test course must not become a side door to its card
{ const c = await J(await post("/api/courses/contribute", OWN, { confirmed: true, course: { name: "Alias Links", where: "Nowhere", holes: white, tees: [{ name: "White", holes: white }] } }));
  const pre = await adm("/api/admin/courses/merge", { survivor: cid, absorbed: c.id, reason: "alias route check", preview: true });
  const mg = pre.previewToken ? await adm("/api/admin/courses/merge", { survivor: cid, absorbed: c.id, reason: "alias route check", previewToken: pre.previewToken, evidence: "test of the merged-id route", confirm: pre.expected }) : pre;
  const g = await J(await get(`/api/courses/${c.id}`, GOLF)), n = await J(await get(`/api/courses/${c.id}`, null)), hm = await J(await get(`/api/holemap?lat=${LAT}&lng=${LNG}&holes=18&cid=${c.id}`, GOLF)), rr = await J(await post("/api/round", GOLF, { ...cfg(), courseId: c.id, courseName: "Alias Links", lat: 44.5, lng: -88.1 }));
  if (mg.ok) {
    ok(g.s === 404 && n.s === 404 && !leak(g) && hm.available === false && rr.s === 403, `C: an id merged into the test course answers not-found, serves no map and starts no round for a non-tester (${g.s}/${n.s}/${hm.available}/${rr.s})`);
    const t = await J(await get(`/api/courses/${c.id}`, STAFF)); ok(t.s === 200 && t.name === NAME, "C: the same alias opens the test course for a tester");
  } else ok(c.id && g.s === 200 && g.name === "Alias Links" && !leak(g), `C: the catalog refused to merge a record into the test course (${mg.error || mg.s}); the other record stays an ordinary course`);
}

// ---------------------------------------------------------------- B (cont.) a platform owner removed from the allowlist
const own2 = await mint(R.code, OWN2);
ok(own2.ok && (await read(R.code, own2.pass, OWN2)).s === 200, "B: a platform owner who is not club staff has a working pass");

// ---------------------------------------------------------------- E. non-contamination
const stats0 = await adm("/api/admin/stats");
const P = await J(await post("/api/round", STAFF, cfg({ name: "Full test round" })));
{ const s = await open(P.code, `&sbt=${P.sbt}`); await until(() => gotState(s));
  for (const h of white) s.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: h.num, strokes: h.par + 1 }));
  const pm = await mint(P.code, STAFF);
  const done = await until(async () => { const st = await read(P.code, pm.pass, STAFF); return st.scores && st.scores.p1 && Object.keys(st.scores.p1).length === 18 ? st : null; });
  ok(!!done && done.env === "test", "E: an authorized tester plays all 18 holes of a test round over the socket");
  try { s.ws.close(); } catch { /* */ } }
const scoresP = Object.fromEntries(white.map((h) => [h.num, h.par + 1]));
const up = await J(await put("/api/account/round", STAFF, { code: P.code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "Full test round", courseName: NAME, courseId: cid, course: white, players: cfg().players, scores: { p1: scoresP }, env: "prod", source: "casual" }));
// the control: the same tester plays a real round somewhere else
const REALC = { name: "Real round", courseName: "Control Park", lat: 44.5, lng: -88.1, players: [{ id: "p1", name: "Staff", hcp: 10 }], course: white };
const Q = await J(await post("/api/round", STAFF, REALC));
const upQ = await J(await put("/api/account/round", STAFF, { code: Q.code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "Real round", courseName: "Control Park", course: white, players: REALC.players, scores: { p1: scoresP }, env: "test", source: "casual" }));
const me = await J(await get("/api/account/me", STAFF));
ok(up.ok !== false && upQ.ok !== false && (me.testRounds || []).some((r) => r.code === P.code && r.env === "test"), "E: the test round is in the account's TEST records");
ok(!(me.rounds || []).some((r) => r.code === P.code) && !JSON.stringify(me.rounds || []).includes(NAME), "E: it is not in the account's history (the list statistics and the handicap estimate are computed from)");
ok((me.rounds || []).some((r) => r.code === Q.code && r.env !== "test") && !(me.testRounds || []).some((r) => r.code === Q.code), "E: control: the real round IS in history (and a client claiming env=test cannot move it out)");
{ const prodKeys = Object.keys(me).filter((k) => !["testRounds", "_text", "s"].includes(k)); const blob = JSON.stringify(Object.fromEntries(prodKeys.map((k) => [k, me[k]])));
  ok(!blob.includes(P.code) && blob.includes(Q.code), `E: nothing else in the account record (handicap, stats, cups, prefs: ${prodKeys.join(",")}) refers to the test round`); }
{ const act = await J(await get("/api/org/test-club/activity", STAFF)); const row = (act.rounds || []).find((r) => r.code === P.code); const p1 = row && row.players.find((p) => p.name === MARK);
  ok(row && p1 && p1.thru === 18 && p1.total === white.reduce((s, h) => s + h.par + 1, 0) && !act.rounds.some((r) => r.code === Q.code), `E: Test activity shows the round, 18 holes, the right total; the real round is not there (${p1 && p1.thru}/${p1 && p1.total})`); }
{ const tot = (x, k) => Number((x.totals || {})[k] || 0); let stats1 = null;
  await until(async () => { stats1 = await adm("/api/admin/stats"); return tot(stats1, "round") > tot(stats0, "round") && tot(stats1, "players") > tot(stats0, "players"); }); // the counters are written after the response
  const d = (k) => tot(stats1, k) - tot(stats0, k);
  ok(d("round") === 1 && d("players") === 1 && stats1.today.round - stats0.today.round === 1, `E: usage counters moved by the real round only (rounds +${d("round")}, players +${d("players")}; the two-player test round added nothing)`); }
{ const f1 = await adm(`/api/clubhouse?lat=${LAT}&lng=${LNG}`), f2 = await adm(`/api/clubhouse?lat=44.5&lng=-88.1`);
  ok(Array.isArray(f1.rounds) && !f1._text.includes(P.code) && !f1._text.includes(R.code) && f2._text.includes(Q.code), "E: the live field at the test course's location lists no test round; the real round is on its own course's field"); }
{ const list = await adm("/api/admin/courses"); const txt = list._text; const real = await J(await get(`/api/courses/search?q=${encodeURIComponent("Control Park")}`, GOLF));
  ok((real.courses || []).some((c) => c.name === "Control Park") && !(real.courses || []).some((c) => c.sandbox), "E: the real round's course entered the shared catalog; searching it as a golfer shows no test course");
  const dash = await adm("/api/admin/courses/dashboard"); ok(dash.s === 200 && typeof txt === "string", "E: (admin course views still answer)"); }
{ // GAP-4d — an ACCEPTED friend with rounds and statistics shared (a one-sided partner add answers 403 and proves nothing)
  const fr = await J(await post("/api/friends/request", GOLF, { code: STAFF.id })), acc = await J(await post("/api/friends/respond", STAFF, { id: GOLF.id, accept: true })), pv = await J(await put("/api/friends/privacy", STAFF, { rounds: true, stats: true }));
  const fv = await J(await get(`/api/friends/view/${STAFF.id}`, GOLF)), fc = await J(await get(`/api/account/card/${STAFF.id}`, GOLF));
  ok(fr.ok === true && acc.ok === true && pv.ok === true && fv.s === 200 && fc.s === 200 && Array.isArray(fv.rounds) && fv.rounds.length === 1 && fv.rounds[0].courseName === "Control Park" && fv.stats.rounds === 1, `E: (control) an accepted friend with sharing on sees the tester's one real round (${fr.s}/${acc.s}/${fv.s}/${fc.s}; ${JSON.stringify(fv.rounds || fv._text).slice(0, 120)})`);
  ok(!fv._text.includes(P.code) && !fv._text.includes(NAME) && !fc._text.includes(P.code) && !fc._text.includes(NAME) && fc._text.includes("Control Park"), "E: that friend's view and card show nothing of the test round"); }
ok((await J(await get(`/api/courses/search?q=${encodeURIComponent("GS2 Test")}`, STAFF))).courses?.[0]?.id === cid && !((await J(await get(`/api/courses/search?q=${encodeURIComponent("GS2 Test")}`, GOLF))).courses || []).some((c) => c.sandbox || c.id === cid), "E: GS2 Test Golf Club is still found by testers and by nobody else");

// ---------------------------------------------------------------- B (end) restart without OWN2 on the allowlist
await mf.dispose();
mf = mk({ PLATFORM_OWNERS: OWN.id }); await mf.ready;
{ const r = await read(R.code, own2.pass, OWN2), m = await mint(R.code, OWN2), s = (await J(await get(`/api/courses/search?q=${encodeURIComponent("GS2 Test")}`, OWN2))).courses || [];
  ok(r.s === 403 && m.s === 403 && !s.some((c) => c.sandbox), `B: an account dropped from the platform-owner allowlist loses its ISSUED pass, new passes and the search result (${r.s}/${m.s})`);
  const o = await mint(R.code, OWN); ok(o.ok && (await read(R.code, o.pass, OWN)).s === 200, "B: the remaining owner is unaffected"); }

// ---------------------------------------------------------------- F. (review) every production competition path
// The test course never hosts a production competition, whichever way the card names it, and the refusal is decided
// before any card comparison (a right and a wrong card get the same answer). Course management fully on here.
await mf.dispose();
mf = mk({ PLATFORM_OWNERS: OWN.id, COURSE_MGMT: "ga" }); await mf.ready;
{ const WHERE = "Test course (not a real place)";
  const REF = (d) => d.s === 422 && d.error === "sandbox-course";
  // F1 league start (the league route passes roundType, and always carries a reserved round code)
  const TZ = "America/Toronto"; const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10); const V2 = { "x-league-client": "2" };
  const league = async (label, course) => {
    const c = await J(await post("/api/league/create", GOLF, { name: "Prod League " + label, tz: TZ })); const A = { "x-league-admin": c.adminSecret, ...V2 };
    const admn = (op, body = {}) => post(`/api/league/${c.code}/admin`, GOLF, { op, ...body }, A).then(J);
    const sid = (await admn("season.save", { season: { name: "2026", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons[0].id;
    const C = { ...course, teeName: "White", layout: "18", holeNums: white.map((h) => h.num), pars: white.map((h) => h.par), si: white.map((h) => h.si), yards: white.map((h) => h.yards), rating: 70.1, slope: 125 };
    const ev = ((await admn("event.save", { event: { seasonId: sid, date: today, holes: 18, name: "Week 1", course: C } })).events || []).find((e) => e.name === "Week 1");
    const j = await J(await post(`/api/league/${c.code}/join`, GOLF, { name: "Golfer", hcp: 10 }, V2));
    const start = () => post(`/api/league/${c.code}/start`, GOLF, { eventId: ev.id }, { "x-league-token": j.memberToken, ...V2 }).then(J);
    return { ev, s: await start(), again: await start() }; };
  for (const [label, course] of [["by catalog id", { id: cid, name: NAME, where: WHERE }], ["by name only", { id: null, name: NAME, where: "" }], ["by a re-spaced name", { id: null, name: "gs2  test golf-club", where: "" }]]) {
    const L = await league(label, course);
    ok(!!L.ev && REF(L.s) && !L.s.roundCode && REF(L.again) && !L.again.roundCode, `F: a production league round on the test course (${label}) is refused, and a second tap is refused the same way (${L.s.s} ${L.s.error})`); }
  { const L = await league("control", { id: null, name: "Some Ordinary Golf Club", where: "Anytown, WI" }); ok(L.s.s === 200 && L.s.started === true && !!L.s.roundCode, `F: (control) the same league start on an ordinary course still works (${L.s.s} ${L.s.error || ""})`); }
  // F2 private tournament + club outing by name and place: the same refusal for a right card, a wrong card and an unknown tee
  const mkc = (o = {}) => ({ id: null, name: NAME, where: WHERE, teeName: "White", holeNums: white.map((h) => h.num), pars: white.map((h) => h.par), si: white.map((h) => h.si), yards: white.map((h) => h.yards), ...o });
  const tour = (course, a = GOLF, at = true) => post("/api/tournaments/private", a, { cfg: { name: "Leak cup", course }, ...(at ? { lat: LAT, lng: LNG } : {}) }).then(J);
  const tR = await tour(mkc()), tW = await tour(mkc({ pars: white.map(() => 4), si: white.map((_, i) => i + 1) }), GOLF, false), tT = await tour(mkc({ teeName: "Gold" }), GOLF, false), tI = await tour(mkc({ id: cid })), tS = await tour(mkc(), STAFF);
  const strip = (d) => JSON.stringify({ s: d.s, error: d.error, message: d.message, issues: d.issues || null });
  ok(REF(tR) && !tR.code, `F: a private tournament naming the test course by name and place with the RIGHT card is refused (${tR.s} ${tR.error})`);
  ok(strip(tW) === strip(tR) && strip(tT) === strip(tR) && strip(tI) === strip(tR), `F: a wrong card, an unknown tee and the catalog id get exactly the same answer: nothing about the card can be learned (${tW.error}/${tT.error}/${tI.error})`);
  ok(REF(tS), "F: a tester's own production tournament is refused too (test events belong to the test club)");
  { const c0 = await tour({ id: null, name: "Some Ordinary Golf Club", where: "Anytown, WI", teeName: "White", holeNums: white.map((h) => h.num), pars: white.map((h) => h.par), si: white.map((h) => h.si), yards: white.map((h) => h.yards), customCard: { reason: "our own card" } }, GOLF, false);
    ok(c0.s === 200 && !!c0.code, `F: (control) an ordinary golfer's tournament on an ordinary course is created (${c0.s} ${c0.error || ""})`); }
  const org = await J(await post("/api/org/create", GOLF, { name: "Real Club" }));
  const outing = (b) => post(`/api/org/${org.orgId}/outing`, GOLF, { name: "Prod outing", courseName: NAME, courseWhere: WHERE, teeName: "White", players: [], ...b }).then(J);
  const oR = await outing({ course: white, lat: LAT, lng: LNG }), oW = await outing({ course: white.map((h) => ({ ...h, par: 4 })) }), oI = await outing({ course: white, courseId: cid });
  ok(!!org.orgId && REF(oR) && !oR.code && strip(oW) === strip(oR) && strip(oI) === strip(oR), `F: a real club's outing on the test course is refused by name, by id and with a wrong card alike (${oR.error}/${oW.error}/${oI.error})`);
  // F3 Ryder Cup: the course is not taken into a production Cup
  for (const [who, a] of [["an ordinary golfer", GOLF], ["a tester", STAFF]]) {
    const c = await J(await post("/api/cup/create", a, { name: "Cup", course: { name: NAME, where: WHERE, teeName: "White", catalogCourseId: cid, holes: white }, teams: { A: { name: "A" }, B: { name: "B" } } }));
    const st = c.code ? await J(await get(`/api/cup/${c.code}`, null)) : { _text: "" };
    ok((c.s !== 200 || (Object.keys(st.courses || {}).length === 0 && !st.defaultCourseId)) && !st._text.includes(cid) && !st._text.includes(NAME), `F: a production Ryder Cup created by ${who} does not hold the test course (${c.s}, courses ${Object.keys(st.courses || {}).length})`); }
  // F4 a client-authored history record naming the test course
  const scores = Object.fromEntries(white.map((h) => [h.num, h.par]));
  const rec = (code, extra = {}) => ({ code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "Hist", courseName: NAME, courseId: cid, course: white, teeName: "White", players: [{ id: "p1", name: "Me", hcp: 10 }], scores: { p1: scores }, ...extra });
  const g1 = await J(await put("/api/account/round", GOLF, rec("ZZQ2"))), g2 = await J(await put("/api/account/round", GOLF, rec("ZZQ3", { courseId: undefined }))), g3 = await J(await put("/api/account/round", GOLF, rec("ZZQ4", { courseId: undefined, courseName: "My Local", lat: LAT, lng: LNG })));
  const gm = await J(await get("/api/account/me", GOLF));
  ok(g1.s === 403 && g2.s === 403 && g3.s === 403 && !gm._text.includes("ZZQ2") && !gm._text.includes("ZZQ3") && !gm._text.includes("ZZQ4"), `F: an ordinary account cannot store a history record on the test course (by id, by name, by its ground): ${g1.s}/${g2.s}/${g3.s}, nothing stored`);
  const s1 = await J(await put("/api/account/round", STAFF, rec("ZZQ1"))); const sm = await J(await get("/api/account/me", STAFF));
  ok(s1.s === 200 && !(sm.rounds || []).some((r) => r.code === "ZZQ1") && (sm.testRounds || []).some((r) => r.code === "ZZQ1"), "F: a tester's own record on the test course is kept with the test records, never in production history");
  const c1 = await J(await put("/api/account/round", GOLF, rec("ZZQ5", { courseId: undefined, courseName: "Some Ordinary Golf Club" }))); const gm2 = await J(await get("/api/account/me", GOLF));
  ok(c1.s === 200 && (gm2.rounds || []).some((r) => r.code === "ZZQ5"), `F: (control) the same record on an ordinary course is stored in production history (${c1.s})`);
  // F5 the internal hop header cannot be supplied from outside, whatever the request's host
  const SR = await J(await post("/api/round", STAFF, cfg()));
  const h1 = await J(await mf.dispatchFetch(`http://do/api/round/${SR.code}`, { headers: { "x-sbx-internal": "1" } })), h2 = await J(await mf.dispatchFetch(`${base}/api/round/${SR.code}`, { headers: { "x-sbx-internal": "1" } }));
  ok(!!SR.code && h1.s === 403 && h2.s === 403 && !h1._text.includes(MARK) && !h2._text.includes(MARK) && (await read(SR.code, SR.sbx, STAFF)).s === 200, `F: a request that claims to be the internal hop (host "do" or not) reads nothing (${h1.s}/${h2.s}); the tester's own pass still works`);
  // F6 the admin coverage report never lists the test course
  const cov = await adm("/api/admin/coverage"); const lst = await adm("/api/admin/courses/list");
  ok(cov.s === 200 && Array.isArray(cov.courses) && !cov._text.includes(cid) && !cov._text.includes("GS2 Test") && !lst._text.includes(cid), "F: the admin coverage report and course list do not include the test course");
  // F7 revocation reaches a test round that is NOT among the newest ones, and its idle socket
  const T = await join1("Temp"); const first = await J(await post("/api/round", T, cfg()));
  for (let i = 0; i < 43; i++) await post("/api/round", STAFF, cfg());
  const act = await J(await get("/api/org/test-club/activity", STAFF));
  const m = await mint(first.code, T); const so = await open(first.code, `&sbt=${m.ticket}`); await until(() => gotState(so));
  const rv = await J(await post("/api/org/gss-test-club/revoke", OWN, { accountId: T.id }));
  const closed = await until(() => so.closed, 6000);
  ok(!!first.code && !act._text.includes(first.code) && so.status === 101 && rv.sandboxRevocation && rv.sandboxRevocation.rounds > 40 && closed && closed.code === 4403, `F: revoking a tester closes their open socket on a test round older than the newest 40, by push, with no message needed (${JSON.stringify(rv.sandboxRevocation)}, close ${closed && closed.code})`);
  // ... and a write in the moment after a revocation the push did not reach is refused (the sender is asked afresh)
  const T3 = await join1("Temp three"); const T2 = T3; const r2 = await J(await post("/api/round", T2, cfg())); const m2 = await mint(r2.code, T2); const s2 = await open(r2.code, `&sbt=${m2.ticket}`); await until(() => gotState(s2));
  s2.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: 1, strokes: 4 })); // warms the positive check
  const okPass = await mint(r2.code, OWN); await until(async () => ((await read(r2.code, okPass.pass, OWN)).scores?.p1 || {})[1] === 4);
  const orgNs = await mf.getDurableObjectNamespace("ORG"); // membership removed WITHOUT the Worker's push
  const rr = await (await orgNs.get(orgNs.idFromName("gss-test-club")).fetch("https://do/revoke", { method: "POST", headers: { "x-actor": OWN.id, "content-type": "application/json" }, body: JSON.stringify({ accountId: T2.id }) })).json();
  s2.ws.send(JSON.stringify({ type: "score", playerId: "p1", hole: 2, strokes: 9 }));
  const closed2 = await until(() => s2.closed, 6000); const after = await read(r2.code, (await mint(r2.code, OWN)).pass, OWN);
  ok(rr.ok && closed2 && closed2.code === 4403 && ((after.scores?.p1 || {})[2] == null) && (after.scores?.p1 || {})[1] === 4, `F: a revoked tester's next write is refused and the socket closed; the earlier score stands (close ${closed2 && closed2.code}, hole 2 = ${JSON.stringify((after.scores?.p1 || {})[2])})`);
}

// ---------------------------------------------------------------- G. (review, SB5) the test club's EVENTS on the test course
// An outing the test club runs on the test course is a managed event with guest-facing routes (join, registration,
// cards, boards). Those are gated like a private test round: reading or joining it needs an authorised tester
// account. Controls: the same club's outing on an ordinary course (the pilot's guest flow) and an ordinary club's
// outing are exactly as open as before.
{ const SBO = "gss-test-club";
  const mkOuting = async (org, a, body) => J(await post(`/api/org/${org}/outing`, a, body));
  const T = await mkOuting(SBO, STAFF, cfg({ name: "Zqxmarker Test Day" }));
  const N = await mkOuting(SBO, STAFF, { name: "Member-Guest", lat: 43, lng: -88, players: [{ id: "p1", name: "Pat", hcp: 10 }], course: white });
  const club = await J(await post("/api/org/create", GOLF, { name: "Ordinary Golf Club" })); const ORD = club.id || club.orgId || (club.org && club.org.id);
  const oc = await J(await post("/api/courses/contribute", GOLF, { confirmed: true, course: { name: "Ordinary Park Golf Club", where: "Anytown, WI", lat: 44.2, lng: -88.3, holes: white, tees: [{ name: "White", holes: white }] } }));
  const O = await mkOuting(ORD, GOLF, { name: "Club Day", courseId: oc.id, courseName: "Ordinary Park Golf Club", lat: 44.2, lng: -88.3, players: [{ id: "p1", name: "Pat", hcp: 10 }], course: white, teeName: "White" });
  for (const [org, a, X] of [[SBO, STAFF, T], [SBO, STAFF, N], [ORD, GOLF, O]]) if (X.code) X.link = (await J(await post(`/api/org/${org}/outing/${X.code}/registration`, a, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off" } }))).regLinkId;
  // (review 3) The registration and tournament rows below use the event's REAL registration link, its real public
  // locator and a REAL tournament the test club runs on the test course. Each is paired with a control (the same
  // request, correctly formed, for an ordinary club's event, and for an authorised tester on the test event) that is
  // answered differently, so a row cannot pass merely because the request was malformed or aimed at a non-tournament.
  const tcourse = { name: NAME, id: cid, where: card.where, teeName: "White", holeNums: white.map((h) => h.num), pars: white.map((h) => h.par), si: white.map((h) => h.si), yards: white.map((h) => h.yards), tees: card.tees };
  const TT = await J(await post(`/api/org/${SBO}/tournament`, STAFF, { cfg: { name: "Zqxmarker Test Open", course: tcourse }, lat: LAT, lng: LNG }));
  const OT = await J(await post(`/api/org/${ORD}/tournament`, GOLF, { cfg: { name: "Ordinary Open", course: { ...tcourse, name: "Ordinary Park Golf Club", id: oc.id, where: "Anytown, WI", tees: [{ name: "White", holes: white }] } }, lat: 44.2, lng: -88.3 }));
  const ttState = await J(await get(`/api/round/${TT.code}`, null));
  const resolve = (X, a) => post("/api/reg/resolve", a, { regLinkId: X.link }).then(J);
  const signup = (X, a, k) => post("/api/reg/signup", a, { regLinkId: X.link, idemKey: `idem-${k}-${"k".repeat(20)}`, mgmtSecret: `mgmt-${k}-${"s".repeat(24)}`, golfers: [{ name: "Leak Tester" }], kind: "individual" }).then(J);
  const tView = await resolve(T, STAFF), oView = await resolve(O, null); T.pub = tView.event && tView.event.pub; O.pub = oView.event && oView.event.pub;
  ok(typeof T.link === "string" && T.link.length > 20 && typeof O.link === "string" && tView.s === 200 && /^p_/.test(T.pub || "") && tView.event.name === "Zqxmarker Test Day" && oView.s === 200 && /^p_/.test(O.pub || ""),
    `G: (setup, control) the test event's real registration link resolves for an authorised tester, and an ordinary event's for a signed-out guest (${tView.s}/${oView.s})`);
  ok(TT.code && TT.env === "test" && OT.code && ttState.s === 403 && ttState.error === "sandbox-auth", `G: (setup) the test club runs a real tournament on the test course, and an ordinary club runs one on its own course (${TT.s} ${TT.error || TT.env}, ${OT.s} ${OT.error || OT.env}; test tournament state for a guest ${ttState.s})`);
  const live = async (code, a, tk) => { const r = await mf.dispatchFetch(`${base}/api/tournament/${code}/live`, { headers: { ...auth(a), Upgrade: "websocket", "Sec-WebSocket-Protocol": ["gs2-spect.1", ...(tk ? ["t." + tk] : [])].join(", "), "cf-connecting-ip": fip() } }); if (r.webSocket) { try { r.webSocket.accept(); r.webSocket.close(); } catch { /* */ } return { s: r.status, _text: "" }; } return J(r); };
  const tvS = await J(await get(`/api/tournament/${TT.code}`, STAFF)); const TK = tvS.live && tvS.live.t;
  { // controls for the tournament and registration rows: the same requests are NOT answered "not found" where they should work
    const fT = await J(await post("/api/reg/find", STAFF, { orgId: SBO, pub: T.pub, name: MARK })), fO = await J(await post("/api/reg/find", null, { orgId: ORD, pub: O.pub, name: "Pat" }));
    const wT = await J(await post("/api/reg/walkup", STAFF, { orgId: SBO, pub: T.pub, name: "Walk Upper" })), wO = await J(await post("/api/reg/walkup", null, { orgId: ORD, pub: O.pub, name: "Walk Upper" }));
    ok(fT.s === 200 && fT.ok === true && fO.s === 200 && fO.ok === true && wT.s !== 404 && wO.s !== 404, `G: (control) find and walk-up with the real locator reach the event for a tester on the test event and for a guest on an ordinary event (find ${fT.s}/${fO.s}, walk-up ${wT.s} ${wT.error || ""}/${wO.s} ${wO.error || ""})`);
    const sO = await signup(O, null, "ord");
    ok(sO.s === 200 && sO.ok === true && !!sO.regId, `G: (control) a correctly formed sign-up through an ordinary event's link is accepted (${sO.s} ${sO.error || ""})`);
    const vO = await J(await get(`/api/tournament/${OT.code}`, null)), selfO = await J(await post(`/api/tournament/${OT.code}/self`, null, {})), regO = await J(await post(`/api/tournament/${OT.code}/register`, null, { name: "Guest", guestToken: "g".repeat(32), opId: "ctl-1" })), playO = await J(await post(`/api/tournament/${OT.code}/play`, null, {})), serO = await J(await get(`/api/tournament/${OT.code}/series`, null));
    ok(vO.s === 200 && vO.ok === true && selfO.s !== 404 && regO.s !== 404 && playO.s !== 404 && serO.s === 200, `G: (control) an ordinary club's tournament is found by a signed-out guest on every tournament route (view ${vO.s}, self ${selfO.s}, register ${regO.s}, play ${playO.s}, series ${serO.s})`);
    const selfS = await J(await post(`/api/tournament/${TT.code}/self`, STAFF, {})), serS = await J(await get(`/api/tournament/${TT.code}/series`, STAFF)), liveS = await live(TT.code, STAFF, TK);
    ok(tvS.s === 200 && tvS.ok === true && leak(tvS) && typeof TK === "string" && selfS.s !== 404 && serS.s === 200 && !/sandbox-auth/.test(liveS._text), `G: (control) an authorised tester reads the test club's tournament through the same routes (view ${tvS.s}, self ${selfS.s}, series ${serS.s}, live board ${liveS.s})`); }
  ok(T.code && N.code && O.code && T.code !== N.code, `G: (setup) a test-club outing on the test course, a test-club outing on ordinary ground and an ordinary club's outing (${T.s}/${N.s}/${O.s} ${T.error || ""}${O.error || ""})`);
  for (const [who, a] of [["an ordinary golfer", GOLF], ["a signed-out visitor", null]]) {
    const rows = []; const add = async (label, p, expect) => { const d = await p; rows.push([label, d.s, leak(d), expect ? expect(d) : true]); };
    await add("event state", get(`/api/round/${T.code}`, a).then(J), (d) => d.s === 403 && d.error === "sandbox-auth");
    await add("event state with a made-up pass", get(`/api/round/${T.code}?sbx=${"a".repeat(32)}`, a).then(J), (d) => d.s === 403);
    await add("event state with a tester's pass", (async () => { const m = await mint(T.code, STAFF); return J(await get(`/api/round/${T.code}?sbx=${m.pass}`, a)); })(), (d) => d.s === 403);
    await add("live socket", open(T.code).then((o) => ({ s: o.status, _text: JSON.stringify(o.inbox) })), (d) => d.s === 403);
    await add("join-info", get(`/api/outing/${T.code}/join-info`, a).then(J), (d) => d.managed !== true && !d.pub);
    const nf = (d) => d.s === 404 && d.ok === false; // the event does not exist for this caller
    await add("registration resolve (real link)", resolve(T, a), (d) => nf(d) && d.error === "not-open" && !d.event);
    await add("registration sign-up (real link)", signup(T, a, a ? "golf" : "anon"), (d) => nf(d) && !d.regId && !d.locator);
    await add("registration find (real locator)", post("/api/reg/find", a, { orgId: SBO, pub: T.pub, name: MARK }).then(J), (d) => nf(d) && !d.matches && !d.outingName);
    await add("registration walk-up (real locator)", post("/api/reg/walkup", a, { orgId: SBO, pub: T.pub, name: "Walk Upper" }).then(J), nf);
    await add("tournament view", get(`/api/tournament/${TT.code}`, a).then(J), (d) => nf(d) && !d.cfg && !d.live);
    await add("tournament live board with no ticket", live(TT.code, a, null), (d) => d.s !== 101);
    await add("tournament live board with a tester's ticket", live(TT.code, a, TK), (d) => d.s === 403 && /sandbox-auth/.test(d._text));
    await add("tournament self", post(`/api/tournament/${TT.code}/self`, a, {}).then(J), nf);
    await add("tournament register", post(`/api/tournament/${TT.code}/register`, a, { name: "Leak Tester", guestToken: "g".repeat(32), opId: `leak-${a ? "g" : "a"}` }).then(J), nf);
    await add("tournament play", post(`/api/tournament/${TT.code}/play`, a, {}).then(J), nf);
    await add("tournament series", get(`/api/tournament/${TT.code}/series`, a).then(J), nf);
    await add("tournament state", get(`/api/round/${TT.code}`, a).then(J), (d) => d.s === 403 && d.error === "sandbox-auth");
    await add("sponsors", get(`/api/round/${T.code}/sponsors`, a).then(J), (d) => d.s === 403);
    await add("club board", get(`/api/org/${SBO}/board`, a).then(J), (d) => d.s === 401 || d.s === 403);
    await add("club display", get(`/api/org/${SBO}/tv`, a, { "x-tv-key": "nope" }).then(J), (d) => d.s >= 400 || d.ok === false);
    await add("event detail", get(`/api/org/${SBO}/outing/${T.code}/detail`, a).then(J), (d) => d.s >= 400);
    await add("event scoring", get(`/api/org/${SBO}/outing/${T.code}/scoring`, a).then(J), (d) => d.s >= 400);
    await add("pin from the event", post("/api/savehole", a, { lat: 44.5, lng: -88.1, holeNum: 1, par: 4, code: T.code, green: { lat: 44.501, lng: -88.1, src: "tap" } }).then(J), (d) => d.ok === false);
    if (a) await add("upload the event into my history", put("/api/account/round", a, { code: T.code, me: "p1", savedAt: Date.now(), endedAt: Date.now(), courseName: NAME, course: white, players: cfg().players, scores: { p1: { 1: 4 } } }).then(J), (d) => d.s === 403);
    const bad = rows.filter((r) => r[2] || !r[3]);
    ok(rows.length >= 23 && !bad.length, `G: ${rows.length} routes of the test club's event and tournament tried as ${who}: none reads or joins them${bad.length ? " — FAILED: " + bad.map((b) => `${b[0]} (${b[1]}${b[2] ? ", leaks" : ""})`).join("; ") : ""}`);
  }
  { const n = await J(await get(`/api/org/${SBO}/outing/${T.code}/registration`, STAFF)); const cnt = JSON.stringify(n).match(/"registered":(\d+)/);
    ok(n.s === 200 && cnt && Number(cnt[1]) === 0 && !/Leak Tester|Walk Upper/.test(n._text), `G: and none of those attempts left a registration on the test event (${cnt && cnt[0]})`); }
  // an authorised tester: the pass opens it, and the club's own management views still read it
  { const m = await mint(T.code, STAFF); const r = await read(T.code, m.pass, STAFF); const sc = await J(await get(`/api/org/${SBO}/outing/${T.code}/scoring`, STAFF)), dt = await J(await get(`/api/org/${SBO}/outing/${T.code}/detail`, STAFF));
    const sock = await open(T.code, `&sbt=${m.ticket}`); const live = await until(() => gotState(sock), 4000); try { sock.ws && sock.ws.close(); } catch { /* */ }
    ok(m.ok && r.s === 200 && r.outing === true && leak(r) && sock.status === 101 && live, `G: an authorised tester reads the event with an account-bound pass and joins it live (${r.s}, socket ${sock.status})`);
    ok(sc.s === 200 && sc.ok !== false && dt.s === 200, `G: the test club's staff still manage it through the club's own pages (scoring ${sc.s}, detail ${dt.s})`);
    const noPass = await read(T.code, null, STAFF); ok(noPass.s === 403, "G: even a tester's bare request, without a pass, is refused (the pass is what is checked)"); }
  // P13 — EVERY event of the test club is gated by default, wherever it is played: the test club's outing on ordinary
  // ground is closed to a guest and to a signed-in non-tester, and opens for a tester with an account-bound pass.
  { const st = await J(await get(`/api/round/${N.code}`, null)), stG = await J(await get(`/api/round/${N.code}`, GOLF)), ji = await J(await get(`/api/outing/${N.code}/join-info`, null)); const sock = await open(N.code);
    const m = await mint(N.code, STAFF); const rT = m.ok ? await read(N.code, m.pass, STAFF) : { s: 0 }; const mG = await mint(N.code, GOLF);
    try { sock.ws && sock.ws.close(); } catch { /* */ }
    ok(st.s === 403 && st.error === "sandbox-auth" && !st.players && stG.s === 403 && ji.managed !== true && !ji.orgId && !ji.pub && sock.status === 403 && mG.s === 403 && m.s === 200 && rT.s === 200 && rT.outing === true,
      `G: the test club's outing on ordinary ground is closed to a guest and a non-tester and open to a tester with a pass (state ${st.s}/${stG.s}, join-info managed ${ji.managed}, socket ${sock.status}, golfer mint ${mG.s}, tester ${m.s}/${rT.s})`); }
  // control: nothing changes for a guest of an ordinary club's event
  { const st = await J(await get(`/api/round/${O.code}`, null)), ji = await J(await get(`/api/outing/${O.code}/join-info`, null)); const sock = await open(O.code); const live2 = await until(() => gotState(sock), 4000); try { sock.ws && sock.ws.close(); } catch { /* */ }
    const m = await mint(O.code, STAFF);
    ok(st.s === 200 && st.outing === true && Array.isArray(st.players) && ji.ok && ji.managed === true && ji.orgId === ORD && sock.status === 101 && live2 && m.s !== 200, `G: (control) an ordinary club's outing is read and joined by a signed-out guest exactly as before, and has no pass to mint (${st.s}, join-info ${ji.managed}, socket ${sock.status}, mint ${m.s})`); }
  // The recovery switch SANDBOX_EVENTS_GATE=course restores the earlier rule (only events on the test course itself are
  // gated); the test course stays closed under it, and an ordinary club is untouched either way.
  await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWN.id, COURSE_MGMT: "ga", SANDBOX_EVENTS_GATE: "course" }); await mf.ready;
  const N2 = await mkOuting(SBO, STAFF, { name: "Member-Guest two", lat: 43, lng: -88, players: [{ id: "p1", name: "Pat", hcp: 10 }], course: white });
  const O2 = await mkOuting(ORD, GOLF, { name: "Club Day two", courseId: oc.id, courseName: "Ordinary Park Golf Club", lat: 44.2, lng: -88.3, players: [{ id: "p1", name: "Pat", hcp: 10 }], course: white, teeName: "White" });
  const n2 = await J(await get(`/api/round/${N2.code}`, null)), o2 = await J(await get(`/api/round/${O2.code}`, null)), nOld = await J(await get(`/api/round/${N.code}`, null)), tOld = await J(await get(`/api/round/${T.code}`, null));
  ok(N2.code && n2.s === 200 && n2.outing === true && nOld.s === 200 && tOld.s === 403 && tOld.error === "sandbox-auth", `G: with SANDBOX_EVENTS_GATE=course the test club's events on ordinary ground answer a guest as in Package 12, and its event on the test course stays closed (${n2.s}/${nOld.s}/${tOld.s})`);
  ok(O2.code && o2.s === 200 && o2.outing === true, `G: (control) under that switch an ordinary club's event is unchanged (${o2.s})`);
  // ...and back on the default, both of those test-club events are closed again (the gate is decided from the event's
  // organisation every time, not from a flag written when it was created).
  await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWN.id, COURSE_MGMT: "ga" }); await mf.ready;
  { const a1 = await J(await get(`/api/round/${N2.code}`, null)), a2 = await J(await get(`/api/round/${N.code}`, null)), a3 = await J(await get(`/api/round/${O2.code}`, null));
    ok(a1.s === 403 && a1.error === "sandbox-auth" && a2.s === 403 && a3.s === 200, `G: back on the default, a test-club event created while the switch was set is gated like any other (${a1.s}/${a2.s}; ordinary ${a3.s})`); }
}
await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`P12R3 sandbox and account security: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
