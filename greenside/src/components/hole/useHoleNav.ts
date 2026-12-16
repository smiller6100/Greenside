// R-SHARED-1 (S3) — ONE hole-navigation model for every format: prev/next within the selected layout, and the
// B-4 GPS hole suggestion (confirmed over two consecutive CURRENT fixes, restricted to the layout, suggest-only,
// a dismissed hole is never re-suggested). Extracted from Round.tsx; the Ryder Cup previously had bare
// prev/next with no suggestion. The hole index itself stays owned by the format screen (keyboard shortcuts,
// "first open hole" on entry, etc.), so this hook takes it + its setter.
import { useEffect, useRef, useState } from "react";
import { suggestAdvance, confirmRepeat } from "../../lib/holeNav";
import type { CardHole } from "./types";

export interface HoleNavState {
  idx: number;
  count: number;
  canPrev: boolean; canNext: boolean;
  prev: () => void; next: () => void;
  goTo: (num: number) => void;
  suggestion: number | null;            // a confirmed "you're on Hole N" (null = none)
  dismiss: (num: number) => void;
}

export function useHoleNav(opts: {
  card: CardHole[];
  idx: number;
  setIdx: (f: (i: number) => number) => void;
  holeMap: any;
  gps: { lat: number; lng: number } | null;
  reliable: boolean;
}): HoleNavState {
  const { card, idx, setIdx, holeMap, gps, reliable } = opts;
  const count = card.length;
  const curNum = card[idx]?.num ?? null;
  const [dismissed, setDismissed] = useState<number[]>([]);
  const [confirmed, setConfirmed] = useState<number | null>(null);
  const obs = useRef<{ candidate: number | null; count: number }>({ candidate: null, count: 0 });
  useEffect(() => {
    const holes = holeMap?.available && Array.isArray(holeMap.holes) ? holeMap.holes : [];
    const layoutNums = card.length ? card.map((h) => h.num) : undefined;
    // Only a CURRENT fix may drive automatic hole progression — a stale/last-known fix must not move the card.
    const cand = (gps && reliable && holes.length && curNum != null)
      ? suggestAdvance({ pos: [gps.lat, gps.lng], holes, currentNum: curNum, dismissed, layoutNums })
      : null;
    const r = confirmRepeat(obs.current, cand);
    obs.current = { candidate: r.candidate, count: r.count };
    setConfirmed(r.confirmed ? r.candidate : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gps, reliable, holeMap, curNum, dismissed]);
  return {
    idx, count,
    canPrev: idx > 0, canNext: idx < count - 1,
    prev: () => setIdx((i) => Math.max(0, i - 1)),
    next: () => setIdx((i) => Math.min(count - 1, i + 1)),
    goTo: (num) => { const i = card.findIndex((h) => h.num === num); if (i >= 0) setIdx(() => i); },
    suggestion: confirmed,
    dismiss: (num) => setDismissed((d) => (d.includes(num) ? d : [...d, num])),
  };
}
