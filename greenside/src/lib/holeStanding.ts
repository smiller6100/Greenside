// P15-A — where a side game or a match stands, in the one line under the hole number (src/components/hole/HoleStandingLine).
// Every number comes from the round's own calculation (golf.ts computeGames / holesUp, the game catalog's boards, the Cup's
// computeMatch); this file only picks what matters on the hole being viewed and puts it in words. PURE.
//   Names come before the standing and are the only part that may be shortened. A golfer who is playing always reads their
//   own side ("Sam/Bruce 1 up", "Sam/Bruce 1 down"), so the colour is never the only sign; anyone else reads the leader.
import { computeStandings, computeTeams, holesUp, pairTeams, sixesSegs, fmtToPar, type Player, type RoundState } from "./golf";
import { rankRows, type LineMatch, type ResultRow } from "./games/core";
import type { Board } from "./games/round";
import type { MatchResult } from "./cup";
import { matchStatus, fromSide } from "./matchStatus";

export type Tone = "up" | "down" | "even";
export interface Standing {
  key: string;
  game: string;                  // "Sixes"
  scope?: string;                // "Holes 1–6"
  who?: string;                  // "Sam/Bruce"
  text: string;                  // "1 up": never cut
  detail?: string;               // "thru 7", "1st"
  tone: Tone;
  n?: number;                    // the order the games are listed in
  rank: number;                  // 0 = the match this hole belongs to ... LIST = only in the full list
  press?: { game: "sixes" | "nassau"; list: { start: number; text: string }[]; start: number | null; undo: number | null };
}
export const LIST = 5;
type P = { id: string; name: string };
type Words = [up: string, down: string, level: string];
const HOLES: Words = ["up", "down", "All square"], TOTAL: Words = ["ahead", "behind", "All even"];

