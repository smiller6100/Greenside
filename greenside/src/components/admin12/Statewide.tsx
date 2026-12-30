// Statewide Imports: every golf course OpenStreetMap has in a state, with what GS2 has of it. The state is read course by course and can stop and carry on
// at any time. Reading lists; a course enters GS2 only when an administrator opens it, as a draft, and publishes it.
import { useRefresh } from "../../lib/refresh";
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Tile, go } from "./shared";
import { osmSay } from "../../lib/courseReady";
import Prepared from "./Prepared";
const LEFT: [string, string, (r: any) => any][] = [["next", "To finish", (r) => r.st === "done" && !(r.card && (r.map || r.geo === "none"))], ["card", "Needs a scorecard", (r) => r.st === "done" && !r.card], ["part", "Needs mapping", (r) => r.st === "done" && r.geo !== "complete" && !r.map], ["held", "Shapes to check", (r) => r.held], ["twice", "Possible duplicates", (r) => r.twice || !r.name], ["failed", "Not read", (r) => r.st === "failed"], ["gs2", "In GS2", (r) => r.cid], ["all", "All", () => true]];
/** Courses golfers play come first; then what is nearest to done: every hole drawn, then the most holes drawn, then the ones to draw by hand. */
const nearDone = (r: any) => (r.map || r.geo === "complete" ? 100 : r.geo === "layouts" ? 90 : r.geo === "partial" ? 10 + Math.min(18, Number(r.drawn) || 0) : 0) + (r.card ? 5 : 0);
export default function Statewide({ adminKey, onChanged }: { adminKey: string; onChanged: () => void }) {
  const first = () => new URLSearchParams(location.hash.split("?")[1] || "").get("state") || "wi";
  const [st, setSt] = useState(first), [job, setJob] = useState<any>(null), [rows, setRows] = useState<any[]>([]), [running, setRunning] = useState(false), [left, setLeft] = useState("next"), [more, setMore] = useState(40), [open, setOpen] = useState(""), [msg, setMsg] = useState(""), live = useRef(false);
  const ask = async (action: string, body?: any): Promise<any> => { const r = await fetch(`/api/admin/osm-import?region=${st}${action ? `&action=${action}` : ""}`, body === undefined ? { headers: { "x-admin-key": adminKey } } : { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify(body) }); if (!r.ok) throw new Error("http"); return r.json(); };
  const load = async () => { try { const j = await ask(""); setJob((p: any) => ({ ...j, states: j.states || p?.states })); setRows(Array.isArray(j.rows) ? j.rows : []); } catch { /* the last answer stays */ } };
  useRefresh(load);
  useEffect(() => { setRows([]); setJob((p: any) => (p ? { states: p.states } : null)); void load(); return () => { live.current = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [st]);
  const run = async (action: "start" | "resume") => {
    if (live.current) return; live.current = true; setRunning(true); let bad = 0; const states = job?.states;
    try { let j: any = await ask(action, action === "start" ? { region: st } : {}); setJob({ ...j, states }); if (action === "start") setRows([]);
      while (live.current && j?.status === "running") { await new Promise((r) => setTimeout(r, 1500)); if (!live.current) break;
        try { j = await ask("step", {}); bad = 0; setJob({ ...j, states }); if (j.row) setRows((l) => (l.length ? l.map((x) => (x.id === j.row.id ? { ...x, ...j.row } : x)) : l)); else await load(); } catch { if (++bad >= 5) break; } }
      await load(); } catch { setMsg("The reading could not go on. Check the connection."); }
    live.current = false; setRunning(false); };
  const stop = async () => { live.current = false; try { const j = await ask("cancel"); setJob((p: any) => ({ ...j, states: p?.states })); } catch { /* */ } setRunning(false); };
  const pick = async (r: any) => { if (r.cid) { go(`course/${r.cid}/overview?from=state.${st}`); return; } if (open) return; setOpen(r.id); setMsg("");
    try { const c: any = await (await fetch("/api/admin/courses/create", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ osm: r.id }) })).json(); if (c.ok) { onChanged(); go(`course/${c.id}/overview?from=state.${st}`); } else setMsg(`${r.name || "That course"} could not be opened: the map service did not answer. Try again.`); } catch { setMsg("That course could not be opened. Check the connection."); } finally { setOpen(""); } };
  const c = job?.counts, on = LEFT.find((x) => x[0] === left)!, shown = rows.filter(on[2]).sort((a, b) => (b.plays || 0) - (a.plays || 0) || nearDone(b) - nearDone(a)), going = job?.status === "running" || job?.status === "stopped", nm = (job?.states || []).find((s: any) => s.id === st)?.name || "Wisconsin";
  return (
    <div data-testid="cda-imports">
      <div className="cda-h"><h1>Statewide Imports</h1><select className="stw-pick" aria-label="State" value={st} disabled={running} onChange={(e) => { setSt(e.target.value); try { history.replaceState(null, "", `#/admin/imports?state=${e.target.value}`); } catch { /* */ } }}>{(job?.states || [{ id: "wi", name: "Wisconsin" }]).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      {c && <div className="cda-tiles" data-testid="stw-counts"><Tile n={c.found} label="Courses found" /><Tile n={c.known} label="In GS2" /><Tile n={c.mapped} label="Mapped" /><Tile n={c.card} label="Playable" /><Tile n={c.verified} label="Verified" /><Tile n={c.needCard} label="Need a scorecard" /><Tile n={c.needMap} label="Need mapping" /><Tile n={c.twice + (c.found - c.named)} label="Duplicate or unnamed" /><Tile n={c.failed} label="Not read" tone={c.failed ? "warn" : ""} /></div>}
      <div className="stw-run">{running ? <button className="ghostbtn" onClick={() => void stop()}>Stop</button> : <button className={!c || going ? "primary" : "ghostbtn"} disabled={!job} onClick={() => void run(!c ? "start" : going || c.failed ? "resume" : "start")}>{!c ? `Read ${nm}` : going ? "Continue" : c.failed ? "Ask again for those not read" : "Read again"}</button>}
        {c && <span role="status">{running ? "Reading" : job.status === "done" ? "Done" : "Stopped"} · {c.read} of {c.found}{running && job.lastMessage ? ` · ${job.lastMessage}` : ""}</span>}</div>
      {msg && <p className="err" role="alert">{msg}</p>}
      <Prepared st={st} adminKey={adminKey} onChanged={() => { onChanged(); void load(); }} />
      {rows.length > 0 && <>
        <div className="cda-filters" role="group" aria-label="Which courses">{LEFT.map(([k, label, f]) => <button key={k} className={left === k ? "on" : ""} aria-pressed={left === k} onClick={() => { setLeft(k); setMore(40); }}>{label} <i>{rows.filter(f).length}</i></button>)}</div>
        <div className="cda-list" role="list">{shown.slice(0, more).map((r) => { const s = osmSay(r); return <button key={r.id} role="listitem" className="cda-row" data-osm={r.id} disabled={!!open} onClick={() => void pick(r)}><span className="cda-row-main"><b>{r.name || "Unnamed course"}</b><span className="cda-row-sub">{[r.st === "todo" ? "Not read yet" : r.st === "failed" ? r.why : r.held ? `${r.held} shape${r.held > 1 ? "s" : ""} to check` : "", r.twice ? "Drawn twice, or inside another of the same name" : "", r.plays ? `Played ${r.plays} times` : ""].filter(Boolean).join(" · ")}</span></span>
          <span className="cda-chips">{open === r.id ? <span className="cda-chip"><span className="spin xs" /> Opening…</span> : <>{r.st === "done" && s && <span className={`cda-chip ${s[1]}`}>{s[0]}</span>}{r.st === "done" && <span className={`cda-chip ${r.card ? "ok" : "warn"}`}>{r.card ? "Scorecard" : "No scorecard"}</span>}{r.cid && <span className="cda-chip">{r.draft ? "Started" : r.off ? "Archived" : "In GS2"}</span>}</>}</span><ChevronRight size={18} className="cda-row-go" aria-hidden /></button>; })}</div>
        {shown.length > more && <button className="ghostbtn" onClick={() => setMore(more + 100)}>Show more ({shown.length - more})</button>}
        {!shown.length && <p className="hint left">None.</p>}
      </>}
    </div>
  );
}
