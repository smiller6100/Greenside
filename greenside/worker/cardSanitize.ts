// P11 — scorecard sanitizer, applied by the course catalog on every save AND every read.
//
// Root cause (owner report, "The Legends of Brandybrook"): a photo-scanned card stored its PAR and
// HANDICAP rows as tees ("Par", "Handicap"), and "Handicap" became the default tee. Its yardages were
// all 0, so golfers saw zero-yard holes. Reading through this sanitizer repairs such records without
// rewriting them; saving through it stops new ones being created.
//
// What it does NOT do (ChatGPT P11 review E): it never corrects a par, a stroke index or a yardage, and it never
// makes a card "verified". It only removes rows that cannot be tees, blanks values that cannot be real, and reports
// what it found. A card with structural defects (`structural` true) is reported as needing review even if it was
// marked verified, so a defective card is never presented as verified competition data.
//
// Rules (never fabricate):
//  - a tee named like a scorecard row label (Par, Handicap, HCP, S.I., Index, Out/In/Total, Score...) is dropped;
//  - a tee is a yardage row only if most of its known values are plausible hole lengths (50..800 yd); otherwise
//    (a par/SI row under a tee-like name, a misread row) it is dropped;
//  - an implausible single value (negative, > 800, or 1..49) is blanked to 0 = unknown, never "corrected";
//  - the default tee must be a surviving tee: else the surviving tee with the most known yardages;
//  - a hole whose own yards are unknown takes the default tee's yardage FOR THE SAME HOLE NUMBER (a tee hole
//    with no number matches by position only when the tee has exactly as many holes as the card);
//  - par outside 3..6 and stroke indexes that are not a permutation are REPORTED (issues), not changed.

const ROW_LABEL = /^(par|pars|men'?s par|ladies'? par|women'?s par|hcp|hdcp|h\.?c\.?p\.?|handicap|handicaps|men'?s (hcp|hdcp|handicap)|ladies'? (hcp|hdcp|handicap)|women'?s (hcp|hdcp|handicap)|s\.?\s?i\.?|stroke( index)?|strokes|index|hole|holes|out|in|tot|total|score|net|gross|player|initials|date|signature|attested|scorer)$/i;
const YD_MIN = 50, YD_MAX = 800;

export function isRowLabelTee(name: unknown): boolean {
  const s = String(name ?? "").trim().replace(/\s+/g, " ");
  return !s || ROW_LABEL.test(s);
}

const plausibleYd = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n >= YD_MIN && n <= YD_MAX; };

function teeYards(t: any): number[] {
  if (!t || typeof t !== "object") return [];
  if (Array.isArray(t.yards)) return t.yards.map((v: any) => Number(v) || 0);
  if (Array.isArray(t.holes)) return t.holes.map((h: any) => Number(h && (h.yards ?? h.yardage)) || 0);
  return [];
}

/** Map hole key (nine#num) -> yardage for a tee. Uses each tee hole's own number; positional only when unnumbered. */
function teeYardsByKey(t: any, cardKeys: string[]): Map<string, number> {
  const m = new Map<string, number>();
  if (!t || typeof t !== "object") return m;
  if (Array.isArray(t.holes)) {
    const numbered = t.holes.every((h: any) => Number.isInteger(Number(h?.num)) && Number(h?.num) >= 1);
    if (numbered) { for (const h of t.holes) { const y = Number(h?.yards ?? h?.yardage); if (plausibleYd(y)) m.set(`${h?.nine ?? ""}#${Number(h.num)}`, Math.round(y)); } return m; }
    if (t.holes.length !== cardKeys.length) return m; // unnumbered and a different length: no safe association
    t.holes.forEach((h: any, i: number) => { const y = Number(h?.yards ?? h?.yardage); if (plausibleYd(y)) m.set(cardKeys[i], Math.round(y)); });
    return m;
  }
  if (Array.isArray(t.yards) && t.yards.length === cardKeys.length) t.yards.forEach((y: any, i: number) => { if (plausibleYd(y)) m.set(cardKeys[i], Math.round(Number(y))); });
  return m;
}

export type CardIssue = { code: string; detail: string };
export type SanitizedCard = { holes: any[]; tees: any[] | null; defaultTee: string | null; yardsMissing: number[]; dropped: string[]; issues: CardIssue[]; structural: boolean };
export const STRUCTURAL_CODES = ["row-as-tee", "default-tee-invalid", "hole-number-duplicate", "par-implausible", "si-invalid"];

