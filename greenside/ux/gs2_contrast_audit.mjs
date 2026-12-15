// GS2 contrast audit (P1 #4) — validates actual foreground/background token combinations against WCAG AA
// in all three appearance modes: body/muted text, primary CTA, selected states, leader row, score tones,
// warning/error banners, and map overlays. Values mirror the token definitions in styles.css. Fails (exit 1)
// if any CRITICAL pair is below its AA threshold (4.5 for text, 3.0 for large text / UI selected states).
function lin(c){c/=255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4);}
function L(hex){const h=hex.replace('#','');const r=parseInt(h.slice(0,2),16),g=parseInt(h.slice(2,4),16),b=parseInt(h.slice(4,6),16);return 0.2126*lin(r)+0.7152*lin(g)+0.0722*lin(b);}
function ratio(a,b){const l1=L(a),l2=L(b);return ((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05));}
// mix(fg, pct, bg) ~ CSS color-mix(in srgb, fg pct%, bg) for the banner tints.
function mix(fg,pct,bg){const h=x=>[parseInt(x.slice(1,3),16),parseInt(x.slice(3,5),16),parseInt(x.slice(5,7),16)];const[a,b,c]=h(fg),[d,e,f]=h(bg);const p=pct/100,q=1-p;const t=(u,v)=>Math.round(u*p+v*q).toString(16).padStart(2,'0');return '#'+t(a,d)+t(b,e)+t(c,f);}

const modes = {
  signature: { bg:'#07321f', card:'#124a34', ink:'#eef5ef', mut:'#9ebfac', pine:'#8fe3ac', primary:'#a3e635', onPrimary:'#06281a', cream:'#07321f', under:'#4fd98a', over:'#ff6a57', even:'#ffd43b', leadBg:'#a3e635', leadText:'#06281a', mapBg:'#101812', mapText:'#ffffff' },
  daylight:  { bg:'#fbfbf5', card:'#ffffff', ink:'#0b2a1c', mut:'#3b5244', pine:'#0b3f28', primary:'#2f7a3a', onPrimary:'#ffffff', cream:'#fbfbf5', under:'#1a9a55', over:'#d83f2f', even:'#b07d0c', leadBg:'#2f7a3a', leadText:'#ffffff', mapBg:'#0a100b', mapText:'#ffffff' },
  battery:   { bg:'#101412', card:'#161b18', ink:'#e9efe9', mut:'#9fb0a4', pine:'#7fe3a0', primary:'#a3e635', onPrimary:'#0b1b10', cream:'#101412', under:'#39d07e', over:'#ff6a57', even:'#d8b15a', leadBg:'#2f7a3a', leadText:'#eef3ee', mapBg:'#0b0f0c', mapText:'#eef3ee' },
};
// [label, fg, bg, threshold, critical]
const pairs = (m) => [
  ['body text (ink on card)', m.ink, m.card, 4.5, true],
  ['body text (ink on frame bg)', m.ink, m.bg, 4.5, true],
  ['muted text (mut on card)', m.mut, m.card, 4.5, true],
  ['heading (pine on card)', m.pine, m.card, 3.0, true],
  ['primary CTA (onPrimary on primary)', m.onPrimary, m.primary, 4.5, true],
  ['selected segment (cream on pine)', m.cream, m.pine, 3.0, true],
  ['leader row (leadText on leadBg)', m.leadText, m.leadBg, 4.5, true],
  ['score under (on card)', m.under, m.card, 3.0, true],
  ['score over (on card)', m.over, m.card, 3.0, true],
  ['score even (on card)', m.even, m.card, 3.0, true],
  ['map overlay (text on glass)', m.mapText, m.mapBg, 4.5, true],
  ['warn banner (even-tint text on card)', mix(m.even,62,m.ink), mix(m.even,15,m.card), 4.5, false],
  ['error banner (over-tint text on card)', mix(m.over,66,m.ink), mix(m.over,14,m.card), 4.5, false],
];

let crit=0, warn=0;
for (const [name,m] of Object.entries(modes)) {
  console.log(`\n== ${name.toUpperCase()} ==`);
  for (const [label,fg,bg,th,critical] of pairs(m)) {
    const r = ratio(fg,bg); const pass = r >= th;
    const tag = pass ? 'PASS' : (critical ? 'FAIL' : 'warn');
    if (!pass) { if (critical) crit++; else warn++; }
    console.log(`  [${tag}] ${label}: ${r.toFixed(2)}:1 (need ${th})`);
  }
}
console.log(`\nContrast audit: ${crit} critical failures, ${warn} non-critical below target.`);
if (crit) process.exit(1);
