// Shared golfer preferences — the ONE place each preference is read and written, so no screen keeps its
// own parallel copy of the storage logic. (Cross-screen consistency QA/QC: My Bag, Account and any
// on-course yardage display must consume the same store for the same preference.)

export type DistUnit = "yd" | "m";
const UNIT_KEY = "gs:bagunit";

// Distance unit used for My Bag distances (and, as screens adopt it, on-course yardages). Device-scoped
// today — if/when it needs to follow the account across devices that is a deliberate account-sync change,
// not a second copy of this getter/setter.
export function getDistUnit(): DistUnit {
  try { return (localStorage.getItem(UNIT_KEY) as any) === "m" ? "m" : "yd"; } catch { return "yd"; }
}
export function setDistUnit(u: DistUnit): DistUnit {
  const v: DistUnit = u === "m" ? "m" : "yd";
  try { localStorage.setItem(UNIT_KEY, v); } catch { /* */ }
  return v;
}

// Stored club/GPS distances are ALWAYS yards. This converts a yard value for DISPLAY only — it never
// reinterprets or rewrites the stored distance.
export function fromYards(yards: number, u: DistUnit): number {
  const y = Number(yards) || 0;
  return u === "m" ? Math.round(y * 0.9144) : Math.round(y);
}
export const unitLabel = (u: DistUnit): string => (u === "m" ? "m" : "yds");
// Convenience display helpers that read the CURRENT unit once — so on-course readouts (GPS target, remaining,
// club-rec distance/carry) all show the golfer's chosen unit without each site re-reading the store.
export function dispDist(yards: number | null | undefined): number { return fromYards(Number(yards) || 0, getDistUnit()); }
export function dispUnit(): string { return unitLabel(getDistUnit()); }

// GS2 appearance mode — the single stored visual preference, applied via
// document.documentElement[data-appearance]. "signature" is the default (no attribute needed).
export type Appearance = "signature" | "daylight" | "battery";
const APPEARANCE_KEY = "gs:appearance";
export function getAppearance(): Appearance {
  try { const v = localStorage.getItem(APPEARANCE_KEY); return v === "daylight" || v === "battery" ? v : "signature"; }
  catch { return "signature"; }
}
export function applyAppearance(a: Appearance): void {
  try {
    const el = document.documentElement;
    if (a === "signature") el.removeAttribute("data-appearance");
    else el.setAttribute("data-appearance", a);
  } catch { /* */ }
}
export function setAppearance(a: Appearance): Appearance {
  const v: Appearance = a === "daylight" || a === "battery" ? a : "signature";
  try { localStorage.setItem(APPEARANCE_KEY, v); } catch { /* */ }
  applyAppearance(v);
  return v;
}
