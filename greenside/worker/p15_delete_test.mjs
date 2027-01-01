// P15-E — deleting a competition and keeping club authority apart from taking part, against the REAL backend
// (worker/index.ts + every Durable Object in workerd under miniflare).
//   A  the owner's case: a club league whose only season was deleted (0 members, no season) can be deleted; nothing brings
//      it back; the same name can be used again; season deletion asks for no reason and is recorded
//   B  who may delete: member, pro shop, revoked staff, another club, a stranger, the club route on a private event
//   C  a golfer's own league: scored weeks, members' lists and schedule, invitations and claim codes, late writes
//   D  Ryder Cups: personal and club; a socket that was already open; late offline writes; invite; finished-Cup export
//   E  outings: sign-up link, late scores, the golfer's own round; a private outing by its host
//   F  tournaments: club (3 rounds: the later rounds go too) and private; a late personal copy is still filed
//   G  a step that fails half way is finished by deleting again, and no list keeps an entry nobody can remove
//   H  staff access never makes its holder a golfer (league, Cup route, Cup socket, roster) and personal play is unchanged
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p15_delete_test.mjs
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost", PERSIST = mkdtempSync(join(tmpdir(), "p15del-"));
console.log("P15-E: deleting competitions, and staff authority apart from taking part (full worker)");
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { const j = JSON.parse(t); return Array.isArray(j) ? { s: r.status, list: j } : { ...j, s: r.status }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.${100 + Math.floor(++ipn / 250)}.${ipn % 250 + 1}`;
const call = (method, p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method, headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, ...(b !== undefined && method !== "GET" ? { body: JSON.stringify(b) } : {}) }).then(J);
const post = (p, a, b = {}, h) => call("POST", p, a, b, h), get = (p, a, h) => call("GET", p, a, undefined, h), put = (p, a, b, h) => call("PUT", p, a, b, h);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const member = async (org, A, role) => { const m = await acct(role); const inv = await post(`/api/org/${org}/invite`, A, { role }); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; };
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 25)); } };
const obj = async (kind, code, path, body) => { const n = await mf.getDurableObjectNamespace(kind); return J(await n.get(n.idFromName(code)).fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })); };
const M9 = { "x-gs-ctx": "mgmt" }, G9 = { "x-gs-ctx": "golfer" }, V2 = { "x-league-client": "2" };
const lAdm = (code, a, key, b, h = {}) => post(`/api/league/${code}/admin`, a, b, { ...V2, "x-league-admin": key || "", ...h });
const clubDel = (org, kind, code, a, confirm = true, more = {}, h = {}) => post(`/api/org/${org}/${kind}/${code}/delete`, a, { ...(confirm ? { confirm: true } : {}), ...more }, h);
const ownDel = (kind, code, a, confirm = true, more = {}) => post(`/api/comp/${kind}/${code}/delete`, a, { ...(confirm ? { confirm: true } : {}), ...more });
const comps = async (org, a) => (await get(`/api/org/${org}/competitions`, a)).competitions || [];
const view = (org, a) => get(`/api/org/${org}/get`, a);
const HOLES = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
await seedCourse(mf, { name: "Lakeside GC", lat: 43.1, lng: -88.1, holes: HOLES });
const COURSE = { name: "Lakeside GC", id: "", lat: 43.1, lng: -88.1, holes: HOLES };
const SEASON = { name: "2026", start: "2026-04-01", end: "2027-03-30", format: "net" };
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

const OWN = await acct("Olive Owner"), LAKE = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
const MGR = await member(LAKE, OWN, "manager"), PRO = await member(LAKE, OWN, "proshop"), EXM = await member(LAKE, OWN, "manager");
const OWN2 = await acct("Pat Other"), HILL = (await post("/api/org/create", OWN2, { name: "Hill CC" })).orgId;
const ANN = await acct("Ann Archer"), BEN = await acct("Ben Baker"), CAM = await acct("Cam Cole");

// ---------------------------------------------------------------- A. the owner's league
{
  const L = await post(`/api/org/${LAKE}/league`, MGR, { name: "Tuesday Night" }), K = L.adminSecret;
  const sid = (await lAdm(L.code, MGR, K, { op: "season.save", season: SEASON }, M9)).seasons[0].id;
  const del = await lAdm(L.code, MGR, K, { op: "season.delete", seasonId: sid }, M9);
  ok(del.ok && del.seasons.length === 0, "A: the season is deleted without typing a reason");
  ok((del.leagueHistory || []).some((x) => x.op === "season.delete" && /^staff:/.test(x.by) && x.at > 0 && /2026/.test(x.detail)), "A: who, when and which season is recorded by itself, even with no weeks");
  const left = (await comps(LAKE, MGR)).find((c) => c.code === L.code);
  ok(left && left.summary.members === 0 && left.summary.seasons === 0, "A: REPRODUCED — deleting the season leaves the league itself in Course Management (0 members, no season)");
  const pv = await clubDel(LAKE, "league", L.code, MGR, false);
  ok(pv.ok && pv.preview && pv.name === "Tuesday Night" && pv.counts.members === 0 && pv.counts.seasons === 0 && !("accts" in pv), "A: asking first names the league and what it holds, and changes nothing");
  ok((await comps(LAKE, MGR)).some((c) => c.code === L.code), "A: after the question the league is still there");
  const d = await clubDel(LAKE, "league", L.code, MGR);
  ok(d.ok && d.deleted && d.s === 200, "A: the league with no season is deleted by the club's manager, no reason asked");
  ok(!(await comps(LAKE, MGR)).some((c) => c.code === L.code) && !(await view(LAKE, MGR)).events.some((e) => e.code === L.code), "A: it is gone from Course Management and from the club's event list");
  const au = (await view(LAKE, MGR)).eventAudit || [];
  ok(au[0]?.action === "delete" && au[0].by === MGR.id && au[0].type === "league" && au[0].code === L.code && au[0].name === "Tuesday Night" && au[0].at > 0, "A: the club's history records who deleted what and when");
  ok(!(await view(LAKE, PRO)).eventAudit, "A: that history is shown to staff who manage events only");
  const st = await get(`/api/league/${L.code}/state`, MGR, { ...V2, "x-league-admin": K, ...M9 }), inf = await get(`/api/league/${L.code}/info`);
  ok(st.s === 410 && st.error === "deleted" && inf.s === 410 && !inf.ok, "A: its code answers 'deleted' to a screen that is still open and to a shared link");
  const late = await lAdm(L.code, MGR, K, { op: "season.save", season: SEASON }, M9), jn = await post(`/api/league/${L.code}/join`, ANN, { name: "Ann" });
  ok(late.error === "deleted" && jn.error === "deleted", "A: a delayed setup change and a join are refused");
  const mk = await obj("LEAGUE", L.code, "/create", { name: "Ghost", code: L.code, adminSecret: "x".repeat(16) }), ra = await obj("ORG", LAKE, "/event-add", { type: "league", code: L.code, name: "Ghost" });
  ok(mk.error === "deleted" && !(ra.ok), "A: the code cannot be created again");
  const n = await mf.getDurableObjectNamespace("ORG"), re = await J(await n.get(n.idFromName(LAKE)).fetch("https://do/event-add", { method: "POST", headers: { "x-actor": MGR.id }, body: JSON.stringify({ type: "league", code: L.code, name: "Ghost" }) }));
  ok(re.error === "deleted" && re.s === 409 && !(await view(LAKE, MGR)).events.some((e) => e.code === L.code), "A: a delayed re-registration cannot put it back on the club's list");
  ok((await post(`/api/org/${LAKE}/league/${L.code}/console`, MGR)).error === "deleted", "A: the console says deleted");
  const again = await clubDel(LAKE, "league", L.code, MGR);
  ok(again.ok && again.already, "A: deleting twice is the same as deleting once");
  const L2 = await post(`/api/org/${LAKE}/league`, MGR, { name: "Tuesday Night" });
  ok(L2.ok && L2.code !== L.code && (await comps(LAKE, MGR)).filter((c) => c.name === "Tuesday Night").length === 1, "A: a new league with the same name works and is the only one listed");
  // a week with nothing in it, and an old app that still sends a reason
  const s2 = (await lAdm(L2.code, MGR, L2.adminSecret, { op: "season.save", season: SEASON }, M9)).seasons[0].id;
  const ev = (await lAdm(L2.code, MGR, L2.adminSecret, { op: "event.save", event: { seasonId: s2, date: day(3), holes: 9, name: "Week 1" } }, M9)).events[0];
  const we = await lAdm(L2.code, MGR, L2.adminSecret, { op: "event.delete", eventId: ev.id, ifRev: ev.rev, reason: "typed by an older app" }, M9);
  ok(we.ok && we.leagueHistory.some((x) => x.op === "event.delete" && x.reason === "typed by an older app"), "A: a reason an older app still sends is accepted and kept " + JSON.stringify(we).slice(0, 300));
}

// ---------------------------------------------------------------- B. who may delete
{
  const L = await post(`/api/org/${LAKE}/league`, MGR, { name: "Senior League" });
  await post(`/api/league/${L.code}/join`, ANN, { name: "Ann Archer" }, G9);
  const grant = (await post(`/api/org/${LAKE}/league/${L.code}/console`, EXM)).adminSecret;
  await post(`/api/org/${LAKE}/revoke`, OWN, { accountId: EXM.id });
  ok((await clubDel(LAKE, "league", L.code, null)).s === 401, "B: signed out is refused");
  for (const [who, a] of [["pro shop staff without the management role", PRO], ["a golfer in the league", ANN], ["a stranger", CAM], ["staff whose access was removed", EXM], ["another club's owner", OWN2]])
    { const r = await clubDel(LAKE, "league", L.code, a), q = await clubDel(LAKE, "league", L.code, a, false); ok(!r.ok && r.s === 403 && !q.ok && !q.name, `B: ${who} cannot delete it or ask what it holds (${r.error})`); }
  const x = await clubDel(HILL, "league", L.code, OWN2); ok(!x.ok && x.error === "other-facility", "B: another club's route cannot reach it");
  ok(grant && (await ownDel("league", L.code, EXM, true, { token: grant })).error === "club-event", "B: a removed manager's old grant does not delete it as if it were personal");
  ok((await ownDel("league", L.code, MGR)).error === "club-event", "B: a club's league is deleted only as the club");
  ok((await clubDel(LAKE, "league", L.code, MGR, true, {}, G9)).s === 403, "B: a request from personal golf never uses club authority");
  ok((await comps(LAKE, MGR)).some((c) => c.code === L.code), "B: after every refusal the league is intact");
  const P = await post("/api/league/create", ANN, { name: "Ann's League" });
  ok((await clubDel(LAKE, "league", P.code, OWN)).error === "private-event", "B: a club cannot delete a golfer's own league");
  ok((await ownDel("league", P.code, BEN)).error === "forbidden" && (await get(`/api/league/${P.code}/info`)).ok, "B: only its commissioner may");
  ok((await clubDel(LAKE, "league", L.code, OWN)).ok, "B: the club's owner may delete what a manager created");
}

// ---------------------------------------------------------------- C. a golfer's own league
{
  const P = await post("/api/league/create", ANN, { name: "Lunch League", creatorName: "Ann" }), A = { ...V2, "x-league-admin": P.adminSecret };
  const ma = await post(`/api/league/${P.code}/join`, ANN, { name: "Ann Archer", hcp: 10 }), mb = await post(`/api/league/${P.code}/join`, BEN, { name: "Ben Baker", hcp: 12 });
  ok(ma.memberToken && mb.memberToken, "C: the commissioner of a personal league still plays in it");
  const sid = (await lAdm(P.code, ANN, P.adminSecret, { op: "season.save", season: SEASON })).seasons[0].id;
  await lAdm(P.code, ANN, P.adminSecret, { op: "event.save", event: { seasonId: sid, date: day(1), holes: 18, name: "Week 1" } });
  await put("/api/account/league", ANN, { code: P.code, name: "Lunch League" }); await put("/api/account/league", BEN, { code: P.code, name: "Lunch League" });
  const sees = async (a) => ((await get(`/api/golf?day=${day(0)}`, a)).events || []).some((e) => e.hash === `#/leagues/${P.code}`);
  ok(await sees(BEN), "C: a member's schedule has the week");
  const guest = (await lAdm(P.code, ANN, P.adminSecret, { op: "member.save", member: { name: "Guest Gus" } })).members?.find((m) => m.name === "Guest Gus");
  const claim = guest && (await lAdm(P.code, ANN, P.adminSecret, { op: "member.invite", memberId: guest.id }));
  const code1 = claim?.claim?.code || ""; ok((await post(`/api/league/${P.code}/claim-info`, null, { claim: code1 })).ok, "C: setup: a personal claim code works before " + JSON.stringify(claim).slice(0, 80));
  ok((await ownDel("league", P.code, BEN)).error === "forbidden", "C: a member cannot delete it");
  const pv = await ownDel("league", P.code, ANN, false); ok(pv.ok && pv.counts.members >= 2 && pv.counts.weeks === 1, "C: the question says how many golfers, seasons and weeks go");
  const round = await post("/api/round", BEN, { formats: { net: true }, players: [{ id: "p1", name: "Ben", hcp: 12 }], course: HOLES, courseName: "Lakeside GC" });
  const snap = { code: round.code, date: Date.now(), courseName: "Lakeside GC", course: HOLES, players: [{ id: "p1", name: "Ben", hcp: 12 }], scores: { p1: { 1: 4, 2: 5 } }, formats: { net: true } };
  await put("/api/account/round", BEN, snap);
  ok((await ownDel("league", P.code, ANN)).ok, "C: its commissioner deletes the whole league");
  ok(await until(async () => !(await get("/api/account/leagues", BEN)).leagues.length && !(await get("/api/account/leagues", ANN)).leagues.length), "C: it leaves every member's own list");
  ok(!(await sees(BEN)) && !(await sees(ANN)), "C: and their schedules");
  ok((await put("/api/account/league", BEN, { code: P.code, name: "Lunch League" })).error === "deleted" && !(await get("/api/account/leagues", BEN)).leagues.length, "C: a phone that syncs its old list later cannot put it back");
  ok((await post(`/api/league/${P.code}/submit`, BEN, { roundCode: round.code }, { ...V2, "x-league-token": mb.memberToken })).error === "deleted", "C: a round queued offline is refused as deleted");
  ok((await post(`/api/league/${P.code}/join`, CAM, { name: "Cam" })).error === "deleted" && (await post(`/api/league/${P.code}/claim-info`, null, { claim: code1 })).error === "deleted", "C: the join code and a personal claim code stop working");
  ok((await get("/api/account/me", BEN)).rounds.some((r) => r.code === round.code), "C: the round Ben played is still in Ben's history");
  { const n = await mf.getDurableObjectNamespace("USER_PROFILE"), l = await J(await n.get(n.idFromName(ANN.id)).fetch("https://do/delreq", { headers: { "x-secret": ANN.secret } })); ok((l.log || []).some((x) => x.op === "competition-deleted" && x.detail?.code === P.code), "C: recorded in the commissioner's account log " + JSON.stringify(l).slice(0, 200)); }
  ok((await post("/api/league/create", ANN, { name: "Lunch League" })).ok, "C: the same name can be used again");
}

