// P12R3 — which OpenStreetMap loop is which nine. Shown only where the ground holds several loops (27 / 36-hole
// properties) or an assignment already exists. The administrator picks a loop for each of the course's nines (or for
// the whole course when it has no named nines); the server re-reads the loop from OpenStreetMap, stores the choice with
// who and why, and golfers playing those nines are then served those loops. An assignment never passes the scorecard
// check by itself: the selection is still judged against the card before it is shared. Self-contained.
import { useCallback, useEffect, useState } from "react";
import { askText } from "../ui/ask9";

type Loop = { key: string; label: string; holes: number; missing?: number[] };
type Link = { nine: string; loop: string; label: string; by: string; at: number; reason: string; current: boolean | null };

export default function LoopAssign({ adminKey, courseId, onChanged }: { adminKey: string; courseId: string; onChanged: () => void }) {
  const [d, setD] = useState<any>(null); const [pick, setPick] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(""); const [msg, setMsg] = useState("");
  const load = useCallback(async () => { try { setD(await (await fetch(`/api/admin/courses/looplinks?id=${encodeURIComponent(courseId)}`, { headers: { "x-admin-key": adminKey } })).json()); } catch { setD(null); } }, [adminKey, courseId]);
  useEffect(() => { void load(); }, [load]);
  const loops: Loop[] = Array.isArray(d?.loops) ? d.loops.filter((l: Loop) => l.key) : []; const links: Link[] = Array.isArray(d?.links) ? d.links : [];
  if (!d?.ok || (loops.length < 2 && !links.length)) return null;
  const post = async (body: any) => { try { return await (await fetch("/api/admin/courses/looplink", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id: courseId, ...body }) })).json() as any; } catch { return { ok: false, error: "network" }; } };
  const say = (r: any, done: string) => setMsg(r.ok ? done : r.message || (r.error === "loop-in-use" ? "That loop is already assigned to another nine of this course." : r.error === "unknown-loop" ? "That loop is no longer mapped here. Reload and choose again." : r.error === "reason-required" ? "A reason is needed. Nothing was changed." : r.error === "network" ? "That did not go through. Check the connection." : "The assignment could not be saved."));
  const act = async (nine: string, label: string, loop: string | null) => {
    const lp = loops.find((l) => l.key === loop);
    const reason = await askText(loop ? `${label} will be served as "${lp?.label || loop}". How do you know this is the right loop? It is kept in the course's map history.` : `Remove the loop assigned to ${label}? Say why. It is kept in the course's map history.`, { title: loop ? "Assign loop" : "Remove assignment", placeholder: "e.g. checked against the club's course guide", required: true, confirmLabel: loop ? "Assign" : "Remove" });
    if (reason == null) return;
    setBusy(nine || "*"); setMsg("");
    const r = await post(loop ? { nine, loop, reason: reason.trim() } : { nine, remove: true, reason: reason.trim() });
    setBusy(""); say(r, loop ? `${label} is now "${lp?.label || loop}".` : `${label} is no longer assigned to a loop.`);
    if (r.ok) { await load(); onChanged(); }
  };
  return (
    <section className="cfr lpa" data-testid="mw-loops" aria-label="Loops on this ground">
      <h3>Loops on this ground</h3>
      <p className="tiny muted">OpenStreetMap has {loops.length} loop{loops.length === 1 ? "" : "s"} here{d.osmName ? ` (${d.osmName})` : ""}. Say which loop each {d.nines.length > 1 ? "nine" : "course"} is. The selection is still checked against the scorecard before golfers share it.</p>
      <div className="cfr-rows">
        {(d.nines as { nine: string; label: string }[]).map((n) => { const cur = links.find((l) => l.nine === n.nine); const val = pick[n.nine] ?? cur?.loop ?? "";
          return (
            <div className="cfr-row" key={n.nine || "*"} data-testid={`mw-loop-${n.nine || "course"}`}>
              <b>{n.label}</b>
              <select aria-label={`Loop for ${n.label}`} value={val} onChange={(e) => setPick({ ...pick, [n.nine]: e.target.value })} data-testid={`mw-loop-pick-${n.nine || "course"}`}>
                <option value="">Not assigned</option>
                {loops.map((l) => <option key={l.key} value={l.key}>{l.label} ({l.holes} hole{l.holes === 1 ? "" : "s"}{l.missing && l.missing.length ? `, missing ${l.missing.join(", ")}` : ""})</option>)}
              </select>
              {cur && <span className="tiny muted" data-testid={`mw-loop-cur-${n.nine || "course"}`}>{cur.current === false ? "Out of date: this loop changed in OpenStreetMap. Choose it again." : `Assigned by ${cur.by}`}</span>}
              <button className="ghostbtn" disabled={!!busy || !val || (val === cur?.loop && cur?.current !== false)} onClick={() => void act(n.nine, n.label, val)} data-testid={`mw-loop-go-${n.nine || "course"}`}>{busy === (n.nine || "*") ? "Saving…" : "Assign"}</button>
              {cur && <button className="ghostbtn" disabled={!!busy} onClick={() => void act(n.nine, n.label, null)} data-testid={`mw-loop-rm-${n.nine || "course"}`}>Remove</button>}
            </div>); })}
      </div>
      {msg && <p className="mw-msg" role="status" data-testid="mw-loop-msg">{msg}</p>}
    </section>
  );
}
