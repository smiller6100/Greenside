// WS-F — course intelligence phase 3, full worker (real worker/index.ts + GolfRound + CupEvent + Organization
// in workerd): physical observations (ranger sightings) as their own provenance; consent withdrawal removes
// access immediately and purges / de-identifies club-side records (ranger marks, sightings, audit rows,
// tracking numbers) and the round's stamps; staff removal detaches the round; GPS consent withdrawal deletes
// GPS-derived arrival stamps; TV display link rotation / disable; concurrent tracking assignment; reports carry
// per-section sample counts and confidence and never call score timing measured.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/p5_intel3_routes_test.mjs
import mfpkg from "miniflare";
import { createHash, createHmac } from "node:crypto";
// [INTEL-NAV] shared projections reach staff under a per-club alias, never their code (the code opens the event).
// [INTEL8] staff aliases are HMAC(club key, code); the club key lives in that club's Org DO (worker-internal), so the
// test reads it there once (loadAL) — it cannot be computed from the code and club id any more.
const ALK = {};
const AL = (o, c) => { if (!ALK[o]) throw new Error("alias key not loaded for " + o); return "S" + createHmac("sha256", Buffer.from(ALK[o], "hex")).update(`pace-alias:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase(); };
const AL_LEGACY = (o, c) => "S" + createHash("sha256").update(`pace-alias:${o}:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase();
const loadAL = async (o) => { const NS = await mf.getDurableObjectNamespace("ORG"); ALK[o] = (await (await NS.get(NS.idFromName(o)).fetch("https://do/alias-key", { method: "POST" })).json()).key; };
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", PLATFORM_OWNERS: "" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `198.18.0.${(++ip) % 250 + 1}`;
const post = (p, a, b, extra = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...extra }, body: JSON.stringify(b || {}) });
const get = (p, a, extra = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
async function sock(code, ident, add) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  if (add) {
    ws.send(JSON.stringify({ type: "addPlayer", id: add.id, name: add.name, hcp: 10, group: add.group }));
    const sess = await waitFor((m) => m.type === "session" && m.pid === add.id);
    ws.send(JSON.stringify({ type: "identify", pid: add.id, sk: sess?.sk, rid: 1 }));
  } else ws.send(JSON.stringify({ type: "identify", ...ident, rid: 1 }));
  await waitFor((m) => m.type === "identified" || m.type === "state");
  return { ws, inbox, waitFor };
}

console.log("WS-F — course intelligence phase 3 routes (full worker)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Lakeside" }))).orgId;
await loadAL(org); // [INTEL8]
const P = await member(org, A, "proshop"), V = await member(org, A, "viewer");
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const board = async (a = A) => J(await get(`/api/org/${org}/board`, a));