// ---------------------------------------------------------------- D. Ryder Cups
const sock = async (code) => { const r = await mf.dispatchFetch(`${base}/api/cup/${code}/connect`, { headers: { Upgrade: "websocket" } }); const ws = r.webSocket; if (!ws) return null; ws.accept(); const o = { msgs: [], closed: 0, send: (m) => { try { ws.send(JSON.stringify(m)); } catch { /* */ } }, close: () => { try { ws.close(); } catch { /* */ } } }; ws.addEventListener("message", (e) => { try { o.msgs.push(JSON.parse(e.data)); } catch { /* */ } }); ws.addEventListener("close", (e) => { o.closed = e.code || 1000; }); return o; };
{
  const C = await post("/api/cup/create", ANN, { name: "Fall Cup", creatorName: "Ann", teams: { A: { name: "Red" }, B: { name: "Blue" } }, course: COURSE });
  const seat = await post(`/api/cup/${C.code}/account`, ANN, { action: "join", name: "Ann Archer", hcp: 10, token: C.adminToken });
  ok(!!seat.token, "D: a personal commissioner still joins their own Cup");
  await put("/api/account/cup", ANN, { code: C.code, name: "Fall Cup" });
  const s = await sock(C.code); await until(() => s.msgs.length);
  ok((await ownDel("cup", C.code, BEN)).error === "forbidden" && (await clubDel(LAKE, "cup", C.code, OWN)).error === "private-event", "D: nobody else can delete it");
  const pv = await ownDel("cup", C.code, ANN, false); ok(pv.ok && pv.name === "Fall Cup" && pv.counts.golfers === 1, "D: the question names it and counts its golfers");
  ok((await ownDel("cup", C.code, ANN)).ok, "D: its commissioner deletes the Cup");
  ok(await until(() => s.msgs.some((m) => m.type === "deleted")), "D: an open Cup screen is told");
  s.send({ type: "meta", token: C.adminToken, name: "Back again" }); await get(`/api/cup/${C.code}`);
  const g = await get(`/api/cup/${C.code}`); ok(g.s === 404 && g.error === "deleted", "D: its code answers deleted (404, which every app version already understands)");
  ok((await post(`/api/cup/${C.code}/history`, ANN)).error === "deleted", "D: the history export says deleted, not 'never existed' (a golfer's kept Cup record stays)");
  const s2 = await sock(C.code); ok(!s2, "D: a socket that reconnects with a late score is not accepted");
  ok((await post(`/api/cup/${C.code}/account`, BEN, { action: "join", name: "Ben", hcp: 9 })).error === "deleted" && (await get(`/api/cup/${C.code}/invite?i=abcdefabcdef`)).error === "deleted", "D: its invitation and a join are refused");
  ok((await obj("CUP_EVENT", C.code, "/init", { name: "Ghost", code: C.code, adminToken: "y".repeat(20) })).error === "deleted", "D: the code cannot be created again");
  ok(await until(async () => !((await get("/api/account/me", ANN)).cups || []).some((c) => c.code === C.code)) && (await put("/api/account/cup", ANN, { code: C.code, name: "Fall Cup" })).error === "deleted", "D: it leaves the account's list and cannot be synced back");
  ok((await post("/api/cup/create", ANN, { name: "Fall Cup" })).code, "D: a new Cup with the same name works");
  const CC = await post(`/api/org/${LAKE}/cup`, MGR, { cfg: { name: "Member Cup", course: COURSE } });
  ok((await clubDel(LAKE, "cup", CC.code, PRO)).s === 403 && (await ownDel("cup", CC.code, MGR)).error === "club-event", "D: a club Cup is deleted only by staff who manage events, as the club");
  ok((await clubDel(LAKE, "cup", CC.code, MGR)).ok && !(await comps(LAKE, MGR)).some((c) => c.code === CC.code), "D: the club's manager deletes it and it leaves Course Management");
}

