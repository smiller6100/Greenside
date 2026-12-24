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
//__NEXT__

console.log(`\nGAP4: ${pass} passed, ${fail} failed`);
await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
process.exit(fail ? 1 : 0);
