// TOUR7 — remaining tournament formats and integrity (real worker in workerd):
//   A. foursomes (alternate shot) knockout over two bracket rounds: pairs, seeding, side score on either partner's
//      card, golfer concession for the pair, committee override, final in a later round (child object), champion
//   B. versioned handicaps: a new event locks under whs-2024.1 (unrounded CH stored); an event locked under the
//      legacy calculation keeps it (no silent recalculation); a finalized result keeps its stored values
//   C. correction and concession integrity after the finish
//   D. spectator link and clubhouse display for a pairs knockout (names masked, pair names not lost)
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/tour7_formats_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _raw: t, ...JSON.parse(t) }; } catch { return { s: r.status, _raw: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const doPost = async (code, path, body) => J(await NS.get(NS.idFromName(code)).fetch("https://do" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }));
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(5); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }
async function playCard(code, g, pid, values) {
  const x = await J(await post(`/api/tournament/${code}/play`, g, {}));
  const c = await connect(x.code); c.send({ type: "identify", pid, sk: x.sk, rid: 1 }); await c.waitFor((m) => m.type === "identified");
  let acks = 0;
  for (const h of NUMS) { const v = values(h); if (v == null) continue; const a = await submit(c, opScore(pid, h, v)); if (a?.applied) acks++; }
  c.close(); return { code: x.code, acks };
}

