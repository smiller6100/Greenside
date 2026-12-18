// PERF8 — route-level code splitting helpers.
//
// lazyScreen(load): React.lazy with ONE quiet retry. A chunk request can fail transiently (a flaky course
// network), and after a deploy an already-open old page can ask for a chunk name that no longer exists. The
// retry covers the first case; the second surfaces as a chunk error that RouteBoundary turns into a calm
// "Reload to update" card (never an automatic reload: see lib/swUpdate.ts for when a reload is safe).
//
// prefetchScreen(key): idle-time warm-up of a screen chunk (used only for the everyday round from Home). It
// reuses the same promise as the lazy component, so a prefetched chunk is never fetched twice.
import { lazy, type ComponentType } from "react";

type Loader<T> = () => Promise<{ default: T }>;
const started = new Map<Loader<any>, Promise<any>>();

function once<T>(load: Loader<T>): Promise<{ default: T }> {
  let p = started.get(load);
  if (!p) {
    p = load().catch(() => new Promise((r) => setTimeout(r, 600)).then(load));
    // a failed attempt must not poison later navigations (the next visit tries again)
    p.catch(() => started.delete(load));
    started.set(load, p);
  }
  return p;
}

export function lazyScreen<T extends ComponentType<any>>(load: Loader<T>) {
  const C = lazy(() => once(load)) as any;
  C.preload = () => once(load).catch(() => { /* surfaced when the screen actually renders */ });
  return C as React.LazyExoticComponent<T> & { preload: () => Promise<unknown> };
}

/** Warm a chunk when the browser is idle (no work during first paint, nothing on a metered "Save-Data" link). */
export function whenIdle(fn: () => void, timeout = 2500): () => void {
  try { if ((navigator as any).connection?.saveData) return () => {}; } catch { /* */ }
  const w = window as any;
  if (typeof w.requestIdleCallback === "function") { const id = w.requestIdleCallback(fn, { timeout }); return () => w.cancelIdleCallback?.(id); }
  const t = setTimeout(fn, 1200); return () => clearTimeout(t);
}

export function isChunkError(e: unknown): boolean {
  const m = String((e as any)?.message || e || "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|ChunkLoadError|Unable to preload CSS/i.test(m);
}
