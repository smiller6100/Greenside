// B5 — completed-scorecard import: the deterministic core (pure, unit-tested). The actual handwriting
// recognition runs on the existing Cloudflare Workers AI vision model server-side (reusing /api/courses/scan
// infrastructure — no new paid service); THIS file never recognizes anything. It normalizes a scan result,
// flags uncertain values for the golfer to review, recomputes totals INDEPENDENTLY (never trusting the
// model's arithmetic), detects duplicates against existing rounds, and builds a History-eligible round from
// the REVIEWED values. Nothing here fabricates a score — an unreadable cell stays blank for the golfer.

export type ScanPlayer = { name: string; scores: (number | null)[] }; // scores[i] = hole i+1, null = unreadable
export type ScanResult = { course?: string | null; holes?: number; players: ScanPlayer[] };

export type ReviewCell = { hole: number; value: number | null; uncertain: boolean };
export type ReviewPlayer = { name: string; cells: ReviewCell[] };
export type ReviewModel = { course: string; holes: number; players: ReviewPlayer[]; anyUncertain: boolean };

// A plausible single-hole score. Anything outside this (or 0/blank) is "uncertain" and surfaced for review —
// never silently accepted or invented.
const plausible = (v: number | null | undefined) => v != null && Number.isInteger(v) && v >= 1 && v <= 20;

// Turn a raw scan result into an editable review model, flagging every unreadable/implausible cell.
export function normalizeScan(raw: ScanResult, opts?: { holes?: number }): ReviewModel {
  const holes = opts?.holes || raw.holes || 18;
  const players: ReviewPlayer[] = (raw.players || []).filter((p) => p && (p.name || (p.scores || []).length)).map((p, pi) => {
    const cells: ReviewCell[] = [];
    for (let h = 0; h < holes; h++) {
      const v = (p.scores || [])[h];
      const num = v == null ? null : Number(v);
      const ok = plausible(num);
      cells.push({ hole: h + 1, value: ok ? (num as number) : null, uncertain: !ok });
    }
    return { name: String(p.name || `Player ${pi + 1}`).trim() || `Player ${pi + 1}`, cells };
  });
  const anyUncertain = players.some((p) => p.cells.some((c) => c.uncertain));
  return { course: String(raw.course || "").trim(), holes, players, anyUncertain };
}

// Independent recomputation — NEVER trust a total printed on the card or returned by the model. Sums only the
// entered (non-null) holes and reports how many holes are still blank.
export function recomputeTotal(cells: ReviewCell[]): { total: number; played: number; blanks: number[] } {
  let total = 0, played = 0; const blanks: number[] = [];
  for (const c of cells) { if (c.value != null) { total += c.value; played++; } else blanks.push(c.hole); }
  return { total, played, blanks };
}

// An import is ready to save only when a player has a name and at least one entered score, and no cell is
// still flagged uncertain (the golfer must resolve or blank each one).
export function readyToImport(review: ReviewModel): { ready: boolean; reason: string } {
  if (!review.players.length) return { ready: false, reason: "No players found — add at least one." };
  if (review.players.some((p) => p.cells.some((c) => c.uncertain))) return { ready: false, reason: "Resolve the highlighted uncertain scores first." };
  if (!review.players.some((p) => p.cells.some((c) => c.value != null))) return { ready: false, reason: "Enter at least one score." };
  return { ready: true, reason: "" };
}

// Duplicate detection against the golfer's existing rounds (gs:rounds / History). A candidate is a likely
// duplicate of an existing round when the course matches (loosely), the date is the same day, and the
// viewer's hole-by-hole scores substantially overlap. Returns the matching round's code, or null.
const dayKey = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const looseName = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export function findDuplicate(cand: { course: string; whenTs: number; meName: string; scores: (number | null)[] }, rounds: any[]): string | null {
  const cn = looseName(cand.course), ck = dayKey(cand.whenTs);
  for (const r of rounds || []) {
    if (!r) continue;
    const rn = looseName(r.courseName || r.name || "");
    const rk = dayKey(r.endedAt || r.savedAt || 0);
    if (ck !== rk) continue;
    if (cn && rn && cn !== rn && !cn.includes(rn) && !rn.includes(cn)) continue;
    // Compare the viewer's scores where both have them.
    const meId = Object.keys(r.scores || {}).find((id) => (r.players || []).find((p: any) => p.id === id && looseName(p.name) === looseName(cand.meName))) || (r.players || [])[0]?.id;
    const rs = (r.scores || {})[meId] || {};
    let same = 0, compared = 0;
    for (let h = 0; h < cand.scores.length; h++) { const cv = cand.scores[h], rv = rs[h + 1]; if (cv != null && rv != null) { compared++; if (cv === rv) same++; } }
    if (compared >= 3 && same / compared >= 0.8) return r.code;
    if (!cn && !rn && compared === 0) return r.code; // same day, no names/scores to tell apart → treat as dup
  }
  return null;
}