console.log("TOUR7 formats + integrity: foursomes knockout, versioned handicaps, corrections, spectators (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Lakeside GC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const names = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of names) G.push(await acct(n));
const startsAt = Date.now() + 3600000;
const viewOf = async (code, a = MGR) => J(await get(`/api/tournament/${code}`, a));
const mk = async (cfg) => { const r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { startsAt, course: COURSE, checkin: "off", ...cfg } })); await J(await post(`/api/org/${org}/tournament/${r.code}/admin`, MGR, { action: "publish" })); return r.code; };
const adm = (code) => async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${code}/admin`, a, b));
const tourRec = async (code) => (await doPost(code, "/tour/__test", { get: ["tour"] })).tour;

// ================================================================ A. foursomes knockout
const FS = await mk({ name: "Foursomes Knockout", match: { kind: "foursomes", seeding: "entry" }, groupSize: 4 });
const admF = adm(FS);
const pf = {};
for (let i = 0; i < 8; i++) pf[i] = (await J(await post(`/api/tournament/${FS}/register`, G[i], { name: names[i], hcpIndex: 10 }))).pid;
let v = await viewOf(FS);
ok(v.cfg.match.kind === "foursomes" && v.cfg.match.allowance === 50, "A1 foursomes match play: WHS 50% of the combined handicap by default");
let r = await admF({ action: "seedBracket" });
ok(r.s === 409 && r.error === "pairs-required", "A2 pairs must be formed before seeding");
r = await admF({ action: "pairTeams", mode: "manual", pairs: [[pf[0], pf[1]], [pf[2], pf[3]], [pf[4], pf[5]], [pf[6], pf[7]]] });
ok(r.ok && r.pairs === 4, "A3 the committee sets four pairs");
r = await admF({ action: "seedBracket", mode: "entry" });
ok(r.ok && r.seeds === 4 && r.rounds === 2, "A4 four pairs seeded: semi-finals and a final");
r = await admF({ action: "start" });
ok(r.ok, "A5 foursomes knockout started");
let t = await tourRec(FS);
ok(t.frozen.calc === "whs-2024.1" && t.frozen.calcRev === 2 /* WHS8: whs-2024.2 is stored as calc whs-2024.1 + calcRev 2 (rollback-readable) */ && Object.values(t.frozen.players).every((p) => typeof p.chu === "number" && p.courseHcp === Math.round(p.chu)), "A6 handicaps locked under whs-2024.1 rev 2 (= whs-2024.2) with the unrounded Course Handicap stored");
v = await viewOf(FS);
const sf = v.match.bracket.matches[0];
ok(sf.length === 2 && v.groups.length === 2 && v.groups.every((g) => g.players.length === 4), "A7 each semi-final is one group of four");
const pairs = t.pairs; const gi = (pid) => Object.values(pf).indexOf(pid);
// semi 1: side a records par on ONE partner's card; side b bogey on ONE partner's card (alternate shot: one ball each)
const [a0, a1] = pairs[sf[0].a], [b0, b1] = pairs[sf[0].b];
await playCard(FS, G[gi(a0)], a0, (h) => (h <= 12 ? PARS[h - 1] : null));
await playCard(FS, G[gi(b1)], b1, (h) => (h <= 12 ? PARS[h - 1] + 1 : null));
v = await viewOf(FS);
let c0 = v.match.bracket.matches[0][0];
ok(c0.winner === sf[0].a && /&/.test(c0.label), `A8 semi-final decided from one card per side (${c0.label})`);
// the golfer view shows the pair's live match
{ const mv = await viewOf(FS, G[gi(a1)]); ok(mv.match.me.live && mv.match.me.live.sides.A.length === 2 && mv.match.me.live.calc === "whs-2024.1" && mv.match.rule.kind === "foursomes", "A9 a partner sees the pair's live foursomes match (sides of two, versioned calc)"); }
// semi 2: a partner concedes for the pair; the committee overrides; the partner concedes again
const [c2a, c2b] = pairs[sf[1].b];
r = await J(await post(`/api/tournament/${FS}/x/concede`, G[gi(c2b)], { confirm: true }));
ok(r.ok, "A10 a partner concedes the pair's foursomes match");
v = await viewOf(FS);
ok(v.match.bracket.matches[0][1].winner === sf[1].a, "A11 the other pair goes through");
r = await J(await post(`/api/tournament/${FS}/x/concede`, G[gi(c2a)], { confirm: true }));
ok(r.s === 409 && r.error === "already-decided", "A12 the other partner cannot concede it twice");
r = await admF({ action: "clearDecision", matchId: sf[1].id, reason: "Conceded by mistake" });
ok(r.ok, "A13 the committee overrides the concession");
v = await viewOf(FS);
ok(!v.match.bracket.matches[0][1].winner && v.audit.some((a) => a.action === "concession-overridden"), "A14 override audited, match open again");
r = await J(await post(`/api/tournament/${FS}/x/concede`, G[gi(c2a)], { confirm: true }));
ok(r.ok, "A15 conceded again (by the other partner)");
r = await admF({ action: "completeRound" });
ok(r.ok, "A16 semi-final round complete");
r = await admF({ action: "startRound" });
ok(r.ok && r.round === 2, "A17 the final starts in round 2 (a child object)");
v = await viewOf(FS);
const fin = v.match.bracket.matches[1][0];
ok(fin.a === sf[0].a && fin.b === sf[1].a, "A18 the final: the two winning pairs");
const code2 = v.rounds[1].code;
{ const ch = await doPost(code2, "/tour/__test", { get: ["tourChild"] }); const priv = ch.tourChild?.p?.priv;
  ok(priv && priv.v === 1 && (priv.links[a0] || []).includes(a1), "A19 the round-2 projection carries the pairs as privacy circles"); }
const [f0] = pairs[fin.a], [, g1] = pairs[fin.b];
const p1 = await playCard(FS, G[gi(f0)], f0, (h) => PARS[h - 1]);
const p2 = await playCard(FS, G[gi(g1)], g1, (h) => PARS[h - 1] + (h % 2));
ok(p1.code === code2 && p1.acks === 18 && p2.acks === 18, "A20 the final is scored on the round-2 cards");
v = await viewOf(FS);
ok(v.match.bracket.matches[1][0].winner === fin.a, `A21 the final decided on the cards (${v.match.bracket.matches[1][0].label})`);
r = await admF({ action: "completeRound" });
r = await admF({ action: "finalize" });
ok(r.ok && r.status === "finalized", "A22 knockout finalized");
v = await viewOf(FS);
ok(v.match.bracket.champion === fin.a, "A23 champion pair recorded");

// ================================================================ C. integrity after the finish
r = await J(await post(`/api/tournament/${FS}/x/concede`, G[gi(g1)], { confirm: true }));
ok(r.s === 409 && r.error === "round-closed", "C1 no concession after the event is official");
const before = await viewOf(FS);
const v0 = before.official?.version;
r = await admF({ action: "correct", correctionId: "cor_t7_" + rnd(8), pid: g1, round: 2, hole: 2, strokes: PARS[1], reason: "Attested par (scorer error)" });
ok(r.ok, `C2 an audited committee correction after the finish (${r.error || "ok"})`);
v = await viewOf(FS);
ok(v.official.version === v0 + 1, `C3 the correction publishes a new official version (${v0} -> ${v.official?.version})`);
ok(v.audit.some((a) => /correct/.test(a.action)), "C4 the correction is in the history");
ok(v.match.bracket.champion === fin.a, "C5 a one-hole correction that does not change the result keeps the champion");
r = await admF({ action: "correct", pid: g1, round: 2, hole: 3, strokes: 3 });
ok(r.s >= 400, "C6 a correction without a reason is refused");

// ================================================================ B. versioned handicaps
const HV = await mk({ name: "Handicap Versions", format: "net", allowance: 95, groupSize: 4 });
const admH = adm(HV); const ph = {};
for (let i = 0; i < 4; i++) ph[i] = (await J(await post(`/api/tournament/${HV}/register`, G[i], { name: names[i], hcpIndex: 12.2 }))).pid;
await admH({ action: "drawGroups", order: "registration" });
await admH({ action: "start" });
t = await tourRec(HV);
ok(t.frozen.calc === "whs-2024.1" && t.frozen.calcRev === 2 /* WHS8: whs-2024.2 is stored as calc whs-2024.1 + calcRev 2 (rollback-readable) */ && t.frozen.players[ph[0]].playingHcp === 14 && t.frozen.players[ph[0]].courseHcp === 14, "B1 index 12.2 at 95% locks Playing Handicap 14 (allowance on the unrounded 14.44; legacy would be 13)");
// simulate an event locked before TOUR7: strip the version (legacy) and set the legacy values it would have stored
const legacy = JSON.parse(JSON.stringify(t)); delete legacy.frozen.calc; delete legacy.frozen.calcRev; // WHS8: calcRev too
for (const p of Object.values(legacy.frozen.players)) { delete p.chu; p.playingHcp = 13; }
await doPost(HV, "/tour/__test", { set: { tour: legacy } });
v = await viewOf(HV);
ok(v.field.every((f) => f.playingHcp === 13), "B2 a legacy-locked event keeps its stored 13s (no silent recalculation)");
r = await admH({ action: "setHcp", pid: ph[1], hcpIndex: 12.2, reason: "Re-confirmed index" });
t = await tourRec(HV);
ok(r.ok && t.frozen.players[ph[1]].playingHcp === 13 && !t.frozen.calc, "B3 a committee re-lock inside a legacy event uses the event's own (legacy) calculation");
for (let i = 0; i < 4; i++) await playCard(HV, G[i], ph[i], (h) => PARS[h - 1] + 1);
r = await admH({ action: "finalize" });
ok(r.ok, "B4 legacy event finalized");
const off1 = JSON.stringify((await viewOf(HV)).official.boards);
await sleep(20);
const off2 = JSON.stringify((await viewOf(HV)).official.boards);
ok(off1 === off2 && JSON.parse(off1)[0].rows.every((x) => x.playingHcp === 13 && x.net === 90 - 13), "B5 the finalized result keeps its stored values (net 77 off 13)");

// ================================================================ D. spectators and the clubhouse display for a pairs knockout
{
  const sh = await J(await post(`/api/org/${org}/tournament/${FS}/share`, MGR, { action: "create" }));
  const w = await J(await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": sh.key }));
  ok(w.ok && w.bracket && w.format === "match", "D1 the spectator page shows the foursomes bracket");
  const raw = JSON.stringify(w.bracket);
  ok(!names.some((n) => raw.includes(n)) && !raw.includes(FS) && !raw.includes('"—"'), `D2 pair names masked (initials), no event code, no blank pair names (${raw.slice(0, 160)})`);
  await J(await post(`/api/org/${org}/tournament/${FS}/share`, MGR, { action: "revoke" }));
  ok((await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": sh.key })).status === 403, "D3 revoked: nothing served");
}

console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
