// Workstream G — friends with consent (security).
//   A. a signed-in golfer who is NOT an accepted friend cannot read another golfer's rounds or statistics, even holding
//      their account id (the earlier build served the rounds to any signed-in holder of the id)
//   B. request / accept by exact username; nothing is shared until the owner switches a privacy control on (default off)
//   C. rounds and statistics are separate permissions; changing one takes effect on the next read
//   D. removing a friend, removing a partner, declining and blocking all close the view at once, on both accounts
//   E. abuse controls: block (silent), rate limit, no account discovery beyond an exact username, forged acceptance
//   F. sandbox rounds never reach a friend's view or statistics
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/wsg_friends_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Workstream G: friends");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/" + (process.env.WSG_BUNDLE || "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, outboundService: () => new Response("no network", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipn = 0;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _text: t, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const rq = (m) => (p, a, b, ip) => mf.dispatchFetch(base + p, { method: m, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": ip || `198.51.100.${(++ipn) % 250 + 1}` }, ...(b && m !== "GET" ? { body: JSON.stringify(b) } : {}) }).then(J);
const put = rq("PUT"), get = rq("GET"), post = rq("POST");
const signup = async (username, name) => { const d = await post("/api/account/signup", null, { username, password: "secret-pw-1", name }); if (!d.ok) throw new Error("signup " + username + " " + d._text); await post("/api/account/name", { id: d.accountId, secret: d.secret }, { name }); return { id: d.accountId, secret: d.secret, username, name }; };
const ANA = await signup("ana_golf", "Ana Ruiz"), BEN = await signup("ben_golf", "Ben Ross"), EVE = await signup("eve_golf", "Eve Stone"), CAL = await signup("cal_golf", "Cal Dunn");
const holes = [4, 5, 3, 4, 4, 3, 4, 5, 4, 4, 5, 3, 4, 4, 3, 4, 5, 4].map((par, i) => ({ num: i + 1, par, si: i + 1 })); // par 72 with real par 3s and 5s: eighteen par 4s is a placeholder card, never in the estimate (P15)
const snap = (code, at, s, extra = {}) => ({ code, me: "p1", savedAt: at, endedAt: at, name: "Round " + code, courseName: "Zqx Links " + code.slice(-1), course: holes, players: [{ id: "p1", name: "A", hcp: 10 }, { id: "p2", name: "Secretpartner", hcp: 3 }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, s])), p2: Object.fromEntries(holes.map((h) => [h.num, 3])) }, stats: { p1: Object.fromEntries(holes.map((h) => [h.num, { putts: 2 }])) }, source: "casual", ...extra });
const T = Date.parse("2026-06-01T12:00:00Z");
ok((await put("/api/account/round", ANA, snap("WSGA1", T, 5))).ok === true, "setup: Ana's first round is stored (90)");
ok((await put("/api/account/round", ANA, snap("WSGA2", T + 86400000, 4))).ok === true, "setup: Ana's second round is stored (72)");
const view = (viewer, owner) => get(`/api/friends/view/${owner.id}`, viewer);
const card = (viewer, owner) => get(`/api/account/card/${owner.id}`, viewer);
const leaks = (r) => /Zqx Links|WSGA1|WSGA2|Secretpartner/.test(r._text);

// ---- A. a non-friend holding the account id ----
{ const v = await view(EVE, ANA), c = await card(EVE, ANA);
  ok(v.s === 403 && v.error === "not-friends" && !leaks(v), `A: a non-friend's view is refused (${v.s} ${v.error})`);
  ok(c.s === 403 && !leaks(c), `A: the earlier card route no longer serves a stranger Ana's rounds (${c.s})`);
  const anon = await view(null, ANA); ok(anon.s === 401, `A: signed out is refused (${anon.s})`);
  // adding Ana to Eve's own partner list (one-sided, no consent) opens nothing
  await post("/api/account/friends", EVE, { add: { id: ANA.id, name: "Ana" } });
  const c2 = await card(EVE, ANA), v2 = await view(EVE, ANA);
  ok(c2.s === 403 && !leaks(c2) && v2.s === 403 && !leaks(v2), `A: putting Ana in your own partner list does not open her rounds (${c2.s}/${v2.s})`);
  const ghost = await view(EVE, { id: "a_NOSUCHACCOUNT00" });
  ok(ghost.s === 403 && ghost._text === v._text, "A: an id that does not exist answers exactly like a real non-friend"); }