// ---------------- outing: physical observation (ranger sighting) ----------------
const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Member Outing", courseName: "Lakeside", customCard: { reason: "test scorecard" }, lat: 44.1, lng: -88.2, course, players: [] }))).code;
await post(`/api/org/${org}/outing/${code}/schedule`, A, { startsAt: Date.now() - 40 * 60000, tz: "America/Chicago" });
const amy = await sock(code, null, { id: "pAmy", name: "Amy Lee", group: "1" });
const bo = await sock(code, null, { id: "pBo", name: "Bo Park", group: "2" });
amy.ws.send(JSON.stringify({ type: "score", playerId: "pAmy", hole: 1, strokes: 4 }));
await sleep(200);
let r = await J(await post(`/api/org/${org}/ranger`, P, { code, group: "1", action: "seen", hole: 3 }));
ok(r.ok && r.seen?.hole === 3 && r.seen.at > 0, "pro-shop records a sighting: group 1 seen on hole 3");
ok((await J(await post(`/api/org/${org}/ranger`, V, { code, group: "1", action: "seen", hole: 3 }))).s === 403, "viewer cannot record a sighting");
ok((await J(await post(`/api/org/${org}/ranger`, P, { code, group: "1", action: "seen", hole: 0 }))).error === "bad-hole", "a sighting needs a real hole number");
let b = await board();
ok(b.seen?.[`${code}:1`]?.hole === 3, "staff board carries the sighting");
let tv = await J(await get(`/api/org/${org}/tv`, V));
const tvTxt = JSON.stringify(tv);
const row1 = tv.rows.find((x) => x.no === b.tv[`${code}:1`]);
ok(row1 && row1.hole === 3, `TV shows the observed hole for the sighted group (${JSON.stringify(row1)})`);
ok(!/seen|observed|Amy|Bo Park|pAmy|"by"/.test(tvTxt.replace(/"club":"[^"]*"/, "")) && Object.keys(row1).sort().join() === "est,hole,kind,no,pace,status,thru", "ADVERSARIAL: the TV payload shape is unchanged (no sighting, staff or golfer data)");
let rp = await J(await get(`/api/org/${org}/reports?days=7`, V));
ok(rp.ok && rp.report.ranger.sightings === 1 && [].concat(rp.report.provenance.ranger).includes("observed"), "report counts the staff sighting and labels its provenance observed");
for (const sec of ["rounds", "playWait", "spacing", "ranger"]) ok(typeof rp.report[sec].n === "number" || typeof rp.report[sec].evaluated === "number", `report section ${sec} carries a sample count`);
ok(["rounds", "playWait", "spacing", "ranger"].every((sec) => ["good", "partial", "low", "none"].includes(rp.report[sec].conf)), "every report section carries a confidence level");
ok(!/measured playing|measured waiting/i.test(JSON.stringify(rp)), "report never calls score timing measured playing or waiting time");

// ---------------- GPS consent withdrawal deletes GPS-derived arrival stamps ----------------
amy.ws.send(JSON.stringify({ type: "shareStart", id: "pAmy", op: "s1" }));
const ack = await amy.waitFor((m) => m.type === "shareAck");
amy.ws.send(JSON.stringify({ type: "pos", id: "pAmy", lat: 44.101, lng: -88.201, acc: 6, hole: 2, gen: ack?.gen, age: 1000 }));
await sleep(250);
let pg = (await board()).rounds.find((x) => x.code === code)?.progress?.["1"];
ok(pg?.h?.["2"]?.gf > 0 && pg.h["1"]?.c > 0, "consented accurate fix stamps a GPS arrival on hole 2 (score stamps on hole 1)");
amy.ws.send(JSON.stringify({ type: "posClear", id: "pAmy", op: "c1", gen: ack?.gen }));
await amy.waitFor((m) => m.type === "clearAck");
await sleep(200);
b = await board();
pg = b.rounds.find((x) => x.code === code)?.progress?.["1"];
ok(pg && !Object.values(pg.h).some((h) => h.gf || h.gl), `GPS withdrawal deleted every GPS-derived arrival stamp of the group (${JSON.stringify(pg)})`);
ok(pg.h["1"]?.c > 0, "score submission stamps stay (they come from scoring, not location sharing)");
ok(!b.rounds.find((x) => x.code === code)?.positions?.pAmy, "the stored fix is gone too");

// ---------------- shared everyday round: withdrawal purges club-side records ----------------
await post(`/api/org/${org}/pace-settings`, A, { acceptShared: true });
const rr = await J(await post("/api/round", null, { name: "Weekend four", courseName: "Lakeside", customCard: { reason: "test scorecard" }, lat: 44.1, lng: -88.2, course, players: [{ id: "pS", name: "Sam Smith", hcp: 8 }] }));
const RC = rr.code, HOST = rr.adminToken;
const host = await sock(RC, { pid: "pS", token: HOST });
ok((await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST }))).ok, "host shares the everyday round");
host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 1, strokes: 5 }));
await sleep(200);
ok((await J(await post(`/api/org/${org}/ranger`, P, { code: RC, group: "—", action: "contacted" }))).ok, "ranger contacts the shared group");
ok((await J(await post(`/api/org/${org}/ranger`, P, { code: RC, group: "—", action: "seen", hole: 2 }))).ok, "ranger records a sighting of the shared group");
b = await board();
const tvNo = b.tv[`${AL(org, RC)}:—`];
ok(tvNo >= 101 && b.ranger[`${AL(org, RC)}:—`] && b.seen[`${AL(org, RC)}:—`], `shared group has a tracking number (${tvNo}), a contact mark and a sighting`);
const TVK = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
const tvBefore = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": TVK }));
ok(tvBefore.rows.some((x) => x.no === tvNo), "the shared group is on the public TV before withdrawal");
r = await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, on: false }));
ok(r.ok && r.shared === false, "host withdraws consent");
// immediately: board, TV and reports no longer read it
b = await board();
ok(!b.rounds.some((x) => x.code === AL(org, RC)), "withdrawal: the round is off the staff board at once");
ok(!Object.keys(b.ranger || {}).some((k) => k.startsWith(AL(org, RC) + ":")) && !Object.keys(b.seen || {}).some((k) => k.startsWith(AL(org, RC) + ":")), "withdrawal: the club's contact mark and sighting for that round are deleted");
ok(!Object.keys(b.tv || {}).some((k) => k.startsWith(AL(org, RC) + ":")), "withdrawal: no tracking-number entry links to the round any more");
const tvAfter = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": TVK }));
ok(tvAfter.ok && !tvAfter.rows.some((x) => x.no === tvNo), "withdrawal: the group is off the public TV at once");
rp = await J(await get(`/api/org/${org}/reports?days=7`, V));
ok(!rp.report.events.some((e) => e.code === AL(org, RC)), "withdrawal: the round is out of reports");
const ORGNS = await mf.getDurableObjectNamespace("ORG");
const ostub = ORGNS.get(ORGNS.idFromName(org));
const audit = (await J(await ostub.fetch("https://do/ranger-audit", { headers: { "x-actor": A.id } }))).audit || [];
ok(!JSON.stringify(audit).includes(RC), "withdrawal: audit rows no longer name the round (de-identified)");
ok(audit.filter((a) => a.code === "WITHDRAWN").length === 2 && audit.filter((a) => a.code === "WITHDRAWN").every((a) => a.group === "-" && a.hole === undefined && a.by), "withdrawal: the two staff actions stay as anonymous WITHDRAWN rows (time + staff actor kept, round/group/hole dropped)");
const GR = await mf.getDurableObjectNamespace("GOLF_ROUND");
const prog = await J(await GR.get(GR.idFromName(RC)).fetch("https://do/progress"));
ok(prog.ok && Object.keys(prog.groups).length === 0 && !prog.attach, "withdrawal: the round's own stamps and consent record are deleted");
// the freed number is NOT handed to a new group while it may still be on a screen
const newCodes = [];
for (let i = 0; i < 3; i++) { const c = (await J(await post(`/api/org/${org}/outing`, A, { name: "Fill " + i, courseName: "Lakeside", customCard: { reason: "test scorecard" }, lat: 44.1, lng: -88.2, course, players: [] }))).code; newCodes.push(c); await post(`/api/org/${org}/outing/${c}/schedule`, A, { startsAt: Date.now() - 10 * 60000, tz: "America/Chicago" }); }
for (const c of newCodes) { const s = await sock(c, null, { id: "p" + c, name: "Golfer " + c, group: "1" }); s.ws.send(JSON.stringify({ type: "score", playerId: "p" + c, hole: 1, strokes: 4 })); await sleep(120); try { s.ws.close(); } catch { /* */ } }
b = await board();
const nowNums = Object.values(b.tv);
ok(newCodes.every((c) => b.tv[`${c}:1`] >= 101) && !nowNums.includes(tvNo), `the withdrawn group's number stays reserved (tombstone), not reused (${tvNo} vs ${nowNums.join(",")})`);
ok(new Set(nowNums).size === nowNums.length, "every active group still has a unique number");

