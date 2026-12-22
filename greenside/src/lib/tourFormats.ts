// Tournaments T3 + T4 — the PURE administration and format rules layer (no DOM, no storage, no network). The
// tournament Durable Object (worker/tournament.ts + worker/tourPairings.ts) and the tournament screens import
// the SAME functions, exactly like src/lib/tournament.ts, so the organizer's preview, the server's draw and the
// golfer's board never disagree.
//
//   T3  starts (sequential tee times, two tees 1 + 10, shotgun; one or two waves), pairings (entry order,
//       handicap, seeded random, by flight), eligibility rules, templates + event duplication, per-group counted
//       holes for shortened split/shotgun rounds, "thru" for non-first-tee starts.
//   T4  tournament skins (gross/net, no carry-over), order of merit points, match play from stroke cards (the
//       shared cup.ts engine + matchStatus.ts language), seeded brackets.
//
// Only TYPE imports from ./tournament (it imports values from here), so the module graph has one direction.
import type { TourConfig, BoardHole, TourCourse } from "./tournament";
import { strokesOn, sisOf } from "./golf";
import { computeMatch, type MatchResult } from "./cup";
import { matchStatus, type MatchStatus } from "./matchStatus";
import { routeFrom } from "./pace";
import { shotgunSlots } from "./shotgun"; // P11
export { shotgunSlots };

