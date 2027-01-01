// PAR9 — scorecard-first course data: ONE trust model for par, stroke index, per-tee yardage and layout.
//
// The SCORECARD is authoritative for hole number, par, per-tee yardage, stroke index, rating/slope, total par and
// layout. Map geometry is authoritative ONLY for tee/green/fairway/hazard positions, GPS distances and orientation.
// Nothing in this module (or anywhere it is used) ever writes a par, stroke index or card yardage from geometry, and
// distance alone never decides par: a par/distance conflict is reported for an admin to resolve, it is not "fixed".
//
// Pure (no DOM, no network, no storage). Used by:
//   * worker/CourseCatalog.ts   upsert precedence (never overwrite verified / higher-confidence data) + stored audit
//   * worker/index.ts           admin catalog audit + review queue (whole catalog), Cup snapshot gate
//   * src/components/CoursePicker.tsx  competition picks are blocked on par-integrity errors
//   * worker/courseRecon.ts     audited reconciliation of competitions played on bad course data
//
// Builds on courseQA.validateCard (structure: composition, numbering, SI permutation, tee totals/order/scaling) and
// adds what that check could not see — the PAR9 root cause: validateCard only warned on a par 5 shorter than 165
// yds (and the snapshot gate rejects errors only), so a "par 5, 170 yds" card passed every competition gate.

import { validateCard, type CardInput, type CardHole, type CardTee, type QAIssue, type Severity } from "./courseQA";

export type Provenance = "admin" | "official" | "golfcore" | "provider" | "scan-user" | "round" | "unknown";
export type TrustStatus = "verified" | "consistent" | "review" | "invalid";
export type HoleParStatus = "verified" | "ok" | "suspect" | "unknown";

// Base confidence by where a card came from. "admin" = a person checked it against the published card in course QA.
export const PROVENANCE_CONFIDENCE: Record<Provenance, number> = {
  admin: 0.95, official: 0.9, golfcore: 0.8, provider: 0.7, "scan-user": 0.5, round: 0.45, unknown: 0.5,
};
export function provenanceOf(src: unknown): Provenance {
  const s = String(src || "").toLowerCase();
  return (["admin", "official", "golfcore", "provider", "scan-user", "round"] as Provenance[]).find((p) => p === s) || "unknown";
}

// Par / distance plausibility, judged on the LONGEST tee listed for the hole (the championship card). Forward and
// family tees legitimately play a par 5 at 180 yds (e.g. Legends "Teal" tees), so they are never used to judge par.
// Thresholds per the owner directive: a par 5 under ~250 yds or a par 3 over ~280 yds is a data error, not golf.
export const PAR_DIST = {
  par3MaxErr: 280,      // par 3 longer than this at the back tee: error
  par4MinErr: 180,      // par 4 shorter than this at the back tee: error ("looks like a par 3")
  par4MinWarn: 220,
  par4MaxWarn: 560,     // par 4 longer than this at the back tee: warn ("looks like a par 5")
  par5MinErr: 250,      // par 5 shorter than this at the back tee: error
  par5MinWarn: 330,
};
// A single tee row (e.g. a competition snapshot that kept only the chosen tee) is judged only when it is clearly
// not a forward/family tee: 18 holes >= 4,800 yds (9 holes >= 2,400).
const FULL_TEE_18 = 4800;

export type ParDistVerdict = { severity: Severity | null; msg: string; likelyPar: number | null };
export function parDistance(par: number | null | undefined, yards: number | null | undefined): ParDistVerdict {
  const p = Number(par), y = Number(yards);
  if (!Number.isInteger(p) || !(y > 0)) return { severity: null, msg: "", likelyPar: null };
  const likely = y <= 250 ? 3 : y <= 470 ? 4 : 5;
  if (p === 3 && y > PAR_DIST.par3MaxErr) return { severity: "error", msg: `par 3 at ${y} yds — plays like a par ${likely}`, likelyPar: likely };
  if (p === 4 && y < PAR_DIST.par4MinErr) return { severity: "error", msg: `par 4 at ${y} yds — plays like a par 3`, likelyPar: 3 };
  if (p === 5 && y < PAR_DIST.par5MinErr) return { severity: "error", msg: `par 5 at ${y} yds — plays like a par ${likely}`, likelyPar: likely };
  if (p === 4 && y < PAR_DIST.par4MinWarn) return { severity: "warn", msg: `par 4 at only ${y} yds`, likelyPar: null };
  if (p === 4 && y > PAR_DIST.par4MaxWarn) return { severity: "warn", msg: `par 4 at ${y} yds — unusually long`, likelyPar: null };
  if (p === 5 && y < PAR_DIST.par5MinWarn) return { severity: "warn", msg: `par 5 at only ${y} yds`, likelyPar: null };
  return { severity: null, msg: "", likelyPar: null };
}

