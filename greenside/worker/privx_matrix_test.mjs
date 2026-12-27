// Privacy closure — WHO CAN READ ANOTHER ACCOUNT, route by route (current build).
//
// Owner under test: Ana (rounds, a handicap seed, two friends, a username). Audiences:
//   signed-out · stranger holding Ana's id · one-sided legacy "friend" (either direction, and both) · pending request ·
//   accepted friend with sharing off / rounds on / statistics on · blocked · the test-club (platform owner) account
// Surfaces (every place the Worker or an account object can answer about another account):
//   1. GET /api/friends/view/<id>          the friend view
//   2. GET /api/account/card/<id>          the earlier route (old cached app)
//   3. own-data routes aimed at another id (me, export, friends list, leagues, deletion request, hcp, prefs)
//   4. username lookups (find, username-available, friend request by username / by code)
//   5. guessed and legacy route shapes, id mutations
//   6. the account object itself: every route it answers WITHOUT the account secret is listed and checked
//   7. source inventory: which Worker modules call the secretless account-object reads (a new caller fails this test)
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/privx_matrix_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, readdirSync, mkdtempSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Privacy closure: who can read another account (route matrix)");
const DO = (c) => ({ className: c, useSQLite: true }); const PERSIST = join(mkdtempSync(join(tmpdir(), "privx-m-")), "state");
let mf = null;
const start = async (extra = {}) => { if (mf) await mf.dispose();
  mf = new Miniflare({ modules: true, scriptPath: process.cwd() + "/" + (process.env.PRIVX_BUNDLE || "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST, outboundService: () => new Response("no network", { status: 599 }),
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; };
await start();
const base = "http://localhost"; let ipn = 0;
const J = async (r) => { const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* text */ } return { ...(j && typeof j === "object" && !Array.isArray(j) ? j : {}), s: r.status, _text: t }; };
const rq = (m) => (p, a, b, ip) => mf.dispatchFetch(base + p, { method: m, redirect: "manual", headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": ip || `198.51.100.${(++ipn) % 250 + 1}` }, ...(b && m !== "GET" ? { body: JSON.stringify(b) } : {}) }).then(J);
const put = rq("PUT"), get = rq("GET"), post = rq("POST"), del = rq("DELETE");
const signup = async (username, name) => { const d = await post("/api/account/signup", null, { username, password: "secret-pw-1", name }); if (!d.ok) throw new Error("signup " + username + " " + d._text); return { id: d.accountId, secret: d.secret, username, name }; };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const snap = (code, at, s) => ({ code, me: "p1", savedAt: at, endedAt: at, name: "Round " + code, courseName: "Zqx Links " + code.slice(-1), course: holes, players: [{ id: "p1", name: "A", hcp: 10 }, { id: "p2", name: "Secretpartner", hcp: 3 }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, s])), p2: Object.fromEntries(holes.map((h) => [h.num, 3])) }, stats: { p1: Object.fromEntries(holes.map((h) => [h.num, { putts: 2 }])) }, source: "casual" });

const ANA = await signup("ana_privx", "Ana Ruiz");
const STRANGER = await signup("eve_privx", "Eve Stone"), LEGACY = await signup("leg_privx", "Leg Oldway"), MUTUAL = await signup("mut_privx", "Mut Bothway"), PENDING = await signup("pen_privx", "Pen Waiting");
const FRIEND = await signup("ben_privx", "Ben Ross"), GUS = await signup("gus_privx", "Gus Quietman"), BLOCKED = await signup("dan_privx", "Dan Blocked"), TESTCLUB = await signup("own_privx", "Owner Tester");
const T = Date.parse("2026-06-01T12:00:00Z");
ok((await put("/api/account/round", ANA, snap("PRVX1", T, 5))).ok === true && (await put("/api/account/round", ANA, snap("PRVX2", T + 86400000, 4))).ok === true, "setup: Ana has two rounds");
ok((await put("/api/account/hcp", ANA, { index: 17.3 })).ok === true, "setup: Ana has a handicap seed (17.3)");
// one-sided legacy records: written through the route the earlier app used (no consent involved)
await post("/api/account/friends", LEGACY, { add: { id: ANA.id, name: "Ana" } });                       // Legacy lists Ana
await post("/api/account/friends", MUTUAL, { add: { id: ANA.id, name: "Ana" } }); await post("/api/account/friends", ANA, { add: { id: MUTUAL.id, name: "Mut" } }); // each lists the other, nobody consented
ok((await post("/api/friends/request", PENDING, { username: "ana_privx" })).state === "sent", "setup: Pen's request to Ana is pending");
for (const F of [FRIEND, GUS, BLOCKED]) { await post("/api/friends/request", F, { username: "ana_privx" }); await post("/api/friends/respond", ANA, { id: F.id, accept: true }); }
ok((await post("/api/friends/block", ANA, { id: BLOCKED.id, on: true })).blocked === true, "setup: Ana blocked Dan (who had been accepted)");
{ const l = await get("/api/friends", ANA); ok(l.friends.length === 2 && l.incoming.length === 1 && l.blocked.length === 1 && l.privacy.rounds === false && l.privacy.stats === false, `setup: Ana has 2 friends, 1 request, 1 blocked, sharing off (${l.friends.length}/${l.incoming.length}/${l.blocked.length})`); }
// the test-club account: a platform owner who has opened the test club
await start({ PLATFORM_OWNERS: TESTCLUB.id });
{ const tc = await post("/api/org/test-club", TESTCLUB, {}); ok(tc.ok === true, `setup: the test-club account opened the test club (${tc.s})`); }

// What must never reach anyone but Ana: a round code, another player in her round, her other friend, her seed, her secret.
const HARD = new RegExp(["PRVX\\d", "Secretpartner", "Quietman", GUS.id, '"index":17\\.3', ANA.secret, '"hcpSeed":\\{'].join("|"));
const ROUNDS = /Zqx Links/;
const leaks = (r, { rounds = false } = {}) => HARD.test(r._text.replace(/"hcpSeed":\{[^}]*\}/g, (m) => (/17\.3/.test(m) ? m : ""))) || (!rounds && ROUNDS.test(r._text));
const view = (viewer, id = ANA.id) => get(`/api/friends/view/${id}`, viewer), card = (viewer, id = ANA.id) => get(`/api/account/card/${id}`, viewer);
const REFUSAL = (await view(STRANGER))._text;
ok((await view(STRANGER)).s === 403 && REFUSAL === '{"ok":false,"error":"not-friends"}', `the refusal is one fixed answer (${REFUSAL})`);

