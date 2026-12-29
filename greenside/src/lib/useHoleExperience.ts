// R-SHARED-1 — ONE authoritative source of the viewer's PERSONAL hole experience: their configured bag and
// their club-recommendation preference. Every format's hole view (everyday Round, Ryder Cup, and future
// outings/leagues) consumes this same hook, so the personal experience is identical across formats by
// construction. Formats differ ONLY in competition eligibility (e.g. a distance-assistance restriction),
// applied where the hole view is rendered — never by forking this state.
//
// Reactivity: this is a proper reactive source via useSyncExternalStore. A bag edit, club removal, sync
// merge or account switch made ANYWHERE in the document updates every mounted consumer immediately (bag.ts
// notifies on write; account.ts notifies on setAccount). Cross-tab changes (another tab) are picked up via
// the storage event, and a refocus re-reads too. No consumer polls or waits for an unrelated re-render.
import { useSyncExternalStore, useCallback } from "react";
import { getBag, subscribeBag, type Club } from "./bag";

const CLUBREC_KEY = "gs:clubrec";
// The club-tip preference is DEVICE-WIDE (a per-device UI choice, like appearance), NOT account-scoped: a
// golfer's "show club tips" toggle follows the device, not the login. The BAG is account-scoped (bag.ts).
function readClubRecPref(): boolean { try { return localStorage.getItem(CLUBREC_KEY) !== "off"; } catch { return true; } }

// Distance arcs on the hole: off until the golfer turns them on, then on in every round on this phone.
const ARCS_KEY = "gs:distarcs";
function readArcsPref(): boolean { try { return localStorage.getItem(ARCS_KEY) === "on"; } catch { return false; } }

// Device-wide club-tip preference store (same-document reactive; mirrors bag.ts's subscription model).
const _prefSubs = new Set<() => void>();
function notifyPref(): void { _prefSubs.forEach((f) => { try { f(); } catch { /* ignore */ } }); }
function writeClubRecPref(on: boolean): void { try { localStorage.setItem(CLUBREC_KEY, on ? "on" : "off"); } catch { /* */ } notifyPref(); }

// Club-recommendation ELIGIBILITY — ONE rule for every format (req 4). A format supplies only whether its
// own competition rules restrict distance assistance on this round/hole; the rest is identical. Everyday
// stroke play has no restriction; Ryder Cup (casual match play) has none; a future restricted tournament
// would pass restricted=true and the SAME rule hides club tips. This is the authoritative gate both the
// hole view's map prop and the club-tips toggle consult, so eligibility can never diverge between screens.
export function clubRecEligible(opts: { clubRecOn: boolean; restricted?: boolean }): boolean {
  return !!opts.clubRecOn && !opts.restricted; // P13: an empty bag still gets the plays-like distance and one question to start
}

export interface HoleExperience {
  bag: Club[];                 // the viewer's configured clubs (live; account-scoped; updates on any change)
  clubRecOn: boolean;          // whether the viewer wants club tips shown (device-wide)
  arcsOn: boolean; toggleArcs: () => void; // distance arcs on the hole (device-wide, off by default)
  toggleClubRec: () => void;   // flip + persist the club-tips preference (notifies all consumers at once)
}

// useSyncExternalStore needs a STABLE snapshot reference that changes only when the data actually changes,
// or it loops. Cache the bag array by a content signature (id/updatedAt/order) and return the same ref while
// unchanged. The cache is module-level and coherent across consumers (signature-based, not identity-based).
let _bagSnap: Club[] = [];
let _bagSig: string | null = null;
function activeAcctId(): string { try { const a = JSON.parse(localStorage.getItem("gs:account") || "null"); return a && a.id ? a.id : "guest"; } catch { return "guest"; } }
function bagSnapshot(): Club[] {
  const b = getBag();
  // Signature includes the ACTIVE ACCOUNT (so an A->B switch always invalidates, even if two accounts share
  // a club id) and the club CONTENT (carry/name/type/loft), not just id/updatedAt/order — a content change
  // that somehow didn't bump updatedAt still produces a new snapshot.
  const sig = activeAcctId() + "#" + b.map((c) => `${c.id}:${c.updatedAt || 0}:${c.order || 0}:${c.carry ?? ""}${c.carryEst ? "e" : ""}:${c.total ?? ""}:${c.name}:${c.type}:${c.loft ?? ""}`).join("|");
  if (sig !== _bagSig) { _bagSig = sig; _bagSnap = b; }
  return _bagSnap;
}

// Attach the same-document store + cross-tab (storage) + refocus (visibility) to one subscriber callback.
function subscribeBagStore(cb: () => void): () => void {
  const unsub = subscribeBag(cb);
  const onVis = () => { if (document.visibilityState !== "hidden") cb(); };
  const onStorage = (e: StorageEvent) => { if (e.key == null || e.key.startsWith("gs:bag") || e.key === "gs:account") cb(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("storage", onStorage);
  return () => { unsub(); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("storage", onStorage); };
}
function subscribePrefStore(cb: () => void): () => void {
  _prefSubs.add(cb);
  const onVis = () => { if (document.visibilityState !== "hidden") cb(); };
  const onStorage = (e: StorageEvent) => { if (e.key == null || e.key === CLUBREC_KEY || e.key === ARCS_KEY) cb(); };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("storage", onStorage);
  return () => { _prefSubs.delete(cb); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("storage", onStorage); };
}

export function useHoleExperience(): HoleExperience {
  const bag = useSyncExternalStore(subscribeBagStore, bagSnapshot, bagSnapshot);
  const clubRecOn = useSyncExternalStore(subscribePrefStore, readClubRecPref, readClubRecPref);
  const toggleClubRec = useCallback(() => { writeClubRecPref(!readClubRecPref()); }, []);
  const arcsOn = useSyncExternalStore(subscribePrefStore, readArcsPref, readArcsPref);
  const toggleArcs = useCallback(() => { const on = !readArcsPref(); try { localStorage.setItem(ARCS_KEY, on ? "on" : "off"); } catch { /* not kept: storage is full */ } notifyPref(); }, []);
  return { bag, clubRecOn, toggleClubRec, arcsOn, toggleArcs };
}