const hk = (h: { num: any; nine?: any }) => `${h.nine || ""}#${Number(h.num)}`;
const yardsOf = (v: any): number | null => (Number(v) > 0 ? Number(v) : null);
// OCR digit confusions seen on printed/handwritten par rows (p3b corpus): 3<->5, 3<->8, 5<->6, 4<->9.
const OCR_ALT: Record<number, number[]> = { 3: [5], 5: [3, 6], 6: [5] };

export type TrustIssue = QAIssue & { suggestion?: string };
export type HoleTrust = { num: number; nine: string | null; par: number | null; refYards: number | null; refTee: string | null; status: HoleParStatus; reasons: string[] };
export type CardTrust = {
  status: TrustStatus;
  confidence: number;            // 0..1
  provenance: Provenance;
  verified: boolean;
  parTotal: number | null;
  holes: HoleTrust[];
  issues: TrustIssue[];          // structural (validateCard) + par integrity + cross-source conflicts
  parErrors: number;             // holes whose par is in doubt
  summary: string;
};

export type TrustInput = CardInput & {
  tees?: (CardTee & { holes?: (CardHole & { par?: number | null })[] })[] | null;
  printed?: { out?: number | null; in?: number | null; total?: number | null } | null; // printed par totals (scan)
};
export type TrustOpts = {
  provenance?: unknown;
  verified?: boolean;
  candidates?: { holes?: CardHole[]; tees?: CardTee[] | null; provenance?: { source?: string } }[] | null; // other cards for this course
  mapHoles?: { ref?: number | null; par?: number | null }[] | null;  // OSM par tags: EVIDENCE only, never authoritative
  corrections?: { at?: number; changes?: { hole?: number; nine?: string | null; field?: string; to?: unknown }[] }[] | null; // the administrator's change log of this card
  singleTee?: boolean;           // the card carries only one tee row in `holes.yards` (snapshot)
};

// Reference (longest) yardage per hole across every tee row + the top-level holes.
export function referenceYards(card: TrustInput): Map<string, { yards: number; tee: string }> {
  const m = new Map<string, { yards: number; tee: string }>();
  const consider = (k: string, y: number | null, tee: string) => { if (y == null) return; const cur = m.get(k); if (!cur || y > cur.yards) m.set(k, { yards: y, tee }); };
  for (const t of card.tees || []) for (const h of t.holes || []) consider(hk(h), yardsOf(h.yards), t.name);
  for (const h of card.holes || []) consider(hk(h), yardsOf(h.yards), "card");
  return m;
}