// ---- 1+2. the friend view and the earlier card route, per audience ----
const closed = async (who, A) => { const v = await view(A), c = await card(A);
  ok(v.s === 403 && v._text === REFUSAL && !leaks(v), `${who}: friend view refused, same answer as anyone (${v.s})`);
  ok(c.s === 403 && c._text === REFUSAL && !leaks(c), `${who}: the earlier card route refused (${c.s})`); };
{ const v = await view(null), c = await card(null); ok(v.s === 401 && c.s === 401 && !leaks(v) && !leaks(c), `signed out: both routes need a sign-in (${v.s}/${c.s})`);
  const bad = await view({ id: STRANGER.id, secret: "wrong-secret" }); ok(bad.s === 401, `a wrong account secret is signed out (${bad.s})`);
  const asAna = await view({ id: ANA.id, secret: STRANGER.secret }); ok(asAna.s === 401 && !leaks(asAna), `claiming to be Ana with another secret is signed out (${asAna.s})`); }
await closed("stranger holding the id", STRANGER);
await closed("one-sided legacy friend (lists Ana)", LEGACY);
await closed("legacy pair (each lists the other, no consent)", MUTUAL);
await closed("pending request", PENDING);
await closed("blocked", BLOCKED);
await closed("test-club account", TESTCLUB);
{ const v = await view(FRIEND), c = await card(FRIEND);
  ok(v.s === 200 && v.rounds === undefined && v.stats === undefined && v.shares.rounds === false && !leaks(v), `accepted friend, sharing off: a name and nothing else (${v._text})`);
  ok(c.s === 200 && Array.isArray(c.rounds) && c.rounds.length === 0 && !leaks(c), "accepted friend, sharing off: the earlier card route has no rounds");
  ok(JSON.stringify(Object.keys(JSON.parse(v._text)).sort()) === '["name","ok","shares"]', "accepted friend, sharing off: the reply has exactly ok, name, shares"); }
