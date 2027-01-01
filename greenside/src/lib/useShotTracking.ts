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
import { aimOf, aimsAfter, MAX_HOLE_SHOTS, MAX_ROUND_SHOTS, measuredStart, shotId, type Aim, type Shot, type ShotFrom, type ShotLie } from "./shotRules"; // P16-B: what a shot is, and what may be learned from it
import { loadRoundShots, shotIntent, shotIntentUndo, shotTouched, subscribeShots } from "./shotStore";

export type { Shot } from "./shotRules";
/** Where the first shot of a hole was played from, and the lie of a ball at a spot (null = not certain). */
export interface ShotStart { ll: number[]; from: ShotFrom; acc?: number }
export type LieAt = (ll: [number, number], accM: number | null) => ShotLie | null;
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

const newId = (now: number) => "s" + now.toString(36) + Math.random().toString(36).slice(2, 8);
// PURE append — builds the new shots map, or returns a reason. Distance from the previous shot on this hole,
// else from teePos. Stores clubId + name snapshot + fix accuracy + ORIGINAL fix time, separate from recordedAt.
export function appendShot(cur: Record<number, Shot[]>, holeNum: number, club: ClubRef, fix: FixInput | null, teePos: number[] | null, now = Date.now(), more: { from?: ShotFrom; acc0?: number; lieAt?: LieAt; aims?: Aim[] } = {}): { next: Record<number, Shot[]> } | ShotResult {
  const v = validateFixForShot(fix, now);
  if (!v.ok) return v;
  const f = fix as FixInput;
  const list = cur[holeNum] || [];
  if (list.length >= MAX_HOLE_SHOTS || Object.values(cur).reduce((n, l) => n + (l?.length || 0), 0) >= MAX_ROUND_SHOTS) return { ok: false, reason: list.length >= MAX_HOLE_SHOTS ? `This hole already has ${MAX_HOLE_SHOTS} shots.` : `This round already has ${MAX_ROUND_SHOTS} shots.` };
  const last = list[list.length - 1], prev = last ? [last.lat, last.lng] : teePos;
  const dist = prev ? toYds(havM(prev, [f.lat, f.lng])) : null; // MEASURED displacement, not the bag's carry
  const shot: Shot = { id: newId(now), clubId: club.id, club: club.name, lat: f.lat, lng: f.lng, recordedAt: now, fixTs: f.ts ?? null, dist, acc: f.acc };
  // P16-B — what makes the distance usable later: where it was measured from, how good GPS was there, and the lie.
  shot.from = last ? "shot" : more.from || "map"; const acc0 = last ? last.acc : more.acc0, lie = last ? more.lieAt?.([last.lat, last.lng], last.acc ?? null) : prev ? "tee" : null;
  if (acc0 != null) shot.acc0 = acc0; if (lie) shot.lie = lie;
  // B4 — a side only for a shot whose target the golfer set at the ball (shotRules.aimOf), and only from a start GPS measured.
  if (measuredStart(shot.from)) Object.assign(shot, aimOf(aimsAfter(more.aims || [], [...(teePos ? [teePos] : []), ...list.map((x) => [x.lat, x.lng])]), prev || null, [f.lat, f.lng]) || {});
  return { next: { ...cur, [holeNum]: [...list, shot] } };
}

export interface ShotTracking {
  shots: Record<number, Shot[]>;
  open: boolean;
  setOpen: (v: boolean | ((o: boolean) => boolean)) => void;
  countFor: (holeNum: number) => number;
  mark: (holeNum: number, club: ClubRef, fix: FixInput | null, start: ShotStart | null, lieAt?: LieAt, aims?: Aim[]) => ShotResult;
  undo: (holeNum: number) => ShotResult;
}

// `storageKey` already encodes identity + round/match. Pre-identity ("legacy") shot records are NOT
// auto-attributed to whichever identity opens the round first (not even a guest) — ownership is unknown, so
// they are RETAINED under their old key for recovery and simply not shown here. (A future explicit "recover
// my old shots" action can claim them deliberately.)
export function useShotTracking(storageKey: string): ShotTracking {
  // Store the key alongside the map so a prop (identity) change is reflected on the SAME render — the previous
  // identity's shots never render or persist under the new key.
  const [store, setStore] = useState(() => ({ key: storageKey, map: loadMap(storageKey) }));
  const [open, setOpen] = useState(false);
  let shots = store.map;
  if (store.key !== storageKey) { shots = loadMap(storageKey); setStore({ key: storageKey, map: shots }); } // adjust on identity change

  const shotsRef = useRef(shots); shotsRef.current = shots;
  const keyRef = useRef(storageKey); keyRef.current = storageKey;

  useEffect(() => { setStore({ key: storageKey, map: loadMap(storageKey) }); }, [storageKey]);
  // P16-B1 — the account's copy arrived, or a shot was deleted in My Bag: show it. Opening the tracker asks for this round.
  useEffect(() => subscribeShots(() => { const m = loadMap(keyRef.current); if (JSON.stringify(m) !== JSON.stringify(shotsRef.current)) { shotsRef.current = m; setStore({ key: keyRef.current, map: m }); } }), []);
  useEffect(() => { if (open) void loadRoundShots(storageKey); }, [open, storageKey]);

  const mark = useCallback((holeNum: number, club: ClubRef, fix: FixInput | null, start: ShotStart | null, lieAt?: LieAt, aims?: Aim[]): ShotResult => {
    const r = appendShot(loadMap(keyRef.current), holeNum, club, fix, start?.ll || null, Date.now(), { from: start?.from, acc0: start?.acc, lieAt, aims });
    if ("ok" in r) return r;                                  // validation failed — reason returned
    if (!shotIntent(keyRef.current) || !persist(keyRef.current, r.next)) return { ok: false, reason: "Couldn't save the shot — device storage may be full." }; // no false success
    shotsRef.current = r.next;                                // update the ref synchronously so a rapid 2nd mark/undo chains (no stale-ref overwrite)
    setStore({ key: keyRef.current, map: r.next }); shotTouched(keyRef.current);
    return { ok: true };
  }, []);

  const undo = useCallback((holeNum: number): ShotResult => {
    const cur = loadMap(keyRef.current); const list = cur[holeNum] || [];
    if (!list.length) return { ok: true };
    const next = { ...cur, [holeNum]: list.slice(0, -1) }, id = shotId(list[list.length - 1], holeNum);
    if (!shotIntent(keyRef.current, [id])) return { ok: false, reason: "Couldn't update storage — the undo wasn't saved." };
    if (!persist(keyRef.current, next)) { shotIntentUndo(keyRef.current, [id]); return { ok: false, reason: "Couldn't update storage — the undo wasn't saved." }; }
    shotsRef.current = next;                                  // synchronous update guards rapid mark/undo sequences
    setStore({ key: keyRef.current, map: next }); shotTouched(keyRef.current);
    return { ok: true };
  }, []);

  const countFor = useCallback((holeNum: number) => shots[holeNum]?.length || 0, [shots]);
  return { shots, open, setOpen, countFor, mark, undo };
}
