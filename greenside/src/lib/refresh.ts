// [P15-REFRESH] One way to refresh, everywhere. A screen (or a part of one) says how to read its own data again with
// useRefresh(); pulling down from the top, or the keyboard / screen reader control, runs everything on screen once.
// Rules every reader follows: it only READS. It never reloads the app, never clears what is on screen first, never
// touches a form being edited, a filter, a selection, or the queue of scores waiting to be sent.
import { useEffect, useRef } from "react";

type Reader = () => unknown | Promise<unknown>;
const readers = new Set<{ run: Reader }>();
const watchers = new Set<() => void>();
let running: Promise<RefreshResult> | null = null;
export type RefreshResult = "done" | "offline" | "failed" | "none";
const LIMIT_MS = 12_000;

/** Register this screen's reader while it is mounted (and `on`). The latest function is always the one used. */
export function useRefresh(run: Reader, on = true): void {
  const ref = useRef(run); ref.current = run;
  useEffect(() => {
    if (!on) return; const r = { run: () => ref.current() };
    readers.add(r); watchers.forEach((f) => f());
    return () => { readers.delete(r); watchers.forEach((f) => f()); };
  }, [on]);
}
export const canRefresh = () => readers.size > 0;
export function onReaders(f: () => void): () => void { watchers.add(f); return () => { watchers.delete(f); }; }

/** Read everything on screen again. A second call while one is running joins it: never two sets of requests. */
export function refreshNow(): Promise<RefreshResult> {
  if (running) return running;
  if (!readers.size) return Promise.resolve("none");
  if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.resolve("offline"); // what is on screen stays; queued scores send themselves when the connection is back
  const all = Promise.allSettled([...readers].map(async (r) => r.run())).then((x): RefreshResult => (x.some((y) => y.status === "rejected" || y.value === false) ? "failed" : "done"));
  const late = new Promise<RefreshResult>((r) => setTimeout(() => r("failed"), LIMIT_MS));
  running = Promise.race([all, late]).finally(() => { running = null; });
  return running;
}