// ---------------- staff removal detaches the round (stamps deleted at the round) ----------------
ok((await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST }))).ok, "host shares again");
host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 2, strokes: 4 }));
await sleep(200);
ok(Object.keys((await J(await GR.get(GR.idFromName(RC)).fetch("https://do/progress"))).groups).length === 1, "new stamps recorded after re-sharing");
r = await J(await post(`/api/org/${org}/pace-links`, P, { code: RC }));
ok(r.ok && r.removed?.code === AL(org, RC), "pro-shop removes the shared round");
const prog2 = await J(await GR.get(GR.idFromName(RC)).fetch("https://do/progress"));
ok(Object.keys(prog2.groups).length === 0 && !prog2.attach, "staff removal ends recording: the round's attachment and stamps for this club are deleted");
host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 3, strokes: 4 }));
await sleep(150);
ok(Object.keys((await J(await GR.get(GR.idFromName(RC)).fetch("https://do/progress"))).groups).length === 0, "no further stamps are recorded after removal");
// detach-org only acts for the club the round is attached to
const X = await acct("Other");
const org2 = (await J(await post("/api/org/create", X, { name: "Hilltop" }))).orgId;
await post(`/api/org/${org2}/pace-settings`, X, { acceptShared: true });
ok((await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org2, token: HOST }))).ok, "host shares with a different club");
const d0 = await J(await GR.get(GR.idFromName(RC)).fetch("https://do/pace-detach-org", { method: "POST", body: JSON.stringify({ orgId: org }) }));
ok(d0.ok && d0.detached === false && (await J(await GR.get(GR.idFromName(RC)).fetch("https://do/progress"))).attach?.orgId === org2, "a club that is not the round's club cannot detach it");
ok((await mf.dispatchFetch(`${base}/api/round/${RC}/pace-detach-org`, { method: "POST", body: "{}" })).status !== 200 || (await J(await GR.get(GR.idFromName(RC)).fetch("https://do/progress"))).attach?.orgId === org2, "the detach path is not reachable through the public round route");

