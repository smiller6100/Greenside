// R-SHARED-1 — ONE authoritative GPS lifecycle for every format's hole view. Extracted verbatim from the
// everyday-golf implementation (the reference experience) so Ryder Cup and future formats get IDENTICAL GPS
// behavior instead of a thinner, buggier copy. Centralizes: acquisition + watch lifecycle (battery-aware
// mode selection), fix validation + weak-signal/teleport guard, ORIGINAL-fix-time freshness, foreground/
// background handling, and time-based staleness expiry driven by an internal tick (NOT by unrelated
// re-renders). Position SHARING stays format-specific via the optional onFix callback — the hole experience
// is shared; who broadcasts a position is a format concern.
import { useState, useRef, useEffect, useCallback } from "react";
import { chooseMode, watchOptions, isValidFix, adoptFix, accuracyState, distanceMode, distanceModeLabel,
  type WatchMode, type DistanceMode, type AccuracyState } from "./gpsPolicy";

export interface GpsFix { lat: number; lng: number; acc: number; ts: number; } // ts = original GeolocationPosition.timestamp
export interface UseGpsOptions {
  mapVisible: boolean;                    // the satellite hole view is the active focus (high-accuracy only then)
  sharing?: boolean;                      // this format broadcasts the golfer's position (keeps an ambient watch)
  onFix?: (fix: GpsFix) => void;          // called on each ADOPTED fix (e.g. everyday golf broadcasts to partners)
}
export interface UseGpsResult {
  gps: GpsFix | null;                     // latest adopted fix (null = none / stopped)
  gpsErr: string;                         // "" | "locating" | human message
  gpsOn: boolean;                         // the golfer's intent to see distances
  mode: DistanceMode;                     // current | approximate | last-known | tee-reference | unavailable
  modeLabel: string;                      // human label for `mode`
  reliable: boolean;                      // mode === "current" (a live, accurate fix)
  accState: AccuracyState;                // good | fair | weak | none (for styling)
  toggle: () => void;                     // turn GPS on, or off (stop + clear)
  stop: () => void;                        // force stop (cleanup / permission denial)
}

const hav = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const R = 6371000, d = Math.PI / 180; const dLa = (bLat - aLat) * d, dLn = (bLng - aLng) * d;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(aLat * d) * Math.cos(bLat * d) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

export function useGps(opts: UseGpsOptions): UseGpsResult {
  const { mapVisible, sharing = false, onFix } = opts;
  const [gps, setGps] = useState<GpsFix | null>(null);
  const [gpsErr, setGpsErr] = useState("");
  const [gpsOn, setGpsOn] = useState(false);
  const [appVisible, setAppVisible] = useState(() => { try { return document.visibilityState !== "hidden"; } catch { return true; } });
  const watchId = useRef<number | null>(null);
  const curMode = useRef<WatchMode>("paused");
  const lastFix = useRef<{ lat: number; lng: number; accM: number; ts: number } | null>(null);
  const onFixRef = useRef(onFix); onFixRef.current = onFix; // avoid stale closure without re-arming the watch

  useEffect(() => {
    const onVis = () => setAppVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const stop = useCallback(() => {
    if (watchId.current != null && typeof navigator !== "undefined" && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null; curMode.current = "paused";
  }, []);

  // Run a single watch in `mode`, restarting only when the accuracy tier actually changes (don't thrash the
  // sensor). The success handler applies the weak-signal/teleport guard before adopting a fix, and uses the
  // ORIGINAL fix time so a cached fix is never mistaken for fresh.
  const runWatch = (mode: WatchMode) => {
    if (mode === "paused") { stop(); return; }
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) { setGpsErr("Location isn't available on this device."); return; }
    const tierChanged = curMode.current === "paused" ||
      watchOptions(curMode.current).enableHighAccuracy !== watchOptions(mode).enableHighAccuracy;
    if (watchId.current != null && !tierChanged) { curMode.current = mode; return; }
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current);
    if (curMode.current === "paused") setGpsErr("locating");
    curMode.current = mode;
    watchId.current = navigator.geolocation.watchPosition(
      (p) => {
        const accM = p.coords.accuracy;
        if (!isValidFix(p.coords.latitude, p.coords.longitude, accM)) return; // reject NaN/out-of-range/null-island
        const nowTs = Number.isFinite(p.timestamp) ? p.timestamp : Date.now(); // ORIGINAL fix time, not wall-clock
        const movedM = lastFix.current ? hav(lastFix.current.lat, lastFix.current.lng, p.coords.latitude, p.coords.longitude) : 0;
        const ageMs = lastFix.current ? Date.now() - lastFix.current.ts : 0;
        if (!adoptFix(lastFix.current ? { accM: lastFix.current.accM } : null, { accM }, movedM, ageMs)) return; // reject teleport, recover after staleness
        const c: GpsFix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: accM, ts: nowTs };
        lastFix.current = { lat: c.lat, lng: c.lng, accM, ts: nowTs };
        setGpsErr(""); setGps(c);
        try { onFixRef.current?.(c); } catch { /* broadcast is best-effort */ }
      },
      (e) => { setGpsErr(e.code === 1 ? "Location permission denied." : "Couldn't get your location."); if (e.code === 1) { stop(); setGpsOn(false); } },
      watchOptions(mode)
    );
  };

  // Pick the right mode from app state and apply it. High accuracy only while actively measuring (map focused,
  // foregrounded, GPS on); ambient while only sharing; paused otherwise — the core battery win.
  useEffect(() => {
    const mode = chooseMode({ gpsOn, mapVisible, appVisible, sharing });
    if (mode === "paused") stop(); else runWatch(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpsOn, sharing, appVisible, mapVisible]);

  // Stale-distance tick: re-render periodically while active so the readout flips to "last-known" when no
  // fresh fix has arrived (distanceMode is time-based), even though no new GPS callback fired.
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!gpsOn && !sharing) return;
    const id = setInterval(() => setTick((t) => t + 1), 10000);
    return () => clearInterval(id);
  }, [gpsOn, sharing]);

  useEffect(() => () => { stop(); }, [stop]);

  const toggle = useCallback(() => {
    if (gpsOn || gps || watchId.current != null) { stop(); setGps(null); setGpsErr(""); setGpsOn(false); lastFix.current = null; }
    else setGpsOn(true);
  }, [gpsOn, gps, stop]);

  const mode = distanceMode({ hasGps: !!gps, accM: gps?.acc ?? null, ageMs: gps?.ts ? Date.now() - gps.ts : null });
  return { gps, gpsErr, gpsOn, mode, modeLabel: distanceModeLabel(mode), reliable: mode === "current", accState: accuracyState(gps?.acc ?? null), toggle, stop };
}
