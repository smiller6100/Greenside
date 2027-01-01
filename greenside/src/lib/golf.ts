import { holesFor } from "./teeCat.ts";
// ---- Types ----
export interface Hole { num: number; par: number; yards: number; si: number; nine?: string; alt?: { par?: number[]; yards?: number[] } /* both printed values of one box */; byCat?: Record<string, { par?: number; si?: number }> }
export interface Player { id: string; name: string; hcp: number; hcpSet?: boolean; group?: string; tee?: string; cat?: string }
// Tee categories — a golfer on another tee or scoring category (women's par / stroke index on a shared tee) is scored
// on THEIR card: the server-resolved rows in state.playerCards (worker/teeCards.ts), aligned to state.course.
export interface PlayerCard { tee: string; category: string | null; rating: number | null; slope: number | null; holes: Hole[]; src?: string }
export interface Formats { net: boolean; gross: boolean; stableford: boolean; chicago: boolean; skins: boolean }
export interface Games { sixes: boolean; wolf: boolean; vegas: boolean; nassau: boolean; nines: boolean; bbb: boolean; bestball: boolean }
export type HcpMode = "perHole" | "course" | "gross";

export interface RoundState {
  code: string;
  name: string;
  courseName?: string | null;
  formats: Formats;
  games?: Games;
  outing?: boolean;
  groupCount?: number;
  handicapMode: HcpMode;
  players: Player[];
  course: Hole[];
  playerCards?: Record<string, PlayerCard> | null;
  scores: Record<string, Record<string, number>>; // playerId -> holeNum -> strokes
  stats?: Record<string, Record<string, any>>;    // playerId -> holeNum -> { putts, fairway, ... }
  wolf?: Record<string, string>;                   // holeNum -> partnerId | "lone"
  bbb?: Record<string, { bingo?: string; bango?: string; bongo?: string }>; // holeNum -> winners
  presses?: { sixes?: number[]; nassau?: number[] }; // start holes of presses per game
  sixesMode?: "points" | "skins"; // Sixes scoring: cumulative points vs match-play (ties push)
  teamMode?: "bestball" | "best2" | "scramble"; // outing team scoring
  teamScores?: Record<string, Record<string, number>>; // group -> holeNum -> team strokes (scramble)
  createdAt: number;
  lat?: number | null;
  lng?: number | null;
  chat?: ChatMsg[];
  stakes?: Stakes;
  teams?: string[]; // ids of the 2 players on team 1 for pair games (rest = team 2); empty = default
}

export interface ChatMsg { id: string; name: string; text: string; ts: number }

export interface Standing {
  id: string;
  name: string;
  hcp: number;
  thru: number;
  gross: number;
  net: number;
  toParGross: number;
  toParNet: number;
  points: number;
  chicago: number;
  skins: number;
  hcpSet: boolean; // R2-F7 — false means the handicap is UNSET, so any net value for this player is PROVISIONAL
}

// ---- Default course (par 72) ----
export const DEFAULT_COURSE: Hole[] = [
  { num: 1, par: 4, yards: 380, si: 5 },
  { num: 2, par: 5, yards: 540, si: 1 },
  { num: 3, par: 4, yards: 415, si: 11 },
  { num: 4, par: 3, yards: 175, si: 17 },
  { num: 5, par: 4, yards: 405, si: 7 },
  { num: 6, par: 4, yards: 360, si: 13 },
  { num: 7, par: 5, yards: 525, si: 3 },
  { num: 8, par: 3, yards: 195, si: 15 },
  { num: 9, par: 4, yards: 430, si: 9 },
  { num: 10, par: 4, yards: 400, si: 6 },
  { num: 11, par: 4, yards: 350, si: 12 },
  { num: 12, par: 3, yards: 165, si: 18 },
  { num: 13, par: 5, yards: 555, si: 2 },
  { num: 14, par: 4, yards: 420, si: 8 },
  { num: 15, par: 4, yards: 390, si: 14 },
  { num: 16, par: 4, yards: 370, si: 10 },
  { num: 17, par: 3, yards: 185, si: 16 },
  { num: 18, par: 5, yards: 535, si: 4 },
];

