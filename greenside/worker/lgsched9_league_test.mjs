// LGSCHED9 — real backend (miniflare: the real worker bundle, League + GolfRound DOs over the real socket protocol):
//   generated schedules (preview == apply, idempotent, inside the season), regeneration safety (played / locked /
//   past events untouched), rules LOCK at the first card and season-default edits never changing a played week,
//   event-specific game + special multiplier (plain before play, reasoned + audited correction after), makeup and
//   advance play (policy off -> transparent refusal; approval -> commissioner only; withheld from golfers until the
//   event opens; real play date kept), unambiguous assignment, no double credit, no cherry-picking, cancelled events,
//   per-golfer exceptions, offline retry (idempotent replay), older-client compatibility (season.save without the new
//   fields keeps them).
// Run: node worker/lgsched9_league_test.mjs (after building worker_bundle.mjs)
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
const course18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 380, si: i + 1 }));
const flat = (n) => Array(18).fill(n);
const today = new Date().toISOString().slice(0, 10); // league tz = UTC
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const monday = (d) => addDays(d, -((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));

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
const CH = await creatorH(); // P10-A: the signed-in creator is the commissioner account
const c = await post("/api/league/create", { name: "Wanaki Tuesday", tz: "UTC" }, CH);
const L = { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH } };
const adm = (op, body = {}, h = V2) => post(`/api/league/${L.code}/admin`, { op, ...body }, { ...L.A, ...h });
const st = (h = L.A) => get(`/api/league/${L.code}/state`, h);
const evOf = async (id, h = L.A) => (await st(h)).events.find((e) => e.id === id);
const sStart = addDays(monday(today), -14), sEnd = addDays(monday(today), 6 + 7 * 5); // 2 past weeks, this week, 5 future weeks
const seasonBody = { name: "Summer", start: sStart, end: sEnd, format: "net", points: [10, 8, 6], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true };
const sched = { frequency: "weekly", playMode: "window", weekday: 2, partial: "include", holes: 18 };