/** First names; two golfers who share one also carry the start of the next name, then the whole name. */
export function shortNames(players: P[]): (id: string) => string {
  const parts = (n: string) => String(n || "").trim().split(/\s+/), first = (n: string) => parts(n)[0] || "?";
  const two = (n: string) => { const w = parts(n); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}` : w[0] || "?"; };
  const alone = (f: (n: string) => string, p: P) => !players.some((x) => x.id !== p.id && f(x.name).toLowerCase() === f(p.name).toLowerCase());
  const out = new Map(players.map((p) => [p.id, alone(first, p) ? first(p.name) : alone(two, p) ? two(p.name) : p.name]));
  return (id) => out.get(id) || "?";
}
const team = (ids: string[], me: string | null | undefined, nm: (id: string) => string) => (ids.length === 1 && ids[0] === me ? "You" : ids.map(nm).join("/"));

type SideIn = { a: string[]; b: string[]; up: number; started: boolean; done?: boolean; won?: string; words?: Words };
/** Two sides, `up` counted for side a. */
export function sideText(x: SideIn, me: string | null | undefined, nm: (id: string) => string): Pick<Standing, "who" | "text" | "tone"> {
  const mine = me ? (x.a.includes(me) ? 1 : x.b.includes(me) ? -1 : 0) : 0, [UP, DOWN, LEVEL] = x.words || HOLES;
  const own = mine < 0 ? x.b : x.a, other = mine < 0 ? x.a : x.b;
  if (!x.started) return { who: `${team(own, me, nm)} v ${team(other, me, nm)}`, text: "", tone: "even" };
  if (!x.up) return { text: x.done ? "Halved" : LEVEL, tone: "even" };
  const n = Math.abs(x.up), lead = x.up > 0 ? x.a : x.b, ahead = mine ? x.up * mine > 0 : true, by = x.won || `${n} ${UP}`;
  return {
    who: team(mine ? own : lead, me, nm), tone: !mine ? "even" : ahead ? "up" : "down",
    text: x.done ? `${mine ? (ahead ? "won" : "lost") : "won"} ${by}` : ahead ? `${n} ${UP}` : `${n} ${DOWN}`,
  };
}
const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
/** Everyone for themselves, or several teams: the golfer's own number and place; a watcher reads who leads. */
export function rowText(rows: ResultRow[], me: string | null | undefined, nm: (id: string) => string): Pick<Standing, "who" | "text" | "detail" | "tone"> {
  if (!rows.some((r) => r.thru > 0)) return { text: "Not started", tone: "even" };
  const name = (r: ResultRow) => (r.members?.length ? r.members.map(nm).join("/") : r.key === me ? "You" : nm(r.key)), firsts = rows.filter((r) => r.pos === 1);
  const own = me ? rows.find((r) => r.key === me || r.members?.includes(me)) : undefined;
  if (own) {
    if (own.pos == null) return { who: name(own), text: "not started", tone: "even" };
    const level = rows.filter((r) => r.pos === own.pos).length > 1;
    return { who: name(own), text: own.display, detail: `${level ? "tied " : ""}${nth(own.pos)}`, tone: level ? "even" : own.pos === 1 ? "up" : rows.length === 2 ? "down" : "even" };
  }
  return firsts.length > 2 ? { who: `${firsts.length} tied`, text: firsts[0].display, tone: "even" } : { who: firsts.map(name).join("/"), text: `${firsts.length > 1 ? "tied" : "leads"}, ${firsts[0].display}`, tone: "even" };
}

const GAME: Record<string, string> = { "match-singles": "Match", "match-fourball": "Four-ball", "better-ball": "Better ball", "stableford-modified": "Mod. Stableford", "skins-gross": "Skins", "skins-net": "Skins", ctp: "Closest to pin", "round-robin": "Round robin", "max-score": "Max score", "par-bogey": "Par/Bogey", "scramble-2": "Scramble", "scramble-4": "Scramble" };
const lineOf = (m: LineMatch, me: string | null | undefined, nm: (id: string) => string) => sideText({ a: m.a, b: m.b, up: m.up, started: m.thru > 0, done: m.done, won: m.won }, me, nm);
const thruOf = (m: LineMatch) => (!m.thru || m.done ? undefined : m.dormie ? `dormie, thru ${m.thru}` : `thru ${m.thru}`);

function boardStandings(b: Board, me: string | null | undefined, nm: (id: string) => string, at: number): Standing[] {
  const r = b.result, game = GAME[b.gameId] || b.name, key = b.key; if (!r.ok) return [];
  if (b.gameId === "nassau" || b.gameId === "six-six-six") return (r.lines || []).filter((l) => l.m).map((l, i) => {
    const m = l.m!, whole = b.gameId === "nassau" && i === 2, on = at >= m.lo && at <= m.hi;
    return { key: `${key}:${i}`, game, scope: b.gameId === "nassau" ? l.label.split(" · ")[0] : l.label.split(":")[0], ...lineOf(m, me, nm), rank: whole ? 1 : on ? 0 : LIST };
  });
  if (/^match-/.test(b.gameId) && r.lines?.[0]?.m) { const m = r.lines[0].m; return [{ key, game, ...lineOf(m, me, nm), detail: thruOf(m), rank: 1 }]; }
  const two = r.rows.length === 2 && r.rows.every((x) => (x.members?.length || 0) > 1 && x.thru > 0) ? [...r.rows].sort((x, y) => x.key.localeCompare(y.key)) : null;
  const main: Standing = two && !/pts/.test(two[0].display)
    ? { key, game, ...sideText({ a: two[0].members!, b: two[1].members!, up: b.gameId === "vegas" ? two[0].value : r.better === "low" ? two[1].value - two[0].value : two[0].value - two[1].value, started: true, words: TOTAL }, me, nm), rank: 2 }
    : { key, game, ...rowText(r.rows, me, nm), rank: 3 };
  // Round robin: the golfer's own matches are in the list behind the line.
  const pairs = b.gameId === "round-robin" ? (r.lines || []).filter((l) => l.m && (!me || [...l.m.a, ...l.m.b].includes(me) || !r.rows.some((x) => x.key === me))).map((l, i): Standing => {
    const m = l.m!, other = me && m.a.includes(me) ? m.b : me && m.b.includes(me) ? m.a : null;
    return { key: `${key}:${i}`, game, scope: other ? `v ${nm(other[0])}` : `${nm(m.a[0])} v ${nm(m.b[0])}`, ...lineOf(m, me, nm), ...(m.thru ? {} : { who: undefined, text: "Not started" }), detail: thruOf(m), rank: LIST };
  }) : [];
  return [main, ...pairs];
}

/** Every standing of an everyday round or outing, the most useful one on this hole first. */
export function roundStandings(state: RoundState | null, games: any, boards: Board[], me: string | null | undefined, hole: number): Standing[] {
  if (!state) return [];
  const Ps = state.players || [], course = state.course || [], out: Standing[] = [];
  const nm = shortNames(Ps), at = course.findIndex((h) => h.num === hole), byId = (ids: string[]) => ids.map((id) => Ps.find((p) => p.id === id)!).filter(Boolean);
  const has = (p: Player, n: number) => (state.scores?.[p.id] || {})[n] != null;
  const both = (a: Player[], b: Player[], lo: number, hi: number) => course.some((h) => h.num >= lo && h.num <= hi && a.some((p) => has(p, h.num)) && b.some((p) => has(p, h.num)));

  for (const b of boards) out.push(...boardStandings(b, me, nm, at));
  const match = (game: "sixes" | "nassau", name: string, scope: string, a: Player[], b: Player[], lo: number, hi: number, rank: number) => {
    const A = a.map((p) => p.id), B = b.map((p) => p.id), up = holesUp(state, a, b, lo, hi), side = (n: number, started = true) => sideText({ a: A, b: B, up: n, started }, me, nm);
    const s: Standing = { key: `${game}:${lo}-${hi}`, game: name, scope, ...side(up, both(a, b, lo, hi)), rank };
    const run = ((state.presses as any)?.[game] || []).filter((h: number) => h >= lo && h <= hi).sort((x: number, y: number) => x - y) as number[];
    // A press belongs to the side that is down, one at a time, and is a new bet over the holes left in this match.
    const mine = !!me && up !== 0 && (up > 0 ? B : A).includes(me);
    if (rank === 0) s.press = { game, list: run.map((start) => { const t = side(holesUp(state, a, b, start, hi), both(a, b, start, hi)); return { start, text: t.text ? [t.who, t.text].filter(Boolean).join(" ") : "All square" }; }), start: mine && !run.length && hole < hi ? hole : null, undo: mine && run.length ? run[0] : null };
    out.push(s);
  };
  if (games?.sixes) for (const s of sixesSegs(Ps)) match("sixes", "Sixes", `Holes ${s.lo}\u2013${s.hi}`, s.a, s.b, s.lo, s.hi, hole >= s.lo && hole <= s.hi ? 0 : LIST);
  if (games?.nassau) {
    const [a, b] = pairTeams(state);
    match("nassau", "Nassau", "Front 9", a, b, 1, 9, hole <= 9 ? 0 : LIST);
    if (course.some((h) => h.num > 9)) { match("nassau", "Nassau", "Back 9", a, b, 10, 18, hole >= 10 && hole <= 18 ? 0 : LIST); match("nassau", "Nassau", "Overall", a, b, 1, 18, 1); }
  }
  const total = (key: string, game: string, t: [string[], string[]], up: number, started: boolean) => out.push({ key, game, ...sideText({ a: t[0], b: t[1], up, started, words: TOTAL }, me, nm), rank: 2 });
  if (games?.vegas) total("vegas", "Vegas", games.vegas.teams, games.vegas.pts[0] - games.vegas.pts[1], course.some((h) => [...byId(games.vegas.teams[0]), ...byId(games.vegas.teams[1])].every((p) => has(p, h.num))));
  if (games?.bestball) total("bestball", "Best Ball", games.bestball.teams, games.bestball.b.toPar - games.bestball.a.toPar, games.bestball.a.thru > 0 && games.bestball.b.thru > 0);
  const points = (key: string, game: string, pts: Record<string, number> | undefined, on: boolean) => {
    if (!pts) return;
    const f = (v: number) => (Number.isInteger(v) ? `${v}` : v.toFixed(1));
    out.push({ key, game, ...rowText(rankRows(Ps.map((p) => ({ key: p.id, name: p.name, value: pts[p.id] || 0, display: `${f(pts[p.id] || 0)} pts`, thru: on ? 1 : 0, pos: null, posLabel: "" })), "high"), me, nm), rank: 3 });
  };
  points("wolf", "Wolf", games?.wolf?.points, Object.keys(state.wolf || {}).length > 0);
  points("nines", "Nines", games?.nines?.points, course.some((h) => Ps.every((p) => has(p, h.num))));
  // The older point tabs a round may still carry beside its games.
  if (!state.outing) for (const [f, name] of [["stableford", "Stableford"], ["chicago", "Chicago"], ["skins", "Skins"]] as const) if ((state.formats as any)?.[f] && !(state as any).tournament)
    out.push({ key: f, game: name, ...rowText(rankRows(computeStandings(state, f).map((r) => { const v = f === "stableford" ? r.points : r[f]; return { key: r.id, name: r.name, value: v, display: f === "skins" ? `${v} skin${v === 1 ? "" : "s"}` : `${v} pts`, thru: r.thru, pos: null, posLabel: "" }; }), "high"), me, nm), rank: 4 });
  points("bbb", "Bingo Bango Bongo", games?.bbb?.points, Object.keys(state.bbb || {}).length > 0);

  // An outing's groups play as teams: the golfer's group and its place.
  const mode = ({ best2: "Best 2", bestball: "Best Ball", scramble: "Scramble" } as Record<string, string>)[(state as any).teamMode || ""];
  if (state.outing && mode && !(state as any).tournament) {
    const rows = rankRows(computeTeams(state).map((t): ResultRow => ({ key: `g${t.group}`, name: `Group ${t.group}`, members: Ps.filter((p) => (p.group || "1") === t.group).map((p) => p.id), value: t.toPar, display: fmtToPar(t.toPar), thru: t.thru, pos: null, posLabel: "" })), "low");
    if (rows.length > 1) { const x = rowText(rows.map((r) => ({ ...r, key: r.members!.includes(me || "") ? "mine" : r.key, members: undefined })), me ? "mine" : null, (k) => `Group ${k.slice(1)}`); out.push({ key: "teams", game: mode, ...x, who: x.who === "You" ? "Your group" : x.who, rank: 3 }); }
  }
  return out.map((s, i) => ({ s, i })).sort((x, y) => x.s.rank - y.s.rank || x.i - y.i).map((x) => ({ ...x.s, n: x.i }));
}

/** A tournament match (useTourMatchHead), as the same line. */
export function tourStanding(h: { label: string; value: string; detail?: string; tone?: string; mine?: string[]; theirs?: string[] } | null, players: P[], me: string | null | undefined): Standing[] {
  if (!h) return [];
  const known = (ids?: string[]) => (ids || []).filter((id) => players.some((p) => p.id === id)), a = known(h.mine), b = known(h.theirs), nm = shortNames(players.filter((p) => a.includes(p.id) || b.includes(p.id)));
  const up = h.tone === "up" || h.tone === "won", down = h.tone === "down" || h.tone === "lost", base = { key: "match", game: h.label, tone: (up ? "up" : down ? "down" : "even") as Tone, rank: 1 };
  if (h.detail === "Not started") return [{ ...base, ...(a.length && b.length ? { who: `${team(a, me, nm)} v ${team(b, me, nm)}`, text: "" } : { text: "Not started" }) }];
  const text = h.value === "AS" ? "All square" : h.value.replace(/^(Won|Lost)/, (w) => (a.length ? w.toLowerCase() : w)).replace(/ (UP|DOWN)$/, (w) => w.toLowerCase());
  return [{ ...base, who: a.length && (up || down) ? team(a, me, nm) : undefined, text, detail: h.detail === "Match complete" ? undefined : h.detail }];
}

/** A Ryder Cup match on hole index h: the Nassau segment that hole is in, or the match. */
export function cupStandings(r: MatchResult, o: { format: string; a: P[]; b: P[]; meId?: string | null; h: number }): Standing[] {
  const st = matchStatus(r), A = o.a.map((p) => p.id), B = o.b.map((p) => p.id), me = o.meId || null, nm = shortNames([...o.a, ...o.b]), side = me && A.includes(me) ? "A" as const : me && B.includes(me) ? "B" as const : null;
  if (st.waiting) return [{ key: "match", game: o.format, text: st.score, detail: st.detail, tone: "even", rank: 1 }];
  if (st.nassau && r.segments) return r.segments.map((g, n) => {
    // Once settled, the winner decides, not the holes: a side can be up and concede, or win level on the hardest hole.
    const x = g.result, d = x.a - x.b, sign = x.winner === "A" ? 1 : x.winner === "B" ? -1 : 0, up = x.complete ? sign * Math.max(1, Math.abs(d)) : d;
    const s = sideText({ a: A, b: B, up, started: x.played > 0 || x.complete, done: x.complete, ...(x.complete && sign && d * sign <= 0 ? { won: x.tiedBySI ? "on the hardest hole" : "by concession" } : {}) }, me, nm);
    const whole = g.key === "total", on = g.key === "front" ? o.h < 9 : o.h >= 9;
    return { key: g.key, game: "Nassau", scope: whole ? "Overall" : g.label, ...s, n, rank: whole ? 1 : on ? 0 : LIST };
  }).sort((x, y) => x.rank - y.rank);
  const base = { key: "match", game: o.format, rank: 1 };
  if (st.phase === "upcoming") return [{ ...base, ...sideText({ a: A, b: B, up: 0, started: false }, me, nm) }];
  const view = side || st.leader || "A", f = fromSide(st, view), lead = !!st.leader && (st.phase === "live" || st.outcome !== "halved");
  const text = f.text === "AS" ? "All square" : f.text.replace(/ (UP|DOWN)$/, (w) => w.toLowerCase()).replace(/^(Won|Lost|Conceded)/, (w) => w.toLowerCase());
  return [{ ...base, who: lead ? team(view === "A" ? A : B, me, nm) : undefined, text, tone: !side ? "even" : f.tone === "up" || f.tone === "won" ? "up" : f.tone === "down" || f.tone === "lost" ? "down" : "even", detail: st.phase === "live" ? (st.dormie ? `dormie, thru ${st.thru}` : `thru ${st.thru}`) : undefined }];
}
/** The line, read out in full. */
export const sayStanding = (s: Standing) => [s.game, s.scope, [s.who?.replace(/\//g, " and "), s.text].filter(Boolean).join(" "), s.detail].filter(Boolean).join(", ");
