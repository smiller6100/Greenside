// Team colours are user-chosen (any hex), so text/borders on and around them must be derived, never
// assumed. These helpers keep a dark team colour (e.g. forest #15392a) readable on the dark Signature
// canvas and a light one (e.g. gold) readable with white text — the scoreboard-contrast fix.

function parseHex(c: string): [number, number, number] | null {
  const m = String(c || "").trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((x) => x + x).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function lum([r, g, b]: [number, number, number]): number {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: string, b: string): number {
  const pa = parseHex(a), pb = parseHex(b); if (!pa || !pb) return 1;
  const la = lum(pa), lb = lum(pb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Text colour to put ON a team-colour fill: white or near-black, whichever reads better. */
export function inkOn(color: string): string {
  return contrast(color, "#ffffff") >= contrast(color, "#0d1a13") ? "#ffffff" : "#0d1a13";
}
/** Mix a colour toward white (amt 0..1). */
export function lighten(color: string, amt: number): string {
  const p = parseHex(color); if (!p) return color;
  const m = p.map((v) => Math.round(v + (255 - v) * amt));
  return "#" + m.map((v) => v.toString(16).padStart(2, "0")).join("");
}
/**
 * A version of the team colour usable as TEXT/ACCENT on a given surface (default: the dark Signature
 * card). Lightens (or darkens) the team colour until it clears 4.5:1, so "USA" in its own colour is
 * always legible. Pass the surface hex for Daylight (#ffffff) etc.
 */
export function readableOn(color: string, surface = "#222f47"): string {
  if (!parseHex(color)) return color;
  if (contrast(color, surface) >= 4.5) return color;
  const surfDark = contrast(surface, "#ffffff") > contrast(surface, "#000000");
  let c = color;
  for (let i = 1; i <= 10; i++) {
    c = surfDark ? lighten(color, i * 0.1) : darken(color, i * 0.1);
    if (contrast(c, surface) >= 4.5) return c;
  }
  return surfDark ? "#ffffff" : "#000000";
}
export function darken(color: string, amt: number): string {
  const p = parseHex(color); if (!p) return color;
  return "#" + p.map((v) => Math.round(v * (1 - amt)).toString(16).padStart(2, "0")).join("");
}
/** Surface hex for the current appearance (for readableOn). */
export function surfaceFor(appearance: string | undefined): string {
  // the LIGHTEST card surface in each appearance (worst case for light-on-dark, darkest for daylight)
  // DESIGN9: Coastal (light) — secondary surface #EEF1F6; Apex — raised #2A3854; Apex low-power — #182031.
  return isLight(appearance) ? "#eef1f6" : appearance === "apex-low" || appearance === "battery" ? "#182031" : "#2a3854";
}
export function currentAppearance(): string {
  try { return document.documentElement.getAttribute("data-appearance") || "coastal"; } catch { return "coastal"; }
}

/**
 * Fill for a big team panel. A team colour that nearly disappears into the canvas (e.g. forest green on
 * the forest Signature board) is nudged away from it until the panel reads as its own block (>= 1.6:1).
 */
export function panelFill(color: string, canvas = "#101624", min = 1.6): string {
  if (!parseHex(color)) return color;
  if (contrast(color, canvas) >= min) return color;
  const canvasDark = contrast(canvas, "#ffffff") > contrast(canvas, "#000000");
  for (let i = 1; i <= 8; i++) {
    const c = canvasDark ? lighten(color, i * 0.06) : darken(color, i * 0.06);
    if (contrast(c, canvas) >= min) return c;
  }
  return color;
}
/** A team colour for SMALL marks (dots, bars, track fills) that must stand off the card surface. */
// Uses the same canvas rule as panels (hue already separates e.g. red from green; only a colour that
// nearly matches the forest canvas is nudged). Dots/bars also get a hairline ring in CSS.
export function markColor(color: string): string { return panelFill(color, canvasFor(currentAppearance()), 1.6); }
export function canvasFor(appearance: string | undefined): string {
  return isLight(appearance) ? "#f5f6f9" : appearance === "apex-low" || appearance === "battery" ? "#000000" : "#101624";
}
/** DESIGN9: Coastal (and the legacy light names) are light canvases; Apex + low-power are dark. */
function isLight(appearance: string | undefined): boolean {
  return !appearance || appearance === "coastal" || appearance === "daylight" || appearance === "signature";
}
