// P13 — competitive rounds and club suggestions (real worker, throwaway storage).
//   A. the golfer's word at the start: a competitive round is off for everyone and stays off; an ordinary round is on
//      record as one where suggestions were available; a tournament round cannot be loosened by what is sent with it
//   B. a league week: its own round shows distances only; an ordinary round never becomes a league card by itself, not
//      even filed by the commissioner, and its golfer cannot approve it; a competitive one counts at once
//   C. playing ahead and makeup rounds still work, with the same rule
//   D. the commissioner's setting: allowed, the week's round has suggestions and ordinary rounds count
//   E. a round from before this was recorded is treated as before
//   F. a round made without a word about it is on record as one with suggestions
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p13_compete_test.mjs
import { build } from "esbuild";
import { kit } from "./p13_kit.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
console.log("P13 competitive rounds");
const R = await (async () => { const b = await build({ entryPoints: ["src/lib/adviceRule.ts"], bundle: true, format: "esm", write: false }); return import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].text).toString("base64")); })();
const K = await kit(); const { get, post } = K;
const ANA = await K.signup("ana_golf", "Ana Ruiz"), BEN = await K.signup("ben_golf", "Ben Ross"), COM = await K.signup("com_golf", "Com Lead");
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), CARD = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 380, si: i + 1 }));
const mk = async (extra = {}, name = "Ana Ruiz", shots = 4) => {
  const r = await post("/api/round", null, { name: "Sat", courseName: "Pine Hollow", players: [], course: CARD, formats: { net: true }, handicapMode: "perHole", ...extra }); if (!r.code) return r;
  const w = await K.ws(`/api/round/${r.code}/connect`); w.send({ type: "addPlayer", id: "p1", name, hcp: 0 }); const s = await w.until((m) => m.type === "session" && m.pid === "p1"); for (let h = 1; h <= 18; h++) w.send({ type: "score", playerId: "p1", hole: h, strokes: shots });
  for (let i = 0; i < 200; i++) { if (Object.keys((await get(`/api/round/${r.code}`)).scores?.p1 || {}).length === 18) break; await new Promise((x) => setTimeout(x, 15)); }
  return { code: r.code, host: r.adminToken, sk: s?.sk, w };
};
const st = (code) => get("/api/round/" + code);

// ---- A ----
const PLAIN = await mk(), COMP = await mk({ noClubAssist: true });
{ const p = await st(PLAIN.code), c = await st(COMP.code); ok(p.noClubAssist === false && R.playedWithAdvice(p) && !R.adviceRestricted(p), "A: an ordinary round has club suggestions, and the round says so"); ok(c.noClubAssist === true && R.adviceRestricted(c) && !R.playedWithAdvice(c), "A: a competitive round has them off for everyone in it");
  for (const m of [{ type: "config", noClubAssist: false }, { type: "settings", noClubAssist: false }, { type: "setFormats", formats: { net: true }, noClubAssist: false }, { type: "update", state: { noClubAssist: false } }]) COMP.w.send({ ...m, token: COMP.host }); COMP.w.send({ type: "score", playerId: "p1", hole: 18, strokes: 5 });
  for (let i = 0; i < 100 && (await st(COMP.code)).scores.p1[18] !== 5; i++) await new Promise((x) => setTimeout(x, 15)); ok((await st(COMP.code)).noClubAssist === true && (await st(COMP.code)).scores.p1[18] === 5, "A: once started nothing sent to the round changes it, not even with the host's key");
  const t = await post("/api/round", null, { name: "T", courseName: "Pine Hollow", players: [], course: CARD, tournament: true, noClubAssist: false }); const ts = t.code ? await st(t.code) : null; ok(!ts || R.adviceRestricted(ts), `A: "tournament, but allow suggestions" is not accepted from outside (${t.s} ${ts ? ts.noClubAssist : t.error})`);
  const o = await post("/api/round", null, { name: "Scramble", courseName: "Pine Hollow", players: [], course: CARD, outing: true, roundType: "outing", groupCount: 4, customCard: { reason: "test card" }, courseSource: "custom" }); if (o.code) ok(!R.adviceRestricted(await st(o.code)), "A: a casual outing keeps club suggestions"); else ok(false, "A: (setup) outing " + o._text.slice(0, 100)); }

