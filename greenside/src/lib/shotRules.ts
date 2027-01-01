// P16-B — tracked shots: what one shot is, and the ONE calculation that turns shots into a club's distance. Pure; shared by
// the phone (My Bag, the caddie, Stats) and the account's own store on the server, so every place gives the same answer.
//
// The rules, each of which a golfer can repeat by hand from the list of shots:
//   1. A shot counts when it is from the last 12 months, GPS MEASURED both ends (the ball's last marked spot or the golfer's
//      own position on the tee, never a point on the map), it was within 10 m at both, and it was not played from rough or sand.
//   2. The newest 30 of those are read. Part swings and mishits (under three quarters of the club's longer shots) and shots
//      no club makes (a mark that was missed: over a quarter longer) are left out.
//   3. The typical distance is the MIDDLE one, and "usually" is the middle half. Under 5 shots nothing is said.
// A tracked distance is where the ball FINISHED, roll included. It is never called a carry.
//
// B4 — left and right of the target:
//   4. A shot has a side only when the golfer SET a target on the map while standing at that ball, on good GPS. The flag, the
//      map's own target and a target left over from the shot before are not an aim, and no older shot is ever given one. A ball that
//      went backwards or finished more than 45 degrees off that line has no side; its distance still counts.
//   5. The side is learned from the same shots as the distance (rule 2). Under 5 of them with a target nothing is said, and it
//      is Reliable on its own count: 15 with a target, over 3 rounds.

export type ShotLie = "tee" | "fairway" | "rough" | "bunker" | "green";
/** Where the distance was measured from: the last marked ball, where the golfer stood on the tee, or only a point on the map
 *  (the mapped box of their tee, or the start of the mapped hole). A map point is not where the ball was: such a distance is
 *  shown as approximate and never learned from. */
export type ShotFrom = "shot" | "stood" | "box" | "map";
export interface Shot {
  id?: string; clubId?: string; club: string; lat: number; lng: number; recordedAt: number; fixTs: number | null;
  dist: number | null; acc?: number; from?: ShotFrom; acc0?: number; lie?: ShotLie;
  /** where the golfer aimed this shot [lat, lng], and how far the ball finished from that line in yards: + right, - left. Both or neither. */ aim?: [number, number]; side?: number;
}
export type HoleShots = Record<number, Shot[]>;
/** One shot as the distance calculation needs it: no position. */
export type ShotRow = { id: string; r: string; h: number; c: string; n: string; d: number; at: number; /** yards from the line they aimed on: + right, - left */ s?: number };

export const YEAR = 365 * 86400000, MAX_HOLE_SHOTS = 40, MAX_ROUND_SHOTS = 400, GOOD_GPS_M = 10, NEWEST = 30, MIN_SHOTS = 5, RELIABLE_SHOTS = 15, RELIABLE_ROUNDS = 3;
const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

/** Older shots carry no id: the time and hole name them, the same way on every phone. */
export const shotId = (s: Shot, hole: number): string => (s.id ? String(s.id) : `t${Math.round(Number(s.recordedAt) || 0).toString(36)}h${hole}`);

/** The ground of the GS2 Test Golf Club (worker/sandboxCourse.ts): open country, no golf course. A shot marked there is a test, whatever its round says. */
export const onTestGround = (lat: unknown, lng: unknown): boolean => { const a = Number(lat) - 43.2204, b = Number(lng) + 89.7012; return Math.abs(a) < 0.0095 && b > -0.0135 && b < 0.0065; };
/** GPS itself measured where this shot started. */
export const measuredStart = (from: ShotFrom | undefined): boolean => from === "shot" || from === "stood";
// ---- the aim
export type Aim = { ll: [number, number]; /** where the golfer stood when they set it */ at: [number, number] };
const M_YD = 1.0936133, RADS = Math.PI / 180;
const flat = (o: number[], p: number[]): [number, number] => [(p[1] - o[1]) * Math.cos(o[0] * RADS) * 111320 * M_YD, (p[0] - o[0]) * 110540 * M_YD];
export const AIM_NEAR = 20, AIM_MIN = 20, AIM_WIDE = 45; // yards from the ball, yards to the target, degrees off the line
/** The target that was this shot's aim: the last one set while the golfer stood at the ball, and nearer to where it was played from than to
 *  where it finished (a target set at the ball's new place is for the next shot). `aims` in the order they were set. */
