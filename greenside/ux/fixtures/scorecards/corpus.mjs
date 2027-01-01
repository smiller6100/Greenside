// WS-G (P3b) — SYNTHETIC scorecard test corpus: specification + ground truth. Every course, yardage, rating and
// score below is FICTIONAL fixture data generated for testing (deterministic PRNG). None of it describes a real
// course and none of it may be imported into the catalog. Real-photo acceptance is still outstanding: the owner
// must supply real photographed scorecards (see docs/review/p3b/NOTES.md).
//
// Used by: ux/scorecard_corpus_gen.mjs (renders + degrades the images), ux/scorecard_corpus_ocr.mjs (optional
// local OCR baseline), worker/p3b_scorecard_corpus_test.mjs (runs the reads through the real pipeline).

export function prng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
const seedOf = (str) => [...str].reduce((h, c) => ((h * 31) ^ c.charCodeAt(0)) >>> 0, 7);

// Per-hole yardage rows that are NOT proportional to each other (real cards aren't): each tee drops by its own
// per-hole amount, par 3s sometimes share a box.
function teeRows(par, names, seed) {
  const r = prng(seed);
  const back = par.map((p) => (p === 3 ? 150 + Math.round(r() * 70) : p === 5 ? 500 + Math.round(r() * 70) : 360 + Math.round(r() * 90)));
  const rows = [back];
  for (let t = 1; t < names.length; t++) rows.push(rows[t - 1].map((y, i) => Math.max(par[i] === 3 ? 95 : 220, y - (8 + Math.round(r() * (par[i] === 3 ? 22 : 38))))));
  return rows;
}
const siRow = (n, seed) => { const r = prng(seed); const a = Array.from({ length: n }, (_, i) => i + 1); for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function course(id, name, where, par, teeNames, ratings, seed) {
  const rows = teeRows(par, teeNames, seed), si = siRow(par.length, seed + 1);
  return { id, name, where, holes: par.map((p, i) => ({ num: i + 1, par: p, si: si[i], yards: rows[0][i] })),
    tees: teeNames.map((n, t) => ({ name: n, rating: ratings[t][0], slope: ratings[t][1], holes: par.map((p, i) => ({ num: i + 1, par: p, si: si[i], yards: rows[t][i] })) })) };
}

const P18A = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const P18B = [5, 4, 4, 3, 4, 5, 4, 3, 4, 4, 4, 3, 5, 4, 3, 4, 4, 5];
const P9D = [4, 3, 4, 5, 4, 3, 4, 4, 5];
const NINE = (seed) => { const r = prng(seed); return Array.from({ length: 9 }, () => [3, 4, 4, 4, 5][Math.floor(r() * 5)]); };

// ---- the fixture catalog (what the identify step searches) ----
const A = course("c_foxhollow", "Fox Hollow Golf Club", "Hartland, WI", P18A, ["Black", "Blue", "White", "Red"], [[73.4, 136], [71.6, 131], [69.8, 126], [70.9, 122]], 11);
const B = course("c_foxpines", "Fox Hollow Pines", "Delafield, WI", P18B, ["Gold", "Silver", "Bronze"], [[72.1, 130], [70.2, 125], [67.9, 118]], 23);
const D = course("c_willow9", "Willow Run Nine", "Oconomowoc, WI", P9D, ["Blue", "White"], [[35.1, 119], [34.0, 114]], 37);
// 27-hole facility: three nines (catalog stores nine-labelled holes 1..9 per nine)
const nines = [["Red", NINE(41)], ["White", NINE(43)], ["Blue", NINE(47)]];
const facRows = nines.map(([nm, par], k) => ({ nm, par, rows: teeRows(par, ["Back", "Middle", "Forward"], 50 + k), si: siRow(9, 60 + k) }));
const C = { id: "c_brookside", name: "Brookside Links", where: "Pewaukee, WI",
  holes: facRows.flatMap((n) => n.par.map((p, i) => ({ num: i + 1, par: p, si: n.si[i], yards: n.rows[0][i], nine: n.nm }))),
  tees: ["Back", "Middle", "Forward"].map((t, ti) => ({ name: t, rating: null, slope: null, holes: facRows.flatMap((n) => n.par.map((p, i) => ({ num: i + 1, par: p, si: n.si[i], yards: n.rows[ti][i], nine: n.nm }))) })) };
export const CATALOG = [A, B, C, D];

// Printed rows for a card (what the paper shows).
const printedOf = (c, opts = {}) => {
  const tees = (opts.tees || c.tees.map((t) => t.name)).map((tn) => { const t = c.tees.find((x) => x.name === tn); return { name: opts.rename?.[tn] || tn, yards: t.holes.map((h) => h.yards), rating: t.rating, slope: t.slope }; });
  return { course: opts.name ?? c.name, city: opts.city ?? c.where, par: c.holes.map((h) => h.par), handicap: c.holes.map((h) => h.si), tees };
};
// Gross scores around par with a per-player skill, deterministic.
const scoresFor = (par, seed, skill) => { const r = prng(seed); return par.map((p) => Math.max(2, p + Math.round((r() - 0.35) * skill + (r() < 0.12 ? 2 : 0)))); };

const card = (id, c, o) => {
  const par = o.par || c.holes.map((h) => h.par);
  const names = o.players || ["Sam K", "Lee M"];
  return { id, courseId: o.inCatalog === false ? null : c.id, holes: par.length, printed: o.printed || printedOf(c, o.print || {}),
    players: names.map((n, i) => ({ name: n, scores: scoresFor(par, seedOf(id) + i, 2.6 + i) })),
    look: o.look || {}, wrongOcr: o.wrongOcr || null, expect: o.expect, note: o.note };
};

// Unknown course (NOT in the catalog) and a near-namesake.
const Q = course("x_quarry", "Quarry Bend Golf Course", "Sussex, WI", P18B, ["Blue", "White"], [[71.0, 128], [69.2, 122]], 71);
const R = course("x_foxrun", "Fox Run Country Club", "Hartland, WI", P18A, ["Blue", "White"], [[70.4, 127], [68.8, 121]], 83);
// 27-hole printed card: Red + White + Blue nines side by side; the golfers played Red + White (18).
const C27 = { ...C, holes: facRows.flatMap((n) => n.par.map((p, i) => ({ num: i + 1, par: p }))) };
const c27printed = { course: "Brookside Links", city: "Pewaukee, WI", par: facRows.flatMap((n) => n.par), handicap: facRows.flatMap((n) => n.si),
  tees: ["Back", "Middle", "Forward"].map((t, ti) => ({ name: t, yards: facRows.flatMap((n) => n.rows[ti]), rating: null, slope: null })) };

export const CARDS = [
  card("a01_clean", A, { look: { hand: true }, expect: { status: ["confident"], course: "c_foxhollow", tee: null }, note: "clean print, handwritten scores, four tee rows" }),
  card("a02_angle", A, { look: { hand: true, perspective: { rx: 14, ry: -24 }, light: "warm" }, expect: { status: ["confident", "ambiguous"], course: "c_foxhollow", tee: null }, note: "photographed at an angle" }),
  card("a03_dim", A, { look: { hand: true, light: "dim-gradient", noise: 0.16 }, expect: { status: ["confident", "ambiguous"], course: "c_foxhollow", tee: null }, note: "poor lighting, gradient + sensor noise" }),
  card("a04_crop", A, { look: { hand: true, crop: { right: 0.42 } }, expect: { status: ["confident", "ambiguous"], course: "c_foxhollow", tee: null, cropFrom: 11 }, note: "partial crop: back nine cut off" }),
  card("a05_one_tee", A, { print: { tees: ["White"] }, look: { hand: true, rotate: -4 }, expect: { status: ["confident"], course: "c_foxhollow", tee: "White" }, note: "cart card with a single (White) yardage row" }),
  card("a06_wrong_ocr", A, { look: { hand: true, blur: 0.6 }, wrongOcr: { name: "Fox Holow G.C", transposeYards: { row: 1, holes: [2, 7, 12] }, digitSwaps: [[0, 3, 7, 1], [1, 9, 4, 9], [0, 14, 5, 6]], plausibleExtra: [[1, 5, 14]] },
    expect: { status: ["confident", "ambiguous"], course: "c_foxhollow", tee: null }, note: "deliberately wrong OCR: misspelt name, transposed yardages, digit swaps, a 4 read as 14" }),
  card("a07_glare", A, { look: { hand: true, rotate: 7, light: "glare" }, expect: { status: ["confident", "ambiguous"], course: "c_foxhollow", tee: null }, note: "rotated, specular glare" }),
  card("b01_ambiguous", B, { printed: { course: "Fox Hollow", city: "", par: [], handicap: [], tees: [] }, look: { hand: true }, expect: { status: ["ambiguous"], course: null, tee: null }, note: "ambiguous name only (two Fox Hollow courses)" }),
  card("b02_pines", B, { look: { hand: true, light: "warm" }, expect: { status: ["confident"], course: "c_foxpines", tee: null }, note: "second course of the namesake pair" }),
  card("b03_renamed_tees", B, { print: { rename: { Gold: "Championship", Silver: "Member", Bronze: "Forward" } }, look: { hand: true }, expect: { status: ["confident"], course: "c_foxpines", tee: null }, note: "printed tee names differ from the catalog; yardages identify" }),
  card("c01_27hole", C27, { printed: c27printed, par: facRows[0].par.concat(facRows[1].par), look: { hand: true, wide: true }, expect: { status: ["ambiguous", "none"], course: null, tee: null }, note: "27-hole facility card (three nines printed, Red+White played): layout must be confirmed" }),
  card("d01_nine", D, { look: { hand: true }, expect: { status: ["confident"], course: "c_willow9", tee: null }, note: "9-hole course, two tee rows" }),
  card("e01_unknown", Q, { inCatalog: false, look: { hand: true }, expect: { status: ["none"], course: null, tee: null }, note: "course not in the catalog" }),
  card("e02_namesake", R, { inCatalog: false, look: { hand: true, light: "dim-gradient" }, expect: { status: ["none", "ambiguous"], course: null, tee: null }, note: "similar name + same town as a catalog course, different course" }),
];

// ---- reads -------------------------------------------------------------------------------------------------
// Two kinds of "reads" feed the real pipeline (visionReplyToScan -> normalizeScan -> /api/courses/identify):
//  1. SIMULATED vision reads (simulatedRead): ground truth passed through a seeded error model matched to each
//     image's degradation (handwriting digit confusions, unreadable cells in dark/glare areas, cropped columns,
//     plus the card's explicit deliberately-wrong OCR). This is a MODEL of a vision read, not a measurement of the
//     production Workers AI models (unavailable offline).
//  2. A REAL local OCR engine (Tesseract 5, run offline by ux/scorecard_corpus_ocr.mjs on the actual images; raw
//     text committed under reads/). Tesseract is NOT what production uses; it is a genuine image -> text baseline
//     that shows how badly a generic OCR reads these cards. ocrTextToReply turns its text into the same reply shape.
const CONFUSE = { 1: 7, 7: 1, 4: 9, 9: 4, 5: 6, 6: 5, 3: 8, 8: 3, 2: 7 };
export function simulatedRead(c) {
  const r = prng(seedOf(c.id) ^ 0x5bd1e995);
  const L = c.look || {}, W = c.wrongOcr || {};
  const n = c.holes;
  const cropFrom = L.crop?.right ? Math.floor((1 - L.crop.right) * (c.printed.par.length || n) * 0.97) - 1 : Infinity; // first unreadable column
  const pConf = (L.hand ? 0.04 : 0) + (L.perspective ? 0.03 : 0) + (L.blur ? 0.03 : 0) + (L.rotate ? 0.01 : 0);
  const pLost = (L.light === "dim-gradient" ? 0.07 : 0) + (L.light === "glare" ? 0.05 : 0) + (L.noise ? 0.03 : 0);
  const players = c.players.map((p, pi) => ({ name: p.name, scores: p.scores.map((v, i) => {
    if (i >= cropFrom) return 0;
    const x = r();
    if (x < pLost * (L.light === "dim-gradient" ? (i / n) * 2 : 1)) return 0;               // too dark / glare -> unreadable
    if (x < pLost + pConf && CONFUSE[v % 10] && v < 10) return CONFUSE[v % 10];               // misread digit
    return v;
  }) }));
  for (const [pi, h, from, to] of W.digitSwaps || []) if (players[pi] && players[pi].scores[h] === from) players[pi].scores[h] = to; else if (players[pi]) players[pi].scores[h] = to;
  for (const [pi, h, v] of W.plausibleExtra || []) if (players[pi]) players[pi].scores[h] = v;
  const crop = (a) => a.map((v, i) => (i >= cropFrom ? 0 : v));
  const printed = { rows: c.printed.tees.length || 0, course: W.name ?? c.printed.course, city: c.printed.city, par: crop(c.printed.par.slice(0, n)), handicap: crop(c.printed.handicap.slice(0, n)),
    tees: c.printed.tees.map((t, ti) => { let y = crop(t.yards.slice(0, n)); if (W.transposeYards && W.transposeYards.row === ti) y = y.map((v, i) => (W.transposeYards.holes.includes(i) ? Number(String(v).split("").reverse().join("")) : v)); return { name: t.name, yards: y, rating: L.crop ? 0 : t.rating || 0, slope: L.crop ? 0 : t.slope || 0 }; }) };
  return { course: printed.course, players, printed };
}

const TEE_WORDS = /^(black|blue|white|red|gold|silver|bronze|back|middle|forward|championship|member|green)$/i;
export function ocrTextToReply(text, holes) {
  const lines = String(text || "").split(/\n/).map((l) => l.trim()).filter(Boolean);
  const words = (l) => l.replace(/[^A-Za-z0-9./ ]+/g, " ").split(/\s+/).filter(Boolean);
  const nums = (l) => (l.match(/\d+(?:\.\d+)?(?:\/\d+)?/g) || []);
  const pickHoles = (arr) => {
    const v = arr.filter((t) => !/[./]/.test(t)).map(Number);
    if (holes === 18 && v.length >= 21) return [...v.slice(0, 9), ...v.slice(10, 19)];
    return v.slice(0, holes);
  };
  const rs = (arr) => { const t = arr[arr.length - 1] || ""; const m = t.match(/^(\d\d\.\d)\/?(\d{3})$/); return m ? { rating: Number(m[1]), slope: Number(m[2]) } : { rating: 0, slope: 0 }; };
  let course = "", city = "", par = [], handicap = []; const tees = [], players = [];
  // Reported as "rows" (the same field the vision prompt asks for).
  // A line with >= 5 yardage-like numbers (90..700) is a yardage row even when its label is unreadable.
  const rows = lines.filter((l) => nums(l).filter((t) => !/[./]/.test(t) && +t >= 90 && +t <= 700).length >= 5).length;
  lines.forEach((l, i) => {
    const w = words(l), first = (w.find((x) => /[A-Za-z]{2,}/.test(x)) || "").replace(/[^A-Za-z]/g, "");
    const ns = nums(l);
    if (i === 0) { course = w.filter((x) => /^[A-Za-z][A-Za-z.]*$/.test(x) && !/^(date|scorer)$/i.test(x)).join(" ").replace(/\s+(Date|Scorer).*$/i, ""); return; }
    if (i === 1 && ns.length < 3) { city = l.replace(/[^A-Za-z, ]/g, "").trim(); return; }
    if (ns.length < 5) return;
    if (TEE_WORDS.test(first)) tees.push({ name: first, yards: pickHoles(ns), ...rs(ns) });
    else if (/^par$/i.test(first)) par = pickHoles(ns);
    else if (/^(hcp|handicap|hdcp)$/i.test(first)) handicap = pickHoles(ns);
    else if (/^hole$/i.test(first)) return;
    else if (first.length >= 2 && ns.every((t) => !/[./]/.test(t))) players.push({ name: first, scores: pickHoles(ns).map((v) => (v >= 1 && v <= 15 ? v : 0)) });
  });
  return { course, players, printed: { course, city, par, handicap, tees, rows } };
}