await put("/api/friends/privacy", ANA, { rounds: true });
{ const v = await view(FRIEND), c = await card(FRIEND);
  ok(v.s === 200 && v.rounds.length === 2 && v.stats === undefined && !leaks(v, { rounds: true }), "accepted friend, rounds on: two round summaries, no statistics");
  ok(JSON.stringify(Object.keys(v.rounds[0]).sort()) === '["courseName","gross","holesPlayed","kind","playedAt","toPar"]', `accepted friend, rounds on: a row is a summary only (${Object.keys(v.rounds[0]).sort()})`);
  ok(c.s === 200 && c.rounds.length === 2 && !leaks(c, { rounds: true }) && JSON.stringify(Object.keys(JSON.parse(c._text)).sort()) === '["name","ok","rounds"]', "accepted friend, rounds on: the earlier card route carries the same summaries, never a snapshot");
  for (const [who, A] of [["stranger", STRANGER], ["legacy", LEGACY], ["legacy pair", MUTUAL], ["pending", PENDING], ["blocked", BLOCKED], ["test-club", TESTCLUB]]) { const x = await view(A), y = await card(A); ok(x.s === 403 && y.s === 403 && !leaks(x) && !leaks(y), `${who}: still refused while Ana shares rounds with friends`); } }
await put("/api/friends/privacy", ANA, { rounds: false, stats: true });
{ const v = await view(FRIEND), c = await card(FRIEND);
  ok(v.s === 200 && v.rounds === undefined && v.stats && v.stats.rounds === 2 && !leaks(v), "accepted friend, statistics on: totals only, no round list");
  ok(c.s === 200 && c.rounds.length === 0, "accepted friend, statistics on: the earlier card route has no rounds"); }
await put("/api/friends/privacy", ANA, { rounds: true, stats: true });

// ---- 3. own-data routes aimed at Ana ----
const AUD = [["stranger", STRANGER], ["legacy", LEGACY], ["legacy pair", MUTUAL], ["pending", PENDING], ["friend", FRIEND], ["blocked", BLOCKED], ["test-club", TESTCLUB]];
const OWN = ["/api/account/me", "/api/account/export", "/api/friends", "/api/account/leagues", "/api/account/deletion-request"];
for (const p of OWN) { const anon = await get(p, null), forged = await get(p, { id: ANA.id, secret: "x".repeat(24) });
  ok(anon.s === 401 && forged.s === 401 && !leaks(anon) && !leaks(forged), `${p}: signed out and "Ana's id + a wrong secret" are both refused (${anon.s}/${forged.s})`); }
for (const [who, A] of AUD) { let bad = [];
  for (const p of OWN) for (const q of [`?id=${ANA.id}`, `?accountId=${ANA.id}`, `?account=${ANA.id}&u=ana_privx`]) { const r = await get(p + q, A); if (leaks(r)) bad.push(p + q); }
  ok(bad.length === 0, `${who}: own-data routes answer about the caller only, whatever id is put in the query (${bad.join(", ") || "none leak"})`); }
{ const meA = await get("/api/account/me", ANA); ok(meA.s === 200 && meA.rounds.length === 2 && meA.hcpSeed.index === 17.3, "control: Ana herself reads her rounds and seed"); }
{ const w1 = await put("/api/account/hcp", { id: ANA.id, secret: STRANGER.secret }, { index: 1 }), w2 = await del("/api/account/round", { id: ANA.id, secret: STRANGER.secret }, { code: "PRVX1" }), w3 = await put("/api/friends/privacy", { id: ANA.id, secret: STRANGER.secret }, { rounds: true, stats: true });
  ok(w1.s === 401 && w2.s === 401 && w3.s === 401, `nobody else can write Ana's seed, rounds or privacy (${w1.s}/${w2.s}/${w3.s})`); }

