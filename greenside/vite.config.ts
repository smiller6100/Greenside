import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import routePreload from "./scripts/routePreload"; // LOAD9 — deep-link route chunks download in parallel with the entry
import buildStamp from "./scripts/buildStamp"; // /version.json: the exact revision of this build (read by tools/verify_live.sh)

// B5 — stamp a visible build identifier at build time (short git SHA + UTC date). Shown in-app so the owner
// (and beta testers) can report an issue against a specific build. Falls back gracefully off a git checkout.
function buildId(): string {
  let sha = "";
  try { sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { /* not a git checkout */ }
  const date = new Date().toISOString().slice(0, 10);
  return sha ? `${date}·${sha}` : date;
}

export default defineConfig({
  plugins: [react(), routePreload(), buildStamp()],
  define: { __BUILD_ID__: JSON.stringify(buildId()) },
  build: { outDir: "dist" },
});
