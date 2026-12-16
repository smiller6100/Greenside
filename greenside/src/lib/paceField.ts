// F — shared field adapter: one org-board round (state + positions + recorded progression) → per-group pace
// rows. PURE (no React / fetch / clock). Used by the Worker's public TV route (so the public payload is built
// server-side and never needs names, codes or coordinates on the client) and by the staff views, so every
// surface computes the same verdict from the same inputs.
import { computePace, roundPaceInputs, type PaceSettings, type GpsEvidence, type GroupProg } from "./pace";

export type FieldRound = { code: string; name?: string; startsAt?: number | null; state?: any; positions?: Record<string, any>; progress?: Record<string, GroupProg> | null };
export type FieldRow = { key: string; groupId: string; label: string; thru: number; done: boolean; holes: number; gps: GpsEvidence; members: any[]; eventCode: string; eventName: string };

export const groupKey = (code: string, group: string) => `${code}:${group}`;

// Holes scored per player (same rule as computeStandings' `thru`: course holes holding a score) and the
// group's latest GPS report. A team-scored group counts its team card too.
export function fieldGroupRows(rnd: FieldRound): FieldRow[] {
  const st = rnd.state || {};
  const course: any[] = Array.isArray(st.course) ? st.course : [];
  const nums = course.map((h: any, i: number) => Number(h?.num) || i + 1);
  const holes = course.length || 18;
  const scores = st.scores || {};
  const pos = rnd.positions || {};
  const byGroup: Record<string, any[]> = {};
  (Array.isArray(st.players) ? st.players : []).forEach((p: any) => { const g = p.group != null && p.group !== "" ? String(p.group) : "—"; (byGroup[g] ||= []).push(p); });
  return Object.keys(byGroup).sort((a, b) => (Number(a === "\u2014") - Number(b === "\u2014")) || ((Number(a) - Number(b)) || 0) || a.localeCompare(b)).map((g) => {
    const mem = byGroup[g];
    const played = (pid: string) => nums.filter((n) => scores?.[pid]?.[n] != null).length;
    const team = st.teamScores?.[g] ? nums.filter((n) => st.teamScores[g][n] != null).length : 0;
    const thru = Math.max(0, team, ...mem.map((p: any) => played(p.id)));
    let fix: any = null;
    for (const p of mem) { const f = pos[p.id]; if (f && Number.isFinite(Number(f.ts)) && (!fix || Number(f.ts) > Number(fix.ts))) fix = f; }
    return {
      key: groupKey(rnd.code, g), groupId: g, label: g === "—" ? "Group" : (st.groupNames?.[g] ? String(st.groupNames[g]) : `Group ${g}`),
      thru, done: thru >= holes && thru > 0, holes,
      gps: fix ? { hole: Number(fix.hole) || 0, ts: Number(fix.ts), acc: fix.acc ?? null } : null,
      members: mem, eventCode: rnd.code, eventName: rnd.name || st.courseName || rnd.code,
    };
  });
}

// Pace across every round on the board, computed once so groups from two outings on the same facility are
// spaced against each other.
export function computeField(rounds: FieldRound[], settings: PaceSettings, now: number) {
  const rows: FieldRow[] = [];
  const ins = rounds.flatMap((rnd) => {
    const r = fieldGroupRows(rnd); rows.push(...r);
    return roundPaceInputs(rnd, r.map((x) => ({ key: x.key, groupId: x.groupId, label: x.label, thru: x.thru, done: x.done, gps: x.gps })), settings, now);
  });
  const pace = computePace(ins, now, settings);
  return { rows, ...pace };
}