// ---------------------------------------------------------------- E. outings
{
  const mk = () => post(`/api/org/${LAKE}/outing`, MGR, { name: "Spring Scramble", courseName: "Lakeside GC", lat: 43.1, lng: -88.1, course: HOLES, teeName: "White" });
  const O = await mk(), other = await post(`/api/org/${LAKE}/outing`, MGR, { name: "Charity Day", courseName: "Lakeside GC", lat: 43.1, lng: -88.1, course: HOLES, teeName: "White" });
  ok(O.code && other.code, "E: setup: two outings " + JSON.stringify(O).slice(0, 160));
  const link = (await post(`/api/org/${LAKE}/outing/${O.code}/registration`, MGR, { rotate: true })).regLinkId;
  const sg = await post("/api/reg/signup", CAM, { regLinkId: link, idemKey: "k".repeat(20), mgmtSecret: "m".repeat(30), kind: "individual", golfers: [{ name: "Cam Cole" }] });
  ok(link && sg.ok, "E: the sign-up link works before " + JSON.stringify(sg).slice(0, 120));
  const pv = await clubDel(LAKE, "outing", O.code, MGR, false); ok(pv.ok && pv.name === "Spring Scramble", "E: the question names the outing");
  ok((await clubDel(LAKE, "outing", O.code, PRO)).s === 403 && (await clubDel(HILL, "outing", O.code, OWN2)).s === 403 && (await clubDel(LAKE, "tournament", O.code, MGR)).s === 404, "E: no management role, another club, or the wrong type: refused");
  ok((await clubDel(LAKE, "outing", O.code, MGR)).ok, "E: the club's manager deletes the outing, no reason asked");
  ok((await post("/api/reg/resolve", null, { regLinkId: link })).s === 404 && (await post("/api/reg/signup", BEN, { regLinkId: link, idemKey: "q".repeat(20), mgmtSecret: "n".repeat(30), kind: "individual", golfers: [{ name: "Ben" }] })).s === 404, "E: its registration link and QR code stop working");
  const g = await get(`/api/round/${O.code}`); ok(g.s === 410 && g.retired && g.deleted && !g.players, "E: the outing's code answers deleted, with none of its data");
  const v = await view(LAKE, MGR); ok(!v.events.some((e) => e.code === O.code) && v.events.some((e) => e.code === other.code), "E: only that outing left the club's list");
  ok((await get(`/api/round/${other.code}`)).name === "Charity Day" || (await get(`/api/round/${other.code}`)).s === 200, "E: the other outing is untouched");
  ok((await mk()).ok !== false && (await view(LAKE, MGR)).events.filter((e) => e.name === "Spring Scramble").length === 1, "E: the same name can be used again");
  // a golfer's own outing
  const P = await post("/api/round", ANN, { name: "Bachelor Outing", outing: true, roundType: "outing", formats: { net: true, gross: true }, players: [{ id: "p1", name: "Ann", hcp: 9 }], course: HOLES, courseName: "Lakeside GC", lat: 43.1, lng: -88.1 });
  ok(P.code && (await ownDel("outing", P.code, BEN)).error === "forbidden" && (await clubDel(LAKE, "outing", P.code, OWN)).error === "private-event", "E: a golfer's own outing: nobody else, no club " + JSON.stringify(P).slice(0, 120));
  ok((await ownDel("outing", P.code, ANN)).ok && (await get(`/api/round/${P.code}`)).s === 410, "E: the golfer who created it deletes it");
  const Q = await post("/api/round", null, { name: "Guest-made outing", outing: true, roundType: "outing", formats: { net: true, gross: true }, players: [], course: HOLES, courseName: "Lakeside GC", lat: 43.1, lng: -88.1 });
  ok((await ownDel("outing", Q.code, ANN, true, { token: Q.adminToken })).ok, "E: one made before its host signed in is deleted with the host key on that phone");
  const R = await post("/api/round", ANN, { formats: { net: true }, players: [{ id: "p1", name: "Ann", hcp: 9 }], course: HOLES, courseName: "Lakeside GC" });
  ok((await ownDel("outing", R.code, ANN)).s === 404 && (await get(`/api/round/${R.code}`)).s === 200, "E: an everyday round is not deletable here");
}