// ---- 4. username lookups ----
{ const f = await get("/api/account/find?u=ana_privx", STRANGER);
  ok(f.found === true && JSON.stringify(Object.keys(JSON.parse(f._text)).sort()) === '["found","id","name","ok","username"]' && !leaks(f), `find by exact username returns an id and a display name, nothing else (${f._text})`);
  ok((await get("/api/account/find?u=ana_privx", null)).s === 401, "find needs a sign-in");
  for (const u of ["ana", "ana_priv", "ana_privx_", "ana%", "a*", "ANA_PRIVX "]) { const r = await get("/api/account/find?u=" + encodeURIComponent(u), STRANGER); if (u.trim().toLowerCase() === "ana_privx") continue; ok(r.found === false && !/a_[A-Za-z0-9]{6,}/.test(r._text), `find: "${u}" finds nobody (exact match only)`); }
  const ua = await get("/api/account/username-available?u=ana_privx", null), ub = await get("/api/account/username-available?u=free_name_1", null);
  ok(ua._text === '{"valid":true,"available":false}' && ub._text === '{"valid":true,"available":true}', `username-available says taken / free and nothing more (${ua._text} ${ub._text})`);
  // anonymous sweep of the username space from one address is cut off
  let cut = 0, answered = 0, same = true; for (let i = 0; i < 330; i++) { const r = await get(`/api/account/username-available?u=${i % 2 ? "ana_privx" : "sweep_" + i}`, null, null, "203.0.113.77"); if (r.s === 429) { cut++; if (r._text !== '{"valid":true,"available":true,"limited":true}') same = false; } else answered++; }
  ok(answered === 300 && cut === 30, `username-available: one address gets 300 checks in ten minutes, then is cut off (${answered} answered, ${cut} refused)`);
  ok(same, "username-available: a limited reply is identical for a taken and a free name (no verdict), and never reads as taken");
  ok((await get("/api/account/username-available?u=free_name_2", null, null, "203.0.113.78"))._text === '{"valid":true,"available":true}', "username-available: another address is unaffected");
  // friend request: by username, by code, and what a blocked golfer is told
  const rb = await post("/api/friends/request", BLOCKED, { username: "ana_privx" }), rs = await post("/api/friends/request", STRANGER, { username: "ana_privx" });
  const r0 = await post("/api/friends/request", BLOCKED, { username: "nobody_privx" }), rc = await post("/api/friends/request", BLOCKED, { code: ANA.id }), rc0 = await post("/api/friends/request", BLOCKED, { code: "a_NOSUCHACCOUNT00" });
  ok(rs.state === "sent" && !leaks(rs) && rb.s === 404 && rb.s === r0.s && rb._text === r0._text && rc.s === rc0.s && rc._text === rc0._text, `friend request: a blocked golfer is told exactly what a name or code nobody has answers (${rb._text} ${rc._text})`);
  const fb = await get("/api/account/find?u=ana_privx", BLOCKED), f0 = await get("/api/account/find?u=nobody_privx", BLOCKED), sb = await get("/api/friends/find?q=" + ANA.id, BLOCKED), s0 = await get("/api/friends/find?q=a_NOSUCHACCOUNT00", BLOCKED), ub2 = await get("/api/friends/find?q=ana_privx", BLOCKED), u0 = await get("/api/friends/find?q=nobody_privx", BLOCKED);
  ok(fb._text === f0._text && fb.s === f0.s && sb._text === s0._text && sb.s === s0.s && ub2._text === u0._text && ub2.s === u0.s, "every lookup: a blocked golfer gets the same bytes as for a golfer who does not exist");
  const la = await get("/api/friends", ANA); ok(!la.incoming.some((x) => x.id === BLOCKED.id) && la.incoming.some((x) => x.id === STRANGER.id), "friend request: the blocked golfer's request never reached Ana; the stranger's is waiting");
  ok((await view(STRANGER)).s === 403 && (await view(BLOCKED)).s === 403, "friend request: asking opens nothing");
  const byCode = await post("/api/friends/request", LEGACY, { code: ANA.id }); ok(byCode.state === "sent" && JSON.stringify(Object.keys(JSON.parse(byCode._text)).sort()) === '["id","name","ok","state"]' && !leaks(byCode), "friend request by code returns a name and nothing else");
  const ghost = await post("/api/friends/request", LEGACY, { code: "a_NOSUCHACCOUNT00" }); ok(ghost.s === 404 && !leaks(ghost), "friend request by a code that is not an account finds nobody");
  await post("/api/friends/cancel", STRANGER, { id: ANA.id }); await post("/api/friends/cancel", LEGACY, { id: ANA.id }); }

