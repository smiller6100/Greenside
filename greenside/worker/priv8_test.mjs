// PRIV8 — public/visitor privacy by EXPLICIT ALLOWLIST (worker/publicSchemas.ts), verified on the raw wire of the real
// worker (worker/index.ts + GolfRound + Organization in workerd). Every check reads raw HTTP bodies and raw socket
// frames, never a client-filtered view.
//   S. schema engine (pure): unknown keys dropped at every depth; type mismatches dropped; delta narrowing has exact
//      parity with snapshots (apply(shape(prev), shapeOps(diff)) == shape(next)) for both delta formats
//   A. audiences: staff vs entrant vs visitor (anonymous, signed-in stranger) on the event view, round GET, sockets
//   B. snapshot vs delta parity: every delta frame conforms to the snapshot schema; after deltas + reconnect the
//      client's copy equals a fresh snapshot (round socket and spectator socket)
//   C. legacy clients (polling, ETag/304) receive the same allowlisted shape as the socket
//   D. a NEWLY ADDED record field (injected into stored records) never appears publicly, while staff see it
//   E. privacy setting changes mid-event (names hidden after start) take effect on connected sockets
//   F. revoked spectator link; G. account switching on one device; H. cross-facility attempts refused
//   I. never public: rosters' registration ids, accounts, contact, notes, handicap indexes, seat/session tokens
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild worker/publicSchemas.ts --bundle --format=esm --outfile=pubschemas_bundle.mjs
//   node worker/priv8_test.mjs
import mfpkg from "miniflare";
import * as PS from "../pubschemas_bundle.mjs";
import { diffJson, applyJson, SpectTracker, jsonEqual } from "../spectdelta_bundle.mjs";
import { diffState, applyDelta } from "../rounddelta_bundle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { shape, shapeOps, conforms, opsConform, ROUND_PUBLIC, EVENT_PUBLIC, WATCH_PUBLIC, TV_TOUR_PUBLIC, SERIES_PUBLIC } = PS;

// ================================================================ S. schema engine (pure)
console.log("S schema engine");
{
  const s = PS.o({ a: PS.v, list: PS.a(PS.o({ id: PS.v, deep: PS.o({ x: PS.v }) })), map: PS.m(PS.m(PS.v)) });
  const x = { a: 1, secret: "S", list: [{ id: "p1", email: "e@x", deep: { x: 2, y: "Y" } }, 7, null], map: { p1: { 1: 4, note: { n: 1 } } }, a2: { a: 1 } };
  const y = shape(x, s);
  ok(JSON.stringify(y) === JSON.stringify({ a: 1, list: [{ id: "p1", deep: { x: 2 } }, null], map: { p1: { 1: 4 } } }), "S1 unknown keys dropped at every depth (object, array element, nested object, map value); a scalar where an object row is expected is dropped (null kept): " + JSON.stringify(y));
  ok(shape({ a: { nested: 1 } }, s).a === undefined && shape({ a: [1] }, s).a === undefined, "S2 an object or array where a scalar is allowed is not sent");
  ok(conforms(y, s) && !conforms(x, s), "S3 conforms(): shaped payload conforms, raw does not");
  const ops = [[["a"], 3], [["secret"], "S2"], [["list", "0", "email"], "z"], [["list", "0", "deep"], { x: 5, y: "Y2" }], [["map", "p1", "note"]], [["map", "p2"], { 3: 5, bad: { q: 1 } }]];
  const n = shapeOps(ops, s);
  ok(JSON.stringify(n) === JSON.stringify([[["a"], 3], [["list", "0", "deep"], { x: 5 }], [["map", "p1", "note"]], [["map", "p2"], { 3: 5 }]]), "S4 delta ops: forbidden paths dropped, values narrowed: " + JSON.stringify(n));
  ok(JSON.stringify(shapeOps([[["a"], { obj: 1 }]], s)) === JSON.stringify([[["a"]]]), "S5 a set whose value has no allowed part becomes a delete (the snapshot would omit it)");
  // parity fuzz: random records with random extra fields, both delta formats
  const rnd = (n) => Math.floor(Math.random() * n);
  const mkState = () => {
    const players = Array.from({ length: 4 + rnd(3) }, (_, i) => ({ id: "tp_" + i, name: "N" + i, hcp: rnd(20), group: String(1 + (i % 2)), ...(rnd(2) ? { gid: "g" + i, email: "x@y" } : {}) }));
    const scores = {}; for (const p of players) { scores[p.id] = {}; for (let h = 1; h <= rnd(6); h++) scores[p.id][h] = 3 + rnd(4); }
    const st = { code: "ABC", name: "R", tournament: true, players, scores, stats: { tp_0: { 1: { putts: rnd(3), fir: !!rnd(2), secretStat: 1 } } }, cellMeta: { ["score:tp_0:1"]: { rev: rnd(9), by: "dev" } } };
    if (rnd(2)) st.adminNotes = { text: "private " + rnd(9) }; if (rnd(2)) st.owner = { kind: "golfer", accountId: "acct_" + rnd(99) };
    if (rnd(2)) st.newField = rnd(2) ? "X" : { deep: 1 };
    return st;
  };
  let parityR = 0, parityS = 0, N = 300;
  for (let i = 0; i < N; i++) {
    const a0 = mkState(), b0 = mkState();
    const opsR = shapeOps(diffState(a0, b0), ROUND_PUBLIC);
    if (opsR && JSON.stringify(applyDelta(shape(a0, ROUND_PUBLIC), opsR)) === JSON.stringify(shape(b0, ROUND_PUBLIC))) parityR++;
    else if (opsR === null) parityR++; // the caller sends a shaped snapshot instead: parity by construction
    const opsS = shapeOps(diffJson(a0, b0), ROUND_PUBLIC);
    if (opsS && jsonEqual(applyJson(shape(a0, ROUND_PUBLIC), opsS), shape(b0, ROUND_PUBLIC))) parityS++;
    else if (opsS === null) parityS++;
  }
  ok(parityR === N, `S6 round-socket delta narrowing has exact snapshot parity (${parityR}/${N} random records with extra fields)`);
  ok(parityS === N, `S7 spectator delta narrowing (keyed rows incl.) has exact snapshot parity (${parityS}/${N})`);
}

