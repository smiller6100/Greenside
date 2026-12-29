// P16-B — tracked shots: what one shot is, and the ONE calculation that turns shots into a club's distance. Pure; shared by
// the phone (My Bag, the caddie, Stats) and the account's own store on the server, so every place gives the same answer.
//
// The rules, each of which a golfer can repeat by hand from the list of shots:
//   1. A shot counts when it is from the last 12 months, its START is known (the ball's last marked spot, the golfer's own
//      position on the tee, or the mapped box of their tee), GPS was within 10 m at both ends, and it was not played from
//      rough or sand.
//   2. The newest 30 of those are read. Part swings and mishits (under three quarters of the club's longer shots) and shots
//      no club makes (a mark that was missed: over a quarter longer) are left out.
//   3. The typical distance is the MIDDLE one, and "usually" is the middle half. Under 5 shots nothing is said.
// A tracked distance is where the ball FINISHED, roll included. It is never called a carry.

export type ShotLie = "tee" | "fairway" | "rough" | "bunker" | "green";
/** Where the distance was measured from: the last marked ball, where the golfer stood on the tee, the mapped box of their
 *  tee, or only the start of the mapped hole (often another tee, so it is shown as approximate and never learned from). */
export type ShotFrom = "shot" | "stood" | "box" | "map";
export interface Shot {
  id?: string; clubId?: string; club: string; lat: number; lng: number; recordedAt: number; fixTs: number | null;
  dist: number | null; acc?: number; from?: ShotFrom; acc0?: number; lie?: ShotLie;
}
export type HoleShots = Record<number, Shot[]>;
/** One shot as the distance calculation needs it: no position. */
export type ShotRow = { id: string; r: string; h: number; c: string; n: string; d: number; at: number };

export const YEAR = 365 * 86400000, GOOD_GPS_M = 10, NEWEST = 30, MIN_SHOTS = 5, RELIABLE_SHOTS = 15, RELIABLE_ROUNDS = 3;
const num = (x: unknown): number | null => (x == null || x === "" || !Number.isFinite(Number(x)) ? null : Number(x));

/** Older shots carry no id: the time and hole name them, the same way on every phone. */
export const shotId = (s: Shot, hole: number): string => (s.id ? String(s.id) : `t${Math.round(Number(s.recordedAt) || 0).toString(36)}h${hole}`);

/** Shots of one round that say something about a club. `r` names the round. */
export function rowsOf(r: string, holes: HoleShots | null | undefined, now: number): ShotRow[] {
  const out: ShotRow[] = [];
  for (const [hk, list] of Object.entries(holes || {})) {
    const h = Number(hk); if (!Array.isArray(list)) continue;
    list.forEach((s, i) => {
      if (!s) return; const d = num(s.dist), at = num(s.recordedAt) || 0, acc = num(s.acc), prev = i ? list[i - 1] : null;
      const from: ShotFrom = s.from || (i ? "shot" : "map"), acc0 = from === "box" ? 0 : from === "shot" ? num(s.acc0 ?? prev?.acc) : num(s.acc0);
      if (d == null || d < 20 || d > 420 || from === "map" || at > now + 86400000 || now - at > YEAR) return;
      if (acc == null || acc > GOOD_GPS_M || acc0 == null || acc0 > GOOD_GPS_M) return;
      if (s.lie === "rough" || s.lie === "bunker" || s.lie === "green") return;
      out.push({ id: shotId(s, h), r, h, c: String(s.clubId || ""), n: String(s.club || ""), d: Math.round(d), at });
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
export type ClubDist = { key: string; name: string; n: number; mid: number; lo: number; hi: number; rounds: number; level: ShotLevel; used: ShotRow[]; left: ShotRow[] };
const at = (l: number[], q: number): number => { const p = (l.length - 1) * q, i = Math.floor(p); return i + 1 < l.length ? l[i] + (l[i + 1] - l[i]) * (p - i) : l[i]; };
/** What the shots say about each club. A club with fewer than 5 shots that count is not in the answer. */
export function clubDistances(rows: ShotRow[], now = Date.now()): Map<string, ClubDist> {
  const by = new Map<string, ShotRow[]>(), seen = new Set<string>();
  for (const x of rows) { const u = x.r + "|" + x.id; if (seen.has(u) || now - x.at > YEAR) continue; seen.add(u); const k = clubKey(x), a = by.get(k); if (a) a.push(x); else by.set(k, [x]); }
  const out = new Map<string, ClubDist>();
  for (const [key, all] of by) {
    const l = newestRows(all); if (l.length < MIN_SHOTS) continue;
    const long = at(l.map((x) => x.d).sort((a, b) => a - b), 0.75), used = l.filter((x) => x.d >= long * 0.75 && x.d <= long * 1.25); if (used.length < MIN_SHOTS) continue;
    const s = used.map((x) => x.d).sort((a, b) => a - b), rounds = new Set(used.map((x) => x.r)).size;
    out.set(key, { key, name: l[0].n, n: used.length, mid: Math.round(at(s, 0.5)), lo: Math.round(at(s, 0.25)), hi: Math.round(at(s, 0.75)), rounds, level: used.length >= RELIABLE_SHOTS && rounds >= RELIABLE_ROUNDS ? "reliable" : "learning", used, left: l.filter((x) => !used.includes(x)) });
  }
  return out;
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
