// [INTEL-NAV] Unified course intelligence — projection de-duplication and the format-agnostic summary. PURE (no
// React / fetch / clock reads): used by the Worker's board / TV / report routes and unit-tested in
// worker/intelnav_test.mjs (through worker/_intelnav_entry.ts).
//
// Every format (club outing, private outing, tournament round, league round, Ryder Cup match, everyday group)
// reaches the club as a FieldRound "projection". The same physical play can arrive more than once:
//   * the SAME scoring object twice — a code listed both as an owned event and as a shared link, an event index that
//     holds the code twice (outing + tournament), a link listed twice, a Cup session repeated;
//   * the SAME group through two DIFFERENT objects — e.g. a Ryder Cup match whose players also host an everyday
//     round of the same holes and share it with the club ("a Cup match that is also a round"), or a league
//     round scored inside a club outing.
// The rules below collapse both, so each group, golfer and round is counted exactly once on the board, the TV,
// the reports and the counts. Identity tokens (`_ids`, pid → opaque server-side token such as "a:<accountId>")
// are produced by the Worker and NEVER leave it: every `_`-prefixed field is stripped before a response.
import type { FieldRound } from "./paceField";
import type { PaceSource, PaceGroupOut } from "./pace";

export type IntelRound = FieldRound & {
  _ref?: string;                         // the underlying scoring object (GolfRound code / Cup code + session)
  _auth?: number;                        // 2 = owned by the club (organizer), 1 = shared with the club (consent)
  _ids?: Record<string, string>;         // pid -> opaque identity token (server-only)
  _also?: Record<string, PaceSource[]>;  // group -> other projections of the same group that were folded in
  _maybeKeys?: Record<string, string[]>; // [INTEL8] group -> board keys of the possibly-same groups (pace spacing skips them)
  _maybe?: Record<string, PaceSource[]>; // [INTEL8] group -> projections that MAY be the same group (unproven; both kept)
  _ev?: string;                          // [P15-LIVE] the event this projection belongs to, when several objects are one event (a league week)
  _real?: string;                        // shared projections: the real code behind the client-facing alias
};

// Competition context wins over an everyday projection of the same group (the competition carries the tee sheet,
// the split start and the format); ties go to the projection with more recorded evidence.
export const SRC_RANK: Record<PaceSource, number> = { tournament: 5, outing: 4, league: 3, cup: 2, everyday: 1 };

export const groupOfPlayer = (p: any) => (p?.group != null && p.group !== "" ? String(p.group) : "\u2014");
const objKey = (r: IntelRound) => String(r._ref || r.code || "");

/** Recorded stamps of one group (evidence weight). */
export function stampCount(r: IntelRound, g: string): number {
  const h = (r.progress as any)?.[g]?.h || {};
  let n = 0; for (const v of Object.values<any>(h)) n += (v?.s ? 1 : 0) + (v?.c ? 1 : 0) + (v?.gf ? 1 : 0);
  return n;
}
/** [start, end] activity window of one group (ms; 0 when unknown). */
export function groupWindow(r: IntelRound, g: string): [number, number] {
  const p: any = (r.progress as any)?.[g];
  let lo = Infinity, hi = 0;
  const see = (t: any) => { const x = Number(t); if (Number.isFinite(x) && x > 0) { lo = Math.min(lo, x); hi = Math.max(hi, x); } };
  if (p) { see(p.first); see(p.upd); for (const v of Object.values<any>(p.h || {})) { see(v?.s); see(v?.c); see(v?.gl); } }
  for (const m of (r.state?.players || []).filter((x: any) => groupOfPlayer(x) === g)) see(r.positions?.[m.id]?.ts);
  if (!Number.isFinite(lo)) { const c = Number(r.createdAt ?? r.state?.createdAt) || Number(r.startsAt) || 0; return [c, c]; }
  return [lo, hi];
}
export function groupTokens(r: IntelRound, g: string): Set<string> {
  const out = new Set<string>();
  for (const p of r.state?.players || []) if (groupOfPlayer(p) === g) { const t = r._ids?.[p.id]; if (t) out.add(String(t)); }
  return out;
}
const groupsOf = (r: IntelRound) => [...new Set<string>((r.state?.players || []).map(groupOfPlayer))];