const clampN = (v: any, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

// ---------------------------------------------------------------- starts (T3)
// tee      every group off the first hole, one interval apart
// split    two tees (hole 1 and the first hole of the second nine), groups alternate, pairs go off together
// shotgun  every group goes off at the same time from its own hole; past one group per hole the second group on
//          a hole is "B" (it tees off once "A" has cleared — the same label convention as pace.ts parseStartHole)
// waves    2 = a morning and an afternoon wave (the second half of the groups), `waveGap` minutes after the first
export type StartType = "tee" | "split" | "shotgun";
// `unavailable` (shotgun only): hole NUMBERS the commissioner has ruled out as starting holes (e.g. a long walk
// from the clubhouse, a hole under repair). Never empty the whole course.
export interface StartPlan { type: StartType; waves: 1 | 2; waveGap: number; unavailable?: number[] }
export const DEFAULT_START: StartPlan = { type: "tee", waves: 1, waveGap: 300 };
export const START_LABEL: Record<StartType, string> = { tee: "Tee times", split: "Two tees (1 and 10)", shotgun: "Shotgun" };
export function cleanStart(raw: any): StartPlan {
  const r = raw && typeof raw === "object" ? raw : {};
  const type: StartType = r.type === "split" || r.type === "shotgun" ? r.type : "tee";
  const waves = Number(r.waves) === 2 ? 2 : 1;
  const waveGap = Math.round(clampN(r.waveGap, 60, 600, 300));
  const un = type === "shotgun" && Array.isArray(r.unavailable) ? [...new Set(r.unavailable.map((x: any) => Math.round(Number(x))).filter((x: number) => x >= 1 && x <= 27))].slice(0, 26) as number[] : [];
  return un.length ? { type, waves, waveGap, unavailable: un } : { type, waves, waveGap };
}
export interface GroupStart { teeTime: number | null; hole: number; label: string; wave: number }

// Second-nine first hole (position) for split tees: the 10th position on 18 holes; none on 9 holes.
const splitPos = (holes: number) => (holes >= 18 ? Math.floor(holes / 2) + 1 : 1);

// Most groups a start plan can send off in one wave (shotgun: two per hole; tee/split: unlimited).
export function waveCapacity(plan: StartPlan, holes: number): number { return plan.type === "shotgun" ? Math.max(1, holes - (plan.unavailable?.length || 0)) * 2 : Infinity; }


// Start (tee time, first hole NUMBER, label) for groups 1..n. Shotgun: see shotgunSlots (owner rule, P11).
// `pars` is accepted for compatibility and no longer changes shotgun placement.
export function planStarts(o: { groups: number; plan: StartPlan; holeNums: number[]; pars?: (number | null)[] | null; first: number | null; interval: number }): Record<string, GroupStart> {
  const out: Record<string, GroupStart> = {};
  const holes = o.holeNums.length || 18;
  const num = (pos: number) => o.holeNums[pos - 1] ?? pos;
  const at = (wave: number, slot: number) => (o.first ? o.first + wave * o.plan.waveGap * 60000 + slot * o.interval * 60000 : null);
  const perWave = o.plan.waves === 2 ? Math.ceil(o.groups / 2) : o.groups;
  // P11 — shotgun slots per wave (compress from the back; doubles from hole 1), skipping unavailable holes.
  const avail = Array.from({ length: holes }, (_, i) => i + 1).filter((p) => !(o.plan.unavailable || []).includes(num(p)));
  const positions = avail.length ? avail : Array.from({ length: holes }, (_, i) => i + 1);
  const slotsW = [shotgunSlots(perWave, positions), shotgunSlots(o.groups - perWave, positions)];
  for (let g = 1; g <= o.groups; g++) {
    const wave = o.plan.waves === 2 && g > perWave ? 1 : 0;
    const k = wave ? g - perWave - 1 : g - 1; // index within the wave
    if (o.plan.type === "tee") { out[String(g)] = { teeTime: at(wave, k), hole: num(1), label: String(num(1)), wave }; continue; }
    if (o.plan.type === "split") {
      const pos = k % 2 === 0 || splitPos(holes) === 1 ? 1 : splitPos(holes);
      out[String(g)] = { teeTime: at(wave, splitPos(holes) === 1 ? k : Math.floor(k / 2)), hole: num(pos), label: String(num(pos)), wave };
      continue;
    }
    // shotgun
    const sl = slotsW[wave][k] || { pos: positions[k % positions.length], suffix: "" as const }; // beyond capacity: callers cap first
    out[String(g)] = { teeTime: at(wave, 0), hole: num(sl.pos), label: `${num(sl.pos)}${sl.suffix}`, wave };
  }
  return out;
}
export function startSummary(plan: StartPlan, groupSize: number, interval: number): string {
  const w = plan.waves === 2 ? `, two waves ${Math.round(plan.waveGap / 60 * 10) / 10} h apart` : "";
  if (plan.type === "shotgun") return `Shotgun start: every group off together from its own hole${w}`;
  if (plan.type === "split") return `Two tees (1 and 10), groups of ${groupSize} every ${interval} minutes${w}`;
  return `Groups of ${groupSize}, ${interval} minutes apart${w}`;
}

// Hole NUMBERS a group plays, in play order, from its first hole (wraps: a 10th-tee start plays 10..18, 1..9).
export function playOrder(holeNums: number[], startHole: number | null | undefined): number[] {
  const n = holeNums.length; if (!n) return [];
  const pos = startHole == null ? 1 : Math.max(1, holeNums.indexOf(Number(startHole)) + 1);
  return routeFrom(pos, n).map((p) => holeNums[p - 1]);
}
// The holes that COUNT for a golfer in a shortened round: the first `count` holes of THEIR play order (a group
// that started on 10 counts 10..18 when the committee counts nine). BoardHoles stay in card order.
export function countedHoles(all: BoardHole[], startHole: number | null | undefined, count: number | null | undefined): BoardHole[] {
  if (!count || count >= all.length) return all;
  const order = playOrder(all.map((h) => h.num), startHole).slice(0, count);
  const set = new Set(order);
  return all.filter((h) => set.has(h.num));
}
// "Thru" for a golfer: holes played, with an asterisk when the group did not start on the first hole (the usual
// leaderboard convention for split-tee / shotgun starts).
export function thruLabel(thru: number, complete: boolean, startHole: number | null | undefined, firstHole: number | null | undefined): string {
  if (complete) return "F";
  if (!thru) return "–";
  return String(thru) + (startHole != null && firstHole != null && startHole !== firstHole ? "*" : "");
}

// ---------------------------------------------------------------- pairings (T3)
export type PairingMode = "registration" | "handicap" | "random" | "flight";
export const PAIRING_LABEL: Record<PairingMode, string> = { registration: "Entry order", handicap: "By handicap", random: "Random", flight: "By flight" };
// Deterministic PRNG (mulberry32): a random draw is reproducible from the seed recorded in the event history.
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export interface PairEntry { pid: string; createdAt: number; playingHcp: number; flight: string | null }
// Buckets of golfers in draw order. Flights are drawn as separate buckets (flight order), so a group never mixes
// flights; inside a flight golfers are ordered by handicap.
export function pairingBuckets(entries: PairEntry[], mode: PairingMode, seed = 1, flightOrder: string[] = []): string[][] {
  const byEntry = [...entries].sort((a, b) => a.createdAt - b.createdAt || a.pid.localeCompare(b.pid));
  if (mode === "registration") return [byEntry.map((e) => e.pid)];
  if (mode === "handicap") return [[...byEntry].sort((a, b) => a.playingHcp - b.playingHcp || a.createdAt - b.createdAt).map((e) => e.pid)];
  if (mode === "random") {
    const r = rng(seed); const a = byEntry.map((e) => e.pid);
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return [a];
  }
  const names = [...flightOrder, ...Array.from(new Set(byEntry.map((e) => e.flight ?? ""))).filter((f) => !flightOrder.includes(f))];
  return names.map((f) => byEntry.filter((e) => (e.flight ?? "") === f).sort((a, b) => a.playingHcp - b.playingHcp || a.createdAt - b.createdAt).map((e) => e.pid)).filter((b) => b.length);
}
// Groups that differ by at most one golfer (no lonely final single) — the same rule as the T0 draw.
export function balanced(pids: string[], size: number): string[][] {
  if (!pids.length) return [];
  const n = Math.ceil(pids.length / Math.max(1, size));
  const base = Math.floor(pids.length / n), extra = pids.length % n;
  const out: string[][] = []; let k = 0;
  for (let g = 0; g < n; g++) { const cnt = base + (g < extra ? 1 : 0); out.push(pids.slice(k, k + cnt)); k += cnt; }
  return out;
}
// pid -> group number ("1".."n") across the buckets, numbering continuously.
export function drawGroupsFrom(buckets: string[][], size: number): Record<string, string> {
  const assign: Record<string, string> = {}; let g = 0;
  for (const b of buckets) for (const grp of balanced(b, size)) { g++; for (const pid of grp) assign[pid] = String(g); }
  return assign;
}

// ---------------------------------------------------------------- eligibility (T3)
// Entry rules the server enforces at registration (golfers) and at the desk (staff may override with an
// audited reason). Handicap limits use the INDEX (plus index = negative).
export interface Eligibility { minIndex: number | null; maxIndex: number | null; requireIndex: boolean }
export const DEFAULT_ELIGIBILITY: Eligibility = { minIndex: null, maxIndex: null, requireIndex: false };
export function cleanEligibility(raw: any): Eligibility {
  const r = raw && typeof raw === "object" ? raw : {};
  const idx = (v: any) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(clampN(v, -10, 54, 54) * 10) / 10);
  let minIndex = idx(r.minIndex), maxIndex = idx(r.maxIndex);
  if (minIndex != null && maxIndex != null && minIndex > maxIndex) [minIndex, maxIndex] = [maxIndex, minIndex];
  return { minIndex, maxIndex, requireIndex: !!r.requireIndex };
}
export type EligibilityProblem = "index-required" | "index-too-high" | "index-too-low";
export function eligibilityProblem(el: Eligibility | null | undefined, index: number | null): EligibilityProblem | null {
  if (!el) return null;
  if (index == null) return el.requireIndex || el.maxIndex != null || el.minIndex != null ? "index-required" : null;
  if (el.maxIndex != null && index > el.maxIndex) return "index-too-high";
  if (el.minIndex != null && index < el.minIndex) return "index-too-low";
  return null;
}
const fmtIdx = (n: number) => (n < 0 ? `+${-n}` : String(n));
export function eligibilityText(el: Eligibility | null | undefined): string | null {
  if (!el) return null;
  const parts: string[] = [];
  if (el.minIndex != null && el.maxIndex != null) parts.push(`Handicap index ${fmtIdx(el.minIndex)} to ${fmtIdx(el.maxIndex)}`);
  else if (el.maxIndex != null) parts.push(`Handicap index ${fmtIdx(el.maxIndex)} or lower`);
  else if (el.minIndex != null) parts.push(`Handicap index ${fmtIdx(el.minIndex)} or higher`);
  else if (el.requireIndex) parts.push("A handicap index is required");
  return parts.length ? parts.join(" · ") : null;
}