export function aimOf(aims: Aim[], start: number[] | null, end: number[]): { aim: [number, number]; side: number } | null {
  if (!start) return null;
  for (let i = (aims || []).length - 1; i >= 0; i--) {
    const a = aims[i], near = Math.hypot(...flat(start, a.at)); if (near > AIM_NEAR || near >= Math.hypot(...flat(end, a.at))) continue;
    const [tx, ty] = flat(start, a.ll), [bx, by] = flat(start, end), t = Math.hypot(tx, ty), b = Math.hypot(bx, by); if (t < AIM_MIN || b < 1) return null;
    // Forward along the line first, then across it. A ball that went back, or finished more than 45 degrees off, was not played at that target: it
    // has no side (its distance still counts). The distance across alone cannot tell straight ahead from straight back: both are 0.
    const fwd = (bx * tx + by * ty) / t, side = (bx * ty - by * tx) / t; if (Math.abs(Math.atan2(side, fwd)) > AIM_WIDE * RADS) return null;
    return { aim: a.ll, side: Math.round(side) };
  }
  return null;
}
/** The targets that can still be meant for the shot after a marked one: not those set while the golfer stood where that one was played from (a ball that
 *  went a few yards lies close enough to the old spot for its target to look like the new one's). `spots`: where the balls lay, the start first. */
export function aimsAfter(aims: Aim[], spots: number[][]): Aim[] {
  const here = spots[spots.length - 1], before = spots.slice(0, -1); if (!here || !before.length) return aims || [];
  return (aims || []).filter((a) => { const n = Math.hypot(...flat(here, a.at)); return before.every((b) => n < Math.hypot(...flat(b, a.at))); });
}
/** Asked again of a shot already stored, whatever phone it came from: more than 45 degrees off its target it was not played at it. */
const sideOf = (s: Shot, d: number): number | null => { const v = s.aim ? num(s.side) : null; return v == null || Math.abs(v) > d * Math.sin(AIM_WIDE * RADS) ? null : Math.round(v); };

/** Records from before a shot kept its start: the first of a hole was measured from the map, the others from the ball before them. Written down once,
 *  so that deleting the ball before does not change what a distance means. */
export const withStarts = (h: HoleShots): HoleShots => Object.fromEntries(Object.entries(h || {}).map(([k, l]) => [k, (Array.isArray(l) ? l : []).map((s, i) => (s.from ? s : { ...s, id: shotId(s, Number(k)), from: i ? "shot" as const : "map" as const, ...(i && s.acc0 == null && l[i - 1].acc != null ? { acc0: l[i - 1].acc } : {}) }))]));

/** Shots of one round that say something about a club. `r` names the round. */
export function rowsOf(r: string, holes: HoleShots | null | undefined, now: number): ShotRow[] {
  const out: ShotRow[] = [];
  for (const [hk, list] of Object.entries(holes || {})) {
    const h = Number(hk); if (!Array.isArray(list)) continue;
    list.forEach((s, i) => {
      if (!s) return; const d = num(s.dist), at = num(s.recordedAt) || 0, acc = num(s.acc), prev = i ? list[i - 1] : null;
      const from: ShotFrom = s.from || (i ? "shot" : "map"), acc0 = from === "shot" ? num(s.acc0 ?? prev?.acc) : num(s.acc0);
      if (d == null || d < 20 || d > 420 || !measuredStart(from) || onTestGround(s.lat, s.lng) || at > now + 86400000 || now - at > YEAR) return;
      if (acc == null || acc > GOOD_GPS_M || acc0 == null || acc0 > GOOD_GPS_M) return;
      if (s.lie === "rough" || s.lie === "bunker" || s.lie === "green") return;
      const side = sideOf(s, d); out.push({ id: shotId(s, h), r, h, c: String(s.clubId || ""), n: String(s.club || ""), d: Math.round(d), at, ...(side != null ? { s: side } : {}) });
    });
  }
  return out;
}
/** A club is its own id; a golfer without a bag has only the club's name. */
export const clubKey = (x: { c: string; n: string }): string => x.c || "n:" + x.n;
/** The newest `NEWEST` of each club: all the calculation ever reads. */
export function newestRows(rows: ShotRow[]): ShotRow[] {
  const by = new Map<string, ShotRow[]>(); for (const x of rows) { const k = clubKey(x), a = by.get(k); if (a) a.push(x); else by.set(k, [x]); }
  return [...by.values()].flatMap((a) => a.sort((x, y) => y.at - x.at || (x.id < y.id ? 1 : -1)).slice(0, NEWEST));
}

