// P11 — parser for the TEXT LAYER of an official Legend Clubs scorecard PDF (pdftotext -layout), kept in
// worker/fixtures/corpus/src/*.txt with the PDF's URL and sha256. Independent of every GS2 conversion module.
//
// Card layout (all four 2026 Legend Clubs cards): a "HOLE" header line splits the card into an upper block (men's rows)
// and a lower block (ladies' rows). Each block has its own Par and Handicap rows; rows are NEVER flattened.
//   Par / tee rows:  9 holes, OUT, 9 holes, IN, TOT   (21 numbers)
//   Handicap rows:   18 numbers
// Row assignment follows the printed position only: a tee uses the last Par row printed above it in its block (else the
// block's Par row), and its block's Handicap row. The rating box ("Men  Ladies" columns) is matched to tee rows by
// name; a rating line with no tee of that name (e.g. "Junior") or no label is recorded as an ambiguity, never assigned.
const nums = (s) => (s.match(/\d+/g) || []).map(Number);

export function parseOfficialText(text) {
  const lines = text.split(/\r?\n/);
  const holeIdx = lines.findIndex((l) => /^\s*HOLE\s+1\b/.test(l));
  if (holeIdx < 0) throw new Error("no HOLE header");
  const rowRe = /^\s*([A-Za-z]+)\s+((?:\d+\s+){17,}\d+)\s*$/;
  const blocks = { upper: [], lower: [] };
  lines.forEach((l, i) => {
    const m = l.match(rowRe); if (!m) return;
    const v = nums(m[2]);
    if (v.length !== 21 && v.length !== 18) return;
    (i < holeIdx ? blocks.upper : blocks.lower).push({ label: m[1], v, line: i + 1 });
  });
  const rows = {}, tees = [], ambiguities = [];
  for (const [bk, list] of Object.entries(blocks)) {
    const cat = bk === "upper" ? "men" : "ladies";
    const pars = list.filter((r) => /^par$/i.test(r.label));
    const hcps = list.filter((r) => /^handicap$/i.test(r.label));
    if (!pars.length || hcps.length !== 1) throw new Error(`${bk}: expected Par row(s) and one Handicap row`);
    const parKey = (r, k) => (pars.length === 1 ? `par${cat === "men" ? "Men" : "Ladies"}` : k === pars.length - 1 ? `par${cat === "men" ? "Men" : "Ladies"}` : `par${(list[list.indexOf(r) + 1] || {}).label || k}`);
    pars.forEach((r, k) => { rows[parKey(r, k)] = { holes: [...r.v.slice(0, 9), ...r.v.slice(10, 19)], printed: { out: r.v[9], in: r.v[19], tot: r.v[20] }, line: r.line }; r.key = parKey(r, k); });
    const hk = `hcp${cat === "men" ? "Men" : "Ladies"}`;
    rows[hk] = { holes: hcps[0].v, line: hcps[0].line };
    let lastPar = null;
    for (const r of list) {
      if (/^par$/i.test(r.label)) { lastPar = r; continue; }
      if (/^handicap$/i.test(r.label)) continue;
      if (r.v.length !== 21) throw new Error(`${r.label}: not a tee row`);
      const p = lastPar || pars[0];
      tees.push({ name: r.label, category: cat, par: p.key, si: hk, yards: [...r.v.slice(0, 9), ...r.v.slice(10, 19)], printed: { out: r.v[9], in: r.v[19], tot: r.v[20] }, rating: {}, line: r.line });
    }
  }
  // Rating box: header "Men  Ladies"; values assigned to a column by horizontal position.
  const hi = lines.findIndex((l) => /\bMen\s+Ladies\b/.test(l));
  if (hi >= 0) {
    const menCol = lines[hi].indexOf("Men"), ladCol = lines[hi].indexOf("Ladies");
    for (let i = hi + 1; i < Math.min(lines.length, hi + 12); i++) {
      const l = lines[i]; const vals = [...l.matchAll(/(\d{2}\.\d)\/(\d{2,3})/g)];
      if (!vals.length) continue;
      const lab = (l.slice(0, vals[0].index).match(/([A-Za-z]+)\s*$/) || [])[1] || null;
      const entry = {};
      for (const v of vals) { const col = Math.abs(v.index - menCol) <= Math.abs(v.index - ladCol) ? "men" : "ladies"; entry[col] = [Number(v[1]), Number(v[2])]; }
      const tee = lab ? tees.find((t) => t.name.toLowerCase() === lab.toLowerCase()) : null;
      if (tee) tee.rating = entry;
      else ambiguities.push(`Rating line ${lab ? `"${lab}"` : "(no label)"} ${vals.map((v) => v[0]).join(" ")} matches no tee row; not assigned.`);
    }
  }
  for (const t of tees) if (!t.rating.men && !t.rating.ladies) ambiguities.push(`${t.name}: no rating/slope printed for this tee name — unknown.`);
  return { rows, tees, ambiguities };
}

/** A tee's resolved card (par, SI, yards per hole) — for comparing two sources of the same card. */
export function resolveTees(card) {
  return Object.fromEntries(card.tees.map((t) => [t.name, { par: card.rows[t.par].holes, si: card.rows[t.si].holes, yards: t.yards }]));
}