// strokes a player receives on a hole given course handicap + stroke index. A PLUS handicap (negative number,
// e.g. -2 for "+2") GIVES strokes back per WHS: starting at the hole ranked stroke index 18 (the least difficult),
// then 17, and so on, so the result is negative (net = gross + 1 on those holes). Casual rounds clamp handicaps
// at 0, so their behaviour is unchanged; tournaments carry plus handicaps through.
//
// P11 — 9-hole play. GS2 handicaps are 18-hole values, so on a nine printed with the 18-hole card's own indexes
// (front 1,3,5... / back 2,4,6...) this rule already gives half the strokes on the right holes. A NINE PRINTED WITH
// ITS OWN 1..9 INDEXES is the case that was wrong (a 16 handicap got a stroke on all nine holes instead of eight):
// pass the played holes' indexes as `sis` and such a nine is read as the odd 18-hole indexes (s -> 2s - 1), the
// standard equivalence. Any other card is unchanged.
export const strokesOn = (hcp: number, si: number, sis?: (number | null | undefined)[]) => {
  if (Array.isArray(sis) && sis.length === 9) {
    const v = sis.map(Number);
    if (v.every((x) => Number.isInteger(x) && x >= 1 && x <= 9) && new Set(v).size === 9 && Number(si) >= 1 && Number(si) <= 9) si = 2 * Number(si) - 1;
  }
  if (hcp >= 0) return Math.floor(hcp / 18) + (Number(si) >= 1 && si <= hcp % 18 ? 1 : 0); // a hole whose index is not known takes no extra stroke (it took one from everybody)
  const give = -hcp;
  return -(Math.floor(give / 18) + (si > 18 - (give % 18) ? 1 : 0));
};
/** The stroke indexes of the holes being played (for strokesOn's 9-hole ranking). */
export const sisOf = (holes: { si?: any }[] | null | undefined) => (Array.isArray(holes) ? holes.map((h) => Number(h?.si) || 0) : undefined);

/** The row of hole `h` on the card THIS golfer plays (their tee / category), and that card's stroke indexes. */
export function playerHole(state: { course?: Hole[]; playerCards?: any } | null | undefined, pid: string, h: Hole): Hole {
  const course = state?.course || [], pc = holesFor<Hole>(state as any, pid);
  if (pc === course) return h;
  let i = course.indexOf(h); if (i < 0) i = course.findIndex((x) => x.num === h.num && (x.nine || "") === (h.nine || ""));
  return i >= 0 && pc[i] ? pc[i] : h;
}
export const playerSis = (state: { course?: Hole[]; playerCards?: any } | null | undefined, pid: string) => sisOf(holesFor<Hole>(state as any, pid));
/** Strokes this golfer receives on hole `h` from THEIR card (0 in a gross round). */
export function popsOn(state: { course?: Hole[]; playerCards?: any; handicapMode?: string } | null | undefined, p: { id: string; hcp: number }, h: Hole): number {
  if (state?.handicapMode === "gross") return 0;
  return strokesOn(p.hcp, playerHole(state, p.id, h).si, playerSis(state, p.id));
}

export const fmtToPar = (n: number) => (n === 0 ? "E" : n > 0 ? `+${n}` : `${n}`);
export const toParClass = (n: number) => (n < 0 ? "under" : n > 0 ? "over" : "even");
// The result of a hole against its par: eagle or better, birdie, par, bogey, double bogey or worse.
export const scoreTone = (rel: number) => (rel <= -2 ? "sc-eagle" : rel === -1 ? "sc-bird" : rel === 0 ? "sc-par" : rel === 1 ? "sc-bog" : "sc-dbl");
/** The mark of a gross score against that hole's par, for every scorecard, its key and every other place a score is
 *  drawn (drawn by .sc-mark in p14_score.css). No score or no known par: no mark. */
export const scoreMark = (gross: number | null | undefined, par: number | null | undefined) => (gross == null || par == null ? "" : `sc-mark ${scoreTone(gross - par)}${gross > 9 ? " sc-2d" : ""}`);

// Chicago (Quota) per-hole points off GROSS score vs par: dbl+ 0, bogey 1, par 2, birdie 4, eagle+ 8
function chicagoPts(toPar: number): number {
  if (toPar <= -2) return 8;
  if (toPar === -1) return 4;
  if (toPar === 0) return 2;
  if (toPar === 1) return 1;
  return 0;
}