async function run() {
  console.log("LGSCHED9 — scheduling, event rules, makeup / advance play (real League + GolfRound DOs)");
  const sid = (await adm("season.save", { season: { ...seasonBody, schedule: sched, play: { makeup: false, advance: false } } })).seasons[0].id;
  // ---- 1. preview == apply; inside the season; idempotent ----
  const pv = await adm("schedule.preview", { seasonId: sid, schedule: sched });
  ok(pv.ok && pv.summary.create === 8 && pv.slots.every((s) => s.windowStart >= sStart && s.windowEnd <= sEnd), `preview: 8 weekly events inside the season (got ${pv.summary?.create})`);
  ok((await st()).events.length === 0, "preview changes nothing");
  let ap = await adm("schedule.apply", { seasonId: sid, schedule: sched });
  const evs0 = ap.events.filter((e) => e.seasonId === sid);
  ok(ap.ok && ap.schedule.create === 8 && evs0.length === 8 && evs0.every((e) => e.seriesKey && e.playMode === "window" && e.windowStart <= e.windowEnd), "apply creates exactly the previewed events");
  ok(evs0.every((e) => new Date(e.windowStart + "T12:00:00Z").getUTCDay() === 1 && Date.parse(e.windowEnd) - Date.parse(e.windowStart) === 6 * 86400000), "each event is one Monday–Sunday week");
  ok(ap.seasons[0].schedule?.frequency === "weekly", "the season keeps its schedule");
  ap = await adm("schedule.apply", { seasonId: sid, schedule: sched });
  ok(ap.schedule.create === 0 && ap.schedule.update === 0 && ap.schedule.remove === 0 && ap.events.length === 8, "re-applying the same schedule is a no-op");
  ok(((await st()).leagueHistory || []).some((a) => a.op === "schedule.apply"), "schedule changes are in the league history");
  const byWeek = (d) => evs0.find((e) => e.windowStart <= d && d <= e.windowEnd);
  const thisWk = byWeek(today), nextWk = byWeek(addDays(today, 7)), lastWk = byWeek(addDays(today, -7)), wk4 = byWeek(addDays(today, 21));

  const join = async (name) => { const a = await creatorH(name); const j = await post(`/api/league/${L.code}/join`, { name }, a); return { ...j, H: { "x-league-token": j.memberToken, ...a } }; }; // P10-A2: self-service joining needs a verified GS2 account; each golfer signs up, and (P10-D) acts with token + account.
  const ann = await join("Ann Fox"), bo = await join("Bo Lee"), cy = await join("Cy Park");
  // ---- 2. a round played today goes to THIS week without naming it; rules lock with the first card ----
  const R1 = await makeRound([{ id: "a1", name: "Ann Fox" }, { id: "b1", name: "Bo Lee" }], [["a1", flat(4)], ["b1", flat(5)]]);
  let s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, localDate: today, asPlayerId: "a1", playerKey: R1.sk.a1, idem: "k-ann-1" }, ann.H);
  let E = await evOf(thisWk.id);
  ok(s.ok && s.eventId === thisWk.id && s.timing === "ontime" && E.results[ann.memberId]?.playedOn === today, "a round played today is assigned to this week's event (window), on time, real play date kept");
  ok(E.rulesLock?.rules?.format === "net" && E.audit.some((a) => a.op === "result.record"), "the event's rules locked with its first card");
  const replay = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, localDate: today, asPlayerId: "a1", playerKey: R1.sk.a1, idem: "k-ann-1" }, ann.H);
  ok(replay.replayed === true && Object.keys((await evOf(thisWk.id)).results).length === 1, "offline retry with the same idempotency key replays; nothing is filed twice");
  // ---- 3. editing the season defaults never changes the played week ----
  const sv = await adm("season.save", { season: { ...seasonBody, id: sid, format: "stableford", points: [20, 15, 10] } });
  const bThis = sv.computed[sid].boards[thisWk.id][0].rows.find((r) => r.memberId === ann.memberId);
  ok(sv.ok && bThis.points === 10 && /^[E+-]/.test(bThis.display), `played week still scored net with 10-8-6 (got ${bThis.display}, ${bThis.points})`);
  ok(sv.seasons[0].schedule?.frequency === "weekly" && sv.seasons[0].play && sv.seasons[0].play.makeup === false, "an older client's season.save (no schedule/play fields) keeps them");
  await adm("season.save", { season: { ...seasonBody, id: sid } }); // back to net defaults for the rest
  // ---- 4. regeneration never touches played / past events ----
  const before = await st();
  const bi = await adm("schedule.apply", { seasonId: sid, schedule: { ...sched, frequency: "biweekly", anchor: today } });
  const after = bi.events.filter((e) => e.seasonId === sid);
  ok(after.find((e) => e.id === thisWk.id)?.results?.[ann.memberId] && after.find((e) => e.id === thisWk.id).windowStart === thisWk.windowStart, "the played week is untouched (same id, window and card)");
  ok(after.some((e) => e.id === lastWk.id) && after.some((e) => e.id === evs0[0].id), "past weeks are kept");
  ok(bi.schedule.keep >= 3 && !after.some((e) => e.id !== thisWk.id && e.windowStart <= thisWk.windowEnd && e.windowEnd >= thisWk.windowStart && e.seasonId === sid), "no second event is created over the played week");
  ok(bi.plan.keep.find((k) => k.id === thisWk.id)?.why === "has_cards", "the commissioner is told why it was kept");
  // back to weekly for the rest of the journey
  ap = await adm("schedule.apply", { seasonId: sid, schedule: sched });
  const evs = ap.events.filter((e) => e.seasonId === sid);
  ok(evs.length === 8 && evs.filter((e) => e.windowStart > today).length === before.events.filter((e) => e.windowStart > today).length, "switching back restores one event per week");
  const nxt = evs.find((e) => e.windowStart <= addDays(today, 7) && addDays(today, 7) <= e.windowEnd), prv = evs.find((e) => e.windowStart <= addDays(today, -7) && addDays(today, -7) <= e.windowEnd);
  const w4 = evs.find((e) => e.windowStart <= addDays(today, 21) && addDays(today, 21) <= e.windowEnd);
  void nextWk; void lastWk; void wk4;
  // ---- 5. advance play: off -> transparent refusal; on with approval -> commissioner approves; withheld until open ----
  const R2 = await makeRound([{ id: "b2", name: "Bo Lee" }], [["b2", flat(4)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: nxt.id, asPlayerId: "b2", playerKey: R2.sk.b2 }, bo.H);
  ok(s.status === 409 && s.error === "date_mismatch" && /doesn't allow playing ahead/.test(s.message), "advance play off: refused with the reason");
  await adm("season.save", { season: { ...seasonBody, id: sid, play: { makeup: false, advance: true, approval: true, maxAdvanceDays: 10, withholdAdvance: true } } });
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: nxt.id, asPlayerId: "b2", playerKey: R2.sk.b2 }, bo.H);
  E = await evOf(nxt.id);
  ok(s.ok && s.timing === "advance" && E.pending[bo.memberId]?.reason === "offdate" && !E.results[bo.memberId], "advance card with approval required waits for the commissioner (never official on its own)");
  ok(E.rulesLock && E.pending[bo.memberId].playedOn === today, "advance play locks the event's rules; the real play date is kept");
  const self = await post(`/api/league/${L.code}/confirm`, { eventId: nxt.id, accept: true, ifRev: E.rev }, bo.H);
  ok(self.status === 403 && self.error === "admin_only", "the golfer can't approve their own off-date card");
  const asAnn = await st(ann.H); const evAnn = asAnn.events.find((e) => e.id === nxt.id);
  ok(evAnn.withheld === 1 && !Object.keys(evAnn.results).length && !Object.keys(evAnn.pending || {}).length, "other golfers don't see advance results before the event opens");
  const asBo = (await st(bo.H)).events.find((e) => e.id === nxt.id);
  ok(asBo.mineWithheld?.timing === "advance" && asBo.mineWithheld.pending === true, "the golfer sees their own advance card is filed and awaiting approval");
  let r = await adm("result.confirm", { eventId: nxt.id, memberId: bo.memberId, ifRev: E.rev });
  E = await evOf(nxt.id);
  ok(r.ok && E.results[bo.memberId]?.timing === "advance" && E.results[bo.memberId].assoc?.method === "admin", "the commissioner approves: official, still marked advance");
  ok(!(await st(cy.H)).computed[sid].standings.flights.some((f) => f.rows.some((x) => x.memberId === bo.memberId && x.perEvent.some((p) => p.eventId === nxt.id))), "standings shown to golfers exclude the not-yet-open event");
  // ---- 6. no double credit, no cherry-picking ----
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, eventId: nxt.id, asPlayerId: "a1", playerKey: R1.sk.a1 }, ann.H);
  ok(s.status === 409 && s.error === "double_credit", "the round already counting for this week can't count for next week too");
  const R3 = await makeRound([{ id: "a3", name: "Ann Fox" }], [["a3", flat(3)]]); // a better round, same week
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, localDate: today, asPlayerId: "a3", playerKey: R3.sk.a3 }, ann.H);
  E = await evOf(thisWk.id);
  ok(s.kept?.includes("Ann Fox") && E.results[ann.memberId].roundCode === R1.code, "no cherry-picking: a second, better round in the same week doesn't replace the first");
  // ---- 7. makeup ----
  const R4 = await makeRound([{ id: "c4", name: "Cy Park" }], [["c4", flat(5)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R4.code, eventId: prv.id, asPlayerId: "c4", playerKey: R4.sk.c4 }, cy.H);
  ok(s.error === "date_mismatch" && /doesn't allow makeup/.test(s.message), "makeup off: refused with the reason");
  await adm("season.save", { season: { ...seasonBody, id: sid, play: { makeup: true, makeupDays: 14, advance: true, approval: false, maxAdvanceDays: 10, withholdAdvance: true } } });
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R4.code, eventId: prv.id, asPlayerId: "c4", playerKey: R4.sk.c4 }, cy.H);
  E = await evOf(prv.id);
  ok(s.ok && s.timing === "makeup" && E.results[cy.memberId]?.timing === "makeup" && E.results[cy.memberId].playedOn === today, "makeup on, no approval: counts for last week, marked makeup with today's real date");
  const noName = await post(`/api/league/${L.code}/submit`, { roundCode: R4.code, localDate: addDays(today, -40) }, cy.H);
  ok(noName.status === 404 && noName.error === "no_event", "a date that no event is open on is never assigned implicitly");
  // ---- 8. per-golfer exception ----
  await adm("season.save", { season: { ...seasonBody, id: sid, play: { makeup: false, advance: false } } });
  const R5 = await makeRound([{ id: "c5", name: "Cy Park" }], [["c5", flat(4)]]);
  E = await evOf(w4.id);
  ok((await post(`/api/league/${L.code}/submit`, { roundCode: R5.code, eventId: w4.id, asPlayerId: "c5", playerKey: R5.sk.c5 }, cy.H)).error === "date_mismatch", "without an exception Cy can't play three weeks ahead");
  ok((await adm("play.exception", { eventId: w4.id, memberId: cy.memberId, from: today, to: today, ifRev: E.rev })).code === "reason_required", "an exception needs a reason");
  r = await adm("play.exception", { eventId: w4.id, memberId: cy.memberId, from: today, to: today, reason: "Away that week", ifRev: E.rev });
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R5.code, eventId: w4.id, asPlayerId: "c5", playerKey: R5.sk.c5 }, cy.H);
  E = await evOf(w4.id);
  ok(r.ok && s.ok && E.results[cy.memberId]?.timing === "advance" && E.audit.some((a) => a.op === "play.exception" && a.reason === "Away that week"), "the commissioner's audited exception lets exactly that golfer play ahead");
  // ---- 9. event-specific rules: plain before play, reasoned correction after; cancel ----
  const fut = evs.filter((e) => e.windowStart > addDays(today, 7) && e.id !== w4.id);
  const f1 = fut[0], f2 = fut[1];
  ok((await adm("event.rules", { eventId: f1.id, gameId: "nonesuch", ifRev: f1.rev })).code === "game_unavailable", "a game without an engine is refused");
  ok((await adm("event.rules", { eventId: f1.id, special: { label: "Major", multiplier: 9 }, ifRev: f1.rev })).status === 400, "a multiplier above 5 is refused");
  r = await adm("event.rules", { eventId: f1.id, gameId: "stableford", special: { label: "Club Major", multiplier: 2 }, ifRev: f1.rev });
  E = await evOf(f1.id);
  ok(r.ok && E.gameId === "stableford" && E.special?.multiplier === 2 && E.edited && E.audit.some((a) => a.op === "event.rules"), "before play: per-event game + x2 special event saved");
  E = await evOf(thisWk.id);
  ok((await adm("event.rules", { eventId: thisWk.id, gameId: "gross", ifRev: E.rev })).code === "reason_required", "a played event's locked rules change only with a reason");
  r = await adm("event.rules", { eventId: thisWk.id, gameId: "gross", reason: "Committee: gross week announced", ifRev: E.rev });
  E = await evOf(thisWk.id);
  ok(r.ok && E.rulesLock.rules.format === "gross" && E.audit.some((a) => a.op === "rules.correct" && /net/.test(a.detail) && /gross/.test(a.detail)), "audited correction re-scores the locked event (rules.correct with before/after)");
  ok(r.computed[sid].boards[thisWk.id][0].rows[0].display === "+0" || /^[E+]/.test(r.computed[sid].boards[thisWk.id][0].rows[0].display), "live board uses the corrected locked rules");
  r = await adm("event.cancel", { eventId: f2.id, cancel: true, reason: "Course closed", ifRev: f2.rev });
  E = await evOf(f2.id);
  ok(r.ok && E.status === "cancelled" && E.cancelReason === "Course closed", "an empty future event can be cancelled (reason kept)");
  E = await evOf(thisWk.id);
  ok((await adm("event.cancel", { eventId: thisWk.id, cancel: true, reason: "x", ifRev: E.rev })).code === "has_results", "an event holding cards can't be cancelled");
  ap = await adm("schedule.apply", { seasonId: sid, schedule: sched });
  ok(ap.events.find((e) => e.id === f1.id)?.gameId === "stableford" && ap.events.find((e) => e.id === f2.id)?.status === "cancelled", "regeneration keeps hand-edited and cancelled events");
  // ---- 10. event window edits ----
  E = await evOf(thisWk.id);
  const we = await adm("event.save", { event: { id: thisWk.id, seasonId: sid, date: E.date, holes: 18, windowStart: E.windowStart, windowEnd: addDays(E.windowEnd, -2), playMode: "window" }, ifRev: E.rev });
  ok(we.status === 409 && /already has cards/.test(we.error), "a played event's window can't be changed under its cards");
  const out = await adm("event.save", { event: { id: f1.id, seasonId: sid, date: f1.date, holes: 18, windowStart: f1.windowStart, windowEnd: addDays(sEnd, 3), playMode: "window" }, ifRev: (await evOf(f1.id)).rev });
  ok(out.status === 400 && /within the season/.test(out.error), "a window can't extend outside the season");
  // ---- 11. finalize keeps the event's own rules ----
  E = await evOf(thisWk.id);
  if (Object.keys(E.pending || {}).length) { await adm("result.confirm", { eventId: thisWk.id, all: true, ifRev: E.rev }); E = await evOf(thisWk.id); }
  r = await adm("event.finalize", { eventId: thisWk.id, ifRev: E.rev });
  E = await evOf(thisWk.id);
  ok(r.ok && E.final?.rules?.format === "gross", "finalizing freezes the event's locked rules (not the season defaults)");
}

try { await run(); } catch (e) { FAIL++; console.log("  FAIL: threw", e?.stack || e); }
await mf.dispose();
console.log(`LGSCHED9 league scheduling (DO): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
