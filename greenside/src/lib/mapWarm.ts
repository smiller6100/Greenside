// LOAD9 (Package 9 §4) — get the hole map's expensive parts moving while the round is still connecting, instead of
// strictly after it: the map code (maplibre, ~210 kB gzip) and the connection to the satellite imagery CDN.
//
// - warmHoleMap(): starts the HoleMapGL chunk download. Called by Round AFTER its first render (PERF8 found that
//   evaluating maplibre before the round's first render delayed it), so it overlaps the socket connect + first state
//   instead of starting only once the hole view renders. The same import() as HoleExperience's lazy(), so the chunk is
//   fetched once. Skipped on Save-Data.
// - preconnectImagery(): DNS + TLS to the imagery host ahead of the first tile request (one <link rel=preconnect>;
//   "anonymous" because MapLibre fetches tiles without credentials). No tile is requested or stored by this.
let warmed: Promise<unknown> | null = null;
export function warmHoleMap(): void {
  try { if ((navigator as any).connection?.saveData) return; } catch { /* */ }
  if (warmed || navigator.onLine === false) return;
  warmed = import("../components/HoleMapGL").catch(() => { warmed = null; });
}

/** Download (never evaluate) the hole map's chunks at low priority, from the build's file list (scripts/routePreload.ts).
 *  Used when the round opens on the Leaderboard: evaluating maplibre there cost the leaderboard 150-500 ms of main
 *  thread at 4x CPU (LOAD9 bench), but having the bytes means Play only pays the evaluation. */
let fetched = false;
export function preloadHoleMap(): void {
  if (fetched || warmed || navigator.onLine === false) return;
  try { if ((navigator as any).connection?.saveData) return; } catch { /* */ }
  const files: string[] | undefined = (window as any).__gsPreload?.holemap;
  if (!Array.isArray(files)) return;
  fetched = true;
  for (const u of files) {
    if (document.querySelector(`link[href="${u}"]`)) continue;
    const l = document.createElement("link");
    if (/\.css$/.test(u)) { l.rel = "preload"; l.as = "style"; } else l.rel = "modulepreload";
    l.href = u; l.crossOrigin = ""; l.setAttribute("fetchpriority", "low");
    document.head.appendChild(l);
  }
}

export const IMAGERY_ORIGIN = "https://server.arcgisonline.com";
let preconnected = false;
export function preconnectImagery(): void {
  if (preconnected || typeof document === "undefined" || navigator.onLine === false) return;
  preconnected = true;
  try {
    const l = document.createElement("link");
    l.rel = "preconnect"; l.href = IMAGERY_ORIGIN; l.crossOrigin = "anonymous";
    document.head.appendChild(l);
  } catch { /* */ }
}