export function computeStandings(state: RoundState, format: string): Standing[] {
  const useHcp = state.handicapMode !== "gross";
  // Defensive: a fresh outing has no course/scores yet (and sometimes no players). Treat missing
  // collections as empty so the leaderboard renders "no scores" instead of throwing and blanking the
  // whole dashboard that embeds it.
  const course = state.course || [];
  const players = state.players || [];
  const scores = state.scores || {};

  const rows: Standing[] = players.map((p) => {
    const sc = scores[p.id] || {};
    const played = course.filter((h) => sc[h.num] != null);
    let gross = 0, net = 0, par = 0, points = 0, chi = 0;
    played.forEach((h0) => {
      const g = sc[h0.num];
      const h = playerHole(state, p.id, h0); // this golfer's own par and stroke index (tee / category)
      const rec = useHcp ? strokesOn(p.hcp, h.si, playerSis(state, p.id)) : 0;
      gross += g; par += h.par; net += g - rec;
      points += Math.max(0, 2 - (g - rec - h.par));
      chi += chicagoPts(g - h.par);
    });
    return {
      id: p.id, name: p.name, hcp: p.hcp, thru: played.length,
      gross, net, toParGross: gross - par, toParNet: net - par, points,
      chicago: p.hcp - 39 + chi, skins: 0,
      hcpSet: p.hcpSet !== false, // undefined (legacy) counts as set; only an explicit false is provisional
    };
  });

  // skins (net, no-carry simplification): unique lowest net wins the hole
  course.forEach((h) => {
    const entries = players
      .filter((p) => (scores[p.id] || {})[h.num] != null)
      .map((p) => ({
        id: p.id,
        net: (scores[p.id] || {})[h.num] - popsOn(state, p, h),
      }));
    if (entries.length !== players.length || entries.length === 0) return;
    const min = Math.min(...entries.map((e) => e.net));
    const low = entries.filter((e) => e.net === min);
    if (low.length === 1) {
      const r = rows.find((x) => x.id === low[0].id);
      if (r) r.skins += 1;
    }
  });

  const key = ({ net: "toParNet", gross: "toParGross", stableford: "points", chicago: "chicago", skins: "skins" } as const)[
    format as "net" | "gross" | "stableford" | "chicago" | "skins"
  ] || "toParNet";
  const asc = format === "net" || format === "gross";
  // TOUR7b: golfers who have not started (thru 0) list after everyone who has, as on any leaderboard
  // (a 0 to par before the first hole is not "level", and must not sit above a golfer at +1).
  const started = (r: Standing) => (r.thru > 0 ? 0 : 1);
  return [...rows].sort((a: any, b: any) => started(a) - started(b) || (asc ? a[key] - b[key] : b[key] - a[key]));
}

// ---- In-round games ----
function rawNet(state: RoundState, player: Player, h: Hole): number | null {
  const g = (state.scores[player.id] || {})[h.num];
  if (g == null) return null;
  return g - popsOn(state, player, h);
}
function teamBest(state: RoundState, team: Player[], h: Hole): number | null {
  const vals = team.map((p) => rawNet(state, p, h)).filter((v): v is number => v != null);
  return vals.length ? Math.min(...vals) : null;
}
// Match play: holes team a is up over [lo,hi] (negative = team b up). Only played holes count.
export function holesUp(state: RoundState, a: Player[], b: Player[], lo: number, hi: number): number {
  let up = 0;
  state.course.filter((h) => h.num >= lo && h.num <= hi).forEach((h) => {
    const ba = teamBest(state, a, h), bb = teamBest(state, b, h);
    if (ba == null || bb == null) return;
    if (ba < bb) up++; else if (bb < ba) up--;
  });
  return up;
}
// The three rotating Sixes pairings.
export function sixesSegs(P: Player[]) {
  return [
    { lo: 1, hi: 6, a: [P[0], P[1]], b: [P[2], P[3]] },
    { lo: 7, hi: 12, a: [P[0], P[2]], b: [P[1], P[3]] },
    { lo: 13, hi: 18, a: [P[0], P[3]], b: [P[1], P[2]] },
  ];
}
function vegasNum(state: RoundState, team: Player[], h: Hole): number | null {
  const vals = team.map((p) => rawNet(state, p, h)).filter((v): v is number => v != null).sort((x, y) => x - y);
  if (vals.length < 2) return null;
  return Number(`${vals[0]}${vals[1]}`);
}

// Two fixed teams for pair games (Vegas/Nassau/Best Ball). Honors a chosen split (state.teams =
// the two ids on team 1); falls back to first-two-vs-last-two.
export function pairTeams(state: RoundState): [Player[], Player[]] {
  const P = state.players;
  const t = state.teams;
  if (Array.isArray(t) && t.length === 2) {
    const a = P.filter((p) => t.includes(p.id));
    const b = P.filter((p) => !t.includes(p.id));
    if (a.length === 2 && b.length === 2) return [a, b];
  }
  return [[P[0], P[1]], [P[2], P[3]]];
}