// ---- 5. guessed / legacy shapes and id mutations ----
{ const id = ANA.id, shapes = [`/api/account/card/${id}/`, `/api/account/card/${id}/rounds`, `/api/account/card?id=${id}`, `/api/account/card/`, `/api/account/cards/${id}`, `/api/account/${id}`, `/api/account/${id}/card`, `/api/account/${id}/rounds`, `/api/account/rounds/${id}`, `/api/account/stats/${id}`, `/api/account/hcp/${id}`, `/api/account/friends/${id}`, `/api/account/profile/${id}`,
    `/api/user/${id}`, `/api/users/${id}`, `/api/profile/${id}`, `/api/friends/${id}`, `/api/friends/view/${id}/rounds`, `/api/friends/view/${id}/`, `/api/friends/view?id=${id}`, `/api/friends/card/${id}`, `/api/friend/${id}`, `/api/account/card/${encodeURIComponent(id)}%2F..%2F${id}`, `/api/account/card/%2e%2e/me`, `/API/ACCOUNT/CARD/${id}`, `//api/account/card/${id}`,
    `/api/account/find?id=${id}`, `/api/account/find?u=${id}`, `/api/history/${id}`, `/api/stats/${id}`, `/api/handicap/${id}`, `/card/${id}`, `/fr-peer/view?viewer=${FRIEND.id}`, `/api/account/fr-peer/view?viewer=${FRIEND.id}`, `/api/friends/fr-peer/view?viewer=${FRIEND.id}`, `/api/account/card/${id}/fr-peer/view?viewer=${FRIEND.id}`, `/ident`, `/currentsecret`, `/api/account/currentsecret`, `/lifecycle`, `/api/account/lifecycle`];
  for (const [who, A] of [["signed out", null], ...AUD.filter(([w]) => w !== "friend")]) { const bad = [];
    for (const p of shapes) for (const m of [get, post]) { const r = await m(p, A, m === post ? { id, viewer: FRIEND.id, from: FRIEND.id } : undefined); if (leaks(r) || /"secret"/.test(r._text)) bad.push(p); }
    ok(bad.length === 0, `${who}: ${shapes.length} guessed and legacy route shapes (GET and POST) return nothing of Ana's (${bad.join(", ") || "none leak"})`); }
  { const bad = []; for (const p of shapes) { const r = await get(p, FRIEND); if (HARD.test(r._text) || /"secret"|"scores"|"players"/.test(r._text)) bad.push(p); } ok(bad.length === 0, `accepted friend: the same shapes never return a snapshot, a code or the secret (${bad.join(", ") || "none"})`); }
  const muts = [id.slice(0, -1), id + "A", id.toLowerCase(), id.toUpperCase(), id.replace(/^a_/, "a-"), id.replace(/^a_/, ""), "a_" + "A".repeat(14), "a_" + "0".repeat(14), id.slice(0, 8) + "AAAAAAAA", "ana_privx", "@ana_privx", "acct_" + id, "me", "self", "*", "x".repeat(81), FRIEND.id];
  const bad = []; for (const m of muts) for (const f of [view, card]) { const r = await f(STRANGER, encodeURIComponent(m)); if (!((r.s === 403 && r._text === REFUSAL) || r.s === 404 || r.s === 405) || leaks(r)) bad.push(m + ":" + r.s); }
  ok(bad.length === 0, `id guessing: ${muts.length} near-miss and made-up ids answer like any non-friend, with nothing to tell a real id from a wrong one (${bad.join(", ") || "all refused"})`);
  const self = await view(STRANGER, STRANGER.id); ok(self.s === 403 && self._text === REFUSAL, "your own id is not a friend view either"); }