// ---------------------------------------------------------------- F. tournaments
{
  const T0 = Date.now() + 7200000, TC = { name: "Lakeside GC", holeNums: HOLES.map((h) => h.num), pars: HOLES.map((h) => h.par), si: HOLES.map((h) => h.si), yards: HOLES.map((h) => h.yards), teeName: "White" };
  const T = await post(`/api/org/${LAKE}/tournament`, MGR, { cfg: { name: "Club Championship", startsAt: T0, course: TC, format: "gross", rounds: 2, laterRounds: [{ startsAt: T0 + 86400000, course: TC }], checkin: "off", groupSize: 2 } });
  const adm = (b) => post(`/api/org/${LAKE}/tournament/${T.code}/admin`, MGR, b);
  await adm({ action: "publish" });
  const sr = await post(`/api/tournament/${T.code}/register`, MGR, { name: "Mia" }, M9); ok(sr.s === 403 && sr.error === "staff-context", "H: Tournament: Course Management cannot enter whoever runs it " + JSON.stringify(sr));
  const a1 = await post(`/api/tournament/${T.code}/register`, ANN, { name: "Ann Archer", hcpIndex: 8 }, G9), b1 = await post(`/api/tournament/${T.code}/register`, BEN, { name: "Ben Baker", hcpIndex: 9 }, G9);
  ok(T.code && a1.ok && b1.ok, "F: setup: a two-round club championship with two golfers " + JSON.stringify(T).slice(0, 160));
  await adm({ action: "drawGroups" }); const stt = await adm({ action: "start" }); ok(stt.ok, "F: setup: round 1 is under way " + JSON.stringify(stt).slice(0, 120));
  ok(((await get(`/api/golf?day=${day(0)}`, ANN)).events || []).some((e) => e.hash === `#/t/${T.code}`), "F: it is on Ann's schedule");
  ok((await ownDel("tournament", T.code, MGR)).error === "club-event" && (await clubDel(LAKE, "tournament", T.code, PRO)).s === 403, "F: only staff who manage events, as the club");
  const pv = await clubDel(LAKE, "tournament", T.code, MGR, false); ok(pv.ok && pv.counts.golfers === 2 && pv.counts.rounds === 2, "F: the question counts golfers and rounds");
  { const d = await clubDel(LAKE, "tournament", T.code, MGR); ok(d.ok, "F: a tournament under way is deleted (no cancel first, no reason) " + JSON.stringify(d)); }
  ok((await get(`/api/tournament/${T.code}`)).error === "deleted" && (await get(`/api/round/${T.code}`)).deleted, "F: its page and code are gone");
  const r2 = await get(`/api/round/${T.code}R2`); ok(r2.s === 410 || r2.s === 404, "F: so is its second round");
  ok((await post(`/api/tournament/${T.code}/register`, CAM, { name: "Cam", hcpIndex: 5 })).error === "deleted" && !(await adm({ action: "completeRound" })).ok, "F: late entries and organizer actions are refused");
  ok(!((await get(`/api/golf?day=${day(0)}`, ANN)).events || []).some((e) => e.hash === `#/t/${T.code}`), "F: it leaves Ann's schedule");
  const late = await put("/api/account/round", ANN, { code: T.code, date: Date.now(), courseName: "Lakeside GC", course: HOLES, players: [{ id: a1.pid, name: "Ann", hcp: 8 }], scores: { [a1.pid]: { 1: 4, 2: 4 } }, formats: { gross: true } });
  ok(late.ok !== false && late.s === 200 && (await get("/api/account/me", ANN)).rounds.some((r) => r.code === T.code), "F: the round Ann had played but not sent yet is still filed in Ann's own history " + JSON.stringify(late).slice(0, 120));
  ok((await put("/api/account/round", CAM, { code: T.code, date: Date.now(), players: [{ id: "x", name: "Cam" }], scores: { x: { 1: 3 } }, formats: { gross: true } })).ok === false, "F: a golfer who was not in it cannot file one");
  const P = await post("/api/tournaments/private", ANN, { cfg: { name: "Buddies Open", startsAt: T0, course: TC, format: "gross", rounds: 1, checkin: "off" } });
  ok((await ownDel("tournament", P.code, BEN)).error === "forbidden" && (await clubDel(LAKE, "tournament", P.code, OWN)).error === "private-event", "F: a golfer's own tournament: nobody else, no club");
  ok((await ownDel("tournament", P.code, ANN)).ok && (await get(`/api/tournament/${P.code}`)).error === "deleted", "F: its organizer deletes it");
}

