// P11 — scorecard sanitizer, applied by the course catalog on every save AND every read.
//
// Root cause (owner report, "The Legends of Brandybrook"): a photo-scanned card stored its PAR and
// HANDICAP rows as tees ("Par", "Handicap"), and "Handicap" became the default tee. Its yardages were
// all 0, so golfers saw zero-yard holes. Reading through this sanitizer repairs such records without
// rewriting them; saving through it stops new ones being created.
//
// Rules (never fabricate):
//  - a tee named like a scorecard row label (Par, Handicap, HCP, S.I., Index, Out/In/Total, Score...) is dropped;
//  - a tee with no non-zero yardage, or whose values are all <= 20 (a par/SI row), is dropped;
//  - the default tee must be a surviving tee: else the surviving tee with the most mapped yardages;
//  - hole-level yards that are all 0 are refilled from the default tee's real yardages, never invented.
//    A yard value of 0 that survives means "unknown", and `yardsMissing` lists those hole numbers.

const ROW_LABEL = /^(par|pars|men'?s par|ladies'? par|women'?s par|hcp|hdcp|h\.?c\.?p\.?|handicap|handicaps|men'?s (hcp|hdcp|handicap)|ladies'? (hcp|hdcp|handicap)|women'?s (hcp|hdcp|handicap)|s\.?\s?i\.?|stroke( index)?|strokes|index|hole|holes|out|in|tot|total|score|net|gross|player|initials|date|signature|attested|scorer)$/i;

export function isRowLabelTee(name: unknown): boolean {
  const s = String(name ?? "").trim().replace(/\s+/g, " ");
  return !s || ROW_LABEL.test(s);
}

function teeYards(t: any): number[] {
  if (!t || typeof t !== "object") return [];
  if (Array.isArray(t.yards)) return t.yards.map((v: any) => Number(v) || 0);
  if (Array.isArray(t.holes)) return t.holes.map((h: any) => Number(h && (h.yards ?? h.yardage)) || 0);
  return [];
}

export type SanitizedCard = { holes: any[]; tees: any[] | null; defaultTee: string | null; yardsMissing: number[]; dropped: string[] };

export function sanitizeCard(holesIn: any, teesIn: any, defaultTeeIn: any): SanitizedCard {
  const holes: any[] = Array.isArray(holesIn) ? holesIn.map((h) => (h && typeof h === "object" ? { ...h } : h)) : [];
  const dropped: string[] = [];
  let tees: any[] | null = null;
  if (Array.isArray(teesIn)) {
    tees = teesIn.filter((t) => {
      const ys = teeYards(t).filter((y) => y > 0);
      // A row whose every value is <= 20 is a par or stroke-index row under a tee-like name: no golf hole is 20 yards.
      const keep = t && typeof t === "object" && !isRowLabelTee(t.name) && ys.length > 0 && ys.some((y) => y > 20);
      if (!keep) dropped.push(String(t?.name ?? ""));
      return keep;
    });
    if (!tees.length) tees = null;
  }
  let defaultTee: string | null = defaultTeeIn ? String(defaultTeeIn) : null;
  if (tees && (!defaultTee || !tees.some((t) => t.name === defaultTee))) {
    const best = tees.map((t, i) => ({ t, i, n: teeYards(t).filter((y) => y > 0).length })).sort((a, b) => b.n - a.n || a.i - b.i)[0];
    defaultTee = best ? String(best.t.name) : null;
  } else if (!tees && defaultTee && isRowLabelTee(defaultTee)) defaultTee = null;
  if (tees && defaultTee && holes.length && holes.every((h) => !(Number(h?.yards) > 0))) {
    const ys = teeYards(tees.find((t) => t.name === defaultTee));
    holes.forEach((h, i) => { if (h && typeof h === "object" && ys[i] > 0) h.yards = ys[i]; });
  }
  const yardsMissing = holes.map((h, i) => (Number(h?.yards) > 0 ? 0 : (Number(h?.num) || i + 1))).filter(Boolean);
  return { holes, tees, defaultTee, yardsMissing, dropped };
}