// ---------------- Cup: staff removal detaches it too ----------------
const CREATOR = await acct("Cup Creator"); // P10-A: creating a Cup requires a signed-in account
const cc = await J(await post("/api/cup/create", CREATOR, { name: "Club Cup", course: { customCard: { reason: "test scorecard" }, name: "Lakeside", lat: 44.1, lng: -88.2, holes: course }, roster: [{ id: "a1", name: "Ann", hcp: 5, team: "A" }, { id: "b1", name: "Bob", hcp: 6, team: "B" }] }));
ok((await J(await post(`/api/cup/${cc.code}/pace-share`, null, { orgId: org, token: cc.adminToken }))).ok, "commissioner shares the Cup");
ok((await J(await post(`/api/org/${org}/pace-links`, P, { code: cc.code }))).ok, "pro-shop removes the Cup");
const CE = await mf.getDurableObjectNamespace("CUP_EVENT");
ok(!(await J(await CE.get(CE.idFromName(cc.code)).fetch("https://do/pace-progress"))).attach, "staff removal detaches the Cup (no attachment left)");

// ---------------- TV: display link lifecycle + concurrent assignment ----------------
const k1 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": TVK }))).s === 403, "creating a new display link revokes the previous one");
const k2 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k1 }))).s === 403 && (await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 }))).ok, "rotation: the old link stops working, the new one works");
ok((await J(await post(`/api/org/${org}/tv-key`, V, {}))).s === 403, "a viewer cannot rotate the display link");
ok((await J(await post(`/api/org/${org}/tv-key`, P, { action: "disable" }))).ok && (await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 }))).s === 403, "turning the display link off revokes it");
// concurrent assignment straight at the registry: overlapping new keys from many callers, no duplicates
const keys = Array.from({ length: 40 }, (_, i) => `CONC${i % 20}:${i % 3}`);
const outs = await Promise.all(Array.from({ length: 10 }, async (_, i) => J(await ostub.fetch("https://do/tv-assign", { method: "POST", body: JSON.stringify({ keys: keys.slice(i * 2, i * 2 + 20) }) }))));
const merged = {};
let consistent = true;
for (const o of outs) for (const [k, n] of Object.entries(o.map || {})) { if (merged[k] != null && merged[k] !== n) consistent = false; merged[k] = n; }
ok(consistent, "concurrent assignment: every caller sees the same number for the same group");
const vals = Object.values(merged);
ok(vals.length === new Set(keys.slice(0, 38)).size && new Set(vals).size === vals.length, `concurrent assignment: no number given to two groups (${vals.length} groups)`);

for (const s of [amy, bo, host]) { try { s.ws.close(); } catch { /* */ } }
await mf.dispose();
console.log(`WS-F course intelligence routes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
