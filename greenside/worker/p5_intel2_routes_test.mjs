// F2 — course intelligence phase 2, full worker (real worker/index.ts + GolfRound + CupEvent + League +
// Organization in workerd): rounds shared with a club (everyday host consent, league label, Ryder Cup
// commissioner consent) with two-sided consent, org ownership and sandbox isolation; tournaments on the board;
// source labels on board / TV / reports; pace-only board view (no names, scores or coordinates); consent
// withdrawal deletes stamps; ranger on a shared round; report source filter + scoring statistics; TV
// robustness (parallel polls, key rotation, wrong-key rate limit, constant-time key check, no key echo).
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/p5_intel2_routes_test.mjs
import { seedCourse } from "./_seed.mjs";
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
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b, extra = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...extra }, body: JSON.stringify(b || {}) });
const get = (p, a, extra = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }

console.log("F2 — course intelligence phase 2 routes (full worker)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Riverside" }))).orgId;
await loadAL(org); // [INTEL8]
const P = await member(org, A, "proshop"), V = await member(org, A, "viewer");
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const board = async (a = A) => J(await get(`/api/org/${org}/board`, a));

// ---------------- everyday round shared by its host ----------------
await seedCourse(mf, { name: "Riverside", lat: 43.07, lng: -89.4, holes: course });
const rr = await J(await post("/api/round", null, { name: "Sam's Saturday", courseName: "Riverside", lat: 43.07, lng: -89.4, course, players: [{ id: "pS", name: "Sam Smith", hcp: 8 }, { id: "pT", name: "Tia Toms", hcp: 14 }] }));
const RC = rr.code, HOST = rr.adminToken;
ok(RC && HOST, "everyday round created");
async function sock(code, pid) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  ws.send(JSON.stringify({ type: "identify", pid, token: HOST, rid: 1 }));
  await waitFor((m) => m.type === "identified" || m.type === "state");
  return { ws, inbox, waitFor };
}
const host = await sock(RC, "pS");
// before sharing: scores are NOT recorded as progression
host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 1, strokes: 5 }));
await sleep(200);
const share = (b, extra) => post(`/api/round/${RC}/pace-share`, null, { orgId: org, token: HOST, ...b }, extra);
let r = await J(await share({}));
ok(r.s === 403 && r.error === "not-accepting", "club that does not accept shared rounds refuses (two-sided consent; off by default)");
ok((await J(await post(`/api/org/${org}/pace-settings`, V, { acceptShared: true }))).s === 403, "viewer cannot open the club to shared rounds");
ok((await J(await post(`/api/org/${org}/pace-settings`, A, { targetMin18: 240, acceptShared: true }))).paceOpen === true, "owner turns on 'accept shared rounds'");
const info = await J(await get(`/api/org/${org}/pace-share-info`));
ok(info.ok && info.open && info.club === "Riverside" && !("env" in info), "public share info: club name only");
r = await J(await share({ token: "WRONG" + HOST.slice(5) }));
ok(r.s === 403 && r.error === "host-only", "a non-host (wrong host token) cannot share the round");
r = await J(await share({}));
ok(r.ok && r.shared && r.club === "Riverside", "host shares the round with the club");
let b = await board();
let rnd = b.rounds.find((x) => x.code === AL(org, RC));
ok(rnd && rnd.src === "everyday" && rnd.paceOnly, "shared round is on the staff board, labelled Everyday group");
const bj = JSON.stringify(rnd);
ok(!/Sam|Smith|Tia|Toms|Saturday|pS|pT|"lat":43\.07\d|hcp/.test(bj.replace(/"courseName":"[^"]*"/, "")) && Object.keys(rnd.positions).length === 0, "ADVERSARIAL: board carries no golfer names, ids, round name, handicaps or positions for a shared round");
ok(Object.keys(rnd.progress || {}).length === 0, "nothing recorded before the host shared (consent is not retroactive)");
host.ws.send(JSON.stringify({ type: "score", playerId: "pS", hole: 2, strokes: 4 }));
host.ws.send(JSON.stringify({ type: "score", playerId: "pT", hole: 2, strokes: 5 }));
await sleep(250);
rnd = (await board()).rounds.find((x) => x.code === AL(org, RC));
const pg = rnd.progress?.["—"];
ok(pg?.h?.["2"]?.s > 0 && pg.h["2"].c >= pg.h["2"].s, `score submissions recorded for the ungrouped everyday group (${JSON.stringify(pg)})`);
ok(rnd.state.scores.g1["2"] === 0 && rnd.state.scores.g2["2"] === 0, "pace-only view keeps which holes were scored, never the scores");
// GPS is never recorded as progression for a shared round
host.ws.send(JSON.stringify({ type: "shareStart", id: "pS", op: "s1" }));
const sack = await host.waitFor((m) => m.type === "shareAck");
host.ws.send(JSON.stringify({ type: "pos", id: "pS", lat: 43.071, lng: -89.401, acc: 5, hole: 3, gen: sack?.gen, age: 1000 }));
await sleep(250);
rnd = (await board()).rounds.find((x) => x.code === AL(org, RC));
ok(!rnd.progress["—"].h["3"] && Object.keys(rnd.positions).length === 0, "a shared round's GPS stays with the group: no GPS stamps, no coordinates on the club board");
// TV
const tv = await J(await get(`/api/org/${org}/tv`, V));
const trow = tv.rows.find((x) => x.kind === "Everyday group");
ok(trow && trow.no >= 101 && trow.hole === 3 && trow.est === false, `TV shows the shared group under its tracking number with a generic kind (${JSON.stringify(trow)})`);
ok(!/Sam|Tia|Saturday|pS|RC/.test(JSON.stringify(tv).replace(/"club":"[^"]*"/, "")), "ADVERSARIAL: TV payload has nothing identifying the shared group");
// ranger on a shared round
ok((await J(await post(`/api/org/${org}/ranger`, P, { code: RC, group: "—", action: "contacted" }))).ok, "ranger can mark a shared group contacted");
// reports + scoring (aggregates only)
let rp = await J(await get(`/api/org/${org}/reports?days=7`, V));
ok(rp.ok && rp.report.events.some((e) => e.src === "everyday") && Array.isArray(rp.scoring?.holes), "report includes the shared round and a scoring block");
ok(!/Sam|Tia|pS|pT/.test(JSON.stringify(rp.scoring)), "scoring output is aggregate only");
rp = await J(await get(`/api/org/${org}/reports?days=7&src=outing`, V));
ok(rp.ok && rp.sources.join() === "outing" && !rp.report.events.some((e) => e.src === "everyday"), "source filter: outings only excludes the everyday round");
// withdraw consent: stamps deleted, club link gone
r = await J(await share({ on: false }));
ok(r.ok && r.shared === false, "host stops sharing");
b = await board();
ok(!b.rounds.some((x) => x.code === AL(org, RC)) && !(b.paceLinks || []).some((l) => l.code === AL(org, RC)), "withdrawn round disappears from the board and the club's list");
r = await J(await share({}));
rnd = (await board()).rounds.find((x) => x.code === AL(org, RC));
ok(rnd && Object.keys(rnd.progress || {}).length === 0, "withdrawal deleted every recorded stamp (re-sharing starts empty)");
// staff removal: round consent stays, club no longer reads it
ok((await J(await post(`/api/org/${org}/pace-links`, V, { code: RC }))).s === 403, "viewer cannot remove a shared round");
ok((await J(await post(`/api/org/${org}/pace-links`, P, { code: RC }))).ok && !(await board()).rounds.some((x) => x.code === AL(org, RC)), "pro-shop removes a shared round from the board");
// org ownership: a link only counts while the ROUND's own consent names this club
const X = await acct("Other");
const org2 = (await J(await post("/api/org/create", X, { name: "Hilltop" }))).orgId;
await loadAL(org2); // [INTEL8]
ok(AL(org, RC) !== AL(org2, RC) && ALK[org] !== ALK[org2], "[INTEL8] two clubs hold independent alias keys: the same round has unrelated aliases at each club");
await post(`/api/org/${org2}/pace-settings`, X, { acceptShared: true });
ok((await J(await share({}))).ok && (await J(await post(`/api/round/${RC}/pace-share`, null, { orgId: org2, token: HOST }))).ok, "host moves the share to another club");
ok(!(await board()).rounds.some((x) => x.code === AL(org, RC)), "the first club's stale link no longer reads the round (consent re-verified per read)");
ok((await J(await get(`/api/org/${org2}/board`, X))).rounds.some((x) => x.code === AL(org2, RC)), "the round now feeds only the club it names");

// ---------------- league round: labelled League after a verified league submission ----------------
const CREATOR = await acct("League Creator"); // P10-A: creating a league/Cup requires a signed-in account
const lc = await J(await post("/api/league/create", CREATOR, { name: "Thursday" }));
const LADM = { "x-league-admin": lc.adminSecret, ...auth(CREATOR) }; // P10-A: the creator account is the commissioner
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const se = await J(await post(`/api/league/${lc.code}/admin`, null, { op: "season.save", season: { name: "S", start: addDays(today, -10), end: addDays(today, 30), format: "gross", points: [10, 8], participation: 1 } }, LADM));
const sid = se.seasons?.[0]?.id;
await post(`/api/league/${lc.code}/admin`, null, { op: "event.save", event: { seasonId: sid, date: today, holes: 9 } }, LADM);
const lr = await J(await post("/api/round", null, { name: "League night", courseName: "Riverside", lat: 43.07, lng: -89.4, course, players: [{ id: "q1", name: "Lee One", hcp: 5 }] }));
const LEE = await acct("Lee One"); // P10-A2: self-service joining needs a verified GS2 account; each golfer signs up, and (P10-D) acts with token + account.
const LJ = await J(await post(`/api/league/${lc.code}/join`, LEE, { name: "Lee One", hcp: 5 }));
ok((await J(await post(`/api/round/${lr.code}/pace-share`, null, { orgId: org, token: lr.adminToken }))).ok, "league golfer shares the round with the club");
let lrnd = (await board()).rounds.find((x) => x.code === AL(org, lr.code));
ok(lrnd?.src === "everyday", "before the league accepts it, the round is an everyday group");
// WS-LG: the league now files only a finished card (every hole on the round's authoritative card), so Lee plays all
// nine first. Before this the test filed a card with no scores at all, which the league accepted as "incomplete".
{ const lws = (await mf.dispatchFetch(`${base}/api/round/${lr.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; lws.accept();
  PARS.forEach((p, i) => lws.send(JSON.stringify({ type: "score", playerId: "q1", hole: i + 1, strokes: p })));
  for (let i = 0; i < 300; i++) { const st = await J(await get(`/api/round/${lr.code}`)); if (Object.keys((st.state || st).scores?.q1 || {}).length >= PARS.length) break; await sleep(20); }
  try { lws.close(); } catch { /* */ } }
const sub = await J(await post(`/api/league/${lc.code}/submit`, null, { roundCode: lr.code, localDate: today, asPlayerId: "q1", roundToken: lr.adminToken }, { "x-league-token": LJ.memberToken, ...auth(LEE) }));
await sleep(200);
lrnd = (await board()).rounds.find((x) => x.code === AL(org, lr.code));
ok(sub.s === 200 && lrnd?.src === "league" && /League round/.test(lrnd.name), `after a verified league submission the round is labelled League (${sub.s} ${lrnd?.src})`);

// ---------------- Ryder Cup shared by its commissioner ----------------
const cc = await J(await post("/api/cup/create", CREATOR, { name: "Club Cup", course: { name: "Riverside", lat: 43.07, lng: -89.4, holes: course }, roster: [{ id: "a1", name: "Ann", hcp: 5, team: "A" }, { id: "b1", name: "Bob", hcp: 6, team: "B" }] }));
const CUPC = cc.code, CTOK = cc.adminToken;
const cws = await (async () => {
  const res = await mf.dispatchFetch(`${base}/api/cup/${CUPC}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  return { ws, inbox, last: () => [...inbox].reverse().find((m) => m.type === "state")?.state };
})();
await sleep(150);
cws.ws.send(JSON.stringify({ type: "sessionAdd", token: CTOK, name: "Singles", format: "singles" }));
await sleep(150);
let cst = cws.last();
const sessId = cst?.sessions?.[0]?.id;
cws.ws.send(JSON.stringify({ type: "matchAdd", token: CTOK, sessionId: sessId, sideA: ["a1"], sideB: ["b1"] }));
await sleep(150);
cst = cws.last();
const mid = cst?.matches?.[0]?.id;
ok(sessId && mid, `Cup has a session and a singles match (${sessId}, ${mid})`);
ok((await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: "nope" }))).s === 403, "only the commissioner can share a Cup");
ok((await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: CTOK }))).ok, "commissioner shares the Cup with the club");
cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: mid, slot: "a1", hole: 0, value: 4, reqId: "r1" }));
cws.ws.send(JSON.stringify({ type: "score", token: CTOK, matchId: mid, slot: "b1", hole: 0, value: 5, reqId: "r2" }));
await sleep(250);
b = await board();
const crnd = b.rounds.find((x) => x.code === AL(org, CUPC));
ok(crnd && crnd.src === "cup" && crnd.progress?.[mid]?.h?.["1"]?.c > 0, `Cup match progression recorded and on the board (${JSON.stringify(crnd?.progress)})`);
ok(!/Ann|Bob|"a1"|"b1"/.test(JSON.stringify(crnd)), "ADVERSARIAL: Cup board view carries no player names or roster ids");
ok(b.tv[`${AL(org, CUPC)}:${mid}`] >= 101, "Cup match gets a tracking number");
ok((await mf.dispatchFetch(`${base}/api/cup/${CUPC}/pace-progress`)).status !== 200 || !(await (await mf.dispatchFetch(`${base}/api/cup/${CUPC}/pace-progress`)).text()).includes("cprog"), "Cup progression is not reachable through the public Cup route");
ok((await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: org, token: CTOK, on: false }))).ok && !(await board()).rounds.some((x) => x.code === AL(org, CUPC)), "commissioner stops sharing: the Cup leaves the board");