/** A copy of `r` without group `g` (its players, their scores and its stamps). */
function withoutGroup(r: IntelRound, g: string): IntelRound {
  const st = r.state || {};
  const gone = new Set<string>((st.players || []).filter((p: any) => groupOfPlayer(p) === g).map((p: any) => String(p.id)));
  const scores: any = {}; for (const [k, v] of Object.entries<any>(st.scores || {})) if (!gone.has(k)) scores[k] = v;
  const teamScores: any = { ...(st.teamScores || {}) }; delete teamScores[g];
  const progress: any = { ...(r.progress || {}) }; delete progress[g];
  const positions: any = {}; for (const [k, v] of Object.entries<any>(r.positions || {})) if (!gone.has(k)) positions[k] = v;
  return { ...r, state: { ...st, players: (st.players || []).filter((p: any) => !gone.has(String(p.id))), scores, teamScores }, progress, positions };
}

// ---- [INTEL8] association of two projections: proven / uncertain / none ----
// Reviewer finding (Package 8): the INTEL-NAV rule folded two groups on ONE shared identified golfer plus approximate
// activity windows (30-minute slack), so a golfer's morning Cup match and afternoon everyday round, or a host who shares
// a round while also seated in another group, could eliminate a legitimate second group. Matching now needs every one of:
//   * the same physical course: same facility key AND a compatible course identity (catalog course id when both
//     carry one; overlapping hole numbers / nines) — two courses of one 36-hole club are not one group;
//   * no conflicting stable association: two projections that belong to the SAME event (two Cup sessions/matches, a
//     tournament parent and its round-N child) are different groups by construction and never associate;
//   * participation: the shared identified members are at least half of the identified members of BOTH groups;
//   * consistent timing: starts within START_TOL_MS, and a hole-by-hole progression match
//     (every hole both recorded within HOLE_TOL_MS, on at least MIN_ALIGN holes — MIN_ALIGN_SINGLE when only ONE
//     golfer is shared, so one shared golfer is never enough on its own).
// Contradicting timing (a common hole recorded more than HOLE_CONTRA_MS apart, different starting holes, starts more
// than START_CONTRA_MS apart, or activity windows that do not overlap) proves two groups: nothing is associated.
// Anything in between is UNCERTAIN: both groups are kept (nothing removed, the group count is not reduced) and each is
// marked `_maybe` so staff see "possibly the same group" instead of a silent merge or a silent double.
export type DedupInfo = {
  objects: number; groups: number; merged: { kept: PaceSource; also: PaceSource; evidence?: "proven" }[];
  uncertain?: number; possible?: { a: PaceSource; b: PaceSource; reason: string }[];
};
export const OVERLAP_SLACK_MS = 10 * 60000;   // activity windows must overlap (10 min slack) to be associated at all
export const START_TOL_MS = 15 * 60000;       // proven: first recorded holes within 15 min
export const START_CONTRA_MS = 45 * 60000;    // different groups: starts more than 45 min apart
export const HOLE_TOL_MS = 8 * 60000;         // proven: each common hole recorded within 8 min
export const HOLE_CONTRA_MS = 20 * 60000;     // different groups: a common hole recorded more than 20 min apart
export const MIN_ALIGN = 2, MIN_ALIGN_SINGLE = 3;

