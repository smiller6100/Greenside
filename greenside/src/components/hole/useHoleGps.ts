// R-SHARED-1 (S3) — the hole experience's GPS lifecycle. A thin, format-neutral layer over the ONE shared
// useGps (validated fixes, original-fix-time freshness, accuracy tiers, teleport guard, battery-aware watch,
// stale expiry). Adds the control state the shared gear menu renders. Position SHARING stays a format concern
// (everyday golf passes onFix/sharing; casual match play broadcasts nothing).
import { useGps, type UseGpsOptions, type UseGpsResult } from "../../lib/useGps";

export type GpsCtlState = "off" | "locating" | "on" | "error" | "unavailable";
export interface HoleGps extends UseGpsResult { ctl: GpsCtlState; }

export function gpsCtlState(gps: unknown, gpsErr: string): GpsCtlState {
  return gps ? "on" : gpsErr === "locating" ? "locating" : gpsErr ? "error"
    : (typeof navigator !== "undefined" && navigator.geolocation ? "off" : "unavailable");
}

export function useHoleGps(opts: UseGpsOptions): HoleGps {
  const g = useGps(opts);
  return { ...g, ctl: gpsCtlState(g.gps, g.gpsErr) };
}
