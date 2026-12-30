// Find a Course: one search over GS2 and OpenStreetMap. Whatever is picked opens in the same Course Workspace; a course that is only on the map is
// started as a draft golfers do not see. What the map has of a course is read when it is not known yet, one course at a time.
import { useEffect, useRef, useState } from "react";
import { Search, X, ChevronRight, Plus } from "lucide-react";
import { Chips, go, type Row } from "./shared";
import { osmSay } from "../../lib/courseReady";

export default function FindCourse({ adminKey, list, counts, onChanged }: { adminKey: string; list: Row[] | null; counts: any; onChanged: () => void }) {
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const [q, setQ] = useState(() => { try { return sessionStorage.getItem("gs2_find_course") || ""; } catch { return ""; } }), [d, setD] = useState<any>(null), [busy, setBusy] = useState<"" | "map">(""), [msg, setMsg] = useState(""), [making, setMaking] = useState("");
  const [look, setLook] = useState<Record<string, any>>({}), [hand, setHand] = useState(false), [f, setF] = useState({ name: "", where: "", at: "" }), turn = useRef(0), wait = useRef<any>(0), box = useRef<HTMLInputElement>(null);
  const ask = async (map: boolean) => {
    const w = q.trim(), n = ++turn.current; if (w.length < 2) { setD(null); return; } if (map) { clearTimeout(wait.current); setBusy("map"); } setMsg("");
    try { const r: any = await (await fetch(`/api/admin/courses/find?q=${encodeURIComponent(w)}${map ? "&map=1" : ""}`, { headers: H })).json(); if (n !== turn.current) return; if (r.ok) setD({ ...r, q: w, map }); else setMsg("The search did not answer. Try again."); }
    catch { if (n === turn.current) setMsg("The search did not answer. Check the connection."); } finally { if (n === turn.current) setBusy(""); }
  };
  useEffect(() => { try { sessionStorage.setItem("gs2_find_course", q); } catch { /* */ } turn.current++; setBusy(""); if (q.trim().length < 2) { setD(null); return; } wait.current = setTimeout(() => void ask(false), 250); return () => clearTimeout(wait.current); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [q, adminKey]);
  // a course found on the map says how much of it is drawn: read one after the other, the first few only
  useEffect(() => { let on = true; const want = (d?.osm || []).filter((r: any) => !osmSay(r)).slice(0, 5);
    void (async () => { for (const r of want) { if (!on) return; if (look[r.id]) continue; try { const x: any = await (await fetch(`/api/admin/courses/osmlook?id=${encodeURIComponent(r.id)}`, { headers: H })).json(); if (!on) return; setLook((l) => ({ ...l, [r.id]: x.ok ? { holes: x.holes, whole: x.whole } : { gone: true } })); } catch { return; } } })();
    return () => { on = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [d]);
  const create = async (body: any, key: string) => {
    if (making) return; setMaking(key); setMsg("");
    try { const r: any = await (await fetch("/api/admin/courses/create", { method: "POST", headers: H, body: JSON.stringify(body) })).json();
      if (r.ok) { onChanged(); go(`course/${r.id}/overview?from=find`); return; }
      setMsg(r.error === "name-required" ? "Give the course a name." : r.error === "unavailable" ? "The map service did not answer. Try again in a moment." : r.error === "not-found" ? "That course is no longer on OpenStreetMap." : "The course could not be started."); }
    catch { setMsg("The course could not be started. Check the connection."); } finally { setMaking(""); }
  };
  const byHand = () => { const p = f.at.split(/[ ,;]+/).map(Number), ok = p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180; if (f.at.trim() && !ok) { setMsg("Write the location as two numbers, like 43.0731, -89.4012, or leave it empty and set it on the map."); return; } void create({ name: f.name.trim(), where: f.where.trim(), ...(ok ? { lat: p[0], lng: p[1] } : {}) }, "hand"); };
  const drafts = (list || []).filter((c) => c.draft).slice(0, 8), none = d && !d.courses.length && !(d.osm || []).length;
  return (
    <div data-testid="cda-find" className="fnd">
      <div className="cda-h"><h1>Find a Course</h1></div>
      <form className="fnd-form" role="search" onSubmit={(e) => { e.preventDefault(); void ask(true); }}>
        <div className="cda-search"><Search size={18} aria-hidden /><input ref={box} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Course or town" aria-label="Find a course in GS2 or on OpenStreetMap" autoComplete="off" />{q && <button type="button" className="cda-icon sm" onClick={() => { setQ(""); box.current?.focus(); }} aria-label="Clear search"><X size={16} /></button>}</div>
        <button className="primary" disabled={q.trim().length < 2 || !!busy}>{busy ? "Searching…" : "Search"}</button>
      </form>
      {msg && <p className="err" role="alert">{msg}</p>}
      {d && <div className="cda-list" role="list" data-testid="find-results">
        {d.courses.map((c: any) => <button key={c.id} role="listitem" className="cda-row" data-course={c.id} onClick={() => go(`course/${c.id}/overview?from=find`)}>
          <span className="cda-row-main"><b>{c.name}</b><span className="cda-row-sub">{[c.where, c.holes ? c.layout : ""].filter(Boolean).join(" · ")}</span></span><Chips c={c} /><ChevronRight size={18} className="cda-row-go" aria-hidden /></button>)}
        {(d.osm || []).map((r: any) => { const s = osmSay({ ...r, ...(look[r.id] || {}) }), reading = !s && !look[r.id]?.gone; return <button key={r.id} role="listitem" className="cda-row" data-osm={r.id} disabled={!!making} onClick={() => void create({ osm: r.id }, r.id)}>
          <span className="cda-row-main"><b>{r.name}</b><span className="cda-row-sub">{r.where}</span></span>
          <span className="cda-chips">{making === r.id ? <span className="cda-chip"><span className="spin xs" /> Opening…</span> : <><span className="cda-chip">Not in GS2 yet</span>{s ? <span className={`cda-chip ${s[1]}`}>{s[0]}</span> : reading ? <span className="cda-chip">On OpenStreetMap</span> : null}</>}</span><ChevronRight size={18} className="cda-row-go" aria-hidden /></button>; })}
      </div>}
      {d?.unavailable && <p className="hint left" role="status">OpenStreetMap did not answer. Only courses in GS2 are shown.</p>}
      {none && !busy && <p className="hint left" role="status">{d.map ? "No course of that name in GS2 or on OpenStreetMap." : "Not in GS2. Press Search to look on OpenStreetMap."}</p>}
      {!hand ? <button className="cda-link tap fnd-hand" onClick={() => { setHand(true); setF((x) => ({ ...x, name: x.name || (none ? q.trim() : "") })); }}><Plus size={16} aria-hidden /> Add a course by hand</button> : (
        <form className="cda-panel fnd-new" data-testid="find-new" onSubmit={(e) => { e.preventDefault(); byHand(); }}>
          <h2>New course</h2>
          <label>Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} /></label>
          <label>Town and state<input value={f.where} onChange={(e) => setF({ ...f, where: e.target.value })} placeholder="Madison, WI" maxLength={120} /></label>
          <label>Location (optional)<input value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} placeholder="43.0731, -89.4012" inputMode="text" /></label>
          <div className="fnd-acts"><button className="primary" disabled={!f.name.trim() || !!making}>{making === "hand" ? "Starting…" : "Start this course"}</button><button type="button" className="ghostbtn" onClick={() => setHand(false)}>Cancel</button></div>
        </form>)}
      {!d && drafts.length > 0 && <><h2>Not published yet</h2><div className="cda-list" role="list" data-testid="find-drafts">{drafts.map((c) => <button key={c.id} role="listitem" className="cda-row" data-course={c.id} onClick={() => go(`course/${c.id}/overview?from=find`)}><span className="cda-row-main"><b>{c.name}</b><span className="cda-row-sub">{[c.where, c.holes ? c.layout : ""].filter(Boolean).join(" · ")}</span></span><Chips c={c} /><ChevronRight size={18} className="cda-row-go" aria-hidden /></button>)}</div></>}
      {!d && counts && <div className="cda-tiles fnd-sum">
        <button className="cda-tile" onClick={() => go("courses")}><b>{counts.courses}</b><span>Courses in GS2</span></button>
        <button className="cda-tile" onClick={() => go("courses?f=playable")}><b>{(list || []).filter((c) => !c.archived && !c.draft && (c.card.level === "complete" || c.card.level === "verified") && (c.map.status === "complete" || c.map.status === "verified") && c.map.assoc !== "mismatch").length}</b><span>Complete scorecard and map</span></button>
        <button className={`cda-tile ${counts.needsReview ? "warn" : ""}`} onClick={() => go("review")}><b>{counts.needsReview}</b><span>Need review</span></button>
      </div>}
    </div>
  );
}
