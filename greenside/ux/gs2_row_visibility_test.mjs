// P0 REGRESSION GUARD — leaderboard rows must be VISIBLE regardless of animation.
// Bug: .row started at opacity:0 and relied on the `rise` animation to appear; Battery Saver and
// prefers-reduced-motion disable animations, leaving rows permanently invisible. This test loads the REAL
// built stylesheet, injects a populated leaderboard (.row list) exactly as the live screens render it, and
// asserts every row's computed opacity is 1 and it has layout — across Signature/Daylight/Battery AND with
// reduced-motion enabled.
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync, mkdirSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
import { freePort } from "./free_port.mjs";
import { evidenceDir } from "./evidence_dir.mjs";
const ROOT = process.cwd(), DIST = join(ROOT, "dist"), PORT = await freePort(), SHOTS = evidenceDir(ROOT, "gs2");
const CT = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const server = createServer((req, res) => { try { const u = new URL(req.url, `http://127.0.0.1:${PORT}`); let p = normalize(join(DIST, decodeURIComponent(u.pathname))); if (!p.startsWith(DIST) || !existsSync(p) || !statSync(p).isFile()) p = join(DIST, "index.html"); res.setHeader("content-type", CT[extname(p)] || "application/octet-stream"); res.end(readFileSync(p)); } catch (e) { res.statusCode = 500; res.end(String(e)); } });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));
const base = `http://127.0.0.1:${PORT}`;

let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const INJECT = (mode) => {
  const el = document.documentElement;
  if (mode === "coastal") el.removeAttribute("data-appearance"); else el.setAttribute("data-appearance", mode);
  let host = document.getElementById("lbtest"); if (host) host.remove();
  host = document.createElement("div"); host.id = "lbtest"; host.className = "frame";
  host.innerHTML = Array.from({ length: 8 }).map((_, i) =>
    `<div class="row ${i === 0 ? "lead" : ""}"><span class="rk">${i + 1}</span><span class="nm">Player ${i + 1}</span><span class="sc">${i === 0 ? "-4" : "+" + i}</span></div>`).join("");
  document.body.appendChild(host);
  return Array.from(host.querySelectorAll(".row")).map((r) => {
    const cs = getComputedStyle(r); const b = r.getBoundingClientRect();
    return { opacity: cs.opacity, visibility: cs.visibility, display: cs.display, h: b.height };
  });
};

const browser = await blockProductionAll(await chromium.launch());
for (const rm of ["no-preference", "reduce"]) {
  const ctx = await browser.newContext({ reducedMotion: rm, viewport: { width: 390, height: 844 } });
  const pg = await ctx.newPage();
  await pg.goto(base, { waitUntil: "load", timeout: 20000 });
  for (const mode of ["coastal", "apex", "lowpower"]) {
    const rows = await pg.evaluate(INJECT, mode);
    await pg.waitForTimeout(700); // let any intro animation settle before re-reading
    const rows2 = await pg.evaluate((m) => Array.from(document.querySelectorAll("#lbtest .row")).map((r) => { const cs = getComputedStyle(r); return { opacity: cs.opacity, visibility: cs.visibility, h: r.getBoundingClientRect().height }; }), mode);
    const allVisible = rows2.every((r) => parseFloat(r.opacity) >= 0.99 && r.visibility !== "hidden" && r.h > 0);
    ok(rows2.length === 8 && allVisible, `rows visible — appearance=${mode}, reduced-motion=${rm} (opacities: ${rows2.map((r) => r.opacity).join(",")})`);
    // Screenshot the populated leaderboard as evidence (default-motion pass only, to avoid duplicate files).
    if (rm === "no-preference") { try { mkdirSync(SHOTS, { recursive: true }); await pg.locator("#lbtest").screenshot({ path: join(SHOTS, `leaderboard_${mode}.png`) }); } catch {} }
  }
  await ctx.close();
}
console.log(`GS2 row-visibility (P0 guard): ${PASS} passed, ${FAIL} failed`);
await browser.close(); server.close();
if (FAIL) process.exit(1);
