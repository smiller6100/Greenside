// Package 15 review corrections — deleting safely, against the REAL backend with real requests, storage kept on disk.
//   1  every request about a deleted competition is authorized again (all four types, the club's and a golfer's own):
//      nobody else learns its name or counts, nothing is retried for them, and a question never changes anything
//   2  final results are never deleted: archived instead, restorable, standings and golfers' histories untouched
//   3  an interruption at any point is finished: by pressing Delete again, after a restart, or by itself
// Leftovers are looked for in the objects' own SQLite files, not asked of the code under test.
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p15_review_test.mjs
import mfpkg from "miniflare"; import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const { Miniflare } = mfpkg, BUNDLE = process.env.BUNDLE || process.cwd() + "/worker_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true }), base = "http://localhost", PERSIST = mkdtempSync(join(tmpdir(), "p15rev-"));
let mf = null;
const boot = async () => { mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: BUNDLE, compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; };
console.log("P15 review: repeated, final and interrupted deletions (full worker)"); await boot();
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

// ------------------------------------------------------------------ 1. authorized again, every time
for (const kind of KINDS) {
  const c = await make(kind, true, `Secret ${kind} name`); const d = await del(LAKE, kind, c.code, MGR); ok(d.ok && d.deleted, `1 setup: the club's ${kind} is deleted ${d._t.slice(0, 120)}`);
  for (const [who, org, a] of [["a stranger", LAKE, CAM], ["staff whose access was removed", LAKE, EXM], ["pro shop staff", LAKE, PRO], ["another club's owner, through this club", LAKE, OWN2], ["another club's owner, through their own", HILL, OWN2], ["a golfer, as if it were personal", "", CAM], ["the manager, as if it were personal", "", MGR]])
    for (const [how, b] of [["asking", {}], ["confirming", { confirm: true }], ["archiving", { archive: true }]]) { const r = await ask(org, kind, c.code, a, b); ok(r.s === 403 && !r.ok && !r._t.includes("Secret") && !("counts" in r) && !("already" in r), `1 ${kind}, already deleted: ${who}, ${how}, is refused and told nothing (${r.s} ${r._t.slice(0, 110)})`); }
  ok((await ask(LAKE, kind, c.code, null, { confirm: true })).s === 401, `1 ${kind}: signed out is refused`);
  const q = await ask(LAKE, kind, c.code, OWN), r = await del(LAKE, kind, c.code, OWN); ok(q.ok && q.deleted && q.preview && r.ok && r.already && r.name === `Secret ${kind} name`, `1 ${kind}: staff who may delete it now are answered, whoever deleted it (${r._t.slice(0, 100)})`);
  const p = await make(kind, false, `Private ${kind} name`), x = await del("", kind, p.code, ANN, p.adminToken && kind === "outing" ? { token: p.adminToken } : {}); ok(x.ok, `1 setup: Ann's own ${kind} is deleted ${x._t.slice(0, 120)}`);
  for (const [who, org, a] of [["another golfer", "", BEN], ["a club", LAKE, OWN]]) for (const b of [{}, { confirm: true }]) { const n = await ask(org, kind, p.code, a, b); ok(n.s === 403 && !n._t.includes("Private " + kind) && !("counts" in n), `1 ${kind}, a golfer's own, already deleted: ${who} is refused and told nothing (${n.s} ${n._t.slice(0, 110)})`); }
  ok((await del("", kind, p.code, ANN)).already, `1 ${kind}: its own organizer may repeat it`);
}
{ const g = await post("/api/round", null, { name: "Host key outing", outing: true, roundType: "outing", formats: { net: true }, players: [], ...LOC }); ok((await del("", "outing", g.code, ANN, { token: g.adminToken })).ok && (await del("", "outing", g.code, ANN, { token: g.adminToken })).already && (await del("", "outing", g.code, BEN, { token: "guess" })).s === 403, "1 an outing deleted with its host key is repeated with that key and no other"); }