// ---------------- tournaments feed the board with their own label ----------------
const MG = await member(org, A, "manager");
const tc = await J(await post(`/api/org/${org}/tournament`, MG, { cfg: { name: "Club Championship", startsAt: Date.now() + 3600000 } }));
b = await board();
ok(tc.ok && b.rounds.some((x) => x.code === tc.code && x.src === "tournament" && !x.paceOnly), "an org tournament is on the board, labelled Tournament (owned, not pace-only)");

// ---------------- sandbox isolation: a test-env club never receives a production round ----------------
const ORGNS = await mf.getDurableObjectNamespace("ORG");
const tstub = ORGNS.get(ORGNS.idFromName("iso-test-club"));
await tstub.fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: "iso-test-club", name: "Sandbox", ownerAccountId: A.id, env: "test" }) });
await tstub.fetch("https://do/pace-settings", { method: "POST", headers: { "x-actor": A.id, "content-type": "application/json" }, body: JSON.stringify({ acceptShared: true }) });
const sx = await J(await post(`/api/round/${lr.code}/pace-share`, null, { orgId: "iso-test-club", token: lr.adminToken }));
ok(sx.s === 403 && sx.error === "env", "a production everyday round cannot be shared with a test (sandbox) club");
ok((await J(await post(`/api/cup/${CUPC}/pace-share`, null, { orgId: "iso-test-club", token: CTOK }))).error === "env", "a Cup cannot be shared with a sandbox club");