export function computeGames(state: RoundState): any {
  const P = state.players;
  const n = P.length;
  const g = state.games || ({} as any);
  const out: any = { n, anyOn: !!(g.sixes || g.wolf || g.vegas || g.nassau || g.nines || g.bbb || g.bestball) };
  const course = state.course;
  const [t1, t2] = pairTeams(state);

  const nm = (team: Player[]) => team.map((p) => p.name).join("/");
  const matchStatus = (u: number, a: Player[], b: Player[]) => (u === 0 ? "All square" : u > 0 ? `${nm(a)} ${u} up` : `${nm(b)} ${-u} up`);

  if (g.sixes && n === 4) {
    const pts: Record<string, number> = {}; P.forEach((p) => (pts[p.id] = 0));
    const segs = sixesSegs(P);
    course.forEach((h) => {
      const seg = segs.find((s) => h.num >= s.lo && h.num <= s.hi); if (!seg) return;
      const ba = teamBest(state, seg.a, h), bb = teamBest(state, seg.b, h);
      if (ba == null || bb == null) return;
      if (ba < bb) seg.a.forEach((p) => pts[p.id]++); else if (bb < ba) seg.b.forEach((p) => pts[p.id]++);
    });
    const prs = (state.presses?.sixes) || [];
    out.sixes = { mode: state.sixesMode || "points", points: pts, segments: segs.map((s) => {
      const presses = prs.filter((h) => h >= s.lo && h <= s.hi).sort((x, y) => x - y)
        .map((start) => ({ start, status: matchStatus(holesUp(state, s.a, s.b, start, s.hi), s.a, s.b) }));
      return { lo: s.lo, hi: s.hi, label: `Holes ${s.lo}\u2013${s.hi}`, a: s.a.map((p) => p.id), b: s.b.map((p) => p.id), status: matchStatus(holesUp(state, s.a, s.b, s.lo, s.hi), s.a, s.b), presses };
    }) };
  }

  if (g.wolf && (n === 3 || n === 4)) {
    const pts: Record<string, number> = {}; P.forEach((p) => (pts[p.id] = 0));
    const picks = state.wolf || {};
    course.forEach((h) => {
      const wolf = P[(h.num - 1) % n];
      const pick = picks[h.num]; if (!pick) return;
      if (pick === "lone") {
        const wn = rawNet(state, wolf, h);
        const others = P.filter((p) => p.id !== wolf.id);
        const ob = teamBest(state, others, h);
        if (wn == null || ob == null) return;
        if (wn < ob) pts[wolf.id] += 3; else if (ob < wn) others.forEach((p) => pts[p.id]++);
      } else {
        const partner = P.find((p) => p.id === pick); if (!partner) return;
        const team = [wolf, partner], opp = P.filter((p) => p.id !== wolf.id && p.id !== partner.id);
        const tb = teamBest(state, team, h), ob = teamBest(state, opp, h);
        if (tb == null || ob == null) return;
        if (tb < ob) team.forEach((p) => pts[p.id]++); else if (ob < tb) opp.forEach((p) => pts[p.id]++);
      }
    });
    out.wolf = { points: pts, order: P.map((p) => p.id) };
  }

  if (g.nines && n === 3) {
    const pts: Record<string, number> = {}; P.forEach((p) => (pts[p.id] = 0));
    const award = [5, 3, 1];
    course.forEach((h) => {
      const arr = P.map((p) => ({ id: p.id, s: rawNet(state, p, h) })).filter((x): x is { id: string; s: number } => x.s != null);
      if (arr.length < 3) return;
      arr.sort((a, b) => a.s - b.s);
      let i = 0;
      while (i < 3) {
        let j = i; while (j + 1 < 3 && arr[j + 1].s === arr[i].s) j++;
        const share = award.slice(i, j + 1).reduce((a, b) => a + b, 0) / (j - i + 1);
        for (let k = i; k <= j; k++) pts[arr[k].id] += share;
        i = j + 1;
      }
    });
    out.nines = { points: pts };
  }

  if (g.vegas && n === 4) {
    let a = 0, b = 0;
    course.forEach((h) => {
      const na = vegasNum(state, t1, h), nb = vegasNum(state, t2, h);
      if (na == null || nb == null) return;
      if (na < nb) a += nb - na; else if (nb < na) b += na - nb;
    });
    out.vegas = { teams: [t1.map((p) => p.id), t2.map((p) => p.id)], pts: [a, b] };
  }

  if (g.nassau && n === 4) {
    const prs = (state.presses?.nassau) || [];
    const frontP = prs.filter((h) => h <= 9).sort((x, y) => x - y)
      .map((start) => ({ label: `Front press · from ${start}`, status: matchStatus(holesUp(state, t1, t2, start, 9), t1, t2) }));
    const backP = prs.filter((h) => h >= 10).sort((x, y) => x - y)
      .map((start) => ({ label: `Back press · from ${start}`, status: matchStatus(holesUp(state, t1, t2, start, 18), t1, t2) }));
    out.nassau = { teams: [t1.map((p) => p.id), t2.map((p) => p.id)], lines: [
      { label: "Front 9", status: matchStatus(holesUp(state, t1, t2, 1, 9), t1, t2) },
      { label: "Back 9", status: matchStatus(holesUp(state, t1, t2, 10, 18), t1, t2) },
      { label: "Overall", status: matchStatus(holesUp(state, t1, t2, 1, 18), t1, t2) },
    ], presses: [...frontP, ...backP] };
  }
  if (g.bestball && n === 4) {
    const tally = (team: Player[]) => {
      let toPar = 0, thru = 0;
      course.forEach((h) => {
        const b = teamBest(state, team, h);
        if (b == null) return;
        toPar += b - h.par; thru++;
      });
      return { toPar, thru };
    };
    out.bestball = { teams: [t1.map((p) => p.id), t2.map((p) => p.id)], a: tally(t1), b: tally(t2) };
  }

  if (g.bbb) {
    const pts: Record<string, number> = {}; P.forEach((p) => (pts[p.id] = 0));
    const picks = state.bbb || {};
    course.forEach((h) => {
      const hp = picks[h.num]; if (!hp) return;
      (["bingo", "bango", "bongo"] as const).forEach((w) => {
        const id = hp[w]; if (id && pts[id] != null) pts[id]++;
      });
    });
    out.bbb = { points: pts };
  }

  return out;
}