// ---------------------------------------------------------------- side games, series (T4 config)
export interface SkinsRule { competition: "gross" | "net" }
export function cleanSkins(raw: any): SkinsRule | null {
  if (!raw || typeof raw !== "object") return null;
  return { competition: raw.competition === "gross" ? "gross" : "net" };
}
export const cleanSeries = (v: any): string | null => { const s = String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 60); return s || null; };

// Normalize the T3/T4 fields of an organizer patch onto a config (called by tournament.ts cleanConfig).
export function cleanT3(p: any, c: TourConfig): void {
  if ("start" in p) c.start = cleanStart(p.start);
  if (!c.start) c.start = { ...DEFAULT_START };
  if ("eligibility" in p) c.eligibility = cleanEligibility(p.eligibility);
  if (!c.eligibility) c.eligibility = { ...DEFAULT_ELIGIBILITY };
  if ("skins" in p) c.skins = cleanSkins(p.skins);
  if (c.skins === undefined) c.skins = null;
  if ("series" in p) c.series = cleanSeries(p.series);
  if (c.series === undefined) c.series = null;
  if ("prizePlaces" in p) c.prizePlaces = Math.round(clampN(p.prizePlaces, 1, 10, 3));
  if (!Number.isInteger(c.prizePlaces)) c.prizePlaces = 3;
}