// ------------------------------------------------------------------ 3. interrupted, then finished
for (const kind of KINDS) for (const club of [true, false]) {
  const who = club ? "the club's" : "a golfer's own", org = club ? LAKE : "", a = club ? MGR : ANN, tag = `Zed${kind}${club ? "Club" : "Own"}`, c = await make(kind, club, `Half ${kind}`, tag);
  const more = kind === "outing" && !club ? { token: c.adminToken } : {};
  ok(kept(tag) > 0 && kept(tag) < 1000, `3 setup: ${who} ${kind} has the golfer on disk (${kept(tag)})`);
  const r = await del(org, kind, c.code, a, { ...more, crash: "tomb", alarmMs: 600000 });
  ok(!r.ok && r.s === 503 && r.deleted === true && r.retryable && !/[Nn]othing was deleted/.test(r._t), `3 ${who} ${kind}: interrupted right after the decision, the answer says it was deleted and is finishing (${r.s} ${r._t.slice(0, 140)})`);
  const had = await until(async () => { const n = kept(tag); return n < 1000 ? { n } : null; }), q1 = await ask(org, kind, c.code, a, more), q2 = await ask(org, kind, c.code, a, more); ok((had.n > 0 || kind === "outing") && q1.finishing === true && q2.finishing === true, `3 ${who} ${kind}: asking about it changes nothing: what was left is still left (${had.n}, ${q1._t.slice(0, 80)})`);
  const s = await ask(org, kind, c.code, CAM, { confirm: true }); ok(s.s === 403 && (await ask(org, kind, c.code, a, more)).finishing === true, `3 ${who} ${kind}: somebody else pressing Delete finishes nothing`);
  const d = await del(org, kind, c.code, a, more); ok(d.ok && d.already && (await until(() => kept(tag) === 0)) && (await until(async () => (await ask(org, kind, c.code, a, more)).finishing === false, 1500, 500)), `3 ${who} ${kind}: Delete again finishes it: nothing of it is left on disk (${kept(tag)}, ${d._t.slice(0, 100)})`);
  if (club) ok(!(await events()).some((e) => e.code === c.code), `3 ${kind}: and it has left the club's list`);
}
{ // the answer was lost; five phones at once
  for (const kind of KINDS) { const c = await make(kind, true, "Lost " + kind), r = await del(LAKE, kind, c.code, MGR, { crash: "ack" }); ok(r.deleted === true && !r.ok, `3 ${kind}: the answer was lost: GS2 asks again and says it was deleted (${r._t.slice(0, 120)})`);
    const l = await Promise.all([MGR, OWN, MGR, OWN, MGR].map((a) => del(LAKE, kind, c.code, a))); ok(l.every((x) => x.ok && x.deleted) && !(await events()).some((e) => e.code === c.code), `3 ${kind}: five more requests at once all say deleted (${l.map((x) => x.s)})`);
    ok(((await get(`/api/org/${LAKE}/get`, MGR)).eventAudit || []).filter((e) => e.code === c.code && e.action === "delete").length === 1, `3 ${kind}: recorded once`); }
}
{ // a tournament whose later rounds do not answer
  const T = await post(`/api/org/${LAKE}/tournament`, MGR, { cfg: cfg("Three Rounds", { rounds: 3, laterRounds: [{ startsAt: Date.now() + 86400000, course: TC }, { startsAt: Date.now() + 172800000, course: TC }] }) }), adm = (b) => post(`/api/org/${LAKE}/tournament/${T.code}/admin`, MGR, b);
  await adm({ action: "publish" }); const e = await post(`/api/tournament/${T.code}/register`, ANN, { name: "Zedchild Archer", hcpIndex: 8 }); await adm({ action: "drawGroups" }); const s1 = await adm({ action: "start" });
  const n0 = kept("Zedchild"); ok(e.ok && s1.ok && n0 > 0, `3 setup: a three-round tournament under way (${s1._t.slice(0, 80)}, ${n0})`);
  const r = await del(LAKE, "tournament", T.code, MGR, { crash: "child", alarmMs: 600000 }); ok(r.deleted === true && !r.ok && r.retryable, `3 a later round did not answer: said so, and not as finished (${r._t.slice(0, 120)})`);
  const x = await ask(LAKE, "tournament", T.code, CAM, { confirm: true }); ok(x.s === 403, "3 a stranger cannot make it try again");
  const again = await del(LAKE, "tournament", T.code, MGR, { crash: "child" }); ok(!again.ok && again.deleted, "3 still not answering: still not finished");
  const d = await del(LAKE, "tournament", T.code, MGR); ok(d.ok && (await until(() => kept("Zedchild") === 0)), `3 Delete again finishes every round (${kept("Zedchild")} rows left)`);
  for (const c of [T.code, T.code + "R2", T.code + "R3"]) { const g = await get(`/api/round/${c}`); ok(g.s === 410 || g.s === 404, `3 ${c} is closed (${g.s})`); }
  ok(!((await get(`/api/golf?day=${day(0)}`, ANN)).events || []).some((z) => z.hash === `#/t/${T.code}`), "3 it has left Ann's schedule");
}
{ // nobody presses anything: the object finishes by itself; and a restart in the middle
  const L = await make("league", false, "Alone", "Zedalone"); await put("/api/account/league", BEN, { code: L.code, name: "Alone" }); await post(`/api/league/${L.code}/join`, BEN, { name: "Ben Baker", hcp: 9 }); await put("/api/account/league", BEN, { code: L.code, name: "Alone" });
  const O = await make("outing", true, "Alone out", "Zedaloneout"), C = await make("cup", true, "Alone cup", "Zedalonecup"), rs = await sock(`/api/round/${O.code}/connect`); rs.send({ type: "addPlayer", id: "late1", name: "Late Lou", hcp: 9, group: "2" }); const ses = await rs.until((m) => m.type === "session"); rs.send({ type: "identify", pid: "late1", sk: ses?.sk, rid: 1 }); await rs.until((m) => m.type === "identified");
  await Promise.all([del("", "league", L.code, ANN, { crash: "tomb", alarmMs: 1200 }), del(LAKE, "outing", O.code, MGR, { crash: "tomb", alarmMs: 1200 }), del(LAKE, "cup", C.code, MGR, { crash: "tomb", alarmMs: 1200 })]);
  rs.send({ type: "score", playerId: "late1", hole: 1, strokes: 4 }); const cs = await sock(`/api/cup/${C.code}/connect`); ok(!cs, "3 a phone reconnecting to the half-deleted Cup is not accepted");
  ok(await until(() => kept("Zedalone") === 0, 9000), `3 nobody presses Delete again: league, outing and Cup are cleared by themselves (${kept("Zedalone")})`);
  ok(!(await get(`/api/round/${O.code}`)).scores && kept("Late Lou") === 0, "3 a score that arrived in between is not kept, and nothing comes back");
  ok(await until(async () => !(await get("/api/account/leagues", BEN)).leagues.length), "3 and the league has left a member's own list");
  ok(!(await get(`/api/org/${LAKE}/competitions`, MGR)).competitions.some((e) => e.code === C.code) && (await until(async () => !(await events()).some((e) => e.code === C.code))), "3 the club's list, never told, drops the Cup when it is next read");
  const R = {}; for (const k of KINDS) { R[k] = await make(k, true, "Restart " + k, "Zedrestart" + k); await del(LAKE, k, R[k].code, MGR, { crash: "tomb", alarmMs: 600000 }); }
  await mf.dispose(); await boot(); // the server restarts with four deletions half done
  for (const k of KINDS) { const path = k === "league" ? `/api/league/${R[k].code}/info` : k === "cup" ? `/api/cup/${R[k].code}` : `/api/round/${R[k].code}`, g = await get(path); ok((g.s === 410 || g.s === 404) && !g._t.includes("Zedrestart"), `3 after a restart the half-deleted ${k} still answers deleted (${g.s})`);
    const d = await del(LAKE, k, R[k].code, MGR); ok(d.ok && (await until(() => kept("Zedrestart" + k) === 0)) && !(await events()).some((e) => e.code === R[k].code), `3 and ${k}: Delete again finishes it (${kept("Zedrestart" + k)})`); }
}

