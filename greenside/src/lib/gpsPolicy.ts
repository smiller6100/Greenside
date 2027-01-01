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

// Reject invalid / implausible coordinates before they ever become a distance. Guards against NaN, nulls,
// out-of-range lat/lng, the null-island (0,0) placeholder, and a non-finite accuracy.
export function isValidFix(lat: unknown, lng: unknown, accM?: unknown): boolean {
  if (lat == null || lng == null) return false; // Number(null) is 0 — reject before coercion
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return false;
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return false;
  if (la === 0 && ln === 0) return false; // null-island placeholder
  if (accM != null && (!Number.isFinite(Number(accM)) || Number(accM) < 0)) return false;
  return true;
}

// Weak-signal guard: decide whether to ADOPT a new fix or keep the last good one. A sudden low-accuracy
// jump far from the last good fix is signal noise, not real movement — reject it so distances don't jump
// around under tree cover. Accept when: no previous fix; the new fix is at least fair; or the move is small
// enough to be real. CRITICAL (B4 correction): weak-signal rejection must NEVER lock out recovery — if the
// last adopted fix is older than RECOVERY_MS, adopt the next fix regardless, because by then the movement is
// almost certainly real and staying on a stale point is worse than a rougher fresh one. `movedM` is the
// distance from the last adopted fix in meters; `ageMs` is how long ago that fix was adopted.
export const RECOVERY_MS = 12000;
export function adoptFix(prev: { accM: number } | null, next: { accM: number }, movedM: number, ageMs = 0): boolean {
  if (!prev) return true;
  const st = accuracyState(next.accM);
  if (st === "good" || st === "fair") return true;
  if (ageMs >= RECOVERY_MS) return true; // recovery: don't stay stuck on a stale fix
  // next is weak and the last fix is recent: only accept if the implied move is plausible (not a teleport).
  return movedM <= Math.max(40, next.accM);
}

// How to characterize the distance a golfer is seeing, so the UI never presents a stale or absent fix as a
// live GPS yardage. Drives the readout label and whether a "confident" club recommendation is allowed.
export const FRESH_MS = 30000;
// THE authoritative "is this fix current enough to act on" policy — used by the GPS display (reliable),
// shot recording and location sharing, so all three agree. Requires a VALID timestamp, a NON-NEGATIVE age
// within the freshness window (no missing/future-dated fix reads as current), and good/fair accuracy.
export function isCurrentFix(s: { accM: number | null; ts: number | null | undefined }, now: number): boolean {
  if (s.ts == null || !Number.isFinite(s.ts)) return false;
  const age = now - s.ts;
  if (age < 0 || age > FRESH_MS) return false;
  const st = accuracyState(s.accM);
  return st === "good" || st === "fair";
}

export type DistanceMode = "current" | "approximate" | "last-known" | "tee-reference" | "unavailable";
export function distanceMode(s: { hasGps: boolean; accM: number | null; ageMs: number | null }): DistanceMode {
  if (!s.hasGps) return "tee-reference"; // no GPS at all — distances are measured from the tee
  if (s.ageMs != null && s.ageMs > 30000) return "last-known"; // a fix we have, but it's gone stale
  const st = accuracyState(s.accM);
  if (st === "none") return "unavailable";
  if (st === "weak") return "approximate";
  return "current";
}
export function distanceModeLabel(m: DistanceMode): string {
  switch (m) {
    case "current": return "Live GPS";
    case "approximate": return "Approximate (weak GPS)";
    case "last-known": return "Last-known GPS";
    case "tee-reference": return "From the tee";
    default: return "GPS unavailable";
  }
}
