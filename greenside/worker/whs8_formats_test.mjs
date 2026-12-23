// WHS8 — tournament WHS correctness through the real worker (workerd):
//   A. allowance defaults: a NEW individual net event starts at 95%; an explicit 100% is kept; the allowance is
//      locked once play starts (never changed automatically); new events lock under whs-2024.2
//   B. foursomes team ball: partners' cards disagree -> an explicit conflict for the committee (bracket) and the pair
//      (their match), nothing for code holders; the hole has no team score; closing the round / finalizing is refused
//      with a reason; only staff resolve; the resolution is audited with both cards; a later card edit re-opens it;
//      the pair correcting a card also clears it; then the round closes
//   C. a foursomes event locked under whs-2024.1 keeps the lower score (its stored arithmetic) but the conflict is
//      still reported and still blocks officialization
//   D. scramble team handicap: CH 5 and 11.4 at 35/15 -> 3 under whs-2024.2; the same event read as whs-2024.1 -> 4
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/whs8_formats_test.mjs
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
let seqN = 1;
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev-" + player, seq: ++seqN, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }
async function playCard(code, g, pid, values) {
  const x = await J(await post(`/api/tournament/${code}/play`, g, {}));
  const c = await connect(x.code); c.send({ type: "identify", pid, sk: x.sk, rid: 1 }); await c.waitFor((m) => m.type === "identified");
  let acks = 0;
  for (const h of NUMS) { const v = values(h); if (v == null) continue; const a = await submit(c, opScore(pid, h, v)); if (a?.applied) acks++; }
  c.close(); return { code: x.code, acks };
}

