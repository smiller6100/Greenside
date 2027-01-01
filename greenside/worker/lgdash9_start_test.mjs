// LGDASH9 — the league dashboard rules and the direct "Start My Round" journey, against the real worker bundle
// (miniflare; real League + GolfRound + UserProfile DOs, real socket protocol). No TEST_MODE seams are used.
//   1 pure: playWindow (league zone), courseRows (never invents a par; fills a missing SI), startBlock order and copy,
//     cardStatus, dashModel (current / next event, my position, nearby standings)
//   2 start: the week's course, White tees, 18 holes, format and the golfer's roster name become an ordinary round;
//     the golfer's seat key and the round's host token come back only to that golfer; the round says it's a league round
//   3 duplicates: a second tap resumes (same round); two phones at once create ONE round; the partner's own Start
//     resumes the group round in their own seat (no host token)
//   4 play + file: the seat key verifies on the socket; each golfer's own card files official (player-key); a
//     partner's card filed by the starter waits for them; a rejected card reads "rejected" in the golfer's view
//   5 refusals with recovery: not a member (commissioner), before / after the date, final, no course, holes
//     mismatch, missing par, substitute, account mismatch; release (not after filing) and start again
//   6 isolation: the public /api/round can't forge a league association or pre-mint seat keys; /state never
//     carries seat keys or host tokens; another member can't see my keys
// Run: node worker/lgdash9_start_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { build } from "esbuild";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = async (f) => { const b = await build({ entryPoints: [process.cwd() + f], bundle: true, format: "esm", write: false, platform: "neutral" }); return import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].text).toString("base64")); };

const TZ = "America/Toronto";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const WANAKI = { id: null, name: "Wanaki Golf Course", where: "Montreal, QC", teeName: "White", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => ((i * 7) % 18) + 1), yards: PARS.map((p) => p * 95), rating: 70.1, slope: 124 };