/** Hole number -> the group's first recorded time on it (score submission or first GPS arrival). */
export function holeTimes(r: IntelRound, g: string): Map<number, number> {
  const out = new Map<number, number>();
  const h = (r.progress as any)?.[g]?.h || {};
  for (const [n, v] of Object.entries<any>(h)) {
    const ts = [v?.s, v?.c, v?.gf].map(Number).filter((x) => Number.isFinite(x) && x > 0);
    if (ts.length) out.set(Number(n), Math.min(...ts));
  }
  return out;
}
/** Physical course identity of a projection: catalog course id (when known) and the hole numbers of its layout. */
export function courseIdentity(r: IntelRound): { cid: string | null; nines: string[]; nums: number[] } {
  const st: any = r.state || {};
  const cid = st.courseId != null && String(st.courseId).trim() ? String(st.courseId).trim() : null;
  const course: any[] = Array.isArray(st.course) ? st.course : [];
  const nines = [...new Set(course.map((h: any) => (typeof h?.nine === "string" ? h.nine.trim() : "")).filter(Boolean))].sort();
  return { cid, nines, nums: course.map((h: any, i: number) => Number(h?.num) || i + 1) };
}
export function sameCourse(a: IntelRound, b: IntelRound): boolean {
  if (!a.facility || a.facility !== b.facility) return false;
  const x = courseIdentity(a), y = courseIdentity(b);
  if (x.cid && y.cid && x.cid !== y.cid) return false;
  if (x.nines.length && y.nines.length && !x.nines.some((n) => y.nines.includes(n))) return false;
  if (x.nums.length && y.nums.length && !x.nums.some((n) => y.nums.includes(n))) return false;
  return true;
}
/** The event a projection belongs to (a Cup's sessions and a tournament's rounds share one). */
export function eventOf(r: IntelRound): string {
  if (r._ev) return r._ev;
  const k = objKey(r).toUpperCase();
  if (k.startsWith("CUP:")) return k.split("#")[0];
  const parent = r.state?.tourParent ? String(r.state.tourParent).toUpperCase() : "";
  return parent || k;
}
export type Assoc = { kind: "proven" | "uncertain" | "none"; reason: string; shared: number; aligned: number };
/** How strongly group `ga` of `ra` and group `gb` of `rb` are one physical group. Pure and symmetric. */
export function assessPair(ra: IntelRound, ga: string, rb: IntelRound, gb: string): Assoc {
  const none = (reason: string, shared = 0, aligned = 0): Assoc => ({ kind: "none", reason, shared, aligned });
  if (objKey(ra) && objKey(ra) === objKey(rb)) return none("same-object");
  if (!sameCourse(ra, rb)) return none("different-course");
  if (eventOf(ra) === eventOf(rb)) return none("same-event");
  const ta = groupTokens(ra, ga), tb = groupTokens(rb, gb);
  let shared = 0; for (const t of tb) if (ta.has(t)) shared++;
  if (!shared) return none("no-shared-identity");
  const [a0, a1] = groupWindow(ra, ga), [b0, b1] = groupWindow(rb, gb);
  if (!(a0 && b0) || a0 > b1 + OVERLAP_SLACK_MS || b0 > a1 + OVERLAP_SLACK_MS) return none("not-simultaneous", shared);
  const ha = holeTimes(ra, ga), hb = holeTimes(rb, gb);
  let aligned = 0, common = 0;
  for (const [n, t] of ha) { const u = hb.get(n); if (u == null) continue; common++; const d = Math.abs(t - u); if (d > HOLE_CONTRA_MS) return none("progression-differs", shared); if (d <= HOLE_TOL_MS) aligned++; }
  const first = (m: Map<number, number>) => { let best: [number, number] | null = null; for (const [n, t] of m) if (!best || t < best[1]) best = [n, t]; return best; };
  const fa = first(ha), fb = first(hb);
  if (fa && fb) {
    // simultaneous first holes on DIFFERENT tees (split start / shotgun): two groups, whoever is named in both
    if (fa[0] !== fb[0] && !ha.has(fb[0]) && !hb.has(fa[0]) && Math.abs(fa[1] - fb[1]) <= HOLE_TOL_MS) return none("different-start-hole", shared);
    if (Math.abs(fa[1] - fb[1]) > START_CONTRA_MS) return none("start-differs", shared);
  }
  const strong = shared * 2 >= ta.size && shared * 2 >= tb.size;
  const need = shared >= 2 ? MIN_ALIGN : MIN_ALIGN_SINGLE;
  const timing = !!(fa && fb) && Math.abs(fa[1] - fb[1]) <= START_TOL_MS && aligned === common && aligned >= need;
  if (strong && timing) {
    // CUP9 — timing ambiguity (found by the labelled evidence set, worker/cup9_intel_eval_test.mjs): at 8-minute tee
    // intervals a host's single account on a round actually played by the group BEHIND fitted the host's own group
    // within tolerance, and bunched groups (a group catching the one ahead) record nearly the same times. A proof now
    // also checks every other group of either object: if another group fits the recorded holes clearly closer (by more
    // than a minute on average) it is not proven; resting on ONE shared account, the paired group must itself be the
    // clearly closest (another group within a minute of its fit makes it uncertain).
    const own = timingFit(ha, hb);
    for (const [r, g, m] of [[ra, ga, hb], [rb, gb, ha]] as [IntelRound, string, Map<number, number>][]) {
      for (const o of groupsOf(r)) {
        if (o === g) continue;
        const f = timingFit(holeTimes(r, o), m);
        if (shared === 1 ? f < own + AMBIG_MARGIN_MS : f + AMBIG_MARGIN_MS < own) return { kind: "uncertain", reason: "timing-ambiguous", shared, aligned };
      }
    }
    return { kind: "proven", reason: "participation+progression", shared, aligned };
  }
  return { kind: "uncertain", reason: !strong ? "partial-participation" : "progression-unconfirmed", shared, aligned };
}
export const AMBIG_MARGIN_MS = 60000; // CUP9
/** CUP9 — mean absolute difference of the common holes' first record times (Infinity under two common holes). */
export function timingFit(a: Map<number, number>, b: Map<number, number>): number {
  let n = 0, sum = 0;
  for (const [h, t] of a) { const u = b.get(h); if (u == null) continue; n++; sum += Math.abs(t - u); }
  return n >= 2 ? sum / n : Infinity;
}

