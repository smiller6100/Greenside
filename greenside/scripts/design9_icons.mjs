import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
// DESIGN9 — regenerate the PWA icons in the Coastal/Apex palette: node scripts/design9_icons.mjs public/icons
const OUT = process.argv[2];
const mark = (scale) => `<svg viewBox="0 0 100 100" width="${scale}%" height="${scale}%" xmlns="http://www.w3.org/2000/svg">
<ellipse cx="50" cy="63" rx="23" ry="8.5" fill="#77B6FF"/>
<path d="M81.4 39.8 A33 33 0 1 0 81.4 60.2 L 58 60.2" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
<line x1="50" y1="29" x2="50" y2="62" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round"/>
<path d="M50 30 L 69 33 Q 61 36.5 69 40 L 50 40 Z" fill="#77B6FF"/>
<ellipse cx="50" cy="62" rx="3.2" ry="1.4" fill="#142640"/></svg>`;
const page = (size, scale) => `<html><body style="margin:0"><div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;background:radial-gradient(120% 100% at 30% 0%, #23406a 0%, #142640 60%, #0e1c33 100%)">${mark(scale)}</div></body></html>`;
const b = await chromium.launch();
for (const [name, size, scale] of [["icon-192.png", 192, 72], ["icon-512.png", 512, 72], ["icon-maskable-192.png", 192, 56], ["icon-maskable-512.png", 512, 56], ["apple-touch-icon.png", 180, 66]]) {
  const p = await b.newPage({ viewport: { width: size, height: size } });
  await p.setContent(page(size, scale)); await p.screenshot({ path: `${OUT}/${name}` }); await p.close();
}
await b.close();
