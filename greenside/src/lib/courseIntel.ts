// Package 16 — Course Intelligence: what a club may learn about its course from golf it runs. Pure (no DOM, no storage);
// the Worker calls it, the answer holds totals only. Unit-tested in worker/p16_intel_test.mjs.
//
// Whose golf
//   - SCORES and statistics: only the club's own events. A club outing or tournament is on its board already; a club league
//     gives the cards filed in a week the league has made final. Nothing else.
//   - A round shared with the club for pace ("never names, scores or locations") gives pace and is counted as a shared
//     round. Its scores are never read here. The same goes for a Ryder Cup: match play has conceded holes, so it counts as
//     an event and never as scoring.
//   - Simulated activity of the test club is left out.
// What is compared with what
//   - One course and one layout at a time, by the shared identity rules (lib/playedLayout): the catalog id with merges
//     resolved, else name AND town; named nines by name. A round whose course or nines cannot be established stays on its
//     own: not with another of that name, not with another round of its tournament, not with another group of its league week.
//   - Own ball only (paceReport.eligibleCards): no scramble, no foursomes, no team card, at least half the holes.
//   - Round averages come from complete cards only. Over or under par is always against the par of the golfer's own tee.
//   - A card counts once it is complete or its event is a day old, and once however many events it was entered in.
// How much is enough
//   - EVERY scoring figure (score, hole, fairways, greens, putts, tee, handicap range, period) needs MIN.cards different
//     rounds (one golfer's card each) by MIN.golfers different golfers that hold that very thing. Fourteen fairways are one
//     round. Below that the answer says how many rounds there are and gives no figure.
//   - Not recorded is not counted: fairways, greens and putts are out of the results recorded, however many rounds.
// What a filter covers
//   - Course, layout and event or format apply to every figure, the pace included. The one exception is the list of the
//     club's activity (`events`), which is always everything in the period, and the screen says so.
//   - An event without scorecards of its own (a scramble, a Ryder Cup) can be chosen like any other: `without` says why it
//     has no figures.
import { fairwayOf } from "./fairway";
import { hcpUnset } from "./hcp";
import { normSource, SOURCE_LABEL, type PaceSettings, type PaceSource } from "./pace";
import type { FieldRound } from "./paceField";
import { buildPaceReport, eligibleCards } from "./paceReport";
import { courseIdent, nameTown, normNine, playedLayout, type PlayedHole, type PlayedLayout } from "./playedLayout";
import { validHoleStat } from "./statValidity";
import { holesFor } from "./teeCat.ts";

export const MIN = { cards: 5, golfers: 3 };
export type By = "day" | "week" | "month" | "season";
type HoleFact = { pid: string; num: number; nine: string; par: number; s: number; putts: number | null; gir: boolean | null; fw: ReturnType<typeof fairwayOf> };
export type Card = { src: PaceSource; event: string; ref: string; at: number; who: string; nm: string; course: string; label: string; where: string; layout: string; layoutLabel: string; lay: PlayedHole[]; tee: string; hcp: number | null; size: number; holes: HoleFact[] };
export type IntelRoundIn = FieldRound & { ended?: boolean; simulated?: boolean; _ids?: Record<string, string>; _club?: boolean };
/** A final league week, as the League object gives it to the Worker (worker/League.ts /__cards). */
export type LeagueWeek = { league: string; name: string; event: string; at: number; field: number; courseId: string | null; courseName: string; courseWhere?: string; layout?: string | null; nines?: string[] | null; cards: { ref: string; who: string; nm: string; tee: string; hcp: number | null; nums: number[]; pars: number[]; scores: (number | null)[]; courseName?: string; played?: { courseId: string | null; where: string; layout: string | null; nines: string[] | null } | null }[] };
export type IntelQuery = { from: number; to: number; tz?: string; course?: string; layout?: string; src?: PaceSource | ""; event?: string; by?: By };

const DAY = 86400000, norm = (v: unknown) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const r1 = (x: number) => Math.round(x * 10) / 10, r2 = (x: number) => Math.round(x * 100) / 100;
const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
/** Where a round belongs. What cannot be established belongs to that one round ("u:<round>"): the rounds of one event may
 *  well have been played on different courses or nines, so sharing an event proves nothing. */
