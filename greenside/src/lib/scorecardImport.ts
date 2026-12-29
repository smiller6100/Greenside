// B5 — completed-scorecard import: the deterministic core (pure, unit-tested). The actual handwriting
// recognition runs on the existing Cloudflare Workers AI vision model server-side (reusing /api/courses/scan
// infrastructure — no new paid service); THIS file never recognizes anything. It normalizes a scan result,
// flags uncertain values for the golfer to review, recomputes totals INDEPENDENTLY (never trusting the
// model's arithmetic), detects duplicates against existing rounds, and builds a History-eligible round from
// the REVIEWED values. Nothing here fabricates a score — an unreadable cell stays blank for the golfer.

import { sanitizePrinted, type CardSignature } from "./courseIdentify";

// Reading a photo is a trial feature: it has been checked with made-up pictures and a stand-in for the reader only.
export const PHOTO_TRIAL = "Reading a photo is experimental and can get numbers wrong. Check every number against the card, or enter it by hand.";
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
// Returns the code of a VERIFIED duplicate — a round of the same golfer, same local day, same course identity
// and layout, whose overlapping hole scores actually agree. Zero overlapping scores is NOT sufficient evidence
// of duplication (it is at most a possible match), so this never flags on identity alone.
export function findDuplicate(cand: { courseId?: string | null; course: string; layout?: string | null; whenTs: number; meName: string; acct?: string | null; holeNums?: number[]; scores: (number | null)[] }, rounds: any[]): string | null {
  const cn = looseName(cand.course), ck = dayKey(cand.whenTs);
  // Candidate scores compared by their REAL hole numbers (a back nine is 10..18, never 1..9).
  const cNums = cand.holeNums && cand.holeNums.length === cand.scores.length ? cand.holeNums : cand.scores.map((_, i) => i + 1);
  for (const r of rounds || []) {
    if (!r) continue;
    // Consistent LOCAL played-date for the day comparison (playedAt is authoritative when present).
    const rk = dayKey(r.playedAt || r.endedAt || r.savedAt || 0);
    if (ck !== rk) continue;
    // Authoritative ownership: when both rounds carry an owning account, they must be the SAME account.
    if (cand.acct && r.acct && String(cand.acct) !== String(r.acct)) continue;
    // Authoritative course identity when BOTH have a catalog id; otherwise fall back to a loose name match.
    if (cand.courseId && r.courseId) { if (String(cand.courseId) !== String(r.courseId)) continue; }
    else { const rn = looseName(r.courseName || r.name || ""); if (cn && rn && cn !== rn && !cn.includes(rn) && !rn.includes(cn)) continue; }
    // A front nine and a back nine of the same course on the same day are DIFFERENT rounds.
    if (cand.layout && r.courseLayout && String(cand.layout) !== String(r.courseLayout)) continue;
    // Prefer the round's authoritative owner id; fall back to a name match only when ownership is unknown.
    const meId = (r.me && (r.scores || {})[r.me] ? r.me : null)
      || Object.keys(r.scores || {}).find((id) => (r.players || []).find((p: any) => p.id === id && looseName(p.name) === looseName(cand.meName)))
      || (r.players || [])[0]?.id;
    const rs = (r.scores || {})[meId] || {};
    let same = 0, compared = 0;
    for (let i = 0; i < cNums.length; i++) { const cv = cand.scores[i], rv = rs[cNums[i]]; if (cv != null && rv != null) { compared++; if (cv === rv) same++; } }
    // A VERIFIED duplicate requires actual overlapping scores that agree — never identity-with-no-scores.
    if (compared >= 3 && same / compared >= 0.8) return r.code;
  }
  return null;
}

