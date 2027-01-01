// What a label drawn on the hole must keep clear of: every floating control, the target, the golfer and the labels already there.
export type Rect = { left: number; top: number; right: number; bottom: number };
const PANELS = ".glmap-panel, .glmap-tot, .glmap-top, .glmap-tray > *, .glmap-dock, .glmap-attrib, .gsl-imgchip, .glmap-gearbtn, .holenav-suggest, .glmap-shot, .shot-say", FRAME = ".oc-nav, .oc-head .mark, .oc-head .topbar-right, .oc-head .live, .oc-notices > *";
export const rectOf = (e: Element): Rect => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
/** The rectangles in use, on the page. `hazards`: the hazard labels too. */
export function taken(canvas: HTMLElement, hazards: boolean): Rect[] {
  const root = canvas.closest(".holemap-wrap") || canvas, frame = canvas.closest(".frame"), pins = canvas.querySelectorAll(`.maplibregl-marker[aria-label="Target"], .gl-me${hazards ? ", .hz-tag" : ""}`);
  return [...root.querySelectorAll(PANELS), ...(frame ? frame.querySelectorAll(FRAME) : []), ...pins].filter((e) => { const h = e as HTMLElement; return h.offsetHeight !== 0 && h.style.visibility !== "hidden"; }).map(rectOf).filter((r) => r.right > r.left && r.bottom > r.top);
}
export const hits = (r: Rect, l: Rect[], gap = 3): boolean => l.some((k) => r.left < k.right + gap && r.right > k.left - gap && r.top < k.bottom + gap && r.bottom > k.top - gap);
