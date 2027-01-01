// Integrity 3 (leagues) — the commissioner/player journeys end to end on the real worker bundle (miniflare; real League
// + GolfRound DOs over the real socket protocol), and ADMIN RECOVERY that can never bypass integrity silently:
//   journeys: guest participation (no account), host-entered golfers (no key on their phone -> commissioner
//   association), same-name unrelated golfers, substitutes, historical membership, finalized weeks, mandatory
//   revisions + concurrent official mutations.
//   recovery: removing / replacing / re-scoring a recorded card, filing an ineligible card anyway, clearing a
//   substitute who has a card, deleting a week or season that holds cards, detaching a verified account — each is
//   refused without a reason and, with one, audited WITH that reason (deleted weeks are kept in the league history).
// Score-conflict refusal is covered by worker/integrity2_league_test.mjs §2 (real op protocol).
// Run: node worker/integrity3_league_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const today = new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

// A round created on ONE device (it holds the host token and every per-player key it minted). Waits for the round's
// authoritative state to hold every score before returning (no timing assumptions).
async function makeRound(players, rows) {
  const r = await post("/api/round", { name: "League night", noClubAssist: true, courseName: "Wanaki GC", players: [], course: course18, formats: { net: true }, handicapMode: "perHole" });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const sk = {}; ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "session") sk[d.pid] = d.sk; } catch {} });
  for (const p of players) ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 0 }));
  const until = async (pred) => { for (let i = 0; i < 300; i++) { const s = await get(`/api/round/${r.code}`); if (pred(s)) return s; await sleep(20); } return null; };
  await until((s) => players.every((p) => (s.players || []).some((x) => x.id === p.id)) && players.every((p) => sk[p.id]));
  for (const [pid, arr] of rows) arr.forEach((v, i) => { if (v != null) ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); });
  const want = rows.reduce((n, [, arr]) => n + arr.filter((v) => v != null).length, 0);
  await until((s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c).length, 0) >= want);
  try { ws.close(); } catch {}
  return { code: r.code, host: r.adminToken, sk };
}
const V2 = { "x-league-client": "2" };
async function league(name) { const CH = await creatorH(); const c = await post("/api/league/create", { name, tz: "UTC" }, CH); return { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH } }; } // P10-A: the signed-in creator is the commissioner account (the shared secret alone no longer administers it)
const adm = (L, op, body = {}, h = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, { ...L.A, ...h });
const st = (L, h = L.A) => get(`/api/league/${L.code}/state`, h);
const season = (over = {}) => ({ name: "S", start: addDays(today, -40), end: addDays(today, 40), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true, ...over });
const evOf = async (L, id) => (await st(L)).events.find((e) => e.id === id);
const lastAudit = (E, op) => [...(E.audit || [])].reverse().find((a) => a.op === op);

