// GS2 contrast audit (P1 #4; DESIGN9 rewrite) — validates the ACTUAL token values in src/styles.css (parsed from the
// Coastal :root block, the Apex block and the Apex low-power block — no mirrored copies that can drift) against WCAG
// AA: body/secondary text, eyebrows, primary CTA, segmented control, leader row, score tones, status text, map
// overlays, sheets. Fails (exit 1) if any CRITICAL pair is below its threshold (4.5 for text, 3.0 for large text /
// UI components). Run from greenside/: node ux/gs2_contrast_audit.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
function lin(c){c/=255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4);}
function L(hex){const h=hex.replace('#','');const r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16);return 0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b);}
function ratio(a,b){const l1=L(a),l2=L(b);return ((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05));}
// mix(fg, pct, bg) ~ CSS color-mix(in srgb, fg pct%, bg) for the banner tints.
function mix(fg,pct,bg){const h=x=>[parseInt(x.slice(1,3),16),parseInt(x.slice(3,5),16),parseInt(x.slice(5,7),16)];const[a,b,c]=h(fg),[d,e,f]=h(bg);const p=pct/100,q=1-p;const t=(u,v)=>Math.round(u*p+v*q).toString(16).padStart(2,'0');return '#'+t(a,d)+t(b,e)+t(c,f);}

const css = readFileSync(join(process.cwd(), "src", "styles.css"), "utf8");
function block(selector) {
  const i = css.indexOf(selector + " {"); if (i < 0) throw new Error("token block not found: " + selector);
  const body = css.slice(i, css.indexOf("\n}", i));
  const out = {}; for (const m of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2].toLowerCase();
  return out;
}
// DESIGN9 chart palette lives in its own tagged block (after the screen blocks it re-colours).
function chartBlock(selector) {
  const k = css.indexOf("/* DESIGN9 — chart palette"); if (k < 0) throw new Error("chart palette block not found");
  const i = css.indexOf(selector + " {", k); const body = css.slice(i, css.indexOf("\n}", i));
  const out = {}; for (const m of body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2].toLowerCase();
  return out;
}
const coastal = { ...block(":root"), ...chartBlock(":root") };
const apex = { ...coastal, ...block(':root[data-appearance^="apex"]'), ...chartBlock(':root[data-appearance^="apex"]') };
const low = { ...apex, ...block(':root[data-appearance="apex-low"]') };
const modes = { coastal, apex, lowpower: low };
const need = (m, k) => { if (!m[k]) throw new Error("missing token --" + k); return m[k]; };
// [label, fg, bg, threshold, critical]
const pairs = (m) => [
  ['body text (ink on surface)', need(m,'ink'), need(m,'card'), 4.5, true],
  ['chart chart-1 (graphic on surface)', need(m,'chart-1'), m.card, 3.0, true],
  ['chart chart-2 (graphic on surface)', need(m,'chart-2'), m.card, 3.0, true],
  ['chart chart-3 (graphic on surface)', need(m,'chart-3'), m.card, 3.0, true],
  ['chart chart-4 (graphic on surface)', need(m,'chart-4'), m.card, 3.0, true],
  ['chart chart-5 (graphic on surface)', need(m,'chart-5'), m.card, 3.0, true],
  ['chart chart-6 (graphic on surface)', need(m,'chart-6'), m.card, 3.0, true],
  ['chart chart-div-1 (graphic on surface)', need(m,'chart-div-1'), m.card, 3.0, true],
  ['chart chart-div-2 (graphic on surface)', need(m,'chart-div-2'), m.card, 3.0, true],
  ['chart chart-div-3 (graphic on surface)', need(m,'chart-div-3'), m.card, 3.0, true],
  ['chart chart-div-4 (graphic on surface)', need(m,'chart-div-4'), m.card, 3.0, true],
  ['chart chart-div-5 (graphic on surface)', need(m,'chart-div-5'), m.card, 3.0, true],
  ['body text (ink on background)', m.ink, need(m,'cream'), 4.5, true],
  ['body text (ink on secondary surface)', m.ink, need(m,'card-2'), 4.5, true],
  ['secondary text (mut on surface)', need(m,'mut'), m.card, 4.5, true],
  ['secondary text (mut on background)', m.mut, m.cream, 4.5, true],
  ['secondary text (mut on secondary surface)', m.mut, m['card-2'], 4.5, true],
  ['input text (ivory-ink on ivory)', need(m,'ivory-ink'), need(m,'ivory'), 4.5, true],
  ['input hint (ivory-mut on ivory)', need(m,'ivory-mut'), m.ivory, 4.5, true],
  ['heading (pine on surface)', need(m,'pine'), m.card, 4.5, true],
  ['eyebrow (brass on background)', need(m,'brass'), m.cream, 4.5, true],
  ['eyebrow (brass on surface)', m.brass, m.card, 4.5, true],
  ['primary CTA (on-primary on primary)', need(m,'on-primary'), need(m,'primary'), 4.5, true],
  ['primary as UI on background', m.primary, m.cream, 3.0, true],
  ['selection accent (select on surface)', need(m,'select'), m.card, 3.0, true],
  ['segment label (seg-ink on seg-track)', need(m,'seg-ink'), need(m,'seg-track'), 4.5, true],
  ['selected segment (seg-on-ink on seg-on)', need(m,'seg-on-ink'), need(m,'seg-on'), 4.5, true],
  ['leader row (lead-text on lead-bg)', need(m,'lead-text'), need(m,'lead-bg'), 4.5, true],
  ['score under (on surface)', need(m,'under'), m.card, 4.5, true],
  ['score over (on surface)', need(m,'over'), m.card, 4.5, true],
  ['score even (on surface)', need(m,'even'), m.card, 4.5, true],
  ['trophy gold (on surface)', need(m,'gold'), m.card, 4.5, true],
  ['success text (on surface)', need(m,'success'), m.card, 4.5, true],
  ['warning text (on surface)', need(m,'warn'), m.card, 4.5, true],
  ['error text (on surface)', need(m,'error'), m.card, 4.5, true],
  ['map overlay (text on darkest glass)', need(m,'map-overlay-text'), '#0c1422', 4.5, true],
  ['sheet close X (ink on close bg)', need(m,'sheet-close-ink'), need(m,'sheet-close-bg'), 4.5, true],
  ['sheet text (ink on sheet)', m.ink, need(m,'sheet-bg'), 4.5, true],
  ['nav active (on nav)', need(m,'nav-active'), m.cream, 4.5, true],
  ['nav inactive label (on page)', need(m,'nav-ink'), m.cream, 4.5, true],
  ['warn banner (even-tint text on surface)', mix(m.even,62,m.ink), mix(m.even,15,m.card), 4.5, false],
  ['error banner (over-tint text on surface)', mix(m.over,66,m.ink), mix(m.over,14,m.card), 4.5, false],
];

let crit=0, warn=0, pass=0;
for (const [name,m] of Object.entries(modes)) {
  console.log(`\n== ${name.toUpperCase()} ==`);
  for (const [label,fg,bg,th,critical] of pairs(m)) {
    const r = ratio(fg,bg); const ok = r >= th;
    const tag = ok ? 'PASS' : (critical ? 'FAIL' : 'warn');
    if (ok) pass++; else if (critical) crit++; else warn++;
    console.log(`  [${tag}] ${label}: ${fg} on ${bg} = ${r.toFixed(2)}:1 (need ${th})`);
  }
}
console.log(`\nContrast audit: ${pass} passed, ${crit} critical failures, ${warn} non-critical below target.`);
if (crit) process.exit(1);