/**
 * Collapse overlapping projections. `rounds` must already carry `facility` (resolveFacilities) for the group rule;
 * rounds without one only take part in the object rule.
 */
export function projectionDedup(roundsIn: IntelRound[]): { rounds: IntelRound[]; info: DedupInfo } {
  const info: DedupInfo = { objects: 0, groups: 0, merged: [], uncertain: 0, possible: [] };
  // 1) the same scoring object once: the club's own projection (organizer) beats a shared one; otherwise first wins.
  const byObj = new Map<string, number>();
  const kept: IntelRound[] = [];
  for (const r of roundsIn) {
    const k = objKey(r);
    if (!k) { kept.push(r); continue; }
    const i = byObj.get(k);
    if (i == null) { byObj.set(k, kept.length); kept.push(r); continue; }
    info.objects++;
    if ((Number(r._auth) || 0) > (Number(kept[i]._auth) || 0)) kept[i] = r;
  }
  // 2) [INTEL8] the same group through two objects, only on PROVEN association (assessPair). The lower-ranked projection
  // is folded into the higher one (removed from its round; the kept group records `_also`). Uncertain pairs are kept
  // and marked (`_maybe`) on both sides.
  let rounds: IntelRound[] = kept.map((r) => ({ ...r, _also: { ...(r._also || {}) }, _maybe: { ...(r._maybe || {}) }, _maybeKeys: {} } as IntelRound));
  type GRef = { ri: number; g: string; rank: number; auth: number; ref: string };
  const refs: GRef[] = [];
  rounds.forEach((r, ri) => { for (const g of groupsOf(r)) { if (groupTokens(r, g).size) refs.push({ ri, g, rank: SRC_RANK[(r.src || "outing") as PaceSource] || 0, auth: Number(r._auth) || 0, ref: objKey(r) }); } });
  const dropped = new Set<string>();
  const idOf = (x: GRef) => `${x.ri}\u0001${x.g}`;
  // Deterministic, TIME-STABLE order (TV numbers follow the kept group): strongest format first, then the club's own
  // projection, then the object key — never the evidence count, which grows during play and would flip the kept side.
  refs.sort((a, b) => (b.rank - a.rank) || (b.auth - a.auth) || a.ref.localeCompare(b.ref) || a.g.localeCompare(b.g));
  const maybe: { A: GRef; B: GRef; reason: string }[] = [];
  for (let i = 0; i < refs.length; i++) {
    const A = refs[i]; if (dropped.has(idOf(A))) continue;
    for (let j = i + 1; j < refs.length; j++) {
      const B = refs[j]; if (dropped.has(idOf(B)) || B.ri === A.ri) continue;
      const ra = rounds[A.ri], rb = rounds[B.ri];
      const as = assessPair(ra, A.g, rb, B.g);
      if (as.kind === "uncertain") { maybe.push({ A, B, reason: as.reason }); continue; }
      if (as.kind !== "proven") continue;
      dropped.add(idOf(B));
      const src = (rb.src || "outing") as PaceSource;
      const also = (ra._also![A.g] ||= []); if (!also.includes(src)) also.push(src);
      for (const s of rb._also?.[B.g] || []) if (!also.includes(s)) also.push(s);
      info.groups++; info.merged.push({ kept: (ra.src || "outing") as PaceSource, also: src, evidence: "proven" });
    }
  }
  for (const { A, B, reason } of maybe) {
    if (dropped.has(idOf(A)) || dropped.has(idOf(B))) continue; // one side was proven to be another group's duplicate
    const ra = rounds[A.ri], rb = rounds[B.ri];
    const sa = (ra.src || "outing") as PaceSource, sb = (rb.src || "outing") as PaceSource;
    const ma = (ra._maybe![A.g] ||= []); if (!ma.includes(sb)) ma.push(sb);
    const mb = (rb._maybe![B.g] ||= []); if (!mb.includes(sa)) mb.push(sa);
    // the pair may be ONE group: never report it as holding itself up (spacing / bottlenecks skip it)
    const ka = ((ra as any)._maybeKeys ||= {}), kb = ((rb as any)._maybeKeys ||= {});
    (ka[A.g] ||= []).push(`${rb.code}:${B.g}`); (kb[B.g] ||= []).push(`${ra.code}:${A.g}`);
    info.uncertain = (info.uncertain || 0) + 1; info.possible!.push({ a: sa, b: sb, reason });
  }
  if (dropped.size) {
    // A round emptied by folding (every group was a duplicate) leaves; a round that simply has no players yet stays.
    rounds = rounds.map((r, ri) => { let x = r; let hit = false; for (const g of groupsOf(r)) if (dropped.has(`${ri}\u0001${g}`)) { x = withoutGroup(x, g); hit = true; } return hit && !(x.state?.players || []).length ? null : x; })
      .filter(Boolean) as IntelRound[];
  }
  return { rounds, info };
}