// ---- Outing team scoring: best ball (low ball), best 2, or scramble (one team ball) ----
export function computeTeams(state: RoundState): any[] {
  const useHcp = state.handicapMode !== "gross";
  const mode = state.teamMode || "best2";
  const groups: Record<string, Player[]> = {};
  state.players.forEach((p) => { const g = p.group || "1"; (groups[g] = groups[g] || []).push(p); });
  const rows = Object.keys(groups).map((g) => {
    const members = groups[g];
    let toPar = 0, thru = 0;
    state.course.forEach((h) => {
      if (mode === "scramble") {
        const ts = (state.teamScores?.[g] || {})[h.num];
        if (ts == null) return;
        toPar += ts - h.par; thru++;
      } else {
        const nets = members.map((p) => {
          const v = (state.scores[p.id] || {})[h.num];
          return v == null ? null : v - (useHcp ? popsOn(state, p, h) : 0);
        }).filter((v): v is number => v != null).sort((a, b) => a - b);
        const need = mode === "bestball" ? 1 : 2;
        if (nets.length < need) return;
        toPar += nets.slice(0, need).reduce((a, b) => a + b, 0) - need * h.par;
        thru++;
      }
    });
    return { group: g, names: members.map((p) => p.name), toPar, thru, count: members.length };
  });
  rows.sort((a, b) => (a.thru === 0 ? 1 : 0) - (b.thru === 0 ? 1 : 0) || a.toPar - b.toPar);
  return rows;
}

// ---- Round option definitions (shared by Home setup and Round edit) ----
export const FORMAT_DEFS = [
  { id: "net", label: "Net" }, { id: "gross", label: "Gross" },
  { id: "stableford", label: "Stableford" }, { id: "chicago", label: "Chicago" }, { id: "skins", label: "Skins" },
] as const;
export const HCP_DEFS = [
  { id: "perHole", label: "Per-hole" }, { id: "course", label: "Course" }, { id: "gross", label: "Off" },
] as const;
export const GAME_DEFS = [
  { id: "wolf", label: "Wolf" }, { id: "nines", label: "Nines" },
  { id: "sixes", label: "Sixes" }, { id: "vegas", label: "Vegas" }, { id: "nassau", label: "Nassau" },
  { id: "bestball", label: "Best Ball" },
  { id: "bbb", label: "Bingo Bango Bongo" },
] as const;
export const GAME_HELP: Record<string, string> = {
  wolf: "3\u20134 players. A different \u201cwolf\u201d each hole picks a partner after the tee shots, or goes solo for triple. Set the pick on the hole.",
  nines: "3 players. Each hole splits 9 points: 5 to the low score, 3 to the middle, 1 to the high (ties split). Most points wins.",
  sixes: "4 players. Teams of two, partners rotate every 6 holes. Low team score wins the hole \u2014 1 point per win.",
  vegas: "4 players. Two fixed teams. Each hole your pair\u2019s two scores make a number (low one first); the lower number wins the difference.",
  nassau: "4 players. Two fixed teams, best-ball match play. Three bets in one: front 9, back 9, and the overall 18.",
  bestball: "4 players. Two fixed teams; each hole counts only the better score of the pair. Lowest team total over 18 wins.",
  bbb: "Any size. 3 points a hole \u2014 Bingo (first on the green), Bango (closest once everyone\u2019s on), Bongo (first in the hole). You award them on the hole. Most points wins.",
};

// ---- Multi-nine (27-hole / three-nines) composition ----
export interface Nine { name: string; holes: Hole[] }

// Group a flat hole list into nines by their `nine` label, preserving order.
export function ninesFromHoles(holes: Hole[]): Nine[] {
  const map = new Map<string, Hole[]>();
  const order: string[] = [];
  holes.forEach((h) => {
    const k = h.nine || "";
    if (!map.has(k)) { map.set(k, []); order.push(k); }
    map.get(k)!.push(h);
  });
  return order.map((k) => ({ name: k, holes: map.get(k)! }));
}

