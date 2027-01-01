import { rowOnHoles, type Kind } from "./cardRows.ts";
// P3 — automatic course identification from an uploaded scorecard (pure, unit-tested; used by the worker's
// /api/courses/identify route and by ImportRound). The vision model only READS printed text (same Workers AI
// call as the score read — no new service); everything here is deterministic matching of that text against the
// SAVED catalog:
//   * a signature (course name, town, par row, per-tee yardage rows, rating/slope) from the scan,
//   * a confidence score per catalog candidate from name / town / par / yardage / rating-slope evidence,
//   * tee + layout recognition from the yardage columns (which tee row, full 18 / front 9 / back 9),
//   * a decision: confident (one clear winner), ambiguous (several plausible — the golfer chooses), or none.
// Nothing is ever associated automatically: the golfer confirms every match, and a no-match never invents a
// course. Unknown fields stay unknown and simply do not contribute evidence.

export type PrintedTee = { name?: string | null; yards: (number | null)[]; rating?: number | null; slope?: number | null };
export type CardSignature = { name?: string | null; where?: string | null; holes?: number | null; pars?: (number | null)[] | null; si?: (number | null)[] | null; tees?: PrintedTee[] | null;
  teeRows?: number | null };   // WS-G: how many yardage rows the card PRINTS (read separately from the rows actually parsed)
export type CatalogCandidate = { id: string; name: string; where?: string | null; holes: { num: number; par?: number | null; si?: number | null; yards?: number | null; nine?: string | null }[]; tees?: { name: string; rating?: number | null; slope?: number | null; holes?: { num: number; yards?: number | null; nine?: string | null }[] }[] | null; verified?: boolean };

export type TeeMatch = { scanned: string; tee: string; holesMatched: number; holesCompared: number; meanAbs: number };
export type Scored = {
  id: string; name: string; where: string; confidence: number;
  layout: "18" | "front9" | "back9" | "9";
  tee: string | null;                       // recognised tee (from yardage columns), when any
  rating: number | null; slope: number | null;
  teeMatches: TeeMatch[];
  evidence: string[];                        // human-readable reasons, for the confirmation UI
};
export type Decision = { status: "confident" | "ambiguous" | "none"; top: Scored | null; candidates: Scored[] };

const STOP = new Set(["the", "golf", "club", "course", "country", "cc", "gc", "g", "c", "at", "and", "of", "links", "gcc", "resort", "&", "inc", "llc"]);
export const normName = (s: string | null | undefined) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function nameTokens(s: string | null | undefined): string[] {
  return (s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((t) => t && !STOP.has(t))
    // light singularisation so "Legends" ~ "Legend", "Hills" ~ "Hill"
    .map((t) => (t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t));
}
// Dice coefficient on distinctive tokens, with exact normalised equality = 1.
export function nameSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return 0;
  if (normName(a) && normName(a) === normName(b)) return 1;
  const A = new Set(nameTokens(a)), B = new Set(nameTokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const t of A) if (B.has(t)) inter++;
  return (2 * inter) / (A.size + B.size);
}
function whereSimilarity(a: string | null | undefined, b: string | null | undefined): number | null {
  const A = nameTokens(a), B = new Set(nameTokens(b));
  if (!A.length || !B.size) return null;
  return A.some((t) => B.has(t)) ? 1 : 0;
}