async function run() {
  console.log("Integrity 3 — league journeys + audited admin recovery");
  const acctBo = await post("/api/account/signup", { username: "i3_bo", password: "secret123", name: "Bo Lee" });
  const AUTH = (a) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
  const L = await league("Integrity Three");
  const sid = (await adm(L, "season.save", { season: season() })).seasons[0].id;
  const ev = (await adm(L, "event.save", { event: { seasonId: sid, date: today, holes: 18 } })).events[0];
  const join = async (name, h = {}) => { const j = await post(`/api/league/${L.code}/join`, { name }, h); return { ...j, H: { "x-league-token": j.memberToken, ...h } }; }; // P10-D: a signed-in member acts signed in (as the app does)
  // P10-A2: self-service joining now needs a GS2 account, so the guest golfers here are PRE-P10 legacy guest members
  // (joined before the rule; they keep their spots and tokens), seeded through the League DO exactly as they were stored.
  const LDO = await mf.getDurableObjectNamespace("LEAGUE");
  const legacyGuest = async (name) => { const j = await J(await LDO.get(LDO.idFromName(L.code)).fetch("https://do/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, accountId: null }) })); return { ...j, H: { "x-league-token": j.memberToken } }; };
  ok((await join("Walk Up")).status === 401, "P10-A2: a signed-out golfer can no longer self-join (401 account-required)");
  const ann = await legacyGuest("Ann Fox"), bo = await join("Bo Lee", AUTH(acctBo)), cy = await legacyGuest("Cy Park"), dee = await legacyGuest("Dee Moss");
  const S0 = await st(L);
  ok(!S0.members.find((m) => m.id === ann.memberId).accountId && S0.members.find((m) => m.id === bo.memberId).linked !== undefined, "guest member (no GS2 account) and account member on one roster");

  // ---- guest participation + host-entered golfers ----
  const R1 = await makeRound([{ id: "a1", name: "Ann Fox" }, { id: "b1", name: "Bo Lee" }, { id: "x1", name: "Walk On" }], [["a1", flat(4)], ["b1", flat(5)], ["x1", flat(6)]]);
  let s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, eventId: ev.id, asPlayerId: "a1", playerKey: R1.sk.a1, roundToken: R1.host }, ann.H);
  let E = await evOf(L, ev.id);
  ok(s.ok && s.recorded.includes("Ann Fox") && E.results[ann.memberId].assoc.method === "player-key", "guest (no account) files her own card with her device's round key -> official");
  ok(s.pending.includes("Bo Lee") && !E.results[bo.memberId] && E.pending[bo.memberId], "host-entered golfer (Bo typed in by Ann) is only a suggestion: pending, not official");
  ok(s.unmatched?.includes("Walk On") || !Object.values(E.results).some((r) => r.playedBy === "Walk On"), "a non-member in the round is never attached to anyone");
  ok((await post(`/api/league/${L.code}/confirm`, { eventId: ev.id, roundCode: R1.code, playerId: "b1" }, bo.H)).error === "verify_required", "Bo's phone holds no key for that card: he can't claim it himself");
  let r = await adm(L, "result.confirm", { eventId: ev.id, memberId: bo.memberId, ifRev: E.rev }, V2);
  E = await evOf(L, ev.id);
  ok(r.ok && E.results[bo.memberId]?.assoc.method === "admin" && lastAudit(E, "result.confirm")?.memberId === bo.memberId, "commissioner association: the admin confirms Bo's card (method admin, audited)");

  // ---- same-name unrelated golfer ----
  const U = await makeRound([{ id: "u1", name: "Cy Park" }], [["u1", flat(3)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: U.code, eventId: ev.id }, cy.H);
  E = await evOf(L, ev.id);
  ok(s.matched === 0 && !E.results[cy.memberId] && E.pending[cy.memberId]?.reason === "unverified", "same-name card from an unrelated round: never official on the name alone");
  await adm(L, "result.reject", { eventId: ev.id, memberId: cy.memberId, ifRev: E.rev }, V2);

  // ---- substitutes ----
  E = await evOf(L, ev.id);
  ok((await adm(L, "sub.set", { eventId: ev.id, memberId: dee.memberId, name: "Sub Sam", hcp: 12, ifRev: E.rev }, V2)).ok, "substitute set for Dee");
  const RS = await makeRound([{ id: "s1", name: "Sub Sam" }], [["s1", flat(5)]]);
  E = await evOf(L, ev.id);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: RS.code, eventId: ev.id, ifRev: E.rev }, { ...L.A, ...V2 });
  E = await evOf(L, ev.id);
  ok(E.pending[dee.memberId]?.isSub && !E.results[dee.memberId], "the substitute's card waits for the admin");
  await adm(L, "result.confirm", { eventId: ev.id, memberId: dee.memberId, ifRev: E.rev }, V2);
  E = await evOf(L, ev.id);
  const subCard = E.results[dee.memberId];
  ok(subCard?.isSub && subCard.playedBy === "Sub Sam" && subCard.subId && subCard.memberId === dee.memberId, "substitute card keeps the sub's identity, points go to Dee");
  r = await adm(L, "sub.clear", { eventId: ev.id, memberId: dee.memberId, ifRev: E.rev }, V2);
  ok(r.code === "reason_required" && (await evOf(L, ev.id)).results[dee.memberId], "clearing a substitute who has a card needs a reason (card kept)");

  // ---- recovery actions need a reason and are audited with it ----
  E = await evOf(L, ev.id);
  r = await adm(L, "result.remove", { eventId: ev.id, memberId: bo.memberId, ifRev: E.rev }, V2);
  ok(r.code === "reason_required" && (await evOf(L, ev.id)).results[bo.memberId], "removing a recorded card without a reason is refused (card kept)");
  r = await adm(L, "result.remove", { eventId: ev.id, memberId: bo.memberId, ifRev: E.rev, reason: "ok" }, V2);
  ok(r.code === "reason_required", "a token reason (under 3 characters) is not a reason");
  r = await adm(L, "event.relock", { eventId: ev.id, ifRev: E.rev }, V2);
  ok(r.code === "reason_required", "re-scoring recorded cards from today's roster needs a reason");
  r = await adm(L, "event.relock", { eventId: ev.id, ifRev: E.rev, reason: "Indexes revised by the committee" }, V2);
  E = await evOf(L, ev.id);
  ok(r.ok && lastAudit(E, "event.relock")?.reason === "Indexes revised by the committee", "…with one it applies and the reason is in the week's history");
  r = await adm(L, "result.remove", { eventId: ev.id, memberId: bo.memberId, ifRev: E.rev, reason: "Played a different course" }, V2);
  E = await evOf(L, ev.id);
  const rm = lastAudit(E, "result.remove");
  ok(r.ok && !E.results[bo.memberId] && rm?.reason === "Played a different course" && /^removed /.test(rm.detail || ""), "card removed; the audit keeps the reason AND what was removed");
  r = await adm(L, "sub.clear", { eventId: ev.id, memberId: dee.memberId, ifRev: E.rev, reason: "Sub was not eligible" }, V2);
  E = await evOf(L, ev.id);
  ok(r.ok && !E.results[dee.memberId] && lastAudit(E, "sub.clear")?.reason === "Sub was not eligible", "substitute cleared with a reason; audited");

  // replacing a recorded card with another round's card
  const R2 = await makeRound([{ id: "a2", name: "Ann Fox" }], [["a2", flat(3)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev.id, assign: { a2: "m:" + ann.memberId }, replace: [ann.memberId], ifRev: E.rev }, { ...L.A, ...V2 });
  ok(s.error === "reason_required" && (await evOf(L, ev.id)).results[ann.memberId].roundCode === R1.code, "replacing a recorded card without a reason is refused (original kept)");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev.id, assign: { a2: "m:" + ann.memberId }, replace: [ann.memberId], ifRev: E.rev, reason: "Wrong round filed first" }, { ...L.A, ...V2 });
  E = await evOf(L, ev.id);
  ok(s.ok && E.results[ann.memberId].roundCode === R2.code && lastAudit(E, "result.replace")?.reason === "Wrong round filed first", "with a reason the card is replaced; the old card + reason are in the history");

  // filing an ineligible card anyway (date override)
  const evPast = (await adm(L, "event.save", { event: { seasonId: sid, date: addDays(today, -7), holes: 18, name: "Last week" } })).events.find((e) => e.name === "Last week");
  const R3 = await makeRound([{ id: "c3", name: "Cy Park" }], [["c3", flat(4)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: evPast.id, ifRev: evPast.rev, assign: { c3: "m:" + cy.memberId }, override: ["date"] }, { ...L.A, ...V2 });
  ok(s.error === "reason_required" && !(await evOf(L, evPast.id)).results?.[cy.memberId], "an eligibility override without a reason is refused");
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: evPast.id, ifRev: evPast.rev, assign: { c3: "m:" + cy.memberId }, override: ["date"], reason: "Rain make-up round" }, { ...L.A, ...V2 });
  const EP = await evOf(L, evPast.id);
  ok(s.ok && EP.results[cy.memberId]?.elig?.includes("date") && lastAudit(EP, "eligibility.override")?.reason === "Rain make-up round", "with a reason it is filed; the override + reason are audited and the card carries elig:date");
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: evPast.id, override: ["date"], reason: "please" }, cy.H)).error === "date_mismatch", "a member can't override eligibility, reason or not");

  // detaching a verified account
  ok((await adm(L, "member.unlink", { memberId: bo.memberId, account: true })).code === "reason_required", "detaching a member's verified account needs a reason");
  ok((await adm(L, "member.unlink", { memberId: bo.memberId })).ok, "signing out a device (no identity change) needs none");

  // ---- historical membership ----
  ok((await adm(L, "member.remove", { memberId: ann.memberId })).ok, "Ann removed from the roster");
  let S = await st(L);
  const annRow = S.computed[sid].standings.flights.flatMap((f) => f.rows).find((x) => x.memberId === ann.memberId);
  ok(annRow && annRow.total > 0 && S.members.find((m) => m.id === ann.memberId)?.removedAt, "a former member keeps her points in the standings (historical membership)");

  // ---- finalized results ----
  E = await evOf(L, ev.id);
  for (const id of Object.keys(E.pending || {})) { E = await evOf(L, ev.id); await adm(L, "result.reject", { eventId: ev.id, memberId: id, ifRev: E.rev }, V2); }
  E = await evOf(L, ev.id);
  ok((await adm(L, "event.finalize", { eventId: ev.id, ifRev: E.rev }, V2)).ok, "week finalized");
  E = await evOf(L, ev.id);
  ok((await adm(L, "result.remove", { eventId: ev.id, memberId: ann.memberId, ifRev: E.rev, reason: "Admin recovery attempt" }, V2)).code === "finalized", "a final week refuses removal even WITH a reason (reopen first)");
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: ev.id, ifRev: E.rev, reason: "x".repeat(10) }, { ...L.A, ...V2 })).error === "finalized", "…and refuses filing");
  ok((await adm(L, "event.delete", { eventId: ev.id, ifRev: E.rev, reason: "Cleanup" }, V2)).code === "finalized", "…and deletion");
  ok(!(await adm(L, "event.reopen", { eventId: ev.id, ifRev: E.rev }, V2)).ok, "reopen without a reason is refused");
  ok((await adm(L, "event.reopen", { eventId: ev.id, ifRev: E.rev, reason: "Scorecard error found" }, V2)).ok, "reopen with a reason");

  // ---- mandatory revisions + concurrent mutations ----
  E = await evOf(L, ev.id);
  ok((await adm(L, "result.remove", { eventId: ev.id, memberId: ann.memberId, reason: "No revision sent" }, V2)).code === "rev_required", "current client: a recovery action without the week revision is refused");
  const race = await Promise.all([
    adm(L, "result.remove", { eventId: ev.id, memberId: ann.memberId, ifRev: E.rev, reason: "Admin A" }, V2),
    adm(L, "result.remove", { eventId: ev.id, memberId: ann.memberId, ifRev: E.rev, reason: "Admin B" }, V2),
    adm(L, "event.relock", { eventId: ev.id, ifRev: E.rev, reason: "Admin C" }, V2),
  ]);
  ok(race.filter((x) => x.ok).length === 1 && race.filter((x) => x.code === "stale").length === 2, `three admins at one revision: exactly one applies (${race.map((x) => x.ok ? "ok" : x.code).join(",")})`);

  // ---- deleting weeks / seasons that hold cards ----
  E = await evOf(L, evPast.id);
  ok((await adm(L, "event.delete", { eventId: evPast.id }, V2)).code === "rev_required" && await evOf(L, evPast.id), "deleting a week without its revision is refused (week kept)");
  r = await adm(L, "event.delete", { eventId: evPast.id, ifRev: E.rev }, V2); // P15-E: routine deletion asks for no reason
  S = await st(L);
  const del = (S.leagueHistory || []).find((a) => a.op === "event.delete");
  ok(r.ok && !S.events.some((e) => e.id === evPast.id) && !del?.reason && !!del?.by && del.at > 0 && /Last week/.test(del.detail || "") && /Cy Park/.test(del.detail || ""), "it is deleted without typing a reason, and the LEAGUE history records who, when, which week and the cards it held");
  const evEmpty = (await adm(L, "event.save", { event: { seasonId: sid, date: addDays(today, 7), holes: 18, name: "Empty" } })).events.find((e) => e.name === "Empty");
  ok((await adm(L, "event.delete", { eventId: evEmpty.id, ifRev: evEmpty.rev }, V2)).ok, "an empty week deletes without a reason");
  ok(!(await get(`/api/league/${L.code}/state`, bo.H)).leagueHistory, "the league history is admin-only");
  // P15 — a week that had final results keeps its season, reopened or not
  r = await adm(L, "season.delete", { seasonId: sid }, V2); S = await st(L); E = await evOf(L, ev.id);
  ok(r.code === "finalized" && S.seasons.some((x) => x.id === sid) && E && !E.finalizedAt && (await adm(L, "event.delete", { eventId: ev.id, ifRev: E.rev }, V2)).code === "finalized" && await evOf(L, ev.id), "a reopened week that had final results is not deletable, and neither is its season");
  // P15-E — a season that holds cards but never had a final week: no reason typed; recorded with its name, its weeks and the cards
  const sid2 = (await adm(L, "season.save", { season: { name: "Practice season", start: addDays(today, -30), end: addDays(today, 60), format: "net" } })).seasons.find((x) => x.name === "Practice season").id;
  const evCard = (await adm(L, "event.save", { event: { seasonId: sid2, date: today, holes: 18, name: "Held" } })).events.find((e) => e.name === "Held");
  const R4 = await makeRound([{ id: "c4", name: "Cy Park" }], [["c4", flat(4)]]);
  await post(`/api/league/${L.code}/submit`, { roundCode: R4.code, eventId: evCard.id, ifRev: evCard.rev, assign: { c4: "m:" + cy.memberId }, reason: "Fixture card" }, { ...L.A, ...V2 });
  const held = (await st(L)).events.filter((e) => e.seasonId === sid2 && Object.keys(e.results || {}).length).length;
  r = await adm(L, "season.delete", { seasonId: sid2 }); S = await st(L);
  const sd = (S.leagueHistory || []).filter((a) => a.op === "season.delete").pop();
  ok(held > 0 && r.ok && !S.seasons.some((x) => x.id === sid2) && !S.events.some((e) => e.seasonId === sid2) && !!sd?.by && sd.at > 0 && /week\(s\)/.test(sd.detail || "") && /1 card\(s\)/.test(sd.detail || ""), "a season with cards is deleted without a reason, and the league history keeps who, when and what it held: " + (sd?.detail || "").slice(0, 120));
}
try { await run(); } catch (e) { FAIL++; console.log("  FAIL: exception", e?.stack || e); }
await mf.dispose();
console.log(`Integrity 3 leagues: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