// ---- B ----
const lg = await post("/api/league/create", COM, { name: "Tuesday", tz: "UTC", creatorName: "Com Lead" }), L = lg.code, ADM = { "x-league-admin": lg.adminSecret || "", "x-league-client": "2" };
const adm = (op, b = {}) => post(`/api/league/${L}/admin`, COM, { op, ...b }, ADM), state = () => get(`/api/league/${L}/state`, COM, ADM);
const season = { name: "Season", start: day(-30), end: day(60), format: "net", points: [10, 8, 6], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true, play: { makeup: true, advance: true, approval: false, maxAdvanceDays: 10, makeupDays: 14, withholdAdvance: false } };
const sid = (await adm("season.save", { season })).seasons?.[0]?.id; const course = { id: null, name: "Pine Hollow", where: "", teeName: "White", layout: "18", holeNums: CARD.map((h) => h.num), pars: CARD.map((h) => h.par), si: CARD.map((h) => h.si), yards: CARD.map((h) => h.yards), rating: 70, slope: 113 };
const evt = async (date) => { const r = await adm("event.save", { event: { seasonId: sid, date, holes: 18, course } }); return (r.events || (await state()).events).find((e) => e.date === date); };
const NOW = await evt(day(0)), AHEAD = await evt(day(5)), PAST = await evt(day(-5)); ok(!!NOW && !!AHEAD && !!PAST, "B: (setup) a league with three weeks");
const join = async (a, name) => { const j = await post(`/api/league/${L}/join`, a, { name }); return { ...a, mid: j.memberId, h: { "x-league-token": j.memberToken, "x-league-client": "2" } }; }; const ana = await join(ANA, "Ana Ruiz"), ben = await join(BEN, "Ben Ross");
const file = (g, r, ev, extra = {}) => post(`/api/league/${L}/submit`, g, { roundCode: r.code, eventId: ev.id, asPlayerId: "p1", playerKey: r.sk, localDate: day(0), ...extra }, g.h); const ev = async (e) => (await state()).events.find((x) => x.id === e.id);
{ const a = await file(ana, PLAIN, NOW); let e = await ev(NOW); ok(a.ok && a.matched === 0 && a.assisted?.join() === "Ana Ruiz" && !e.results[ana.mid] && e.pending[ana.mid]?.reason === "assisted" && e.pending[ana.mid].assisted === true, `B: an ordinary round waits for the commissioner instead of counting (${a._text.slice(0, 160)})`);
  const self = await post(`/api/league/${L}/confirm`, ana, { eventId: NOW.id, accept: true, ifRev: e.rev, roundCode: PLAIN.code, playerKey: PLAIN.sk }, ana.h); ok(self.s === 403 && self.error === "admin_only" && !(await ev(NOW)).results[ana.mid], "B: its golfer cannot approve it");
  const c = await post(`/api/league/${L}/submit`, COM, { roundCode: PLAIN.code, eventId: NOW.id, ifRev: (await ev(NOW)).rev }, ADM); e = await ev(NOW); ok(!e.results[ana.mid] && e.pending[ana.mid], `B: filing it is not approving it, for the commissioner either (${c.error || "filed"})`);
  const y = await adm("result.confirm", { eventId: NOW.id, memberId: ana.mid, ifRev: e.rev }); e = await ev(NOW); ok(y.ok && e.results[ana.mid]?.assisted === true && !e.pending?.[ana.mid], `B: the commissioner's explicit yes counts it, still marked (${y.error || ""})`);
  const BC = await mk({ noClubAssist: true }, "Ben Ross", 5), b = await file(ben, BC, NOW); e = await ev(NOW); ok(b.ok && b.matched === 1 && !b.assisted?.length && e.results[ben.mid] && !e.results[ben.mid].assisted, `B: a round started as competitive counts at once (${b.error || ""})`); }
// ---- C ----
{ const c1 = await mk({ noClubAssist: true }, "Ben Ross", 5), p1 = await mk({}, "Ben Ross", 4), p2 = await mk({}, "Ana Ruiz", 4); const a = await file(ben, c1, AHEAD); ok(a.ok && a.timing === "advance" && a.matched === 1, `C: a competitive round played ahead of the week counts (${a.error || a.timing})`); const b = await file(ben, p1, PAST); ok(b.ok && b.timing === "makeup" && b.assisted?.length === 1 && !(await ev(PAST)).results[ben.mid], `C: a makeup played with suggestions waits (${b.error || b.timing})`);
  const s = await post(`/api/league/${L}/start`, ana, { eventId: AHEAD.id }, ana.h); const rs = s.roundCode ? await st(s.roundCode) : null; ok(rs?.lgStart?.code === L && rs.noClubAssist === true, `C: a round started from the week is distances only, played ahead too (${s.error || ""})`);
// ---- D ----
  const on = await adm("season.save", { season: { ...season, id: sid, play: { ...season.play, clubAssist: true } } }); ok(on.ok && on.seasons.find((x) => x.id === sid).play.clubAssist === true && rs.noClubAssist === true, "D: the commissioner can allow suggestions; a round already under way keeps the rule it began with");
  ok((await st(s.roundCode)).noClubAssist === true, "D: (that round, read again)"); const a2 = await file(ana, p2, PAST); ok(a2.ok && a2.matched === 1 && !(await ev(PAST)).results[ana.mid].assisted, `D: then an ordinary round counts like any other (${a2.error || ""})`); const s2 = await post(`/api/league/${L}/start`, ben, { eventId: (await evt(day(1))).id }, ben.h), r2 = s2.roundCode ? await st(s2.roundCode) : null; ok(r2 && r2.noClubAssist === false && !R.adviceRestricted(r2), `D: and the week's own round has suggestions (${s2.error || ""})`); }
// ---- E ----
ok(!R.playedWithAdvice({ lgStart: null }) && !R.adviceRestricted({}) && R.adviceRestricted({ lgStart: { code: "L" } }), "E: a round from before this was recorded is not called assisted, and keeps the rule it had");
// ---- F ---- Package 15: the Competitive round switch is gone from the start form, so a round is made without the field, as
// Quick always did. What is recorded is the server's to say (B above files such a round: it is held, whoever files it).
{ for (const [w, x] of [["nothing", {}], ["null", { noClubAssist: null }], ["text", { noClubAssist: "true" }], ["0", { noClubAssist: 0 }]]) { const r = await mk(x, "Ben Ross", 4), s = await st(r.code); r.w.close(); ok(s.noClubAssist === false && R.playedWithAdvice(s), `F: ${w} said about it: on record as a round with suggestions (${s.noClubAssist})`); } }
for (const r of [PLAIN, COMP]) r.w.close();
console.log(`\nP13 competitive rounds: ${PASS} passed, ${FAIL} failed`); await K.stop(); process.exit(FAIL ? 1 : 0);