function placeOf(st: any, round: string, canon: Record<string, string>, nines: Record<string, number>): { course: string; label: string; where: string; layout: string; layoutLabel: string; L: PlayedLayout } {
  const c = courseIdent(st, canon), L = playedLayout(st, c.key.startsWith("c:") ? nines[c.key.slice(2)] || 0 : 0), none = L.key === "none";
  return { course: c.known ? c.key : "u:" + round, label: String(st?.courseName || "Course"), where: String(st?.courseWhere || ""), layout: none ? "" : L.known ? L.key : "u:" + round, layoutLabel: L.label, L };
}
const eventOf = (r: IntelRoundIn) => String(r.state?.tourParent || r.code); // a tournament's later rounds are the same event
const whenOf = (r: IntelRoundIn) => Number(r.startsAt) || Number(r.createdAt) || Number(r.state?.createdAt) || 0;

/** The cards of the club's own outings and tournaments. */
export function cardsOf(rounds: IntelRoundIn[], canon: Record<string, string>, now: number, nines: Record<string, number> = {}): Card[] {
  const out: Card[] = [];
  for (const r of rounds) {
    const st: any = r.state || {}, src = normSource(r.src);
    if (r.paceOnly || r.simulated || r._club || (src !== "outing" && src !== "tournament")) continue;
    const event = eventOf(r), at0 = placeOf(st, r.code, canon, nines), L = at0.L, at = whenOf(r), over = !!r.ended || at < now - DAY; if (!L.holes.length) continue;
    for (const c of eligibleCards(r)) {
      const p = (st.players || []).find((x: any) => x.id === c.pid) || {}, own = holesFor<any>(st, c.pid), stats = st.stats?.[c.pid] || {}, holes: HoleFact[] = [];
      L.holes.forEach((h, i) => {
        const s = c.scores[String(h.num)], par = Number(own[i]?.par); if (s == null || !(par >= 3 && par <= 6)) return;
        const v = validHoleStat(s, stats[h.num]), cell = v.cell || {}, putts = v.putts;
        holes.push({ pid: h.pid, num: h.num, nine: h.nine, par, s, putts, gir: putts == null ? null : s - putts <= par - 2, fw: par >= 4 ? fairwayOf(cell) : null });
      });
      if (!holes.length || (holes.length < L.holes.length && !over)) continue;
      const pc = st.playerCards?.[c.pid];
      // A golfer without a name is one of the event's players, not a new person every time.
      out.push({ src, event, ref: `${r.code}:${c.pid}`, at, who: r._ids?.[c.pid] || "n:" + (norm(p.name) || c.pid), nm: norm(p.name) || c.pid, course: at0.course, label: at0.label, where: at0.where,
        layout: at0.layout, layoutLabel: at0.layoutLabel, lay: L.holes, tee: pc?.tee || p.tee || st.teeName || "", hcp: p.hcp == null || hcpUnset(p) ? null : Number(p.hx ?? p.hcp), size: L.holes.length, holes });
    }
  }
  return out;
}
const weekPlace = (w: LeagueWeek, c?: LeagueWeek["cards"][number]) => ({ courseId: c?.played?.courseId || w.courseId, courseName: w.courseName || c?.courseName, courseWhere: w.courseWhere || c?.played?.where, courseLayout: c?.played?.layout || w.layout, nines: c?.played?.nines || w.nines, course: c ? c.nums.map((num, i) => ({ num, par: c.pars[i] })) : [] });
/** The cards of final weeks of the club's own leagues. A card also entered in a club outing is already there. */
export function leagueCards(weeks: LeagueWeek[], canon: Record<string, string>, have: Card[], nines: Record<string, number> = {}): Card[] {
  const seen = new Set(have.map((c) => c.ref)), out: Card[] = [];
  for (const w of weeks) for (const c of w.cards) {
    if (seen.has(c.ref)) continue; seen.add(c.ref);
    // The course and nines of the round itself; a card filed before those were kept has the week's.
    const at = placeOf(weekPlace(w, c), `${w.event}:${c.ref.split(":")[0]}`, canon, nines), L = at.L, holes: HoleFact[] = [];
    L.holes.forEach((h, i) => { const s = Number(c.scores[i]); if (Number.isInteger(s) && s >= 1 && s <= 20 && h.par >= 3 && h.par <= 6) holes.push({ pid: h.pid, num: h.num, nine: h.nine, par: h.par, s, putts: null, gir: null, fw: null }); });
    if (holes.length * 2 < L.holes.length || !holes.length) continue;
    out.push({ src: "league", event: w.event, ref: c.ref, at: w.at, who: c.who || "n:" + norm(c.nm), nm: norm(c.nm) || c.ref, course: at.course, label: at.label, where: at.where, layout: at.layout, layoutLabel: at.layoutLabel, lay: L.holes, tee: c.tee, hcp: c.hcp, size: L.holes.length, holes });
  }
  return out;
}

