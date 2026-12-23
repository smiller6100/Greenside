// P12R3 — an earlier map of this ground exists under an older (name / coordinate) key and has not been assigned to this
// course. Golfers are shown it as unverified geometry; nothing is copied until an administrator assigns it. The
// assignment is the existing audited route (POST /api/admin/courses/claimmap): the server states the sentence to type,
// refuses over an existing map and records who and why. Self-contained: it reads the workspace's `mapview` answer.
import { useState } from "react";
import { askText } from "../ui/ask9";

export default function EarlierMap({ adminKey, courseId, layout, view, onChanged }: { adminKey: string; courseId: string; layout: string | null; view: any; onChanged: () => void }) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  const e = view?.earlier || null;
  if (!e || view?.saved) return msg ? <p className="mw-msg" role="status" data-testid="mw-earlier-msg">{msg}</p> : null;
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const call = async (body: any) => { try { return await (await fetch("/api/admin/courses/claimmap", { method: "POST", headers: H, body: JSON.stringify({ id: courseId, layout, sourceKey: e.key, ...body }) })).json() as any; } catch { return { ok: false, error: "network" }; } };
  const assign = async () => {
    setBusy(true); setMsg("");
    let d = await call({}); let confirm = "", by = "";
    for (let i = 0; i < 3 && !d.ok; i++) {
      if (d.error === "confirm-required" && d.expected) {
        const t = await askText(`Assigning copies the earlier ${e.holes}-hole map to this course. Type the sentence below exactly to confirm which course it belongs to.\n\n${d.expected}`, { title: "Assign earlier map", placeholder: d.expected, required: true, confirmLabel: "Assign" });
        if (t == null) { setBusy(false); return; } confirm = t.trim();
      } else if (d.error === "by-required") {
        const t = await askText("Who is assigning this map? It is kept in the course's map history.", { title: "Assign earlier map", placeholder: "Your name", required: true, confirmLabel: "Assign" });
        if (t == null) { setBusy(false); return; } by = t.trim();
      } else break;
      d = await call({ confirm, by });
    }
    setBusy(false);
    setMsg(d.ok ? `The earlier map is now this course's map${d.verified ? " (verified)" : ""}. The earlier entry is unchanged.` : d.message || (d.error === "confirm-required" ? "The sentence did not match. Nothing was copied." : d.error === "assigned" ? "That map is already assigned to another course." : d.error === "stamped-other-course" ? "That map was made for another course; it cannot be assigned here." : d.error === "network" ? "That did not go through. Check the connection." : "The map could not be assigned."));
    if (d.ok) onChanged();
  };
  return (
    <div className="mw-suggest" data-testid="mw-earlier">
      <span>An earlier map of this ground ({e.holes} hole{e.holes === 1 ? "" : "s"}{e.verified ? ", verified" : ""}{e.status && e.status !== "unknown" ? `, scorecard check: ${e.status === "ok" ? "fits" : e.status === "review" ? "some holes to check" : "does not match"}` : ""}) is stored under an older key and is not assigned to this course. Golfers see it as unverified.</span>
      <button className="ghostbtn" disabled={busy} onClick={() => void assign()} data-testid="mw-earlier-go">{busy ? "Assigning…" : "Assign it to this course"}</button>
      {msg && <span role="status" data-testid="mw-earlier-msg">{msg}</span>}
    </div>
  );
}
