import { useEffect, useState } from "react";
import { History, MapPinned, ShieldCheck } from "lucide-react";

// LGCID — course QA: assign an earlier saved map to this course explicitly (admin only). WS-CID keys saved maps by the
// immutable catalog id; an earlier map stored under a coordinate or a course name is copied automatically only when it
// can belong to this course and no other. When that copy is refused (two courses at one facility, an unidentified map,
// a renamed course), the admin decides here:
//   1. pick the layout (whole course, or a nine combination at a 27/36-hole facility)
//   2. pick one earlier map; each shows where it was stored (coordinate or name key, distance), source, who/when,
//      hole count, verified, which course it is stamped for or already assigned to, and why the automatic copy refused it
//   3. type the identity sentence "This map is <Course> (<layout>)" and your name
// A layout that already has its own map (verified or not) is never overwritten: it is shown, and assignment is refused.
// Every attempt, applied or refused, is kept in the history below.
const when = (t: number | null) => (t ? new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "date unknown");
export default function MapClaimPanel({ id, adminKey, onAssigned }: { id: string; adminKey: string; onAssigned: () => void }) {
  const [open, setOpen] = useState(false);
  const [layout, setLayout] = useState<string>("");
  const [d, setD] = useState<any>(null);
  const [pick, setPick] = useState("");
  const [typed, setTyped] = useState(""); const [by, setBy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async (lay = layout) => {
    try {
      const r = await fetch(`/api/admin/courses/mapcandidates?id=${encodeURIComponent(id)}${lay ? `&layout=${encodeURIComponent(lay)}` : ""}`, { headers: { "x-admin-key": adminKey } });
      const j: any = await r.json(); setD(j.ok ? j : null);
    } catch { setD(null); }
  };
  useEffect(() => { if (open) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [open, layout, id]);
  const assign = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/admin/courses/claimmap", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id, layout: layout || null, sourceKey: pick, confirm: typed.trim(), by: by.trim() }) });
      const j: any = await r.json();
      if (j.ok) { setMsg({ ok: true, text: `Assigned: ${d.confirmText.replace(/^This map is /, "")} now uses the earlier map${j.verified ? " (verified)" : ""}. The earlier entry is unchanged.` }); setTyped(""); setPick(""); onAssigned(); }
      else setMsg({ ok: false, text: j.message || (j.error === "assigned" ? `That map is already assigned to ${j.to}.` : j.error === "stamped-other-course" ? "That map was made for another course; it can't be assigned here." : j.error === "no-source" ? "That earlier map no longer exists." : "Couldn't assign that map.") });
    } catch { setMsg({ ok: false, text: "Couldn't assign that map." }); }
    setBusy(false); load();
  };
  if (!open) return <button className="ghostbtn sm mcp-open" onClick={() => setOpen(true)}><MapPinned size={13} /> Earlier maps for this course</button>;
  if (!d) return <div className="mcp" data-testid="map-claim"><span className="spin xs" /> Loading earlier maps…</div>;
  const cands: any[] = d.candidates || [];
  const ready = !!pick && typed.trim() === d.confirmText && by.trim().length >= 2 && !d.existing;
  return (
    <div className="mcp" data-testid="map-claim">
      <div className="cqa-h">Assign an earlier map</div>
      <label className="mcp-f"><span>Layout</span>
        <select aria-label="Layout" value={layout} onChange={(e) => { setLayout(e.target.value); setPick(""); setTyped(""); setMsg(null); }}>
          {d.layouts.map((l: any) => <option key={l.layout || ""} value={l.layout || ""}>{d.course.name} · {l.label}</option>)}
        </select>
      </label>
      {d.existing && (
        <div className={`mcp-exist ${d.existing.verified ? "v" : ""}`} data-testid="map-claim-existing">
          {d.existing.verified ? <ShieldCheck size={13} /> : null}
          This layout already has its own map: {d.existing.verified ? "verified, " : ""}{d.existing.provenance || "saved"} v{d.existing.version}, {d.existing.holes} holes, updated {when(d.existing.updated)}.
          {" "}{d.existing.verified ? "A verified map is never replaced." : "An assignment never overwrites it."}
        </div>
      )}
      {cands.length === 0 && <div className="cqa-row cqa-info">No earlier maps are stored within 1.5 km of this course.</div>}
      <div className="mcp-list" role="radiogroup" aria-label="Earlier maps">
        {cands.map((c) => (
          <label key={c.key} className={`mcp-c ${pick === c.key ? "on" : ""} ${d.existing ? "dis" : ""}`}>
            <input type="radio" name={`mcp-${id}`} disabled={!!d.existing || c.assignedTo.length > 0 || (c.stampedFor && c.stampedFor.cid !== id)} checked={pick === c.key} onChange={() => setPick(c.key)} />
            <span className="mcp-cb">
              <b>{c.keyedBy.kind === "name" ? `Stored under the name "${c.keyedBy.name}"` : "Stored under a coordinate only"}</b>
              <span>{c.keyedBy.coord} · {c.distanceM} m from the course</span>
              <span>{c.provenance}{c.name && c.name !== "osm" ? ` · mapped as "${c.name}"` : ""}{c.osmName ? ` · OSM boundary "${c.osmName}"` : ""} · {when(c.updated)} · {c.holes} holes · v{c.version} · {c.verified ? "verified" : "not verified"}</span>
              {c.stampedFor && <span>Made for course {c.stampedFor.cid}{c.stampedFor.layout ? ` (${c.stampedFor.layout})` : ""}</span>}
              {c.assignedTo.length > 0 && <span>Already assigned to {c.assignedTo.join(", ")}</span>}
              <span className={c.autoOk ? "cqa-ok" : "mcp-why"}>Automatic copy: {c.autoOk ? "would copy on the next round here" : `refused (${c.auto})`}</span>
            </span>
          </label>
        ))}
      </div>
      {cands.length > 0 && !d.existing && (
        <div className="mcp-confirm">
          <span>To confirm, type: <b data-testid="map-claim-expected">{d.confirmText}</b></span>
          <input aria-label="Confirm course and layout" value={typed} placeholder={d.confirmText} onChange={(e) => setTyped(e.target.value)} />
          <input aria-label="Your name" value={by} placeholder="Your name (kept in the history)" maxLength={60} onChange={(e) => setBy(e.target.value)} />
          <button className="ghostbtn sm" disabled={!ready || busy} onClick={assign}>Assign this map</button>
          <span className="cqa-info">Copies the map to this layout only. The earlier entry is not changed or deleted.</span>
        </div>
      )}
      {msg && <div className={`cqa-row ${msg.ok ? "cqa-ok" : "cqa-err"}`} role={msg.ok ? "status" : "alert"}>{msg.text}</div>}
      {(d.audit || []).length > 0 && (
        <>
          <div className="cqa-h"><History size={12} /> Map assignment history</div>
          {d.audit.map((a: any, k: number) => <div key={k} className="cqa-row cqa-info">{new Date(a.at).toLocaleString()} · {a.by} · {a.op === "claim" ? "assigned" : "refused"} {a.source} → {a.key}{a.detail ? ` · ${a.detail}` : ""}</div>)}
        </>
      )}
    </div>
  );
}
