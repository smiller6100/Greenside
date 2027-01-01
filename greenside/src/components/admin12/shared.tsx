// Pieces every section of Course Data Admin shares.
import { ChevronRight } from "lucide-react";
import { askText } from "../ui/ask9";
export type Row = any;
/** Start a course. An outline without a name on the map, and without a prepared scorecard that says it, is asked for one. null = the person closed the question. */
export async function startCourse(adminKey: string, body: any): Promise<any> {
  const r: any = await (await fetch("/api/admin/courses/create", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  if (r.error !== "name-required" || !body.osm || body.name) return r;
  const name = (await askText("", { title: "The map has no name for this course", label: "Name", line: 120, required: true, confirmLabel: "Open" }))?.trim(); return name ? startCourse(adminKey, { ...body, name }) : null;
}
export const go = (p: string) => { location.hash = `#/admin${p ? "/" + p : ""}`; };
// the same four words for a scorecard and for a map (src/lib/cardLevel.ts): nothing is called complete that is not
const CARD_TONE: Record<string, string> = { verified: "ok", complete: "ok", usable: "warn", attention: "bad" };
const CARD_WORD: Record<string, string> = { verified: "Scorecard verified", complete: "Scorecard complete", usable: "Scorecard usable", attention: "Scorecard needs attention" };
const MAP_CHIP: Record<string, [string, string]> = { verified: ["Map verified", "ok"], complete: ["Map complete", ""], partial: ["Map usable", "warn"], none: ["No map", "warn"] };
export const OP_LABEL: Record<string, string> = { "club-access-given": "Club linked to the course", "club-access-ended": "Club access ended", "admin-edit": "Map edited", "admin-verify": "Map verified", "admin-create": "Map started", "admin-replace": "Map replaced from OpenStreetMap", "admin-publish": "Map published", "admin-publish-override": "Map published with an override", "admin-restore": "Earlier map revision restored", "admin-restore-override": "Earlier map revision restored with an override", "conflict-resolve": "Scorecard conflict resolved", "conflict-reopen": "Scorecard conflict reopened", "course-archive": "Course archived", "course-restore": "Course restored", claim: "Earlier map assigned", "claim.refused": "Map assignment refused", "admin-action": "Admin change", "admin-grant": "Administrator added", "admin-revoke": "Administrator removed", "suggestion-accept": "Golfer pin accepted", "suggestion-dismiss": "Golfer pin dismissed", "suggestion-accept.refused": "Out-of-date golfer pin not accepted", "admin-pin": "Administrator pin", "loop-map": "Nine assigned to an OpenStreetMap loop", "loop-unmap": "Nine-to-loop assignment removed", "card-unit": "Scorecard unit recorded", "task-assigned": "Mapping task assigned", "task-unassigned": "Mapping task unassigned", "task-started": "Mapping task started", "task-stopped": "Mapping task paused", "task-resolved": "Mapping task resolved", "task-dismissed": "Mapping task dismissed", "task-reopened": "Mapping task reopened" };
export const when = (t: number) => { try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
export function Chips({ c }: { c: Row }) {
  const lv = c.card.level || "attention", mc = MAP_CHIP[c.map.status] || ["Map", ""], off = c.map.assoc === "mismatch";
  return (
    <span className="cda-chips">
      <span className={`cda-chip ${c.holes === 0 ? "warn" : CARD_TONE[lv]}`} data-level={lv}>{c.holes === 0 ? "No scorecard" : CARD_WORD[lv]}</span>
      {off ? <span className="cda-chip bad">Map needs attention</span> : <span className={`cda-chip ${mc[1]}`}>{mc[0]}{c.map.status === "partial" && c.map.holes != null ? ` ${c.map.holes}/${c.map.want}` : ""}</span>}
      {!c.located && <span className="cda-chip warn">No location</span>}
      {c.conflicts > 0 && <span className="cda-chip warn">Possible duplicate</span>}
      {c.draft && <span className="cda-chip" data-testid="chip-draft">Not published</span>}
      {c.archived && <span className="cda-chip">Archived</span>}
    </span>
  );
}

export function Tile({ n, label, to, tone }: { n: number | string; label: string; to?: string; tone?: string }) {
  const body = <><b>{n}</b><span>{label}</span></>;
  return to != null ? <button className={`cda-tile ${tone || ""}`} onClick={() => go(to)}>{body}<ChevronRight size={16} className="cda-tile-go" /></button> : <div className={`cda-tile ${tone || ""}`}>{body}</div>;
}

export function ActivityList({ rows, showCourse }: { rows: any[]; showCourse: boolean }) {
  if (!rows.length) return <p className="hint left">No changes recorded yet.</p>;
  return (
    <ul className="cda-activity">
      {rows.map((a, i) => (
        <li key={i}>
          <div><b>{OP_LABEL[a.op] || a.op}</b>{showCourse && a.course ? <button className="cda-link" onClick={() => a.courseId && go(`course/${a.courseId}/history`)}>{a.course}</button> : null}</div>
          <p>{a.reason}{a.evidence ? ` · ${a.evidence}` : ""}{a.changes ? ` · ${a.changes} change${a.changes > 1 ? "s" : ""}` : ""}</p>
          <span>{when(a.at)} · {String(a.by || "").startsWith("acct:") ? (a.byName || `Account ${String(a.by).slice(5, 13)}`) : String(a.by || "").startsWith("recovery-key") ? "Recovery password" : a.by}</span>
        </li>
      ))}
    </ul>
  );
}