export function assessCard(card: TrustInput, opts: TrustOpts = {}): CardTrust {
  const base = validateCard(card);
  const issues: TrustIssue[] = base.issues.map((i) => ({ ...i }));
  const add = (severity: Severity, code: string, msg: string, extra: Partial<TrustIssue> = {}) => issues.push({ code, severity, msg, ...extra });
  const holes = (card.holes || []).filter((h) => h && Number.isFinite(Number(h.num)));
  const tees = (card.tees || []).filter((t) => t && Array.isArray(t.holes) && t.holes.length);
  const prov = provenanceOf(opts.provenance);
  const verified = !!opts.verified;
  const ref = referenceYards(card);
  const suspect = new Map<string, string[]>();
  const mark = (k: string, why: string) => { const a = suspect.get(k) || []; a.push(why); suspect.set(k, a); };

  // 1. Placeholder pars: a provider that lacks par is mapped to 4 (index.ts courseToHoles `|| 4`), so a card where
  //    EVERY hole par 4 is a placeholder, not a scorecard (real 9s/18s have par 3s and 5s). A card with a single
  //    par 3 or 5 is left to the par-vs-distance checks (fixtures and hand-entered cards do this legitimately).
  const pars = holes.map((h) => (Number.isInteger(h.par) ? Number(h.par) : null));
  const known = pars.filter((p): p is number => p != null);
  if (known.length >= 9 && known.every((p) => p === 4)) {
    add("error", "par-placeholder", `${known.filter((p) => p === 4).length} of ${known.length} holes are par 4 — the par row looks like a placeholder, not the published card.`);
    holes.forEach((h) => mark(hk(h), "placeholder par row"));
  }

  // 2. Par vs distance on the reference (longest) tee. A single-row snapshot is judged only when it is a full tee.
  const fullTee = (() => {
    if (!opts.singleTee) return true;
    const tot = holes.reduce((s, h) => s + (yardsOf(h.yards) || 0), 0);
    return holes.length >= 18 ? tot >= FULL_TEE_18 : holes.length === 9 ? tot >= FULL_TEE_18 / 2 : false;
  })();
  const flagged: { h: CardHole; v: ParDistVerdict; y: number }[] = [];
  for (const h of holes) {
    const r = ref.get(hk(h));
    if (!r || !fullTee) continue;
    const v = parDistance(h.par, r.yards);
    if (!v.severity) continue;
    const label = `Hole ${h.num}${h.nine ? ` (${h.nine})` : ""}`;
    const ocr = (OCR_ALT[Number(h.par)] || []).find((alt) => alt === v.likelyPar && !parDistance(alt, r.yards).severity);
    add(v.severity, "par-distance", `${label}: ${v.msg} (${r.tee === "card" ? "card" : r.tee + " tee"}).`, {
      hole: Number(h.num), ...(h.nine ? { nine: h.nine } : {}),
      ...(ocr != null && v.severity === "error" ? { suggestion: `possible misread: par ${ocr} fits ${r.yards} yds` } : {}),
    });
    if (v.severity === "error") { mark(hk(h), v.msg); flagged.push({ h, v, y: r.yards }); }
  }

  // 3. Adjacent swap: two neighbouring holes that are inconsistent but consistent when their yardages are swapped,
  //    on the reference card or on any full-length tee row -> the yardage (or par) columns were shifted/transposed
  //    (Wanaki 2/3 and 5/6, Sweetgrass 14/15 in the production catalog).
  const sorted = [...holes].sort((a, b) => String(a.nine || "").localeCompare(String(b.nine || "")) || Number(a.num) - Number(b.num));
  const rows: Map<string, number | null>[] = [new Map([...ref].map(([k, v]) => [k, v.yards]))];
  for (const t of tees) { const ys = (t.holes || []).map((h) => yardsOf(h.yards) || 0); if (ys.reduce((s, y) => s + y, 0) >= (ys.length >= 18 ? FULL_TEE_18 : FULL_TEE_18 / 2)) rows.push(new Map((t.holes || []).map((h) => [hk(h), yardsOf(h.yards)] as [string, number | null]))); }
  if (fullTee) for (let i = 0; i + 1 < sorted.length; i++) {
    const a = sorted[i], b = sorted[i + 1];
    if ((a.nine || "") !== (b.nine || "")) continue;
    const hit = rows.some((row) => {
      const ra = row.get(hk(a)), rb = row.get(hk(b));
      if (!ra || !rb) return false;
      const before = parDistance(a.par, ra).severity === "error" || parDistance(b.par, rb).severity === "error";
      return before && !parDistance(a.par, rb).severity && !parDistance(b.par, ra).severity;
    });
    if (hit) { mark(hk(a), `transposed with hole ${b.num}`); mark(hk(b), `transposed with hole ${a.num}`); }
    if (hit) add("error", "par-swap", `Holes ${a.num} and ${b.num}${a.nine ? ` (${a.nine})` : ""}: the par row and the yardage rows disagree; they fit if the two holes are transposed — a column shift in the source card.`, { hole: Number(a.num), ...(a.nine ? { nine: a.nine as string } : {}) });
  }

  // 4. Full-length tee rows that order the holes differently (a row read or banked in the wrong column order): count
  //    hole pairs strongly inverted between two rows (each >25% apart). Family/forward tees (<4,800 yds) are skipped.
  const tRows = tees.filter((t) => (t.holes || []).reduce((s, h) => s + (yardsOf(h.yards) || 0), 0) >= ((t.holes || []).length >= 18 ? FULL_TEE_18 : FULL_TEE_18 / 2)).map((t) => ({ name: t.name, y: new Map((t.holes || []).map((h) => [hk(h), yardsOf(h.yards)] as [string, number | null])) }));
  const keys = holes.map(hk);
  const inv = (A: Map<string, number | null>, B: Map<string, number | null>) => {
    let n = 0; const hit = new Set<string>();
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a1 = A.get(keys[i]), a2 = A.get(keys[j]), b1 = B.get(keys[i]), b2 = B.get(keys[j]);
      if (!a1 || !a2 || !b1 || !b2) continue;
      const da = (a1 - a2) / Math.max(a1, a2), db = (b1 - b2) / Math.max(b1, b2);
      if ((da > 0.25 && db < -0.25) || (da < -0.25 && db > 0.25)) { n++; hit.add(keys[i]); hit.add(keys[j]); }
    }
    return { n, hit };
  };
  if (tRows.length >= 2) {
    // The row that agrees with the most other rows is the anchor; rows that strongly disagree with it are flagged.
    const score = tRows.map((r, i) => tRows.reduce((s, q, j) => (i === j ? s : s + inv(r.y, q.y).n), 0));
    const anchor = score.indexOf(Math.min(...score));
    tRows.forEach((r, i) => {
      if (i === anchor) return;
      const x = inv(tRows[anchor].y, r.y);
      if (x.n >= 2) add("warn", "tee-row-order", `${r.name} tee orders the holes differently from ${tRows[anchor].name} (${x.n} strongly inverted hole pairs) — the row was likely read or stored out of column order.`, { tee: r.name });
    });
  }

  // 5. Tee-specific pars (e.g. a forward tee playing a par 5 as a par 4): legitimate, but the competition must use the
  //    chosen tee's par. Reported as info so admins see which tees differ.
  const parOf = new Map(holes.map((h) => [hk(h), Number.isInteger(h.par) ? Number(h.par) : null]));
  for (const t of tees) {
    const diff = (t.holes || []).filter((h: any) => Number.isInteger(h.par) && parOf.get(hk(h)) != null && Number(h.par) !== parOf.get(hk(h)));
    if (diff.length) add("info", "tee-par", `${t.name} tee has its own par on hole${diff.length > 1 ? "s" : ""} ${diff.slice(0, 6).map((h) => h.num).join(", ")}.`, { tee: t.name });
  }

  // 6. Printed totals (from a scanned card) must equal the par row sums.
  const sumPar = (hs: CardHole[]) => (hs.every((h) => Number.isInteger(h.par)) ? hs.reduce((s, h) => s + Number(h.par), 0) : null);
  if (card.printed && holes.length === 18) {
    const out = sumPar(holes.filter((h) => Number(h.num) <= 9)), inn = sumPar(holes.filter((h) => Number(h.num) > 9));
    const chk = (label: string, printed: any, got: number | null) => { if (Number.isInteger(printed) && got != null && printed !== got) add("error", "par-printed-total", `${label} par printed ${printed} but the hole pars add up to ${got} — a par was misread.`); };
    chk("Out", card.printed.out, out); chk("In", card.printed.in, inn); chk("Total", card.printed.total, out != null && inn != null ? out + inn : null);
  }

  // P13 — what an administrator set by hand, or a hole on a card a person verified, is settled: another copy of the
  //    card or a map tag that says otherwise is still listed, but it no longer puts that par in doubt. (The usual other
  //    copy is an old round or Ryder Cup played on the WRONG card, which kept accusing the corrected one.) And a copy
  //    whose own par cannot be right for the hole's length is no evidence against a par that can.
  const settled = new Set<string>(); { const last = new Map<string, unknown>(); for (const e of [...(opts.corrections || [])].sort((a, b) => Number(a?.at || 0) - Number(b?.at || 0))) for (const x of e?.changes || []) if (x?.field === "par" && x.hole != null) last.set(hk({ num: x.hole, nine: x.nine }), x.to);
    for (const h of holes) if (Number.isInteger(h.par) && (verified || Number(last.get(hk(h))) === Number(h.par))) settled.add(hk(h)); }
  const possible = (h: CardHole, par: number): boolean => { const r = ref.get(hk(h)); return !r || !fullTee || parDistance(par, r.yards).severity !== "error" || parDistance(h.par, r.yards).severity === "error"; };

  // 7. Conflicting scorecards: another card for the same course (candidate, provider, scan) disagrees on par.
  for (const c of opts.candidates || []) {
    const cp = new Map((c.holes || []).map((h) => [hk(h), Number.isInteger(h.par) ? Number(h.par) : null]));
    const d = holes.filter((h) => cp.get(hk(h)) != null && Number.isInteger(h.par) && cp.get(hk(h)) !== Number(h.par));
    const open = d.filter((h) => !settled.has(hk(h)) && possible(h, cp.get(hk(h)) as number));
    if (d.length) add(open.length ? "warn" : "info", "source-conflict", `A ${c.provenance?.source || "submitted"} card disagrees on par for hole${d.length > 1 ? "s" : ""} ${d.slice(0, 6).map((h) => h.num).join(", ")}.`);
    open.forEach((h) => mark(hk(h), `another card says par ${cp.get(hk(h))}`));
  }

  // 8. Map par tags (OSM `par=`) are evidence, never authority: a disagreement queues the hole for admin review.
  if (opts.mapHoles && !holes.some((h) => h.nine)) {
    const mp = new Map(opts.mapHoles.filter((h) => Number.isInteger(h?.ref) && Number.isInteger(h?.par)).map((h) => [Number(h.ref), Number(h.par)]));
    const d = holes.filter((h) => mp.has(Number(h.num)) && Number.isInteger(h.par) && mp.get(Number(h.num)) !== Number(h.par));
    if (d.length) add(d.every((h) => settled.has(hk(h))) ? "info" : "warn", "map-par-conflict", `The course map tags hole${d.length > 1 ? "s" : ""} ${d.map((h) => `${h.num} as par ${mp.get(Number(h.num))}`).slice(0, 4).join(", ")}; the card says otherwise. The card stays authoritative until an admin checks the published scorecard.`);
    d.filter((h) => !settled.has(hk(h))).forEach((h) => mark(hk(h), `map tags par ${mp.get(Number(h.num))}`));
  }

  // Per-hole verdicts.
  const holeOut: HoleTrust[] = holes.map((h) => {
    const r = ref.get(hk(h));
    const par = Number.isInteger(h.par) ? Number(h.par) : null;
    const why = suspect.get(hk(h)) || [];
    const status: HoleParStatus = par == null ? "unknown" : why.length ? "suspect" : verified ? "verified" : "ok";
    return { num: Number(h.num), nine: (h.nine as string) || null, par, refYards: r ? r.yards : null, refTee: r ? r.tee : null, status, reasons: why };
  });
  const parErrors = holeOut.filter((h) => h.status === "suspect" || h.status === "unknown").length;
  const errors = issues.filter((i) => i.severity === "error").length;
  const warns = issues.filter((i) => i.severity === "warn").length;
  let confidence = PROVENANCE_CONFIDENCE[prov] - 0.15 * errors - 0.03 * Math.min(warns, 5);
  if (verified) confidence = Math.max(confidence, 0.95);
  confidence = Math.round(Math.max(0.05, Math.min(0.99, confidence)) * 100) / 100;
  const status: TrustStatus = !holes.length || issues.some((i) => i.severity === "error" && STRUCTURAL.has(i.code)) ? "invalid"
    : verified && !parErrors ? "verified" : errors || parErrors ? "review" : "consistent";
  const summary = status === "verified" ? "Verified against the published scorecard."
    : status === "consistent" ? "No inconsistencies found; not yet verified by a person."
    : status === "invalid" ? `Card is structurally invalid: ${issues.find((i) => i.severity === "error")?.msg || "no holes"}`
    : `${parErrors} hole${parErrors === 1 ? " needs" : "s need"} review: ${issues.filter((i) => i.severity === "error")[0]?.msg || issues.find((i) => i.severity === "warn")?.msg || ""}`;
  return { status, confidence, provenance: prov, verified, parTotal: base.parTotal, holes: holeOut, issues, parErrors, summary };
}
const STRUCTURAL = new Set(["no-holes", "nine-size", "dup-hole", "hole-numbering", "par-range", "par-missing", "si-permutation", "si-invalid"]);

