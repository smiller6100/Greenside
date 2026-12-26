// WS-LG — server-side card readiness for league filing, end to end on the real worker bundle (miniflare; real League +
// GolfRound DOs over the real socket protocol). The submitting phone's own pending-op count is never evidence for any
// other golfer: the League DO checks, per golfer being filed, the round's AUTHORITATIVE card (every hole scored), its
// unresolved cross-device conflicts, and other phones' reports of scores that haven't reached the round.
//   1  pure: cardReadiness / holeList / overrideFor
//   2  a golfer with missing holes is not filed (per-golfer reason); the ready golfer is filed in the same submission
//   3  only unready golfers -> 409 card_not_ready; members get no override, the admin's needs a reason and is audited
//   4  another phone reports unsynced scores -> that golfer is refused; the reporting phone itself is excluded when it
//      submits; an empty report clears it; reports from an unidentified socket or for unknown players are ignored
//   5  cross-device conflicts name every golfer + hole; never overridable
//   6  finalized week: readiness doesn't bypass the lifecycle; idempotent replay of a partial filing
//   7  concurrency: two golfers file one round while the commissioner finalizes; two commissioners at one revision
// Run: node worker/wslg_league_readiness_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { build } from "esbuild";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 1. pure ----
const pure = await build({ entryPoints: [process.cwd() + "/src/lib/leagueReadiness.ts"], bundle: true, format: "esm", write: false, platform: "neutral" });
const R = await import("data:text/javascript;base64," + Buffer.from(pure.outputFiles[0].text).toString("base64"));
{
  const course = [1, 2, 3, 4].map((num) => ({ num, par: 4 }));
  const st = { course, scores: { a: { 1: 4, 2: 4, 3: 4, 4: 4 }, b: { 1: 4, 2: 5 }, c: { 1: 4, 2: 4, 3: 0, 4: 4 }, d: { 1: 4, 2: 4, 3: 4, 4: 4 }, e: { 1: 4, 2: 4, 3: 4, 4: 4 } }, conflicts: [{ playerId: "d", hole: 2 }] };
  const out = R.cardReadiness(st, [{ playerId: "a", name: "Ann" }, { playerId: "b", name: "Bo" }, { playerId: "c", name: "Cy" }, { playerId: "d", name: "Dee" }, { playerId: "e", name: "Eli" }], [{ playerId: "e", count: 2, at: 1 }, { playerId: "a", count: 0, at: 1 }]);
  const by = Object.fromEntries(out.map((g) => [g.playerId, g]));
  ok(!by.a, "pure: a complete, conflict-free card with no other phone's report is ready (a zero count is not a report)");
  ok(by.b?.reason === "missing_holes" && by.b.message === "Bo: no score on holes 3 and 4.", `pure: missing holes are named (${by.b?.message})`);
  ok(by.c?.reason === "missing_holes" && /hole 3\./.test(by.c.message), "pure: an invalid stroke value is not a score");
  ok(by.d?.reason === "score_conflict" && /hole 2/.test(by.d.message), "pure: a conflict on that golfer is named");
  ok(by.e?.reason === "device_pending" && by.e.count === 2 && /2 scores on another phone/.test(by.e.message), "pure: another phone's unsynced scores are named");
  ok(R.holeList([5, 6, 7, 8, 9]) === "5-9" && R.holeList([2, 9, 4]) === "2, 4 and 9" && R.holeList([18]) === "18", "pure: hole lists read naturally");
  ok(R.overrideFor("missing_holes") === "incomplete" && R.overrideFor("device_pending") === "unsynced" && R.overrideFor("score_conflict") === null, "pure: a conflict is never overridable");
}

