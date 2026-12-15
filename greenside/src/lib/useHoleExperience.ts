// R-SHARED-1 — ONE authoritative source of the viewer's PERSONAL hole experience: their configured bag and
// their club-recommendation preference. Every format's hole view (everyday Round, Ryder Cup, and future
// outings/leagues) consumes this same hook, so the personal experience is identical across formats by
// construction. Formats differ ONLY in competition eligibility (e.g. a distance-assistance restriction),
// which is applied where the hole view is rendered — never by forking this state.
import { useState, useEffect, useCallback } from "react";
import { getBag, type Club } from "./bag";

const CLUBREC_KEY = "gs:clubrec";
function readClubRecPref(): boolean { try { return localStorage.getItem(CLUBREC_KEY) !== "off"; } catch { return true; } }

export interface HoleExperience {
  bag: Club[];                 // the viewer's configured clubs (live; refreshed when the app regains focus)
  clubRecOn: boolean;          // whether the viewer wants club tips shown
  toggleClubRec: () => void;   // flip + persist the club-tips preference
}

export function useHoleExperience(): HoleExperience {
  const [bag, setBag] = useState<Club[]>(() => getBag());
  const [clubRecOn, setClubRecOn] = useState<boolean>(readClubRecPref);
  // Clubs can be edited on another screen (the bag editor) while a round/match is open; re-read on refocus.
  useEffect(() => {
    const on = () => { if (document.visibilityState !== "hidden") setBag(getBag()); };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  const toggleClubRec = useCallback(() => setClubRecOn((v) => {
    const nv = !v;
    try { localStorage.setItem(CLUBREC_KEY, nv ? "on" : "off"); } catch { /* ignore */ }
    return nv;
  }), []);
  return { bag, clubRecOn, toggleClubRec };
}