// ---- Precedence ------------------------------------------------------------------------------------------------
// Should an incoming card replace the stored one? Never over a verified card; never with lower-confidence data; never
// with a card that has more par problems; and geometry (map) is not a scorecard source at all.
export type Precedence = { replace: boolean; reason: string };
export function cardPrecedence(existing: { trust: CardTrust } | null, incoming: { trust: CardTrust; source?: unknown }): Precedence {
  const src = String(incoming.source || "").toLowerCase();
  if (src === "osm" || src === "map" || src === "geometry" || src === "crowd") return { replace: false, reason: "geometry never writes scorecard data" };
  if (!existing) return incoming.trust.status === "invalid" ? { replace: false, reason: "incoming card is structurally invalid" } : { replace: true, reason: "new course" };
  const e = existing.trust, i = incoming.trust;
  if (e.verified) return { replace: false, reason: "stored card is verified" };
  if (i.status === "invalid") return { replace: false, reason: "incoming card is structurally invalid" };
  if (i.parErrors > e.parErrors) return { replace: false, reason: `incoming card has more holes in doubt (${i.parErrors} vs ${e.parErrors})` };
  if (i.confidence + 1e-9 < e.confidence) return { replace: false, reason: `incoming confidence ${i.confidence} < stored ${e.confidence}` };
  return { replace: true, reason: "incoming card is at least as trustworthy" };
}

