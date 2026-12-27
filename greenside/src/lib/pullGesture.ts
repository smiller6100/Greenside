// [P15-REFRESH] When a finger moving down means "refresh" (pure; components/PullToRefresh.tsx draws it).
export const PULL_START = 8, PULL_FIRE = 64, PULL_MAX = 92;
/** Things a downward drag already means something to, or where a refresh would be unwelcome: maps, the hole view, fields,
 *  sliders, drag handles, open dialogs and sheets, and a round being scored. */
export const NO_PULL = [
  "[data-no-pull]", ".maplibregl-map", ".dsp-map", ".cm-mapwrap", "canvas",
  "input", "textarea", "select", "[contenteditable='true']", "[role='slider']", "[draggable='true']",
  "[role='dialog']", "[role='alertdialog']", ".drawer-wrap",
].join(",");
export type Scroller = { scrollTop: number };
/** The gesture may begin here only if nothing under the finger can still scroll up and nothing there owns the drag. */
export function mayPull(target: Element | null, page: Scroller, busy: boolean): boolean {
  if (!target || busy || page.scrollTop > 0) return false;
  if (target.closest(NO_PULL)) return false;
  for (let e: Element | null = target; e && e !== document.body; e = e.parentElement) if (e.scrollTop > 0) return false;
  return true;
}
/** null: not decided yet. A sideways or upward start is somebody else's gesture for the rest of the touch. */
export function decide(dx: number, dy: number): boolean | null {
  if (Math.abs(dx) < PULL_START && Math.abs(dy) < PULL_START) return null;
  return dy > 0 && dy > Math.abs(dx) * 1.4;
}
/** Resistance: the indicator follows the finger more and more slowly. */
export const pulled = (dy: number) => Math.min(PULL_MAX, Math.max(0, dy - PULL_START) * 0.5);
