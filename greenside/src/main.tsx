import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./p14_friends.css"; // P14 A-E
import "./p14_sim.css";
import "./p14_golfers.css"; // P14 I/J: choosing golfers, handicaps not set, group cards
import "./p14_score.css";
import "./p15_ui.css"; // P15 D13: one header, one segmented control, one primary button
import "./p15_golf.css"; // P15 A, B: the standing in the hole selector, friend cards, rounds arriving late on Home
import "./p16_course.css"; // P16 B-2: the full-screen hole, its floating header and navigation, the Scorecard sections
import { getAppearance, applyAppearance, installAppearanceNormalizer } from "./lib/prefs";
import { loadRound } from "./lib/roundChunk";
import { preconnectImagery } from "./lib/mapWarm"; // LOAD9 — DNS + TLS to the imagery CDN while the round boots
import { initSwUpdates } from "./lib/swUpdate";
import { installFaults } from "./lib/diag"; // P16: the app's own errors, counted (never who or where)

installFaults();
// Apply the saved GS2 appearance before first paint so there's no flash of the default theme.
applyAppearance(getAppearance());
installAppearanceNormalizer(); // DESIGN9: legacy data-appearance values (daylight/battery/signature) map to Coastal/Apex

// PERF8 — a round deep link (or an iOS relaunch that restores #/r/...) starts the round chunk NOW, in parallel
// with React's first render, so the split never adds a round trip to opening a round.
// (The hole map's chunk is NOT started here: evaluating maplibre before the round's first render delayed that render
// by ~100 ms at 4x CPU. HoleExperience requests it when the hole view renders, as before the split.)
if (/^#\/r\/[A-Za-z0-9]/.test(location.hash)) { loadRound().catch(() => { /* the route boundary retries and explains */ }); preconnectImagery(); /* LOAD9 */ }

createRoot(document.getElementById("root")!).render(<App />);

// Package B B1-C09 — register the minimal offline app-shell service worker (privacy-safe; never caches /api).
// PERF8 (#32) — registration + the safe update experience live in lib/swUpdate (a new version waits; the golfer
// applies it from a calm prompt, never during scoring, offline, or with queued operations).
initSwUpdates();