console.log("WHS8 tournament WHS correctness: defaults, foursomes conflicts, versioned team rounding (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Lakeside GC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const names = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of names) G.push(await acct(n));
const VIS = await acct("Vic Visitor");
const startsAt = Date.now() + 3600000;
const viewOf = async (code, a = MGR) => J(await get(`/api/tournament/${code}`, a));
const mk = async (cfg) => { const r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { startsAt, course: COURSE, checkin: "off", ...cfg } })); await J(await post(`/api/org/${org}/tournament/${r.code}/admin`, MGR, { action: "publish" })); return r.code; };
const adm = (code) => async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${code}/admin`, a, b));
const tourRec = async (code) => (await doPost(code, "/tour/__test", { get: ["tour"] })).tour;

// ================================================================ A. allowance defaults and locking
{
  const NE = await mk({ name: "Spring Medal" });                 // no allowance given -> the organized default
  let v = await viewOf(NE);
  ok(v.cfg.allowance === 95 && !v.cfg.match && !v.cfg.team, `A1 a new individual net stroke-play event starts at 95% (${v.cfg.allowance})`);
  const OLD = await mk({ name: "Casual Medal", allowance: 100 });
  v = await viewOf(OLD);
  ok(v.cfg.allowance === 100, "A2 an organizer's explicit 100% is kept (events configured at 100% are unchanged)");
  const p = []; for (let i = 0; i < 4; i++) p.push((await J(await post(`/api/tournament/${NE}/register`, G[i], { name: names[i], hcpIndex: 12.2 }))).pid);
  const a = adm(NE);
  let r = await a({ action: "config", patch: { allowance: 100 } });
  ok(r.ok, "A3 the committee may change the allowance before play starts");
  r = await a({ action: "config", patch: { allowance: 95 } });
  await a({ action: "drawGroups", order: "registration" });
  r = await a({ action: "start" });
  ok(r.ok, "A4 started");
  r = await a({ action: "config", patch: { allowance: 100 } });
  ok(r.s === 409 && r.error === "rules-frozen", "A5 the allowance is locked once play has started");
  const t = await tourRec(NE);
  ok(t.frozen.calc === "whs-2024.1" && t.frozen.calcRev === 2 && t.frozen.allowance === 95 && t.frozen.players[p[0]].playingHcp === 14, "A6 locked under whs-2024.2 (stored as calc whs-2024.1 + calcRev 2, readable by earlier builds) at 95% (index 12.2 -> 14)");
  // a config re-read never moves it
  v = await viewOf(NE);
  ok(v.cfg.allowance === 95 && v.frozen.allowance === 95, "A7 the locked allowance reads back unchanged");
}

// ================================================================ B. foursomes conflicts (whs-2024.2)
async function foursomesEvent(name) {
  const FS = await mk({ name, match: { kind: "foursomes", seeding: "entry" }, groupSize: 4 });
  const a = adm(FS); const pf = [];
  for (let i = 0; i < 8; i++) pf.push((await J(await post(`/api/tournament/${FS}/register`, G[i], { name: names[i], hcpIndex: 10 }))).pid);
  await a({ action: "pairTeams", mode: "manual", pairs: [[pf[0], pf[1]], [pf[2], pf[3]], [pf[4], pf[5]], [pf[6], pf[7]]] });
  await a({ action: "seedBracket", mode: "entry" });
  const r = await a({ action: "start" });
  return { FS, a, pf, started: r.ok };
}
const gi = (pf, pid) => pf.indexOf(pid);
{
  const { FS, a, pf, started } = await foursomesEvent("Foursomes Conflicts");
  ok(started, "B0 foursomes knockout started");
  let t = await tourRec(FS); const pairs = t.pairs;
  let v = await viewOf(FS);
  const sf = v.match.bracket.matches[0];
  const [a0, a1] = pairs[sf[0].a], [b0] = pairs[sf[0].b];
  // side A: a0 records par everywhere; partner a1 records hole 2 as one more (cards disagree on hole 2 only)
  await playCard(FS, G[gi(pf, a0)], a0, (h) => PARS[h - 1]);
  await playCard(FS, G[gi(pf, a1)], a1, (h) => (h === 2 ? PARS[1] + 1 : null));
  // side B: bogey everywhere on one card (equal handicaps: A wins every hole it has a score on)
  await playCard(FS, G[gi(pf, b0)], b0, (h) => PARS[h - 1] + 1);
  v = await viewOf(FS);
  let c0 = v.match.bracket.matches[0][0];
  ok(Array.isArray(c0.conflicts) && c0.conflicts.length === 1 && c0.conflicts[0].hole === 2 && c0.conflicts[0].side === sf[0].a, `B1 the committee sees the conflict: pair A, hole 2 (${JSON.stringify(c0.conflicts)})`);
  ok(c0.conflicts[0].cards.length === 2 && c0.conflicts[0].cards.some((x) => x.v === PARS[1]) && c0.conflicts[0].cards.some((x) => x.v === PARS[1] + 1), "B2 with both partners' recorded values");
  // the hole is unscored: 17 holes have a result for both sides (whs-2024.1 would count 18, taking the lower score)
  ok(c0.holesPlayed === 17, `B3 hole 2 has no team score while the cards disagree (holes played ${c0.holesPlayed})`);
  // the pair sees it on their own match; a code holder does not
  const pv = await viewOf(FS, G[gi(pf, a1)]);
  ok(pv.match.me.live && pv.match.me.live.conflicts?.length === 1 && pv.match.me.live.conflicts[0].hole === 2 && pv.match.me.live.calc === "whs-2024.1" && pv.match.me.live.calcV === "whs-2024.2", "B4 the pair sees their conflict (old SPAs still read calc whs-2024.1; exact version in calcV)");
  const ov = await viewOf(FS, G[gi(pf, b0)]);
  ok(!(ov.match.me.live?.conflicts || []).length && !JSON.stringify(ov.match.bracket).includes('"conflicts"'), "B5 the opponents see no conflict detail (not theirs, not staff)");
  const vv = await viewOf(FS, VIS);
  ok(!vv._raw.includes('"conflicts"') && !vv._raw.includes("fsRes"), "B6 a code holder's view carries no conflict or resolution data");
  // semi 2: settled by concession
  const [, c2b] = pairs[sf[1].b];
  await J(await post(`/api/tournament/${FS}/x/concede`, G[gi(pf, c2b)], { confirm: true }));
  // closing the round is refused with a clear reason while the conflict is unresolved
  let r = await a({ action: "completeRound" });
  ok(r.s === 409 && r.error === "teamball-conflicts" && r.matches?.[0]?.holes?.join() === "2", `B7 the round cannot close with an unresolved foursomes conflict (${r.error})`);
  // a golfer cannot resolve it through the organizer route
  r = await a({ action: "resolveTeamBall", round: 1, side: sf[0].a, hole: 2, value: PARS[1] }, G[gi(pf, a0)]);
  ok(r.s === 401 || r.s === 403, `B8 a golfer cannot resolve (${r.s})`);
  r = await a({ action: "resolveTeamBall", round: 1, side: sf[0].a, hole: 2, value: 9 });
  ok(r.s === 400 && r.error === "reason-required", "B9 a score that is neither card's needs a reason");
  r = await a({ action: "resolveTeamBall", round: 1, side: sf[0].a, hole: 3, value: 3 });
  ok(r.s === 409 && r.error === "no-conflict", "B10 a hole without a conflict cannot be 'resolved'");
  r = await a({ action: "resolveTeamBall", round: 1, side: sf[0].a, hole: 2, value: PARS[1], reason: "Confirmed with both partners" });
  ok(r.ok, "B11 the committee records the pair's one score for hole 2");
  v = await viewOf(FS);
  c0 = v.match.bracket.matches[0][0];
  ok(!c0.conflicts, "B12 the conflict is resolved");
  const au = v.audit.find((x) => x.action === "teamball-resolved");
  // WHS8 x PRIV8 — the pair's live line carries only its own resolution (value + bound cards), never who/when/why;
  // the opponents and a code holder carry none (worker/publicSchemas.ts EVENT_PUBLIC)
  { const pv2 = await viewOf(FS, G[gi(pf, a1)]); const fr = pv2.match.me.live?.fsRes || {};
    const keys = Object.keys(fr); const hole = keys.length ? fr[keys[0]]["2"] : null;
    ok(keys.length === 1 && keys[0] === [a0, a1].sort().join("+") && hole && hole.v === PARS[1] && Object.keys(hole).sort().join() === "cards,v", `B12a the pair gets its own resolution only, value + cards (${JSON.stringify(fr)})`);
    ok(!pv2._raw.includes("Confirmed with both partners") && !pv2._raw.includes(MGR.id), "B12b no resolution reason or organizer account id in the pair's view");
    const ov2 = await viewOf(FS, G[gi(pf, b0)]);
    ok(!Object.keys(ov2.match.me.live?.fsRes || {}).length && !ov2._raw.includes("Confirmed with both partners"), "B12c the opponents get no resolution data");
    const vv2 = await viewOf(FS, VIS);
    ok(!vv2._raw.includes("fsRes") && !vv2._raw.includes('"conflicts"'), "B12d a code holder gets none"); }
  ok(au && JSON.stringify(au).includes("Confirmed with both partners") && JSON.stringify(au).includes(names[gi(pf, a1)]), "B13 the resolution is audited with the actor's reason and both cards");
  // a later edit to the partner's card re-opens it (the resolution was for those card values only)
  await playCard(FS, G[gi(pf, a1)], a1, (h) => (h === 2 ? PARS[1] + 2 : null));
  v = await viewOf(FS);
  ok(v.match.bracket.matches[0][0].conflicts?.length === 1, "B14 a later card edit re-opens the hole (fail closed)");
  r = await a({ action: "completeRound" });
  ok(r.s === 409 && r.error === "teamball-conflicts", "B15 and the round is refused again");
  // the pair corrects the card so both agree: no committee action needed
  await playCard(FS, G[gi(pf, a1)], a1, (h) => (h === 2 ? PARS[1] : null));
  v = await viewOf(FS);
  ok(!v.match.bracket.matches[0][0].conflicts && v.match.bracket.matches[0][0].winner === sf[0].a && v.match.bracket.matches[0][0].holesPlayed === 18, "B16 the pair correcting a card clears it; the match is decided on one team score per hole");
  r = await a({ action: "completeRound" });
  ok(r.ok, `B17 the round closes once every conflict is resolved (${r.error || "ok"})`);
}

// ================================================================ C. a whs-2024.1 foursomes event keeps its arithmetic
{
  const { FS, a, pf } = await foursomesEvent("Foursomes Earlier Version");
  let t = await tourRec(FS);
  const rec = JSON.parse(JSON.stringify(t)); rec.frozen.calc = "whs-2024.1"; delete rec.frozen.calcRev; // an event locked by TOUR7
  await doPost(FS, "/tour/__test", { set: { tour: rec } });
  let v = await viewOf(FS); const sf = v.match.bracket.matches[0]; const pairs = t.pairs;
  const [a0, a1] = pairs[sf[0].a], [b0] = pairs[sf[0].b];
  await playCard(FS, G[gi(pf, a0)], a0, (h) => PARS[h - 1]);
  await playCard(FS, G[gi(pf, a1)], a1, (h) => (h === 2 ? PARS[1] + 1 : null));
  await playCard(FS, G[gi(pf, b0)], b0, (h) => PARS[h - 1] + 1);
  v = await viewOf(FS);
  const c0 = v.match.bracket.matches[0][0];
  ok(c0.conflicts?.length === 1 && c0.winner === sf[0].a, "C1 whs-2024.1: the lower score still counts (stored arithmetic) and the conflict is reported");
  const pv = await viewOf(FS, G[gi(pf, a0)]);
  ok(pv.match.me.live?.calc === "whs-2024.1" && pv.match.me.live?.calcV === "whs-2024.1", "C2 the event keeps its own version");
  const [, c2b] = pairs[sf[1].b];
  await J(await post(`/api/tournament/${FS}/x/concede`, G[gi(pf, c2b)], { confirm: true }));
  const r = await a({ action: "completeRound" });
  ok(r.s === 409 && r.error === "teamball-conflicts", "C3 and it still cannot become official while the cards disagree");
}

// ================================================================ D. scramble team handicap: one rounding, versioned
{
  const SC = await mk({ name: "Scramble Pairs", team: { kind: "scramble", size: 2 }, format: "net", groupSize: 4 });
  const a = adm(SC); const ps = [];
  for (let i = 0; i < 4; i++) ps.push((await J(await post(`/api/tournament/${SC}/register`, G[i], { name: names[i], hcpIndex: 10 }))).pid);
  await a({ action: "drawGroups", order: "registration" });
  let r = await a({ action: "start" });
  ok(r.ok, "D0 scramble event started");
  let t = await tourRec(SC);
  ok(t.frozen.calc === "whs-2024.1" && t.frozen.calcRev === 2, "D1 locked under whs-2024.2 (calc whs-2024.1 + calcRev 2)");
  let v = await viewOf(SC);
  const team = v.team.teams[0].pids;
  // set the stored unrounded Course Handicaps of the first team to 5.0 and 11.4 (as the start would for those indexes)
  const rec = JSON.parse(JSON.stringify(t)); rec.frozen.players[team[0]].chu = 5; rec.frozen.players[team[1]].chu = 11.4;
  await doPost(SC, "/tour/__test", { set: { tour: rec } });
  await playCard(SC, G[ps.indexOf(team[0])], team[0], (h) => PARS[h - 1]);
  v = await viewOf(SC);
  let row = v.team.boards[0].rows.find((x) => x.pids.join() === team.join());
  ok(row && row.hcp === 3 && row.net === 72 - 3, `D2 CH 5 and 11.4 at 35/15: team handicap 3.46 -> 3, net 69 (${row?.hcp}/${row?.net})`);
  delete rec.frozen.calcRev; await doPost(SC, "/tour/__test", { set: { tour: rec } });
  v = await viewOf(SC);
  row = v.team.boards[0].rows.find((x) => x.pids.join() === team.join());
  ok(row && row.hcp === 4, `D3 the same event locked under whs-2024.1 keeps its stored arithmetic (4) (${row?.hcp})`);
}

console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