// Build a History-eligible round snapshot from the REVIEWED values. source:"import" so History/Stats/handicap
// treat it under the normal eligibility rules; env:"prod"; a stable synthetic code so re-importing updates
// rather than duplicates. Players get deterministic ids. Only entered holes are written (blanks stay absent).
export function buildImportedRound(review: ReviewModel, opts: { whenTs: number; meIndex?: number | null; meName?: string; code?: string; acct?: string | null; coursePars?: (number | null)[] | null; courseSI?: (number | null)[] | null; courseYards?: (number | null)[] | null; courseId?: string | null; version?: string | null; teeName?: string | null; rating?: number | null; slope?: number | null; layout?: string | null; where?: string | null; nines?: string[] | null; parsComplete?: boolean; env?: string;
  stats?: Record<number, Record<number, { putts?: number; fir?: boolean; fwMiss?: "L" | "R" }>> | null }): any {
  // Stable unique import id (random), NOT a deterministic course/date/name hash — that collides for two
  // legitimate same-day rounds. The caller passes an existing id via opts.code only for an explicit "update".
  const code = opts.code || ("imp_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4));
  const players = review.players.map((p, i) => ({ id: `ip${i + 1}`, name: p.name }));
  // Authoritative hole numbers come from the review cells themselves (a back nine keeps 10..18, never 1..9).
  const holeNums = (review.players[0]?.cells || []).map((c) => c.hole);
  const n = holeNums.length;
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
  // Par/SI/yardage arrays align to the layout order (holeNums). parKnown requires COMPLETE, reliable par for
  // EVERY hole in the layout — partial par coverage does NOT make a round par-eligible for to-par/handicap.
  const pars = opts.coursePars && opts.coursePars.length === n ? opts.coursePars : null;
  const si = opts.courseSI && opts.courseSI.length === n ? opts.courseSI : null;
  const yards = opts.courseYards && opts.courseYards.length === n ? opts.courseYards : null;
  // COMPLETE par = a reliable par for EVERY hole in the layout (partial coverage is not par-eligible). This
  // is computed from the pars array itself, so it is correct regardless of whether a caller passes the flag.
  const parComplete = !!pars && pars.length === n && pars.every((p) => typeof p === "number");
  const course = holeNums.map((num, i) => ({ num, par: pars ? (pars[i] ?? null) : null, si: si ? (si[i] ?? null) : null, yards: yards ? (yards[i] ?? null) : null }));
  return {
    code, savedAt: Date.now(), endedAt: opts.whenTs, me,
    name: review.course || "Imported round", courseName: review.course || "",
    // Stable catalog association + the historical snapshot that identifies the version actually played: the
    // course id/version plus the per-hole par/SI/yardage stored in `course` (a mutable id alone is NOT the
    // historical version). The played date is authoritative. Null stays null for an unmatched course.
    courseId: opts.courseId || undefined, courseVersion: opts.version || undefined, courseLayout: opts.layout || undefined,
    ...(opts.where ? { courseWhere: opts.where } : {}), ...(opts.nines?.length ? { nines: opts.nines } : {}), // P16: which town, which nines
    teeName: opts.teeName || undefined, teeRating: opts.rating ?? undefined, teeSlope: opts.slope ?? undefined,
    holeNums, playedAt: opts.whenTs,
    // OWNER-3 — optional per-hole putts/fairway entered in the shared ScoreEditor, keyed like a live round
    // (player id → hole number → { putts, fir, fwMiss }). Only holes with at least one recorded stat are kept.
    course, players, scores, stats: (() => { const out: Record<string, Record<number, any>> = {}; review.players.forEach((_, i) => { const src = opts.stats?.[i]; if (!src) return; const id = `ip${i + 1}`; for (const [h, c] of Object.entries(src)) { if (c && Object.keys(c).length) { (out[id] ||= {})[Number(h)] = { ...c }; } } }); return out; })(),
    formats: { gross: true }, handicapMode: "gross",
    source: "import", outing: false, teamMode: "individual", env: opts.env || "prod", eventId: "-", acct: opts.acct || undefined,
    imported: true, parKnown: parComplete,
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

// P3 — LATER catalog association: reopen an already-imported round (saved unmatched) in the same review model,
// keeping each score with its own hole number, so the golfer can attach a confirmed catalog course afterwards.
// The original import id is kept so the association UPDATES that round instead of duplicating it.
export function reviewFromRound(r: any): ReviewModel | null {
  if (!r || !r.imported || !Array.isArray(r.players) || !r.players.length) return null;
  const nums: number[] = Array.isArray(r.holeNums) && r.holeNums.length ? r.holeNums : (Array.isArray(r.course) ? r.course.map((h: any) => h.num) : []);
  if (!nums.length) return null;
  const players: ReviewPlayer[] = r.players.map((p: any) => ({
    name: String(p.name || ""),
    cells: nums.map((num) => { const v = (r.scores || {})[p.id]?.[num]; return { hole: num, value: Number.isInteger(v) ? v : null, uncertain: false }; }),
  }));
  return { course: String(r.courseName || r.name || ""), holes: nums.length, players, anyUncertain: false };
}

// P12 §5 — EDIT a saved imported / hand-entered round in place. `rebuilt` is what buildImportedRound produced from
// the edit review. The result keeps the round's identity (code, participant, player ids, account, env, source) and
// takes everything the golfer can correct from the review: scores (a cleared cell IS cleared), putts / fairways,
// the play date, player names, and the course / tee when one was (re)chosen. savedAt is bumped so the corrected
// copy wins on every device.
export function editImportedRound(orig: any, rebuilt: any, opt: { whenTs: number; courseChosen: boolean }, now = Date.now()): any {
  if (!orig || !rebuilt) return rebuilt || orig;
  const base = opt.courseChosen ? attachCourseToRound(orig, rebuilt, now) : { ...orig };
  const ids: string[] = (orig.players || []).map((p: any) => p.id);
  const scores: Record<string, Record<number, number>> = {}; const stats: Record<string, Record<number, any>> = {};
  (rebuilt.players || []).forEach((p: any, i: number) => {
    const id = ids[i] || p.id;
    scores[id] = { ...((rebuilt.scores || {})[p.id] || {}) };
    const st = (rebuilt.stats || {})[p.id]; if (st && Object.keys(st).length) stats[id] = st;
  });
  const out = {
    ...base,
    savedAt: Math.max(now, (Number(orig.savedAt) || 0) + 1),
    players: (orig.players || []).map((p: any, i: number) => ({ ...p, name: (rebuilt.players || [])[i]?.name || p.name })),
    scores, stats, me: ids[(rebuilt.players || []).findIndex((p: any) => p.id === rebuilt.me)] ?? rebuilt.me ?? orig.me,
    playedAt: opt.whenTs, endedAt: opt.whenTs, editedAt: now,
    holeNums: rebuilt.holeNums,
  };
  // Other holes than before (18 now read as a front nine, or a total now entered hole by hole): the card follows them.
  if ((rebuilt.course || []).map((h: any) => h.num).join() !== (orig.course || []).map((h: any) => h.num).join()) Object.assign(out, { course: rebuilt.course, courseLayout: rebuilt.courseLayout, parKnown: !!rebuilt.parKnown });
  if (orig.totalOnly) { delete (out as any).totalOnly; delete (out as any).handicapExcluded; }
  if (rebuilt.enteredPar) (out as any).enteredPar = rebuilt.enteredPar; else delete (out as any).enteredPar;
  delete (out as any).restore;
  return out;
}

// WS-G (P3b) — LATER course association that preserves the played round's historical identity. `rebuilt` is the
// round buildImportedRound produced from the attach review (it carries the confirmed course: per-hole par/SI/
// yardage in layout order, catalog id/version, layout, tee, rating/slope). The result keeps the ORIGINAL round's
// identity (code, participant `me`, player ids, played date, finalized time, account, env, source) and its
// per-hole stats, takes the scores from the review (the golfer may have corrected a cell) keyed by the SAME hole
// numbers and player ids, and bumps savedAt so the attached copy wins the client merge (one record, never two).
// A blank in the review never erases an original score.
export function attachCourseToRound(orig: any, rebuilt: any, now = Date.now()): any {
  if (!orig || !rebuilt) return rebuilt || orig;
  const ids: string[] = (orig.players || []).map((p: any) => p.id);
  const scores: Record<string, Record<number, number>> = {};
  (rebuilt.players || []).forEach((p: any, i: number) => {
    const id = ids[i] || p.id;
    const prev = (orig.scores || {})[id] || {};
    scores[id] = { ...prev, ...((rebuilt.scores || {})[p.id] || {}) };
  });
  for (const id of ids) if (!scores[id]) scores[id] = { ...((orig.scores || {})[id] || {}) };
  const sameName = !orig.courseName || String(orig.courseName) === String(rebuilt.courseName || "");
  const { enteredPar: _typed, cardFrom: _map, ...was } = orig;       // the course brings its own par
  return {
    ...was,
    savedAt: Math.max(now, (Number(orig.savedAt) || 0) + 1),
    name: rebuilt.name || orig.name, courseName: rebuilt.courseName || orig.courseName,
    ...(sameName ? {} : { importedCourseName: orig.importedCourseName || orig.courseName }),
    course: rebuilt.course, holeNums: orig.holeNums || rebuilt.holeNums,
    courseId: rebuilt.courseId, courseVersion: rebuilt.courseVersion, courseLayout: rebuilt.courseLayout, courseWhere: rebuilt.courseWhere, nines: rebuilt.nines,
    teeName: rebuilt.teeName, teeRating: rebuilt.teeRating, teeSlope: rebuilt.teeSlope, parKnown: !!rebuilt.parKnown, ...(rebuilt.cardFrom ? { cardFrom: rebuilt.cardFrom } : {}),
    players: (orig.players || []).map((p: any, i: number) => ({ ...p, name: (rebuilt.players || [])[i]?.name || p.name })),
    scores, me: orig.me ?? rebuilt.me, stats: orig.stats || rebuilt.stats || {},
    courseAttachedAt: now,
  };
}

// P3 — a printed card (read off the scan, confirmed by the golfer) as a catalog contribution payload. Unknown
// values stay null (never filled in); unnamed yardage rows get neutral "Tee n" labels, longest first.
export function courseFromSignature(sig: { name?: string | null; where?: string | null; pars?: (number | null)[] | null; si?: (number | null)[] | null; tees?: { name?: string | null; yards: (number | null)[]; rating?: number | null; slope?: number | null }[] | null }, holes: number): any | null {
  const name = String(sig?.name || "").trim();
  const pars = sig?.pars || [];
  if (name.length < 3 || pars.length !== holes || pars.some((p) => p == null)) return null;
  const si = sig.si && sig.si.length === holes && sig.si.every((v) => v != null) ? sig.si : null;
  const holeRows = Array.from({ length: holes }, (_, i) => ({ num: i + 1, par: pars[i], si: si ? si[i] : null }));
  const teesIn = (sig.tees || []).filter((t) => (t.yards || []).filter((y) => y != null).length === holes);
  const totals = teesIn.map((t) => t.yards.reduce((a: number, y) => a + (y || 0), 0));
  const order = teesIn.map((_, i) => i).sort((a, b) => totals[b] - totals[a]);
  const tees = teesIn.map((t, i) => ({
    name: (t.name || "").trim() || `Tee ${order.indexOf(i) + 1}`, rating: t.rating ?? null, slope: t.slope ?? null,
    holes: t.yards.map((y, k) => ({ num: k + 1, par: pars[k], si: si ? si[k] : null, yards: y })),
  }));
  return { name, where: String(sig.where || "").trim(), holes: holeRows, tees, defaultTee: tees[order[Math.floor(order.length / 2)]]?.name || null };
}

// The /api/scorecard/scan reply normalisation (moved verbatim from the worker, WS-G): clamp each per-hole value to
// a plausible stroke count (anything else -> 0 = unreadable, never guessed), cap players, and sanitize the PRINTED
// course metadata used as identification evidence. `score` = readable cells (the worker keeps the best model).
export function visionReplyToScan(parsed: any, holes: number): { score: number; payload: { course: string; holes: number; players: { name: string; scores: number[] }[]; printed?: CardSignature } } | null {
  const playersIn = Array.isArray(parsed?.players) ? parsed.players : [];
  const players = playersIn.slice(0, 8).map((p: any) => ({
    name: String(p?.name || "").slice(0, 40).trim(),
    scores: (Array.isArray(p?.scores) ? p.scores : []).slice(0, holes).map((v: any) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 20 ? n : 0; }),
  })).filter((p: any) => p.scores.length);
  if (!players.length) return null;
  const cells = players.reduce((s: number, p: any) => s + p.scores.filter((v: number) => v > 0).length, 0);
  // P3 — printed course metadata (course identification evidence), sanitized; never part of the score.
  const printed = sanitizePrinted(parsed?.printed ? { ...parsed.printed, course: parsed.printed.course || parsed?.course } : null, holes);
  return { score: cells, payload: { course: String(parsed?.course || "").slice(0, 120), holes, players, ...(printed ? { printed } : {}) } };
}