// ------------------------------------------------------------------ 2. final results
const results = { // each really finished, over its own routes; answers how to read the standings afterwards
  league: async (club) => { const c = await make("league", club, "Final league"), a = club ? MGR : ANN, H = { ...V2, "x-league-admin": c.adminSecret, ...(club ? { "x-gs-ctx": "mgmt" } : {}) }, adm = (b) => post(`/api/league/${c.code}/admin`, a, b, H);
    const mem = await post(`/api/league/${c.code}/join`, BEN, { name: "Ben Baker", hcp: 10 }), sid = (await adm({ op: "season.save", season: { name: "2026", start: day(-30), end: day(60), format: "net" } })).seasons[0].id;
    const ev = (await adm({ op: "event.save", event: { seasonId: sid, date: day(0), holes: 18, name: "Week 1", course: TC } })).events[0];
    const rd = await post("/api/round", BEN, { formats: { net: true }, players: [{ id: "p1", name: "Ben Baker", hcp: 10 }], course: HOLES, courseName: "Lakeside GC", customCard: card }), s = await sock(`/api/round/${rd.code}/connect`); s.send({ type: "addPlayer", id: "b1", name: "Ben Two", hcp: 10 }); const k = await s.until((m) => m.type === "session"); s.send({ type: "identify", pid: "b1", sk: k?.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 18; h++) s.send({ type: "score", playerId: "b1", hole: h, strokes: 5 });
    await until(async () => Object.keys((await get(`/api/round/${rd.code}`)).scores?.b1 || {}).length === 18);
    const now = async () => (await get(`/api/league/${c.code}/state`, a, H)).events.find((e) => e.id === ev.id); let E = await now();
    const sub = await post(`/api/league/${c.code}/submit`, a, { roundCode: rd.code, eventId: ev.id, ifRev: E.rev, assign: { b1: "m:" + mem.memberId }, override: ["date"], reason: "Filed by the committee" }, H); E = await now(); if (E.pending && Object.keys(E.pending).length) { await adm({ op: "result.confirm", eventId: ev.id, memberId: mem.memberId, ifRev: E.rev, reason: "Checked" }); E = await now(); }
    const f = await adm({ op: "event.finalize", eventId: ev.id, ifRev: E.rev }); return { c, ok: f.ok && !!E.results?.[mem.memberId], why: sub._t.slice(0, 120) + f._t.slice(0, 80), read: async () => { const x = await get(`/api/league/${c.code}/state`, a, H), w = x.events?.find((e) => e.id === ev.id); return JSON.stringify([x.league?.name, w?.finalizedAt, w?.results, x.computed?.[sid]?.standings]); } }; },
  cup: async (club) => { const c = await make("cup", club, "Final cup"), a = club ? MGR : ANN, w = await cupSock(c.code, a), send = (m) => w.send({ ...m, token: c.adminToken }), st = async () => { const r = await get(`/api/cup/${c.code}`); return r.state || r; };
    send({ type: "rosterAdd", reqId: "r", players: [{ name: "Red One", hcp: 0, team: "A" }, { name: "Blue One", hcp: 0, team: "B" }] }); await w.until((m) => m.type === "rosterAdded"); const [x, y] = (await st()).roster; send({ type: "sessionAdd", name: "S", format: "singles" }); const se = await until(async () => (await st()).sessions[0]); send({ type: "matchAdd", sessionId: se.id, sideA: [x.id], sideB: [y.id] }); const mt = await until(async () => (await st()).matches[0]);
    for (let h = 0; h < 10; h++) for (const [p, v] of [[x.id, 4], [y.id, 5]]) { send({ type: "score", reqId: `q${h}${v}`, matchId: mt.id, slot: p, hole: h, value: v }); await w.until((m) => m.type === "ack" && m.reqId === `q${h}${v}`); }
    send({ type: "cupFinalize", reason: "Done" }); const fin = await until(async () => (await st()).finalizedAt); return { c, ok: !!fin, why: JSON.stringify(w.msgs.slice(-1)).slice(0, 200), read: async () => { const s = await st(); return JSON.stringify([s.name, s.finalizedAt, s.matches, s.roster?.map((p) => p.name)]); } }; },
  outing: async (club) => { const c = await make("outing", club, "Final outing"), s = await sock(`/api/round/${c.code}/connect`); s.send({ type: "addPlayer", id: "o1", name: "Ona Outing", hcp: 9, group: "1" }); const k = await s.until((m) => m.type === "session"); s.send({ type: "identify", pid: "o1", sk: k?.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 17; h++) s.send({ type: "score", playerId: "o1", hole: h, strokes: 5 });
    const n = async () => Object.keys((await get(`/api/round/${c.code}`)).scores?.o1 || {}).length; await until(async () => (await n()) === 17); const half = await ask(club ? LAKE : "", "outing", c.code, club ? MGR : ANN, club ? {} : { token: c.adminToken }); s.send({ type: "score", playerId: "o1", hole: 18, strokes: 5 }); await until(async () => (await n()) === 18); return { c, ok: half.ok && half.official === false && (await n()) === 18, why: half._t.slice(0, 160), more: club ? {} : { token: c.adminToken }, read: async () => { const g = await get(`/api/round/${c.code}`); return JSON.stringify([g.name, g.scores, g.players?.map((p) => p.name)]); } }; },
  tournament: async (club) => { const c = await make("tournament", club, "Final tournament"), a = club ? MGR : ANN, adm = (b) => post(club ? `/api/org/${LAKE}/tournament/${c.code}/admin` : `/api/tournament/${c.code}/organize`, a, b); await adm({ action: "publish" }); const e = await post(`/api/tournament/${c.code}/register`, BEN, { name: "Ben Baker", hcpIndex: 8 }); await adm({ action: "drawGroups" }); await adm({ action: "start" });
    const pl = await post(`/api/tournament/${c.code}/play`, BEN), s = await sock(`/api/round/${c.code}/connect`); s.send({ type: "identify", pid: e.pid || pl.pid, sk: pl.sk, rid: 1 }); await s.until((m) => m.type === "identified"); for (let h = 1; h <= 18; h++) s.send({ type: "score", playerId: e.pid || pl.pid, hole: h, strokes: 5 }); await new Promise((r) => setTimeout(r, 500));
    await adm({ action: "completeRound", ncIncomplete: true }); const f = await adm({ action: "finalize", ncIncomplete: true }); return { c, ok: f.ok, why: pl._t.slice(0, 120) + f._t.slice(0, 160), read: async () => { const v = await get(`/api/tournament/${c.code}`, a); return JSON.stringify([v.cfg?.name, v.status, v.official, v.boards]); } }; },
};
for (const kind of KINDS) for (const club of [true, false]) {
  const who = club ? "the club's" : "a golfer's own", org = club ? LAKE : "", a = club ? MGR : ANN, R = await results[kind](club), more = R.more || {}, before = await R.read();
  ok(R.ok, `2 setup: ${who} ${kind} has final results (${R.why})`); if (kind === "league" || kind === "cup") await put(`/api/account/${kind}`, ANN, { code: R.c.code, name: "Final " + kind });
  const q = await ask(org, kind, R.c.code, a, more), d = await del(org, kind, R.c.code, a, more); ok(q.ok && q.official === true && d.s === 409 && d.error === "official" && !d.deleted, `2 ${who} ${kind}: it is not deleted, and the answer says why (${d.s} ${d._t.slice(0, 140)})`);
  ok((await R.read()) === before && before.length > 60, `2 ${who} ${kind}: every result is exactly as it was`);
  for (const [n, o, x] of club ? [["a stranger", LAKE, CAM], ["pro shop", LAKE, PRO], ["a former manager", LAKE, EXM], ["another club", HILL, OWN2]] : [["another golfer", "", CAM], ["a club", LAKE, OWN]]) ok((await ask(o, kind, R.c.code, x, { archive: true })).s === 403, `2 ${kind}: ${n} cannot archive it`);
  const ar = await ask(org, kind, R.c.code, a, { archive: true, ...more }), ar2 = await ask(org, kind, R.c.code, a, { archive: true, ...more }); ok(ar.ok && ar.archived && ar2.ok && (await R.read()) === before, `2 ${who} ${kind}: archived (twice is the same), and it still opens with every result (${ar._t.slice(0, 120)})`);
  const list = async () => (club ? (await events()).find((e) => e.code === R.c.code) : kind === "league" ? (await get("/api/account/leagues", ANN)).leagues.find((l) => l.code === R.c.code) : kind === "cup" ? (await get("/api/account/me", ANN)).cups.find((l) => l.code === R.c.code) : null), flag = (e) => !!(e?.archivedAt || e?.archived);
  if (club || kind === "league" || kind === "cup") ok(flag(await list()), `2 ${who} ${kind}: its list keeps it, marked archived`);
  if (!club && (kind === "league" || kind === "cup")) { await put(`/api/account/${kind}`, ANN, { code: R.c.code, name: "Final " + kind }); ok(flag(await list()), `2 ${kind}: a phone that syncs its list does not take it out of the archive`); }
  if (kind === "league") ok((await post(`/api/league/${R.c.code}/join`, CAM, { name: "Cam Cole" })).error === "archived" && (await post(`/api/league/${R.c.code}/join`, BEN, { name: "Ben Baker" })).ok, "2 an archived league takes nobody new; its golfers still open it");
  if (kind === "tournament") ok(await until(async () => (await get("/api/account/me", BEN)).rounds?.some((r) => r.code === R.c.code)), "2 the golfer's own history has the round");
  const un = await ask(org, kind, R.c.code, a, { archive: false, ...more }); ok(un.ok && un.archived === false && (!(club || kind === "league" || kind === "cup") || !flag(await list())) && (await R.read()) === before, `2 ${who} ${kind}: restored to the list`);
}
{ const L = await make("league", true, "Nothing yet"); const r = await ask(LAKE, "league", L.code, MGR, { archive: true }); ok(r.s === 409 && r.error === "not-final" && (await del(LAKE, "league", L.code, MGR)).ok, "2 one without final results is deleted, not archived"); }
{ const T = await make("tournament", true, "Called off"), adm = (b) => post(`/api/org/${LAKE}/tournament/${T.code}/admin`, MGR, b); await adm({ action: "publish" }); const c = await adm({ action: "cancel", reason: "Storm" }); ok(c.ok && (await del(LAKE, "tournament", T.code, MGR)).ok, "2 a cancelled tournament can be deleted " + c._t.slice(0, 80)); }

console.log(`P15 review deletions: ${pass} passed, ${fail} failed`); await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ } process.exit(fail ? 1 : 0);
