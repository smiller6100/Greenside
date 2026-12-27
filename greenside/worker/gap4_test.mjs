// GAP STREAM 4 — sandbox competitions, account-side league list, rate limits, audit, account lifecycle, System
// section and course claims. One miniflare harness; every section states exactly what it proves.
//   A. test-club leagues and Ryder Cups are tester-only on every golfer-facing route and on the Cup's socket; an
//      ordinary league and Cup answer exactly as before, to anyone
//   B. "My leagues" follows the account (the account-side league list)
//   F. rate limits (admin key, account create, round create, cup create, invite codes, provider proxy) and audit
//   G. account export entry + deletion REQUEST (nothing is destroyed)
//   H. health + readiness for the System section
//   I. course claims: recorded, reviewed, audited; approval grants nothing; selecting a course grants nothing
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/gap4_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nwsFake, isNws } from "./fixtures/nws_fake.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "gap4-"));
let outbound = () => new Response("no network in test", { status: 599 });
const mk = (extra = {}) => new Miniflare({ outboundService: (req) => outbound(req), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { const d = JSON.parse(t); return { s: r.status, _text: t, ...(d && typeof d === "object" && !Array.isArray(d) ? d : { _v: d }) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250)}.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const put = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "PUT", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", headers: { "cf-connecting-ip": fip() }, body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
// a socket whose frames are collected; next(type) waits for the first not-yet-taken frame of that type
const sock = async (path) => {
  const r = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket", "cf-connecting-ip": fip() } });
  const ws = r.webSocket; if (!ws) return { status: r.status, ws: null };
  const frames = []; let closed = null; ws.accept();
  ws.addEventListener("message", (e) => { try { frames.push(JSON.parse(e.data)); } catch { /* */ } });
  ws.addEventListener("close", (e) => { closed = e.code; });
  return { status: r.status, ws, frames, get closed() { return closed; }, send: (o) => ws.send(JSON.stringify(o)),
    next: (type) => until(() => { const i = frames.findIndex((f) => f.type === type && !f._seen); if (i < 0) return null; frames[i]._seen = true; return frames[i]; }, 5000) };
};

// ---------------------------------------------------------------- setup
const OWN = await acct("Owner"), GOLF = await acct("Golfer");
await mf.dispose(); mf = mk({ PLATFORM_OWNERS: OWN.id }); await mf.ready;
const SBO = "gss-test-club";
const tc = await J(await post("/api/org/test-club", OWN, {}));
const joinAs = async (name, role, org = SBO, by = OWN) => { const a = await acct(name); const inv = await J(await post(`/api/org/${org}/invite`, by, { role })); const r = await J(await post(`/api/org/${org}/accept`, a, { code: inv.code })); if (!r.ok) throw new Error("join failed " + JSON.stringify(r)); return a; };
const STAFF = await joinAs("Staff", "manager"), TESTER = await joinAs("Tester", "viewer");
const ORD = (await J(await post("/api/org/create", GOLF, { name: "Ordinary Golf Club" }))).orgId;
ok(tc.ok && ORD, "setup: the test club and an ordinary club");

// ---------------------------------------------------------------- A. test-club leagues and Cups are tester-only
const LG = await J(await post(`/api/org/${SBO}/league`, STAFF, { name: "Zqx Test League", tz: "America/Chicago" }));
const CP = await J(await post(`/api/org/${SBO}/cup`, STAFF, { cfg: { name: "Zqx Test Cup" } }));
const OL = await J(await post(`/api/org/${ORD}/league`, GOLF, { name: "Ordinary League", tz: "America/Chicago" }));
const OC = await J(await post(`/api/org/${ORD}/cup`, GOLF, { cfg: { name: "Ordinary Cup" } }));
const PL = await J(await post("/api/league/create", GOLF, { name: "Private League", creatorName: "Golfer" }));
const PC = await J(await post("/api/cup/create", GOLF, { name: "Private Cup" }));
ok(LG.ok && LG.env === "test" && CP.ok && CP.env === "test" && OL.env === "prod" && OC.ok && PL.ok && PC.code, "A: setup — a test-club league and Cup, an ordinary club's league and Cup, a private league and Cup");
const RND = await J(await post("/api/round", GOLF, { name: "Any round", courseName: "Somewhere", players: [{ id: "p1", name: "G", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 })) }));
const refused = (x) => x.s === 403 && x.error === "sandbox-auth" && x.sandbox === true && !x._text.includes("Zqx");
{ // every golfer-facing league route, as a signed-out visitor and as a signed-in golfer who is not a tester
  const routes = [["GET", "info"], ["GET", "state"], ["GET", "standings"], ["POST", "join"], ["POST", "claim-info"], ["POST", "submit"], ["POST", "confirm"], ["POST", "link"], ["POST", "readiness"], ["POST", "admin"], ["POST", "commish"], ["POST", "start"]];
  const bad = [];
  for (const who of [null, GOLF]) for (const [m, a] of routes) {
    if (!who && (a === "join" || a === "commish" || a === "link")) { const x = await J(await post(`/api/league/${LG.code}/${a}`, null, {})); if (x.s !== 401 || x._text.includes("Zqx")) bad.push(`anon ${a} ${x.s}`); continue; } // account required comes first; nothing of the league is told
    const x = await J(m === "GET" ? await get(`/api/league/${LG.code}/${a}`, who) : await post(`/api/league/${LG.code}/${a}`, who, { name: "X", claim: "abc", eventId: "e1", roundCode: RND.code, op: "league.settings", action: "list" }));
    if (!refused(x)) bad.push(`${who ? "golfer" : "anon"} ${m} ${a} -> ${x.s} ${x.error || ""}`);
  }
  ok(bad.length === 0, `A: all 12 league routes refuse a visitor and a non-tester with 403 sandbox-auth and tell nothing of the league (${bad.join("; ") || "24 answers"})`);
  // the same routes for a tester: never the sandbox refusal
  const info = await J(await get(`/api/league/${LG.code}/info`, TESTER)), st = await J(await get(`/api/league/${LG.code}/state`, TESTER)), jn = await J(await post(`/api/league/${LG.code}/join`, TESTER, { name: "Tester", hcp: 12 }));
  ok(info.s === 200 && info.name === "Zqx Test League" && st.error !== "sandbox-auth" && jn.s === 200 && jn.ok === true && !!jn.memberId, `A: a tester reads the test league and joins it (info ${info.s}, join ${jn.s} ${jn.error || ""})`);
  const mine = await J(await get(`/api/league/${LG.code}/state`, TESTER, { "x-league-token": jn.memberToken }));
  ok(mine.s === 200 && mine.ok === true && (mine.members || []).some((m) => m.name === "Tester"), "A: the tester's own roster spot opens the league's state");
  // a client cannot claim to be the Worker
  const forged = await J(await get(`/api/league/${LG.code}/info`, GOLF, { "x-sbx-internal": "1" })), forgedCup = await J(await get(`/api/cup/${CP.code}`, GOLF, { "x-sbx-internal": "1" }));
  ok(refused(forged) && refused(forgedCup), `A: a client-sent internal marker is ignored (league ${forged.s}, Cup ${forgedCup.s})`);
  // the member token alone (no account) is not enough: a removed tester's old device learns nothing
  const tokOnly = await J(await get(`/api/league/${LG.code}/state`, null, { "x-league-token": jn.memberToken }));
  ok(refused(tokOnly), `A: a roster credential without an eligible account opens nothing (${tokOnly.s})`);
}
{ // the Cup: plain read, invite check, account seat, commissioner route, history export
  const bad = [];
  for (const who of [null, GOLF]) {
    const r1 = await J(await get(`/api/cup/${CP.code}`, who)); if (!refused(r1)) bad.push(`read ${r1.s}`);
    const r2 = await J(await get(`/api/cup/${CP.code}/invite?i=abc`, who)); if (!refused(r2)) bad.push(`invite ${r2.s}`);
    const r5 = await J(await post(`/api/cup/${CP.code}/history`, who, { ptoken: "x" })); if (!(who ? refused(r5) : r5.s === 403 || r5.s === 401)) bad.push(`history ${r5.s}`);
    if (who) { const r3 = await J(await post(`/api/cup/${CP.code}/account`, who, { action: "join", name: "G" })); if (!refused(r3)) bad.push(`account ${r3.s}`);
      const r4 = await J(await post(`/api/cup/${CP.code}/commish`, who, { action: "list" })); if (!refused(r4)) bad.push(`commish ${r4.s}`); }
  }
  ok(bad.length === 0, `A: the test Cup's read, invite check, seat, commissioner and history routes refuse a visitor and a non-tester (${bad.join("; ") || "ok"})`);
  const t = await J(await get(`/api/cup/${CP.code}`, TESTER));
  ok(t.s === 200 && t.name === "Zqx Test Cup", `A: a tester reads the test Cup (${t.s})`);
}
{ // the Cup's socket
  const anon = await sock(`/api/cup/${CP.code}`);
  const first = await anon.next("sbxAuth");
  ok(!!first && anon.frames.length === 1 && !JSON.stringify(anon.frames).includes("Zqx"), `A: a socket on the test Cup is told only to prove an account; no state (${JSON.stringify(anon.frames).slice(0, 80)})`);
  anon.send({ type: "join", name: "Intruder" }); const again = await anon.next("sbxAuth");
  ok(!!again && !anon.frames.some((f) => f.type === "state"), "A: anything sent before the proof is dropped and answered with the same request");
  anon.send({ type: "sbxHello", acctId: GOLF.id, acctSecret: GOLF.secret }); const den = await anon.next("sbxDenied");
  ok(!!den && (await until(() => anon.closed === 4403)) && !anon.frames.some((f) => f.type === "state"), `A: a real account that is not a tester is refused and the socket is closed (${anon.closed})`);
  const wrong = await sock(`/api/cup/${CP.code}`); await wrong.next("sbxAuth"); wrong.send({ type: "sbxHello", acctId: TESTER.id, acctSecret: "not-the-secret" });
  ok(!!(await wrong.next("sbxDenied")) && !wrong.frames.some((f) => f.type === "state"), "A: a tester's id with the wrong secret is refused");
  const t = await sock(`/api/cup/${CP.code}`); await t.next("sbxAuth"); t.send({ type: "sbxHello", acctId: TESTER.id, acctSecret: TESTER.secret });
  const st = await t.next("state");
  ok(!!st && st.state.name === "Zqx Test Cup" && st.state.code === CP.code, "A: a tester proves the account and receives the Cup");
  // a watching non-proved socket hears no broadcast; the tester's does
  const lurk = await sock(`/api/cup/${CP.code}`); await lurk.next("sbxAuth");
  const con = await J(await post(`/api/org/${SBO}/cup/${CP.code}/console`, STAFF, {}));
  const org = await sock(`/api/cup/${CP.code}`); await org.next("sbxAuth"); org.send({ type: "sbxHello", acctId: STAFF.id, acctSecret: STAFF.secret }); await org.next("state");
  org.send({ type: "staffHello", token: con.adminToken, acctId: STAFF.id, acctSecret: STAFF.secret }); await org.next("state");
  org.send({ type: "meta", token: con.adminToken, teams: { A: { name: "Zqx Reds" }, B: { name: "Zqx Blues" } } });
  const upd = await until(() => t.frames.find((f) => f.type === "state" && JSON.stringify(f.state.teams).includes("Zqx Reds")));
  ok(con.ok && !!upd, `A: (control) an organizer's change reaches the proved tester's socket (console ${con.s})`);
  ok(lurk.frames.length === 1 && lurk.frames[0].type === "sbxAuth", `A: ...and never the socket that proved nothing (${lurk.frames.map((f) => f.type).join(",")})`);
  // revocation: the tester leaves the club; their open socket hears nothing more and their next message closes it
  const mem = await J(await get(`/api/org/${SBO}/get`, OWN));
  const rm = await J(await post(`/api/org/${SBO}/revoke`, OWN, { accountId: TESTER.id }));
  const afterRead = await J(await get(`/api/cup/${CP.code}`, TESTER)), afterLg = await J(await get(`/api/league/${LG.code}/info`, TESTER));
  ok(rm.ok === true && refused(afterRead) && refused(afterLg), `A: a tester removed from the club is refused on the very next read of the Cup and the league (remove ${rm.s} ${rm.error || ""}; ${afterRead.s}/${afterLg.s}; members ${(mem.members || []).length})`);
  const fresh = await sock(`/api/cup/${CP.code}`); await fresh.next("sbxAuth"); fresh.send({ type: "sbxHello", acctId: TESTER.id, acctSecret: TESTER.secret });
  ok(!!(await fresh.next("sbxDenied")), "A: ...and on a new socket");
  for (const s of [t, lurk, org, wrong, fresh]) { try { s.ws.close(); } catch { /* */ } }
}
{ // ordinary competitions are untouched: no account, no marker, same answers
  const a = await J(await get(`/api/league/${OL.code}/info`, null)), b = await J(await get(`/api/cup/${OC.code}`, null)), c = await J(await get(`/api/league/${PL.code}/info`, null)), d = await J(await get(`/api/cup/${PC.code}`, null));
  ok(a.s === 200 && a.name === "Ordinary League" && b.s === 200 && b.name === "Ordinary Cup" && c.s === 200 && c.name === "Private League" && d.s === 200 && d.name === "Private Cup", `A: an ordinary club's and a private league and Cup are read by a signed-out visitor exactly as before (${a.s}/${b.s}/${c.s}/${d.s})`);
  const s = await sock(`/api/cup/${PC.code}`); const st = await s.next("state");
  ok(!!st && st.state.name === "Private Cup" && s.frames[0].type === "state" && !s.frames.some((f) => f.type === "sbxAuth"), "A: an ordinary Cup's socket sends its state at once and never asks for an account");
  const os = await sock(`/api/cup/${OC.code}`); ok(!!(await os.next("state")) && !os.frames.some((f) => f.type === "sbxAuth"), "A: so does an ordinary club's Cup");
  try { s.ws.close(); os.ws.close(); } catch { /* */ }
  // the club's own Course Management list still shows both test competitions to its staff
  const comps = await J(await get(`/api/org/${SBO}/competitions`, STAFF));
  ok(comps.ok && comps.competitions.some((x) => x.type === "league" && x.code === LG.code) && comps.competitions.some((x) => x.type === "cup" && x.code === CP.code), "A: the test club's Course Management still lists its league and Cup");
}

// ---------------------------------------------------------------- B. "My leagues" follows the account
{ const A = await acct("Ann");
  const none = await J(await get("/api/account/leagues", null)), empty = await J(await get("/api/account/leagues", A));
  ok(none.s === 401 && empty.s === 200 && Array.isArray(empty.leagues) && empty.leagues.length === 0, `B: the league list needs the account; a new account's list is empty (${none.s}/${empty.s})`);
  // P15-E: a club's league enters a golfer's own list only once that golfer is in it
  const early = await J(await put("/api/account/league", A, { code: OL.code, name: "Ordinary League" }));
  ok(early.s === 409 && early.error === "not-a-participant" && !(await J(await get("/api/account/leagues", A))).leagues.length, `B: a club's league this golfer has not joined is refused (${early.s} ${early.error})`);
  await post(`/api/league/${OL.code}/join`, A, { name: "Ann", hcp: 9 });
  const p1 = await J(await put("/api/account/league", A, { code: PL.code, name: "Private League" })), p2 = await J(await put("/api/account/league", A, { code: OL.code, name: "Ordinary League" })), p1b = await J(await put("/api/account/league", A, { code: PL.code, name: "Private League" }));
  const l = await J(await get("/api/account/leagues", A));
  ok(p1.ok && p2.ok && p1b.ok && l.leagues.length === 2 && l.leagues[0].code === PL.code && l.leagues[1].code === OL.code && JSON.stringify(Object.keys(l.leagues[0]).sort()) === JSON.stringify(["code", "name", "ts"]), `B: two leagues are kept once each, newest first, as code + name + time only — never a roster credential (${JSON.stringify(l.leagues.map((x) => x.code))})`);
  const bad = await J(await put("/api/account/league", A, { code: "x", name: "n" })), other = await J(await get("/api/account/leagues", GOLF));
  ok(bad.s === 400 && other.leagues.length === 0, "B: a malformed code is refused; another account's list is its own");
  const me = await J(await get("/api/account/me", A)), ex = await J(await get("/api/account/export", A));
  ok(me.leagues.length === 2 && ex.data.leagues.length === 2 && ex.format === "gs2-account-export-1", "B: the list is part of the account record and of the account export");
  const del = await J(await mf.dispatchFetch(`${base}/api/account/league`, { method: "DELETE", headers: { ...auth(A), "content-type": "application/json" }, body: JSON.stringify({ code: PL.code }) })); const l2 = await J(await get("/api/account/leagues", A));
  ok(del.ok && l2.leagues.length === 1 && l2.leagues[0].code === OL.code, "B: leaving a league removes it from the account's list");
  // the second device: the list names the league; the league itself re-attaches the account to its OWN roster spot
  const jn = await J(await post(`/api/league/${PL.code}/join`, A, { name: "Ann", hcp: 9 })); await put("/api/account/league", A, { code: PL.code, name: "Private League" });
  const dev2 = await J(await get("/api/account/leagues", A)), att = await J(await post(`/api/league/${PL.code}/join`, A, { attachOnly: true })), attOther = await J(await post(`/api/league/${PL.code}/join`, STAFF, { attachOnly: true }));
  ok(jn.ok && dev2.leagues.some((x) => x.code === PL.code) && att.ok === true && att.memberId === jn.memberId && attOther.s === 404 && attOther.error === "not_member", `B: on a new device the account's list leads back to the same roster spot (${att.memberId === jn.memberId}); an account that is not in the league gets nothing (${attOther.s})`);
}

// ---------------------------------------------------------------- F. rate limits and audit
const IP = (n) => ({ "cf-connecting-ip": `203.0.113.${n}` });
const raw = (method, p, a, b, h) => mf.dispatchFetch(`${base}${p}`, { method, headers: { ...auth(a), "content-type": "application/json", ...h }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });
const secLog = async () => (await J(await get("/api/admin/security-log", null, { "x-admin-key": "K" }))).events || [];
{ // wrong admin key
  const codes = []; for (let i = 0; i < 12; i++) codes.push((await raw("GET", "/api/admin/stats", null, undefined, { ...IP(10), "x-admin-key": "wrong" + i })).status);
  ok(codes.slice(0, 10).every((c) => c === 401) && codes[10] === 429 && codes[11] === 429, `F: ten wrong administrator keys from one address are refused as wrong; the eleventh and twelfth are rate-limited (${codes.join(",")})`);
  const right = await raw("GET", "/api/admin/stats", null, undefined, { ...IP(10), "x-admin-key": "K" }), elsewhere = await raw("GET", "/api/admin/stats", null, undefined, { ...IP(11), "x-admin-key": "K" });
  ok(right.status === 429 && elsewhere.status === 200, `F: while limited, that address learns nothing even with the right key (${right.status}); the owner at another address is unaffected (${elsewhere.status})`);
  const noKey = await raw("GET", "/api/admin/stats", null, undefined, IP(10));
  ok(noKey.status === 401, "F: a request with no key is not a guess and is answered as before");
  const chk = await J(await raw("POST", "/api/admin/check", null, {}, { ...IP(12), "x-admin-key": "K" }));
  const ev = await until(async () => { const e = await secLog(); return e.some((x) => x.op === "admin-signin" && x.key === "platform:admin-signin") && e.filter((x) => x.op === "admin-key-refused").length === 10 ? e : null; });
  ok(chk.ok === true && !!ev && ev.find((x) => x.op === "admin-signin").by.startsWith("admin-key:") && ev.filter((x) => x.op === "admin-key-refused").every((x) => /^addr:[0-9a-f]{10}$/.test(x.by) && !JSON.stringify(x).includes("203.0.113") && !JSON.stringify(x).includes("wrong")), "F: the sign-in is audited with the key's fingerprint; each refused attempt is audited with a one-way tag of the address, never the address or the key tried");
}
{ // device accounts
  const codes = []; for (let i = 0; i < 122; i++) codes.push((await raw("POST", "/api/account/create", null, { name: "n" }, IP(20))).status);
  ok(codes.slice(0, 120).every((c) => c === 200) && codes[120] === 429 && codes[121] === 429, `F: 120 device accounts an hour from one address, then 429 (${codes.filter((c) => c === 200).length} ok, ${codes.filter((c) => c === 429).length} limited)`);
  ok((await raw("POST", "/api/account/create", null, { name: "n" }, IP(21))).status === 200, "F: another address still creates accounts");
}
{ // rounds: per account when signed in, per address otherwise
  const body = { name: "R", courseName: "Limit Park", players: [{ id: "p1", name: "G", hcp: 10 }], course: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 })) };
  const U = await acct("Roundy"), V = await acct("Other");
  const codes = []; for (let i = 0; i < 121; i++) codes.push((await raw("POST", "/api/round", U, body, IP(30))).status);
  ok(codes.slice(0, 120).every((c) => c === 200) && codes[120] === 429, `F: one account starts 120 rounds in an hour, the 121st is refused (${codes.filter((c) => c === 200).length}/${codes[120]})`);
  const same = await J(await raw("POST", "/api/round", V, body, IP(30))), anon = await J(await raw("POST", "/api/round", null, body, IP(30)));
  ok(same.s === 200 && !!same.code && anon.s === 200 && !!anon.code, "F: another golfer on the SAME address, signed in or not, still starts a round (the limit is the account's, not the clubhouse network's)");
  const lim = await J(await raw("POST", "/api/round", U, body, IP(31)));
  ok(lim.s === 429 && lim.error === "rate-limited" && lim.retryable === true && /few minutes/.test(lim.message), "F: the refusal follows the account to another address and says to try again in a few minutes");
  // scoring on an existing round is untouched by the limit
  const sc = await sock(`/api/round/${same.code}/connect`); const st = sc.ws ? await sc.next("state") : null;
  ok(!!st, "F: a round that exists is opened and scored as before"); try { sc.ws.close(); } catch { /* */ }
}
{ // limiter down: everything above FAILS OPEN
  const mf2 = new Miniflare({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), ORG: DO("Organization") } }); // no RATE_LIMIT binding
  await mf2.ready;
  const f2 = (m, p, b, h = {}) => mf2.dispatchFetch(`${base}${p}`, { method: m, headers: { "content-type": "application/json", ...IP(40), ...h }, ...(b ? { body: JSON.stringify(b) } : {}) });
  const a = await (await f2("POST", "/api/account/create", { name: "x" })).json();
  const r = await f2("POST", "/api/round", { name: "R", courseName: "Open Park", players: [{ id: "p1", name: "G", hcp: 10 }], course: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 })) }, { "x-account-id": a.accountId, "x-account-secret": a.secret });
  const c = await f2("POST", "/api/cup/create", { name: "C" }, { "x-account-id": a.accountId, "x-account-secret": a.secret });
  let bad = 0; for (let i = 0; i < 12; i++) if ((await f2("GET", "/api/admin/stats", null, { "x-admin-key": "nope" })).status !== 401) bad++;
  ok(a.ok && r.status === 200 && c.status === 200 && bad === 0 && (await f2("GET", "/api/admin/stats", null, { "x-admin-key": "K" })).status === 200, `F: with the limiter unreachable, accounts, rounds and Cups are still created and the administrator still signs in (${r.status}/${c.status}, ${bad} wrong answers)`);
  await mf2.dispose();
}
{ // Cups: 20 an hour per account
  const U = await acct("Cuppy"); const codes = []; for (let i = 0; i < 21; i++) codes.push((await raw("POST", "/api/cup/create", U, { name: "C" + i }, IP(50))).status);
  ok(codes.slice(0, 20).every((c) => c === 200) && codes[20] === 429 && (await raw("POST", "/api/cup/create", GOLF, { name: "Mine" }, IP(50))).status === 200, `F: 20 Ryder Cups an hour per account, then 429; another account on the same address is unaffected (${codes.filter((c) => c === 200).length})`);
}
{ // wrong invite codes
  const U = await acct("Guesser"); const codes = []; for (let i = 0; i < 11; i++) codes.push((await J(await raw("POST", `/api/org/${ORD}/accept`, U, { code: "WRONG" + i }, IP(60)))));
  ok(codes.slice(0, 10).every((c) => c.s !== 429 && c.ok !== true) && codes[10].s === 429 && codes[10].error === "rate-limited", `F: ten wrong invite codes an hour per account, the eleventh is refused before the code is looked at (${codes.map((c) => c.s).join(",")})`);
  const inv = await J(await post(`/api/org/${ORD}/invite`, GOLF, { role: "viewer" }));
  const stillOut = await J(await raw("POST", `/api/org/${ORD}/accept`, U, { code: inv.code }, IP(60)));
  const W = await acct("Welcome"); const okJoin = await J(await raw("POST", `/api/org/${ORD}/accept`, W, { code: inv.code }, IP(60)));
  ok(stillOut.s === 429 && okJoin.ok === true && okJoin.role === "viewer", `F: the guesser stays out even with a real code (${stillOut.s}); a new member with the right code joins the same club from the same address, and a right code is never counted`);
}
{ // club staff changes are audited (who, what, to whom; never the invite code)
  const M = await acct("Promoted"); const invM = await J(await post(`/api/org/${ORD}/invite`, GOLF, { role: "viewer" })); await post(`/api/org/${ORD}/accept`, M, { code: invM.code }); const inv0code = () => invM.code;
  const sr = await J(await post(`/api/org/${ORD}/setrole`, GOLF, { accountId: M.id, newRole: "manager" })), rv = await J(await post(`/api/org/${ORD}/revoke`, GOLF, { accountId: M.id }));
  const T = await joinAs("Heir", "admin", ORD, GOLF);
  const tBad = await J(await post(`/api/org/${ORD}/transfer-initiate`, GOLF, { toAccountId: STAFF.id })), ti = await J(await post(`/api/org/${ORD}/transfer-initiate`, GOLF, { toAccountId: T.id })), ta = await J(await post(`/api/org/${ORD}/transfer-accept`, T, {})), denied = await J(await post(`/api/org/${ORD}/setrole`, STAFF, { accountId: GOLF.id, newRole: "viewer" }));
  const ev = await until(async () => { const e = (await secLog()).filter((x) => x.key === "org:" + ORD); return ["staff-invite", "staff-accept", "staff-setrole", "staff-revoke"].every((o) => e.some((x) => x.op === o)) ? e : null; });
  const by = (o) => (ev || []).filter((x) => x.op === o);
  ok(sr.ok && rv.ok && !!ev, `F: invite, accept, role change and removal each leave an audit row for the club (${(ev || []).map((x) => x.op).join(",")})`);
  ok(!!ev && by("staff-setrole")[0].by === "acct:" + GOLF.id && by("staff-setrole")[0].detail.target === M.id && by("staff-setrole")[0].detail.role === "manager" && by("staff-setrole")[0].detail.was === "viewer" && by("staff-revoke")[0].detail.target === M.id && by("staff-accept").some((x) => x.by === "acct:" + M.id && x.detail.role === "viewer"), "F: the rows say who acted, on whom, and the role before and after");
  ok(!!ev && !JSON.stringify(ev).includes(inv0code()) && denied.ok !== true && !ev.some((x) => x.by === "acct:" + STAFF.id && x.op === "staff-setrole"), "F: no invite code is in the audit trail, and a refused change leaves no row");
  const tev = await until(async () => { const e = (await secLog()).filter((x) => x.key === "org:" + ORD && x.op.startsWith("staff-transfer")); return e.length >= 2 ? e : null; });
  ok(tBad.ok !== true && ti.ok === true && ta.ok === true && !!tev && tev.length === 2 && tev.some((x) => x.op === "staff-transfer-initiate" && x.by === "acct:" + GOLF.id && x.detail.target === T.id) && tev.some((x) => x.op === "staff-transfer-accept" && x.by === "acct:" + T.id), `F: starting and accepting an ownership transfer are each audited once; a refused transfer (to a non-member) is not (${(tev || []).map((x) => x.op).join(",")})`);
}
{ // account events live in the account's own log
  const made = await J(await raw("POST", "/api/account/signup", null, { username: "gap4user", password: "secret-pass-1", name: "Gap Four" }, IP(70)));
  const A = { id: made.accountId, secret: made.secret };
  await raw("POST", "/api/account/login", null, { username: "gap4user", password: "secret-pass-1" }, IP(70)); await get("/api/account/export", A);
  const lg = await until(async () => { const d = await J(await get("/api/account/deletion-request", A)); const raw2 = await J(await mf.dispatchFetch(`${base}/api/account/export`, { headers: auth(A) })); return raw2.s === 200 ? d : null; });
  const st = await (await mf.getDurableObjectNamespace("USER_PROFILE")).get((await mf.getDurableObjectNamespace("USER_PROFILE")).idFromName(A.id)).fetch("https://do/lifecycle").then((r) => r.json());
  ok(made.ok && !!lg && st.ok && st.log >= 3 && st.username === "gap4user", `F: sign-up, sign-in and export are recorded in the account's own event log (${st.log} entries)`);
}
{ // provider proxy: cache misses only, per address; over the limit nothing new is asked and nothing is cached as a miss
  await mf.dispose(); let asked = 0;
  outbound = (req) => { const u = new URL(req.url); if (u.hostname === "api.golfcourseapi.com") { asked++; return Response.json({ courses: [{ id: 900 + asked, club_name: "Zed Provider Club " + asked, course_name: "", location: { city: "X", state: "WI" } }] }); } if (isNws(req.url)) return nwsFake(req.url, { station: { lat: 43.12, lng: -89.12 } }); return new Response("no network in test", { status: 599 }); };
  mf = mk({ PLATFORM_OWNERS: OWN.id, GOLF_API_KEY: "test-key", PROV_LIMIT: "5" }); await mf.ready;
  const s = (q, ip) => mf.dispatchFetch(`${base}/api/courses/search?q=${q}`, { headers: IP(ip) }).then(J);
  const first = []; for (let i = 0; i < 5; i++) first.push(await s("zedmiss" + i, 80));
  ok(asked === 5 && first.every((x) => x.s === 200 && x.courses.length === 1), `F: five new course searches from one address each ask the provider once (${asked})`);
  const again = await s("zedmiss0", 80);
  ok(asked === 5 && again.courses.length === 1, "F: a repeated search is answered from the cache without asking the provider");
  await until(async () => (await s("zedmiss1", 80)) && true, 300);
  const over = await s("zednew", 80), cachedStill = await s("zedmiss3", 80);
  ok(asked === 5 && over.s === 200 && Array.isArray(over.courses) && over.courses.length === 0 && cachedStill.courses.length === 1, `F: over the budget a NEW search still answers 200 from the catalog and cache, and the provider is not asked (${asked}); cached answers keep working`);
  const elsewhere = await s("zednew", 81);
  ok(asked === 6 && elsewhere.courses.length === 1, `F: the same new search from another address asks the provider and finds the course: the throttled answer was not cached as a miss (${asked})`);
  const wxOver = await J(await mf.dispatchFetch(`${base}/api/weather?lat=43.111&lng=-89.111`, { headers: IP(80) })), wxOk = await J(await mf.dispatchFetch(`${base}/api/weather?lat=43.111&lng=-89.111`, { headers: IP(81) })), wxNow = await J(await mf.dispatchFetch(`${base}/api/weather?lat=43.111&lng=-89.111`, { headers: IP(80) }));
  ok(wxOver.ok === false && wxOver.throttled === true && wxOk.ok === true && wxOk.tempF === 61 && wxNow.ok === true && wxNow.tempF === 61, "F: weather over the budget is simply not shown; once anyone has fetched it, the throttled address gets the cached reading too");
  const noIp = []; for (let i = 0; i < 8; i++) noIp.push(await mf.dispatchFetch(`${base}/api/courses/search?q=zednoip${i}`).then(J));
  ok(noIp.every((x) => x.courses.length === 1), "F: without a real client address (a local harness is always 127.0.0.1) there is no shared bucket to exhaust");
  outbound = () => new Response("no network in test", { status: 599 });
}

