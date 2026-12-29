// R-SHARED-1 (S3) — personal shot tracking for the hole experience: the ONE useShotTracking store (identity-
// scoped key supplied by the format, e.g. gs:shots:<round>:<identity> or gs:cupshots:<match>:<identity> — keys
// unchanged), plus the club list (the golfer's own My Bag clubs with stable ids, else the generic set), the
// selected club (kept valid + current across bag edits/renames) and the last record/undo message.
import { useEffect, useState } from "react";
import { useShotTracking, type ClubRef, type FixInput, type LieAt, type ShotStart } from "../../lib/useShotTracking";
import type { Club } from "../../lib/bag"; import type { Aim } from "../../lib/shotRules";

export const GENERIC_CLUBS = ["Dr", "3w", "5w", "Hyb", "3i", "4i", "5i", "6i", "7i", "8i", "9i", "PW", "GW", "SW", "LW"];

export function shotClubsFor(bag: Club[]): ClubRef[] {
  const own = bag.filter((c) => c.type !== "putter");
  return own.length ? own.map((c) => ({ id: c.id, name: c.name })) : GENERIC_CLUBS.map((n) => ({ name: n }));
}

export function useHoleShots(storageKey: string, bag: Club[]) {
  const track = useShotTracking(storageKey);
  const [sel, setSel] = useState<ClubRef>({ name: "Dr" });
  const [msg, setMsg] = useState("");
  const clubs = shotClubsFor(bag);
  useEffect(() => {
    if (!clubs.length) return;
    const cur = clubs.find((c) => (sel.id && c.id ? c.id === sel.id : c.name === sel.name));
    if (!cur) setSel(clubs[0]);
    else if (cur.id !== sel.id || cur.name !== sel.name) setSel(cur); // rename: keep id, update name
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bag]);
  const mark = (holeNum: number, fix: FixInput | null, start: ShotStart | null, lieAt?: LieAt, aims?: Aim[]) => { const r = track.mark(holeNum, sel, fix, start, lieAt, aims); setMsg(r.ok ? "" : r.reason); };
  const undo = (holeNum: number) => { const r = track.undo(holeNum); setMsg(r.ok ? "" : r.reason); };
  return { ...track, clubs, sel, setSel, msg, mark, undo };
}
export type HoleShots = ReturnType<typeof useHoleShots>;