/** De-duplicated counts: active groups, golfers (identity tokens once; anonymous members as they are) and events
 * (scoring objects; a Cup's sessions `cup:CODE#session` count as one event). */
export function fieldCounts(rounds: IntelRound[], paceGroups: Pick<PaceGroupOut, "key" | "status" | "src">[]) {
  const active = paceGroups.filter((g) => g.status !== "done" && g.status !== "notstarted");
  const activeKeys = new Set(active.map((g) => g.key));
  const toks = new Set<string>(); let anon = 0;
  const bySource: Record<string, { groups: number; golfers: number }> = {};
  for (const r of rounds) {
    const src = String(r.src || "outing");
    for (const p of r.state?.players || []) {
      const key = `${r.code}:${groupOfPlayer(p)}`;
      if (!activeKeys.has(key)) continue;
      const t = r._ids?.[p.id];
      const first = t ? !toks.has(t) : true;
      if (t) toks.add(t); else anon++;
      if (first) (bySource[src] ||= { groups: 0, golfers: 0 }).golfers++;
    }
  }
  for (const g of active) (bySource[String(g.src || "outing")] ||= { groups: 0, golfers: 0 }).groups++;
  // [P15-LIVE] an everyday group is not an event: only competitions and club events are counted as events
  return { events: new Set(rounds.filter((r) => r.src !== "everyday" && (r.state?.players || []).some((p: any) => activeKeys.has(`${r.code}:${groupOfPlayer(p)}`))).map((r) => r._ev || objKey(r).split("#")[0])).size, groups: active.length, golfers: toks.size + anon, bySource };
}

