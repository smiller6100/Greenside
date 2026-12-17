import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { getAppearance, applyAppearance } from "./lib/prefs";
import { loadRound } from "./lib/roundChunk";
import { initSwUpdates } from "./lib/swUpdate";

// Apply the saved GS2 appearance before first paint so there's no flash of the default theme.
applyAppearance(getAppearance());

// PERF8 — a round deep link (or an iOS relaunch that restores #/r/...) starts the round chunk NOW, in parallel
// with React's first render, so the split never adds a round trip to opening a round.
// The satellite hole map's chunk (lazy in HoleExperience) is the round's next dependency, so start it too rather
// than discovering it only after the round has rendered. Same module specifier = the same single fetch.
if (/^#\/r\/[A-Za-z0-9]/.test(location.hash)) {
  loadRound().catch(() => { /* the route boundary retries and explains */ });
  if (!(location.search + location.hash).includes("nomap")) import("./components/HoleMapGL").catch(() => { /* HoleExperience shows its own fallback */ });
}

createRoot(document.getElementById("root")!).render(<App />);

// Package B B1-C09 — register the minimal offline app-shell service worker (privacy-safe; never caches /api).
// PERF8 (#32) — registration + the safe update experience live in lib/swUpdate (a new version waits; the golfer
// applies it from a calm prompt, never during scoring, offline, or with queued operations).
initSwUpdates();
