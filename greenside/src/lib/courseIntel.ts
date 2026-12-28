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
//   - One course (catalog identity, merges resolved) and one layout at a time. Never two courses or two layouts together.
//   - Own ball only (paceReport.eligibleCards): no scramble, no foursomes, no team card, at least half the holes.
//   - Round averages come from complete cards only. Over or under par is always against the par of the golfer's own tee.
//   - A card counts once it is complete or its event is a day old, and once however many events it was entered in.
// How much is enough
//   - A figure needs MIN.cards cards by MIN.golfers different golfers, and statistics as many recorded results. Below that
//     the answer says how many there are and gives no figure.
//   - Not recorded is not counted: fairways, greens and putts have their own denominators.
import { fairwayOf } from "./fairway";
import { hcpUnset } from "./hcp";
import { layoutOf, normSource, SOURCE_LABEL, type PaceSettings, type PaceSource } from "./pace";
import type { FieldRound } from "./paceField";
import { buildPaceReport, eligibleCards } from "./paceReport";
import { validHoleStat } from "./statValidity";
import { holesFor } from "./teeCat.ts";

export const MIN = { cards: 5, golfers: 3 };
export type By = "day" | "week" | "month" | "season";
type HoleFact = { pid: string; num: number; nine: string; par: number; s: number; putts: number | null; gir: boolean | null; fw: ReturnType<typeof fairwayOf> };
export type Card = { src: PaceSource; event: string; ref: string; at: number; who: string; nm: string; course: string; label: string; layout: string; tee: string; hcp: number | null; size: number; holes: HoleFact[] };
export type IntelRoundIn = FieldRound & { ended?: boolean; simulated?: boolean; _ids?: Record<string, string>; _club?: boolean };
/** A final league week, as the League object gives it to the Worker (worker/League.ts /__cards). */
export type LeagueWeek = { league: string; name: string; event: string; at: number; field: number; courseId: string | null; courseName: string; cards: { ref: string; who: string; nm: string; tee: string; hcp: number | null; nums: number[]; pars: number[]; scores: (number | null)[]; courseName?: string }[] };
export type IntelQuery = { from: number; to: number; tz?: string; course?: string; layout?: string; src?: PaceSource | ""; event?: string; by?: By };

const DAY = 86400000, norm = (v: unknown) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const r1 = (x: number) => Math.round(x * 10) / 10, r2 = (x: number) => Math.round(x * 100) / 100;
const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
export const courseKey = (id: unknown, name: unknown, where: unknown, canon: Record<string, string>) => (id ? "c:" + (canon[String(id)] || String(id)) : norm(name) ? `n:${norm(name)}|${norm(where)}` : "");
const whenOf = (r: IntelRoundIn) => Number(r.startsAt) || Number(r.createdAt) || Number(r.state?.createdAt) || 0;

/** The cards of the club's own outings and tournaments. */
export function cardsOf(rounds: IntelRoundIn[], canon: Record<string, string>, now: number): Card[] {
  const out: Card[] = [];
  for (const r of rounds) {
    const st: any = r.state || {}, src = normSource(r.src);
    if (r.paceOnly || r.simulated || r._club || (src !== "outing" && src !== "tournament")) continue;
    const L = layoutOf(st.course), at = whenOf(r), over = !!r.ended || at < now - DAY; if (!L.holes.length) continue;
    for (const c of eligibleCards(r)) {
      const p = (st.players || []).find((x: any) => x.id === c.pid) || {}, own = holesFor<any>(st, c.pid), stats = st.stats?.[c.pid] || {}, holes: HoleFact[] = [];
      L.holes.forEach((h, i) => {
        const s = c.scores[String(h.num)], par = Number(own[i]?.par); if (s == null || !(par >= 3 && par <= 6)) return;
        const v = validHoleStat(s, stats[h.num]), cell = v.cell || {}, putts = v.putts;
        holes.push({ pid: h.pid, num: h.num, nine: h.nine, par, s, putts, gir: putts == null ? null : s - putts <= par - 2, fw: par >= 4 ? fairwayOf(cell) : null });
      });
      if (!holes.length || (holes.length < L.holes.length && !over)) continue;
      const pc = st.playerCards?.[c.pid];
      out.push({ src, event: r.code, ref: `${r.code}:${c.pid}`, at, who: r._ids?.[c.pid] || "n:" + (norm(p.name) || `${r.code}:${c.pid}`), nm: norm(p.name) || `${r.code}:${c.pid}`, course: courseKey(st.courseId, st.courseName, st.courseWhere, canon), label: st.courseName || "Course",
        layout: L.key, tee: pc?.tee || p.tee || st.teeName || "", hcp: p.hcp == null || hcpUnset(p) ? null : Number(p.hx ?? p.hcp), size: L.holes.length, holes });
    }
  }
  return out;
}
/** The cards of final weeks of the club's own leagues. A card also entered in a club outing is already there. */
export function leagueCards(weeks: LeagueWeek[], canon: Record<string, string>, have: Card[]): Card[] {
  const seen = new Set(have.map((c) => c.ref)), out: Card[] = [];
  for (const w of weeks) for (const c of w.cards) {
    if (seen.has(c.ref)) continue; seen.add(c.ref);
    const L = layoutOf(c.nums.map((num, i) => ({ num, par: c.pars[i] }))), holes: HoleFact[] = [];
    L.holes.forEach((h, i) => { const s = Number(c.scores[i]); if (Number.isInteger(s) && s >= 1 && s <= 20 && h.par >= 3 && h.par <= 6) holes.push({ pid: h.pid, num: h.num, nine: "", par: h.par, s, putts: null, gir: null, fw: null }); });
    if (holes.length * 2 < L.holes.length || !holes.length) continue;
    out.push({ src: "league", event: w.event, ref: c.ref, at: w.at, who: c.who || "n:" + norm(c.nm), nm: norm(c.nm) || c.ref, course: courseKey(w.courseId, w.courseName || c.courseName, "", canon), label: w.courseName || c.courseName || "Course", layout: L.key, tee: c.tee, hcp: c.hcp, size: L.holes.length, holes });
  }
  return out;
}