// ---- B. request, accept; default private ----
{ const nf = await post("/api/friends/request", BEN, { username: "nobody_here" });
  ok(nf.s === 404 && nf.error === "not-found", `B: an unknown username finds nobody (${nf.s})`);
  const pre = await post("/api/friends/request", BEN, { username: "ana" });
  ok(pre.s === 404 && pre.error === "not-found", `B: a username PREFIX finds nobody: exact match only (${pre.s})`);
  const self = await post("/api/friends/request", BEN, { username: "ben_golf" }); ok(self.s === 400 && self.error === "self", "B: you cannot befriend yourself");
  const r = await post("/api/friends/request", BEN, { username: "@Ana_Golf" });
  ok(r.ok === true && r.state === "sent" && r.name === "Ana Ruiz", `B: Ben's request by username is sent (${r._text})`);
  const again = await post("/api/friends/request", BEN, { username: "ana_golf" });
  const la = await get("/api/friends", ANA), lb = await get("/api/friends", BEN);
  ok(again.state === "sent" && la.incoming.length === 1 && la.incoming[0].id === BEN.id && la.incoming[0].name === "Ben Ross" && la.incoming[0].username === "ben_golf", "B: Ana sees exactly one request, from Ben, however often he asks");
  ok(lb.outgoing.length === 1 && lb.outgoing[0].id === ANA.id && lb.friends.length === 0 && la.friends.length === 0, "B: Ben's request is pending; nobody is a friend yet");
  ok(la.privacy.rounds === false && la.privacy.stats === false, "B: Ana's privacy controls start OFF");
  const pend = await view(BEN, ANA); ok(pend.s === 403 && !leaks(pend), `B: a pending request opens nothing (${pend.s})`);
  // forged acceptance: Eve never received a request from Ana and cannot make herself a friend
  const forged = await post("/api/friends/respond", EVE, { id: ANA.id, accept: true });
  ok(forged.s === 409 && forged.error === "no-request" && (await view(EVE, ANA)).s === 403, `B: accepting a request that was never sent is refused (${forged.s})`);
  ok((await get("/api/friends", EVE)).friends.length === 0 && (await get("/api/friends", ANA)).friends.length === 0, "B: the forged acceptance left no friendship on either account");
  const acc = await post("/api/friends/respond", ANA, { id: BEN.id, accept: true });
  const la2 = await get("/api/friends", ANA), lb2 = await get("/api/friends", BEN);
  ok(acc.ok === true && la2.friends.length === 1 && la2.friends[0].id === BEN.id && la2.incoming.length === 0, "B: Ana accepts; Ben is her friend and the request is gone");
  ok(lb2.friends.length === 1 && lb2.friends[0].id === ANA.id && lb2.friends[0].name === "Ana Ruiz" && lb2.outgoing.length === 0, "B: Ana is Ben's friend too");
  const meB = await get("/api/account/me", BEN);
  ok((meB.friends || []).some((f) => f.id === ANA.id), "B: an accepted friend appears in the Add Golfers partner list");
  const v = await view(BEN, ANA);
  ok(v.s === 200 && v.name === "Ana Ruiz" && v.shares.rounds === false && v.shares.stats === false && v.rounds === undefined && v.stats === undefined && !leaks(v), `B: an accepted friend still sees nothing until Ana shares (${v._text})`);
  const c = await card(BEN, ANA); ok(c.s === 200 && Array.isArray(c.rounds) && c.rounds.length === 0 && !leaks(c), "B: the earlier card route also returns no rounds"); }