export type ShotLevel = "learning" | "reliable";
/** Left and right of the target, in yards (+ right). `lo`..`hi`: the middle half; `p10`..`p90`: without the farthest tenth on each side. */
export type SideDist = { n: number; rounds: number; level: ShotLevel; lo: number; hi: number; p10: number; p90: number };
/** `p10`..`p90`: without the shortest and the longest tenth. Distance and side are read apart: together they do not say how many shots finish in one area. `side`: only from 5 shots with a target; `aimed`: how many there are. */
export type ClubDist = { key: string; name: string; n: number; mid: number; lo: number; hi: number; p10: number; p90: number; rounds: number; level: ShotLevel; aimed: number; side: SideDist | null; used: ShotRow[]; left: ShotRow[] };
const at = (l: number[], q: number): number => { const p = (l.length - 1) * q, i = Math.floor(p); return i + 1 < l.length ? l[i] + (l[i + 1] - l[i]) * (p - i) : l[i]; };
const levelOf = (n: number, rounds: number): ShotLevel => (n >= RELIABLE_SHOTS && rounds >= RELIABLE_ROUNDS ? "reliable" : "learning");
function sideDist(l: ShotRow[]): SideDist | null {
  if (l.length < MIN_SHOTS) return null; const s = l.map((x) => x.s as number).sort((a, b) => a - b), rounds = new Set(l.map((x) => x.r)).size, r = (q: number) => Math.round(at(s, q)) || 0;
  return { n: l.length, rounds, level: levelOf(l.length, rounds), lo: r(0.25), hi: r(0.75), p10: r(0.1), p90: r(0.9) };
}
/** What the shots say about each club. A club with fewer than 5 shots that count is not in the answer. */
export function clubDistances(rows: ShotRow[], now = Date.now()): Map<string, ClubDist> {
  const by = new Map<string, ShotRow[]>(), seen = new Set<string>();
  for (const x of rows) { const u = x.r + "|" + x.id; if (seen.has(u) || now - x.at > YEAR) continue; seen.add(u); const k = clubKey(x), a = by.get(k); if (a) a.push(x); else by.set(k, [x]); }
  const out = new Map<string, ClubDist>();
  for (const [key, all] of by) {
    const l = newestRows(all); if (l.length < MIN_SHOTS) continue;
    const long = at(l.map((x) => x.d).sort((a, b) => a - b), 0.75), used = l.filter((x) => x.d >= long * 0.75 && x.d <= long * 1.25); if (used.length < MIN_SHOTS) continue;
    const s = used.map((x) => x.d).sort((a, b) => a - b), rounds = new Set(used.map((x) => x.r)).size, aimed = used.filter((x) => x.s != null);
    out.set(key, { key, name: l[0].n, n: used.length, mid: Math.round(at(s, 0.5)), lo: Math.round(at(s, 0.25)), hi: Math.round(at(s, 0.75)), p10: Math.round(at(s, 0.1)), p90: Math.round(at(s, 0.9)), rounds, level: levelOf(used.length, rounds), aimed: aimed.length, side: sideDist(aimed), used, left: l.filter((x) => !used.includes(x)) });
  }
  return out;
}
/** "4 left to 12 right": the golfer's own words for a pair of sides, in the unit `f` writes. */
export function sideWords(lo: number, hi: number, f: (n: number) => number | string = (n) => n): string {
  const w = (n: number) => (Math.abs(n) < 1 ? "on line" : `${f(Math.abs(n))} ${n < 0 ? "left" : "right"}`); if (lo * hi > 0) { const [a, b] = lo > 0 ? [lo, hi] : [hi, lo]; return `${f(Math.abs(a))} to ${f(Math.abs(b))} ${lo > 0 ? "right" : "left"}`; } return `${w(lo)} to ${w(hi)}`;
}
export const LEVEL_WORD: Record<ShotLevel, string> = { learning: "Learning", reliable: "Reliable" };
/** What a level means, in the golfer's own numbers. */
export function levelWhy(d: Pick<ClubDist, "n" | "rounds" | "level">): string {
  const s = `${d.n} shots from ${d.rounds} round${d.rounds === 1 ? "" : "s"}`; if (d.level === "reliable") return `${s} in the last 12 months.`;
  const more = Math.max(0, RELIABLE_SHOTS - d.n), rd = Math.max(0, RELIABLE_ROUNDS - d.rounds);
  return `${s}. Reliable ${more ? `after ${more} more` : ""}${more && rd ? ", " : ""}${rd ? `${more ? "over" : "after"} ${rd} more round${rd === 1 ? "" : "s"}` : ""}.`;
}

/** Offer the tracked distance? Only when the bag has nothing of the golfer's own for this club, or differs by enough to
 *  change a club choice, and never again after "keep" until the shots move on. `bagEnd` = where the bag says it finishes. */
export function worthOffering(d: ClubDist | undefined, bagEnd: number | null, own: boolean, kept?: number | null): boolean {
  if (!d) return false; const gap = Math.max(5, Math.round(d.mid * 0.03));
  if (kept != null && Math.abs(d.mid - kept) < gap) return false;
  return bagEnd == null || !own ? bagEnd == null || Math.abs(d.mid - bagEnd) >= 1 : Math.abs(d.mid - bagEnd) >= gap;
}
