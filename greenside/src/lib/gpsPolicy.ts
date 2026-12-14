// B-4 — GPS power & signal policy (pure, unit-tested). On-course accuracy itself is a physical-device
// acceptance gate; these are the deterministic decisions around the watch: how hard to poll, and how to
// describe the current fix to the golfer. Keeping them pure means the battery/weak-signal behaviour is
// verifiable headless, and Round.tsx just applies the result.

export type WatchMode = "measuring" | "ambient" | "paused";

// Options for navigator.geolocation.watchPosition by mode.
// - measuring: the golfer is actively looking at distances (map tab visible, GPS on) — spend battery for a
//   tight fix, but cache briefly so rapid re-renders reuse the last read rather than forcing a new fix.
// - ambient: GPS is on but not the focus (e.g. only sharing position to the group board) — low power, a
//   stale fix up to ~15s is fine, longer timeout tolerates weak signal without erroring.
// - paused: not watching at all (caller should clearWatch); options are returned for completeness.
export function watchOptions(mode: WatchMode): PositionOptions {
  if (mode === "measuring") return { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 };
  if (mode === "ambient") return { enableHighAccuracy: false, maximumAge: 15000, timeout: 27000 };
  return { enableHighAccuracy: false, maximumAge: 30000, timeout: 30000 };
}

// Choose the watch mode from app state. High accuracy only when the golfer is actually measuring: the map
// is the visible tab AND the document is foregrounded AND GPS is on. If only sharing to the group board,
// ambient is enough. Backgrounded or GPS off → paused (caller stops the watch to save battery).
export function chooseMode(s: { gpsOn: boolean; mapVisible: boolean; appVisible: boolean; sharing: boolean }): WatchMode {
  if (!s.gpsOn && !s.sharing) return "paused";
  if (!s.appVisible) return s.sharing ? "ambient" : "paused";
  if (s.gpsOn && s.mapVisible) return "measuring";
  if (s.sharing || s.gpsOn) return "ambient";
  return "paused";
}

export type AccuracyState = "good" | "fair" | "weak" | "none";

// Bucket a GPS accuracy radius (meters) for the UI. Phone GPS on an open course is typically 3–10 m; >20 m
// means trees/buildings/weak signal and distances should be treated as rough.
export function accuracyState(accMeters: number | null | undefined): AccuracyState {
  if (accMeters == null || !Number.isFinite(accMeters)) return "none";
  if (accMeters <= 10) return "good";
  if (accMeters <= 20) return "fair";
  return "weak";
}

export function accuracyLabel(st: AccuracyState): string {
  if (st === "good") return "GPS ready";
  if (st === "fair") return "GPS fair";
  if (st === "weak") return "Weak GPS — distances are approximate";
  return "Locating…";
}

// Weak-signal guard: decide whether to ADOPT a new fix or keep the last good one. A sudden low-accuracy
// jump far from the last good fix is signal noise, not real movement — reject it so distances don't jump
// around under tree cover. Accept when: no previous fix; the new fix is at least fair; or the move is small
// enough to be real. `movedM` is the distance from the last adopted fix in meters.
export function adoptFix(prev: { accM: number } | null, next: { accM: number }, movedM: number): boolean {
  if (!prev) return true;
  const st = accuracyState(next.accM);
  if (st === "good" || st === "fair") return true;
  // next is weak: only accept if the implied move is plausible given the weak radius (not a teleport).
  return movedM <= Math.max(40, next.accM);
}