// ---- C. separate permissions, immediate ----
{ const p1 = await put("/api/friends/privacy", ANA, { rounds: true });
  ok(p1.ok && p1.privacy.rounds === true && p1.privacy.stats === false, "C: Ana shares rounds only");
  const v = await view(BEN, ANA);
  ok(v.rounds.length === 2 && v.rounds[0].courseName === "Zqx Links 2" && v.rounds[0].gross === 72 && v.rounds[0].toPar === 0 && v.rounds[1].gross === 90 && v.rounds[1].toPar === 18 && v.rounds[0].kind === "full18", `C: Ben sees Ana's two rounds, newest first, with her own score (${JSON.stringify(v.rounds)})`);
  ok(v.stats === undefined, "C: statistics stay closed while only rounds are shared");
  ok(!/WSGA1|WSGA2|Secretpartner|"scores"|"players"/.test(v._text), "C: no round code, no other players, no raw scorecard in a friend's view");
  ok((await view(EVE, ANA)).s === 403, "C: sharing with friends does not open anything to a non-friend");
  await put("/api/friends/privacy", ANA, { rounds: false, stats: true });
  const v2 = await view(BEN, ANA);
  ok(v2.rounds === undefined && !/Zqx Links/.test(v2._text), "C: switching rounds off closes them on the next read");
  ok(v2.stats.rounds === 2 && v2.stats.full18.n === 2 && v2.stats.full18.avgGross === 81 && v2.stats.full18.avgToPar === 9 && v2.stats.full18.best === 72 && v2.stats.puttsPerHole === 2, `C: statistics alone: 2 rounds, average 81, best 72, 2.00 putts a hole (${JSON.stringify(v2.stats)})`);
  ok((await view(ANA, BEN)).shares.rounds === false, "C: permissions are per golfer: Ben has shared nothing with Ana");
  await put("/api/friends/privacy", ANA, { stats: false });
  const v3 = await view(BEN, ANA); ok(v3.s === 200 && v3.stats === undefined && v3.rounds === undefined, "C: switching statistics off closes them on the next read");
  const bad = await put("/api/friends/privacy", ANA, { rounds: "yes", stats: 1 });
  ok(bad.privacy.rounds === false && bad.privacy.stats === false, "C: only a real true switches a control on");
  await put("/api/friends/privacy", ANA, { rounds: true, stats: true }); }

// ---- F. sandbox rounds ----
{ ok((await view(BEN, ANA)).rounds.length === 2, "F: control: two real rounds are shared");
  // a record marked as a test-course record inside Ana's store never reaches a friend
  const ns = await mf.getDurableObjectNamespace("USER_PROFILE"); const stub = ns.get(ns.idFromName(ANA.id));
  const r = await stub.fetch("https://do/round", { method: "PUT", headers: { "x-secret": ANA.secret, "content-type": "application/json" }, body: JSON.stringify({ ...snap("WSGT1", T + 3 * 86400000, 3), courseName: "Zqx Testclub", env: "test" }) });
  ok(r.status === 200, "F: setup: a test-course record is stored on Ana's account");
  const meA = await get("/api/account/me", ANA);
  ok((meA.testRounds || []).some((x) => x.code === "WSGT1") && !(meA.rounds || []).some((x) => x.code === "WSGT1"), "F: setup: it is in her test records, not her history");
  const v = await view(BEN, ANA);
  ok(v.rounds.length === 2 && !/Testclub/.test(v._text) && v.stats.rounds === 2 && v.stats.full18.best === 72, "F: the test round is in neither the friend's round list nor the statistics"); }

