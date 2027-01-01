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

// GS2 appearance (DESIGN9, OWNER-6) — the single stored visual preference, applied via
// document.documentElement[data-appearance]. One design language, two palettes:
//   "coastal"  Normal (light, the default)        -> data-appearance="coastal"
//   "apex"     Dark                                -> data-appearance="apex"
//   "system"   follow the device (prefers-color-scheme): Coastal or Apex, live
//   "lowpower" Apex on true-black, no gradients/shadows/blur/animation -> data-appearance="apex-low"
//              (appearance only: never changes GPS sampling or scoring)
// The storage key gs:appearance is unchanged. Values written by older builds migrate forward on read:
//   signature (old dark default) -> coastal (the new Normal default), daylight -> coastal, battery -> lowpower.
export type Appearance = "system" | "coastal" | "apex" | "lowpower";
export type ResolvedAppearance = "coastal" | "apex" | "apex-low";
const APPEARANCE_KEY = "gs:appearance";
const LEGACY: Record<string, Appearance> = { signature: "coastal", daylight: "coastal", battery: "lowpower" };
const VALID: Appearance[] = ["system", "coastal", "apex", "lowpower"];
/** Map any stored/attribute value (current or legacy) to a current preference. */
export function normalizeAppearance(v: string | null | undefined): Appearance {
  if (v && (VALID as string[]).includes(v)) return v as Appearance;
  if (v === "apex-low") return "lowpower";
  return (v && LEGACY[v]) || "coastal";
}
export function getAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    const v = normalizeAppearance(raw);
    // Migrate a legacy value forward once (a still-open old build reading "coastal" just falls back to its default).
    if (raw && raw !== v && LEGACY[raw]) localStorage.setItem(APPEARANCE_KEY, v);
    return v;
  } catch { return "coastal"; }
}
function systemDark(): boolean {
  try { return !!window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches; } catch { return false; }
}
export function resolveAppearance(a: Appearance): ResolvedAppearance {
  if (a === "lowpower") return "apex-low";
  if (a === "apex") return "apex";
  if (a === "system") return systemDark() ? "apex" : "coastal";
  return "coastal";
}
/** Browser chrome / status-bar colour per resolved appearance (meta theme-color). */
export const THEME_COLOR: Record<ResolvedAppearance, string> = { coastal: "#F5F6F9", apex: "#101624", "apex-low": "#000000" };
let current: Appearance = "coastal";
let mqBound = false, overCourse = false, ground = false;
/** The full-screen hole is dark in every appearance: the browser's own bar, and the iPhone's status bar, go with it while it is shown. */
const COURSE_COLOR = "#0a0d11";
export function courseChrome(on: boolean): void { overCourse = on; ground = true; paint(resolveAppearance(current)); }
function paint(r: ResolvedAppearance): void {
  try {
    const el = document.documentElement;
    if (el.getAttribute("data-appearance") !== r) el.setAttribute("data-appearance", r);
    el.style.colorScheme = r === "coastal" ? "light" : "dark";
    let m = document.querySelector('meta[name="theme-color"]:not([media])') as HTMLMetaElement | null;
    if (!m) { m = document.createElement("meta"); m.name = "theme-color"; document.head.appendChild(m); }
    m.content = overCourse ? COURSE_COLOR : THEME_COLOR[r];
    // Newer iPhones do not read theme-color: Safari and an installed app take the status bar's colour from the page's own ground, which was never set, so
    // it was white above the hole. It is the hole's dark while the hole is shown, and the screen's own colour again after it. A value is always written:
    // iOS does not notice one being taken away. Until a hole has been opened nothing is written, and the other screens are as they were.
    if (ground) document.body.style.backgroundColor = overCourse ? COURSE_COLOR : THEME_COLOR[r];
  } catch { /* */ }
}
export function applyAppearance(a: Appearance): void {
  current = a;
  paint(resolveAppearance(a));
  // Follow the device live while "Match system" is chosen.
  if (!mqBound) {
    try {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const on = () => { if (current === "system") paint(resolveAppearance("system")); };
      if (mq.addEventListener) mq.addEventListener("change", on); else if ((mq as any).addListener) (mq as any).addListener(on);
      mqBound = true;
    } catch { /* */ }
  }
}
export function setAppearance(a: Appearance): Appearance {
  const v: Appearance = normalizeAppearance(a);
  try { localStorage.setItem(APPEARANCE_KEY, v); } catch { /* */ }
  applyAppearance(v);
  return v;
}
/** Legacy attribute values set directly on <html> (older tooling / cached code paths) are mapped to the current
 *  set, so "battery" still renders the low-power variant and "daylight"/"signature" render Coastal. */
export function installAppearanceNormalizer(): void {
  try {
    const el = document.documentElement;
    const fix = () => {
      const v = el.getAttribute("data-appearance");
      if (v === "coastal" || v === "apex" || v === "apex-low") return;
      if (v === null) return; // absent = Coastal by CSS default
      el.setAttribute("data-appearance", resolveAppearance(normalizeAppearance(v)));
    };
    new MutationObserver(fix).observe(el, { attributes: true, attributeFilter: ["data-appearance"] });
    fix();
  } catch { /* */ }
}
