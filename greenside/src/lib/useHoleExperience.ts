// R-SHARED-1 — ONE authoritative source of the viewer's PERSONAL hole experience: their configured bag and
// their club-recommendation preference. Every format's hole view (everyday Round, Ryder Cup, and future
// outings/leagues) consumes this same hook, so the personal experience is identical across formats by
// construction. Formats differ ONLY in competition eligibility (e.g. a distance-assistance restriction),
// which is applied where the hole view is rendered — never by forking this state.
import { useState, useEffect, useCallback } from "react";
import { getBag, type Club } from "./bag";

const CLUBREC_KEY = "gs:clubrec";
function readClubRecPref(): boolean { try { return localStorage.getItem(CLUBREC_KEY) !== "off"; } catch { return true; } }

// Club-recommendation ELIGIBILITY — ONE rule for every format (req 4). A format supplies only whether its
// own competition rules restrict distance assistance on this round/hole; the rest is identical. Everyday
// stroke play has no restriction; Ryder Cup (casual match play) has none; a future restricted tournament
// would pass restricted=true and the SAME rule hides club tips. This is the authoritative gate both the
// hole view's map prop and the club-tips toggle consult, so eligibility can never diverge between screens.
export function clubRecEligible(opts: { clubRecOn: boolean; bagSize: number; restricted?: boolean }): boolean {
  return !!opts.clubRecOn && opts.bagSize > 0 && !opts.restricted;
}

export interface HoleExperience {
  bag: Club[];                 // the viewer's configured clubs (live; refreshed when the app regains focus)
  clubRecOn: boolean;          // whether the viewer wants club tips shown
  toggleClubRec: () => void;   // flip + persist the club-tips preference
}

export function useHoleExperience(): HoleExperience {
  const [bag, setBag] = useState<Club[]>(() => getBag());
  const [clubRecOn, setClubRecOn] = useState<boolean>(readClubRecPref);
  // Stay in step with changes made elsewhere while a round/match is open:
  //  - refocus (visibilitychange): the golfer edited My Bag, switched account, or changed the pref on another
  //    screen and came back. getBag() is account-scoped, so a re-read reflects the active account's bag.
  //  - another tab (storage event): same edits made in a second tab. Fires only in OTHER documents, which is
  //    exactly the cross-tab case; same-document navigation already remounts and re-reads.
  useEffect(() => {
    const refresh = () => { setBag(getBag()); setClubRecOn(readClubRecPref()); };
    const onVis = () => { if (document.visibilityState !== "hidden") refresh(); };
    const onStorage = (e: StorageEvent) => {
      // null key = storage cleared (sign-out). Otherwise react to bag, club-tip pref, or account changes.
      if (e.key == null || e.key.startsWith("gs:bag") || e.key === CLUBREC_KEY || e.key === "gs:account") refresh();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("storage", onStorage);
    return () => { document.removeEventListener("visibilitychange", onVis); window.removeEventListener("storage", onStorage); };
  }, []);
  const toggleClubRec = useCallback(() => setClubRecOn((v) => {
    const nv = !v;
    try { localStorage.setItem(CLUBREC_KEY, nv ? "on" : "off"); } catch { /* ignore */ }
    return nv;
  }), []);
  return { bag, clubRecOn, toggleClubRec };
}