// ---------------------------------------------------------------- G. account export and the deletion REQUEST
{ const A = await acct("Leaver"), B = await acct("Friendly");
  const rd = await J(await put("/api/account/round", A, { code: "ZZGAP1", me: "p1", savedAt: Date.now(), endedAt: Date.now(), name: "Solo", courseName: "Limit Park", course: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 })), players: [{ id: "p1", name: "Leaver", hcp: 10 }, { id: "p2", name: "Pal", hcp: 12 }], scores: { p1: { 1: 4 } }, source: "casual" }));
  const club = (await J(await post("/api/org/create", A, { name: "Leaver's Club" }))).orgId;
  await put("/api/account/league", A, { code: PL.code, name: "Private League" });
  const before = await J(await get("/api/account/me", A));
  const anon = await J(await post("/api/account/deletion-request", null, { confirm: true })), noConfirm = await J(await post("/api/account/deletion-request", A, { reason: "x" }));
  ok(anon.s === 401 && noConfirm.s === 400 && noConfirm.error === "confirm-required", `G: a deletion request needs the account and an explicit confirmation (${anon.s}/${noConfirm.s})`);
  const rq = await J(await post("/api/account/deletion-request", A, { confirm: true, reason: "Moving away" }));
  ok(rq.s === 200 && rq.ok && rq.executed === false && rq.request.status === "requested" && rq.request.reason === "Moving away" && /Nothing has been deleted/.test(rq.message), `G: the request is recorded and says plainly that nothing has been deleted (${rq.s})`);
  const again = await J(await post("/api/account/deletion-request", A, { confirm: true })), mine = await J(await get("/api/account/deletion-request", A));
  ok(again.request.id === rq.request.id && mine.request.id === rq.request.id && mine.executed === false, "G: asking again returns the same request; the golfer can read its status");
  const after = await J(await get("/api/account/me", A)), login = await J(await get("/api/account/export", A));
  ok(rd.ok !== false && JSON.stringify(after.rounds) === JSON.stringify(before.rounds) && after.rounds.length === 1 && after.orgs.length === 1 && after.leagues.length === 1 && login.s === 200, "G: after the request the account still signs in and holds every round, club and league it had");
  const notOwner = await J(await get("/api/admin/account-deletions", A)), list = await J(await get("/api/admin/account-deletions", null, { "x-admin-key": "K" }));
  const q = (list.requests || []).find((x) => x.id === rq.request.id);
  ok(notOwner.s === 401 && list.ok && list.executes === false && !!q && q.by === A.id && q.account.name === "Leaver" && q.body.reason === "Moving away", `G: only the platform owner sees the request (${notOwner.s}), with who asked and why`);
  const cnt = (arr, re) => (arr.find((x) => re.test(x.what)) || {}).count;
  ok(!!q && cnt(q.preview.remove, /^Saved rounds/) === 1 && cnt(q.preview.remove, /^Friendships/) === 0 && cnt(q.preview.remove, /^Test-club rounds/) === 0 && cnt(q.preview.remove, /^Club memberships that are not/) === 0 && cnt(q.preview.remove, /^Username/) === 0 && cnt(q.preview.anonymise, /^League roster/) === 1 && cnt(q.preview.anonymise, /^Rounds played with other/) === 1 && cnt(q.preview.anonymise, /^Ryder Cup seats/) === 0,
    `G: the preview counts exactly what would be removed (1 round, 0 friendships) and what would be anonymised (1 league spot, 1 shared round) (${JSON.stringify(q && q.preview.remove.filter((x) => x.count).map((x) => [x.what.slice(0, 14), x.count]))})`);
  ok(!!q && q.preview.blockers.length === 1 && /Leaver's Club/.test(q.preview.blockers[0].detail) && /transferred/.test(q.preview.blockers[0].detail) && q.preview.notChecked.length === 2, "G: owning a club is listed as something to resolve first, and the preview says what it did not check");
  const bad = await J(await post("/api/admin/account-deletions", null, { id: q.id, decision: "execute", reason: "do it" }, { "x-admin-key": "K" })), noWhy = await J(await post("/api/admin/account-deletions", null, { id: q.id, decision: "execute" }, { "x-admin-key": "K" }));
  ok(bad.s === 400 && bad.error === "bad-decision" && JSON.stringify(bad.allowed) === JSON.stringify(["acknowledged", "declined"]) && noWhy.s === 400 && noWhy.error === "bad-decision", "G: the owner can acknowledge or decline (a note is optional); there is no way to execute a deletion");
  const ack = await J(await post("/api/admin/account-deletions", null, { id: q.id, decision: "acknowledged", reason: "Will review with the golfer" }, { "x-admin-key": "K" }));
  const end = await J(await get("/api/account/me", A)), list2 = await J(await get("/api/admin/account-deletions", null, { "x-admin-key": "K" }));
  ok(ack.ok && ack.request.status === "acknowledged" && ack.request.decision.granted.length === 0 && JSON.stringify(end.rounds) === JSON.stringify(before.rounds) && end.orgs.length === 1 && (await J(await get("/api/account/export", A))).s === 200, "G: acknowledging it changes the request only: the account, its rounds and its club are exactly as before");
  ok(list2.audit.some((x) => x.op === "account-delete-requested" && x.id === q.id && x.by === "acct:" + A.id) && list2.audit.some((x) => x.op === "account-delete-acknowledged" && x.id === q.id && x.by.startsWith("admin-key:") && x.reason === "Will review with the golfer"), "G: the request and the decision are both in the audit trail with who and why");
  // withdraw (a second golfer)
  const r2 = await J(await post("/api/account/deletion-request", B, { confirm: true })), wd = await J(await mf.dispatchFetch(`${base}/api/account/deletion-request`, { method: "DELETE", headers: auth(B) })), g2 = await J(await get("/api/account/deletion-request", B));
  const list3 = await J(await get("/api/admin/account-deletions", null, { "x-admin-key": "K" }));
  ok(r2.ok && wd.ok && g2.request === null && list3.requests.find((x) => x.id === r2.request.id).status === "withdrawn" && list3.audit.some((x) => x.op === "account-delete-withdrawn" && x.id === r2.request.id), "G: a golfer withdraws their own request; the owner's list and the audit trail show it withdrawn");
}