const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
let ipN = 1; const ip = () => `198.51.100.${(ipN++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course18 = PARS.map((par, i) => ({ num: i + 1, par, yards: 380, si: SI[i] }));
const flat = (n) => Array(18).fill(n);
const upTo = (n, v) => Array.from({ length: 18 }, (_, i) => (i < n ? v : null));
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const until = async (fn, pred) => { for (let i = 0; i < 400; i++) { const v = await fn(); if (pred(v)) return v; await sleep(15); } return null; };
const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);

// Round created on the host device; returns a live host socket so the test can keep scoring (state-based waits only).
async function makeRound(players, rows) {
  const r = await post("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki GC", players: [], course: course18, formats: { net: true }, handicapMode: "perHole" });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const sk = {}; ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "session") sk[d.pid] = d.sk; } catch {} });
  for (const p of players) ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 0 }));
  await until(() => get(`/api/round/${r.code}`), (s) => players.every((p) => (s.players || []).some((x) => x.id === p.id)) && players.every((p) => sk[p.id]));
  const score = async (rws) => {
    const before = cnt(await get(`/api/round/${r.code}`));
    let n = 0; for (const [pid, arr] of rws) arr.forEach((v, i) => { if (v != null) { n++; ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); } });
    await until(() => get(`/api/round/${r.code}`), (s) => cnt(s) >= Math.min(before + n, players.length * 18));
  };
  await score(rows);
  return { code: r.code, host: r.adminToken, sk, ws, score };
}
// A second phone in the round: identifies as `pid` with that player's key, then can report its unsynced scores.
async function phone(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  if (pid) { ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 1 })); await until(async () => msgs, (m) => m.some((x) => x.type === "identified")); }
  return { ws, msgs, send: (o) => ws.send(JSON.stringify(o)) };
}
const rstub = (code) => { const ns = mf.getDurableObjectNamespace("GOLF_ROUND"); return ns.then((n) => n.get(n.idFromName(code))); };
const verify = async (code, dev = "") => (await (await rstub(code)).fetch("https://do/league-verify", { method: "POST", body: JSON.stringify({ dev }) })).json();
const V2 = { "x-league-client": "2" };
async function league(name) { const CH = await creatorH(); const c = await post("/api/league/create", { name, tz: "UTC" }, CH); return { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH } }; } // P10-A: the signed-in creator is the commissioner account (the shared secret alone no longer administers it)
const adm = (L, op, body = {}, h = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, { ...L.A, ...h });
const st = (L, h = L.A) => get(`/api/league/${L.code}/state`, h);
const season = () => ({ name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true });
const evOf = async (L, id) => (await st(L)).events.find((e) => e.id === id);
const lastAudit = (E, op) => [...(E.audit || [])].reverse().find((a) => a.op === op);

async function run() {
  console.log("WS-LG — server-side league card readiness");
  await mf.getDurableObjectNamespace("GOLF_ROUND").then(() => {}); // warm
  const L = await league("Readiness");
  const sid = (await adm(L, "season.save", { season: season() })).seasons[0].id;
  const ev = (await adm(L, "event.save", { event: { seasonId: sid, date: today, holes: 18 } })).events[0];
  const join = async (name) => { const a = await creatorH(name); const j = await post(`/api/league/${L.code}/join`, { name }, a); return { ...j, H: { "x-league-token": j.memberToken, ...a } }; }; // P10-A2: self-service joining needs a verified GS2 account; each golfer signs up, and (P10-D) acts with token + account.
  const ann = await join("Ann Fox"), bo = await join("Bo Lee"), cy = await join("Cy Park");

  // ---- 2. missing holes: per-golfer refusal, the ready golfer is filed ----
  const R1 = await makeRound([{ id: "a1", name: "Ann Fox" }, { id: "b1", name: "Bo Lee" }], [["a1", flat(4)], ["b1", upTo(16, 5)]]);
  let s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, eventId: ev.id, asPlayerId: "a1", playerKey: R1.sk.a1, roundToken: R1.host }, ann.H);
  let E = await evOf(L, ev.id);
  ok(s.ok && s.recorded.includes("Ann Fox") && E.results[ann.memberId]?.complete, "Ann's complete card is filed from the authoritative round");
  const nb = (s.notReady || []).find((g) => g.name === "Bo Lee");
  ok(nb?.reason === "missing_holes" && nb.holes?.join(",") === "17,18" && nb.message === "Bo Lee: no score on holes 17 and 18." && !E.pending[bo.memberId] && !E.results[bo.memberId], `Bo's unfinished card is not filed, not even as a suggestion, with a per-golfer reason (${nb?.message})`);
  ok(!s.canOverride, "a member is never offered an override");
  // Bo submits from his own phone while his card is unfinished: Ann's filed card is unchanged, Bo's is still refused.
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, eventId: ev.id, asPlayerId: "b1", playerKey: R1.sk.b1 }, bo.H);
  ok(s.ok && !s.recorded.length && s.notReady?.[0]?.name === "Bo Lee" && !(await evOf(L, ev.id)).results[bo.memberId], "Bo's own submission still refuses his unfinished card (Ann's is unchanged)");
  // A round holding ONLY unready golfers: refused outright.
  const R1b = await makeRound([{ id: "b9", name: "Bo Lee" }], [["b9", upTo(16, 5)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R1b.code, eventId: ev.id, asPlayerId: "b9", playerKey: R1b.sk.b9 }, bo.H);
  ok(s.status === 409 && s.error === "card_not_ready" && s.golfers?.length === 1 && s.golfers[0].name === "Bo Lee" && /^Not filed yet: Bo Lee: no score on holes 17 and 18\./.test(s.message), `only unready golfers -> 409 card_not_ready (${s.message})`);
  ok(!s.canOverride && !(await evOf(L, ev.id)).results[bo.memberId], "…no override for a member; nothing filed");
  // A member's own outbox count can't vouch for anyone: a client-sent readiness claim is ignored.
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R1b.code, eventId: ev.id, asPlayerId: "b9", playerKey: R1b.sk.b9, override: ["incomplete"], reason: "my phone says synced", pending: 0, roundState: { scores: {} } }, bo.H);
  ok(s.error === "card_not_ready", "a member can't override readiness or send their own round state");
  try { R1b.ws.close(); } catch {}
  // Bo finishes: filed.
  await R1.score([["b1", [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, 5, 5]]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, eventId: ev.id, asPlayerId: "b1", playerKey: R1.sk.b1 }, bo.H);
  E = await evOf(L, ev.id);
  ok(s.ok && s.recorded.includes("Bo Lee") && E.results[bo.memberId]?.complete && !(s.notReady || []).length, "once the round holds every hole, Bo's card is filed");

  // ---- 3. admin override: reason required, audited ----
  const R2 = await makeRound([{ id: "c2", name: "Cy Park" }], [["c2", upTo(9, 4)]]);
  E = await evOf(L, ev.id);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev.id, ifRev: E.rev, assign: { c2: "m:" + cy.memberId } }, { ...L.A, ...V2 });
  ok(s.status === 409 && s.error === "card_not_ready" && s.canOverride?.join() === "incomplete" && /Cy Park: no score on holes 10-18/.test(s.message), `admin sees the reason and the available override (${s.message})`);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev.id, ifRev: E.rev, assign: { c2: "m:" + cy.memberId }, override: ["incomplete"] }, { ...L.A, ...V2 });
  ok(s.status === 400 && s.error === "reason_required", "the override needs a reason");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev.id, ifRev: E.rev, assign: { c2: "m:" + cy.memberId }, override: ["incomplete"], reason: "Left after 9 (injury)" }, { ...L.A, ...V2 });
  E = await evOf(L, ev.id);
  const ro = lastAudit(E, "readiness.override");
  ok(s.ok && s.incomplete.includes("Cy Park") && E.results[cy.memberId]?.complete === false && ro?.reason === "Left after 9 (injury)" && /Cy Park: no score on holes 10-18/.test(ro.detail), "with a reason the unfinished card is filed (incomplete, unranked) and the override + reason are in the week's history");
  ok((await st(L)).computed[sid].boards[ev.id].flatMap((f) => f.rows).find((r) => r.memberId === cy.memberId)?.counted === false, "…and it isn't ranked");

  // ---- 4. another phone's unsynced scores ----
  const L4 = await league("Two phones");
  const sid4 = (await adm(L4, "season.save", { season: season() })).seasons[0].id;
  const ev4 = (await adm(L4, "event.save", { event: { seasonId: sid4, date: today, holes: 18 } })).events[0];
  const amyA = await creatorH("Amy Day"), benA = await creatorH("Ben Ross"); // P10-A2: self-service joining needs a verified GS2 account; each golfer signs up, and (P10-D) acts with token + account.
  const amy = await post(`/api/league/${L4.code}/join`, { name: "Amy Day" }, amyA), ben = await post(`/api/league/${L4.code}/join`, { name: "Ben Ross" }, benA);
  const AMY = { "x-league-token": amy.memberToken, ...amyA }, BEN = { "x-league-token": ben.memberToken, ...benA };
  const R4 = await makeRound([{ id: "m1", name: "Amy Day" }, { id: "n1", name: "Ben Ross" }], [["m1", flat(4)], ["n1", flat(5)]]);
  const benPhone = await phone(R4.code, "n1", R4.sk.n1);
  benPhone.send({ type: "syncReport", dev: "dev-ben", pend: { n1: 2, ghost: 9 } });
  const v1 = await until(() => verify(R4.code), (v) => (v.devicePending || []).length > 0);
  ok(v1 && v1.devicePending.length === 1 && v1.devicePending[0].playerId === "n1" && v1.devicePending[0].count === 2, "Ben's phone reports 2 unsynced scores for Ben (a player not in the round is dropped)");
  s = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: ev4.id, asPlayerId: "m1", playerKey: R4.sk.m1, roundToken: R4.host, dev: "dev-amy" }, AMY);
  let E4 = await evOf(L4, ev4.id);
  const nbn = (s.notReady || []).find((g) => g.name === "Ben Ross");
  ok(s.ok && s.recorded.includes("Amy Day") && nbn?.reason === "device_pending" && /Ben Ross: 2 scores on another phone haven't reached the round yet/.test(nbn.message) && !E4.pending[ben.memberId], `Amy's phone has nothing pending, but Ben's phone does: Amy filed, Ben refused (${nbn?.message})`);
  s = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: ev4.id, asPlayerId: "n1", playerKey: R4.sk.n1, dev: "dev-amy" }, BEN);
  ok(s.ok && !s.recorded.includes("Ben Ross") && s.notReady?.[0]?.reason === "device_pending" && !(await evOf(L4, ev4.id)).results[ben.memberId], "Ben submitting from ANOTHER phone: his card is refused while his phone holds unsynced scores");
  s = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: ev4.id, asPlayerId: "n1", playerKey: R4.sk.n1, dev: "dev-ben" }, BEN);
  ok(s.ok && s.recorded.includes("Ben Ross"), "the reporting phone itself submitting is excluded (the app checks its own outbox there)");
  await adm(L4, "result.remove", { eventId: ev4.id, memberId: ben.memberId, reason: "Re-file test" });
  const spy = await phone(R4.code, "", "");
  spy.send({ type: "syncReport", dev: "dev-spy", pend: { m1: 5 } });
  benPhone.send({ type: "syncReport", dev: "dev-ben2", pend: {} }); // clearing a device that never reported: no-op
  await until(() => verify(R4.code), () => true); await sleep(50);
  ok(!(await verify(R4.code)).devicePending.some((d) => d.playerId === "m1"), "a socket that never identified can't report (no griefing from a spectator link)");
  benPhone.send({ type: "syncReport", dev: "dev-ben", pend: {} });
  ok(await until(() => verify(R4.code), (v) => !(v.devicePending || []).length), "an empty report from Ben's phone clears it once its scores sync");
  s = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: ev4.id, asPlayerId: "m1", playerKey: R4.sk.m1, roundToken: R4.host, dev: "dev-amy" }, AMY);
  ok(s.ok && !(s.notReady || []).length && s.pending.includes("Ben Ross"), "with nothing reported, Ben's card is filed again (as a suggestion from Amy's submission)");
  // admin over a stale report (the phone died): override "unsynced" with a reason
  await adm(L4, "result.reject", { eventId: ev4.id, memberId: ben.memberId });
  benPhone.send({ type: "syncReport", dev: "dev-ben", pend: { n1: 1 } });
  await until(() => verify(R4.code), (v) => (v.devicePending || []).length > 0);
  E4 = await evOf(L4, ev4.id);
  s = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: ev4.id, ifRev: E4.rev, assign: { n1: "m:" + ben.memberId } }, { ...L4.A, ...V2 });
  ok(s.status === 409 && s.canOverride?.join() === "unsynced", "admin: refused with the 'unsynced' override available");
  s = await post(`/api/league/${L4.code}/submit`, { roundCode: R4.code, eventId: ev4.id, ifRev: E4.rev, assign: { n1: "m:" + ben.memberId }, override: ["unsynced"], reason: "Ben's phone was lost; card checked" }, { ...L4.A, ...V2 });
  E4 = await evOf(L4, ev4.id);
  ok(s.ok && E4.results[ben.memberId]?.complete && lastAudit(E4, "readiness.override")?.reason === "Ben's phone was lost; card checked", "with a reason the admin files over the stale report; audited");
  // Public route never exposes /league-verify.
  const pub = await (await mf.dispatchFetch(`${base}/api/round/${R4.code}/league-verify`, { method: "POST", body: "{}" })).text();
  ok(!pub.includes("devicePending"), "device reports are internal (no public route reaches /league-verify)");

  // ---- 5. cross-device conflicts: every golfer named, never overridable ----
  const R5 = await makeRound([{ id: "p5", name: "Amy Day" }, { id: "q5", name: "Ben Ross" }], [["p5", flat(4)], ["q5", flat(4)]]);
  const dev2 = await phone(R5.code, "", "");
  const waitOp = async (opId) => until(async () => dev2.msgs, (m) => m.some((x) => x.opId === opId && (x.type === "opAck" || x.type === "opConflict")));
  dev2.send({ type: "op", op: { opId: "c-1", kind: "score", playerId: "p5", hole: 3, value: 6, scorer: "dev2", seq: 0, basis: 0 } }); await waitOp("c-1");
  dev2.send({ type: "op", op: { opId: "c-2", kind: "score", playerId: "q5", hole: 11, value: 7, scorer: "dev2", seq: 1, basis: 0 } }); await waitOp("c-2");
  const L5 = await league("Conflicts"); const sid5 = (await adm(L5, "season.save", { season: season() })).seasons[0].id;
  const ev5 = (await adm(L5, "event.save", { event: { seasonId: sid5, date: today, holes: 18 } })).events[0];
  await post(`/api/league/${L5.code}/join`, { name: "Amy Day" }, await creatorH("Amy Day")); await post(`/api/league/${L5.code}/join`, { name: "Ben Ross" }, await creatorH("Ben Ross"));
  s = await post(`/api/league/${L5.code}/submit`, { roundCode: R5.code, eventId: ev5.id, override: ["incomplete", "unsynced"], reason: "try to force it" }, L5.A);
  ok(s.status === 409 && s.error === "score_conflict" && /Amy Day, hole 3/.test(s.message) && /Ben Ross, hole 11/.test(s.message), `conflicts name every golfer and hole and can't be overridden (${s.message})`);
  try { dev2.ws.close(); } catch {}

  // ---- 6. finalized week + idempotent replay of a partial filing ----
  const R6 = await makeRound([{ id: "a6", name: "Ann Fox" }, { id: "b6", name: "Bo Lee" }], [["a6", flat(3)], ["b6", upTo(17, 3)]]);
  const evW = (await adm(L, "event.save", { event: { seasonId: sid, date: today, holes: 18, name: "Second card" } })).events.find((e) => e.name === "Second card");
  const body = { roundCode: R6.code, eventId: evW.id, asPlayerId: "a6", playerKey: R6.sk.a6, roundToken: R6.host, idem: "wslg-idem-1" };
  const s1 = await post(`/api/league/${L.code}/submit`, body, ann.H), s2 = await post(`/api/league/${L.code}/submit`, body, ann.H);
  ok(s1.ok && s2.replayed && JSON.stringify(s1.notReady) === JSON.stringify(s2.notReady) && s1.notReady[0].name === "Bo Lee", "a retried partial filing replays the same answer (never double-files)");
  await adm(L, "event.finalize", { eventId: evW.id });
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R6.code, eventId: evW.id, override: ["incomplete"], reason: "late" , assign: { b6: "m:" + bo.memberId } }, L.A);
  ok(s.status === 409 && s.error === "finalized", "a finalized week refuses filing before readiness is even considered");

  // ---- 7. concurrency + mandatory revisions around filing ----
  const evC = (await adm(L, "event.save", { event: { seasonId: sid, date: today, holes: 18, name: "Race week" } })).events.find((e) => e.name === "Race week");
  const R7 = await makeRound([{ id: "a7", name: "Ann Fox" }, { id: "b7", name: "Bo Lee" }], [["a7", flat(4)], ["b7", flat(5)]]);
  // Ann and Bo both file the same round at once from their own phones, while the commissioner finalizes the week.
  const [fa, fb, fz] = await Promise.all([
    post(`/api/league/${L.code}/submit`, { roundCode: R7.code, eventId: evC.id, asPlayerId: "a7", playerKey: R7.sk.a7, roundToken: R7.host }, ann.H),
    post(`/api/league/${L.code}/submit`, { roundCode: R7.code, eventId: evC.id, asPlayerId: "b7", playerKey: R7.sk.b7 }, bo.H),
    adm(L, "event.finalize", { eventId: evC.id }),
  ]);
  let EC = await evOf(L, evC.id);
  const filedAfterFinal = (EC.audit || []).filter((x) => /^result\./.test(x.op) && x.at > (EC.finalizedAt || Infinity));
  // Either the finalize wins (then every racing submission is refused 'finalized' and nothing is filed after it), or a
  // submission lands first and leaves a card awaiting confirmation, so the finalize is refused ('pending') and the week
  // stays open. Never a finalized week that took a card afterwards.
  const finalWon = fz.ok && !!EC.finalizedAt, finalRefused = !fz.ok && fz.code === "pending" && !EC.finalizedAt;
  ok((finalWon || finalRefused) && !filedAfterFinal.length && [fa, fb].every((x) => x.ok || x.error === "finalized"), `submissions racing a finalize: ${finalWon ? "finalize first" : "cards first, finalize refused (pending)"}; nothing filed after a finalize (${[fa, fb].map((x) => x.ok ? "filed" : x.error).join(", ")})`);
  const recs = (EC.audit || []).filter((x) => x.op === "result.record");
  ok(new Set(recs.map((x) => x.memberId)).size === recs.length && Object.values(EC.results).every((r) => r.roundCode === R7.code), "concurrent filings never record a member twice");
  if (EC.finalizedAt) await adm(L, "event.reopen", { eventId: evC.id, reason: "Race test reopen" });
  EC = await evOf(L, evC.id);
  // Two commissioners file at the same revision: exactly one applies, the other is told the week changed.
  const R8 = await makeRound([{ id: "c8", name: "Cy Park" }], [["c8", flat(4)]]);
  const both = await Promise.all([0, 1].map(() => post(`/api/league/${L.code}/submit`, { roundCode: R8.code, eventId: evC.id, ifRev: EC.rev, assign: { c8: "m:" + cy.memberId } }, { ...L.A, ...V2 })));
  ok(both.filter((x) => x.ok).length === 1 && both.filter((x) => x.error === "stale").length === 1, `two commissioners at one revision: one files, one gets 'stale' (${both.map((x) => x.ok ? "ok" : x.error).join(", ")})`);
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: R8.code, eventId: evC.id, assign: { c8: "m:" + cy.memberId } }, { ...L.A, ...V2 })).error === "rev_required", "the current commissioner client must send the week revision");

  for (const r of [R1, R2, R4, R5, R6, R7, R8]) try { r.ws.close(); } catch {}
  try { benPhone.ws.close(); spy.ws.close(); } catch {}
}
try { await run(); } catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await mf.dispose();
console.log(`WS-LG league readiness: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