// ---- Competitions ----------------------------------------------------------------------------------------------
// A competition snapshot keeps only the chosen tee. Its par is usable for OFFICIAL results only when every hole is
// "ok"/"verified". Gross scores are always recordable; par-dependent outputs (score to par, Stableford, quota, par/
// bogey, par-based stats) and SI-dependent net results are flagged when the data is in doubt.
export type ParGate = { parOk: boolean; siOk: boolean; suspectHoles: number[]; reasons: string[] };
export function competitionParGate(snapHoles: { num: number; par?: number | null; si?: number | null; yards?: number | null }[], opts: { fullCard?: TrustInput | null } = {}): ParGate {
  const holes = (snapHoles || []).map((h) => ({ num: Number(h.num), par: h.par ?? null, si: h.si ?? null, yards: h.yards ?? null }));
  const t = opts.fullCard ? assessCard(opts.fullCard) : assessCard({ holes, tees: [] }, { singleTee: true });
  const nums = new Set(holes.map((h) => h.num));
  const suspectHoles = t.holes.filter((h) => nums.has(h.num) && (h.status === "suspect" || h.status === "unknown")).map((h) => h.num);
  const siBad = t.issues.some((i) => i.code === "si-permutation" || i.code === "si-invalid") || holes.some((h) => !Number.isInteger(h.si));
  return { parOk: suspectHoles.length === 0, siOk: !siBad, suspectHoles, reasons: t.issues.filter((i) => i.severity === "error").map((i) => i.msg) };
}
// What a scoring output may claim given the gate. "flag" = show, labelled unofficial; "block" = do not publish as
// official. Gross stroke play and gross match play never depend on par or SI.
export function officialUse(kind: "gross" | "gross-match" | "net-match" | "net" | "stableford" | "to-par" | "par-stats", g: ParGate): "ok" | "flag" | "block" {
  if (kind === "gross" || kind === "gross-match") return "ok";
  if (kind === "net-match") return g.siOk ? "ok" : "block";
  if (kind === "net") return g.siOk ? (g.parOk ? "ok" : "flag") : "block";
  if (kind === "stableford") return g.parOk && g.siOk ? "ok" : "block";
  return g.parOk ? "ok" : "flag";
}