// ---------------------------------------------------------------- H. health and readiness (read-only)
{ const h = await J(await get("/api/admin/health", null, { "x-admin-key": "K" })), r = await J(await get("/api/admin/readiness", null, { "x-admin-key": "K" })), anon = await J(await get("/api/admin/health", GOLF));
  ok(h.s === 200 && h.ok === true && h.readOnly === true && typeof h.build === "string" && h.config && typeof h.counts === "object" && anon.s === 401, `H: the health endpoint answers the administrator only, read-only (${h.s}/${anon.s})`);
  ok(r.s === 200 && Array.isArray(r.checks) && r.checks.length > 0 && r.checks.every((c) => typeof c.id === "string" && typeof c.pass === "boolean" && typeof c.detail === "string") && typeof r.safe === "object", `H: the readiness preflight lists its checks with a pass / fail and a reason each (${r.checks && r.checks.length})`);
}

// ---------------------------------------------------------------- I. course claims
{ const REP = await acct("Course Rep"), G2 = await acct("Just A Golfer");
  const white = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: [4, 5, 3][i % 3], si: i + 1, yards: [380, 510, 160][i % 3] }));
  const oc = await J(await post("/api/courses/contribute", GOLF, { confirmed: true, course: { name: "Claimable Park Golf Club", where: "Anytown, WI", lat: 44.21, lng: -88.31, holes: white, tees: [{ name: "White", holes: white }] } }));
  // a golfer selects the course and plays it: no administrative access of any kind follows
  const rnd = await J(await post("/api/round", G2, { name: "My round", courseName: "Claimable Park Golf Club", courseId: oc.id, lat: 44.21, lng: -88.31, players: [{ id: "p1", name: "G", hcp: 10 }], course: white, teeName: "White" }));
  const probe = async (who) => { const me = await J(await get("/api/account/me", who)); const out = { orgs: (me.orgs || []).length };
    out.access = (await J(await get("/api/admin/access", who))).role; out.session = (await post("/api/admin/session", who, {})).status; out.stats = (await get("/api/admin/stats", who)).status; out.claimsAdmin = (await get("/api/admin/course-claims", who)).status;
    out.correct = (await post("/api/admin/courses/correct", who, { id: oc.id, reason: "x" })).status; out.orgGet = (await get(`/api/org/${ORD}/get`, who)).status; out.orgOuting = (await post(`/api/org/${ORD}/outing`, who, { name: "X" })).status; out.orgInvite = (await J(await post(`/api/org/${ORD}/invite`, who, { role: "admin" }))).ok === true;
    out.displayCourse = (await post(`/api/org/${ORD}/display-course`, who, { courseId: oc.id })).status; return out; };
  const pG = await probe(G2);
  ok(!!rnd.code && pG.orgs === 0 && pG.access === null && pG.session === 404 && pG.stats === 401 && pG.claimsAdmin === 401 && pG.correct === 401 && pG.orgGet === 403 && pG.orgOuting === 403 && pG.orgInvite === false && pG.displayCourse === 403, `I: a golfer who selects a course and plays it gains no administrative access: no club, no admin role, every admin and club route refused (${JSON.stringify(pG)})`);
  // the claim
  const anon = await J(await post("/api/course-claims", null, { courseName: "X" })), thin = await J(await post("/api/course-claims", REP, { courseId: oc.id, courseName: "Claimable Park Golf Club", role: "GM", evidence: "trust me", contact: "gm@claimable.example" }));
  ok(anon.s === 401 && thin.s === 400 && thin.error === "evidence-required", `I: a claim needs an account and real evidence text (${anon.s}/${thin.s})`);
  const body = { courseId: oc.id, courseName: "Claimable Park Golf Club", where: "Anytown, WI", role: "General Manager", evidence: "I am listed as General Manager on the club's website staff page and can answer the pro shop phone.", contact: "gm@claimable.example" };
  const cl = await J(await post("/api/course-claims", REP, body)), dup = await J(await post("/api/course-claims", REP, body));
  ok(cl.s === 200 && cl.ok && cl.status === "requested" && cl.granted.length === 0 && /does not change your access/.test(cl.message) && dup.id === cl.id && dup.existing === true, `I: the claim is recorded once, grants nothing, and says so (${cl.s})`);
  const mine = await J(await get("/api/course-claims", REP)), others = await J(await get("/api/course-claims", G2));
  ok(mine.claims.length === 1 && mine.claims[0].status === "requested" && mine.claims[0].course === "Claimable Park Golf Club" && !mine._text.includes("evidence") && others.claims.length === 0, "I: the claimant sees their own claim's status; nobody else's");
  const pR = await probe(REP); ok(JSON.stringify(pR) === JSON.stringify(pG), `I: sending a claim changes none of that for the claimant (${JSON.stringify(pR)})`);
  const adm = await J(await get("/api/admin/course-claims", null, { "x-admin-key": "K" })); const q = (adm.requests || []).find((x) => x.id === cl.id);
  ok(adm.ok && !!q && q.by === REP.id && q.body.evidence === body.evidence && q.body.role === "General Manager" && q.body.contact === body.contact && q.body.courseId === oc.id && /changes no access/.test(adm.note), "I: the platform owner sees the claim with its evidence, role and contact in Course Data Admin's list");
  const viaRep = await J(await post("/api/admin/course-claims", REP, { id: cl.id, decision: "approved", reason: "self" })), badDec = await J(await post("/api/admin/course-claims", null, { id: cl.id, decision: "grant-owner", reason: "nope" }, { "x-admin-key": "K" })), noWhy = await J(await post("/api/admin/course-claims", null, { id: cl.id }, { "x-admin-key": "K" }));
  ok(viaRep.s === 401 && badDec.s === 400 && noWhy.s === 400 && noWhy.error === "bad-decision", `I: the claimant cannot decide their own claim (${viaRep.s}); a decision is approve or decline, never silence`);
  const cardBefore = await J(await get(`/api/courses/${oc.id}`, GOLF));
  const ap = await J(await post("/api/admin/course-claims", null, { id: cl.id, decision: "approved", reason: "Confirmed by phone with the pro shop" }, { "x-admin-key": "K" }));
  const pA = await probe(REP), cardAfter = await J(await get(`/api/courses/${oc.id}`, GOLF)), mine2 = await J(await get("/api/course-claims", REP));
  ok(ap.ok && ap.request.status === "approved" && ap.request.decision.granted.length === 0 && JSON.stringify(pA) === JSON.stringify(pG) && cardAfter._text === cardBefore._text && mine2.claims[0].status === "approved", `I: APPROVAL grants nothing by itself: the claimant still has no club, no admin role and every route refused, and the course record is byte-identical (${JSON.stringify(pA)})`);
  const twice = await J(await post("/api/admin/course-claims", null, { id: cl.id, decision: "declined", reason: "changed my mind" }, { "x-admin-key": "K" }));
  const adm2 = await J(await get("/api/admin/course-claims", null, { "x-admin-key": "K" }));
  ok(twice.s === 409 && adm2.audit.some((x) => x.op === "course-claim-requested" && x.id === cl.id) && adm2.audit.some((x) => x.op === "course-claim-approved" && x.id === cl.id && x.reason === "Confirmed by phone with the pro shop" && x.requester === REP.id && Array.isArray(x.granted) && x.granted.length === 0 && x.by.startsWith("admin-key:")), "I: a decided claim cannot be decided again; request and decision are audited with who, why and 'granted: nothing'");
  const c2 = await J(await post("/api/course-claims", G2, { ...body, evidence: "I once played here and would like to be in charge of it please." })), dc = await J(await post("/api/admin/course-claims", null, { id: c2.id, decision: "declined", reason: "Not a representative" }, { "x-admin-key": "K" }));
  ok(c2.ok && dc.ok && dc.request.status === "declined" && (await J(await get("/api/course-claims", G2))).claims[0].status === "declined", "I: a claim can be declined; the claimant sees that");
}


console.log(`\nGAP4: ${pass} passed, ${fail} failed`);
await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
process.exit(fail ? 1 : 0);