// Sanitize the model's "printed" block (course metadata read off the card). Values outside sane ranges are
// dropped to null — never clamped into something plausible-looking.
export function sanitizePrinted(p: any, holes: number): CardSignature | null {
  if (!p || typeof p !== "object") return null;
  const arr = (a: any, kind: Kind, ok: (v: number) => boolean) => (Array.isArray(a) ? rowOnHoles(a, holes, kind).map((n) => (ok(n) ? n : null)) : []);
  const pars = arr(p.par, "par", (v) => Number.isInteger(v) && v >= 3 && v <= 6);
  const si = arr(p.handicap ?? p.si, "si", (v) => Number.isInteger(v) && v >= 1 && v <= 18);
  const tees: PrintedTee[] = (Array.isArray(p.tees) ? p.tees : []).slice(0, 8).map((t: any) => {
    const rating = Number(t?.rating), slope = Number(t?.slope);
    return {
      name: String(t?.name || "").trim().slice(0, 30) || null,
      yards: arr(t?.yards, "yards", (v) => Number.isInteger(v) && v >= 40 && v <= 800),
      rating: Number.isFinite(rating) && rating >= 25 && rating <= 82 ? Math.round(rating * 10) / 10 : null,
      slope: Number.isInteger(slope) && slope >= 55 && slope <= 155 ? slope : null,
    };
  }).filter((t: PrintedTee) => t.yards.filter((y) => y != null).length >= Math.min(5, holes));
  const name = String(p.course || p.name || "").trim().slice(0, 120) || null;
  const where = String(p.city || p.where || "").trim().slice(0, 80) || null;
  if (!name && !where && !pars.some((v) => v != null) && !tees.length) return null;
  const rowsN = Number(p.rows ?? p.teeRows);
  const teeRows = Number.isInteger(rowsN) && rowsN >= 1 && rowsN <= 12 ? rowsN : null;
  return { name, where, holes, pars: pars.length ? pars : null, si: si.length ? si : null, tees, ...(teeRows != null ? { teeRows } : {}) };
}

type Layout = { layout: Scored["layout"]; nums: number[] };
function layoutsFor(c: CatalogCandidate, n: number): Layout[] {
  const nums = c.holes.filter((h) => !h.nine).map((h) => Number(h.num)).sort((a, b) => a - b);
  if (nums.length === 18 && n === 9) return [{ layout: "front9", nums: nums.slice(0, 9) }, { layout: "back9", nums: nums.slice(9) }];
  if (nums.length === 9) return [{ layout: "9", nums }];
  return [{ layout: "18", nums }];
}

