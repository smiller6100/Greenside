// WSF — a league season on the real backend (miniflare: League + GolfRound objects, the real socket protocol).
//   G  schedules the server generates, as exact dates: every other week (anchored), monthly on a set weekday,
//      monthly flexible window, and FIXED play dates; nothing outside the season; preview equals apply
//   M  a make-up round end to end: played today for last week's event -> held for the commissioner (reason
//      "offdate", timing "makeup"), the reply names the event, its window and whose card waits for approval; the
//      golfer cannot approve their own card; a second commissioner (co-commissioner, own account) approves; the
//      card then counts for LAST week with its real play date, and the same round cannot count again
//   C  a commissioner who plays files their own card from the round screen (no week revision), while the
//      commissioner's File a round still requires it
//   D  the league follows the account: re-attach to its own roster spot on a new device; never creates one
//   S  standings after an on-time week plus the make-up week: exact points and weeks played per golfer
//   A  playing ahead is held the same way and is hidden from other golfers until the event opens
//   X  with make-up rounds off the same card is refused with a plain reason and nothing is stored
// Run: node worker/wsf_league_season_test.mjs (after building worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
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
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": ip(), ...headers } }).then(J);
const account = async (name) => { const d = await post("/api/account/create", { name }); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const course18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 380, si: i + 1 }));
const flat = (n) => Array(18).fill(n);
const today = new Date().toISOString().slice(0, 10); // league tz = UTC
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const monday = (d) => addDays(d, -((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));
const V2 = { "x-league-client": "2" };
async function makeRound(players, rows) {
  const r = await post("/api/round", { name: "League night", noClubAssist: true, courseName: "Own Card GC", players: [], course: course18, formats: { net: true }, handicapMode: "perHole" });
  const ws = (await mf.dispatchFetch(`${base}/api/round/${r.code}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; ws.accept();
  const sk = {}; ws.addEventListener("message", (e) => { try { const d = JSON.parse(e.data); if (d.type === "session") sk[d.pid] = d.sk; } catch { /* */ } });
  for (const p of players) ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 0 }));
  const until = async (pred) => { for (let i = 0; i < 400; i++) { const s = await get(`/api/round/${r.code}`); if (pred(s)) return s; await sleep(20); } return null; };
  await until((s) => players.every((p) => (s.players || []).some((x) => x.id === p.id)) && players.every((p) => sk[p.id]));
  for (const [pid, arr] of rows) arr.forEach((v, i) => { ws.send(JSON.stringify({ type: "score", playerId: pid, hole: i + 1, strokes: v })); });
  const want = rows.reduce((n, [, arr]) => n + arr.length, 0);
  await until((s) => Object.values(s.scores || {}).reduce((n, c) => n + Object.keys(c).length, 0) >= want);
  try { ws.close(); } catch { /* */ }
  return { code: r.code, sk };
}
async function league(name) {
  const CH = await account(name + " lead"); const c = await post("/api/league/create", { name, tz: "UTC" }, CH);
  const A = { "x-league-admin": c.adminSecret, ...CH };
  return { code: c.code, A, CH, adm: (op, body = {}, h = A) => post(`/api/league/${c.code}/admin`, { op, ...body }, { ...h, ...V2 }), st: (h = A) => get(`/api/league/${c.code}/state`, h) };
}

console.log("WSF league season: schedules, make-up, standings (real League + GolfRound objects)");
// ---------------- G. generated schedules, exact dates ----------------
{
  const L = await league("Schedules");
  const season = { name: "2027", start: "2027-05-05", end: "2027-08-29", format: "net", points: [10, 8, 6], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true };
  const sid = (await L.adm("season.save", { season })).seasons[0].id;
  const dates = (r) => r.slots.filter((s) => !s.skipped).map((s) => s.date);
  // every other week, on Thursdays, first playing week = the week of May 17
  let cfg = { frequency: "biweekly", playMode: "day", weekday: 4, anchor: "2027-05-17", partial: "include", holes: 18 };
  let pv = await L.adm("schedule.preview", { seasonId: sid, schedule: cfg });
  ok(pv.ok && eq(dates(pv), ["2027-05-20", "2027-06-03", "2027-06-17", "2027-07-01", "2027-07-15", "2027-07-29", "2027-08-12", "2027-08-26"]), `G1 every other Thursday from the anchored week: ${dates(pv)}`);
  ok(pv.slots.every((s) => s.windowStart === s.date && s.windowEnd === s.date), "G2 a set day: each event is that one day");
  // monthly: the second Saturday
  cfg = { frequency: "monthly", playMode: "day", weekday: 2, monthly: { kind: "nth", nth: 2, weekday: 6 }, partial: "include", holes: 18 };
  pv = await L.adm("schedule.preview", { seasonId: sid, schedule: cfg });
  ok(eq(dates(pv), ["2027-05-08", "2027-06-12", "2027-07-10", "2027-08-14"]), `G3 monthly, second Saturday: ${dates(pv)}`);
  // monthly flexible window: any day that month, short first and last months clipped to the season
  cfg = { frequency: "monthly", playMode: "window", weekday: 2, partial: "include", holes: 18 };
  pv = await L.adm("schedule.preview", { seasonId: sid, schedule: cfg });
  ok(eq(pv.slots.map((s) => [s.windowStart, s.windowEnd]), [["2027-05-05", "2027-05-31"], ["2027-06-01", "2027-06-30"], ["2027-07-01", "2027-07-31"], ["2027-08-01", "2027-08-29"]]), "G4 monthly playing windows: whole months, clipped to the season at both ends");
  // fixed play dates
  cfg = { frequency: "custom", customDates: ["2027-07-04", "2027-05-31", "2027-08-21", "2027-05-31"], holes: 9 };
  pv = await L.adm("schedule.preview", { seasonId: sid, schedule: cfg });
  ok(eq(dates(pv), ["2027-05-31", "2027-07-04", "2027-08-21"]), `G5 fixed play dates: sorted, de-duplicated (${dates(pv)})`);
  const bad = await L.adm("schedule.preview", { seasonId: sid, schedule: { frequency: "custom", customDates: ["2027-09-01"] } });
  ok(bad.ok === false && /outside the season/.test(bad.error || bad.message || ""), `G6 a fixed date outside the season is refused (${bad.error || bad.message})`);
  ok((await L.st()).events.length === 0, "G7 previews create nothing");
  const ap = await L.adm("schedule.apply", { seasonId: sid, schedule: cfg });
  ok(ap.ok && eq(ap.events.map((e) => e.date).sort(), ["2027-05-31", "2027-07-04", "2027-08-21"]) && ap.events.every((e) => e.holes === 9 && e.playMode === "day"), "G8 applying creates exactly the previewed events (9 holes, one day each)");
  // switching the same season to every other week replaces the unplayed fixed dates, never duplicates
  const sw = await L.adm("schedule.apply", { seasonId: sid, schedule: { frequency: "biweekly", playMode: "window", weekday: 2, partial: "skip", holes: 18 } });
  const ws = sw.events.map((e) => e.windowStart).sort();
  ok(sw.ok && ws[0] === "2027-05-17" && ws[ws.length - 1] === "2027-08-09" && ws.every((d, i) => i === 0 || Date.parse(d) - Date.parse(ws[i - 1]) === 14 * 86400000) && sw.events.every((e) => Date.parse(e.windowEnd) - Date.parse(e.windowStart) === 13 * 86400000 && e.windowEnd <= "2027-08-29") && sw.events.length === 7,
    `G9 every-other-week windows: the 7 whole fortnights Mon May 17 .. Mon Aug 9, the short first and last ones skipped, fixed dates replaced (${ws.length}: ${ws[0]}..${ws[ws.length - 1]})`);
}

// ---------------- M / S / A. make-up, standings, playing ahead ----------------
{
  const L = await league("Thursday");
  const sStart = addDays(monday(today), -14), sEnd = addDays(monday(today), 6 + 14);
  const season = { name: "Season", start: sStart, end: sEnd, format: "net", points: [10, 8, 6], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true,
    schedule: { frequency: "weekly", playMode: "window", weekday: 2, partial: "include", holes: 18 }, play: { makeup: true, advance: true, approval: true, maxAdvanceDays: 7, makeupDays: 14, withholdAdvance: true } };
  const sid = (await L.adm("season.save", { season })).seasons[0].id;
  const ap = await L.adm("schedule.apply", { seasonId: sid, schedule: season.schedule });
  const wk = (n) => ap.events.find((e) => e.windowStart === addDays(monday(today), n * 7));
  const last = wk(-1), cur = wk(0), next = wk(1);
  ok(ap.events.length === 5 && !!last && !!cur && !!next, "M0 five weekly events: two past, this week, two to come");
  const join = async (name) => { const a = await account(name); const j = await post(`/api/league/${L.code}/join`, { name }, a); return { ...j, a, H: { "x-league-token": j.memberToken, ...a } }; };
  const ann = await join("Ann Fox"), bo = await join("Bo Lee");
  // this week, on time: Ann 72, Bo 80 -> official at once
  const R1 = await makeRound([{ id: "a1", name: "Ann Fox" }, { id: "b1", name: "Bo Lee" }], [["a1", flat(4)], ["b1", [...flat(4).slice(0, 10), ...Array(8).fill(5)]]]);
  let s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, localDate: today, asPlayerId: "a1", playerKey: R1.sk.a1, idem: "w-a1" }, ann.H);
  ok(s.ok && s.eventId === cur.id && s.timing === "ontime" && eq(s.offdate, []) && s.eventName === cur.name && s.windowStart === cur.windowStart && s.windowEnd === cur.windowEnd, `M1 an on-time card: this week, nothing held for approval, the reply names the event and its window (${s.timing} ${s.eventName} ${s.windowStart}..${s.windowEnd})`);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R1.code, localDate: today, asPlayerId: "b1", playerKey: R1.sk.b1, idem: "w-b1" }, bo.H);
  ok(s.ok && s.matched >= 1, "M2 Bo's own on-time card is official");
  // make-up: Bo plays LAST week's event today
  const R2 = await makeRound([{ id: "b2", name: "Bo Lee" }], [["b2", flat(5)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: last.id, asPlayerId: "b2", playerKey: R2.sk.b2, idem: "w-b2" }, bo.H);
  ok(s.ok && s.timing === "makeup" && s.matched === 0 && eq(s.pending, ["Bo Lee"]) && eq(s.offdate, ["Bo Lee"]) && s.eventId === last.id && s.eventName === last.name && s.windowStart === last.windowStart && s.windowEnd === last.windowEnd && s.playedOn === today,
    `M3 the make-up card is held: timing makeup, waiting for the commissioner, named for last week's event (${s.timing} matched ${s.matched} offdate ${s.offdate} ${s.eventName})`);
  let e = (await L.st()).events.find((x) => x.id === last.id);
  ok(e.pending?.[bo.memberId]?.reason === "offdate" && e.pending[bo.memberId].timing === "makeup" && e.pending[bo.memberId].playedOn === today && !e.results?.[bo.memberId], "M4 stored as pending (offdate / makeup / played today), not as a result");
  // the golfer cannot approve their own off-date card
  const self = await post(`/api/league/${L.code}/confirm`, { eventId: last.id, mine: true }, bo.H);
  e = (await L.st()).events.find((x) => x.id === last.id);
  ok(self.ok !== true && !!e.pending?.[bo.memberId] && !e.results?.[bo.memberId], `M5 the golfer's own "it's mine" does not approve an off-date card (${self.status} ${self.error || ""})`);
  const asMember = await post(`/api/league/${L.code}/admin`, { op: "result.confirm", eventId: last.id, memberId: bo.memberId, ifRev: e.rev }, { ...bo.H, ...V2 });
  ok(asMember.ok !== true && [401, 403].includes(asMember.status), `M6 a member cannot use the commissioner's approval (${asMember.status})`);
  // a second commissioner, on their own account, approves it
  const co = await account("Cora Co");
  const inv = await post(`/api/league/${L.code}/commish`, { action: "invite" }, L.CH);
  const acc = await post(`/api/league/${L.code}/commish`, { action: "accept", invite: inv.invite }, co);
  const coH = acc.ok && acc.role === "co" ? co : null; // a commissioner's authority comes from their own account
  ok(!!coH && (await L.st(co)).role === "admin", `M7 a co-commissioner accepts an invite with their own account (${JSON.stringify(acc).slice(0, 120)})`);
  if (coH) {
    const c = await L.adm("result.confirm", { eventId: last.id, memberId: bo.memberId, ifRev: e.rev }, coH);
    e = (await L.st()).events.find((x) => x.id === last.id);
    const r = e.results?.[bo.memberId];
    ok(c.ok && !!r && r.gross === 90 && r.timing === "makeup" && r.playedOn === today && !e.pending?.[bo.memberId], `M8 approved by the co-commissioner: an official card for last week, gross 90, still marked make-up with its real play date (${c.error || ""} ${r?.timing} ${r?.playedOn})`);
    ok((e.audit || []).some((a) => /confirm/.test(a.op) && a.memberId === bo.memberId), "M9 the approval is in the week's history");
  }
  // the same round cannot also count for this week
  const dbl = await post(`/api/league/${L.code}/submit`, { roundCode: R2.code, eventId: next.id, asPlayerId: "b2", playerKey: R2.sk.b2, idem: "w-b2x" }, bo.H);
  ok(dbl.ok !== true && dbl.error === "double_credit", `M10 one round counts once: filing it for another event is refused (${dbl.status} ${dbl.error})`);
  // ---- C. a commissioner who plays files their own card from the round, like any golfer ----
  {
    const cj = await post(`/api/league/${L.code}/join`, { name: "Thursday lead" }, L.CH);
    const R = await makeRound([{ id: "c9", name: "Thursday lead" }], [["c9", flat(6)]]);
    // exactly what the Round screen sends for a league-started round on the commissioner's phone: both of his
    // credentials (roster spot + commissioner), the week, the seat and its key, and no week revision
    const c = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: cur.id, localDate: today, asPlayerId: "c9", playerKey: R.sk.c9, idem: "w-c9" }, { ...L.A, "x-league-token": cj.memberToken, ...V2 });
    const ce = (await L.st()).events.find((x) => x.id === cur.id);
    ok(c.ok === true && c.matched === 1 && ce.results?.[cj.memberId]?.gross === 108, `C1 the playing commissioner's own card is filed without a week revision (${c.status} ${c.error || ""} ${c.message || ""} ${JSON.stringify({ m: c.matched, p: c.pending, cj: cj.memberId, r: Object.keys(ce.results || {}) })})`);
    const stale = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: cur.id, ifRev: (ce.rev || 0) + 5, asPlayerId: "c9", playerKey: R.sk.c9, idem: "w-c9b" }, { ...L.A, "x-league-token": cj.memberToken, ...V2 });
    ok(stale.ok !== true && stale.error === "stale", `C2 a revision that IS sent is still checked (${stale.error})`);
    const nofile = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: cur.id, idem: "w-c9c" }, { ...L.A, ...V2 });
    ok(nofile.ok !== true && nofile.error === "rev_required", `C3 the commissioner's "File a round" (no seat named) still needs the week revision (${nofile.error})`);
  }
  // ---- D. the league follows the account to another device ----
  {
    const n0 = (await L.st()).members.length;
    const again = await post(`/api/league/${L.code}/join`, { attachOnly: true }, ann.a);
    ok(again.ok && again.memberId === ann.memberId && !!again.memberToken && (await L.st({ "x-league-token": again.memberToken, ...ann.a })).me === ann.memberId, `D1 a member's account is re-attached to its own roster spot on a new device (${again.memberId === ann.memberId})`);
    const stranger = await account("Nobody Yet");
    const no = await post(`/api/league/${L.code}/join`, { attachOnly: true, name: "Nobody Yet" }, stranger);
    ok(no.ok !== true && no.status === 404 && no.error === "not_member" && (await L.st()).members.length === n0, `D2 an account with no place in the league gets nothing, and no roster spot is created (${no.status} ${no.error})`);
    const anon = await post(`/api/league/${L.code}/join`, { attachOnly: true });
    ok(anon.status === 401 && anon.error === "account-required", `D3 signed out: refused (${anon.status} ${anon.error})`);
  }
  // ---- S. standings ----
  const comp = (await L.st()).computed[sid];
  const rows = comp.standings.flights.flatMap((f) => f.rows); const row = (m) => rows.find((x) => x.memberId === m.memberId);
  ok(row(ann).total === 10 && row(ann).played === 1 && row(bo).total === 18 && row(bo).played === 2 && rows.find((x) => x.name === "Thursday lead").total === 6, `S1 standings: Ann 10 points from 1 week; Bo 8 (second this week) + 10 (alone in the make-up week) = 18 from 2 weeks; the commissioner 6 for third (Ann ${row(ann).total}/${row(ann).played}, Bo ${row(bo).total}/${row(bo).played})`);
  ok(rows[0].memberId === bo.memberId && rows[1].memberId === ann.memberId, "S2 Bo leads the season because the make-up week counts");
  // ---- A. playing ahead ----
  const R3 = await makeRound([{ id: "a3", name: "Ann Fox" }], [["a3", flat(4)]]);
  s = await post(`/api/league/${L.code}/submit`, { roundCode: R3.code, eventId: next.id, asPlayerId: "a3", playerKey: R3.sk.a3, idem: "w-a3" }, ann.H);
  ok(s.ok && s.timing === "advance" && eq(s.offdate, ["Ann Fox"]) && s.matched === 0, `A1 a round played ahead for next week is held for the commissioner too (${s.timing} ${s.offdate})`);
  e = (await L.st()).events.find((x) => x.id === next.id);
  await L.adm("result.confirm", { eventId: next.id, memberId: ann.memberId, ifRev: e.rev });
  const seenByBo = (await L.st(bo.H)).events.find((x) => x.id === next.id);
  const seenByAnn = (await L.st(ann.H)).events.find((x) => x.id === next.id);
  ok(seenByBo.withheld === 1 && !Object.keys(seenByBo.results || {}).length && seenByAnn.mineWithheld?.timing === "advance" && seenByAnn.mineWithheld.pending !== true,
    `A2 once approved, the early card is hidden from the other golfers until the event opens; its own golfer is told it is in (${seenByBo.withheld} / ${JSON.stringify(seenByAnn.mineWithheld)})`);
}

