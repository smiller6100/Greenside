import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import { getAppearance, applyAppearance } from "./lib/prefs";

// Apply the saved GS2 appearance before first paint so there's no flash of the default theme.
applyAppearance(getAppearance());

createRoot(document.getElementById("root")!).render(<App />);

// Package B B1-C09 — register the minimal offline app-shell service worker (privacy-safe; never caches /api).
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => { /* non-fatal */ }); });
}