// ---- 1. pure ----
const D = await load("/src/lib/leagueDash.ts");
{
  const now = Date.parse(today + "T16:00:00Z");
  ok(D.playWindow({ date: today }, TZ, now).state === "open", "pure: the event date in the league zone is open");
  ok(D.playWindow({ date: addDays(today, 1) }, TZ, now).state === "before" && D.playWindow({ date: addDays(today, -1) }, TZ, now).state === "after", "pure: before / after");
  ok(D.playWindow({ date: today, finalizedAt: 1 }, TZ, now).state === "final", "pure: a final week is final");
  // 23:30 in Toronto is already tomorrow in UTC: the league's own zone decides
  const late = Date.parse(today + "T23:30:00-05:00");
  ok(D.playWindow({ date: today }, TZ, late).state === "open", "pure: late evening in the league's zone is still the event date");
  const ev = { id: "e", seasonId: "s", date: today, holes: 18, course: WANAKI, subs: [], results: {} };
  const cr = D.courseRows(ev);
  ok(cr.rows?.length === 18 && cr.rows[1].par === 5 && cr.rows[2].yards === 285, "pure: course rows from the week's scorecard");
  ok(D.courseRows({ ...ev, course: { ...WANAKI, pars: [...PARS.slice(0, 8), null, ...PARS.slice(9)] } }).error === "course_incomplete", "pure: a missing par is never invented");
  ok(D.courseRows({ ...ev, course: { ...WANAKI, pars: [...PARS.slice(0, 8), null, ...PARS.slice(9)] } }, [{ num: 9, par: 4 }]).rows?.[8].par === 4, "pure: the catalog scorecard can supply a missing par");
  const noSi = D.courseRows({ ...ev, course: { ...WANAKI, si: null } }).rows;
  ok(noSi && new Set(noSi.map((r) => r.si)).size === 18, "pure: a missing stroke index gets a unique fallback");
  ok(D.courseRows({ ...ev, holes: 9 }).error === "holes_mismatch" && D.courseRows({ ...ev, course: null }).error === "no_course", "pure: holes mismatch / no course");
  const m = { id: "m1", name: "Amy Day", hcp: 10, accountId: "a_1" }, season = { id: "s", format: "net" };
  const blk = (x) => D.startBlock({ ev, season, tz: TZ, now, member: m, ...x })?.code ?? null;
  ok(blk({}) === null, "pure: a member on the event date can start");
  ok(blk({ member: null }) === "not_member" && blk({ acct: "a_2" }) === "account_mismatch" && blk({ acct: "a_1" }) === null, "pure: identity refusals first (non-playing commissioner, another account)");
  ok(blk({ ev: { ...ev, date: addDays(today, 3) } }) === "before" && blk({ ev: { ...ev, date: addDays(today, -3) } }) === "after", "pure: window refusals");
  ok(blk({ ev: { ...ev, date: addDays(today, -3) }, started: true }) === null, "pure: a started round can always be resumed while the week is open");
  ok(blk({ ev: { ...ev, finalizedAt: 1 }, started: true }) === "final" && blk({ ev: { ...ev, subs: [{ memberId: "m1", name: "Sub" }] } }) === "has_substitute", "pure: final / substitute");
  ok(blk({ ev: { ...ev, results: { m1: { roundCode: "X" } } } }) === "already_filed" && blk({ startCount: 6 }) === "too_many", "pure: already filed / too many restarts");
  ok(/Play opens/.test(D.startBlock({ ev: { ...ev, date: addDays(today, 3) }, season, tz: TZ, now, member: m }).message), "pure: before says when play opens");
  const plan = D.roundPlan(ev, season, "Wanaki League", [{ memberId: "m1", name: "Amy  Day", hcpIndex: 10 }, { name: "Guest Gary", hcpIndex: null, guest: true }], cr.rows);
  ok(plan.courseName === "Wanaki Golf Course" && plan.teeName === "White" && plan.course.length === 18 && plan.formats.net && plan.roundType === "league", "pure: plan carries course / tees / holes / format");
  ok(plan.players[0].name === "Amy Day" && plan.players[0].hcp === Math.round(10 * 124 / 113 + (70.1 - 72)) && plan.players[1].hcp === 0 && plan.seats[1].memberId === null, "pure: roster name + WHS course handicap; a guest has no member");
  ok(D.roundPlan(ev, { format: "stableford" }, "L", [{ memberId: "m1", name: "A", hcpIndex: 1 }], cr.rows).formats.stableford === true, "pure: the week's format drives the round's format");
  // LGSCHED9 — windows, makeup / advance play, exceptions, cancellation, the event's own / locked rules
  const POL = { makeup: true, advance: true, approval: true, maxAdvanceDays: 7, makeupDays: 14, withholdAdvance: true };
  const S9 = { id: "s", format: "net", start: addDays(today, -60), end: addDays(today, 60), play: POL, points: [10, 8], participation: 1, subsCount: true, flightMode: "none", bands: [] };
  const win = { ...ev, date: addDays(today, -2), playMode: "window", windowStart: addDays(today, -2), windowEnd: addDays(today, 2) };
  const pw = (e, x = {}) => D.playWindow(e, TZ, now, { season: S9, ...x });
  ok(pw(win).state === "open" && pw(win).timing === "ontime" && D.startBlock({ ev: win, season: S9, tz: TZ, now, member: m }) === null, "LGSCHED9 pure: any day inside the playing window is on time");
  const mk = pw({ ...ev, date: addDays(today, -3) });
  ok(mk.state === "open" && mk.timing === "makeup" && mk.needsApproval === true && D.startBlock({ ev: { ...ev, date: addDays(today, -3) }, season: S9, tz: TZ, now, member: m }) === null, "LGSCHED9 pure: a makeup round is offered inside the makeup period (approval noted)");
  const late9 = D.startBlock({ ev: { ...ev, date: addDays(today, -20) }, season: S9, tz: TZ, now, member: m });
  ok(late9?.code === "after" && /makeup deadline/.test(late9.message), `LGSCHED9 pure: past the makeup deadline says so (${late9?.message})`);
  const off9 = D.startBlock({ ev: { ...ev, date: addDays(today, -3) }, season: { ...S9, play: { ...POL, makeup: false } }, tz: TZ, now, member: m });
  ok(off9?.code === "after" && /doesn't allow makeup/.test(off9.message), "LGSCHED9 pure: makeup off: the date has passed and makeup isn't allowed");
  const adv = pw({ ...ev, date: addDays(today, 3) });
  ok(adv.state === "open" && adv.timing === "advance" && adv.needsApproval === true, "LGSCHED9 pure: playing ahead is offered within the advance period");
  const early = D.startBlock({ ev: { ...ev, date: addDays(today, 10) }, season: S9, tz: TZ, now, member: m });
  ok(early?.code === "before" && pw({ ...ev, date: addDays(today, 10) }).opens === addDays(today, 3), `LGSCHED9 pure: too early: play opens when advance play does (${early?.message})`);
  const exc = { from: addDays(today, -1), to: addDays(today, 1), by: "admin", at: 1, reason: "travel" };
  const exEv = { ...ev, date: addDays(today, -5), exceptions: { m1: exc } };
  ok(D.startBlock({ ev: exEv, season: { ...S9, play: { ...POL, makeup: false } }, tz: TZ, now, member: m }) === null && pw(exEv, { season: { ...S9, play: { ...POL, makeup: false } }, exception: exc }).needsApproval === false, "LGSCHED9 pure: a commissioner's exception for me opens my off-date round without approval");
  ok(D.startBlock({ ev: { ...ev, status: "cancelled", cancelReason: "Rain" }, season: S9, tz: TZ, now, member: m })?.code === "cancelled", "LGSCHED9 pure: a cancelled event can't be started");
  ok(D.eventFormatOf({ ...ev, gameId: "stableford" }, S9) === "stableford" && D.roundPlan({ ...ev, gameId: "stableford" }, S9, "L", [{ memberId: "m1", name: "A", hcpIndex: 1 }], cr.rows).formats.stableford === true, "LGSCHED9 pure: the event's own game sets the round's format");
  ok(D.eventFormatOf({ ...ev, gameId: "stableford", rulesLock: { at: 1, by: "x", rules: { format: "gross" } } }, S9) === "gross", "LGSCHED9 pure: the locked rules win over a later edit");
  const dmW = D.dashModel([{ ...win, id: "w" }, { ...ev, id: "n", date: addDays(today, 7) }], { boards: {}, standings: { flights: [], scoredEvents: [] } }, "m1", TZ, now, {}, { season: S9 });
  ok(dmW.current?.id === "w" && dmW.window?.state === "open", "LGSCHED9 pure: the Overview's current event is the one whose window holds today");
  ok(D.dashModel([{ ...ev, id: "c", status: "cancelled" }, { ...ev, id: "n", date: addDays(today, 7) }], { boards: {}, standings: { flights: [], scoredEvents: [] } }, "m1", TZ, now).current?.id === "n", "LGSCHED9 pure: a cancelled event is never the one to act on");
  ok(D.cardStatus(ev, "m1", null).state === "none" && D.cardStatus(ev, "m1", { roundCode: "R" }, { thru: 4, holes: 18 }).state === "playing"
    && D.cardStatus(ev, "m1", { roundCode: "R" }, { thru: 18, holes: 18 }).state === "ready" && D.cardStatus(ev, "m1", { roundCode: "R", outcome: "rejected" }).state === "rejected"
    && D.cardStatus({ ...ev, results: { m1: { complete: true, gross: 80, net: 70 } } }, "m1", { roundCode: "R" }).state === "submitted"
    && D.cardStatus({ ...ev, pending: { m1: { reason: "teammate", proposedBy: "m2" } } }, "m1", null).state === "pending", "pure: card states none / playing / ready / submitted / pending / rejected");
  const comp = { boards: {}, standings: { scoredEvents: ["e0"], flights: [{ flight: "", rows: [{ memberId: "m2", place: 1, pos: "1", total: 18, played: 2 }, { memberId: "m3", place: 2, pos: "2", total: 12, played: 2 }, { memberId: "m1", place: 3, pos: "3", total: 10, played: 2 }] }] } };
  const dm = D.dashModel([{ ...ev, id: "e0", date: addDays(today, -7), results: { m1: {} } }, ev, { ...ev, id: "e2", date: addDays(today, 7) }], comp, "m1", TZ, now);
  ok(dm.current?.id === "e" && dm.window.state === "open" && dm.upcoming.map((e) => e.id).join() === "e2", "pure: today's week is current; later weeks are upcoming");
  ok(dm.me?.pos === "3" && dm.me.behind === 8 && dm.near.rows.some((r) => r.memberId === "m1") && dm.near.rows[0].memberId === "m2", "pure: my position, points behind the leader, nearby standings include the leader and me");
  const past = [{ ...ev, date: addDays(today, -1) }, { ...ev, id: "e2", date: addDays(today, 7) }];
  ok(D.dashModel(past, comp, "m1", TZ, now, { e: { roundCode: "R" } }).current?.id === "e", "pure: a past week with my unfiled round stays current (resume / submit)");
  ok(D.dashModel(past, comp, "m1", TZ, now).current?.id === "e2", "pure: a past week I didn't play doesn't hold the dashboard; the next week is current");
  ok(D.dashModel([{ ...ev, date: addDays(today, -1), results: { m1: {} } }, { ...ev, id: "e2", date: addDays(today, 7) }], comp, "m1", TZ, now, { e: { roundCode: "R" } }).current?.id === "e2", "pure: once filed, the next week is current");
}

// ---- 2..6 real backend ----
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
let ipN = 1; const ip = () => `203.0.113.${(ipN++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
// P10-A: leagues and Ryder Cups can only be created by a signed-in GS2 account; each create signs up its creator.
const creatorH = async (name = "Creator") => { const d = await (await mf.dispatchFetch(base + "/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) })).json(); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers }).then(J);
const until = async (fn, pred, n = 400) => { for (let i = 0; i < n; i++) { const v = await fn(); if (pred(v)) return v; await sleep(15); } return null; };
const cnt = (s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c || {}).length, 0);
const V2 = { "x-league-client": "2" };
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
async function sock(code, pid, sk) {
  const ws = (await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const msgs = []; ws.addEventListener("message", (e) => { try { msgs.push(JSON.parse(e.data)); } catch {} });
  ws.send(JSON.stringify({ type: "identify", pid, sk, rid: 7 }));
  const idm = await until(async () => msgs, (m) => m.some((x) => x.type === "identified"));
  return { ws, msgs, verified: !!idm?.find((x) => x.type === "identified")?.verified, send: (o) => ws.send(JSON.stringify(o)) };
}

console.log("LGDASH9 — league dashboard + Start My Round");
const CH = await creatorH(); // P10-A: the signed-in creator is the commissioner account
const c = await post("/api/league/create", { name: "Wanaki League", tz: TZ }, CH);
const L = { code: c.code, A: { "x-league-admin": c.adminSecret, ...CH, ...V2 } };
const adm = (op, body = {}) => post(`/api/league/${L.code}/admin`, { op, ...body }, L.A);
const sid = (await adm("season.save", { season: { name: "2026", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons[0].id;
const mkEv = async (name, ev = {}) => (await adm("event.save", { event: { seasonId: sid, date: today, holes: 18, name, course: WANAKI, ...ev } })).events.find((e) => e.name === name);
const E1 = await mkEv("Week 5");
const amyAcct = await acct("Amy Day");
const join = async (name, h) => { h = h || await acct(name); // P10-A2: self-service joining needs a verified GS2 account; each golfer signs up, and (P10-D) acts with token + account.
  const j = await post(`/api/league/${L.code}/join`, { name, hcp: 10 }, h); return { id: j.memberId, H: { "x-league-token": j.memberToken, ...V2, ...h } }; };
const AMY = await join("Amy Day", amyAcct), BEN = await join("Ben Ross"), CY = await join("Cy Young"), DEE = await join("Dee Park");
const start = (M, body) => post(`/api/league/${L.code}/start`, body, M.H);
const state = (M) => get(`/api/league/${L.code}/state`, M.H);

// ---- 2. start ----
const s1 = await start(AMY, { eventId: E1.id, partners: [CY.id], guests: [{ name: "Guest Gary" }] });
ok(s1.ok && s1.started && /^[A-Z0-9]{3,12}$/.test(s1.roundCode) && s1.playerId === "p1" && s1.sk?.length >= 16 && s1.host?.length >= 10, `start: round created with my seat key and the host token (${s1.status} ${s1.error || ""})`);
const rs = await get(`/api/round/${s1.roundCode}`);
const st0 = rs.state || rs;
ok(st0.courseName === "Wanaki Golf Course" && st0.teeName === "White" && (st0.course || []).length === 18 && st0.course[1].par === 5 && st0.course[0].yards === 380, "start: the week's course, White tees, 18 holes and the scorecard pars");
ok(st0.roundType === "league" && st0.lgStart?.eventId === E1.id && st0.lgStart?.code === L.code && st0.formats?.net === true, "start: the round is a league round for this week, scored net");
ok((st0.players || []).map((p) => p.name).join("|") === "Amy Day|Cy Young|Guest Gary", "start: golfer first under the roster name, then the playing partner and the guest");
ok(!JSON.stringify(st0).includes(s1.sk) && !("seatKeys" in st0), "start: seat keys never appear in the round's state");

// ---- 3. duplicates ----
const s1b = await start(AMY, { eventId: E1.id });
ok(s1b.ok && s1b.resume && s1b.roundCode === s1.roundCode && s1b.sk === s1.sk && s1b.host === s1.host, "duplicate: a second tap resumes the same round (no new round)");
const cyS = await start(CY, { eventId: E1.id });
ok(cyS.ok && cyS.resume && cyS.roundCode === s1.roundCode && cyS.playerId === "p2" && cyS.sk && cyS.sk !== s1.sk && !cyS.host && cyS.startedBy === "Amy Day", "partner: Start My Round resumes the group round in their own seat, without the host token");
const twin = await Promise.all([start(BEN, { eventId: E1.id }), start(BEN, { eventId: E1.id })]);
let codes = new Set(twin.filter((x) => x.ok).map((x) => x.roundCode));
// Both outcomes of the race are legal: the second tap either resumes the round the first one made, or is told to wait
// ("starting", retry) while the first sets up. The two checks below run on EVERY run, so the count of assertions no
// longer depends on which way the race went, and the retry waits for the set-up to finish instead of assuming it has.
const waited = twin.filter((x) => !x.ok);
ok(twin.some((x) => x.ok) && waited.length <= 1 && waited.every((w) => w.error === "starting" && w.retry === true), `two phones: one tap starts the round; the other resumes it or is told to wait and retry (${JSON.stringify(waited.map((w) => w.error))})`);
const again = await until(() => start(BEN, { eventId: E1.id }), (v) => v.ok || v.error !== "starting");
ok(!!again && again.ok && again.resume === true, `two phones: a tap after the set-up resumes (${again ? again.error || "ok" : "still starting"})`); if (again?.roundCode) codes.add(again.roundCode);
ok(codes.size === 1, `two phones at once: ONE round (${[...codes].join(",")})`);
const benCode = [...codes][0];
const dPart = await start(DEE, { eventId: E1.id, partners: [AMY.id, BEN.id] });
ok(dPart.ok && dPart.started && JSON.stringify(dPart.skipped).includes("Amy Day") && dPart.group.join() === "Dee Park", "partners who already started are skipped (named) and not double-booked");

// ---- 4. play + file ----
const amyS = await sock(s1.roundCode, "p1", s1.sk), cyWs = await sock(s1.roundCode, "p2", cyS.sk);
ok(amyS.verified && cyWs.verified, "play: both seat keys verify on the round's socket (scoring + GPS identity)");
const bad = await sock(s1.roundCode, "p2", "0".repeat(32));
ok(!bad.verified, "play: a wrong key does not verify");
for (let h = 1; h <= 18; h++) { amyS.send({ type: "score", playerId: "p1", hole: h, strokes: PARS[h - 1] + 1 }); amyS.send({ type: "score", playerId: "p2", hole: h, strokes: PARS[h - 1] }); amyS.send({ type: "score", playerId: "p3", hole: h, strokes: PARS[h - 1] + 2 }); }
await until(() => get(`/api/round/${s1.roundCode}`), (s) => cnt(s.state || s) >= 54);
// the starter files: her own card official (her key), Cy's waits for him
const sub = await post(`/api/league/${L.code}/submit`, { roundCode: s1.roundCode, eventId: E1.id, asPlayerId: "p1", playerKey: s1.sk, idem: "f1" }, AMY.H);
ok(sub.ok && sub.recorded?.includes("Amy Day") && sub.pending?.includes("Cy Young"), `file: my card official, my partner's awaits him (${sub.error || ""} ${sub.message || ""})`);
let S = await state(AMY); let ev1 = S.events.find((e) => e.id === E1.id);
ok(ev1.results[AMY.id]?.assoc?.method === "player-key" && ev1.results[AMY.id].teeName === "White", "file: official through the league-issued seat key, White tees");
ok(S.myStarts?.[E1.id]?.roundCode === s1.roundCode && !JSON.stringify(S).includes(s1.sk) && !JSON.stringify(S).includes(s1.host), "state: my start is listed without keys or host token");
ok((S.startedIds?.[E1.id] || []).length === 4 && !S.starts, "state: members see who has started (ids only); only the commissioner sees every round");
const SA = await get(`/api/league/${L.code}/state`, L.A);
ok(SA.starts?.[E1.id]?.[BEN.id]?.roundCode === benCode && !JSON.stringify(SA).includes(s1.sk), "state: the commissioner sees each started round (no keys)");
// Cy confirms with his own seat key -> official
const conf = await post(`/api/league/${L.code}/confirm`, { eventId: E1.id, accept: true, roundCode: s1.roundCode, playerId: "p2", playerKey: cyS.sk, ifRev: ev1.rev, idem: "c1" }, CY.H);
ok(conf.ok, `file: the partner confirms "It's mine" with his league seat key (${conf.message || ""})`);
// Ben's round: score, the admin rejects a pending (filed by name only = unverified) card
const benS = await start(BEN, { eventId: E1.id });
const bs = await sock(benCode, "p1", benS.sk); for (let h = 1; h <= 18; h++) bs.send({ type: "score", playerId: "p1", hole: h, strokes: 5 });
await until(() => get(`/api/round/${benCode}`), (s) => cnt(s.state || s) >= 18);
const bsub = await post(`/api/league/${L.code}/submit`, { roundCode: benCode, eventId: E1.id, asPlayerId: "p1", idem: "f2" }, BEN.H); // no key: unverified -> pending
ok(bsub.ok && bsub.pending?.includes("Ben Ross"), "file: a card without proof waits for the commissioner");
ev1 = (await get(`/api/league/${L.code}/state`, L.A)).events.find((e) => e.id === E1.id);
const rej = await adm("result.reject", { eventId: E1.id, memberId: BEN.id, ifRev: ev1.rev });
ok(rej.ok, "commissioner rejects it");
S = await state(BEN);
ok(S.myStarts?.[E1.id]?.outcome === "rejected", "status: the golfer's dashboard knows the card was not accepted");
const bsub2 = await post(`/api/league/${L.code}/submit`, { roundCode: benCode, eventId: E1.id, asPlayerId: "p1", playerKey: benS.sk, idem: "f3" }, BEN.H);
ok(bsub2.ok && bsub2.recorded?.includes("Ben Ross"), "recovery: submitting again with the seat key files it");
// ---- History / Stats-facing: the round is ordinary (public state, completes) ----
const fin = await get(`/api/round/${s1.roundCode}`);
ok(((fin.state || fin).scores?.p1 && Object.keys((fin.state || fin).scores.p1).length === 18), "the league round is an ordinary everyday round record (18 holes scored)");

// ---- 5. refusals ----
const E2 = await mkEv("Tomorrow", { date: addDays(today, 1) }), E3 = await mkEv("Last week", { date: addDays(today, -6) }), E4 = await mkEv("No course", { course: null });
const E6 = await mkEv("No par", { course: { ...WANAKI, pars: [...PARS.slice(0, 8), null, ...PARS.slice(9)] } });
const r2 = await start(DEE, { eventId: E2.id }); ok(!r2.ok && r2.error === "before" && r2.recover === "wait" && /Play opens/.test(r2.message), "refuse: before the play date (when it opens)");
const r3 = await start(DEE, { eventId: E3.id }); ok(!r3.ok && r3.error === "after" && r3.recover === "commissioner", "refuse: the play date has passed (ask the commissioner)");
const r4 = await start(DEE, { eventId: E4.id }); ok(!r4.ok && r4.error === "no_course" && r4.recover === "commissioner", "refuse: no course set");
const r6 = await start(DEE, { eventId: E6.id }); ok(!r6.ok && r6.error === "course_incomplete", "refuse: a missing par is never invented");
const rA = await post(`/api/league/${L.code}/start`, { eventId: E1.id }, L.A); ok(!rA.ok && rA.error === "not_member" && rA.recover === "join", "refuse: a non-playing commissioner is offered to join the roster");
const rN = await post(`/api/league/${L.code}/start`, { eventId: E1.id }, V2); ok(rN.status === 403, "refuse: no credential");
const otherAcct = await acct("Mallory");
const rM = await post(`/api/league/${L.code}/start`, { eventId: E1.id }, { ...AMY.H, ...otherAcct }); ok(!rM.ok && rM.error === "account_mismatch" && rM.recover === "sign_in", "refuse: a different signed-in account can't use this league spot");
const rMa = await post(`/api/league/${L.code}/start`, { eventId: E1.id }, { ...AMY.H, ...amyAcct }); ok(rMa.ok && rMa.resume, "the spot's own account resumes");
const E7 = await mkEv("Subbed");
ev1 = (await get(`/api/league/${L.code}/state`, L.A)).events.find((e) => e.id === E7.id);
await adm("sub.set", { eventId: E7.id, memberId: DEE.id, name: "Sam Sub", hcp: 12, ifRev: ev1.rev });
const r7 = await start(DEE, { eventId: E7.id }); ok(!r7.ok && r7.error === "has_substitute", "refuse: a substitute is playing for me this week");
const r7b = await start(CY, { eventId: E7.id, subs: [DEE.id] });
ok(r7b.ok && r7b.group.join("|") === "Cy Young|Sam Sub", "group: the substitute plays in my group under their own name");
const subState = await get(`/api/round/${r7b.roundCode}`); ok(((subState.state || subState).players || [])[1]?.hcp === Math.round(12 * 124 / 113 + (70.1 - 72)), "group: the substitute's league index sets their course handicap");
const ff = await adm("event.finalize", { eventId: E1.id, ifRev: (await get(`/api/league/${L.code}/state`, L.A)).events.find((e) => e.id === E1.id).rev });
const r8 = await start(DEE, { eventId: E1.id }); ok(ff.ok && !r8.ok && r8.error === "final", "refuse: a final week");

// ---- release ----
const E8 = await mkEv("Release");
const g1 = await start(DEE, { eventId: E8.id }); const rel = await post(`/api/league/${L.code}/start`, { eventId: E8.id, action: "release" }, DEE.H);
const g2 = await start(DEE, { eventId: E8.id });
ok(g1.ok && rel.ok && rel.released && g2.ok && g2.started && g2.roundCode !== g1.roundCode, "release: a started round I haven't filed can be released, then started again");
const relFiled = await post(`/api/league/${L.code}/start`, { eventId: E1.id, action: "release" }, AMY.H);
ok(!relFiled.ok && (relFiled.error === "filed"), "release: never after the card is filed");

// ---- 6. isolation ----
const forged = await post("/api/round", { name: "x", courseName: "Wanaki Golf Course", course: WANAKI.pars.map((par, i) => ({ num: i + 1, par, si: i + 1, yards: 300 })), players: [{ id: "p1", name: "Amy Day", hcp: 0 }], lgStart: { code: L.code, eventId: E8.id }, seatKeys: { p1: "f".repeat(32) } });
const fs = await get(`/api/round/${forged.code}`);
ok(!(fs.state || fs).lgStart, "isolation: the public round API can't claim a league association");
const fsock = await sock(forged.code, "p1", "f".repeat(32)); ok(!fsock.verified, "isolation: the public round API can't pre-mint a seat key");
const peek = await start(BEN, { eventId: E8.id }); ok(peek.ok && peek.roundCode !== g2.roundCode && peek.sk !== g2.sk, "isolation: another member gets their own round and keys, never mine");
const lgHist = (await get(`/api/league/${L.code}/state`, L.A)).leagueHistory || [];
ok(lgHist.some((a) => a.op === "start.round") && lgHist.some((a) => a.op === "start.release"), "audit: starts and releases are in the league's history (not the week revision)");

// ---- 7. LGSCHED9 on the real backend: windows, makeup / advance, the event's own game, cancellation ----
{
  const CH9 = await creatorH();
  const c9 = await post("/api/league/create", { name: "Window League", tz: TZ }, CH9);
  const A9 = { "x-league-admin": c9.adminSecret, ...CH9, ...V2 };
  const adm9 = (op, body = {}) => post(`/api/league/${c9.code}/admin`, { op, ...body }, A9);
  const sv = await adm9("season.save", { season: { name: "2026", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true,
    play: { makeup: true, advance: true, approval: true, maxAdvanceDays: 7, makeupDays: 14, withholdAdvance: true } } });
  const s9 = sv.seasons[0].id;
  const ev9 = async (name, e = {}) => (await adm9("event.save", { event: { seasonId: s9, date: today, holes: 18, name, course: WANAKI, ...e } })).events?.find((x) => x.name === name);
  const W = await ev9("Window", { date: addDays(today, -2), playMode: "window", windowStart: addDays(today, -2), windowEnd: addDays(today, 2) });
  const MK = await ev9("Makeup", { date: addDays(today, -3) }), AD = await ev9("Ahead", { date: addDays(today, 4) }), FAR = await ev9("Far", { date: addDays(today, 20) });
  const GM = await ev9("Game"), CX = await ev9("Rained out", { date: addDays(today, 1) });
  const st9 = async () => get(`/api/league/${c9.code}/state`, A9);
  const revOf = async (id) => (await st9()).events.find((e) => e.id === id).rev;
  const gr = await adm9("event.rules", { eventId: GM.id, gameId: "stableford", ifRev: await revOf(GM.id) });
  const cx = await adm9("event.cancel", { eventId: CX.id, cancel: true, reason: "Course closed", ifRev: await revOf(CX.id) });
  const j9 = async (name) => { const a = await acct(name); const j = await post(`/api/league/${c9.code}/join`, { name, hcp: 8 }, a); return { id: j.memberId, H: { "x-league-token": j.memberToken, ...V2, ...a } }; };
  const P = await j9("Pat Lane"), Q = await j9("Quinn Hale");
  const st9m = (M, body) => post(`/api/league/${c9.code}/start`, body, M.H);
  const fmtOf = async (code) => { const r = await get(`/api/round/${code}`); return (r.state || r).formats || {}; };
  const w1 = await st9m(P, { eventId: W.id });
  ok(W && w1.ok && w1.started, `LGSCHED9: a window event starts on any day of its window (${w1.error || ""})`);
  const m1 = await st9m(P, { eventId: MK.id });
  ok(m1.ok && m1.started, `LGSCHED9: a makeup round starts within the makeup period (${m1.error || ""})`);
  const a1 = await st9m(P, { eventId: AD.id });
  ok(a1.ok && a1.started, `LGSCHED9: playing ahead starts within the advance period (${a1.error || ""})`);
  const f1 = await st9m(P, { eventId: FAR.id });
  ok(!f1.ok && f1.error === "before" && /Play opens/.test(f1.message), `LGSCHED9: too far ahead is refused with when it opens (${f1.message})`);
  const g1 = await st9m(Q, { eventId: GM.id });
  ok(gr.ok && g1.ok && (await fmtOf(g1.roundCode)).stableford === true, "LGSCHED9: the event's own game (Stableford) is the round's format");
  const x1 = await st9m(Q, { eventId: CX.id });
  ok(cx.ok && !x1.ok && x1.error === "cancelled", "LGSCHED9: a cancelled event can't be started");
  // the makeup card files through the league's own rule: accepted as a makeup, waiting for approval
  const ms = await sock(m1.roundCode, "p1", m1.sk);
  for (let h = 1; h <= 18; h++) ms.send({ type: "score", playerId: "p1", hole: h, strokes: PARS[h - 1] });
  await until(() => get(`/api/round/${m1.roundCode}`), (s) => cnt(s.state || s) >= 18);
  const mf9 = await post(`/api/league/${c9.code}/submit`, { roundCode: m1.roundCode, eventId: MK.id, asPlayerId: "p1", playerKey: m1.sk, idem: "mk1" }, P.H);
  const mkAfter = (await st9()).events.find((e) => e.id === MK.id);
  ok(mf9.ok !== false && (mkAfter.pending?.[P.id] || mkAfter.results?.[P.id]), `LGSCHED9: the makeup card is accepted by the league's makeup rule (${JSON.stringify(mf9).slice(0, 140)})`);
  ok(!!mkAfter.pending?.[P.id] && !mkAfter.results?.[P.id], "LGSCHED9: with approval on, the makeup card waits for the commissioner");
  try { ms.ws.close(); } catch {}
}

for (const s of [amyS, cyWs, bad, bs, fsock]) { try { s.ws.close(); } catch {} }
await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
