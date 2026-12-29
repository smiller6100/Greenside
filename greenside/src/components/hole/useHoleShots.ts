// R-SHARED-1 (S3) — personal shot tracking for the hole experience: the ONE useShotTracking store (identity-
// scoped key supplied by the format, e.g. gs:shots:<round>:<identity> or gs:cupshots:<match>:<identity> — keys
// unchanged), plus the club list (the golfer's own My Bag clubs with stable ids, else the generic set), the
// selected club and the last record/undo message.
// The club stays as the golfer left it: over holes, rounds and restarts, for each golfer on this phone, until they pick another.
// A club that is not in the bag right now (the account's bag has not arrived yet) is not forgotten, only not offered.
import { useEffect, useState } from "react";
import { useShotTracking, type ClubRef, type FixInput, type LieAt, type ShotResult, type ShotStart } from "../../lib/useShotTracking";
import { CLUB_KEY, parseShotKey } from "../../lib/shotStore";
import type { Club } from "../../lib/bag"; import type { Aim } from "../../lib/shotRules";

export const GENERIC_CLUBS = ["Dr", "3w", "5w", "Hyb", "3i", "4i", "5i", "6i", "7i", "8i", "9i", "PW", "GW", "SW", "LW"];

export function shotClubsFor(bag: Club[]): ClubRef[] {
  const own = bag.filter((c) => c.type !== "putter");
  return own.length ? own.map((c) => ({ id: c.id, name: c.name })) : GENERIC_CLUBS.map((n) => ({ name: n }));
}
export const sameClub = (a: ClubRef, b: ClubRef) => (a.id && b.id ? a.id === b.id : a.name === b.name);

const GOLFERS = 8, SAY_MS = 7000;
const kept = (): Record<string, ClubRef> => { try { const v = JSON.parse(localStorage.getItem(CLUB_KEY) || "{}"); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const clubOf = (who: string): ClubRef | null => { const c = kept()[who]; return c && typeof c.name === "string" ? c : null; };
const keepClub = (who: string, c: ClubRef) => { try { const { [who]: _, ...rest } = kept(); localStorage.setItem(CLUB_KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest), [who, { id: c.id, name: c.name }]].slice(-GOLFERS)))); } catch { /* storage is full: kept until the app closes */ } };

export function useHoleShots(storageKey: string, bag: Club[]) {
  const track = useShotTracking(storageKey), who = parseShotKey(storageKey)?.who || "guest";
  const [want, setWant] = useState(() => ({ who, club: clubOf(who) }));
  let mine = want; if (want.who !== who) { mine = { who, club: clubOf(who) }; setWant(mine); }   // another golfer on this phone: their own club
  const [msg, setMsg] = useState("");
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), SAY_MS); return () => clearTimeout(t); }, [msg]);
  const clubs = shotClubsFor(bag), sel: ClubRef = (mine.club && clubs.find((c) => sameClub(c, mine.club!))) || clubs[0];
  const setSel = (c: ClubRef) => { setWant({ who, club: c }); keepClub(who, c); };
  const told = (r: ShotResult): ShotResult => { setMsg(r.ok ? "" : r.reason); return r; };
  const mark = (holeNum: number, fix: FixInput | null, start: ShotStart | null, lieAt?: LieAt, aims?: Aim[]) => told(track.mark(holeNum, sel, fix, start, lieAt, aims));
  const refuse = (reason: string) => told({ ok: false, reason });
  const undo = (holeNum: number) => told(track.undo(holeNum));
  return { ...track, clubs, sel, setSel, msg, say: setMsg, mark, undo, refuse };
}
export type HoleShots = ReturnType<typeof useHoleShots>;