// ---------------------------------------------------------------- templates + duplication (T3)
export interface TourTemplate { id: string; name: string; blurb: string; patch: Partial<TourConfig> }
export const TEMPLATES: TourTemplate[] = [
  { id: "medal", name: "Club medal", blurb: "One day · net stroke play · tee times", patch: { format: "net", allowance: 95 /* WHS8 */, rounds: 1, cut: null, flights: [], start: { type: "tee", waves: 1, waveGap: 300 }, skins: null, tieBreak: "cardoff", checkin: "warn" } },
  { id: "championship", name: "Club championship", blurb: "Two rounds · gross + net · cut after round 1", patch: { format: "both", allowance: 95 /* WHS8 */, rounds: 2, cut: { after: 1, mode: "top", value: 20, competition: "gross" }, flights: [], start: { type: "split", waves: 1, waveGap: 300 }, tieBreak: "cardoff", checkin: "require", skins: null } },
  { id: "shotgun", name: "Shotgun member day", blurb: "One day · net · shotgun · flights · skins", patch: { format: "net", allowance: 95, rounds: 1, cut: null, flights: [{ name: "A", max: 12 }, { name: "B", max: null }], start: { type: "shotgun", waves: 1, waveGap: 300 }, skins: { competition: "net" }, tieBreak: "cardoff", checkin: "warn" } },
  { id: "merit", name: "Order of merit event", blurb: "One day · net · counts toward a season series", patch: { format: "net", allowance: 95 /* WHS8 */, rounds: 1, cut: null, start: { type: "tee", waves: 1, waveGap: 300 }, series: "Order of Merit", tieBreak: "cardoff" } },
];
// Apply a template's rules onto a config, keeping what the organizer already decided (name, date, course).
export function applyTemplate(base: TourConfig, id: string): Partial<TourConfig> {
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return {};
  return { ...t.patch, laterRounds: base.laterRounds };
}
// A copy of an event's configuration for a new date: every round keeps its spacing from round 1, registration
// close keeps its offset, the course/tee/rules/flights/eligibility carry over. Entries, groups and results never
// carry over. Name: "<name> (copy)" unless a new one is given.
export function duplicateConfig(src: TourConfig, newStartsAt: number | null, name?: string): Partial<TourConfig> {
  const delta = src.startsAt && newStartsAt ? newStartsAt - src.startsAt : 0;
  const shift = (x: number | null) => (x && delta ? x + delta : x);
  const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
  return {
    ...clone(src),
    name: (name && name.trim()) || `${src.name} (copy)`.slice(0, 80),
    startsAt: newStartsAt ?? src.startsAt,
    regClosesAt: shift(src.regClosesAt),
    laterRounds: src.laterRounds.map((r) => ({ startsAt: shift(r.startsAt), course: r.course ? clone(r.course) : null })),
  };
}

