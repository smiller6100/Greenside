// Package 15 release corrections — what may be deleted, and what happens when two people or a crash get in the way.
// The REAL backend with real requests, storage kept on disk (harness of worker/p15_review_test.mjs).
//   A  a team's result is a result: scramble, best ball, best 2; own ball too; the club's outings and a golfer's own
//   B  once final, always kept: finalize, reopen, correct, archive, restore (league week, Cup, tournament, outing)
//   C  two FIRST requests at the same moment; the server stopped between any two steps; finished without another request
//   D  an archive whose answer was lost
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p15_release_test.mjs
import mfpkg from "miniflare"; import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const { Miniflare } = mfpkg, BUNDLE = process.env.BUNDLE || process.cwd() + "/worker_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true }), base = "http://localhost", PERSIST = mkdtempSync(join(tmpdir(), "p15rel-"));
let mf = null;
const boot = async () => { mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: BUNDLE, compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; };
console.log("P15 release: team results, reopened results, simultaneous and interrupted deletions (full worker)"); await boot();
const J = async (r) => { const t = await r.text(); try { return { ...JSON.parse(t), s: r.status, _t: t }; } catch { return { s: r.status, _t: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}); let ipn = 0; const fip = () => `198.51.${100 + Math.floor(++ipn / 250)}.${ipn % 250 + 1}`;
const call = (method, p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method, headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, ...(b !== undefined && method !== "GET" ? { body: JSON.stringify(b) } : {}) }).then(J);
const post = (p, a, b = {}, h) => call("POST", p, a, b, h), get = (p, a, h) => call("GET", p, a, undefined, h), put = (p, a, b) => call("PUT", p, a, b);
const until = async (f, ms = 8000, step = 40) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, step)); } };
const acct = async (n) => { const d = await post("/api/account/create", null, { name: n }); return { id: d.accountId, secret: d.secret, name: n }; };
const member = async (org, A, role) => { const m = await acct(role); const inv = await post(`/api/org/${org}/invite`, A, { role }); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; };
const sock = async (path) => { const r = await mf.dispatchFetch(base + path, { headers: { Upgrade: "websocket" } }), ws = r.webSocket; if (!ws) return null; ws.accept(); const o = { msgs: [], send: (m) => { try { ws.send(JSON.stringify(m)); } catch { /* */ } }, until: (f, ms) => until(async () => o.msgs.find(f), ms) }; ws.addEventListener("message", (e) => { try { o.msgs.push(JSON.parse(e.data)); } catch { /* */ } }); return o; };
/** How many stored rows of the competition's own objects still hold this text (read from disk). */
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : e.name.endsWith(".sqlite") ? [join(d, e.name)] : []));
const kept = (needle, cls = /League|CupEvent|GolfRound/) => { let n = 0; for (const f of files(PERSIST).filter((x) => cls.test(x))) { let db; try { db = new DatabaseSync(f, { readOnly: true }); for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) { const q = db.prepare(`SELECT * FROM "${name}"`); q.setReadBigInts(true); for (const row of q.all()) if (Object.values(row).some((v) => (v instanceof Uint8Array ? Buffer.from(v).includes(needle) : typeof v === "string" && v.includes(needle)))) n++; } } catch (e) { if (process.env.DBG) console.log("DBG", f, e.message); n += 1000; } finally { try { db?.close(); } catch { /* */ } } } return n; };
const V2 = { "x-league-client": "2" }, day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const HOLES = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 })), card = { reason: "test scorecard" };
const LOC = { courseName: "Lakeside GC", lat: 43.1, lng: -88.1, course: HOLES, teeName: "White", customCard: card };
const TC = { name: "Lakeside GC", holeNums: HOLES.map((h) => h.num), pars: HOLES.map((h) => h.par), si: HOLES.map((h) => h.si), yards: HOLES.map((h) => h.yards), teeName: "White", customCard: card };
const OWN = await acct("Olive Owner"), LAKE = (await post("/api/org/create", OWN, { name: "Lakeside GC" })).orgId, MGR = await member(LAKE, OWN, "manager"), PRO = await member(LAKE, OWN, "proshop");
const OWN2 = await acct("Pat Other"), HILL = (await post("/api/org/create", OWN2, { name: "Hill CC" })).orgId;
const [ANN, BEN, CAM] = await Promise.all(["Ann Archer", "Ben Baker", "Cam Cole"].map(acct)), KINDS = ["league", "cup", "outing", "tournament"];
const del = (org, kind, code, a, b = {}) => post(org ? `/api/org/${org}/${kind}/${code}/delete` : `/api/comp/${kind}/${code}/delete`, a, { confirm: true, ...b });
const ask = (org, kind, code, a, more = {}) => post(org ? `/api/org/${org}/${kind}/${code}/delete` : `/api/comp/${kind}/${code}/delete`, a, more);
const events = async (a = MGR) => (await get(`/api/org/${LAKE}/get`, a)).events || [];
const cfg = (name, o = {}) => ({ name, startsAt: Date.now() + 7200000, course: TC, format: "gross", rounds: 1, checkin: "off", groupSize: 2, ...o });
/** One of each, the club's or Ann's own, holding a golfer called `mark`. */
const TOK = {};
const make = async (kind, club, name, mark = "") => {
  const a = club ? MGR : ANN; let c;
  if (kind === "league") { c = await post(club ? `/api/org/${LAKE}/league` : "/api/league/create", a, { name, creatorName: "Ann" }); TOK[c.code] = c.adminSecret; if (mark) await post(`/api/league/${c.code}/admin`, a, { op: "member.save", member: { name: mark } }, { ...V2, "x-league-admin": c.adminSecret, ...(club ? { "x-gs-ctx": "mgmt" } : {}) }); }
  else if (kind === "cup") { c = await post(club ? `/api/org/${LAKE}/cup` : "/api/cup/create", a, club ? { cfg: { name, course: { name: "Lakeside GC", holes: HOLES, customCard: card } } } : { name, creatorName: "Ann", course: { name: "Lakeside GC", holes: HOLES, customCard: card } }); TOK[c.code] = c.adminToken; if (mark) { const s = await cupSock(c.code, a); s.send({ type: "rosterAdd", token: c.adminToken, reqId: "r", players: [{ name: mark, hcp: 4, team: "A" }] }); await s.until((m) => m.type === "rosterAdded"); } }
  else if (kind === "outing") { c = await post(club ? `/api/org/${LAKE}/outing` : "/api/round", a, { name, ...LOC, ...(club ? {} : { outing: true, roundType: "outing", formats: { net: true, gross: true } }), players: mark ? [{ id: "p1", name: mark, hcp: 9, group: "1" }] : [] }); }
  else { c = await post(club ? `/api/org/${LAKE}/tournament` : "/api/tournaments/private", a, { cfg: cfg(name) }); if (mark) await post(club ? `/api/org/${LAKE}/tournament/${c.code}/admin` : `/api/tournament/${c.code}/organize`, a, { action: "addPlayer", name: mark, hcpIndex: 5 }); }
  if (!c.code) throw new Error(`setup ${kind}: ${c._t}`); return c;
};
const cupSock = async (code, a) => { const s = await sock(`/api/cup/${code}/connect`); s.send({ type: "staffHello", token: TOK[code], acctId: a.id, acctSecret: a.secret }); await s.until(() => true); return s; };
const EXM = await member(LAKE, OWN, "manager"); await post(`/api/org/${LAKE}/revoke`, OWN, { accountId: EXM.id });
const results = {
  league: async (club) => { const c = await make("league", club, "Final league"), a = club ? MGR : ANN, H = { ...V2, "x-league-admin": c.adminSecret, ...(club ? { "x-gs-ctx": "mgmt" } : {}) }, adm = (b) => post(`/api/league/${c.code}/admin`, a, b, H);
    const mem = await post(`/api/league/${c.code}/join`, BEN, { name: "Ben Baker", hcp: 10 }), sid = (await adm({ op: "season.save", season: { name: "2026", start: day(-30), end: day(60), format: "net" } })).seasons[0].id;
    const ev = (await adm({ op: "event.save", event: { seasonId: sid, date: day(0), holes: 18, name: "Week 1", course: TC } })).events[0];
    const rd = await post("/api/round", BEN, { formats: { net: true }, players: [{ id: "p1", name: "Ben Baker", hcp: 10 }], course: HOLES, courseName: "Lakeside GC", customCard: card }), s = await sock(`/api/round/${rd.code}/connect`); s.send({ type: "addPlayer", id: "b1", name: "Ben Two", hcp: 10 }); const k = await s.until((m) => m.type === "session"); s.send({ type: "identify", pid: "b1", sk: k?.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 18; h++) s.send({ type: "score", playerId: "b1", hole: h, strokes: 5 });
    await until(async () => Object.keys((await get(`/api/round/${rd.code}`)).scores?.b1 || {}).length === 18);
    const now = async () => (await get(`/api/league/${c.code}/state`, a, H)).events.find((e) => e.id === ev.id); let E = await now();
    const sub = await post(`/api/league/${c.code}/submit`, a, { roundCode: rd.code, eventId: ev.id, ifRev: E.rev, assign: { b1: "m:" + mem.memberId }, override: ["date"], reason: "Filed by the committee" }, H); E = await now(); if (E.pending && Object.keys(E.pending).length) { await adm({ op: "result.confirm", eventId: ev.id, memberId: mem.memberId, ifRev: E.rev, reason: "Checked" }); E = await now(); }
    const f = await adm({ op: "event.finalize", eventId: ev.id, ifRev: E.rev }); return { c, adm, now, sid, H, mid: mem.memberId, ok: f.ok && !!E.results?.[mem.memberId], why: sub._t.slice(0, 120) + f._t.slice(0, 80), read: async () => { const x = await get(`/api/league/${c.code}/state`, a, H), w = x.events?.find((e) => e.id === ev.id); return JSON.stringify([x.league?.name, w?.finalizedAt, w?.results, x.computed?.[sid]?.standings]); } }; },
  cup: async (club) => { const c = await make("cup", club, "Final cup"), a = club ? MGR : ANN, w = await cupSock(c.code, a), send = (m) => w.send({ ...m, token: c.adminToken }), st = async () => { const r = await get(`/api/cup/${c.code}`); return r.state || r; };
    send({ type: "rosterAdd", reqId: "r", players: [{ name: "Red One", hcp: 0, team: "A" }, { name: "Blue One", hcp: 0, team: "B" }] }); await w.until((m) => m.type === "rosterAdded"); const [x, y] = (await st()).roster; send({ type: "sessionAdd", name: "S", format: "singles" }); const se = await until(async () => (await st()).sessions[0]); send({ type: "matchAdd", sessionId: se.id, sideA: [x.id], sideB: [y.id] }); const mt = await until(async () => (await st()).matches[0]);
    for (let h = 0; h < 10; h++) for (const [p, v] of [[x.id, 4], [y.id, 5]]) { send({ type: "score", reqId: `q${h}${v}`, matchId: mt.id, slot: p, hole: h, value: v }); await w.until((m) => m.type === "ack" && m.reqId === `q${h}${v}`); }
    send({ type: "cupFinalize", reason: "Done" }); const fin = await until(async () => (await st()).finalizedAt); return { c, st, send, w, mt, x, y, ok: !!fin, why: JSON.stringify(w.msgs.slice(-1)).slice(0, 200), read: async () => { const s = await st(); return JSON.stringify([s.name, s.finalizedAt, s.matches, s.roster?.map((p) => p.name)]); } }; },
  tournament: async (club) => { const c = await make("tournament", club, "Final tournament"), a = club ? MGR : ANN, adm = (b) => post(club ? `/api/org/${LAKE}/tournament/${c.code}/admin` : `/api/tournament/${c.code}/organize`, a, b); await adm({ action: "publish" }); const e = await post(`/api/tournament/${c.code}/register`, BEN, { name: "Ben Baker", hcpIndex: 8 }); await adm({ action: "drawGroups" }); await adm({ action: "start" });
    const pl = await post(`/api/tournament/${c.code}/play`, BEN), s = await sock(`/api/round/${c.code}/connect`); s.send({ type: "identify", pid: e.pid || pl.pid, sk: pl.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 18; h++) s.send({ type: "score", playerId: e.pid || pl.pid, hole: h, strokes: 5 }); await new Promise((r) => setTimeout(r, 500));
    await adm({ action: "completeRound", ncIncomplete: true }); const f = await adm({ action: "finalize", ncIncomplete: true }); return { c, adm, pid: e.pid || pl.pid, ok: f.ok, why: pl._t.slice(0, 120) + f._t.slice(0, 160), read: async () => { const v = await get(`/api/tournament/${c.code}`, a); return JSON.stringify([v.cfg?.name, v.status, v.official, v.boards]); } }; },
};
const org = (club) => (club ? LAKE : ""), by = (club) => (club ? MGR : ANN), whose = (club) => (club ? "the club's" : "a golfer's own");

// ------------------------------------------------------------------ A. every scoring format
/** An outing with four golfers in one group; `mode` null = own ball. */
const field = async (club, mode, name = `${mode || "own ball"} outing`) => {
  const c = await make("outing", club, name), more = club ? {} : { token: c.adminToken }, s = await sock(`/api/round/${c.code}/connect`), st = async () => get(`/api/round/${c.code}`), ids = ["t1", "t2", "t3", "t4"];
  for (const id of ids) s.send({ type: "addPlayer", id, name: "Tee " + id, hcp: 9, group: "1" }); const key = await s.until((m) => m.type === "session" && (m.pid || m.id || "t1") === "t1");
  if (club) await post(`/api/org/${LAKE}/outing/${c.code}/scoring/set-team-mode`, MGR, { mode: mode || "individual" }); else if (mode) s.send({ type: "setTeamMode", mode, token: c.adminToken });
  s.send({ type: "identify", pid: "t1", sk: key?.sk, rid: 1, ...more }); await s.until((m) => m.type === "identified"); await until(async () => { const x = await st(); return x.players?.length === 4 && (x.teamMode || null) === mode; });
  const score = (h, who, v = 5) => s.send(who ? { type: "score", playerId: who, hole: h, strokes: v } : { type: "teamScore", group: "1", hole: h, strokes: v });
  const filled = async () => { const x = await st(); return [...Object.values(x.scores || {}), ...Object.values(x.teamScores || {})].reduce((n, r) => n + Object.keys(r || {}).length, 0); }, settle = (n) => until(async () => (await filled()) === n);
  return { c, s, st, score, settle, filled, more, ask: (b = {}) => ask(org(club), "outing", c.code, by(club), { ...more, ...b }), del: (b = {}) => del(org(club), "outing", c.code, by(club), { ...more, ...b }) };
};
const FORMATS = {
  scramble: (F) => { for (let h = 1; h <= 17; h++) F.score(h); return { almost: 17, last: () => F.score(18), all: 18, cards: 1 }; },
  bestball: (F) => { for (let h = 1; h <= 17; h++) F.score(h, ["t1", "t2", "t3", "t4"][h % 4]); return { almost: 17, last: () => F.score(18, "t2"), all: 18, cards: 4 }; }, // nobody has a full card of their own
  best2: (F) => { for (let h = 1; h <= 18; h++) F.score(h, h % 2 ? "t1" : "t2"); for (let h = 1; h <= 17; h++) F.score(h, h % 2 ? "t3" : "t4"); return { almost: 35, last: () => F.score(18, "t4"), all: 36, cards: 4 }; },
  own: (F) => { for (let h = 1; h <= 17; h++) F.score(h, "t1"); return { almost: 17, last: () => F.score(18, "t1"), all: 18, cards: 1 }; },
};
await Promise.all(Object.keys(FORMATS).flatMap((f) => [true, false].map(async (club) => {
  const who = `${whose(club)} ${f} outing`, F = await field(club, f === "own" ? null : f), p = FORMATS[f](F); ok(await F.settle(p.almost), `A setup: ${who} is one score short (${await F.filled()})`);
  const q0 = await F.ask(); ok(q0.ok && q0.official === false && q0.counts?.cards === p.cards, `A ${who}, one score short: no result yet, and its ${p.cards} card(s) are counted (${q0._t.slice(0, 140)})`);
  p.last(); await F.settle(p.all); const before = JSON.stringify([(await F.st()).scores, (await F.st()).teamScores]), q = await F.ask(), d = await F.del();
  ok(q.official === true && d.s === 409 && d.error === "official" && !d.deleted, `A ${who} with a complete result is not deleted (${d.s} ${d._t.slice(0, 120)})`);
  if (d.deleted) return;
  const ar = await F.ask({ archive: true }), re = await F.ask({ archive: false }), x = await F.st(); ok(ar.ok && ar.archived && re.ok && !re.archived && JSON.stringify([x.scores, x.teamScores]) === before, `A ${who}: archived and restored, every score as it was`);
  // The result was there; taking a score or the group away afterwards does not make it deletable.
  F.s.send({ type: "op", op: { opId: `clr-${f}-${club}`, ...(f === "scramble" ? { kind: "teamScore", group: "1", value: null } : { kind: "clear", playerId: { own: "t1", best2: "t1", bestball: "t2" }[f] }), hole: 1, scorer: "t1", seq: 1, basis: 1, code: F.c.code, env: "prod" } }); const ack = await F.s.until((m) => m.type === "opAck"); await F.settle(p.all - 1); ok(ack?.applied && (await F.filled()) === p.all - 1, `A setup: one score of ${who} is cleared (${JSON.stringify(ack).slice(0, 120)})`);
  if (!club) { F.s.send({ type: "deleteGroup", group: "1", token: F.c.adminToken }); await F.settle(0); }
  const n = await F.filled(), q2 = await F.ask(), d2 = await F.del(); ok(n < p.all && q2.official === true && d2.s === 409, `A ${who}: a cleared score${club ? "" : " and a removed group"} (${n} of ${p.all} scores left) does not make it deletable (${d2.s} ${d2._t.slice(0, 100)})`);
})));
{ // ended early: half a scramble is a result once the host ends it; an unused one is not
  const F = await field(false, "scramble", "Rained off"); for (let h = 1; h <= 7; h++) F.score(h); await F.settle(7); ok((await F.ask()).official === false, "A a scramble under way has no result yet");
  F.s.send({ type: "endPositions" }); ok(await until(async () => (await F.ask()).official === true, 3000), "A ended after seven holes: the team's score is its result"); ok((await F.del()).s === 409, "A and it is not deleted");
  const E = await field(false, "scramble", "Nobody came"); E.s.send({ type: "endPositions" }); await new Promise((r) => setTimeout(r, 150)); ok((await E.ask()).official === false && (await E.del()).deleted, "A one that was ended without a single score is unused, and is deleted");
}

// ------------------------------------------------------------------ B. final, reopened, corrected
const keptFinal = async (club, kind, R, when) => {
  const q = await ask(org(club), kind, R.c.code, by(club)), d = await del(org(club), kind, R.c.code, by(club)); ok(q.official === true && d.s === 409 && !d.deleted, `B ${whose(club)} ${kind}, ${when}: kept (${d.s} ${d._t.slice(0, 110)})`); if (d.deleted) return false;
  const r0 = await R.read(), ar = await ask(org(club), kind, R.c.code, by(club), { archive: true }), r1 = await R.read(), re = await ask(org(club), kind, R.c.code, by(club), { archive: false }); ok(ar.ok && ar.archived && re.ok && r0 === r1 && (await R.read()) === r0, `B ${whose(club)} ${kind}, ${when}: archived and restored with every result (${ar._t.slice(0, 100)})`); return true;
};
await Promise.all([true, false].map(async (club) => {
  { const R = await results.league(club); let E = await R.now(); ok(R.ok, `B setup: league ${R.why}`);
    const re = await R.adm({ op: "event.reopen", eventId: E.id, ifRev: E.rev, reason: "A wrong score" }); E = await R.now(); ok(re.ok && !E.finalizedAt, "B setup: the week is open again"); ok(kept("A wrong score") > 0 && kept('"final:', /League/) + kept("final:", /League/) > 0, "B the result as it stood is kept before anyone corrects it");
    const we = await R.adm({ op: "event.delete", eventId: E.id, ifRev: E.rev }), se = await R.adm({ op: "season.delete", seasonId: R.sid }); ok(we.s === 409 && se.s === 409 && !!(await R.now()), `B ${whose(club)} league: neither the reopened week nor its season can be deleted (${we.s}, ${se.s} ${se._t.slice(0, 80)})`);
    if (await R.now() && await keptFinal(club, "league", R, "reopened")) {
      const cut = await R.adm({ op: "result.remove", eventId: E.id, memberId: R.mid, ifRev: (await R.now()).rev, reason: "Signed for the wrong card" }); ok(cut.ok, "B setup: its only card is taken out"); await keptFinal(club, "league", R, "reopened and emptied");
      E = await R.now(); ok((await R.adm({ op: "event.finalize", eventId: E.id, ifRev: E.rev })).ok, "B setup: final again"); await keptFinal(club, "league", R, "corrected and final again"); } }
  { const R = await results.cup(club); ok(R.ok, `B setup: Cup ${R.why}`); R.send({ type: "cupFinalize", reopen: true, reason: "Card check" }); ok(await until(async () => !(await R.st()).finalizedAt), "B setup: the Cup is open again");
    if (await keptFinal(club, "cup", R, "reopened")) { R.send({ type: "score", reqId: "fix", matchId: R.mt.id, slot: R.y.id, hole: 0, value: 4, reason: "Misread" }); await R.w.until((m) => m.type === "ack" && m.reqId === "fix"); await keptFinal(club, "cup", R, "reopened and corrected"); R.send({ type: "cupFinalize", reason: "Again" }); await until(async () => (await R.st()).finalizedAt); await keptFinal(club, "cup", R, "corrected and final again"); } }
  { const R = await results.tournament(club); ok(R.ok, `B setup: tournament ${R.why}`); const cor = await R.adm({ action: "correctScore", pid: R.pid, hole: 3, strokes: 4, reason: "Misread" }); await keptFinal(club, "tournament", R, `corrected (${cor.s})`); const ca = await R.adm({ action: "cancel", reason: "By mistake" }); ok(!ca.ok, `B ${whose(club)} tournament: official results cannot be cancelled away (${ca.s})`); await keptFinal(club, "tournament", R, "after a refused cancellation"); }
}));
{ // a week made final by mistake, with nobody's card in it, never had a result
  const c = await make("league", true, "Empty week"), H = { ...V2, "x-league-admin": c.adminSecret, "x-gs-ctx": "mgmt" }, adm = (b) => post(`/api/league/${c.code}/admin`, MGR, b, H), sid = (await adm({ op: "season.save", season: { name: "2026", start: day(-30), end: day(60), format: "net" } })).seasons[0].id, ev = (await adm({ op: "event.save", event: { seasonId: sid, date: day(0), holes: 18, name: "W", course: TC } })).events[0];
  const f = await adm({ op: "event.finalize", eventId: ev.id, ifRev: ev.rev }), r = f.events[0], o = await adm({ op: "event.reopen", eventId: ev.id, ifRev: r.rev, reason: "Mistake" }); ok(f.ok && o.ok && (await ask(LAKE, "league", c.code, MGR)).official === false && (await del(LAKE, "league", c.code, MGR)).deleted, "B a week finalized empty by mistake and reopened does not keep an unused league for ever");
}

// ------------------------------------------------------------------ C. two first requests, and interruptions
const gone = (tag) => until(() => kept(tag) === 0, 9000);
const direct = (kind, code, b) => mf.getDurableObjectNamespace(kind === "league" ? "LEAGUE" : kind === "cup" ? "CUP_EVENT" : "GOLF_ROUND").then((ns) => ns.get(ns.idFromName(code)).fetch("https://do/__delete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, code, ...b }) })).then(J, (e) => ({ s: 0, _t: String(e) }));
await Promise.all(KINDS.flatMap((kind) => [true, false].map(async (club) => { // nobody has deleted it yet, and several people do at once
  const tag = `Zfirst${kind}${club ? "C" : "O"}`, c = await make(kind, club, `First ${kind}`, tag), more = club ? {} : { token: kind === "league" ? c.adminSecret : c.adminToken }, who = club ? [MGR, OWN, MGR, OWN, MGR, OWN] : [ANN, ANN, ANN, ANN, ANN, ANN];
  const l = await Promise.all([...who.map((a) => del(org(club), kind, c.code, a, more)), ask(org(club), kind, c.code, CAM, { confirm: true })]), x = l.pop();
  ok(l.every((r) => r.ok && r.deleted) && l.filter((r) => !r.already).length === 1, `C ${whose(club)} ${kind}: six first requests at once: every one is told it is deleted, one of them did it (${l.map((r) => r.s + (r.already ? "a" : ""))} ${(l.find((r) => !r.ok) || {})._t || ""})`); ok(x.s === 403, `C and a stranger in the middle of them is refused (${x.s})`);
  ok(await gone(tag), `C ${whose(club)} ${kind}: nothing of it is left (${kept(tag)})`);
  if (club) ok(((await get(`/api/org/${LAKE}/get`, MGR)).eventAudit || []).filter((e) => e.code === c.code && e.action === "delete").length === 1, `C ${kind}: recorded once`);
})));
const later = (name) => post(`/api/org/${LAKE}/tournament`, MGR, { cfg: cfg(name, { rounds: 3, laterRounds: [{ startsAt: Date.now() + 86400000, course: TC }, { startsAt: Date.now() + 172800000, course: TC }] }) });
const started = async (name, tag) => { const T = await later(name), adm = (b) => post(`/api/org/${LAKE}/tournament/${T.code}/admin`, MGR, b); await adm({ action: "publish" }); await post(`/api/tournament/${T.code}/register`, BEN, { name: tag, hcpIndex: 8 }); await adm({ action: "drawGroups" }); await adm({ action: "start" }); return T; };
const closed = async (T) => (await Promise.all([T.code, T.code + "R2", T.code + "R3"].map((c) => get(`/api/round/${c}`)))).every((g) => g.s === 410 || g.s === 404);
{ // the object itself, asked twice in the same moment while its later rounds do not answer: neither forgets them
  const T = await started("Twice", "Zchildtwice"), staff = { staff: { acct: MGR.id, facilityId: LAKE } }, b = { ...staff, confirm: true, crash: "child", alarmMs: 1500 }, l = await Promise.all([direct("tournament", T.code, b), direct("tournament", T.code, b), direct("tournament", T.code, b)]);
  ok(l.every((r) => r.deleted === true && !r.ok && r.s === 503), `C three first requests, later rounds silent: all are told it is not finished (${l.map((r) => r.s + " " + r._t.slice(0, 50))})`); const q = await direct("tournament", T.code, { ...staff, confirm: false }); ok(q.finishing === true, `C and what is outstanding is still known (${q._t.slice(0, 100)})`);
  ok(await until(async () => (await closed(T)) && kept("Zchildtwice") === 0, 9000, 200), `C nobody asks again: the server closes every round by itself (${kept("Zchildtwice")})`);
}
{ const T = await started("One of two", "Zchildhalf"), r = await del(LAKE, "tournament", T.code, MGR, { crash: "child2", alarmMs: 600000 }); ok(!r.ok && r.deleted, "C one later round answered, the other did not: not finished"); const q = await direct("tournament", T.code, { staff: { acct: MGR.id, facilityId: LAKE } }); ok(q.finishing === true, `C and the other is still known to be outstanding (${q._t.slice(0, 80)})`);
  const l = await Promise.all([MGR, OWN].map((a) => del(LAKE, "tournament", T.code, a))); ok(l.every((x) => x.ok) && (await closed(T)) && (await gone("Zchildhalf")), "C two people finishing it at once finish it"); }
for (const kind of KINDS) for (const step of ["before", "tomb", "purge", ...(kind === "outing" || kind === "tournament" ? ["clear"] : []), "ack"]) {
  const tag = `Zstop${kind}${step}`, c = await make(kind, true, `Stop ${kind}`, tag), r = await del(LAKE, kind, c.code, MGR, { crash: step, alarmMs: 900 });
  if (step === "before") { ok(!r.ok && !r.deleted && r.error === "not-deleted" && kept(tag) > 0, `C ${kind}, stopped before anything was stored: said not deleted (${r._t.slice(0, 110)})`); const q = await ask(LAKE, kind, c.code, MGR); ok(q.ok && q.preview && !q.deleted, `C ${kind}: and it is still there, whole`);
    if (kind === "outing") { const s = await sock(`/api/round/${c.code}/connect`); s.send({ type: "addPlayer", id: "n1", name: "Nora New", hcp: 9, group: "2" }); ok(await until(async () => (await get(`/api/round/${c.code}`)).players?.some((p) => p.id === "n1")), "C the outing goes on: a golfer still joins it"); }
    ok((await del(LAKE, kind, c.code, MGR)).ok && (await gone(tag)), `C ${kind}: and can be deleted`); continue; }
  ok(!r.ok && r.deleted === true && !/not deleted|[Nn]othing was/.test(r._t), `C ${kind}, stopped at "${step}": said deleted, still finishing (${r._t.slice(0, 110)})`); ok(await gone(tag), `C ${kind}, stopped at "${step}": finished without another request (${kept(tag)})`);
}
{ // restart while the alarm is still waiting: it goes off in the restarted server
  const R = {}; for (const k of KINDS) { R[k] = await make(k, true, "Wake " + k, "Zwake" + k); await del(LAKE, k, R[k].code, MGR, { crash: "tomb", alarmMs: 2500 }); }
  await mf.dispose(); await boot(); for (const k of KINDS) ok(await gone("Zwake" + k), `C ${k}: the server restarted in the middle, and finished it by itself (${kept("Zwake" + k)})`);
}
{ // made final in the same moment as it is deleted: one of the two happened, never both
  for (let i = 0; i < 3; i++) { const R = await results.cup(true); R.send({ type: "cupFinalize", reopen: true, reason: "x" }); await until(async () => !(await R.st()).finalizedAt); const l = await Promise.all([del(LAKE, "cup", R.c.code, MGR), del(LAKE, "cup", R.c.code, OWN)]); ok(l.every((r) => r.s === 409), "C a Cup that was final is refused to both of two requests"); }
  const c = await make("outing", true, "Race"), s = await sock(`/api/round/${c.code}/connect`); s.send({ type: "addPlayer", id: "r1", name: "Ray Race", hcp: 9, group: "1" }); const k = await s.until((m) => m.type === "session"); s.send({ type: "identify", pid: "r1", sk: k?.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 17; h++) s.send({ type: "score", playerId: "r1", hole: h, strokes: 5 }); await until(async () => Object.keys((await get(`/api/round/${c.code}`)).scores?.r1 || {}).length === 17);
  s.send({ type: "score", playerId: "r1", hole: 18, strokes: 5 }); const d = await del(LAKE, "outing", c.code, MGR), g = await get(`/api/round/${c.code}`), n = Object.keys(g.scores?.r1 || {}).length; ok(d.ok ? g.s !== 200 || !g.scores?.r1 : d.s === 409 && n === 18, `C the last score and the deletion at the same moment: a kept result or a deleted outing, not a mixture (${d.s}, ${n})`);
}

// ------------------------------------------------------------------ D. an archive whose answer was lost
for (const kind of ["league", "cup", "tournament"]) { const R = await results[kind](true), flag = async () => (await events()).find((e) => e.code === R.c.code);
  const a1 = await ask(LAKE, kind, R.c.code, MGR, { archive: true, crash: "ack" }); ok(a1.ok && a1.archived === true && !!(await flag())?.archivedAt, `D ${kind}: archived, the answer lost once: GS2 asks again and says archived (${a1._t.slice(0, 110)})`);
  const r1 = await ask(LAKE, kind, R.c.code, MGR, { archive: false, crash: "lost" }); ok(!r1.ok && r1.error === "unknown" && !/[Nn]othing (was|is)/.test(r1._t), `D ${kind}: restored, no answer at all: not claimed either way (${r1._t.slice(0, 140)})`);
  const r2 = await ask(LAKE, kind, R.c.code, MGR, { archive: false }); ok(r2.ok && r2.archived === false && !(await flag())?.archivedAt, `D ${kind}: trying again is safe and settles it`); }

console.log(`P15 release: ${pass} passed, ${fail} failed`); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ } process.exit(fail ? 1 : 0);