// ---- D. revocation is immediate, both ways ----
{ await put("/api/friends/privacy", BEN, { rounds: true, stats: true });
  ok((await view(ANA, BEN)).s === 200 && (await view(BEN, ANA)).rounds.length === 2, "D: control: both can see each other");
  const rm = await post("/api/friends/remove", ANA, { id: BEN.id });
  const v = await view(BEN, ANA), w = await view(ANA, BEN);
  ok(rm.ok === true && v.s === 403 && !leaks(v), `D: Ana removes Ben: his very next read of her rounds is refused (${v.s})`);
  ok(w.s === 403, "D: and Ana can no longer read Ben either");
  ok((await card(BEN, ANA)).s === 403, "D: the earlier card route is closed as well");
  const la = await get("/api/friends", ANA), lb = await get("/api/friends", BEN);
  ok(la.friends.length === 0 && lb.friends.length === 0, "D: the friendship is gone from both lists");
  ok(!((await get("/api/account/me", BEN)).friends || []).some((f) => f.id === ANA.id), "D: and from Ben's partner list");
  // again, this time ended through the partner list (the picker's remove)
  await post("/api/friends/request", BEN, { username: "ana_golf" }); await post("/api/friends/respond", ANA, { id: BEN.id, accept: true });
  ok((await view(BEN, ANA)).rounds.length === 2, "D: friends again: the view is open");
  await post("/api/account/friends", ANA, { removeId: BEN.id });
  ok((await view(BEN, ANA)).s === 403 && (await get("/api/friends", BEN)).friends.length === 0, "D: removing Ben from the partner list ends the friendship on both accounts");
  // one side lost (simulated: only Ana's side dropped): the view needs BOTH sides
  await post("/api/friends/request", BEN, { username: "ana_golf" }); await post("/api/friends/respond", ANA, { id: BEN.id, accept: true });
  const ns = await mf.getDurableObjectNamespace("USER_PROFILE");
  await ns.get(ns.idFromName(ANA.id)).fetch("https://do/fr/drop", { method: "POST", headers: { "x-secret": ANA.secret, "content-type": "application/json" }, body: JSON.stringify({ id: BEN.id }) });
  ok((await view(BEN, ANA)).s === 403 && (await view(ANA, BEN)).s === 403, "D: a removal that reached only one account already closes the view in both directions");
  await post("/api/friends/remove", BEN, { id: ANA.id });
  // decline
  await post("/api/friends/request", CAL, { username: "ana_golf" });
  const dec = await post("/api/friends/respond", ANA, { id: CAL.id, accept: false });
  ok(dec.state === "declined" && (await get("/api/friends", ANA)).incoming.length === 0 && (await get("/api/friends", CAL)).outgoing.length === 0 && (await view(CAL, ANA)).s === 403, "D: a declined request leaves nothing behind and opens nothing");
  // cancel
  await post("/api/friends/request", CAL, { username: "ana_golf" }); await post("/api/friends/cancel", CAL, { id: ANA.id });
  ok((await get("/api/friends", ANA)).incoming.length === 0, "D: a withdrawn request disappears from the other golfer's list");
  const late = await post("/api/friends/respond", ANA, { id: CAL.id, accept: true });
  ok(late.s === 409 && (await get("/api/friends", ANA)).friends.length === 0, "D: a withdrawn request cannot be accepted afterwards"); }