// ---- measured vs reported vs score-entry vs estimate (API vocabulary) ----
// "measured" is reserved for a server-validated GPS fix or a staff sighting (a physical observation). A hole the app
// reports is "reported"; anything derived from when scores reached the server is "score-entry"; the tee sheet is
// "scheduled"; everything else is an "estimate". Never upgrade an estimate or a score time to "measured".
export type EvidenceClass = "measured" | "reported" | "score-entry" | "scheduled" | "estimate" | "none";
export function evidenceOf(prov: string | null | undefined): EvidenceClass {
  switch (prov) {
    case "gps": case "observed": return "measured";
    case "app-hole": return "reported";
    case "score-time": return "score-entry";
    case "scheduled": return "scheduled";
    case "est-position": case "est-wait": return "estimate";
    default: return "none";
  }
}
export const EVIDENCE_LABEL: Record<EvidenceClass, string> = {
  measured: "Measured", reported: "App-reported", "score-entry": "Score-entry timing", scheduled: "Tee sheet", estimate: "Estimate", none: "Unknown",
};

export type IntelGroup = {
  key: string; src: PaceSource; also: PaceSource[]; tvNo: number | null;
  assoc: "proven" | "uncertain" | null; maybe: PaceSource[]; // [INTEL8] how sure a cross-format association is
  startEvidence: "tee-sheet" | "progression" | "default";   // [INTEL8] how the starting hole is known
  hole: number | null; holeEvidence: EvidenceClass; thru: number;
  status: string; deltaMin: number | null; paceEvidence: EvidenceClass; clockEvidence: EvidenceClass;
  gapMin: number | null; holdingUp: boolean; heldUp: boolean;
};
/** The format-agnostic operational summary carried by the staff board (`intel`). No names, codes or scores. */
export function intelSummary(rounds: IntelRound[], paceGroups: PaceGroupOut[], bottlenecks: { hole: number; confidence: string }[], tv: Record<string, number>, info: DedupInfo) {
  const alsoOf = new Map<string, PaceSource[]>(), maybeOf = new Map<string, PaceSource[]>();
  for (const r of rounds) for (const [g, xs] of Object.entries(r._also || {})) if (xs.length) alsoOf.set(`${r.code}:${g}`, xs);
  for (const r of rounds) for (const [g, xs] of Object.entries(r._maybe || {})) if (xs.length) maybeOf.set(`${r.code}:${g}`, xs);
  const groups: IntelGroup[] = paceGroups.map((g) => ({
    key: g.key, src: (g.src || "outing") as PaceSource, also: alsoOf.get(g.key) || [], tvNo: tv[g.key] ?? null,
    assoc: alsoOf.has(g.key) ? "proven" as const : maybeOf.has(g.key) ? "uncertain" as const : null, maybe: maybeOf.get(g.key) || [],
    startEvidence: ((g as any).startSrc || "default") as IntelGroup["startEvidence"],
    hole: g.status === "done" || !g.curHole ? null : g.curHole, holeEvidence: evidenceOf(g.prov?.position), thru: Math.round(g.thru),
    status: g.status, deltaMin: g.deltaMin == null ? null : Math.round(g.deltaMin),
    paceEvidence: g.status === "unknown" || g.status === "notstarted" ? "none" : evidenceOf(g.prov?.pace),
    clockEvidence: evidenceOf(g.prov?.start),
    gapMin: g.ahead ? Math.round(g.ahead.minutes) : null, holdingUp: !!g.isCause, heldUp: !!g.blockedByKey && !g.isCause,
  }));
  const evidence: Record<EvidenceClass, number> = { measured: 0, reported: 0, "score-entry": 0, scheduled: 0, estimate: 0, none: 0 };
  for (const g of groups) if (g.hole != null) evidence[g.holeEvidence]++;
  return {
    counts: fieldCounts(rounds, paceGroups),
    dedup: info,
    evidence,
    bottlenecks: bottlenecks.map((b) => ({ hole: b.hole, confidence: b.confidence })),
    groups,
  };
}