export type Fig = { n: number; golfers: number; enough: boolean; value: number | null };      // n: what it was worked out from
type Who = { size: number };
const fig = (n: number, who: Who, value: () => number): Fig => { const enough = n >= MIN.cards && who.size >= MIN.golfers; return { n, golfers: who.size, enough, value: enough ? value() : null }; };
// The same person can be signed in for one event and typed in for another: the smaller of the two counts is the safe one.
const people = (cs: { who: string; nm: string }[]): Who => ({ size: Math.min(new Set(cs.map((c) => c.who)).size, new Set(cs.map((c) => c.nm)).size) });
const toPar = (c: Card) => sum(c.holes, (h) => h.s - h.par), gross = (c: Card) => sum(c.holes, (h) => h.s), full = (c: Card) => c.holes.length === c.size;
type HX = HoleFact & { who: string; nm: string };
/** Share or average over the holes that recorded it. */
const over = (hs: HX[], has: (h: HX) => boolean, val: (h: HX) => number) => { const a = hs.filter(has); return fig(a.length, people(a), () => r2(sum(a, val) / a.length)); };
const statsOf = (hs: HX[]) => ({ fairways: over(hs, (h) => h.fw != null, (h) => (h.fw === "hit" ? 1 : 0)), greens: over(hs, (h) => h.gir != null, (h) => (h.gir ? 1 : 0)), putts: over(hs, (h) => h.putts != null, (h) => h.putts as number), threePutts: over(hs, (h) => h.putts != null, (h) => ((h.putts as number) >= 3 ? 1 : 0)) });
const flat = (cs: Card[]): HX[] => cs.flatMap((c) => c.holes.map((h) => ({ ...h, who: c.who, nm: c.nm })));

export const HCP_BANDS: { label: string; lo: number; hi: number }[] = [{ label: "Under 10", lo: -99, hi: 9.99 }, { label: "10 to 18", lo: 10, hi: 18.99 }, { label: "19 to 28", lo: 19, hi: 28.99 }, { label: "29 and over", lo: 29, hi: 999 }];
const slice = (label: string, cs: Card[]) => { const f = cs.filter(full), w = people(f); return { label, cards: cs.length, golfers: people(cs).size, avgToPar: fig(f.length, w, () => r1(sum(f, toPar) / f.length)), avgGross: fig(f.length, w, () => r1(sum(f, gross) / f.length)) }; };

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

