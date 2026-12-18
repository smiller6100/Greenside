// PERF8 (#32) — render the GS2 PWA icons (PNG) from the existing G-mark (the same paths as public/favicon.svg and
// the index.html boot splash). Re-run after a mark change:  node scripts/gen_pwa_icons.mjs   (writes public/icons/)
//   icon-192.png / icon-512.png             purpose "any": deep-forest tile, mark at ~78 %
//   icon-maskable-192.png / -512.png         purpose "maskable": full-bleed, mark inside the 80 % safe zone (~58 %)
//   apple-touch-icon.png (180)               iOS home screen: opaque full-bleed (iOS rounds the corners itself)
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const pw = (await import("playwright").catch(() => import("/opt/npm-tools/node_modules/playwright/index.js"))).default;
const OUT = join(process.cwd(), "public", "icons"); mkdirSync(OUT, { recursive: true });
const BG = "#062e24";   // GS2 shell / theme colour (index.html theme-color, boot splash)
const MARK = `<ellipse cx="50" cy="63" rx="23" ry="8.5" fill="#7eb15a"/>
  <path d="M81.4 39.8 A33 33 0 1 0 81.4 60.2 L 58 60.2" fill="none" stroke="#cfe9d8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="50" y1="29" x2="50" y2="62" stroke="#cfe9d8" stroke-width="2.6" stroke-linecap="round"/>
  <path d="M50 30 L 69 33 Q 61 36.5 69 40 L 50 40 Z" fill="#7eb15a"/>
  <ellipse cx="50" cy="62" rx="3.2" ry="1.4" fill="#0e3b28"/>`;
const svg = (scale) => { const s = 100 / scale, o = (s - 100) / 2; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-o} ${-o} ${s} ${s}" width="100%" height="100%"><defs><radialGradient id="g" cx="50%" cy="20%" r="85%"><stop offset="0" stop-color="#1b7a4e"/><stop offset=".55" stop-color="#0d4b31"/><stop offset="1" stop-color="${BG}"/></radialGradient></defs><rect x="${-o}" y="${-o}" width="${s}" height="${s}" fill="url(#g)"/>${MARK}</svg>`; };
const JOBS = [["icon-192.png", 192, 0.78], ["icon-512.png", 512, 0.78], ["icon-maskable-192.png", 192, 0.58], ["icon-maskable-512.png", 512, 0.58], ["apple-touch-icon.png", 180, 0.72]];
const browser = await pw.chromium.launch();
for (const [name, px, scale] of JOBS) {
  const pg = await browser.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
  await pg.setContent(`<html><body style="margin:0;width:${px}px;height:${px}px;overflow:hidden">${svg(scale)}</body></html>`);
  await pg.screenshot({ path: join(OUT, name), omitBackground: false, clip: { x: 0, y: 0, width: px, height: px } });
  await pg.close(); console.log("wrote public/icons/" + name);
}
await browser.close();
