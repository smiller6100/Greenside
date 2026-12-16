// WS-G (P3b) — renders the SYNTHETIC scorecard corpus (ux/fixtures/scorecards/corpus.mjs) to photo-like JPEGs:
// a printed card (HTML/CSS) with handwritten scores (procedural stroke digits with per-glyph jitter, slant, pen
// width and ink colour), then photographic degradation: perspective / rotation, uneven or dim lighting, glare,
// sensor noise, blur and partial crops. Output: ux/fixtures/scorecards/img/<id>.jpg (committed, deterministic).
// Run: node ux/scorecard_corpus_gen.mjs
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { CARDS, prng } from "./fixtures/scorecards/corpus.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("/opt/npm-tools/node_modules/playwright/index.js");
const OUT = new URL("./fixtures/scorecards/img/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// Stroke "handwriting" font: polylines in a 10 x 16 box.
const GLYPH = {
  0: [[[5, 1], [2.2, 3], [1.4, 8], [2.4, 13.5], [5, 15.4], [7.6, 13.5], [8.6, 8], [7.8, 3], [5, 1]]],
  1: [[[3, 4], [5.3, 1], [5, 15.5]]],
  2: [[[1.5, 4], [3, 1.5], [6.5, 1.4], [8.5, 4], [7.5, 7.2], [1.6, 15], [9, 15]]],
  3: [[[1.5, 2.6], [4, 1], [7.5, 1.6], [8, 5], [5, 7.5], [8.5, 10], [8, 14], [4.5, 15.5], [1.5, 14]]],
  4: [[[6.8, 15.5], [7, 1], [1, 10.5], [9.5, 10.5]]],
  5: [[[8.5, 1], [2.6, 1.1], [2, 7], [5.5, 6], [8.5, 8.5], [8, 13.5], [4.5, 15.5], [1.5, 14]]],
  6: [[[8, 2], [5, 1], [2, 5], [1.5, 11], [3.5, 15], [7, 15], [8.5, 11.5], [6.5, 8.5], [3, 9], [1.8, 11]]],
  7: [[[1.5, 1.6], [9, 1.4], [4, 15.5]]],
  8: [[[5, 7.8], [2.2, 5.5], [2.5, 2.2], [5, 1], [7.5, 2.2], [7.8, 5.5], [5, 7.8], [1.8, 10.5], [2.5, 14.5], [5, 15.5], [7.5, 14.5], [8.2, 10.5], [5, 7.8]]],
  9: [[[8, 6], [6, 8.5], [2.5, 8], [1.5, 4.5], [3.5, 1.2], [7, 1.2], [8.5, 4], [8, 9], [6, 15.5], [3, 15]]],
};
function hand(n, r, ink) {
  const s = String(n);
  const slant = 0.12 + r() * 0.22, sc = 0.9 + r() * 0.25, w = 1.3 + r() * 0.9;
  let paths = "", x = 0;
  for (const ch of s) {
    for (const line of GLYPH[ch]) {
      const pts = line.map(([px, py]) => [x + px + (r() - 0.5) * 1.2 + (16 - py) * slant, py + (r() - 0.5) * 1.1]);
      paths += `<path d="M${pts.map((p) => p.map((v) => v.toFixed(2)).join(" ")).join(" L")}" />`;
    }
    x += 9.5 + r() * 1.5;
  }
  const W = x + 6, dy = (r() - 0.5) * 3, rot = (r() - 0.5) * 8;
  return `<svg class="hw" viewBox="-2 -2 ${W.toFixed(1)} 20" style="height:${(19 * sc).toFixed(1)}px;transform:translateY(${dy.toFixed(1)}px) rotate(${rot.toFixed(1)}deg)"><g fill="none" stroke="${ink}" stroke-width="${w.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${paths}</g></svg>`;
}

function cardHtml(c) {
  const r = prng(c.id.length * 977 + c.id.charCodeAt(0));
  const p = c.printed;
  const n = p.par.length || c.holes; // printed columns
  const wide = n === 27;
  const groups = wide ? [[0, 9, "RED"], [9, 18, "WHITE"], [18, 27, "BLUE"]] : n === 18 ? [[0, 9, "OUT"], [9, 18, "IN"]] : [[0, n, "TOT"]];
  const sum = (a, i, j) => a.slice(i, j).reduce((s, v) => s + (Number(v) || 0), 0);
  const headCells = groups.map(([i, j, lab]) => Array.from({ length: j - i }, (_, k) => `<th>${wide ? k + 1 : i + k + 1}</th>`).join("") + `<th class="sub">${lab}</th>`).join("");
  const rowOf = (label, vals, cls = "", extra = "") => `<tr class="${cls}"><td class="lab">${label}</td>${groups.map(([i, j]) => vals.slice(i, j).map((v) => `<td>${v ?? ""}</td>`).join("") + `<td class="sub">${vals.length ? sum(vals, i, j) || "" : ""}</td>`).join("")}${n === 18 ? `<td class="sub">${vals.length ? sum(vals, 0, 18) || "" : ""}</td>` : ""}<td class="rs">${extra}</td></tr>`;
  const inks = ["#1c3f9e", "#14284f", "#222", "#2a2a6e"];
  const playerRow = (pl, pi) => {
    const ink = inks[pi % inks.length];
    const cells = groups.map(([i, j]) => {
      const vals = Array.from({ length: j - i }, (_, k) => pl.scores[i + k]);
      const tds = vals.map((v) => `<td class="hwc">${v != null ? hand(v, r, ink) : ""}</td>`).join("");
      const tot = vals.every((v) => v != null) ? hand(sum(vals, 0, vals.length), r, ink) : "";
      return tds + `<td class="sub hwc">${tot}</td>`;
    }).join("");
    const grand = n === 18 ? `<td class="sub hwc">${hand(sum(pl.scores, 0, 18), r, ink)}</td>` : "";
    return `<tr class="pl"><td class="lab hwc">${pl.name.split(" ").map((w) => `<span class="hwname" style="color:${ink}">${w}</span>`).join(" ")}</td>${cells}${grand}<td class="rs"></td></tr>`;
  };
  const teeColor = (nm) => ({ black: "#1d1d1d", blue: "#2456a8", white: "#f4f4f0", red: "#b73128", gold: "#c39a2b", silver: "#a7acb1", bronze: "#9a6a3b", back: "#333", middle: "#777", forward: "#b73128", championship: "#1d1d1d", member: "#2456a8" }[nm.toLowerCase()] || "#ddd");
  const teeRows = p.tees.map((t) => rowOf(`<span class="sw" style="background:${teeColor(t.name)}"></span>${t.name.toUpperCase()}`, t.yards, "tee", t.rating ? `${t.rating}/${t.slope}` : "")).join("");
  return `<div class="card ${wide ? "wide" : ""}">
    <div class="hd"><div class="crest">${(p.course || "Golf").split(" ").map((w) => w[0]).join("").slice(0, 3)}</div><div><div class="nm">${p.course || ""}</div><div class="wh">${p.city || ""}</div></div><div class="date">Date ______ &nbsp; Scorer ______</div></div>
    <table><thead><tr><th class="lab">HOLE</th>${headCells}${n === 18 ? `<th class="sub">TOT</th>` : ""}<th class="rs">${p.tees.some((t) => t.rating) ? "RTG/SLP" : ""}</th></tr></thead>
    <tbody>${teeRows}${p.par.length ? rowOf("PAR", p.par, "par") : ""}${p.handicap.length ? rowOf("HCP", p.handicap, "hcp").replace(/<td class="sub">\d+<\/td>/g, '<td class="sub"></td>') : ""}${c.players.map(playerRow).join("")}</tbody></table>
    <div class="ft">Please repair ball marks · Keep carts on path · Local rules on reverse</div></div>`;
}

const CSS = `
  body { margin:0; background:#5b4a3a; }
  .scene { width:1280px; height:860px; display:flex; align-items:center; justify-content:center; overflow:hidden; position:relative;
    background: radial-gradient(ellipse at 30% 20%, #8a6f52, #4c3b2c 70%); }
  .crop { display:inline-block; } .crop.cut { overflow:hidden; }
  .card { width:1120px; background:#fbfaf4; color:#20262b; font-family: 'Liberation Sans', Arial, sans-serif; padding:18px 18px 12px; box-shadow: 0 10px 30px rgba(0,0,0,.45); border-radius:4px; }
  .card.wide { width:1240px; padding:12px; }
  .hd { display:flex; align-items:center; gap:14px; border-bottom:3px double #2d5a3d; padding-bottom:8px; margin-bottom:8px; }
  .crest { width:46px; height:46px; border-radius:50%; background:#2d5a3d; color:#fff; display:flex; align-items:center; justify-content:center; font:700 15px 'Liberation Serif', serif; }
  .nm { font: 700 26px 'Liberation Serif', Georgia, serif; color:#1f4630; letter-spacing:.5px; }
  .wh { font-size:13px; color:#555; }
  .date { margin-left:auto; font-size:12px; color:#666; }
  table { border-collapse:collapse; width:100%; table-layout:fixed; }
  th, td { border:1px solid #9aa49c; text-align:center; font-size:13px; height:24px; padding:0; }
  .card.wide th, .card.wide td { font-size:11px; }
  th { background:#2d5a3d; color:#fff; font-weight:700; }
  th.lab, td.lab { width:108px; text-align:left; padding-left:6px; }
  .card.wide th.lab, .card.wide td.lab { width:84px; }
  .sub { background:#e7ebe3; font-weight:700; }
  th.sub { background:#1f4630; }
  .rs { width:62px; font-size:11px; color:#444; } th.rs { color:#fff; }
  tr.tee td { font-weight:600; }
  tr.par td { background:#f1f4ec; font-weight:700; }
  tr.hcp td { color:#555; font-size:11.5px; }
  tr.pl td { height:34px; background:#fff; }
  .sw { display:inline-block; width:10px; height:10px; border:1px solid #555; margin-right:5px; vertical-align:-1px; }
  .hwc { position:relative; } .hw { overflow:visible; }
  .hwname { font: italic 600 16px 'DejaVu Serif', serif; letter-spacing:-.5px; }
  .ft { font-size:11px; color:#777; text-align:center; margin-top:8px; }
  .light { position:absolute; inset:0; pointer-events:none; }
`;
const look = (c) => {
  const L = c.look || {};
  const tf = [L.perspective ? `perspective(1100px) rotateX(${L.perspective.rx}deg) rotateY(${L.perspective.ry}deg)` : "", L.rotate ? `rotate(${L.rotate}deg)` : ""].join(" ");
  const filt = [L.blur ? `blur(${L.blur}px)` : "", L.light === "dim-gradient" ? "brightness(.72) contrast(.85)" : "", L.light === "warm" ? "sepia(.35) saturate(1.2)" : ""].join(" ");
  const overlay = L.light === "dim-gradient" ? `<div class="light" style="background:linear-gradient(115deg, rgba(0,0,0,0) 20%, rgba(0,0,0,.55) 95%);"></div>`
    : L.light === "glare" ? `<div class="light" style="background:radial-gradient(circle at 62% 38%, rgba(255,255,250,.92) 0, rgba(255,255,250,.55) 9%, rgba(255,255,255,0) 24%);"></div>` : "";
  return { tf, filt, overlay, crop: L.crop?.right || 0, noise: L.noise || 0 };
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
for (const c of CARDS) {
  const l = look(c);
  const html = `<html><head><style>${CSS}</style></head><body><div class="scene" id="scene">
    <div class="crop${l.crop ? " cut" : ""}" style="${l.crop ? `width:${Math.round((1 - l.crop) * 1160)}px;` : ""}"><div style="transform:${l.tf}; filter:${l.filt}; transform-origin:center;">${cardHtml(c)}</div></div>
    ${l.overlay}<canvas id="nz" class="light" width="1280" height="860"></canvas></div></body></html>`;
  await page.setContent(html);
  await page.evaluate(({ amt, seed }) => {
    const cv = document.getElementById("nz"); const g = cv.getContext("2d"); if (!amt) return;
    let s = seed; const r = () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
    const im = g.createImageData(1280, 860);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.floor(r() * 255); im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = Math.floor(r() * 255 * amt); }
    g.putImageData(im, 0, 0);
  }, { amt: l.noise, seed: 12345 + c.id.length });
  const buf = await page.locator("#scene").screenshot({ type: "jpeg", quality: 80 });
  writeFileSync(OUT + c.id + ".jpg", buf);
  console.log("  wrote", c.id + ".jpg", Math.round(buf.length / 1024) + " KB");
}
await browser.close();