/** n: what it was worked out from (rounds, tee shots, holes). rounds: how many different cards those came from. */
export type Fig = { n: number; rounds: number; golfers: number; enough: boolean; value: number | null };
type Who = { size: number };
const enoughOf = (rounds: number, golfers: number) => rounds >= MIN.cards && golfers >= MIN.golfers;
const fig = (n: number, rounds: number, who: Who, value: () => number): Fig => { const enough = n > 0 && enoughOf(rounds, who.size); return { n, rounds, golfers: who.size, enough, value: enough ? value() : null }; };
// The same person can be signed in for one event and typed in for another: the smaller of the two counts is the safe one.
const people = (cs: { who: string; nm: string }[]): Who => ({ size: Math.min(new Set(cs.map((c) => c.who)).size, new Set(cs.map((c) => c.nm)).size) });
const toPar = (c: Card) => sum(c.holes, (h) => h.s - h.par), gross = (c: Card) => sum(c.holes, (h) => h.s), full = (c: Card) => c.holes.length === c.size;
type HX = HoleFact & { who: string; nm: string; ref: string };
const cardsIn = (hs: HX[]) => new Set(hs.map((h) => h.ref)).size;
/** Share or average over the holes that recorded it. */
const over = (hs: HX[], has: (h: HX) => boolean, val: (h: HX) => number) => { const a = hs.filter(has); return fig(a.length, cardsIn(a), people(a), () => r2(sum(a, val) / a.length)); };
const statsOf = (hs: HX[]) => ({ fairways: over(hs, (h) => h.fw != null, (h) => (h.fw === "hit" ? 1 : 0)), greens: over(hs, (h) => h.gir != null, (h) => (h.gir ? 1 : 0)), putts: over(hs, (h) => h.putts != null, (h) => h.putts as number), threePutts: over(hs, (h) => h.putts != null, (h) => ((h.putts as number) >= 3 ? 1 : 0)) });
const flat = (cs: Card[]): HX[] => cs.flatMap((c) => c.holes.map((h) => ({ ...h, who: c.who, nm: c.nm, ref: c.ref })));

export const HCP_BANDS: { label: string; lo: number; hi: number }[] = [{ label: "Under 10", lo: -99, hi: 9.99 }, { label: "10 to 18", lo: 10, hi: 18.99 }, { label: "19 to 28", lo: 19, hi: 28.99 }, { label: "29 and over", lo: 29, hi: 999 }];
const slice = (label: string, cs: Card[]) => { const f = cs.filter(full), w = people(f); return { label, cards: cs.length, golfers: people(cs).size, avgToPar: fig(f.length, f.length, w, () => r1(sum(f, toPar) / f.length)), avgGross: fig(f.length, f.length, w, () => r1(sum(f, gross) / f.length)) }; };