// ---------------- TV robustness ----------------
const k1 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
// concurrent board / TV polls never disagree or double-assign
const polls = await Promise.all(Array.from({ length: 8 }, async (_, i) => J(await (i % 2 ? get(`/api/org/${org}/board`, A) : get(`/api/org/${org}/tv`, null, { "x-tv-key": k1 })))));
const bm = polls.filter((x) => x && x.tv).map((x) => JSON.stringify(Object.entries(x.tv).sort()));
const tvRows = polls.filter((x) => x && x.rows).map((x) => JSON.stringify(x.rows.map((r) => r.no)));
ok(bm.length >= 3 && new Set(bm).size === 1, "parallel board polls all see the same tracking numbers");
ok(tvRows.length >= 3 && new Set(tvRows).size === 1, "parallel TV polls all see the same rows");
const nums = Object.values(JSON.parse(bm[0]).reduce((a, [k, v]) => ({ ...a, [k]: v }), {}));
ok(new Set(nums).size === nums.length, "no number assigned twice under concurrency");
// rotation
const k2 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k1 }))).s === 403 && (await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 }))).ok, "rotation revokes the old display key immediately");
// key never echoed in any staff response or TV payload
const allTxt = JSON.stringify(await board()) + JSON.stringify(await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 }))) + JSON.stringify(await J(await get(`/api/org/${org}/get`, A)));
ok(!allTxt.includes(k2) && !allTxt.includes(k1), "the display key is never echoed by the board, TV or org view");
ok((await J(await get(`/api/org/${org}/tv?key=${k2}`))).s === 401, "a key in the query string is ignored (header only)");
// wrong-key rate limit: 10 failures from one IP lock that IP out, even with the right key afterwards
const IPX = { "cf-connecting-ip": "192.0.2.77" };
const getX = (k) => mf.dispatchFetch(`${base}/api/org/${org}/tv`, { headers: { ...IPX, "x-tv-key": k } });
let codes = [];
for (let i = 0; i < 10; i++) codes.push((await getX("guess" + i + k2.slice(6))).status);
ok(codes.every((c) => c === 403), "wrong keys are refused (403)");
ok((await getX(k2)).status === 429, "after 10 wrong keys the IP is rate-limited, even with a valid key");
ok((await mf.dispatchFetch(`${base}/api/org/${org}/tv`, { headers: { "cf-connecting-ip": "192.0.2.78", "x-tv-key": k2 } })).status === 200, "another IP with the valid key is unaffected");
ok((await getX("bad key!")).status === 429, "malformed keys count against the same budget");

for (const s of [host]) { try { s.ws.close(); } catch { /* */ } }
try { cws.ws.close(); } catch { /* */ }
await mf.dispose();
console.log(`F2 course intelligence routes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