// ---- 6. the account object: every secretless route is on this list ----
{ const src = readFileSync("worker/UserProfile.ts", "utf8") + readFileSync("worker/friends.ts", "utf8");
  const paths = [...new Set([...src.matchAll(/(?:endsWith|includes)\("(\/[^"]+)"\)|path === "(\/[^"]+)"/g)].map((m) => m[1] || m[2]))];
  ok(paths.length >= 30 && paths.includes("/me") && paths.includes("/fr-peer/view") && paths.includes("/fr/list"), `the account object's routes were read from its source (${paths.length})`);
  // Secretless by design: Worker-internal only (objects are not publicly addressable). Anything else must be 401.
  const OPEN = new Set(["/create", "/ident", "/currentsecret", "/lifecycle", "/acctlog", "/__age-tomb", "/fr-peer/", "/fr-peer/view", "/fr-peer/incoming", "/fr-peer/accepted", "/fr-peer/drop",
    "/fr-peer/list", "/fr-peer/listed", "/fr-peer/findable", "/fr-peer/found", "/fr-peer/invite", "/comp-gone", "/comp-archive"]); // P13: ids of a shared friends list; "may I be named?"; "may I be found?"; an event invitation from a friend; "this event was deleted, take it off the list"; "this event was archived, fold it away" (each checked below)
  const ns = await mf.getDurableObjectNamespace("USER_PROFILE"), stub = ns.get(ns.idFromName(ANA.id));
  const probe = "zz_probe_0000"; const unexpected = [], leaky = [];
  for (const p of paths) for (const m of ["GET", "POST", "PUT", "DELETE"]) {
    const r = await stub.fetch(`https://do${p.endsWith("/") ? p + "x" : p}?viewer=${probe}&id=${probe}&rev=1`, { method: m, headers: { "content-type": "application/json" }, ...(m === "GET" ? {} : { body: JSON.stringify({ from: probe, id: probe, viewer: probe, code: "NOPE", name: "x" }) }) });
    const t = await r.text();
    if (r.status !== 401 && !OPEN.has(p)) unexpected.push(`${m} ${p} -> ${r.status}`);
    if (p !== "/currentsecret" && (leaks({ _text: t }) || (OPEN.has(p) && /"rounds":\[|"scores"/.test(t)))) leaky.push(`${m} ${p}`);
  }
  ok(unexpected.length === 0, `account object: without the secret only the listed Worker-internal routes answer (${unexpected.join("; ") || "all others 401"})`);
  ok(leaky.length === 0, `account object: no secretless route returns rounds, the seed or the friend list (${leaky.join("; ") || "none"})`);
  const idn = await (await stub.fetch("https://do/ident")).text(); ok(JSON.stringify(Object.keys(JSON.parse(idn)).sort()) === '["exists","name","ok"]', `account object: /ident is a name and an exists flag (${idn})`);
  const lc = JSON.parse(await (await stub.fetch("https://do/lifecycle")).text()); ok(lc.rounds === 2 && !("secret" in lc) && !HARD.test(JSON.stringify(lc)), "account object: /lifecycle (platform owner's deletion preview) is counts only");
  for (const [who, A] of [["a stranger", STRANGER], ["a legacy friend", LEGACY], ["a pending requester", PENDING], ["a blocked golfer", BLOCKED], ["a made-up id", { id: probe }]]) { const r = await stub.fetch("https://do/fr-peer/view?viewer=" + A.id); const t = await r.text(); ok(r.status === 403 && t === REFUSAL, `account object: the view asked directly for ${who} is refused by the owner's object itself (${r.status})`); }
  // P13 — the three routes added for the friends list and for discoverability answer a stranger with nothing.
  for (const [who, A] of [["a stranger", STRANGER], ["a legacy friend", LEGACY], ["a pending requester", PENDING], ["a blocked golfer", BLOCKED]]) {
    const l = await stub.fetch("https://do/fr-peer/list?viewer=" + A.id), n = await stub.fetch(`https://do/fr-peer/listed?of=${A.id}&viewer=${A.id}`), c = await stub.fetch(`https://do/fr-peer/view?viewer=${A.id}&card=${"0".repeat(24)}`); const nt = await n.text();
    ok(l.status === 403 && (await l.text()) === REFUSAL && nt === '{"ok":false}' && c.status === 403, `account object: ${who} is refused the friends list, the name and a scorecard by the owner's object itself (${l.status} ${nt} ${c.status})`);
    const iv = await stub.fetch("https://do/fr-peer/invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: A.id, name: "Eve", token: "ABCDEFGHJKLM", kind: "round", to: "#/r/ABCD" }) });
    ok(iv.status === 403 && !leaks({ _text: await iv.text() }), `account object: an invitation from ${who} is not taken in (${iv.status})`); }
  // P14 — golfer search: with its two switches off (as every account starts) the account says nothing, whoever asks.
  for (const [who, A] of [["a stranger", STRANGER], ["an accepted friend", FRIEND], ["a blocked golfer", BLOCKED]]) { const r = await stub.fetch("https://do/fr-peer/found?viewer=" + A.id), t = await r.text(); ok(t === '{"ok":false}', `account object: a search on behalf of ${who} is told nothing about Ana (${t})`); }
  for (const p of ["/dir/put", "/dir/find", "/gf/read", "/gf/add", "/gf/seen", "/fr/listing"]) { const r = await stub.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); ok(r.status === 401 || r.status === 404, `account object: ${p} answers nobody without the secret (${r.status})`); }
  { const r = await stub.fetch("https://do/fr-peer/view"); ok(r.status === 403, "account object: a view with no viewer is refused"); }
  // P15 — "this event was deleted": takes that one code off the account's list, says nothing back, and no public address reaches it
  { const G = await signup("gon_privx", "Gone Golfer"), other = await put("/api/account/league", G, { code: "KEEPLG", name: "Keep" }), one = await put("/api/account/league", G, { code: "GONELG", name: "Gone" }), codes = async () => ((await get("/api/account/leagues", G)).leagues || []).map((l) => l.code).sort().join();
    ok(other.s === 200 && one.s === 200 && (await codes()) === "GONELG,KEEPLG", "(setup) an account lists two leagues");
    const pub = []; for (const p of ["/comp-gone", "/api/account/comp-gone", `/api/account/card/${G.id}/comp-gone`]) for (const who of [null, STRANGER, G]) await post(p, who, { id: G.id, kind: "league", code: "GONELG" }).then((r) => { if (r.s === 200 && /"ok":true/.test(r._text)) pub.push(p); });
    ok(pub.length === 0 && (await codes()) === "GONELG,KEEPLG", `no public address takes an event off an account's list (${pub.join(", ") || "none"})`);
    const arc = async () => ((await get("/api/account/leagues", G)).leagues || []).filter((l) => l.archived).map((l) => l.code).join(), pubA = [];
    for (const p of ["/comp-archive", "/api/account/comp-archive", `/api/account/card/${G.id}/comp-archive`]) for (const who of [null, STRANGER, G]) await post(p, who, { id: G.id, kind: "league", code: "GONELG", on: true }).then((r) => { if (r.s === 200 && /"ok":true/.test(r._text)) pubA.push(p); });
    ok(pubA.length === 0 && (await arc()) === "", `no public address archives an event in an account's list (${pubA.join(", ") || "none"})`);
    const ta = await (await ns.get(ns.idFromName(G.id)).fetch("https://do/comp-archive", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "league", code: "GONELG", on: true }) })).text();
    ok(ta === '{"ok":true}' && (await arc()) === "GONELG" && (await codes()) === "GONELG,KEEPLG", `account object: an archived event is folded away by its code alone, nothing is removed and the answer holds nothing (${ta})`);
    const t = await (await ns.get(ns.idFromName(G.id)).fetch("https://do/comp-gone", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "league", code: "GONELG" }) })).text();
    ok(t === '{"ok":true}' && (await codes()) === "KEEPLG", `account object: a deleted event is taken off by its code alone; the rest stays and the answer holds nothing (${t})`); }
  // a forged "accepted" from the Worker side for a request Ana never sent creates nothing
  const fa = await stub.fetch("https://do/fr-peer/accepted", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: STRANGER.id, name: "Eve" }) });
  ok(fa.status === 409 && (await view(STRANGER)).s === 403, "account object: an acceptance for a request Ana never sent is refused"); }
{ const adm = await get("/api/admin/account-deletions", TESTCLUB), anon = await get("/api/admin/account-deletions", null);
  ok(adm.s !== 200 && anon.s !== 200 && !leaks(adm), `the deletion preview is not readable with an account sign-in alone, test-club owner included (${adm.s}/${anon.s})`);
  const og = await get("/api/org/gss-test-club/get", TESTCLUB); ok(og.s === 200 && !leaks(og) && !og._text.includes(ANA.id), "the test club's own view names its members only; Ana is not in it"); }

