// PAR9 — the CupEvent side of an audited course-card correction (one call from CupEvent's "courseCorrect" case).
// The snapshot in state.courses is NEVER modified: the correction is appended to state.courseCorrections with who,
// when, why, evidence, each hole's from -> to and its computed impact, and mirrored into the Cup's audit trail.
// Allowed on a finalized Cup too (like score corrections it is an audited correction, reason required).
import { validateCorrection, correctionImpact, applyCorrections, type CourseCorrection } from "../src/lib/courseRecon";
import { matchResultFor } from "../src/lib/cupState";

export function cupCourseCorrect(state: any, data: any, by: string): { ok: true; correction: CourseCorrection } | { ok: false; error: string } {
  const sid = String(data?.snapshotId || "");
  // P13 — routine correction: who, when and the values are recorded; a note is optional. On a Cup that is already final
  // it changes the official record, so it still says why.
  const given = String(data?.reason || "").trim().slice(0, 200);
  if (state?.finalizedAt && given.length < 3) return { ok: false, error: "reason-required" };
  const snap = state.courses?.[sid];
  if (!snap) return { ok: false, error: "no-snapshot" };
  // Validate against the CURRENT effective card (earlier corrections included), so "from" is what golfers saw.
  const cur = applyCorrections(snap, state.courseCorrections, sid);
  const v = validateCorrection(cur, Array.isArray(data?.holes) ? data.holes : []);
  if (!v.ok) return v;
  const reason = given || `Card corrected: ${v.holes.map((h) => `hole ${h.num} ${h.field} ${h.from ?? "none"} to ${h.to}`).join(", ")}`.slice(0, 200);
  const impact = correctionImpact(state, sid, v.holes, (st, mt) => matchResultFor(st, mt));
  const correction: CourseCorrection = {
    id: "cc_" + Math.random().toString(36).slice(2, 9), at: Date.now(), by: String(by || "commissioner").slice(0, 60), reason,
    evidence: data?.evidence ? String(data.evidence).slice(0, 300) : null, snapshotId: sid, holes: v.holes, impact,
  };
  state.courseCorrections = [...(state.courseCorrections || []), correction].slice(-40);
  state.audit = [...(state.audit || []), ...v.holes.map((h) => ({ ts: correction.at, matchId: "", slot: "course:" + h.field, hole: h.num, from: h.from, to: h.to, reason }))].slice(-60);
  return { ok: true, correction };
}