// ---------------- X. make-up off ----------------
{
  const L = await league("Strict");
  const sStart = addDays(monday(today), -14), sEnd = addDays(monday(today), 13);
  const sch = { frequency: "weekly", playMode: "window", weekday: 2, partial: "include", holes: 18 };
  const sid = (await L.adm("season.save", { season: { name: "S", start: sStart, end: sEnd, format: "net", points: [10, 8], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true, schedule: sch, play: { makeup: false, advance: false } } })).seasons[0].id;
  const ap = await L.adm("schedule.apply", { seasonId: sid, schedule: sch });
  const last = ap.events.find((e) => e.windowStart === addDays(monday(today), -7));
  const a = await account("Dee Day"); const j = await post(`/api/league/${L.code}/join`, { name: "Dee Day" }, a); const H = { "x-league-token": j.memberToken, ...a };
  const R = await makeRound([{ id: "d1", name: "Dee Day" }], [["d1", flat(4)]]);
  const s = await post(`/api/league/${L.code}/submit`, { roundCode: R.code, eventId: last.id, asPlayerId: "d1", playerKey: R.sk.d1, idem: "x-d1" }, H);
  const e = (await L.st()).events.find((x) => x.id === last.id);
  ok(s.ok !== true && s.error === "date_mismatch" && /doesn't allow makeup rounds/.test(s.message || "") && !Object.keys(e.pending || {}).length && !Object.keys(e.results || {}).length, `X1 make-up rounds off: refused with the reason, nothing stored (${s.error}: ${s.message})`);
}
await mf.dispose();
console.log(`WSF league season: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