// ---- P13. six independent controls, the last 15 completed rounds, one permitted scorecard ----
{ const DEE = await signup("dee_golf", "Dee Hart"), FAY = await signup("fay_golf", "Fay Moss"), GIL = await signup("gil_golf", "Gil Ames");
  const link = async (a, b, bn) => { await post("/api/friends/request", a, { username: bn }); await post("/api/friends/respond", b, { id: a.id, accept: true }); };
  await link(DEE, FAY, "fay_golf"); await link(DEE, GIL, "gil_golf");
  const v2 = (viewer, owner) => get(`/api/friends/view/${owner.id}?v=2`, viewer);
  const part = (viewer, owner, p) => get(`/api/friends/view/${owner.id}/${p}`, viewer);
  const priv = (a, b) => put("/api/friends/privacy", a, b);
  const NONE = { find: false, friends: false, hcp: false, stats: false, rounds: false, cards: false };
  const first = (await get("/api/friends", DEE)).privacy;
  ok(JSON.stringify(first) === JSON.stringify({ name: false, list: false, chosen: false, rounds: false, stats: false, find: true, friends: false, hcp: false, cards: false }), `P13: a new golfer shares nothing; only being found by exact username is on (${JSON.stringify(first)})`);
  // seventeen finished rounds (two at one course), one unfinished, one cut short, one simulator, one team round, one unofficial competition round
  for (let i = 0; i < 17; i++) { const r = await put("/api/account/round", DEE, { ...snap("P13R" + String(i).padStart(2, "0"), T + i * 86400000, 4 + (i % 2)), courseName: i >= 15 ? "Same Course" : "Course " + i }); if (!r.ok) ok(false, "P13 setup " + r._text); }
  const st = (await mf.getDurableObjectNamespace("USER_PROFILE")); const dd = st.get(st.idFromName(DEE.id));
  const raw = (rec) => dd.fetch("https://do/round", { method: "PUT", headers: { "x-secret": DEE.secret, "content-type": "application/json" }, body: JSON.stringify(rec) });
  // the stored form of a simulator round: the card sealed inside `sim`, the record's own course and scores empty
  const sealed = (n, each) => ({ course: [], scores: {}, stats: {}, imported: true, handicapExcluded: true, eventId: "-", source: "casual", sim: { v: 1, holes: n, course: Array.from({ length: n }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: null })), scores: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, each])), stats: {} } });
  const live = snap("P13LIVE", T + 40 * 86400000, 4); delete live.endedAt; await raw({ ...live, courseName: "Unfinished Course" });
  const cut = snap("P13CUT", T + 41 * 86400000, 4); cut.scores.p1 = Object.fromEntries(Object.entries(cut.scores.p1).slice(0, 12)); await raw({ ...cut, courseName: "Cutshort Course" });
  await raw({ ...snap("P13SIM", T + 42 * 86400000, 2), courseName: "Virtual Dunes", ...sealed(18, 2) });
  await raw({ ...snap("P13TEAM", T + 43 * 86400000, 3), courseName: "Scramble Course", teamMode: "scramble" });
  await raw({ ...snap("P13PROV", T + 44 * 86400000, 3), courseName: "Unofficial Course", source: "tournament", provisional: true });

  await priv(DEE, { rounds: true });
  let v = await v2(FAY, DEE);
  const names = (v.rounds || []).map((r) => r.courseName);
  ok(v.rounds.length === 15, `P13: a friend sees the last 15 completed rounds (${v.rounds.length})`);
  ok(names[0] === "Scramble Course" && v.rounds[0].team === true && v.rounds[0].gross === null, "P13: a team round is listed as a team round, never with a personal score");
  ok(names[1] === "Virtual Dunes" && v.rounds[1].sim === true && v.rounds[1].gross === 36 && v.rounds[1].toPar === -36 && v.rounds.filter((r) => r.sim).length === 1, `P13: a simulator round is listed with its own score and marked as one; outdoor rounds are not (${JSON.stringify(v.rounds[1])})`);
  ok(names.filter((n) => n === "Same Course").length === 2, "P13: two rounds at one course are two rounds, not one course");
  ok(!/Unfinished|Cutshort|Unofficial/.test(v._text), "P13: a round in progress, one cut short and one without an official result are not completed rounds");
  ok(v.rounds.every((r) => r.key === undefined) && v.stats === undefined && v.hcp === undefined && v.shares.cards === false && v.shares.find === undefined, "P13: rounds alone carry no scorecard handle, statistics or handicap");
  const old = await view(FAY, DEE), oldCard = await card(FAY, DEE);
  ok(old.rounds.length === 13 && old.rounds.every((r) => typeof r.gross === "number" && typeof r.toPar === "number" && !r.sim) && oldCard.rounds.length === 13, "P13: an older copy of the app gets only rows it can print truthfully (no team or simulator round)");
  await priv(DEE, { rounds: false, cards: true });
  v = await v2(FAY, DEE); ok(v.rounds === undefined && !/key/.test(v._text), "P13: scorecards on with rounds off opens nothing");
  await priv(DEE, { rounds: true });
  v = await v2(FAY, DEE); const row = v.rounds.find((r) => r.courseName === "Course 14");
  ok(/^[0-9a-f]{24}$/.test(row.key) && v.rounds[0].key === undefined, "P13: with scorecards on, a round has a handle; a team round has none");
  ok(!/P13R|P13SIM|P13TEAM|Secretpartner|"players"|"scores"/.test(v._text), "P13: no round code and no other golfer in the list");
  let c = await part(FAY, DEE, "card/" + row.key);
  ok(c.s === 200 && c.card.courseName === "Course 14" && c.card.gross === 72 && c.card.holes.length === 18 && c.card.holes.every((h, i) => h.score === 4 && h.par === holes[i].par), `P13: the scorecard opens with her own strokes hole by hole (${c._text.slice(0, 120)})`);
  ok(!/P13R|Secretpartner|putts|"p2"|players/.test(c._text), "P13: the scorecard names no other golfer, no round code, and leaves putts to the statistics control");
  ok((await part(EVE, DEE, "card/" + row.key)).s === 403 && (await part(null, DEE, "card/" + row.key)).s === 401, "P13: a stranger or a signed-out caller holding the same address is refused");
  ok((await part(FAY, DEE, "card/" + "0".repeat(24))).s === 403 && (await part(FAY, DEE, "card/P13R14")).s === 404, "P13: a guessed handle or a round code opens nothing");
  ok((await part(FAY, GIL, "card/" + row.key)).s === 403, "P13: the handle opens nothing under another golfer");
  await priv(DEE, { cards: false }); ok((await part(FAY, DEE, "card/" + row.key)).s === 403, "P13: scorecards switched off: the same address is refused at once");
  await priv(DEE, { cards: true, rounds: false }); ok((await part(FAY, DEE, "card/" + row.key)).s === 403, "P13: rounds switched off closes the scorecards too");
  // statistics and handicap: outdoor only
  await priv(DEE, { cards: false, stats: true });
  v = await v2(FAY, DEE);
  ok(v.stats.rounds === 18 && v.stats.full18.n === 17 && v.stats.full18.best === 72 && v.rounds === undefined && v.hcp === undefined, `P13: statistics count the 17 full outdoor rounds (and the holes played of the one cut short); the simulator 36 and the scramble are in no figure (${JSON.stringify(v.stats)})`);
  await priv(DEE, { stats: false, hcp: true });
  v = await v2(FAY, DEE);
  ok(v.hcp && v.hcp.basis === "estimate" && v.hcp.index >= 0 && v.stats === undefined && v.rounds === undefined, `P13: handicap alone, from outdoor rounds (${JSON.stringify(v.hcp)})`);
  await priv(GIL, { hcp: true }); ok((await v2(DEE, GIL)).hcp === null, "P13: a golfer with no handicap shows none, not zero");
  // friends list: named only with that golfer's own agreement
  ok((await part(FAY, DEE, "friends")).error === "private", "P13: her friends list is closed until she shares it");
  await priv(DEE, { friends: true });
  let l = await part(FAY, DEE, "friends"); ok(l.s === 200 && l.friends.length === 0 && !/gil/i.test(l._text), "P13: Dee shares her list, but Gil has not agreed to be shown: he is not named");
  await priv(GIL, { friends: true }); l = await part(FAY, DEE, "friends");
  ok(l.friends.join() === "Gil Ames" && !new RegExp(GIL.id + "|gil_golf").test(l._text), "P13: once Gil shares his too, he appears by name only");
  await post("/api/friends/block", GIL, { id: FAY.id, on: true }); ok((await part(FAY, DEE, "friends")).friends.length === 0, "P13: a golfer who blocked the viewer is not named to them");
  await post("/api/friends/block", GIL, { id: FAY.id, on: false });
  ok((await part(EVE, DEE, "friends")).s === 403, "P13: a stranger cannot read the friends list");
  // discoverability
  await priv(DEE, { find: false });
  const nf = await post("/api/friends/request", EVE, { username: "dee_golf" }), un = await post("/api/friends/request", EVE, { username: "nobody_here" });
  ok(nf.s === 404 && nf._text === un._text, "P13: switched off, her username answers exactly like one nobody has");
  const f1 = await get("/api/account/find?u=dee_golf", EVE), f2 = await get("/api/account/find?u=nobody_here", EVE);
  ok(f1.found === false && f1._text === f2._text, "P13: the player picker's username lookup answers the same way");
  ok((await get("/api/account/find?u=dee_golf", FAY)).found === true, "P13: her own friends still find her");
  ok((await post("/api/friends/request", EVE, { code: DEE.id })).state === "sent", "P13: the friend code she hands out still sends a request");
  await post("/api/friends/cancel", EVE, { id: DEE.id });
  // everything private in one call; an older copy of the app
  await priv(DEE, { rounds: true, stats: true, cards: true, hcp: true, friends: true, find: true });
  const p = await priv(DEE, NONE); v = await v2(FAY, DEE);
  ok(Object.values(p.privacy).every((x) => x === false) && v.s === 200 && v.rounds === undefined && v.stats === undefined && v.hcp === undefined && (await part(FAY, DEE, "friends")).s === 403, "P13: one call makes everything private");
  await priv(DEE, { rounds: true }); const after = (await get("/api/friends", DEE)).privacy;
  ok(after.rounds === true && !after.cards && !after.stats && !after.hcp && !after.friends && !after.find, "P13: an older copy switching rounds on opens rounds only, and leaves every newer choice as it was"); }