// Fairway tracking is offered only on a par 4+ hole whose par is not in doubt (a confirmed par 3 never offers it).
export function fairwayApplies(par: number | null | undefined, status: HoleParStatus = "ok"): boolean {
  return Number.isInteger(par) && Number(par) >= 4 && status !== "suspect";
}

// Mapped-vs-card yardage discrepancy -> an admin-facing quality alert (never a par change, never a golfer prompt).
export type YardageAlert = { num: number; cardYds: number; mapYds: number; delta: number; level: "info" | "alert" };
export function yardageAlerts(card: { num: number; yards?: number | null }[], mapHoles: { ref?: number | null; teeToGreenYds?: number | null }[]): YardageAlert[] {
  const m = new Map((mapHoles || []).filter((h) => Number.isInteger(h?.ref)).map((h) => [Number(h.ref), Number(h.teeToGreenYds) || 0]));
  const out: YardageAlert[] = [];
  for (const h of card || []) {
    const c = yardsOf(h.yards), g = m.get(Number(h.num));
    if (!c || !g) continue;
    const d = g - c;
    // The map line conventionally starts at the back tee and is straight (shorter than a dogleg's playing length).
    const tol = Math.max(15, c * 0.08);
    if (Math.abs(d) > tol) out.push({ num: Number(h.num), cardYds: c, mapYds: g, delta: d, level: Math.abs(d) > Math.max(40, c * 0.15) ? "alert" : "info" });
  }
  return out;
}