// True when a course is really multiple nines a player must choose between.
export function hasMultipleNines(holes: Hole[]): boolean {
  const labels = new Set(holes.map((h) => h.nine || ""));
  return labels.size >= 2 || holes.length > 18;
}

// Build a round from chosen nines (already in play order). Renumbers the holes 1..N and
// recomputes a combined stroke index. The classic 18-hole convention is "first nine gets the
// odd indexes, second nine the evens, each by its own 1-9 ranking"; this generalizes that to
// any number of nines by dealing the indexes round-robin across the nines by within-nine rank.
export function composeNines(nines: Nine[]): Hole[] {
  const k = nines.length;
  if (!k) return [];
  const rankMaps = nines.map((n) => {
    const idx = n.holes.map((h, i) => ({ h, i }));
    const haveSi = idx.some((x) => x.h.si > 0);
    const ordered = [...idx].sort((a, b) => (haveSi ? a.h.si - b.h.si : (b.h.par - a.h.par)) || (a.i - b.i));
    const rank = new Map<number, number>();
    ordered.forEach((x, r) => rank.set(x.i, r + 1));
    return rank;
  });
  const out: Hole[] = [];
  let num = 0;
  nines.forEach((n, j) => {
    n.holes.forEach((h, i) => {
      num += 1;
      const r = rankMaps[j].get(i) || (i + 1);
      out.push({ ...h, num, si: (r - 1) * k + j + 1, nine: n.name });
    });
  });
  return out;
}

// The three standard two-nine combinations for a 27-hole course, by nine name.
export function ninePresets(nines: Nine[]): { label: string; pick: number[] }[] {
  if (nines.length < 2) return [];
  const combos: { label: string; pick: number[] }[] = [];
  for (let a = 0; a < nines.length; a++) for (let b = a + 1; b < nines.length; b++) {
    combos.push({ label: `${nines[a].name} + ${nines[b].name}`, pick: [a, b] });
  }
  if (nines.length >= 3) combos.push({ label: "All " + nines.length * 9 + " holes", pick: nines.map((_, i) => i) });
  return combos;
}

// ---- Money settlement (auto settle-up) ----
// Sum per-game, per-player dollar results into one net balance per player.
export function netFromGames(games: Record<string, Record<string, number>>): Record<string, number> {
  const net: Record<string, number> = {};
  for (const g of Object.values(games)) for (const [pid, amt] of Object.entries(g)) net[pid] = (net[pid] || 0) + amt;
  return net;
}

// Reduce net balances (which sum to ~0) to the fewest cash transfers. Greedy largest-debtor /
// largest-creditor matching — minimal or near-minimal payments, which is all that matters here.
export function settleUp(net: Record<string, number>): { from: string; to: string; amount: number }[] {
  const bal = Object.entries(net).map(([id, v]) => ({ id, c: Math.round(v * 100) })).filter((x) => x.c !== 0);
  const debt = bal.filter((x) => x.c < 0).map((x) => ({ id: x.id, c: -x.c })).sort((a, b) => b.c - a.c);
  const cred = bal.filter((x) => x.c > 0).map((x) => ({ ...x })).sort((a, b) => b.c - a.c);
  const tx: { from: string; to: string; amount: number }[] = [];
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length) {
    const m = Math.min(debt[i].c, cred[j].c);
    if (m > 0) tx.push({ from: debt[i].id, to: cred[j].id, amount: m / 100 });
    debt[i].c -= m; cred[j].c -= m;
    if (debt[i].c === 0) i++;
    if (cred[j].c === 0) j++;
  }
  return tx;
}

// ---- Per-game money (auto settle-up) ----
export interface Stakes { skins?: number; nassau?: number; wolf?: number; nines?: number; vegas?: number; sixes?: number; bestball?: number }