// Build a History-eligible round snapshot from the REVIEWED values. source:"import" so History/Stats/handicap
// treat it under the normal eligibility rules; env:"prod"; a stable synthetic code so re-importing updates
// rather than duplicates. Players get deterministic ids. Only entered holes are written (blanks stay absent).
export function buildImportedRound(review: ReviewModel, opts: { whenTs: number; meIndex?: number | null; meName?: string; code?: string; acct?: string | null; coursePars?: (number | null)[] | null; courseSI?: (number | null)[] | null; courseId?: string | null; teeName?: string | null; layout?: string | null; env?: string }): any {
  // Stable unique import id (random), NOT a deterministic course/date/name hash — that collides for two
  // legitimate same-day rounds. The caller passes an existing id via opts.code only for an explicit "update".
  const code = opts.code || ("imp_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4));
  const players = review.players.map((p, i) => ({ id: `ip${i + 1}`, name: p.name }));
  const scores: Record<string, Record<number, number>> = {};
  review.players.forEach((p, i) => { const id = `ip${i + 1}`; scores[id] = {}; for (const c of p.cells) if (c.value != null) scores[id][c.hole] = c.value; });
  // Identity by the EXPLICIT selected row INDEX (stable), never by matching a name (which breaks on blank or
  // duplicate names). The selected row must have at least one real score to own the round.
  let me: string | null = null;
  if (opts.meIndex != null && opts.meIndex >= 0 && opts.meIndex < players.length) {
    const id = `ip${opts.meIndex + 1}`;
    if (Object.keys(scores[id] || {}).length > 0) me = id;
  } else if (opts.meName) {
    const meName = looseName(opts.meName);
    me = players.find((p) => looseName(p.name) === meName)?.id || null;
  }
  // Par is UNKNOWN from a score-only scan — never fabricate it. Holes carry the number only (par null), so
  // the round shows in History as gross but is excluded from to-par/handicap until a real course is attached
  // (hasUsablePar gates that). opts.coursePars, when the golfer picks/confirms a real course, supplies par.
  const pars = opts.coursePars && opts.coursePars.length >= review.holes ? opts.coursePars : null;
  const si = opts.courseSI && opts.courseSI.length >= review.holes ? opts.courseSI : null;
  const course = Array.from({ length: review.holes }, (_, i) => ({ num: i + 1, par: pars ? (pars[i] ?? null) : null, si: si ? (si[i] ?? null) : null }));
  return {
    code, savedAt: Date.now(), endedAt: opts.whenTs, me,
    name: review.course || "Imported round", courseName: review.course || "",
    // Stable catalog association (when a real course was selected) so the round is tied to the course, its
    // play date is authoritative, and later corrections can target the same course version. Null stays null.
    courseId: opts.courseId || undefined, teeName: opts.teeName || undefined, courseLayout: opts.layout || undefined,
    playedAt: opts.whenTs,
    course, players, scores, stats: {},
    formats: { gross: true }, handicapMode: "gross",
    source: "import", outing: false, teamMode: "individual", env: opts.env || "prod", eventId: "-", acct: opts.acct || undefined,
    imported: true, parKnown: !!pars,
  };
}

// A blank structure for MANUAL historical entry (no photo) — the same review model the scan produces, so the
// review UI is shared. Every cell starts blank and NOT uncertain (nothing was misread; it's simply empty).
export function manualRoundTemplate(holes: number, playerNames: string[]): ReviewModel {
  const names = playerNames.length ? playerNames : ["You"];
  return {
    course: "", holes,
    players: names.map((n) => ({ name: n, cells: Array.from({ length: holes }, (_, i) => ({ hole: i + 1, value: null, uncertain: false })) })),
    anyUncertain: false,
  };
}