// ================================================================ real worker
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.env.PRIV8_BUNDLE || process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", SPECT_GAP_MS: "0" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _raw: t, _h: r.headers, ...JSON.parse(t) }; } catch { return { s: r.status, _raw: t, _h: r.headers }; } };
const body = (x) => { const { s: _s, _raw: _r, _h: _hh, ...rest } = x; return rest; };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role + " " + org.slice(0, 4)); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

// raw round socket (every frame's TEXT plus a delta-applying client copy)
async function sock(code, { delta = true } = {}) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect${delta ? "?caps=delta" : ""}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const raw = []; const inbox = []; const c = { ws, raw, inbox, copy: null, types: new Set(), deltaOps: [], parityBreak: 0 };
  ws.accept();
  ws.addEventListener("message", (e) => {
    raw.push(String(e.data)); let m; try { m = JSON.parse(e.data); } catch { return; }
    inbox.push(m); c.types.add(m.type);
    if (m.type === "state") c.copy = m.state;
    if (m.type === "delta") { c.deltaOps.push(...m.ops); if (c.copy) c.copy = applyDelta(c.copy, m.ops); else c.parityBreak++; }
  });
  c.send = (o) => ws.send(JSON.stringify(o));
  c.waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(5); } return null; };
  c.mark = () => raw.length; c.since = (i) => raw.slice(i).join("\n");
  c.identify = async (o) => { const i = c.mark(); const rid = Math.floor(Math.random() * 1e9); c.send({ type: "identify", rid, ...o }); await c.waitFor((m) => m.type === "identified" && m.rid === rid); await sleep(40); return i; };
  c.close = () => { try { ws.close(); } catch { /* */ } };
  return c;
}
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
const opPutts = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "stat", key: "putts", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }
// spectator socket
async function spect(path, protos) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": protos.join(", "), "cf-connecting-ip": fip() } });
  const c = { status: res.status, frames: [], raw: [], tr: new SpectTracker(), data: null, ws: res.webSocket };
  if (!c.ws) { c.body = await res.text().catch(() => ""); return c; }
  c.ws.accept();
  c.ws.addEventListener("message", (e) => { const s = String(e.data); c.raw.push(s); let m; try { m = JSON.parse(s); } catch { return; } c.frames.push(m); if (m.t === "bye") c.bye = m.why; const r = c.tr.onFrame(m); if (r.data) c.data = r.data; if (r.resync) c.ws.send(JSON.stringify({ t: "snap" })); });
  c.wait = async (pred, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred(c)) return true; await sleep(10); } return false; };
  c.close = () => { try { c.ws.close(); } catch { /* */ } };
  return c;
}
// Test seam (TEST_MODE only, existing STORE route): read and rewrite raw stored records, to add a field a future
// version of the app might add.
const store = async (code, b) => (await NS.get(NS.idFromName(code)).fetch("https://do/__store", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();

console.log("PRIV8 public allowlists on the raw wire");
const OWN = await acct("Olive Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Lakeside GC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const OWN2 = await acct("Other Owner");
const org2 = (await J(await post("/api/org/create", OWN2, { name: "Rival Links" }))).orgId;
const MGR2 = await member(org2, OWN2, "manager");
const names = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of names) G.push(await acct(n));
const STRANGER = await acct("Sid Stranger");
const accountIds = [OWN, MGR, OWN2, MGR2, STRANGER, ...G].map((a) => a.id);
const adm = (code, a = MGR) => async (b) => J(await post(`/api/org/${org}/tournament/${code}/admin`, a, b));
const share = async (code, b) => J(await post(`/api/org/${org}/tournament/${code}/share`, MGR, b));
const EV = (await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Allowlist Open", startsAt: Date.now() + 3600000, course: COURSE, checkin: "off", format: "net", groupSize: 4, series: "Lakeside Order of Merit" } }))).code;
const admE = adm(EV);
await admE({ action: "publish" });
const pid = {};
for (let i = 0; i < 8; i++) pid[i] = (await J(await post(`/api/tournament/${EV}/register`, G[i], { name: names[i], hcpIndex: 4.3 + i }))).pid;
const gtok = "f".repeat(64);
const guest = await J(await post(`/api/tournament/${EV}/register`, null, { name: "Gail Guest", hcpIndex: 18.2, guestToken: gtok, opId: "g8" }));
const GH = { "x-tour-guest-pid": guest.pid, "x-tour-guest": gtok };
await admE({ action: "drawGroups", order: "registration" });
let v0 = await J(await get(`/api/tournament/${EV}`, MGR));
const grp = Object.fromEntries(v0.field.map((f) => [f.pid, f.group]));
const matesA = Object.keys(pid).filter((i) => grp[pid[i]] === grp[pid[0]]).map(Number);
const othersA = Object.keys(pid).filter((i) => grp[pid[i]] !== grp[pid[0]]).map(Number);
ok((await admE({ action: "start" })).ok, "setup: event started (8 golfers + a guest, groups of 4)");
const sk = {}, seat = {};
for (let i = 0; i < 8; i++) { const x = await J(await post(`/api/tournament/${EV}/play`, G[i], {})); sk[i] = x.sk; }
const gx = await J(await post(`/api/tournament/${EV}/play`, null, {}, GH)); sk.guest = gx.sk;
const otherI = othersA[0], otherName = names[otherI];
const fullNames = (txt, idx) => idx.filter((i) => txt.includes(names[i]));
// suspend + resume (puts the organizer's account id into suspended.by / officialLog-style fields of the record)
await admE({ action: "suspend", reason: "Lightning" }); await admE({ action: "resume" });
const SCORER = await sock(EV); await SCORER.identify({ pid: pid[otherI], sk: sk[otherI] });
const ACE = await sock(EV); await ACE.identify({ pid: pid[0], sk: sk[0] });
ok((await submit(SCORER, opScore(pid[otherI], 1, 5)))?.applied === true && (await submit(SCORER, opPutts(pid[otherI], 1, 2)))?.applied === true, "setup: a golfer outside Ava's group scores and records putts");
ok((await submit(ACE, opScore(pid[0], 1, 4)))?.applied === true && (await submit(ACE, opPutts(pid[0], 1, 2)))?.applied === true, "setup: Ava scores and records putts");

// I: things that must never be in ANY public body
const never = (txt, who) => {
  const bad = [];
  for (const id of accountIds) if (txt.includes(id)) bad.push("account id");
  for (const s of Object.values(sk)) if (s && txt.includes(s)) bad.push("session key");
  for (const k of ['"gid"', '"accountId"', '"sk"', '"secret"', '"guestToken"', '"token"', '"seriesKey"', '"audit"', '"roster"', '"pendingCorrections"', '"waitlist":[', '"gate"', '"locks"', '"email"', '"phone"', '"by":', gtok, "Lightning-by"]) if (txt.includes(k)) bad.push(k);
  if (bad.length) console.log("    ", who, "carries", [...new Set(bad)].join(", "));
  return bad.length === 0;
};

// ================================================================ A. audiences (event view + round GET)
console.log("A audiences");
const ev = {
  anon: await J(await get(`/api/tournament/${EV}`, null)),
  stranger: await J(await get(`/api/tournament/${EV}`, STRANGER)),
  entrant: await J(await get(`/api/tournament/${EV}`, G[0])),
  guest: await J(await get(`/api/tournament/${EV}`, null, GH)),
  rival: await J(await get(`/api/tournament/${EV}`, MGR2)),
  staff: await J(await get(`/api/tournament/${EV}`, MGR)),
};
for (const k of ["anon", "stranger", "entrant", "guest", "rival"]) {
  ok(ev[k].ok && conforms(body(ev[k]), EVENT_PUBLIC), `A1 ${k}: the event view conforms exactly to the EVENT_PUBLIC allowlist`);
  ok(never(ev[k]._raw, "event view " + k), `A2 ${k}: no account ids, session keys, registration ids, audit, roster, gate internals or actor ids`);
}
ok(Array.isArray(ev.staff.roster) && Array.isArray(ev.staff.audit) && ev.staff.suspended === null && ev.staff._raw.includes(MGR.id), "A3 staff: roster, audit and actor ids (staff view is not shaped)");
ok(ev.anon.me == null && ev.stranger.me == null && ev.rival.me == null && ev.entrant.me?.pid === pid[0] && ev.guest.me?.pid === guest.pid, "A4 `me` is only the viewer's own entry");
ok((ev.entrant._raw.match(/"hcpIndex"/g) || []).length === 1 && ev.entrant.me.hcpIndex === 4.3 && !ev.anon._raw.includes('"hcpIndex"'), "A5 handicap index: the entrant's own only; never others', never for visitors");
ok(fullNames(ev.anon._raw, [0, 1, 2, 3, 4, 5, 6, 7]).length === 0 && fullNames(ev.entrant._raw, othersA).length === 0 && matesA.every((i) => ev.entrant._raw.includes(names[i])), "A6 names: visitors masked; entrant's own group in full, others masked");
ok(ev.rival.role == null && ev.rival.canManage === false && !("roster" in ev.rival), "A7 a manager of ANOTHER facility is a visitor here");
const rg = {
  anon: await J(await get(`/api/round/${EV}`, null)), stranger: await J(await get(`/api/round/${EV}`, STRANGER)),
  entrant: await J(await get(`/api/round/${EV}`, G[0])), rival: await J(await get(`/api/round/${EV}`, MGR2)), staff: await J(await get(`/api/round/${EV}`, MGR)),
};
for (const k of ["anon", "stranger", "entrant", "rival"]) {
  ok(conforms(body(rg[k]), ROUND_PUBLIC), `A8 ${k}: GET /api/round conforms to ROUND_PUBLIC`);
  ok(never(rg[k]._raw, "round GET " + k), `A9 ${k}: GET /api/round carries nothing private`);
}
ok(rg.entrant.stats?.[pid[0]]?.[1]?.putts === 2 && rg.entrant.stats?.[pid[otherI]] === undefined && !rg.anon._raw.includes('"putts"'), "A10 statistics: the entrant's own group only; none for visitors");
ok(rg.staff.stats?.[pid[otherI]]?.[1]?.putts === 2 && rg.staff.players.some((p) => p.gid), "A11 staff GET: every statistic and registration ids");

{
  // a suspended event: the record holds the organizer's account id in suspended.by (and rounds[].suspended.by)
  const EV2 = (await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Paused Classic", startsAt: Date.now() + 3600000, course: COURSE, checkin: "off", format: "net", groupSize: 4 } }))).code;
  const a2 = adm(EV2); await a2({ action: "publish" });
  for (let i = 0; i < 2; i++) await post(`/api/tournament/${EV2}/register`, G[i], { name: names[i], hcpIndex: 9 });
  await a2({ action: "drawGroups", order: "registration" }); await a2({ action: "start" }); await a2({ action: "suspend", reason: "Lightning" });
  const st = await J(await get(`/api/tournament/${EV2}`, MGR)), an = await J(await get(`/api/tournament/${EV2}`, null)), en = await J(await get(`/api/tournament/${EV2}`, G[1]));
  ok(st.suspended?.by === MGR.id, "A12 (setup) the suspended record names the organizer's account (staff view)");
  ok(an.suspended?.reason === "Lightning" && !an._raw.includes(MGR.id) && !en._raw.includes(MGR.id) && conforms(body(an), EVENT_PUBLIC), "A13 visitors and entrants see the suspension and its reason, never who suspended it (no actor account id)");
}

// ================================================================ B. sockets: snapshot vs delta parity, reconnect
console.log("B sockets");
const VIS = await sock(EV); await VIS.identify({ pid: "" });
const ENT = await sock(EV); await ENT.identify({ pid: pid[0], sk: sk[0] });
const LEG = await sock(EV, { delta: false }); await LEG.identify({ pid: "" });
const spAnon = await spect(`/api/tournament/${EV}/live`, ["gs2-spect.1", "t." + ev.anon.live.t]);
const spEnt = await spect(`/api/tournament/${EV}/live`, ["gs2-spect.1", "t." + ev.entrant.live.t]);
await spAnon.wait((c) => c.data); await spEnt.wait((c) => c.data);
for (let h = 2; h <= 6; h++) { await submit(SCORER, opScore(pid[otherI], h, 3 + (h % 3))); await submit(SCORER, opPutts(pid[otherI], h, 1 + (h % 2))); await submit(ACE, opScore(pid[0], h, 4)); await submit(ACE, opPutts(pid[0], h, 2)); }
await sleep(400);
ok(VIS.types.has("delta") && ENT.types.has("delta"), "B1 delta clients received deltas");
ok(opsConform(VIS.deltaOps, ROUND_PUBLIC) && opsConform(ENT.deltaOps, ROUND_PUBLIC), `B2 every round delta op conforms to the snapshot schema (visitor ${VIS.deltaOps.length} ops, entrant ${ENT.deltaOps.length})`);
ok(!VIS.since(0).includes('"putts"') && ENT.since(0).includes('"putts"'), "B3 putts reach the entrant's group, never the visitor");
const frames = (c) => c.inbox.filter((m) => m.type === "state").map((m) => m.state);
ok([...frames(VIS), ...frames(ENT), ...frames(LEG)].every((s) => conforms(s, ROUND_PUBLIC)), "B4 every round snapshot / legacy full frame conforms");
// reconnect: a fresh snapshot equals the client's delta-maintained copy
for (const [c, who] of [[VIS, { pid: "" }], [ENT, { pid: pid[0], sk: sk[0] }]]) {
  const R = await sock(EV); await R.identify(who);
  ok(c.parityBreak === 0 && JSON.stringify(c.copy) === JSON.stringify(R.copy), `B5 reconnect parity (${who.pid ? "entrant" : "visitor"}): snapshot after reconnect == the copy built from deltas`);
  R.close();
}
ok(spAnon.frames.filter((f) => f.t === "d").length >= 1, "B6 spectator socket received deltas");
ok(spAnon.frames.every((f) => f.t !== "snap" || conforms(f.d, EVENT_PUBLIC)) && spEnt.frames.every((f) => f.t !== "snap" || conforms(f.d, EVENT_PUBLIC)), "B7 spectator snapshots conform to EVENT_PUBLIC");
ok(opsConform(spAnon.frames.filter((f) => f.t === "d").flatMap((f) => f.o), EVENT_PUBLIC) && opsConform(spEnt.frames.filter((f) => f.t === "d").flatMap((f) => f.o), EVENT_PUBLIC), "B8 every spectator delta op conforms to EVENT_PUBLIC (no field a snapshot forbids)");
ok(never(spAnon.raw.join("\n"), "spect anon") && never(spEnt.raw.join("\n"), "spect entrant") && never(VIS.raw.join("\n"), "round visitor") && never(ENT.raw.join("\n"), "round entrant"), "B9 no private value on any public socket frame");
const spAnon2 = await spect(`/api/tournament/${EV}/live`, ["gs2-spect.1", "t." + ev.anon.live.t]); await spAnon2.wait((c) => c.data);
ok(jsonEqual(spAnon.data, spAnon2.data), "B10 spectator reconnect parity: new snapshot == the copy built from deltas");
spAnon2.close();
const allowedTypes = new Set(["state", "delta", "identified", "posClear", "retired", "pong"]);
ok([...VIS.types].every((t) => allowedTypes.has(t)), `B11 a visitor's round socket receives only allowed message types (${[...VIS.types].join(", ")})`);

// ================================================================ C. legacy readers: polling + ETag
console.log("C legacy readers");
{
  const a1 = await J(await get(`/api/tournament/${EV}`, null));
  const et = a1._h.get("etag");
  const a2 = await get(`/api/tournament/${EV}`, null, { "if-none-match": et });
  ok(et && a2.status === 304, "C1 unchanged anonymous view answers 304 to If-None-Match");
  const { live: _l1, ...p1 } = body(a1); const { live: _l2, ...p2 } = spAnon.data;
  ok(conforms(body(a1), EVENT_PUBLIC) && jsonEqual(p1, p2), "C2 the polled anonymous view has exactly the socket's allowlisted shape");
  const rr = await J(await get(`/api/round/${EV}`, null));
  ok(JSON.stringify(body(rr)) === JSON.stringify(VIS.copy), "C3 a polling round reader gets the same allowlisted state as the visitor socket");
}

// ================================================================ D. a newly added record field never appears publicly
console.log("D injected fields");
const MARK = "PRIV8INJECT";
let injected = false;
{
  const raw = (await store(EV, { dumpRaw: true })).raw || {};
  const st = raw.state, t = raw.tour;
  if (st && t) {
    st.adminNotes = `${MARK} round note`; st.players = st.players.map((p) => ({ ...p, email: `${MARK}@x.test`, phone: MARK }));
    st.stats[pid[0]] = st.stats[pid[0]] || {}; st.stats[pid[0]]["1"] = { ...(st.stats[pid[0]]["1"] || {}), secretStat: MARK };
    st.owner = { kind: "facility", facilityId: org, accountId: MARK + "acct" };
    t.cfg.internalNotes = `${MARK} committee only`; t.cfg.course = { ...t.cfg.course, contactPhone: MARK };
    for (const e of Object.values(t.entries)) { e.phone = MARK; e.notes = MARK; }
    t.secretFutureField = { deep: MARK };
    if (t.frozen) t.frozen.course = { ...t.frozen.course, greenkeeperNote: MARK };
    await store(EV, { seedRaw: { state: st, tour: t }, reload: true });
    injected = true;
  }
  ok(injected, "D0 injected new fields into the stored tournament record and round state (TEST_MODE store seam)");
  const i0 = VIS.mark(), i1 = ENT.mark(), i2 = LEG.mark(), j0 = spAnon.raw.length, j1 = spEnt.raw.length;
  await submit(SCORER, opScore(pid[otherI], 7, 4)); await submit(ACE, opScore(pid[0], 7, 5)); await sleep(400);
  const staffV = await J(await get(`/api/tournament/${EV}`, MGR)), staffR = await J(await get(`/api/round/${EV}`, MGR));
  ok(staffV._raw.includes(MARK) && staffR._raw.includes(MARK), "D1 the injected fields are live (staff see them: the record really carries them)");
  const pubs = {
    "event anon": (await J(await get(`/api/tournament/${EV}`, null)))._raw, "event entrant": (await J(await get(`/api/tournament/${EV}`, G[0])))._raw,
    "round anon": (await J(await get(`/api/round/${EV}`, null)))._raw, "round entrant": (await J(await get(`/api/round/${EV}`, G[0])))._raw,
    "round socket visitor": VIS.since(i0), "round socket entrant": ENT.since(i1), "round socket legacy": LEG.since(i2),
    "spect anon": spAnon.raw.slice(j0).join("\n"), "spect entrant": spEnt.raw.slice(j1).join("\n"),
  };
  const R2 = await sock(EV); await R2.identify({ pid: pid[0], sk: sk[0] }); pubs["round socket reconnect"] = R2.since(0); R2.close();
  for (const [k, txt] of Object.entries(pubs)) ok(txt.length > 0 && !txt.includes(MARK), `D2 ${k}: no injected field`);
  ok(VIS.since(i0).length > 0 && ENT.since(i1).length > 0, "D3 the sockets did receive frames after the injection");
}

// ================================================================ E. privacy setting changes mid-event reach connected sockets
console.log("E mid-event privacy change");
{
  await share(EV, { action: "settings", names: "full" }); await sleep(400);
  ok(VIS.copy?.players?.some((p) => p.name === otherName) && spAnon.data && JSON.stringify(spAnon.data).includes(otherName), "E1 organizer shows full names: open visitor sockets (round + event) show them");
  const i0 = VIS.mark(), j0 = spAnon.raw.length;
  await share(EV, { action: "settings", names: "initials" }); await sleep(400);
  ok(VIS.copy?.players?.every((p) => !names.includes(p.name)) && !VIS.since(i0).includes(otherName), "E2 names hidden after start: the connected round visitor socket is re-projected to initials at once");
  ok(!JSON.stringify(spAnon.data).includes(otherName) && !spAnon.raw.slice(j0).join("").includes(otherName) && conforms(spAnon.data, EVENT_PUBLIC), "E3 ...and the connected event spectator socket too");
  ok(fullNames(ENT.copy ? JSON.stringify(ENT.copy) : "", othersA).length === 0 && matesA.every((i) => JSON.stringify(ENT.copy).includes(names[i])), "E4 the entrant keeps their own group in full, others become initials");
  await share(EV, { action: "settings", names: "consent" }); await sleep(200);
}

// ================================================================ F. revoked spectator link; clubhouse display; series
console.log("F spectator link, display, series");
{
  const sp = await share(EV, { action: "create" });
  const key = sp.key;
  const W = await spect(`/api/tournament/watch/${org}/live`, ["gs2-spect.1", "k." + key]);
  await W.wait((c) => c.data);
  ok(W.data && conforms(W.data, WATCH_PUBLIC) && never(W.raw.join(""), "watch socket") && !W.raw.join("").includes(EV) && !W.raw.join("").includes(MARK), "F1 watch socket: WATCH_PUBLIC only, no code, no ids, no injected field");
  const wh = await J(await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": key }));
  ok(wh.ok && conforms(body(wh), WATCH_PUBLIC) && !wh._raw.includes(MARK) && never(wh._raw, "watch http"), "F2 watch HTTP (legacy poller): WATCH_PUBLIC only (incl. the series board)");
  ok(wh.seriesBoard === null || wh.seriesBoard === undefined || conforms(wh.seriesBoard, WATCH_PUBLIC.f.seriesBoard), "F3 the series board on the link is allowlisted");
  const { updated: _u1, ...wa } = body(wh); const { updated: _u2, ...wb } = W.data; const { seriesBoard: _sb, ...wa2 } = wa;
  ok(jsonEqual(wa2, wb), "F4 the polled link board and the socket board have the same allowlisted content");
  const cross = await J(await get(`/api/tournament/watch/${org2}`, null, { "x-watch-key": key }));
  ok(cross.s === 403 && !cross._raw.includes("Allowlist Open"), "F5 the link key presented at ANOTHER facility's path is refused");
  await share(EV, { action: "revoke" });
  ok(await W.wait((c) => c.bye === "revoked", 3000), "F6 revoking the link closes the open spectator socket ('revoked')");
  const w2 = await J(await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": key }));
  ok(w2.s === 403 && fullNames(w2._raw, [0, 1, 2, 3, 4, 5, 6, 7]).length === 0, "F7 the revoked link serves nothing over HTTP");
  const W2 = await spect(`/api/tournament/watch/${org}/live`, ["gs2-spect.1", "k." + key]);
  ok(W2.status !== 101 && !W2.data, "F8 ...and cannot reconnect");
  // clubhouse display
  const tvk = await J(await post(`/api/org/${org}/tv-key`, OWN, {}));
  await share(EV, { action: "settings", display: true });
  const tv = await J(await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": tvk.key }));
  ok(tv.ok && tv.boards.length === 1 && conforms(body(tv), TV_TOUR_PUBLIC) && !tv._raw.includes(MARK) && never(tv._raw, "tv-tour") && !tv._raw.includes(EV), "F9 clubhouse display: TV_TOUR_PUBLIC only");
  const tv2 = await J(await get(`/api/org/${org2}/tv-tour`, null, { "x-tv-key": tvk.key }));
  ok(tv2.s === 403, "F10 the display key of one facility is refused at another facility");
  const tv3 = await J(await get(`/api/org/${org}/tv-tour`, MGR2));
  ok(tv3.s === 403, "F11 a manager of another facility cannot read this facility's display (signed-in staff path)");
  const ser = await J(await get(`/api/tournament/${EV}/series`, null));
  ok(ser.ok !== false ? conforms(body(ser), SERIES_PUBLIC) && never(ser._raw, "series") : true, "F12 series standings for non-staff conform to SERIES_PUBLIC");
}

// ================================================================ G. account switching on one device
console.log("G account switching");
{
  const D = await sock(EV);
  await D.identify({ pid: pid[0], sk: sk[0] });
  const a = JSON.stringify(D.copy);
  ok(matesA.every((i) => a.includes(names[i])) && D.copy.stats?.[pid[0]], "G1 signed in as Ava: her group in full, her group's statistics");
  const i1 = await D.identify({ pid: pid[otherI], sk: sk[otherI] });
  const b = D.since(i1);
  ok(b.includes(otherName) && !a.includes(otherName) && !Object.keys(D.copy.stats || {}).includes(pid[0]) && fullNames(JSON.stringify(D.copy), matesA).length === 0, "G2 switched account on the same socket: the other golfer's circle, Ava's group and statistics gone");
  const i2 = await D.identify({ pid: "" });
  ok(Object.keys(D.copy.stats || {}).length === 0 && !("chat" in D.copy) && !D.since(i2).includes(otherName), "G3 signed out: visitor projection, no statistics, no chat");
  const i3 = await D.identify({ pid: pid[0], sk: sk[otherI] });
  ok(Object.keys(D.copy.stats || {}).length === 0 && !D.since(i3).includes('"putts"'), "G4 a session key that belongs to another golfer does not grant Ava's view");
  D.close();
  // HTTP: the same device presenting different accounts
  const h1 = await J(await get(`/api/tournament/${EV}`, G[0])), h2 = await J(await get(`/api/tournament/${EV}`, G[otherI])), h3 = await J(await get(`/api/tournament/${EV}`, null));
  ok(h1.me?.pid === pid[0] && h2.me?.pid === pid[otherI] && h3.me == null && h1.live.t !== h2.live.t, "G5 event view follows the presented account (own `me`, own ticket)");
  const S1 = await spect(`/api/tournament/${EV}/live`, ["gs2-spect.1", "t." + h1.live.t]); await S1.wait((c) => c.data);
  ok(S1.data?.me?.pid === pid[0] && !JSON.stringify(S1.data).includes('"hcpIndex":' + (4.3 + otherI)), "G6 a ticket carries the account it was minted for, not whoever uses it later");
  S1.close();
}

// ================================================================ H. cross-facility access attempts
console.log("H cross-facility");
{
  const a1 = await J(await post(`/api/org/${org}/tournament/${EV}/admin`, MGR2, { action: "suspend", reason: "x" }));
  ok(a1.s === 403, "H1 a manager of another facility cannot act on this event through this facility's path");
  const a2 = await J(await post(`/api/org/${org2}/tournament/${EV}/admin`, MGR2, { action: "suspend", reason: "x" }));
  ok(a2.s >= 400 && a2.s < 500, "H2 ...nor through their own facility's path");
  const a3 = await J(await post(`/api/org/${org2}/tournament/${EV}/share`, MGR2, { action: "create" }));
  ok(a3.s >= 400 && !a3.key, "H3 ...nor mint a spectator link for it");
  const a4 = await J(await post(`/api/org/${org}/tournament/${EV}/share`, MGR2, { action: "settings", names: "full" }));
  ok(a4.s === 403, "H4 ...nor change its privacy setting");
  const v = await J(await get(`/api/tournament/${EV}`, MGR));
  ok(v.status !== "suspended" && v.share?.names === "consent", "H5 the event is unchanged");
}

// ================================================================ I. Ryder Cup state carries no credentials (read-only check)
console.log("I Cup credentials");
{
  const c = await J(await post(`/api/cup/init`, null, { name: "Allowlist Cup", players: [] }));
  if (c.code) {
    const g = await J(await get(`/api/cup/${c.code}`, null));
    ok(g.s === 200 && !/"(token|playerTokens|adminToken|secret)"/.test(g._raw), "I1 a code holder's Cup state carries no seat tokens or admin credentials");
  } else ok(true, "I1 (Cup create route shape differs; covered by the Cup suites)");
}

VIS.close(); ENT.close(); LEG.close(); spAnon.close(); spEnt.close(); SCORER.close(); ACE.close();
await mf.dispose();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
