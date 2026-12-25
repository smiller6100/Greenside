// R-SHARED-1 (S3) — ONE hole-navigation model for every format: prev/next within the selected layout, and the
// B-4 GPS hole suggestion (confirmed over two consecutive CURRENT fixes, restricted to the layout, suggest-only,
// a dismissed hole is never re-suggested). Extracted from Round.tsx; the Ryder Cup previously had bare
// prev/next with no suggestion. The hole index itself stays owned by the format screen (keyboard shortcuts,
// "first open hole" on entry, etc.), so this hook takes it + its setter.
import { useEffect, useRef, useState } from "react";
import { suggestAdvance, confirmRepeat, playStep, playPos } from "../../lib/holeNav";
import type { CardHole } from "./types";

export interface HoleNavState {
  idx: number;
  count: number;
  canPrev: boolean; canNext: boolean;
  prev: () => void; next: () => void;
  goTo: (num: number) => void;
  suggestion: number | null;            // a confirmed "you're on Hole N" (null = none)
  pos: number;                          // WS-T5 — 1-based position in the golfer's play order (progress)
  dismiss: (num: number) => void;
}

export function useHoleNav(opts: {
  card: CardHole[];
  idx: number;
  setIdx: (f: (i: number) => number) => void;
  holeMap: any;
  gps: { lat: number; lng: number } | null;
  reliable: boolean;
  startIdx?: number;                    // WS-T5 — card index the group started on (shotgun / two tees); prev/next wrap past the last hole
}): HoleNavState {
  const { card, idx, setIdx, holeMap, gps, reliable } = opts;
  const start = opts.startIdx && opts.startIdx > 0 && opts.startIdx < card.length ? opts.startIdx : 0;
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
    canPrev: playStep(idx, count, start, -1) !== idx, canNext: playStep(idx, count, start, 1) !== idx,
    prev: () => setIdx((i) => playStep(i, count, start, -1)),
    next: () => setIdx((i) => playStep(i, count, start, 1)),
    pos: playPos(idx, count, start),
    goTo: (num) => { const i = card.findIndex((h) => h.num === num); if (i >= 0) setIdx(() => i); },
    suggestion: confirmed,
    dismiss: (num) => setDismissed((d) => (d.includes(num) ? d : [...d, num])),
  };
}