// ---------------------------------------------------------------- tournament skins (T4)
// Field skins inside a tournament: the lowest score on a hole wins a skin outright; a tie on a hole means no
// skin (NO carry-over — the usual tournament side-game convention; everyday games carry, golf.ts
// computeFieldSkins). A hole is settled once every golfer in the game has a score on it (or when the round is
// closed). Net uses the tournament's playing handicap (golf.ts strokesOn).
export interface SkinsEntry { pid: string; name: string; playingHcp: number }
export interface SkinsResult { holes: { num: number; settled: boolean; winner: string | null; score: number | null; tie: number }[]; won: Record<string, number>; settled: number }
export function computeTourSkins(o: { holes: BoardHole[]; entries: SkinsEntry[]; scores: Record<string, Record<string, number>>; competition: "gross" | "net"; closed?: boolean }): SkinsResult {
  const won: Record<string, number> = {}; for (const e of o.entries) won[e.pid] = 0;
  const holes: SkinsResult["holes"] = []; let settled = 0;
  for (const h of o.holes) {
    const vals = o.entries.map((e) => { const v = Number(o.scores[e.pid]?.[h.num]); return Number.isFinite(v) && v >= 1 ? { pid: e.pid, v: o.competition === "net" ? v - strokesOn(e.playingHcp, h.si, sisOf(o.holes)) : v } : null; });
    const have = vals.filter(Boolean) as { pid: string; v: number }[];
    const done = o.entries.length >= 2 && (have.length === o.entries.length || (!!o.closed && have.length >= 2));
    if (!done) { holes.push({ num: h.num, settled: false, winner: null, score: null, tie: 0 }); continue; }
    settled++;
    const lo = Math.min(...have.map((x) => x.v));
    const w = have.filter((x) => x.v === lo);
    if (w.length === 1) { won[w[0].pid]++; holes.push({ num: h.num, settled: true, winner: w[0].pid, score: lo, tie: 0 }); }
    else holes.push({ num: h.num, settled: true, winner: null, score: lo, tie: w.length });
  }
  return { holes, won, settled };
}

// ---------------------------------------------------------------- order of merit (T4)
// Points by finishing position; tied golfers share the points of the positions they occupy (averaged, rounded
// to one decimal). WD/DQ/NC/MC earn nothing.
export const MERIT_POINTS = [100, 80, 65, 55, 50, 45, 40, 36, 32, 29, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8];
export const meritFor = (pos: number) => (pos >= 1 && pos <= MERIT_POINTS.length ? MERIT_POINTS[pos - 1] : pos > MERIT_POINTS.length ? 5 : 0);
export function meritPoints(rows: { key: string; pos: number | null }[]): Record<string, number> {
  const out: Record<string, number> = {};
  const byPos = new Map<number, string[]>();
  for (const r of rows) if (r.pos != null) byPos.set(r.pos, [...(byPos.get(r.pos) || []), r.key]);
  for (const [pos, keys] of byPos) {
    let sum = 0; for (let i = 0; i < keys.length; i++) sum += meritFor(pos + i);
    const each = Math.round((sum / keys.length) * 10) / 10;
    for (const k of keys) out[k] = each;
  }
  return out;
}
export interface SeriesEvent { code: string; name: string; at: number; rows: { key: string; name: string; pos: number | null }[] }
export interface SeriesRow { key: string; name: string; points: number; events: number; wins: number; best: number | null; perEvent: Record<string, number | null>; pos: number; posLabel: string }
export function seriesStandings(events: SeriesEvent[]): SeriesRow[] {
  const by = new Map<string, SeriesRow>();
  const ev = [...events].sort((a, b) => a.at - b.at);
  for (const e of ev) {
    const pts = meritPoints(e.rows);
    for (const r of e.rows) {
      const row = by.get(r.key) || { key: r.key, name: r.name, points: 0, events: 0, wins: 0, best: null, perEvent: {}, pos: 0, posLabel: "" };
      row.name = r.name; row.events++;
      const p = pts[r.key] ?? 0; row.points = Math.round((row.points + p) * 10) / 10; row.perEvent[e.code] = r.pos != null ? p : null;
      if (r.pos === 1) row.wins++;
      if (r.pos != null) row.best = row.best == null ? r.pos : Math.min(row.best, r.pos);
      by.set(r.key, row);
    }
  }
  const rows = [...by.values()].sort((a, b) => b.points - a.points || b.wins - a.wins || (a.best ?? 999) - (b.best ?? 999) || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.pos = i > 0 && rows[i - 1].points === r.points ? rows[i - 1].pos : i + 1; });
  for (const r of rows) r.posLabel = (rows.filter((x) => x.pos === r.pos).length > 1 ? "T" : "") + r.pos;
  return rows;
}

