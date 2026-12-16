// R-SHARED-1 / P2 — ONE shared shot-tracking implementation for every format's hole view. A shot records the
// viewer's current position + chosen club and the MEASURED displacement from the previous shot (or the tee) —
// kept distinct from the club's entered carry. Integrity (owner requirements):
//   • Storage scoped by IDENTITY (account/guest + round/match); the hook re-reads when the identity/key
//     changes while mounted, and never renders or persists the previous identity's shots under a new one.
//   • Legacy (pre-identity) data is migrated ONLY for device-local (guest) play; a signed-in account never
//     auto-claims unowned legacy records — those are retained under the old key for safe recovery.
//   • A shot records only from a VALID, CURRENT fix, re-validated at the point of recording via the ONE
//     freshness policy (gpsPolicy.isCurrentFix): valid coords, valid timestamp, non-negative age within the
//     window, good/fair accuracy. Failures return an understandable reason. A write that fails is reported.
//   • Shots store the STABLE club id + a display-name snapshot, the fix accuracy, and the ORIGINAL fix time
//     separately from the recording time — so attribution and provenance survive edits.
import { useState, useEffect, useRef, useCallback } from "react";
import { isValidFix, accuracyState, isCurrentFix, FRESH_MS } from "./gpsPolicy";

export interface Shot { clubId?: string; club: string; lat: number; lng: number; recordedAt: number; fixTs: number | null; dist: number | null; acc?: number; }
export type ShotResult = { ok: true } | { ok: false; reason: string };
export interface ClubRef { id?: string; name: string; }
export interface FixInput { lat: number; lng: number; acc?: number; ts?: number; }

const toYds = (m: number) => Math.round(m * 1.09361);
const havM = (a: number[], b: number[]) => {
  const R = 6371000, d = Math.PI / 180; const dLa = (b[0] - a[0]) * d, dLn = (b[1] - a[1]) * d;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * d) * Math.cos(b[0] * d) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

// POINT-OF-RECORD validation (same freshness policy as display + sharing), with specific reasons.
export function validateFixForShot(fix: FixInput | null, now = Date.now()): ShotResult {
  if (!fix) return { ok: false, reason: "Turn on GPS to record a shot." };
  if (!isValidFix(fix.lat, fix.lng, fix.acc)) return { ok: false, reason: "That GPS fix looks invalid — try again." };
  const st = accuracyState(fix.acc ?? null);
  if (st === "none" || st === "weak") return { ok: false, reason: "GPS signal is too weak to record a shot right now." };
  if (fix.ts == null || !Number.isFinite(fix.ts)) return { ok: false, reason: "That fix has no GPS time — wait for a live fix." };
  const age = now - fix.ts;
  if (age < 0) return { ok: false, reason: "That fix's time looks wrong — wait for a live fix." };
  if (age > FRESH_MS) return { ok: false, reason: "Your GPS fix isn't current — wait for a live fix." };
  return { ok: true };
}

const loadMap = (key: string): Record<number, Shot[]> => { try { const v = JSON.parse(localStorage.getItem(key) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
const persist = (key: string, s: Record<number, Shot[]>): boolean => { try { localStorage.setItem(key, JSON.stringify(s)); return true; } catch { return false; } };

// PURE append — builds the new shots map, or returns a reason. Distance from the previous shot on this hole,
// else from teePos. Stores clubId + name snapshot + fix accuracy + ORIGINAL fix time, separate from recordedAt.
export function appendShot(cur: Record<number, Shot[]>, holeNum: number, club: ClubRef, fix: FixInput | null, teePos: number[] | null, now = Date.now()): { next: Record<number, Shot[]> } | ShotResult {
  const v = validateFixForShot(fix, now);
  if (!v.ok) return v;
  const f = fix as FixInput;
  const list = cur[holeNum] || [];
  const prev = list.length ? [list[list.length - 1].lat, list[list.length - 1].lng] : teePos;
  const dist = prev ? toYds(havM(prev, [f.lat, f.lng])) : null; // MEASURED displacement, not the bag's carry
  const shot: Shot = { clubId: club.id, club: club.name, lat: f.lat, lng: f.lng, recordedAt: now, fixTs: f.ts ?? null, dist, acc: f.acc };
  return { next: { ...cur, [holeNum]: [...list, shot] } };
}

export interface ShotTracking {
  shots: Record<number, Shot[]>;
  open: boolean;
  setOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  countFor: (holeNum: number) => number;
  mark: (holeNum: number, club: ClubRef, fix: FixInput | null, teePos: number[] | null) => ShotResult;
  undo: (holeNum: number) => ShotResult;
}

function loadWithMigration(storageKey: string, legacyKey?: string): Record<number, Shot[]> {
  const map = loadMap(storageKey);
  if (Object.keys(map).length > 0 || !legacyKey) return map;
  const legacy = loadMap(legacyKey);
  if (Object.keys(legacy).length === 0) return map;
  // Device-local (guest) legacy data migrates into the identity key; the write+removal happen in the effect.
  return legacy;
}

// `storageKey` already encodes identity + round/match. `legacyKey` (the pre-identity key) is passed ONLY when
// migration is safe (device-local/guest play) — a signed-in account must not auto-claim unowned legacy data.
export function useShotTracking(storageKey: string, legacyKey?: string): ShotTracking {
  // Store the key alongside the map so a prop (identity) change is reflected on the SAME render — the previous
  // identity's shots never render or persist under the new key.
  const [store, setStore] = useState(() => ({ key: storageKey, map: loadWithMigration(storageKey, legacyKey) }));
  const [open, setOpen] = useState(false);
  let shots = store.map;
  if (store.key !== storageKey) { shots = loadMap(storageKey); setStore({ key: storageKey, map: shots }); } // adjust on identity change

  const shotsRef = useRef(shots); shotsRef.current = shots;
  const keyRef = useRef(storageKey); keyRef.current = storageKey;

  useEffect(() => {
    const map = loadMap(storageKey);
    if (Object.keys(map).length === 0 && legacyKey) {
      const legacy = loadMap(legacyKey);
      if (Object.keys(legacy).length > 0) { if (persist(storageKey, legacy)) { try { localStorage.removeItem(legacyKey); } catch { /* */ } } setStore({ key: storageKey, map: legacy }); return; }
    }
    setStore({ key: storageKey, map });
  }, [storageKey, legacyKey]);

  const mark = useCallback((holeNum: number, club: ClubRef, fix: FixInput | null, teePos: number[] | null): ShotResult => {
    const r = appendShot(shotsRef.current, holeNum, club, fix, teePos);
    if ("ok" in r) return r;                                  // validation failed — reason returned
    if (!persist(keyRef.current, r.next)) return { ok: false, reason: "Couldn't save the shot — device storage may be full." }; // no false success
    setStore({ key: keyRef.current, map: r.next });
    return { ok: true };
  }, []);

  const undo = useCallback((holeNum: number): ShotResult => {
    const cur = shotsRef.current; const list = cur[holeNum] || [];
    if (!list.length) return { ok: true };
    const next = { ...cur, [holeNum]: list.slice(0, -1) };
    if (!persist(keyRef.current, next)) return { ok: false, reason: "Couldn't update storage." };
    setStore({ key: keyRef.current, map: next });
    return { ok: true };
  }, []);

  const countFor = useCallback((holeNum: number) => shots[holeNum]?.length || 0, [shots]);
  return { shots, open, setOpen, countFor, mark, undo };
}