export function scoreCandidate(sig: CardSignature, c: CatalogCandidate): Scored {
  const n = sig.holes || sig.pars?.length || sig.tees?.[0]?.yards.length || c.holes.length;
  const ev: string[] = [];
  const parBy = new Map(c.holes.filter((h) => !h.nine).map((h) => [Number(h.num), h.par ?? null]));
  const tees = (c.tees || []).filter((t) => Array.isArray(t.holes) && t.holes.length);
  const yBy = (t: any) => new Map<number, number | null>((t.holes || []).filter((h: any) => !h.nine).map((h: any) => [Number(h.num), Number(h.yards) > 0 ? Number(h.yards) : null]));
  let best: { lay: Layout; par: number | null; yard: number | null; matches: TeeMatch[] } | null = null;
  for (const lay of layoutsFor(c, n)) {
    // Par row agreement (fraction of holes where both sides know par and agree).
    let parScore: number | null = null;
    if (sig.pars && sig.pars.some((p) => p != null)) {
      let cmp = 0, eq = 0;
      lay.nums.forEach((num, i) => { const a = sig.pars![i], b = parBy.get(num); if (a != null && b != null) { cmp++; if (a === b) eq++; } });
      parScore = cmp >= 5 ? eq / cmp : null;
    }
    // Yardage rows: each scanned row vs each catalog tee (a hole "matches" within 3 yds).
    const matches: TeeMatch[] = [];
    for (const [si, st] of (sig.tees || []).entries()) {
      let bestT: TeeMatch | null = null;
      for (const t of tees) {
        const ym = yBy(t); let cmp = 0, hit = 0, abs = 0;
        lay.nums.forEach((num, i) => { const a = st.yards[i], b = ym.get(num); if (a != null && b != null) { cmp++; abs += Math.abs(a - b); if (Math.abs(a - b) <= 3) hit++; } });
        if (cmp < 5) continue;
        const m = { scanned: st.name || `Row ${si + 1}`, tee: t.name, holesMatched: hit, holesCompared: cmp, meanAbs: Math.round(abs / cmp) };
        if (!bestT || m.holesMatched / m.holesCompared > bestT.holesMatched / bestT.holesCompared || (m.holesMatched === bestT.holesMatched && m.meanAbs < bestT.meanAbs)) bestT = m;
      }
      if (bestT) matches.push(bestT);
    }
    const yard = matches.length ? Math.max(...matches.map((m) => m.holesMatched / m.holesCompared)) : null;
    const rank = (parScore ?? 0) + 2 * (yard ?? 0);
    if (!best || rank > (best.par ?? 0) + 2 * (best.yard ?? 0)) best = { lay, par: parScore, yard, matches };
  }
  const nameS = sig.name ? nameSimilarity(sig.name, c.name) : null;
  const whereS = whereSimilarity(sig.where, c.where);
  // Rating/slope: a printed rating+slope equal to a catalog tee's is near-unique corroboration.
  let rsHit: { tee: string; rating: number | null; slope: number | null } | null = null;
  for (const st of sig.tees || []) for (const t of tees) {
    if (st.rating != null && st.slope != null && t.rating != null && t.slope != null && Math.abs(st.rating - Number(t.rating)) <= 0.1 && st.slope === Number(t.slope)) rsHit = { tee: t.name, rating: Number(t.rating), slope: Number(t.slope) };
  }
  // Weighted evidence; missing evidence is excluded from the denominator (unknown ≠ mismatch).
  const parts: [number | null, number][] = [[nameS, 0.4], [whereS, 0.1], [best?.par ?? null, 0.2], [best?.yard ?? null, 0.3]];
  let wsum = 0, s = 0; for (const [v, w] of parts) if (v != null) { s += v * w; wsum += w; }
  let conf = wsum ? s / wsum : 0;
  // Only one kind of evidence is weak: cap it (a name alone is not proof; nor is a common par row).
  const kinds = parts.filter(([v]) => v != null).length;
  if (kinds === 1) conf = Math.min(conf, nameS === 1 ? 0.7 : 0.55);
  if (rsHit) conf = Math.min(1, conf + 0.08);
  if (best?.yard != null && best.yard >= 0.9 && (best.matches[0]?.holesCompared || 0) >= 9) conf = Math.max(conf, 0.85 * (nameS == null || nameS > 0 ? 1 : 0.8));
  if (nameS != null && nameS === 0 && (best?.yard ?? 0) < 0.9) conf *= 0.5;     // a different name needs yardage proof
  // WS-G (corpus finding): a multi-nine facility (nine-labelled holes) cannot be matched hole-by-hole here, so a
  // name + town match must not read as "confident" — the golfer chooses which nines they played.
  const multiNine = c.holes.some((h) => h.nine);
  if (multiNine) { conf = Math.min(conf, 0.75); ev.push("Multi-nine facility, choose the nines you played"); }
  if (nameS != null) ev.push(nameS === 1 ? "Name matches" : nameS >= 0.5 ? "Name is similar" : nameS > 0 ? "Name partly matches" : "Name differs");
  const tm = best?.matches.slice().sort((a, b) => b.holesMatched - a.holesMatched)[0] || null;
  // Tee recognition: a printed card normally lists EVERY tee, so a tee is only "recognised" when exactly one
  // scanned row matches a catalog tee (e.g. a single-row card or a cropped photo). Several matching rows tell
  // us the course, not which tee the golfer played — the golfer chooses.
  const full = [...new Set((best?.matches || []).filter((m) => m.holesMatched / m.holesCompared >= 0.75).map((m) => m.tee))];
  if (full.length > 1) ev.push(`Yardage rows match ${full.join(", ")}`);
  else if (tm) ev.push(`${tm.scanned} yardages match ${tm.tee} on ${tm.holesMatched}/${tm.holesCompared} holes`);
  const rsTees = new Set<string>(); for (const st of sig.tees || []) for (const t of tees) if (st.rating != null && st.slope != null && t.rating != null && t.slope != null && Math.abs(st.rating - Number(t.rating)) <= 0.1 && st.slope === Number(t.slope)) rsTees.add(t.name);
  if (rsHit) ev.push(rsTees.size > 1 ? `Ratings/slopes match ${[...rsTees].join(", ")}` : `Rating/slope ${rsHit.rating}/${rsHit.slope} matches ${rsHit.tee}`);
  if (whereS === 1) ev.push("Town matches");
  if (best?.par != null) ev.push(best.par === 1 ? "Par row matches" : `Par row ${Math.round(best.par * 100)}% matches`);
  // WS-G (corpus finding): a read that DROPPED rows of a multi-tee card looks like a one-row cart card. A tee is
  // recognised only when the card prints a single yardage row (teeRows when the reader reports it, else exactly
  // one row read) — never "the one row that happened to match among several".
  const singleRow = sig.teeRows != null ? sig.teeRows <= 1 : (sig.tees || []).length === 1;
  const teeT = !singleRow ? null : full.length === 1 ? tees.find((t) => t.name === full[0]) : !full.length && rsHit && rsTees.size === 1 ? tees.find((t) => t.name === rsHit!.tee) : null;
  if (!singleRow && full.length === 1 && (sig.tees || []).length > 1) ev.push("Several yardage rows printed, choose your tee");
  const layout = best?.lay.layout || (c.holes.length === 9 ? "9" : "18");
  const ratingValid = layout === "18" || layout === "9";   // an 18-hole rating never describes a carved-out nine
  return {
    id: c.id, name: c.name, where: c.where || "", confidence: Math.round(conf * 100) / 100, layout,
    tee: teeT?.name || null,
    rating: ratingValid && teeT?.rating != null ? Number(teeT.rating) : null,
    slope: ratingValid && teeT?.slope != null ? Number(teeT.slope) : null,
    teeMatches: best?.matches || [], evidence: ev,
  };
}