// Turn each active game's live result into a zero-sum dollar result per player, using the round's
// stakes. Point games settle at $/point vs. the field average; match games pay the stake per player
// per segment; skins pays per-skin (with carryovers) from everyone. Returns a {game: {pid:$}} map.
export function computeMoney(state: RoundState, stakes: Stakes): Record<string, Record<string, number>> {
  const P = state.players, n = P.length;
  const g = state.games || ({} as any);
  const f = state.formats || ({} as any);
  const course = state.course;
  const [t1, t2] = pairTeams(state);
  const zero = (): Record<string, number> => Object.fromEntries(P.map((p) => [p.id, 0]));
  const games: Record<string, Record<string, number>> = {};
  const add = (label: string, m: Record<string, number>) => { if (Object.values(m).some((v) => Math.abs(v) > 1e-9)) games[label] = m; };
  const gm = computeGames(state);

  // $/point vs. the field average — inherently zero-sum.
  const ptsMoney = (pts: Record<string, number>, stake: number) => {
    const ids = P.map((p) => p.id);
    const mean = ids.reduce((a, id) => a + (pts[id] || 0), 0) / (ids.length || 1);
    const m = zero();
    ids.forEach((id) => { m[id] = ((pts[id] || 0) - mean) * stake; });
    return m;
  };

  // Skins: a won hole pays (carried+1) × stake from every other player.
  if (f.skins && stakes.skins) {
    const m = zero(); let carry = 0;
    course.forEach((h) => {
      const e = P.map((p) => ({ id: p.id, net: rawNet(state, p, h) })).filter((x) => x.net != null) as { id: string; net: number }[];
      if (e.length !== n || n < 2) return;
      const min = Math.min(...e.map((x) => x.net));
      const low = e.filter((x) => x.net === min);
      if (low.length === 1) { const sk = carry + 1, w = low[0].id; P.forEach((p) => { if (p.id === w) m[p.id] += sk * stakes.skins! * (n - 1); else m[p.id] -= sk * stakes.skins!; }); carry = 0; }
      else carry++;
    });
    add("Skins", m);
  }

  if (g.wolf && (n === 3 || n === 4) && stakes.wolf && gm.wolf) add("Wolf", ptsMoney(gm.wolf.points, stakes.wolf));
  if (g.nines && n === 3 && stakes.nines && gm.nines) add("Nines", ptsMoney(gm.nines.points, stakes.nines));
  if (g.sixes && n === 4 && stakes.sixes && gm.sixes) add("Sixes", ptsMoney(gm.sixes.points, stakes.sixes));

  if (g.vegas && n === 4 && stakes.vegas && gm.vegas) {
    const diff = ((gm.vegas.pts[0] || 0) - (gm.vegas.pts[1] || 0)) * stakes.vegas;
    const m = zero(); t1.forEach((p) => (m[p.id] = diff / 2)); t2.forEach((p) => (m[p.id] = -diff / 2));
    add("Vegas", m);
  }

  if (g.nassau && n === 4 && stakes.nassau) {
    const m = zero(); const S = stakes.nassau;
    const seg = (lo: number, hi: number) => { const u = holesUp(state, t1, t2, lo, hi); if (u > 0) { t1.forEach((p) => (m[p.id] += S)); t2.forEach((p) => (m[p.id] -= S)); } else if (u < 0) { t1.forEach((p) => (m[p.id] -= S)); t2.forEach((p) => (m[p.id] += S)); } };
    seg(1, 9); seg(10, 18); seg(1, 18);
    ((state.presses?.nassau) || []).forEach((start) => { if (start <= 9) seg(start, 9); else seg(start, 18); });
    add("Nassau", m);
  }

  if (g.bestball && n === 4 && stakes.bestball && gm.bestball) {
    const m = zero(); const S = stakes.bestball, at = gm.bestball.a.toPar, bt = gm.bestball.b.toPar;
    if (at < bt) { t1.forEach((p) => (m[p.id] += S)); t2.forEach((p) => (m[p.id] -= S)); }
    else if (bt < at) { t1.forEach((p) => (m[p.id] -= S)); t2.forEach((p) => (m[p.id] += S)); }
    add("Best Ball", m);
  }

  return games;
}

// --- Estimated handicap from device round history (WHS-style, course-rating-unknown) ---
// We don't capture slope/course rating, so differential ≈ (gross − par) normalized to 18 holes
// (equivalent to assuming slope 113 and rating = par). Honest approximation, labelled "estimated".
export type RoundDiff = { date: number; diff: number };
export function roundDiffs(raw: any[]): RoundDiff[] {
  const out: RoundDiff[] = [];
  for (const r of raw || []) {
    if (r?.sim) continue;                                // simulator golf never enters an outdoor handicap
    const course = holesFor<Hole>(r, r.me); const sc = (r.scores || {})[r.me] || {}; // the golfer's own card (tee / category)
    let gross = 0, par = 0, hp = 0, unknown = false; // a played hole whose par nobody recorded: no differential can be worked out (it used to count as par 0)
    for (const h of course) { const s = sc[h.num]; if (s != null) { gross += s; if (Number(h.par) >= 3) par += h.par; else unknown = true; hp++; } }
    if (hp >= 9 && !unknown) out.push({ date: r.endedAt || r.savedAt || 0, diff: (gross - par) * (18 / hp) });
  }
  return out.sort((a, b) => b.date - a.date); // newest first
}
// WHS "best N of last 20" table, simplified, with low-count adjustments.
export function estimateHandicap(diffs: RoundDiff[]): { index: number; n: number; used: number } | null {
  const last = diffs.slice(0, 20); const n = last.length;
  if (n < 3) return null;
  const pick = (m: number): [number, number] => {
    if (m >= 20) return [8, 0]; if (m >= 19) return [7, 0]; if (m >= 17) return [6, 0];
    if (m >= 15) return [5, 0]; if (m >= 12) return [4, 0]; if (m >= 9) return [3, 0];
    if (m >= 7) return [2, 0]; if (m >= 6) return [2, -1]; if (m === 5) return [1, 0];
    if (m === 4) return [1, -1]; return [1, -2];
  };
  const [cnt, adj] = pick(n);
  const lowest = [...last].sort((a, b) => a.diff - b.diff).slice(0, cnt);
  const index = lowest.reduce((s, d) => s + d.diff, 0) / lowest.length + adj;
  return { index: Math.round(index * 10) / 10, n, used: cnt };
}
export const fmtIndex = (i: number) => (i < 0 ? `+${Math.abs(i).toFixed(1)}` : i.toFixed(1));

