// R-SHARED-1 / P2 — PERMANENT visual QA for the shared Scorecard (owner directive: passing functional tests
// does not establish visual quality). Mounts the real <Scorecard> with populated data (long names, multiple
// golfers, complete + incomplete rounds), across Signature / Daylight / Battery, and VERIFIES (not just
// screenshots): text/background contrast meets a readable threshold, and player names never overflow into the
// scores. Screenshots are written for eyeballing. DOM-only (no WebGL), so this runs fully headless.
import { build } from "/opt/npm-tools/node_modules/esbuild/lib/main.js";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), PORT = 8894;
const SHOTS = join(ROOT, "ux", "scard_shots"); try { mkdirSync(SHOTS, { recursive: true }); } catch {}
// A few representative screenshots are committed here so they can be reviewed from the pushed commit.
const EVID = join(ROOT, "docs", "ux-evidence", "gs2", "scorecard"); try { mkdirSync(EVID, { recursive: true }); } catch {}
const WIDTHS = [320, 375, 390, 430];

const bundle = join(ROOT, "ux", "_scard_bundle.js");
await build({ entryPoints: [join(ROOT, "ux", "_scard_harness.tsx")], bundle: true, format: "iife", outfile: bundle, logLevel: "silent",
  loader: { ".tsx": "tsx" }, jsx: "automatic" });
const js = readFileSync(bundle, "utf8");
const css = readFileSync(join(ROOT, "src", "styles.css"), "utf8");
const html = (appearance) => `<!doctype html><html data-appearance="${appearance}"><head><meta charset="utf8">
<style>${css}</style><style>body{margin:0;padding:16px;background:var(--cream);} #root{max-width:430px;margin:0 auto;}</style></head>
<body><div id="root"></div><script>${js}</script></body></html>`;

const server = createServer((req, res) => { const ap = (req.url || "").slice(1) || "signature"; res.setHeader("content-type", "text/html"); res.end(html(ap)); });
await new Promise((r) => server.listen(PORT, "127.0.0.1", r));

const browser = await chromium.launch();
for (const ap of ["signature", "daylight", "battery"]) {
 for (const W of WIDTHS) {
  const page = await browser.newPage({ viewport: { width: W, height: 1400 } });
  const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto(`http://127.0.0.1:${PORT}/${ap}`, { waitUntil: "load", timeout: 15000 });
  await page.waitForTimeout(300);
  ok(errs.length === 0, `${ap} @${W}: renders with no page error${errs[0] ? " (" + errs[0].slice(0, 80) + ")" : ""}`);
  ok((await page.locator(".scard-grid").count()) > 0, `${ap} @${W}: scorecard grid present`);
  // No horizontal clipping: every nine table must fit its container (all 9 holes + the nine total visible).
  const clipped = await page.evaluate(() => { let c = 0; document.querySelectorAll(".scard-nine").forEach((el) => { if (el.scrollWidth > el.clientWidth + 1) c++; }); return c; });
  ok(clipped === 0, `${ap} @${W}: no nine table horizontally clipped`);

  const checks = await page.evaluate(() => {
    const parse = (c) => { const m = (c.match(/[\d.]+/g) || [0, 0, 0]).map(Number); if (/^color\(srgb/.test(c)) return { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] == null ? 1 : m[3] }; return { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
    const over = (f, b) => { const a = f.a + b.a * (1 - f.a); const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1); return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a }; };
    const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
    // Composite every ancestor background (with alpha) over an opaque white base, so semi-transparent tints
    // are measured as they actually render — not as flat gray.
    const effBg = (el) => { const layers = []; let n = el; while (n) { const p = parse(getComputedStyle(n).backgroundColor); if (p.a > 0) layers.push(p); n = n.parentElement; } let base = { r: 255, g: 255, b: 255, a: 1 }; for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base); return base; };
    const ratio = (el) => { const L1 = lum(parse(getComputedStyle(el).color)), L2 = lum(effBg(el)); const a = Math.max(L1, L2), b = Math.min(L1, L2); return (a + 0.05) / (b + 0.05); };
    const out = { minName: 99, minHole: 99, minVal: 99, overflow: 0, names: 0 };
    document.querySelectorAll(".scard-pl").forEach((el) => {
      out.names++; out.minName = Math.min(out.minName, ratio(el));
      // REAL geometry: the name cell's rendered right edge must not pass the NEXT cell's left edge (no bleed
      // into the scores). Ellipsis truncation keeps text inside, so this checks the actual painted boxes.
      const next = el.nextElementSibling;
      if (next) { const a = el.getBoundingClientRect(), b = next.getBoundingClientRect(); if (a.right > b.left + 0.5) out.overflow++; }
    });
    document.querySelectorAll(".scard-hole").forEach((el) => { out.minHole = Math.min(out.minHole, ratio(el)); });
    document.querySelectorAll(".scard-v").forEach((el) => { if (el.textContent && el.textContent !== "–") { const r = ratio(el); if (r < out.minVal) { out.minVal = r; out.worst = { t: el.textContent, color: getComputedStyle(el).color, bg: JSON.stringify(effBg(el)), cls: el.parentElement.className }; } } });
    return out;
  });
  ok(checks.overflow === 0, `${ap} @${W}: names do not overlap the score columns (${checks.names} names, real geometry)`);
  // WCAG AA: small labels need 4.5:1 too — names, score values AND hole-number labels.
  ok(checks.minName >= 4.5, `${ap} @${W}: player-name contrast AA (${checks.minName.toFixed(2)})`);
  ok(checks.minVal >= 4.5, `${ap} @${W}: score-value contrast AA (${checks.minVal.toFixed(2)})`);
  ok(checks.minHole >= 4.5, `${ap} @${W}: hole-number contrast AA (${checks.minHole.toFixed(2)})`);
  if (checks.minVal < 4.5) console.log(`    worst value [${ap}@${W}]:`, JSON.stringify(checks.worst));

  // Save a representative screenshot at 390px (common iPhone) per appearance — to scratch and to the committed
  // evidence folder so it can be reviewed from the pushed commit.
  if (W === 390) { const png = await page.screenshot({ fullPage: true }); writeFileSync(join(SHOTS, `scorecard_${ap}.png`), png); writeFileSync(join(EVID, `scorecard_${ap}_390.png`), png); }
  await page.close();
 }
}

await browser.close(); server.close();
try { unlinkSync(bundle); } catch {}
console.log(`Scorecard visual: ${PASS} passed, ${FAIL} failed  (screenshots in ux/scard_shots/)`);
process.exit(FAIL ? 1 : 0);