export function rankCandidates(sig: CardSignature, cands: CatalogCandidate[]): Scored[] {
  return cands.map((c) => scoreCandidate(sig, c)).filter((s) => s.confidence > 0.05).sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name));
}

// Confident only with a clear margin; otherwise the golfer chooses among plausible courses.
export function decide(ranked: Scored[]): Decision {
  const top = ranked[0] || null;
  const plausible = ranked.filter((s) => s.confidence >= 0.45).slice(0, 4);
  if (!top || top.confidence < 0.45) return { status: "none", top: null, candidates: [] };
  const second = ranked[1];
  if (top.confidence >= 0.8 && (!second || top.confidence - second.confidence >= 0.15)) return { status: "confident", top, candidates: plausible };
  return { status: "ambiguous", top, candidates: plausible };
}

// Recognise which catalog tee a scanned yardage row belongs to (used after the golfer has picked a course).
export function recognizeTee(row: (number | null)[], tees: CatalogCandidate["tees"], nums: number[]): string | null {
  let best: { name: string; r: number } | null = null;
  for (const t of tees || []) {
    const ym = new Map((t.holes || []).filter((h) => !h.nine).map((h) => [Number(h.num), Number(h.yards)]));
    let cmp = 0, hit = 0;
    nums.forEach((num, i) => { const a = row[i], b = ym.get(num); if (a != null && b) { cmp++; if (Math.abs(a - b) <= 3) hit++; } });
    if (cmp >= 5 && hit / cmp >= 0.75 && (!best || hit / cmp > best.r)) best = { name: t.name, r: hit / cmp };
  }
  return best?.name || null;
}

// Search tokens for catalog candidate retrieval (distinctive name tokens, then town tokens).
export function candidateTokens(sig: CardSignature): string[] {
  const t = [...nameTokens(sig.name), ...nameTokens(sig.where)].filter((x) => x.length >= 3);
  return [...new Set(t)].slice(0, 6);
}
