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

export type DedupInfo = { objects: number; groups: number; merged: { kept: PaceSource; also: PaceSource }[] };
export const OVERLAP_SLACK_MS = 30 * 60000;

/**
 * Collapse overlapping projections. `rounds` must already carry `facility` (resolveFacilities) for the group rule;
 * rounds without one only take part in the object rule.
 */
export function projectionDedup(roundsIn: IntelRound[]): { rounds: IntelRound[]; info: DedupInfo } {
  const info: DedupInfo = { objects: 0, groups: 0, merged: [] };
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
  // 2) the same group through two objects: identity overlap (at least half of the smaller identified group, and at
  // least one golfer), same facility, overlapping activity windows. The lower-ranked projection is folded into the
  // higher one (removed from its round; the kept group records `_also`).
  let rounds: IntelRound[] = kept.map((r) => ({ ...r, _also: { ...(r._also || {}) } }));
  type GRef = { ri: number; g: string; toks: Set<string>; win: [number, number]; rank: number; ev: number };
  const refs: GRef[] = [];
  rounds.forEach((r, ri) => { for (const g of groupsOf(r)) { const toks = groupTokens(r, g); if (toks.size) refs.push({ ri, g, toks, win: groupWindow(r, g), rank: SRC_RANK[(r.src || "outing") as PaceSource] || 0, ev: stampCount(r, g) }); } });
  const dropped = new Set<string>();
  const idOf = (x: GRef) => `${x.ri}\u0001${x.g}`;
  // Deterministic order: strongest projection first so a chain (A ~ B ~ C) folds into the strongest.
  refs.sort((a, b) => (b.rank - a.rank) || (b.ev - a.ev) || (a.ri - b.ri) || a.g.localeCompare(b.g));
  for (let i = 0; i < refs.length; i++) {
    const A = refs[i]; if (dropped.has(idOf(A))) continue;
    for (let j = i + 1; j < refs.length; j++) {
      const B = refs[j]; if (dropped.has(idOf(B)) || B.ri === A.ri) continue;
      const ra = rounds[A.ri], rb = rounds[B.ri];
      if (objKey(ra) && objKey(ra) === objKey(rb)) continue;
      if (!ra.facility || ra.facility !== rb.facility) continue;
      let shared = 0; for (const t of B.toks) if (A.toks.has(t)) shared++;
      if (!shared || shared * 2 < Math.min(A.toks.size, B.toks.size)) continue;
      const [a0, a1] = A.win, [b0, b1] = B.win;
      if (!(a0 && b0) || a0 > b1 + OVERLAP_SLACK_MS || b0 > a1 + OVERLAP_SLACK_MS) continue;
      dropped.add(idOf(B));
      const src = (rb.src || "outing") as PaceSource;
      const also = (ra._also![A.g] ||= []); if (!also.includes(src)) also.push(src);
      for (const s of rb._also?.[B.g] || []) if (!also.includes(s)) also.push(s);
      info.groups++; info.merged.push({ kept: (ra.src || "outing") as PaceSource, also: src });
    }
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
  return { events: new Set(rounds.filter((r) => (r.state?.players || []).some((p: any) => activeKeys.has(`${r.code}:${groupOfPlayer(p)}`))).map((r) => objKey(r).split("#")[0])).size, groups: active.length, golfers: toks.size + anon, bySource };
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
  hole: number | null; holeEvidence: EvidenceClass; thru: number;
  status: string; deltaMin: number | null; paceEvidence: EvidenceClass; clockEvidence: EvidenceClass;
  gapMin: number | null; holdingUp: boolean; heldUp: boolean;
};
/** The format-agnostic operational summary carried by the staff board (`intel`). No names, codes or scores. */
export function intelSummary(rounds: IntelRound[], paceGroups: PaceGroupOut[], bottlenecks: { hole: number; confidence: string }[], tv: Record<string, number>, info: DedupInfo) {
  const alsoOf = new Map<string, PaceSource[]>();
  for (const r of rounds) for (const [g, xs] of Object.entries(r._also || {})) if (xs.length) alsoOf.set(`${r.code}:${g}`, xs);
  const groups: IntelGroup[] = paceGroups.map((g) => ({
    key: g.key, src: (g.src || "outing") as PaceSource, also: alsoOf.get(g.key) || [], tvNo: tv[g.key] ?? null,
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
