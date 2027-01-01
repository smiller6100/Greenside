// PAR9 — audited reconciliation of competitions played on bad course data (pure; shared by the CupEvent DO and the
// Cup screen).
//
// A competition's course snapshot is IMMUTABLE: a later catalog fix never rewrites it (P3). When a snapshot itself is
// wrong (the owner's report: Hole 9 "par 5" on a 170-yd par 3), the commissioner records an explicit, append-only
// correction — who, when, why, the evidence, each hole's from -> to — and the competition uses the snapshot with the
// corrections overlaid. The original snapshot stays in storage untouched, so every result can be reproduced both
// ways, and the correction's impact (which matches / scores / results it changes) is computed and stored with it.
//
// What a par correction can and cannot change in a Ryder Cup: match-play results (gross and net) depend on gross
// scores and stroke index, NOT on par — so a par-only correction changes score-to-par, par-based stats and the
// suggested score, never a match result. A stroke-index correction can change net results; the impact lists them.
// Scores recorded on an affected hole that EQUAL the wrong par are flagged "likely recorded with the one-tap par
// button" so the commissioner can review them with the golfers; they are never changed automatically.

export type CorrHole = { num: number; field: "par" | "si"; from: number | null; to: number };
export type CourseCorrection = {
  id: string; at: number; by: string; reason: string; evidence: string | null;
  snapshotId: string; holes: CorrHole[];
  impact?: CorrectionImpact | null;
};
export type CorrectionImpact = {
  sessions: string[];                       // sessions whose matches play this snapshot
  matches: number;                          // matches on it
  scoresOnHoles: number;                    // gross scores recorded on the corrected holes
  parTapSuspects: { matchId: string; slot: string; hole: number; value: number }[]; // score == the wrong par
  resultChanges: { matchId: string; before: string; after: string }[];
};

// Overlay a snapshot with its corrections (in order). Memoized per (snapshot, corrections) identity so React callers
// receive a stable object across renders.
const memo = new WeakMap<object, WeakMap<object, any>>();
export function applyCorrections<T extends { id?: string; holes: any[] }>(snap: T, corrections: CourseCorrection[] | null | undefined, snapshotId?: string): T {
  const sid = snapshotId || snap?.id;
  const list = (corrections || []).filter((c) => c && c.snapshotId === sid && Array.isArray(c.holes) && c.holes.length);
  if (!snap || !list.length) return snap;
  let inner = memo.get(snap as any); if (!inner) { inner = new WeakMap(); memo.set(snap as any, inner); }
  const key = corrections as any as object;
  const hit = inner.get(key); if (hit) return hit;
  const holes = snap.holes.map((h: any) => ({ ...h }));
  for (const c of list) for (const ch of c.holes) { const h = holes.find((x: any) => Number(x.num) === Number(ch.num)); if (h) h[ch.field] = ch.to; }
  const out = { ...snap, holes, corrected: { count: list.length, last: list[list.length - 1].at, holes: [...new Set(list.flatMap((c) => c.holes.map((x) => x.num)))] } } as T;
  inner.set(key, out);
  return out;
}

export function validateCorrection(snap: { holes: any[] } | null, holes: any[]): { ok: true; holes: CorrHole[] } | { ok: false; error: string } {
  if (!snap) return { ok: false, error: "no-snapshot" };
  if (!Array.isArray(holes) || !holes.length || holes.length > 36) return { ok: false, error: "no-holes" };
  const out: CorrHole[] = [];
  for (const e of holes) {
    const num = Number(e?.num), field = e?.field === "si" ? "si" : e?.field === "par" ? "par" : null, to = Number(e?.to);
    if (!field) return { ok: false, error: "bad-field" };
    const h = snap.holes.find((x: any) => Number(x.num) === num);
    if (!h) return { ok: false, error: "no-such-hole" };
    if (!Number.isInteger(to) || (field === "par" ? to < 3 || to > 6 : to < 1 || to > snap.holes.length)) return { ok: false, error: "bad-value" };
    if (h[field] === to) continue;
    out.push({ num, field, from: h[field] ?? null, to });
  }
  if (!out.length) return { ok: false, error: "no-change" };
  if (out.some((c) => c.field === "si")) {
    const si = snap.holes.map((h: any) => { const c = out.find((x) => x.field === "si" && x.num === Number(h.num)); return c ? c.to : Number(h.si); });
    if (new Set(si).size !== si.length) return { ok: false, error: "si-duplicate" };
  }
  return { ok: true, holes: out };
}

// Impact of a candidate correction on a Cup state. `resultOf(state, match)` is matchResultFor (injected to keep this
// module free of the Cup engine import cycle); results are compared before/after with the correction overlaid.
export function correctionImpact(state: any, snapshotId: string, holes: CorrHole[], resultOf: (st: any, mt: any) => any): CorrectionImpact {
  const sessions = (state.sessions || []).filter((s: any) => (s.courseId || state.defaultCourseId) === snapshotId).map((s: any) => s.id);
  const ms = (state.matches || []).filter((m: any) => sessions.includes(m.sessionId));
  const snap = state.courses?.[snapshotId];
  const idxOf = (num: number) => (snap?.holes || []).findIndex((h: any) => Number(h.num) === num);
  let scoresOnHoles = 0; const parTapSuspects: CorrectionImpact["parTapSuspects"] = [];
  const cur = applyCorrections(snap, state.courseCorrections, snapshotId);
  for (const m of ms) for (const [slot, arr] of Object.entries(m.scores || {})) {
    for (const c of holes) {
      const i = idxOf(c.num); const v = Array.isArray(arr) ? (arr as any[])[i] : null;
      if (i < 0 || v == null) continue;
      scoresOnHoles++;
      if (c.field === "par" && Number(v) === Number(cur?.holes?.[i]?.par)) parTapSuspects.push({ matchId: m.id, slot, hole: c.num, value: Number(v) });
    }
  }
  const after = { ...state, courseCorrections: [...(state.courseCorrections || []), { id: "_preview", at: 0, by: "", reason: "", evidence: null, snapshotId, holes }] };
  const sig = (r: any) => (r ? `${r.label || ""}${r.final ? " (final)" : ""} · ${r.points?.A ?? 0}-${r.points?.B ?? 0} · holes ${(r.holeResults || []).map((x: any) => (x == null ? "." : x === "halve" ? "h" : x)).join("")}` : "");
  const resultChanges = ms.map((m: any) => ({ matchId: m.id, before: sig(resultOf(state, m)), after: sig(resultOf(after, m)) })).filter((x: any) => x.before !== x.after);
  return { sessions, matches: ms.length, scoresOnHoles, parTapSuspects: parTapSuspects.slice(0, 40), resultChanges };
}