// ---- E. abuse controls ----
{ await post("/api/friends/request", BEN, { username: "ana_golf" }); await post("/api/friends/respond", ANA, { id: BEN.id, accept: true });
  ok((await view(BEN, ANA)).rounds.length === 2, "E: control: Ben is Ana's friend again");
  const bl = await post("/api/friends/block", ANA, { id: BEN.id, on: true });
  ok(bl.blocked === true && (await view(BEN, ANA)).s === 403 && (await view(ANA, BEN)).s === 403, "E: blocking ends the friendship and closes the view at once");
  const la = await get("/api/friends", ANA);
  ok(la.blocked.length === 1 && la.blocked[0].id === BEN.id && la.blocked[0].name === "Ben Ross" && la.friends.length === 0, "E: Ben is on Ana's blocked list by name");
  const re = await post("/api/friends/request", BEN, { username: "ana_golf" });
  const noone = await post("/api/friends/request", BEN, { username: "nobody_here_1" });
  ok(re.s === 404 && re.s === noone.s && re._text === noone._text, `E: a blocked golfer who asks again gets exactly what a username nobody has gets (${re._text})`);
  ok((await get("/api/friends", ANA)).incoming.length === 0, "E: and never reaches Ana");
  const mine = await post("/api/friends/request", ANA, { username: "ben_golf" });
  ok(mine.s === 409 && mine.error === "blocked-by-you", "E: Ana cannot send a request to someone she has blocked without unblocking first");
  await post("/api/friends/block", ANA, { id: BEN.id, on: false });
  ok((await get("/api/friends", ANA)).blocked.length === 0 && (await view(BEN, ANA)).s === 403, "E: unblocking does not restore the friendship");
  // by code (account id) for golfers with no username; an unknown code finds nobody
  const byCode = await post("/api/friends/request", CAL, { code: EVE.id });
  ok(byCode.ok === true && byCode.state === "sent" && (await get("/api/friends", EVE)).incoming.some((x) => x.id === CAL.id), "E: a friend code sends a request, never a friendship");
  const badCode = await post("/api/friends/request", CAL, { code: "a_NOSUCHACCOUNT00" });
  ok(badCode.s === 404 && badCode.error === "not-found", "E: an unknown code finds nobody");
  // P13, owner report: asking someone who already asked you used to accept their request without showing it
  const cross = await post("/api/friends/request", EVE, { username: "cal_golf" });
  const [le, lc] = [await get("/api/friends", EVE), await get("/api/friends", CAL)];
  ok(cross.state === "incoming" && !le.friends.some((f) => f.id === CAL.id) && !lc.friends.some((f) => f.id === EVE.id) && le.incoming.some((f) => f.id === CAL.id), "E: asking someone who already asked you makes nobody friends; their request is still waiting for an answer");
  ok((await view(EVE, CAL)).s === 403 && (await view(CAL, EVE)).s === 403, "E: and neither can see the other");
  const no = await post("/api/friends/respond", EVE, { id: CAL.id, accept: false });
  ok(no.state === "declined" && !(await get("/api/friends", EVE)).incoming.length && !(await get("/api/friends", CAL)).outgoing.some((f) => f.id === EVE.id), "E: and it can be declined");
  // both ask at the same moment: each gets a request to answer, never a friendship
  await Promise.all([post("/api/friends/request", EVE, { username: "cal_golf" }), post("/api/friends/request", CAL, { code: EVE.id })]);
  const [se, sc] = [await get("/api/friends", EVE), await get("/api/friends", CAL)];
  ok(!se.friends.some((f) => f.id === CAL.id) && !sc.friends.some((f) => f.id === EVE.id) && (se.incoming.some((f) => f.id === CAL.id) || sc.incoming.some((f) => f.id === EVE.id)), "E: two requests at the same moment do not make a friendship either");
  const [who, other] = se.incoming.some((f) => f.id === CAL.id) ? [EVE, CAL] : [CAL, EVE];
  const yes = await post("/api/friends/respond", who, { id: other.id, accept: true }); const [a1, a2] = [await get("/api/friends", who), await get("/api/friends", other)];
  ok(yes.state === "friends" && a1.friends.some((f) => f.id === other.id) && a2.friends.some((f) => f.id === who.id) && ![a1, a2].some((l) => [...l.incoming, ...l.outgoing].some((f) => f.id === who.id || f.id === other.id)), "E: one tap on Accept makes them friends on both sides, with nothing left waiting");
  ok((await post("/api/friends/request", EVE, { username: "cal_golf" })).state === "friends", "E: asking an existing friend changes nothing");
  // rate limit: 20 requests an hour per account
  const SPAM = await signup("spam_golf", "Spam");
  let limited = 0, lastOk = 0;
  for (let i = 0; i < 26; i++) { const r = await post("/api/friends/request", SPAM, { username: "nouser_" + i }); if (r.s === 429) limited++; else lastOk = i + 1; }
  ok(lastOk === 20 && limited === 6, `E: the 21st request in an hour is throttled (${lastOk} allowed, ${limited} refused)`);
  const after = await post("/api/friends/request", SPAM, { username: "ana_golf" });
  ok(after.s === 429 && (await get("/api/friends", ANA)).incoming.every((x) => x.id !== SPAM.id), "E: while throttled, a real username is not contacted either");
  const noAuth = await post("/api/friends/request", null, { username: "ana_golf" }); ok(noAuth.s === 401, "E: signed out cannot send requests");
  const list401 = await get("/api/friends", { id: ANA.id, secret: "wrong" }); ok(list401.s === 401, "E: a wrong secret cannot list Ana's friends");
  // the account object's peer routes are not reachable from outside
  const direct = await post("/api/account/fr-peer/accepted", EVE, { from: ANA.id }); ok(direct.s === 404, `E: no public route reaches the account object's internal friend routes (${direct.s})`); }

await mf.dispose();
console.log(`\nWorkstream G friends: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
