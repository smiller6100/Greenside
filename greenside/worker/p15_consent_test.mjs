// Package 15 review corrections — a shared round needs BOTH sides, everywhere the club looks: the staff board, the
// clubhouse TV, the tee display and the reports. Withdrawal by the golfer, removal by staff and the club turning
// "Accept shared rounds" off all end it at once, during play and during a request already under way; turning acceptance
// on again brings nothing back. Names, scores and positions of a shared round never reach the club.
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p15_consent_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true }), base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.env.BUNDLE || process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready;
console.log("P15 review: sharing with a club needs both sides (full worker)");
const J = async (r) => { const t = await r.text(); try { return { ...JSON.parse(t), s: r.status, _t: t }; } catch { return { s: r.status, _t: t }; } };
let n = 0; const fip = () => `198.51.${Math.floor(++n / 250)}.${n % 250 + 1}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = (m, p, a, b, h = {}) => mf.dispatchFetch(base + p, { method: m, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, ...(m === "POST" ? { body: JSON.stringify(b || {}) } : {}) }).then(J);
const post = (p, a, b, h) => call("POST", p, a, b, h), get = (p, a, h) => call("GET", p, a, null, h);
const acct = async (name) => { const d = await post("/api/account/create", null, { name }); return { id: d.accountId, secret: d.secret }; };
const [OWN, HOST, OWN2] = await Promise.all(["Olive Owner", "Hal Host", "Pat Other"].map(acct)), ORG = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId, HILL = (await post("/api/org/create", OWN2, { name: "Lakeside GC" })).orgId;
const PRO = await acct("Pro"); await post(`/api/org/${ORG}/accept`, PRO, { code: (await post(`/api/org/${ORG}/invite`, OWN, { role: "proshop" })).code });
const course = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 })), LOC = { courseName: "Lakeside GC", lat: 43.1234, lng: -88.4321, course };
const KEY = (await post(`/api/org/${ORG}/tv-key`, OWN)).key, KEY2 = (await post(`/api/org/${HILL}/tv-key`, OWN2)).key, accept = (on, a = OWN, org = ORG) => post(`/api/org/${org}/pace-settings`, a, { acceptShared: on });
const sock = async (code, pid, name, group) => { const r = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } }), ws = r.webSocket, box = []; ws.accept(); ws.addEventListener("message", (e) => box.push(JSON.parse(e.data))); const until = async (f) => { for (let i = 0; i < 150; i++) { const m = box.find(f); if (m) return m; await sleep(20); } return null; };
  ws.send(JSON.stringify({ type: "addPlayer", id: pid, name, hcp: 9, group })); const k = await until((m) => m.type === "session" && m.pid === pid); ws.send(JSON.stringify({ type: "identify", pid, sk: k?.sk, rid: 1 })); await until((m) => m.type === "identified");
  return { score: async (h, v = 7) => { ws.send(JSON.stringify({ type: "score", playerId: pid, hole: h, strokes: v })); await sleep(120); }, at: async (lat, lng) => { ws.send(JSON.stringify({ type: "shareStart", id: pid, op: "s1" })); await sleep(80); ws.send(JSON.stringify({ type: "pos", id: pid, op: "s1", lat, lng, hole: 2, acc: 5 })); await sleep(120); } }; };
const day = async (name, who) => { const r = await post("/api/round", HOST, { name, ...LOC, players: [] }); const s = await sock(r.code, "p1", who, "1"); await s.score(1); return { code: r.code, tok: r.adminToken, ...s }; };
const share = (x, on = true, org = ORG) => post(`/api/round/${x.code}/pace-share`, HOST, { orgId: org, token: x.tok, on });
/** What each of the club's views holds of shared rounds: how many, and all of its text. */
const see = async (h = {}, org = ORG, own = OWN, key = KEY) => { const [b, t, d, r] = await Promise.all([get(`/api/org/${org}/board`, own, h), get(`/api/org/${org}/tv`, null, { "x-tv-key": key, ...h }), get(`/api/org/${org}/display`, null, { "x-tv-key": key, ...h }), get(`/api/org/${org}/reports?days=7`, own, h)]);
  return { n: [b.rounds?.length, t.rows?.length, (d.rows || d.board?.rows || d.groups || []).length, r.report?.events?.length], ok: b.ok && t.ok && d.ok && r.ok, text: b._t + t._t + d._t + r._t, b, d }; };
const VIEWS = "board, TV, display, reports", none = (v) => v.ok && v.n.every((x) => x === 0), prog = async (code) => { const ns = await mf.getDurableObjectNamespace("GOLF_ROUND"); return J(await ns.get(ns.idFromName(code)).fetch("https://do/progress")); };

const A = await day("Dawn patrol", "Zara Zimmer"), B = await day("Late nine", "Yuri Young");
ok((await share(A)).s === 403 && none(await see()) && !(await prog(A.code)).attach, "a club that has not said it accepts gets nothing, and the round keeps no link to it");
ok((await accept(true, PRO)).s === 403, "pro shop staff cannot decide that for the club"); ok((await accept(true)).paceOpen === true && none(await see()), "accepting brings in no round by itself");
ok((await share(A)).ok && (await share(B)).ok, "two hosts share"); await A.score(2); await B.score(2); await A.at(43.12777, -88.43777);
let v = await see(); ok(v.ok && v.n.every((x) => x === 2), `control: both are in every view (${VIEWS}: ${v.n})`);
ok(!/Zara|Zimmer|Yuri|Young|Dawn patrol|Late nine|43\.1277|88\.4377/.test(v.text) && v.b.rounds.every((x) => !Object.keys(x.positions || {}).length) && ![A.code, B.code].some((c) => v.text.includes(`"${c}"`)), "no name, round name, position or code of a shared round is in any of them");
ok(v.b.rounds.every((x) => Object.values(x.state?.scores || {}).every((c) => Object.values(c).every((s) => s === 0))) && !/"strokes"/.test(v.text), "and no score");
await post(`/api/org/${ORG}/ranger`, OWN, { code: v.b.rounds[0].code, group: "1", hole: 2, action: "contacted" });

// the golfer stops, in the middle of play
ok((await share(A, false)).ok, "the host stops sharing during play"); await A.score(3); v = await see(); ok(v.ok && v.n.every((x) => x === 1), `gone from every view although play goes on (${v.n})`);
ok((await share(A)).ok, "and may share again"); await A.score(4); ok((await see()).n.every((x) => x === 2), "back in every view");

// the club stops accepting while a read is under way: each view in turn
for (const [name, read] of [["board", (h) => get(`/api/org/${ORG}/board`, OWN, h).then((r) => [r, r.rounds?.length])], ["TV", (h) => get(`/api/org/${ORG}/tv`, null, { "x-tv-key": KEY, ...h }).then((r) => [r, r.rows?.length])], ["display", (h) => get(`/api/org/${ORG}/display`, null, { "x-tv-key": KEY, ...h }).then((r) => [r, r.rows?.length ?? r.groups?.length ?? r.board?.rows?.length])], ["reports", (h) => get(`/api/org/${ORG}/reports?days=7`, OWN, h).then((r) => [r, r.report?.events?.length])]]) {
  await accept(true); await share(A); await share(B); await A.score(5); await B.score(5); const [, was] = await read({}); const [r, now] = await read({ "x-test-midflight-close": OWN.id }); ok(was === 2 && r.ok && now === 0, `${name}: acceptance turned off while it was being read: the shared rounds are already out of that answer (${was} -> ${now})`);
  v = await see(); ok(none(v), `${name}: and out of every view after it (${v.n})`);
}
// switched off plainly
await accept(true); await share(A); await share(B); await A.score(6); const off = await accept(false); ok(off.ok && off.paceOpen === false && off.ended === 2 && !off._t.includes(A.code) && !off._t.includes(B.code), `turning it off ends both shares and says how many, not which (${off._t.slice(0, 160)})`);
v = await see(); ok(none(v), `nothing shared is left in any view (${VIEWS}: ${v.n})`); const g = await get(`/api/org/${ORG}/get`, OWN); ok(!g.paceLinks?.length && g.paceOpen === false, "nor in the club's own list");
{ const [a, b] = [await prog(A.code), await prog(B.code)]; ok(!a.attach && !b.attach && !Object.keys(a.groups || {}).length && !Object.keys(b.groups || {}).length, "each round has stopped recording pace for the club"); }
{ const k = await get(`/api/org/${ORG}/get`, OWN); ok(!Object.keys(k.ranger || {}).length && !Object.keys(k.rangerSeen || {}).length, "the ranger marks on it are gone too"); }
ok((await post(`/api/org/${ORG}/ranger`, OWN, { code: A.code, group: "1", hole: 2, action: "contacted" })).s !== 200, "staff cannot mark a round that is no longer shared");
ok((await share(A)).s === 403 && none(await see()), "a new share is refused while it is off");
await accept(true); await A.score(7); v = await see(); ok(none(v), `turning it on again brings nobody back (${v.n})`); ok((await share(A)).ok, "a golfer who wants to shares again"); await A.score(8); ok((await see()).n.every((x) => x === 1), "and only that one is seen");
ok((await accept(true)).ended === 0 && (await see()).n.every((x) => x === 1), "saving the settings while it stays on ends nothing");
// another club with the same name and course
v = await see({}, HILL, OWN2, KEY2); ok(none(v), "a club with the same name sees nothing of it"); await accept(true, OWN2, HILL); ok(none(await see({}, HILL, OWN2, KEY2)), "nor once it accepts shared rounds itself");
await share(A, false); await accept(true, OWN2, HILL); await share(A, true, HILL); await accept(false); ok((await prog(A.code)).attach?.orgId === HILL, "one club switching off leaves a share with another club alone");
// the club's own event does not depend on it
const oc = await post(`/api/org/${ORG}/outing`, OWN, { name: "Member Guest", customCard: { reason: "test scorecard" }, ...LOC, players: [{ id: "m1", name: "Ona", hcp: 4, group: "1" }] }); v = await get(`/api/org/${ORG}/board`, OWN); ok(oc.code && v.rounds?.some((r) => r.code === oc.code), "the club's own outing is on its board whatever the setting");

console.log(`P15 review consent: ${pass} passed, ${fail} failed`); await mf.dispose(); process.exit(fail ? 1 : 0);
