// WS-SV — whole-record validation for client-authored rounds (historical entry / scorecard import) and for a
// league filing. Uses the shared rule in src/lib/statValidity.ts.
import { unresolvedCells, type UnresolvedCell } from "../src/lib/statValidity.ts";

export type SvCell = UnresolvedCell & { pid: string };

// Every unresolved cell of every golfer on a card (`scores`/`stats` keyed by player id, then hole).
export function svCardIssues(rec: any, only?: string[] | null): SvCell[] {
  const out: SvCell[] = [];
  const stats = rec?.stats || {}; const scores = rec?.scores || {};
  for (const pid of Object.keys(stats)) {
    if (only && !only.includes(pid)) continue;
    for (const c of unresolvedCells(scores[pid] || {}, stats[pid] || {})) out.push({ pid, ...c });
  }
  return out;
}

// Cells that are invalid in `snap` and NOT identically present in `existing` (an edit introduced them).
export function svNewlyInvalid(snap: any, existing: any): SvCell[] {
  const prev = new Set(svCardIssues(existing).map((c) => `${c.pid}|${c.hole}|${c.strokes}|${c.putts}`));
  return svCardIssues(snap).filter((c) => !prev.has(`${c.pid}|${c.hole}|${c.strokes}|${c.putts}`)).slice(0, 40);
}
