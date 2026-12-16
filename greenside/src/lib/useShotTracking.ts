// R-SHARED-1 / P2 — ONE shared shot-tracking implementation for every format's hole view. A shot records the
// viewer's current position + chosen club and the MEASURED displacement from the previous shot (or the tee) —
// kept distinct from the club's entered carry. Integrity (owner requirements):
//   • Storage is scoped by IDENTITY (account/guest + round/match), so another golfer on the same device never
//     inherits personal shots; the hook re-reads when the identity/key changes while mounted; existing
//     round-scoped data is migrated once.
//   • A shot records only from a VALID, CURRENT fix, re-validated at the point of recording (coords, accuracy
//     and original timestamp) — not from a previously rendered flag. Failures return an understandable reason.
//   • Shots store the STABLE club id plus a display-name snapshot, so attribution survives a club rename,
//     edit or removal.
import { useState, useEffect, useCallback } from "react";
import { isValidFix, accuracyState } from "./gpsPolicy";

const STALE_MS = 30000;

export interface Shot { clubId?: string; club: string; lat: number; lng: number; ts: number; dist: number | null; acc?: number; }
export type ShotResult = { ok: true } | { ok: false; reason: string };
export interface ClubRef { id?: string; name: string; }
export interface FixInput { lat: number; lng: number; acc?: number; ts?: number; }

const toYds = (m: number) => Math.round(m * 1.09361);
const havM = (a: number[], b: number[]) => {
  const R = 6371000, d = Math.PI / 180; const dLa = (b[0] - a[0]) * d, dLn = (b[1] - a[1]) * d;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * d) * Math.cos(b[0] * d) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// POINT-OF-RECORD validation — re-check the fix itself (not a cached flag) at the instant of recording.
export function validateFixForShot(fix: FixInput | null, now = Date.now()): ShotResult {
  if (!fix) return { ok: false, reason: "Turn on GPS to record a shot." };
  if (!isValidFix(fix.lat, fix.lng, fix.acc)) return { ok: false, reason: "That GPS fix looks invalid — try again." };
  const st = accuracyState(fix.acc ?? null);
  if (st === "none" || st === "weak") return { ok: false, reason: "GPS signal is too weak to record a shot right now." };
  if (fix.ts != null && now - fix.ts > STALE_MS) return { ok: false, reason: "Your GPS fix isn't current — wait for a live fix." };
  return { ok: true };
}

const loadMap = (key: string): Record<number, Shot[]> => { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } };

// PURE append decision — builds the new shots map or returns a reason. Distance measured from the previous
// shot on this hole, else from teePos. Stores clubId + name snapshot + the fix accuracy for provenance.
export function appendShot(cur: Record<number, Shot[]>, holeNum: number, club: ClubRef, fix: FixInput | null, teePos: number[] | null, now = Date.now()): { next: Record<number, Shot[]> } | ShotResult {
  const v = validateFixForShot(fix, now);
  if (!v.ok) return v;
  const f = fix as FixInput;
  const list = cur[holeNum] || [];
  const prev = list.length ? [list[list.length - 1].lat, list[list.length - 1].lng] : teePos;
  const dist = prev ? toYds(havM(prev, [f.lat, f.lng])) : null; // MEASURED displacement, not the bag's carry
  const shot: Shot = { clubId: club.id, club: club.name, lat: f.lat, lng: f.lng, ts: now, dist, acc: f.acc };
  return { next: { ...cur, [holeNum]: [...list, shot] } };
}

export interface ShotTracking {
  shots: Record<number, Shot[]>;
  open: boolean;
  setOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  countFor: (holeNum: number) => number;
  // Record a shot. Returns ok, or a reason the caller can surface. Only a valid CURRENT fix records.
  mark: (holeNum: number, club: ClubRef, fix: FixInput | null, teePos: number[] | null) => ShotResult;
  undo: (holeNum: number) => void;
}

// `storageKey` must already encode identity + round/match (e.g. gs:shots:<code>:<acct|player>). `legacyKey`
// is the pre-identity key (e.g. gs:shots:<code>) migrated once into the identity key if the latter is empty.
export function useShotTracking(storageKey: string, legacyKey?: string): ShotTracking {
  const [shots, setShots] = useState<Record<number, Shot[]>>(() => loadMap(storageKey));
  const [open, setOpen] = useState(false);

  // Re-read when the identity/key changes while mounted (sign-in/out, switching golfer); migrate legacy data
  // once into the identity-scoped key so existing shots are preserved but not shared across identities.
  useEffect(() => {
    let cur = loadMap(storageKey);
    if (Object.keys(cur).length === 0 && legacyKey) {
      const legacy = loadMap(legacyKey);
      if (Object.keys(legacy).length > 0) { cur = legacy; try { localStorage.setItem(storageKey, JSON.stringify(legacy)); localStorage.removeItem(legacyKey); } catch { /* best-effort */ } }
    }
    setShots(cur);
  }, [storageKey, legacyKey]);

  const persist = (key: string, s: Record<number, Shot[]>) => { try { localStorage.setItem(key, JSON.stringify(s)); } catch { /* best-effort */ } };

  const mark = useCallback((holeNum: number, club: ClubRef, fix: FixInput | null, teePos: number[] | null): ShotResult => {
    const v = validateFixForShot(fix);
    if (!v.ok) return v;
    setShots((cur) => { const r = appendShot(cur, holeNum, club, fix, teePos); if ("ok" in r) return cur; persist(storageKey, r.next); return r.next; });
    return { ok: true };
  }, [storageKey]);

  const undo = useCallback((holeNum: number) => {
    setShots((cur) => { const list = cur[holeNum] || []; if (!list.length) return cur; const next = { ...cur, [holeNum]: list.slice(0, -1) }; persist(storageKey, next); return next; });
  }, [storageKey]);

  const countFor = useCallback((holeNum: number) => shots[holeNum]?.length || 0, [shots]);
  return { shots, open, setOpen, countFor, mark, undo };
}