// ---- 7. source inventory: who calls the secretless reads ----
{ const files = readdirSync("worker").filter((f) => f.endsWith(".ts") && !f.startsWith("_"));
  const count = (needle) => { const out = {}; for (const f of files) { const n = readFileSync("worker/" + f, "utf8").split(needle).length - 1; if (n) out[f] = n; } return JSON.stringify(out); };
  const expect = (needle, want) => ok(count(needle) === JSON.stringify(want), `source: "${needle}" is called only where reviewed (${count(needle)})`);
  expect("do/fr-peer/list?", { "friendRoutes.ts": 1 });                   // after /fr/has as well
  expect("do/fr-peer/listed", { "friendRoutes.ts": 1 });                  // only for ids the shared list gave
  expect("do/fr-peer/findable", { "friendRoutes.ts": 1 });
  expect("do/fr-peer/found", { "friendRoutes.ts": 1 });                   // P14: only for ids the opt-in list gave, and the account decides again
  expect("do/fr-peer/invite", { "invites.ts": 1 });                        // sender signed in; the receiver's object takes it from a friend only
  expect("do/fr-peer/view", { "friendRoutes.ts": 1 });                    // after /fr/has on the viewer's own account
  expect("do/currentsecret", { "index.ts": 2, "tournamentRoutes.ts": 1 }); // login reconcile, recovery redeem, tournament history write
  expect("do/lifecycle", { "gap4Routes.ts": 1 });                          // platform owner's deletion preview
  expect('do/me"', { "index.ts": 3 });                                      // me, export, recovery: always the caller's own stub + secret
  expect("do/card\"", {});                                                 // the open card read no longer exists
  ok(!/endsWith\("\/card"\)/.test(readFileSync("worker/UserProfile.ts", "utf8")), "source: the account object has no /card route");
  const idx = readFileSync("worker/index.ts", "utf8"); ok(!/USER_PROFILE\.idFromName\([^)]*\)\)\.fetch\(\s*`https:\/\/do\$\{/.test(idx) && !/USER_PROFILE[^\n]*fetch\([^\n]*\+ path/.test(idx), "source: no Worker route forwards a client-chosen path to an account object"); }

await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