// B3 basic course-data integrity (golfer-facing). Flags LIKELY scorecard errors so a data defect is obvious
// and one tap from a fix — WITHOUT auto-correcting or fabricating. It uses only the scorecard itself (par +
// the selected tee's yardage): a par that is out of range, OR a par that is grossly inconsistent with its
// yardage (e.g. a 145-yard hole labeled par 5 — the owner's actual defect), OR an unusual total par. It never
// changes par from distance alone; it only reports. Geometry/cross-source/catalog-wide QA/QC is B4/Package C
// (docs/GSS_COURSE_DATA_QA.md). A hole with no yardage yet is not yardage-flagged (unknown, not conflicting).
export type ParIssue = { num: number; reason: string };
export function courseIntegrityReport(course: any[]): { issues: ParIssue[]; totalNote: string } {
  const issues: ParIssue[] = [];
  for (const h of course || []) {
    const par = Number(h.par) || 0; const yds = Number(h.yards) || 0; const num = h.num;
    if (par < 3 || par > 6) { issues.push({ num, reason: `par ${par || "—"} is out of range (3–6)` }); continue; }
    if (yds > 0) {
      // Yardage grossly inconsistent with par. Thresholds are deliberately conservative — they catch a
      // mislabeled hole (a short "par 5", a long "par 3") without false-flagging legitimate short/long holes.
      if (par === 5 && yds < 350) issues.push({ num, reason: `par 5 but only ${yds} yds — looks like a par 3/4` });
      else if (par === 4 && yds < 200) issues.push({ num, reason: `par 4 but only ${yds} yds — check the par` });
      else if (par === 3 && yds > 300) issues.push({ num, reason: `par 3 but ${yds} yds — looks like a par 4/5` });
      else if (par === 6 && yds < 550) issues.push({ num, reason: `par 6 but only ${yds} yds — check the par` });
    }
  }
  const n = (course || []).length;
  const total = (course || []).reduce((s: number, h: any) => s + (Number(h.par) || 0), 0);
  let totalNote = "";
  if (n === 18 && (total < 66 || total > 76)) totalNote = `Total par ${total} is unusual for 18 holes (typically 68–73) — double-check the pars.`;
  else if (n === 9 && (total < 32 || total > 38)) totalNote = `Total par ${total} is unusual for 9 holes (typically 34–37) — double-check the pars.`;
  return { issues, totalNote };
}

// --- Field skins: lowest score on a hole wins across the WHOLE field; ties carry over. ---
// Settles a hole only once every current player has a score on it (so live results are correct
// as groups finish at different paces). useNet applies handicap strokes per hole.
export function computeFieldSkins(state: RoundState, useNet: boolean): { skins: Record<string, number>; carry: number; settled: number; log: { hole: number; winner: string | null; skins: number; carried?: number }[] } {
  const players = state.players || [];
  const scores: any = (state as any).scores || {};
  const course = state.course || [];
  const skins: Record<string, number> = {}; players.forEach((p) => (skins[p.id] = 0));
  let carry = 0, settled = 0;
  const log: { hole: number; winner: string | null; skins: number; carried?: number }[] = [];
  for (const h of course) {
    const entries = players.map((p) => {
      const s = (scores[p.id] || {})[h.num];
      if (s == null) return null;
      const val = useNet ? s - strokesOn(p.hcp, playerHole(state, p.id, h).si, playerSis(state, p.id)) : s;
      return { id: p.id, val };
    }).filter(Boolean) as { id: string; val: number }[];
    if (entries.length < players.length || players.length < 2) break; // field hasn't finished this hole
    settled++;
    const lo = Math.min(...entries.map((e) => e.val));
    const winners = entries.filter((e) => e.val === lo);
    if (winners.length === 1) {
      const won = carry + 1; skins[winners[0].id] += won;
      log.push({ hole: h.num, winner: winners[0].id, skins: won }); carry = 0;
    } else {
      carry += 1; log.push({ hole: h.num, winner: null, skins: 0, carried: carry });
    }
  }
  return { skins, carry, settled, log };
}