export function sanitizeCard(holesIn: any, teesIn: any, defaultTeeIn: any): SanitizedCard {
  const issues: CardIssue[] = [];
  const holes: any[] = Array.isArray(holesIn) ? holesIn.map((h) => (h && typeof h === "object" ? { ...h } : h)) : [];
  const cardNums = holes.map((h, i) => (Number.isInteger(Number(h?.num)) && Number(h?.num) >= 1 ? Number(h.num) : i + 1));
  const cardKeys = holes.map((h, i) => `${h?.nine ?? ""}#${cardNums[i]}`);
  if (new Set(cardKeys).size !== cardKeys.length) issues.push({ code: "hole-number-duplicate", detail: "two holes share a number" });
  // Hole-level yards: an implausible value is unknown (0).
  holes.forEach((h, i) => { if (h && typeof h === "object" && h.yards != null && Number(h.yards) !== 0 && !plausibleYd(h.yards)) { issues.push({ code: "yards-implausible", detail: `hole ${cardNums[i]}: ${h.yards}` }); h.yards = 0; } });
  const dropped: string[] = [];
  let tees: any[] | null = null;
  if (Array.isArray(teesIn)) {
    tees = teesIn.filter((t) => {
      const known = teeYards(t).filter((y) => y !== 0);
      const plaus = known.filter(plausibleYd).length;
      const keep = !!t && typeof t === "object" && !isRowLabelTee(t.name) && plaus > 0 && plaus * 2 > known.length;
      if (!keep) dropped.push(String(t?.name ?? ""));
      return keep;
    }).map((t) => {
      // Blank implausible values inside a kept tee (a misread cell), never correct them.
      if (!Array.isArray(t.holes)) return t;
      let bad = 0;
      const hs = t.holes.map((h: any) => { if (!h || typeof h !== "object") return h; const y = Number(h.yards ?? h.yardage); if (y && !plausibleYd(y)) { bad++; return { ...h, yards: 0 }; } return h; });
      if (bad) issues.push({ code: "tee-yards-implausible", detail: `${t.name}: ${bad} value(s) blanked` });
      return bad ? { ...t, holes: hs } : t;
    });
    if (dropped.length) issues.push({ code: "row-as-tee", detail: `not tees: ${dropped.join(", ")}` });
    if (!tees.length) tees = null;
  }
  let defaultTee: string | null = defaultTeeIn ? String(defaultTeeIn) : null;
  if (tees && (!defaultTee || !tees.some((t) => t.name === defaultTee))) {
    if (defaultTee) issues.push({ code: "default-tee-invalid", detail: defaultTee });
    const best = tees.map((t, i) => ({ t, i, n: teeYards(t).filter(plausibleYd).length })).sort((a, b) => b.n - a.n || a.i - b.i)[0];
    defaultTee = best ? String(best.t.name) : null;
  } else if (!tees && defaultTee && isRowLabelTee(defaultTee)) { issues.push({ code: "default-tee-invalid", detail: defaultTee }); defaultTee = null; }
  // Per-hole refill by hole identity from the default tee (only plausible values; a partial card is handled hole by hole).
  if (tees && defaultTee && holes.length) {
    const byKey = teeYardsByKey(tees.find((t) => t.name === defaultTee), cardKeys);
    holes.forEach((h, i) => { if (h && typeof h === "object" && !(Number(h.yards) > 0) && byKey.has(cardKeys[i])) h.yards = byKey.get(cardKeys[i]); });
  }
  // Report (never change) scoring attributes that cannot be right.
  const badPar = holes.map((h, i) => ({ n: cardNums[i], p: Number(h?.par) })).filter((x) => x.p && !(Number.isInteger(x.p) && x.p >= 3 && x.p <= 6));
  if (badPar.length) issues.push({ code: "par-implausible", detail: badPar.map((x) => `hole ${x.n}: ${x.p}`).join(", ") });
  { // Stroke index (single-layout cards): the known SIs must be distinct whole numbers within 1..N.
    const sis = holes.map((h) => Number(h?.si) || 0).filter((v) => v !== 0);
    if (sis.length && !holes.some((h) => h?.nine != null)) {
      const n = holes.length;
      if (new Set(sis).size !== sis.length || sis.some((v) => !Number.isInteger(v) || v < 1 || v > n)) issues.push({ code: "si-invalid", detail: "stroke indexes repeat or fall outside 1..N" });
    }
  }
  const yardsMissing = holes.map((h, i) => (Number(h?.yards) > 0 ? 0 : cardNums[i])).filter(Boolean);
  const structural = issues.some((i) => STRUCTURAL_CODES.includes(i.code));
  return { holes, tees, defaultTee, yardsMissing, dropped, issues, structural };
}
