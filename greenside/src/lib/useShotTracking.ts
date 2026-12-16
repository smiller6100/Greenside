// R-SHARED-1 / P2 — ONE shared shot-tracking implementation for every format's hole view. Extracted from
// everyday golf (the reference). A shot records the viewer's current position + chosen club and the distance
// from the previous shot (or the tee). Only a CURRENT fix may record a shot (freshness at point of use — a
// stale/last-known fix must not drop a shot where the golfer no longer is). Per-round storage key so each
// round/match keeps its own shots; the hole experience is shared, the data is scoped by the caller's key.
import { useState, useCallback } from "react";

export interface Shot { club: string; lat: number; lng: number; ts: number; dist: number | null; }

const toYds = (m: number) => Math.round(m * 1.09361);
const havM = (a: number[], b: number[]) => {
  const R = 6371000, d = Math.PI / 180; const dLa = (b[0] - a[0]) * d, dLn = (b[1] - a[1]) * d;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * d) * Math.cos(b[0] * d) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// PURE shot-append decision — the recording logic in one testable place. Returns the new shots map, or null
// for a no-op (no fix, or a non-current fix: freshness enforced here). Distance is measured from the previous
// shot on this hole, else from teePos.
export function appendShot(cur: Record<number, Shot[]>, holeNum: number, club: string, fix: { lat: number; lng: number } | null, reliable: boolean, teePos: number[] | null, now = Date.now()): Record<number, Shot[]> | null {
  if (!fix || !reliable) return null;
  const list = cur[holeNum] || [];
  const prev = list.length ? [list[list.length - 1].lat, list[list.length - 1].lng] : teePos;
  const dist = prev ? toYds(havM(prev, [fix.lat, fix.lng])) : null;
  return { ...cur, [holeNum]: [...list, { club, lat: fix.lat, lng: fix.lng, ts: now, dist }] };
}

export interface ShotTracking {
  shots: Record<number, Shot[]>;
  open: boolean;
  setOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  countFor: (holeNum: number) => number;
  // Record a shot for `holeNum` with `club` at `fix`. No-op (returns false) unless the fix is present AND
  // current (`reliable`). Distance is measured from the previous shot, else from `teePos` if given.
  mark: (holeNum: number, club: string, fix: { lat: number; lng: number } | null, reliable: boolean, teePos: number[] | null) => boolean;
  undo: (holeNum: number) => void;
}

export function useShotTracking(storageKey: string): ShotTracking {
  const [shots, setShots] = useState<Record<number, Shot[]>>(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch { return {}; }
  });
  const [open, setOpen] = useState(false);
  const persist = (s: Record<number, Shot[]>) => { try { localStorage.setItem(storageKey, JSON.stringify(s)); } catch { /* best-effort */ } };

  const mark = useCallback((holeNum: number, club: string, fix: { lat: number; lng: number } | null, reliable: boolean, teePos: number[] | null) => {
    if (!fix || !reliable) return false; // only a CURRENT fix records a shot
    let recorded = false;
    setShots((cur) => { const next = appendShot(cur, holeNum, club, fix, reliable, teePos); if (!next) return cur; persist(next); recorded = true; return next; });
    return recorded;
  }, []);

  const undo = useCallback((holeNum: number) => {
    setShots((cur) => { const list = cur[holeNum] || []; if (!list.length) return cur; const next = { ...cur, [holeNum]: list.slice(0, -1) }; persist(next); return next; });
  }, []);

  const countFor = useCallback((holeNum: number) => shots[holeNum]?.length || 0, [shots]);
  return { shots, open, setOpen, countFor, mark, undo };
}