export function buildCourseIntel(input: { rounds: IntelRoundIn[]; weeks: LeagueWeek[]; canon?: Record<string, string>; pace: PaceSettings; now: number }, q: IntelQuery) {
  const canon = input.canon || {}, inRange = (t: number) => t >= q.from && t <= q.to, by: By = q.by || "week";
  const rounds = input.rounds.filter((r) => !r.simulated && inRange(whenOf(r))), weeks = input.weeks.filter((w) => inRange(w.at));
  const own = cardsOf(rounds, canon, input.now), all0 = [...own, ...leagueCards(weeks, canon, own)];
  // A round without a catalog id joins the one course of exactly its name; with two of that name it stays apart.
  const ids = new Map<string, Set<string>>(); for (const c of all0) if (c.course.startsWith("c:")) (ids.get(norm(c.label)) || ids.set(norm(c.label), new Set()).get(norm(c.label))!).add(c.course);
  const join = (key: string, label: string) => { const s = key.startsWith("n:") ? ids.get(norm(label)) : null; return s && s.size === 1 ? [...s][0] : key; };
  const all = all0.map((c) => ({ ...c, course: join(c.course, c.label) }));
  const rc = rounds.map((r) => ({ r, course: join(courseKey(r.state?.courseId, r.state?.courseName, r.state?.courseWhere, canon), r.state?.courseName), layout: layoutOf(r.state?.course).key, src: normSource(r.src) }));

  // ---- what can be chosen (only what has something in it) ---------------------------------------------------------
  const opts = <K extends string>(rows: { k: K; label: string; n: number }[]) => { const m = new Map<K, { key: K; label: string; n: number }>(); for (const x of rows) if (x.k) { const o = m.get(x.k); if (o) o.n += x.n; else m.set(x.k, { key: x.k, label: x.label, n: x.n }); } return [...m.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)); };
  const courses = opts([...all.map((c) => ({ k: c.course, label: c.label, n: 1 })), ...rc.map((x) => ({ k: x.course, label: x.r.state?.courseName || "Course", n: 0 }))]);
  const course = courses.find((c) => c.key === q.course)?.key || courses[0]?.key || "";
  const atC = all.filter((c) => c.course === course), rcC = rc.filter((x) => x.course === course);
  const layouts = opts([...atC.map((c) => ({ k: c.layout, label: layoutLabel(c.layout), n: 1 })), ...rcC.map((x) => ({ k: x.layout, label: layoutLabel(x.layout), n: 0 }))]).filter((l) => l.key !== "none");
  const layout = layouts.find((l) => l.key === q.layout)?.key || layouts[0]?.key || "";
  const src = q.src || "", inSrc = (s: PaceSource) => !src || s === src;
  const names = new Map<string, string>([...rounds.filter((r) => !r.paceOnly).map((r) => [r.code, r.name || r.code] as [string, string]), ...weeks.map((w) => [w.event, w.name] as [string, string])]);
  const events = opts(atC.filter((c) => c.layout === layout && inSrc(c.src)).map((c) => ({ k: c.event, label: names.get(c.event) || c.event, n: 1 })));
  const event = events.some((e) => e.key === q.event) ? q.event! : "";
  const cs = atC.filter((c) => c.layout === layout && inSrc(c.src) && (!event || c.event === event)), hs = flat(cs), done = cs.filter(full);

  // ---- holes, with the pace of the same course and layout ---------------------------------------------------------
  const pr = buildPaceReport(rcC.filter((x) => x.layout === layout && inSrc(x.src) && (!event || x.r.code === event)).map((x) => ({ ...x.r, facility: "x" })), input.pace, [], { from: q.from, to: q.to });
  const layoutHoles = layoutOf((rcC.find((x) => x.layout === layout)?.r.state?.course) || cs[0]?.holes.map((h) => ({ num: h.num, par: h.par }))).holes;
  const holes = layoutHoles.map((h) => {
    const mine = hs.filter((x) => x.pid === h.pid), w = people(mine), n = mine.length, share = (f: (d: number) => boolean) => r2(mine.filter((x) => f(x.s - x.par)).length / n);
    const pars = [...new Set(mine.map((x) => x.par))].sort(), p = pr.holes.find((x) => x.pid === h.pid), b = pr.bottlenecks.find((x) => x.pid === h.pid), enough = n >= MIN.cards && w.size >= MIN.golfers;
    return { pid: h.pid, num: h.num, nine: h.nine, par: pars.length ? pars.join(" / ") : String(h.par || ""), cards: n, golfers: w.size, enough, avg: enough ? r2(sum(mine, (x) => x.s) / n) : null, vsPar: enough ? r2(sum(mine, (x) => x.s - x.par) / n) : null,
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
  for (const c of cs) { const b = bucketOf(c.at, by, q.tz); (buckets.get(b.key) || buckets.set(b.key, { label: b.label, cs: [] }).get(b.key)!).cs.push(c); }
  const trend = [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-24).map(([key, b]) => { const { label, ...s } = slice(b.label, b.cs); return { key, label, ...s }; });

  // ---- events: who entered and who played (counts), everything the club runs in the period, whatever the course -----------------
  type Ev = { type: PaceSource; name: string; at: number; field: Set<string>; played: Set<string>; finished: Set<string>; rounds: number };
  const evs = new Map<string, Ev>();
  for (const r of rounds) {
    const type = normSource(r.src); if ((r.paceOnly && !r._club) || !inSrc(type) || type === "league") continue; // a league is counted by its final weeks
    // A tournament's later rounds and a Ryder Cup's sessions are parts of one event.
    const key = String(r.state?.tourParent || r.code), e = evs.get(key) || evs.set(key, { type, name: "", at: 0, field: new Set(), played: new Set(), finished: new Set(), rounds: 0 }).get(key)!;
    if (!e.name || key === r.code) e.name = type === "cup" ? "Ryder Cup" : r.name || r.code; e.at = Math.max(e.at, whenOf(r)); e.rounds++;
    const size = (r.state?.course || []).length;
    for (const p of r.state?.players || []) {
      const id = type === "cup" ? String(p.id).slice(String(p.group ?? "").length + 1) : String(p.id); if (type === "cup" && /^[AB]?$/.test(id)) continue; // a team ball has no golfer of its own
      const row = (o: any) => Object.values(o || {}).filter((v) => v != null).length, thru = Math.max(row(r.state?.scores?.[p.id]), row(r.state?.teamScores?.[String(p.group ?? "")]));
      e.field.add(id); if (thru) e.played.add(id); if (size && thru >= size) e.finished.add(id);
    }
  }
  const ev: { type: PaceSource; name: string; at: number; field: number; played: number; finished: number; rounds: number }[] = [...evs.values()].map((e) => ({ ...e, field: e.field.size, played: e.played.size, finished: e.finished.size }));
  if (inSrc("league")) for (const w of weeks) ev.push({ type: "league", name: w.name, at: w.at, field: w.field, played: w.cards.length, finished: w.cards.filter((c) => c.scores.length > 0 && c.scores.every((s) => s != null)).length, rounds: 1 });
  const list = ev.sort((a, b) => b.at - a.at), shared = rounds.filter((r) => r.paceOnly && !r._club).length;
  // Own events that can never give a golfer's own card: said, so an empty average is explained.
  const teamBall = rounds.filter((r) => !r.paceOnly && !r._club && (r.state?.teamMode === "scramble" || Object.values(r.state?.teamScores || {}).some((t: any) => Object.keys(t || {}).length))).length;
  const tees = opts(cs.map((c) => ({ k: c.tee || "-", label: c.tee || "Tee not recorded", n: 1 }))).map((t) => slice(t.label, cs.filter((c) => (c.tee || "-") === t.key)));
  const bands = [...HCP_BANDS.map((b) => slice(b.label, cs.filter((c) => c.hcp != null && c.hcp >= b.lo && c.hcp <= b.hi))), slice("No handicap", cs.filter((c) => c.hcp == null))].filter((b) => b.cards);
  const { label: _l, ...total } = slice("", cs);
  return {
    min: MIN, by, chosen: { course, layout, src, event }, options: { courses, layouts, events, sources: opts([...all.map((c) => ({ k: c.src, label: SOURCE_LABEL[c.src], n: 1 })), ...rc.map((x) => ({ k: x.src, label: SOURCE_LABEL[x.src], n: 0 }))]) },
    summary: { ...total, complete: done.length, holes: hs.length, perHole: fig(cs.length, people(cs), () => r2(sum(hs, (h) => h.s - h.par) / hs.length)), ...statsOf(hs) },
    pace: { n: pr.rounds.n, conf: pr.rounds.conf, medianMin: pr.rounds.medianMin, targetMin18: pr.rounds.targetMin18, waitMin: pr.playWait.medianWaitMin, waitN: pr.playWait.n },
    holes, hardest: hardest.map(ref), easiest: easiest.map(ref), attention, tees, bands, trend,
    events: { total: list.length, byType: opts(list.map((e) => ({ k: e.type, label: SOURCE_LABEL[e.type], n: 1 }))), entered: sum(list, (e) => e.field), played: sum(list, (e) => e.played), list: list.slice(0, 30), shared, teamBall },
  };
}
export type CourseIntel = ReturnType<typeof buildCourseIntel>;
export function layoutLabel(key: string): string {
  const m = /^(\d+)h:(\d+)-(\d+)$/.exec(key); if (!m) return key === "none" ? "" : key.split("+").join(" and ");
  return m[1] === "18" && m[2] === "1" ? "18 holes" : m[1] === "9" && m[2] === "1" ? "Front nine" : m[1] === "9" && m[2] === "10" ? "Back nine" : `Holes ${m[2]} to ${m[3]}`;
}