// ---------------------------------------------------------------- match play from stroke cards (T4)
// A singles match decided from two golfers' tournament cards: the SHARED cup.ts engine (computeMatch) decides
// each hole on net scores with handicap allowance (`low` = strokes off the lower handicap, the match-play
// convention) and matchStatus.ts names the state ("2 UP", "Dormie", "3&2"). No second match engine.
export function matchFromCards(o: { course: TourCourse | { pars: (number | null)[] | null; si: (number | null)[] | null; holeNums: number[] }; a: { pid: string; playingHcp: number }; b: { pid: string; playingHcp: number }; scores: Record<string, Record<string, number>>; allowance?: number; method?: "low" | "full" | "gross" }): { result: MatchResult; status: MatchStatus } {
  const nums = o.course.holeNums;
  const pars = nums.map((_, i) => Number(o.course.pars?.[i]) || 4);
  const sis = nums.map((_, i) => Number(o.course.si?.[i]) || i + 1);
  const pct = (o.allowance ?? 100) / 100;
  const grossFor = (pid: string) => nums.map((n) => { const v = Number(o.scores[pid]?.[n]); return Number.isFinite(v) && v >= 1 ? v : null; });
  const result = computeMatch({ format: "singles", method: o.method || "low", sideA: [{ id: o.a.pid, hcp: Math.round(o.a.playingHcp * pct) }], sideB: [{ id: o.b.pid, hcp: Math.round(o.b.playingHcp * pct) }], gross: { [o.a.pid]: grossFor(o.a.pid), [o.b.pid]: grossFor(o.b.pid) }, course: { pars, sis } });
  return { result, status: matchStatus(result) };
}

// ---------------------------------------------------------------- brackets (T4)
// Standard seeded bracket positions (1 v 16, 8 v 9, ...): seeds meet as late as possible. Byes go to the top
// seeds when the field is not a power of two.
export function bracketOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) { const n = order.length * 2; order = order.flatMap((s) => [s, n + 1 - s]); }
  return order;
}
export interface BracketMatch { round: number; slot: number; a: string | null; b: string | null; winner: string | null; bye: boolean }
// First-round matches from seeds (pids in seed order). A missing opponent is a bye (the seed advances).
export function seedBracket(seeds: string[]): BracketMatch[] {
  const size = Math.max(2, 2 ** Math.ceil(Math.log2(Math.max(2, seeds.length))));
  const ord = bracketOrder(size);
  const out: BracketMatch[] = [];
  for (let i = 0; i < size; i += 2) {
    const a = seeds[ord[i] - 1] ?? null, b = seeds[ord[i + 1] - 1] ?? null;
    const bye = !a || !b;
    out.push({ round: 1, slot: i / 2 + 1, a, b, winner: bye ? (a || b) : null, bye });
  }
  return out;
}
// The next round's matches from the previous round's winners (slot order); undecided winners leave a TBD slot.
export function nextBracketRound(prev: BracketMatch[]): BracketMatch[] {
  const round = (prev[0]?.round || 0) + 1;
  const out: BracketMatch[] = [];
  for (let i = 0; i < prev.length; i += 2) out.push({ round, slot: i / 2 + 1, a: prev[i]?.winner ?? null, b: prev[i + 1]?.winner ?? null, winner: null, bye: false });
  return out;
}
export const bracketRounds = (n: number) => Math.ceil(Math.log2(Math.max(2, n)));
export const bracketRoundName = (round: number, total: number) => (round === total ? "Final" : round === total - 1 ? "Semi-finals" : round === total - 2 ? "Quarter-finals" : `Round ${round}`);