/** The period a moment belongs to, on the club's own calendar. */
export function bucketOf(at: number, by: By, tz?: string): { key: string; label: string } {
  let y = 0, m = 0, d = 0;
  const parts = (zone?: string) => { for (const x of new Intl.DateTimeFormat("en-US", { timeZone: zone || "UTC", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(at)) { if (x.type === "year") y = +x.value; else if (x.type === "month") m = +x.value; else if (x.type === "day") d = +x.value; } };
  try { parts(tz); } catch { parts(); }
  const p2 = (n: number) => String(n).padStart(2, "0"), txt = (t: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(t), day = Date.UTC(y, m - 1, d);
  if (by === "month") return { key: `${y}-${p2(m)}`, label: txt(day, { month: "short", year: "numeric" }) };
  if (by === "season") { const s = Math.floor((m % 12) / 3), start = Date.UTC(m === 12 ? y : s === 0 ? y - 1 : y, s === 0 ? 11 : s * 3 - 1, 1), e = new Date(start); e.setUTCMonth(e.getUTCMonth() + 2); return { key: new Date(start).toISOString().slice(0, 7), label: `${txt(start, { month: "short" })} to ${txt(+e, { month: "short", year: "numeric" })}` }; }
  const t = by === "week" ? day - ((new Date(day).getUTCDay() + 6) % 7) * DAY : day;
  return { key: new Date(t).toISOString().slice(0, 10), label: txt(t, { month: "short", day: "numeric" }) };
}

const KEY = /^(c:[\w~-]{1,64}|n:[^<>]{1,200}|u:[\w:.-]{1,80}|\d{1,2}h:[\d,-]{1,120})$/;
export function buildCourseIntel(input: { rounds: IntelRoundIn[]; weeks: LeagueWeek[]; canon?: Record<string, string>; nines?: Record<string, number>; pace: PaceSettings; now: number }, q: IntelQuery) {
  const canon = input.canon || {}, nines = input.nines || {}, inRange = (t: number) => t >= q.from && t <= q.to, by: By = q.by || "week";
  const rounds = input.rounds.filter((r) => !r.simulated && inRange(whenOf(r))), weeks = input.weeks.filter((w) => inRange(w.at));
  const own = cardsOf(rounds, canon, input.now, nines), all0 = [...own, ...leagueCards(weeks, canon, own, nines)];
  const isOwn = (r: IntelRoundIn) => !r.paceOnly || (!!r._club && normSource(r.src) === "cup"); // a club league in play is counted by its final weeks
  const rc0 = rounds.map((r) => { const { L, ...p } = placeOf(r.state, r.code, canon, nines); return { r, ...p, lay: L.holes, src: normSource(r.src), event: eventOf(r), own: isOwn(r) }; }).filter((x) => x.own || !(x.course.startsWith("u:") || x.layout.startsWith("u:"))); // a shared round that cannot be placed is only counted
  // A round without a catalog id joins the ONE course played under exactly its name and its town. A name alone never does.
  const ids = new Map<string, Set<string>>(); for (const c of [...all0, ...rc0]) if (c.course.startsWith("c:")) { const k = nameTown(c.label, c.where); if (k) (ids.get(k) || ids.set(k, new Set()).get(k)!).add(c.course); }
  const joined = <T extends { course: string; label: string; where: string }>(c: T): T => { const s = c.course.startsWith("n:") ? ids.get(nameTown(c.label, c.where)) : null; return s && s.size === 1 ? { ...c, course: [...s][0] } : c; };
  const all = all0.map(joined), rc = rc0.map(joined), wk = weeks.map((w) => { const p = placeOf(weekPlace(w), w.event, canon, nines); return joined({ course: p.course, label: p.label, where: p.where, event: w.event }); });

  // ---- what can be chosen (only what has something in it) ---------------------------------------------------------
  const opts = <K extends string>(rows: { k: K; label: string; n: number; more?: string }[]) => { const m = new Map<K, { key: K; label: string; n: number; more: string }>(); for (const x of rows) if (x.k) { const o = m.get(x.k); if (o) { o.n += x.n; o.more ||= x.more || ""; } else m.set(x.k, { key: x.k, label: x.label, n: x.n, more: x.more || "" }); }
    const l = [...m.values()], twice = new Set(l.map((x) => x.label).filter((v, i, a) => a.indexOf(v) !== i)); // two of one name are told apart
    return l.map(({ more, ...x }) => (twice.has(x.label) && more ? { ...x, label: `${x.label} (${more})` } : x)).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)); };
  // What was asked for stays chosen when the period has nothing for it: another course's figures never take its place.
  const keep = (want: string | undefined, list: { key: string }[]) => (want && (list.some((x) => x.key === want) || KEY.test(want)) ? want : list[0]?.key || "");
  const names = new Map<string, string>(), days = new Map<number, string>(), day = (t: number) => days.get(t) ?? days.set(t, bucketOf(t, "day", q.tz).label).get(t)!, whens = new Map<string, number>();
  for (const x of rc) if (x.own) { if (!names.has(x.event) || x.r.code === x.event) names.set(x.event, x.src === "cup" ? "Ryder Cup" : x.r.name || x.event); whens.set(x.event, Math.max(whens.get(x.event) || 0, whenOf(x.r))); }
  for (const w of weeks) { names.set(w.event, w.name); whens.set(w.event, w.at); }
  // A round that stays on its own is told apart by its own name and day. One group's league round can never hold enough
  // golfers for a figure: it is counted in the club's activity and is not offered here, unless there is nothing else.
  const rn = new Map(rc.map((x) => [x.r.code, x.r.name || ""])), lone = (event: string, code: string, at: number) => [rn.get(code) || names.get(event), day(at)].filter(Boolean).join(", ");
  const held = new Map<string, number>(); for (const c of all) for (const k of new Set([c.course, c.layout])) held.set(k, (held.get(k) || 0) + 1);
  const thin = (c: Card, k: string) => c.src === "league" && k.startsWith("u:") && held.get(k)! < MIN.cards, orOne = <T,>(l: T[], few: T[]) => (l.length ? l : few.slice(0, 1));
  const courses = opts([...orOne(all.filter((c) => !thin(c, c.course)), rc.length ? [] : all).map((c) => ({ k: c.course, label: c.label, n: 1, more: c.course.startsWith("u:") ? lone(c.event, c.ref.split(":")[0], c.at) : c.where })), ...rc.map((x) => ({ k: x.course, label: x.label, n: 0, more: x.course.startsWith("u:") ? lone(x.event, x.r.code, whenOf(x.r)) : x.where }))]);
  const course = keep(q.course, courses);
  const atC = all.filter((c) => c.course === course), rcC = rc.filter((x) => x.course === course);
  const layouts = opts([...orOne(atC.filter((c) => !thin(c, c.layout)), rcC.length ? [] : atC).map((c) => ({ k: c.layout, label: c.layoutLabel, n: 1, more: lone(c.event, c.ref.split(":")[0], c.at) })), ...rcC.map((x) => ({ k: x.layout, label: x.layoutLabel, n: 0, more: lone(x.event, x.r.code, whenOf(x.r)) }))]);
  const layout = keep(q.layout, layouts), src = q.src || "", inSrc = (s: PaceSource) => !src || s === src;
  const atL = atC.filter((c) => c.layout === layout), rcL = rcC.filter((x) => x.layout === layout), ev1 = (e: string) => ({ k: e, label: names.get(e) || e, more: whens.has(e) ? day(whens.get(e)!) : "" });
  const events = opts([...atL.map((c) => ({ ...ev1(c.event), n: 1 })), ...rcL.filter((x) => x.own).map((x) => ({ ...ev1(x.event), n: 0 })), ...wk.filter((w) => w.course === course && !all.some((c) => c.event === w.event && !thin(c, c.layout))).map((w) => ({ ...ev1(w.event), n: 0 }))]);
  const event = q.event && (events.some((e) => e.key === q.event) || names.has(q.event)) ? q.event : "";
  const picked = (x: { src: PaceSource; event: string }) => inSrc(x.src) && (!event || x.event === event), cs = atL.filter(picked), hs = flat(cs), done = cs.filter(full), rcS = rcL.filter(picked);

  // ---- holes, with the pace of the same course and layout ---------------------------------------------------------
  const samePid = (p: string) => { const i = p.lastIndexOf(":"); return i < 0 ? p : normNine(p.slice(0, i)) + p.slice(i); };
  const pr = buildPaceReport(rcS.map((x) => ({ ...x.r, facility: "x", state: { ...x.r.state, course: (x.r.state?.course || []).map((h: any, i: number) => ({ ...h, nine: x.lay[i]?.nine || undefined })) } })), input.pace, [], { from: q.from, to: q.to });
  const layoutHoles = rcS[0]?.lay || cs[0]?.lay || rcL[0]?.lay || atL[0]?.lay || [];
  const holes = layoutHoles.map((h) => {
    const mine = hs.filter((x) => x.pid === h.pid), w = people(mine), n = mine.length, rds = cardsIn(mine), share = (f: (d: number) => boolean) => r2(mine.filter((x) => f(x.s - x.par)).length / n);
    const pars = [...new Set(mine.map((x) => x.par))].sort(), p = pr.holes.find((x) => samePid(x.pid) === h.pid), b = pr.bottlenecks.find((x) => samePid(x.pid) === h.pid), enough = enoughOf(rds, w.size);
    return { pid: h.pid, num: h.num, nine: h.nine, par: pars.length ? pars.join(" / ") : String(h.par || ""), cards: rds, golfers: w.size, enough, avg: enough ? r2(sum(mine, (x) => x.s) / n) : null, vsPar: enough ? r2(sum(mine, (x) => x.s - x.par) / n) : null,
      dist: enough ? { birdie: share((d) => d <= -1), par: share((d) => d === 0), bogey: share((d) => d === 1), double: share((d) => d >= 2) } : null, ...statsOf(mine),
      pace: p && p.n >= 3 ? { n: p.n, min: p.medianMin, target: p.expectedMin, over: p.overMin, waitShare: p.waitShare } : null, waits: b ? { events: b.events, groups: b.waits, min: b.medianWaitMin } : null };
  });
  const ranked = holes.filter((h) => h.enough).sort((a, b) => b.vsPar! - a.vsPar! || a.num - b.num), some = ranked.length >= 6;
  const hardest = some ? ranked.slice(0, 3) : [], easiest = some ? [...ranked].reverse().slice(0, 3) : [], ref = (h: (typeof holes)[number]) => ({ pid: h.pid, num: h.num, nine: h.nine, vsPar: h.vsPar });
  // A hole worth a look: groups are slow or wait there, or it is among the hardest and gives up many doubles.
  const attention = holes.map((h) => { const why: string[] = [];
    if (h.waits && h.waits.groups >= 3) why.push(`${h.waits.groups} groups waited${h.waits.min != null ? `, about ${Math.round(h.waits.min)} min each` : ""}${h.waits.events > 1 ? `, in ${h.waits.events} events` : ""}`);
    if (h.pace && h.pace.over != null && h.pace.over >= 2) why.push(`${h.pace.over.toFixed(1)} min over its target time`);
    if (hardest.includes(h) && h.dist!.double >= 0.25) why.push(`${Math.round(h.dist!.double * 100)}% make double bogey or worse`);
    return { pid: h.pid, num: h.num, nine: h.nine, why, w: (h.waits?.groups || 0) + (h.pace?.over || 0) * 2 + (h.dist?.double || 0) * 4 }; }).filter((x) => x.why.length).sort((a, b) => b.w - a.w).slice(0, 4).map(({ w: _w, ...x }) => x);

  // ---- through the season -------------------------------------------------------------------------------------------
  const buckets = new Map<string, { label: string; cs: Card[] }>();
  const when = new Map<number, { key: string; label: string }>(); // one event, one moment: its date is worked out once, not for every card
  for (const c of cs) { const b = when.get(c.at) || when.set(c.at, bucketOf(c.at, by, q.tz)).get(c.at)!; (buckets.get(b.key) || buckets.set(b.key, { label: b.label, cs: [] }).get(b.key)!).cs.push(c); }
  const trend = [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-24).map(([key, b]) => { const { label, ...s } = slice(b.label, b.cs); return { key, label, ...s }; });

  // ---- activity: who entered and who has scores (counts). ALWAYS everything the club ran in the period: no other filter ---------
  type Ev = { type: PaceSource; name: string; at: number; field: Set<string>; played: Set<string>; finished: Set<string>; rounds: number };
  const evs = new Map<string, Ev>();
  for (const r of rounds) {
    const type = normSource(r.src); if (!isOwn(r) || type === "league") continue; // a league is counted by its final weeks
    // A tournament's later rounds and a Ryder Cup's sessions are parts of one event.
    const key = eventOf(r), e = evs.get(key) || evs.set(key, { type, name: "", at: 0, field: new Set(), played: new Set(), finished: new Set(), rounds: 0 }).get(key)!;
    if (!e.name || key === r.code) e.name = type === "cup" ? "Ryder Cup" : r.name || r.code; e.at = Math.max(e.at, whenOf(r)); e.rounds++;
    const size = (r.state?.course || []).length;
    for (const p of r.state?.players || []) {
      const id = type === "cup" ? String(p.id).slice(String(p.group ?? "").length + 1) : String(p.id); if (type === "cup" && /^[AB]?$/.test(id)) continue; // a team ball has no golfer of its own
      const row = (o: any) => Object.values(o || {}).filter((v) => v != null).length, thru = Math.max(row(r.state?.scores?.[p.id]), row(r.state?.teamScores?.[String(p.group ?? "")]));
      e.field.add(id); if (thru) e.played.add(id); if (size && thru >= size) e.finished.add(id);
    }
  }
  const ev: { type: PaceSource; name: string; at: number; field: number; played: number; finished: number; rounds: number }[] = [...evs.values()].map((e) => ({ ...e, field: e.field.size, played: e.played.size, finished: e.finished.size }));
  for (const w of weeks) ev.push({ type: "league", name: w.name, at: w.at, field: w.field, played: w.cards.length, finished: w.cards.filter((c) => c.scores.length > 0 && c.scores.every((s) => s != null)).length, rounds: 1 });
  const list = ev.sort((a, b) => b.at - a.at), shared = rounds.filter((r) => r.paceOnly && !r._club).length;
  // Own events in this choice that can never give a golfer's own card: said, so an empty average is explained.
  const ownS = rcS.filter((x) => x.own), isTeam = (r: IntelRoundIn) => (r.state?.teamMode === "scramble" || Object.values(r.state?.teamScores || {}).some((t: any) => Object.keys(t || {}).length)), without = { team: new Set(ownS.filter((x) => x.src !== "cup" && isTeam(x.r)).map((x) => x.event)).size, cup: new Set(ownS.filter((x) => x.src === "cup").map((x) => x.event)).size };
  const tees = opts(cs.map((c) => ({ k: c.tee || "-", label: c.tee || "Tee not recorded", n: 1 }))).map((t) => slice(t.label, cs.filter((c) => (c.tee || "-") === t.key)));
  const bands = [...HCP_BANDS.map((b) => slice(b.label, cs.filter((c) => c.hcp != null && c.hcp >= b.lo && c.hcp <= b.hi))), slice("No handicap", cs.filter((c) => c.hcp == null))].filter((b) => b.cards);
  const { label: _l, ...total } = slice("", cs);
  return {
    min: MIN, by, chosen: { course, layout, src, event }, options: { courses, layouts, events, sources: opts([...atL.map((c) => ({ k: c.src, label: SOURCE_LABEL[c.src], n: 1 })), ...rcL.map((x) => ({ k: x.src, label: SOURCE_LABEL[x.src], n: 0 }))]) },
    summary: { ...total, complete: done.length, holes: hs.length, perHole: fig(hs.length, cs.length, people(cs), () => r2(sum(hs, (h) => h.s - h.par) / hs.length)), ...statsOf(hs) },
    pace: { n: pr.rounds.n, conf: pr.rounds.conf, medianMin: pr.rounds.medianMin, targetMin18: pr.rounds.targetMin18, waitMin: pr.playWait.medianWaitMin, waitN: pr.playWait.n, byWeek: !(event && weeks.some((w) => w.event === event)) },
    holes, hardest: hardest.map(ref), easiest: easiest.map(ref), attention, tees, bands, trend,
    events: { total: list.length, byType: opts(list.map((e) => ({ k: e.type, label: SOURCE_LABEL[e.type], n: 1 }))), entered: sum(list, (e) => e.field), played: sum(list, (e) => e.played), list: list.slice(0, 30), shared }, without,
  };
}
export type CourseIntel = ReturnType<typeof buildCourseIntel>;