// ---------------------------------------------------------------- G. half-finished work
{
  const L = await post(`/api/org/${LAKE}/league`, MGR, { name: "Half Way" });
  // the object is already deleted but the club's list was never told (its call was lost)
  const d = await obj("LEAGUE", L.code, "/__delete", { confirm: true, kind: "league", staff: { acct: MGR.id, facilityId: LAKE } });
  ok(d.ok && (await view(LAKE, MGR)).events.some((e) => e.code === L.code), "G: setup: deleted, and still in the club's index");
  ok(!(await comps(LAKE, MGR)).some((c) => c.code === L.code) && (await until(async () => !(await view(LAKE, MGR)).events.some((e) => e.code === L.code))), "G: the next look at the list drops it for good");
  const C = await post(`/api/org/${LAKE}/cup`, MGR, { cfg: { name: "Half Cup", course: COURSE } });
  await obj("CUP_EVENT", C.code, "/__delete", { confirm: true, kind: "cup", staff: { acct: MGR.id, facilityId: LAKE } });
  const r = await clubDel(LAKE, "cup", C.code, OWN); ok(r.ok && r.already && !(await view(LAKE, MGR)).events.some((e) => e.code === C.code), "G: pressing Delete again finishes it");
  const O = await post(`/api/org/${LAKE}/outing`, MGR, { name: "Half Outing", courseName: "Lakeside GC", lat: 43.1, lng: -88.1, course: HOLES, teeName: "White" });
  await obj("GOLF_ROUND", O.code, "/__delete", { confirm: true, kind: "outing", staff: { acct: MGR.id, facilityId: LAKE } });
  ok((await get(`/api/org/${LAKE}/outing/${O.code}/detail`, MGR)).error === "deleted" && !(await view(LAKE, MGR)).events.some((e) => e.code === O.code), "G: opening an outing that is already deleted drops it from the list");
  ok((await clubDel(HILL, "cup", C.code, OWN2)).s === 403, "G: another club learns nothing about a deleted event");
}

// ---------------------------------------------------------------- H. authority is not participation
{
  const L = await post(`/api/org/${LAKE}/league`, MGR, { name: "Club Tuesday" }), K = L.adminSecret, join = (a, h) => post(`/api/league/${L.code}/join`, a, { name: a.name === "manager" ? "Mia Manager" : a.name, hcp: 9 }, h);
  const r1 = await join(MGR, { "x-league-admin": K }), r2 = await join(MGR, M9);
  ok(r1.s === 403 && r1.error === "staff-context" && r2.error === "staff-context", "H: a join that carries staff access or comes from Course Management is refused " + JSON.stringify([r1, r2]));
  const list = async () => (await lAdm(L.code, MGR, K, { op: "season.save", season: SEASON }, M9)).members;
  ok(!(await list()).some((m) => /Mia/.test(m.name)), "H: running the league put nobody on the roster");
  ok((await put("/api/account/league", MGR, { code: L.code, name: "Club Tuesday" })).error === "not-a-participant" && !(await get("/api/account/leagues", MGR)).leagues.length, "H: it does not enter the manager's personal list");
  const cl = (await lAdm(L.code, MGR, K, { op: "member.save", member: { name: "Walk Inn" } }, M9)); ok(cl.ok && cl.members.some((m) => m.name === "Walk Inn"), "H: staff still run the roster");
  const j = await join(MGR, G9); ok(!!j.memberToken, "H: the same person joins from personal golf with their own account");
  ok((await put("/api/account/league", MGR, { code: L.code, name: "Club Tuesday" })).ok && (await get("/api/account/leagues", MGR)).leagues.length === 1, "H: and only then it is in their personal list");
  ok((await join(MGR, { "x-league-admin": K })).memberId === j.memberId, "H: an existing participant keeps their spot whatever the request carries");
  // Cup: the route, the socket and the roster
  const C = await post(`/api/org/${LAKE}/cup`, MGR, { cfg: { name: "Staff Cup", course: COURSE } }), T = C.adminToken;
  const a1 = await post(`/api/cup/${C.code}/account`, MGR, { action: "join", name: "Mia", hcp: 9, token: T });
  ok(a1.s === 403 && a1.reason === "staff-context", "H: Cup: staff access does not seat its holder");
  const s = await sock(C.code); s.send({ type: "staffHello", token: T, acctId: MGR.id, acctSecret: MGR.secret });
  s.send({ type: "join", token: T, id: "mia-seat-1234567", name: "Mia", hcp: 9, nonce: "n".repeat(36) });
  const no = await until(() => s.msgs.find((m) => (m.type === "joindenied" || m.type === "denied" || m.ok === false) && /Course Management/.test(JSON.stringify(m))));
  ok(!!no, "H: Cup socket: a staff join is refused with the reason " + JSON.stringify(s.msgs.slice(-2)).slice(0, 200));
  s.send({ type: "rosterAdd", token: T, reqId: "r1", players: [{ name: "Mia", acctId: MGR.id }, { name: "Gail Guest", hcp: 11 }] });
  const st = await until(async () => { const c = await get(`/api/cup/${C.code}`); return c.roster?.some((p) => p.name === "Gail Guest") ? c : null; });
  ok(st && st.roster.length === 1 && !st.roster.some((p) => p.id === "acct_" + MGR.id), "H: Cup roster: staff add golfers, never themselves through their own access");
  s.close();
  ok((await put("/api/account/cup", MGR, { code: C.code, name: "Staff Cup" })).error === "not-a-participant" && !((await get("/api/account/me", MGR)).cups || []).length, "H: Cup: not in the manager's personal list");
  ok(!((await get(`/api/golf?day=${day(0)}`, MGR)).events || []).some((e) => e.kind === "cup"), "H: nor in their schedule");
}

console.log(`P15-E delete + separation: ${pass} passed, ${fail} failed`);
await mf.dispose();
try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
process.exit(fail ? 1 : 0);
