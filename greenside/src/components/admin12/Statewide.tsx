// Statewide Imports: every golf course OpenStreetMap has in a state, with what GS2 has of it. The list comes ready from the server (worker/preparedData.ts, made by
// tools/courses, no map server asked); a state without one is read course by course and can stop and carry on at any time. Reading lists; a course enters GS2 only when an administrator opens it, as a draft, and publishes it.
import { useRefresh } from "../../lib/refresh";
import { useEffect, useRef, useState } from "react";
import { ChevronRight, FilePlus2 } from "lucide-react";
import { go } from "./shared";
import { osmSay, toFinish } from "../../lib/courseReady";
import { SITE_SAY, STEPS, toSettle } from "../../lib/statewide";
import Prepared from "./Prepared";
import { preparedData } from "./preparedData";
// The numbers are the list's filters: each opens the courses it counts. What is left of the work, by kind, stands beside them.
const LEFT: [string, string, (r: any) => any][] = [["next", "To finish", toFinish], ["part", "Needs mapping", (r) => r.st === "done" && r.geo !== "complete" && !(r.nine && r.card) && !r.map], ["failed", "Map not read", (r) => r.st === "failed"]], PICK: [string, string, (r: any) => any][] = [...LEFT, ...STEPS.map((s): [string, string, (r: any) => any] => [s.k, s.label, s.is])];
/** Courses golfers play come first; then what is nearest to done: every hole drawn, then the most holes drawn, then the ones to draw by hand. */
const nearDone = (r: any) => (r.map || r.geo === "complete" ? 100 : r.nine ? 95 : r.geo === "layouts" ? 90 : r.lack ? 80 - r.lack.length : r.geo === "partial" ? 10 + Math.min(18, Number(r.drawn) || 0) : 0) + (r.card ? 5 : r.site === "card" ? 4 : 0);
const MAYBE = new Set(["failed"]); // shown only when there is one
export default function Statewide({ adminKey, onChanged }: { adminKey: string; onChanged: () => void }) {
  const first = () => new URLSearchParams(location.hash.split("?")[1] || "").get("state") || "wi";
  const [st, setSt] = useState(first), [job, setJob] = useState<any>(null), [rows, setRows] = useState<any[]>([]), [running, setRunning] = useState(false), [left, setLeft] = useState("next"), [more, setMore] = useState(40), [open, setOpen] = useState(""), [msg, setMsg] = useState(""), live = useRef(false), [focus, setFocus] = useState(""), [list, setList] = useState<any>(undefined); // undefined: not known yet whether this state has a ready list
  const ask = async (action: string, body?: any): Promise<any> => { const r = await fetch(`/api/admin/osm-import?region=${st}${action ? `&action=${action}` : ""}`, body === undefined ? { headers: { "x-admin-key": adminKey } } : { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify(body) }); if (!r.ok) throw new Error("http"); return r.json(); };
  const turn = useRef(0); // a slower answer about the state shown before is dropped
  const load = async () => { const n = ++turn.current; try { const j = await ask(""); if (n !== turn.current) return; setJob((p: any) => ({ ...j, states: j.states || p?.states })); setRows(Array.isArray(j.rows) ? j.rows : []); } catch { /* the last answer stays */ } };
  useRefresh(load);
  useEffect(() => { setRows([]); setJob((p: any) => (p ? { states: p.states } : null)); void load(); return () => { live.current = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [st]);
  useEffect(() => { let on = true; setList(undefined); void preparedData(adminKey, "list", st).then((l) => { if (on) setList(l); }).catch(() => { if (on) setList(null); /* the state can still be read */ }); return () => { on = false; }; }, [st]);
  const newer = !!list && (!job?.source || job.source.dataUntil < list.source.dataUntil), day = (d: string) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const take = async () => { if (live.current) return; live.current = true; setRunning(true); setMsg(""); try { const j = await ask("load", { region: st, area: list.area, source: list.source, rows: list.rows }); if (!j?.counts) throw new Error("no"); await load(); } catch { setMsg("The list could not be loaded. Try again."); } live.current = false; setRunning(false); };
  // A batch that was made ready elsewhere: scorecards, greens from photographs, a newer list. It is added to what is prepared; nothing is published by it.
  const file = useRef<HTMLInputElement>(null), [adds, setAdds] = useState(0);
  const addFile = async (f: File) => { if (live.current) return; live.current = true; setRunning(true); setMsg("");
    try { const b: any = await f.text().then((t) => JSON.parse(t)).catch(() => null), to = String(b?.state || ""), h = { "x-admin-key": adminKey, "content-type": "application/json" };
      if (b?.gs2 !== "course-batch") setMsg("That is not a GS2 course file.");
      else { const n = (b.cards?.length || 0) + (b.auto?.length || 0) + Object.keys(b.ground || {}).length; let j: any = { ok: true };
        if (n) j = await (await fetch("/api/admin/courses/prepared", { method: "POST", headers: h, body: JSON.stringify(b) })).json();
        if (j.ok && b.list) { const r = await fetch(`/api/admin/osm-import?region=${encodeURIComponent(to)}&action=load`, { method: "POST", headers: h, body: JSON.stringify({ region: to, area: b.list.area, source: b.list.source, rows: b.list.rows }) }); if (!r.ok) j = { ok: false }; }
        if (j.ok) { const c = (b.cards?.length || 0) + (b.auto?.length || 0); setMsg(c ? `${c} scorecard${c === 1 ? "" : "s"} added.` : "Added."); setAdds((x) => x + 1); if (to !== st) setSt(to); else await load(); }
        else setMsg(j.error === "bad-course" ? `Nothing was added: ${j.name || "one course"} cannot be read.` : "Nothing was added. Try again."); } }
    catch { setMsg("The file could not be added. Try again."); } live.current = false; setRunning(false); };
  const run = async (action: "start" | "resume") => {
    if (live.current) return; live.current = true; setRunning(true); let bad = 0; const states = job?.states;
    try { let j: any = await ask(action, action === "start" ? { region: st } : {}); setJob({ ...j, states }); if (action === "start") setRows([]);
      while (live.current && j?.status === "running") { await new Promise((r) => setTimeout(r, 1500)); if (!live.current) break;
        try { j = await ask("step", {}); bad = 0; setJob({ ...j, states }); if (j.row) setRows((l) => (l.length ? l.map((x) => (x.id === j.row.id ? { ...x, ...j.row } : x)) : l)); else await load(); } catch { if (++bad >= 5) break; } }
      await load(); } catch { setMsg("The reading could not go on. Check the connection."); }
    live.current = false; setRunning(false); };
  const stop = async () => { live.current = false; try { const j = await ask("cancel"); setJob((p: any) => ({ ...j, states: p?.states })); } catch { /* */ } setRunning(false); };
  // a course opens at what has to be settled: the hole of a held shape, the scorecard that was read, else its overview
  const place = (r: any) => { const w = toSettle(r); return w?.what === "shape" ? `map?${w.hole ? `hole=${w.hole}&` : ""}from=state.${st}` : `overview?from=state.${st}`; };
  const pick = async (r: any) => { if (r.cid) { go(`course/${r.cid}/${place(r)}`); return; } if (toSettle(r)?.what === "read" || (r.read && !r.card)) { setFocus(r.id.slice(4)); return; } if (open) return; setOpen(r.id); setMsg("");
    try { const c: any = await (await fetch("/api/admin/courses/create", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ osm: r.id }) })).json(); if (c.ok) { onChanged(); go(`course/${c.id}/${place(r)}`); } else setMsg(`${r.name || "That course"} could not be opened: the map service did not answer. Try again.`); } catch { setMsg("That course could not be opened. Check the connection."); } finally { setOpen(""); } };
  const c = job?.counts, on = PICK.find((x) => x[0] === left)!, shown = rows.filter(on[2]).sort((a, b) => (b.plays || 0) - (a.plays || 0) || nearDone(b) - nearDone(a)), going = job?.status === "running" || job?.status === "stopped", nm = (job?.states || []).find((s: any) => s.id === st)?.name || "Wisconsin";
  return (
    <div data-testid="cda-imports">
      <div className="cda-h"><h1>Statewide Imports</h1><button className="cda-icon stw-add" disabled={running} onClick={() => file.current?.click()} aria-label="Add a course file" title="Add a course file"><FilePlus2 size={18} aria-hidden /></button><input ref={file} type="file" accept=".json,application/json" hidden data-testid="stw-file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addFile(f); }} /><select className="stw-pick" aria-label="State" value={st} disabled={running} onChange={(e) => { setSt(e.target.value); try { history.replaceState(null, "", `#/admin/imports?state=${e.target.value}`); } catch { /* */ } }}>{(job?.states || [{ id: "wi", name: "Wisconsin" }]).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div className="stw-run">{list === undefined ? (c ? null : <button className="primary" disabled>Load {nm}</button>) : running && list && newer && !going ? <button className="primary" disabled><span className="spin xs" /> Loading…</button> : running ? <button className="ghostbtn" onClick={() => void stop()}>Stop</button> : newer && !going ? <button className="primary" disabled={!job} onClick={() => void take()}>{c ? "Load the newer list" : `Load ${nm}`}</button> : list && job?.source ? (c.failed ? <button className="ghostbtn" onClick={() => void run("resume")}>Ask again for those not read</button> : null) : <button className={!c || going ? "primary" : "ghostbtn"} disabled={!job} onClick={() => void run(!c ? "start" : going || c.failed ? "resume" : "start")}>{!c ? `Read ${nm}` : going ? "Continue" : c.failed ? "Ask again for those not read" : "Read again"}</button>}
        {c && <span role="status">{running ? "Reading" : job.status === "done" ? "Done" : "Stopped"} · {c.read} of {c.found}{running && job.lastMessage ? ` · ${job.lastMessage}` : ""}{!running && job.source ? ` · OpenStreetMap, ${day(job.source.dataUntil)}` : ""}</span>}</div>
      {msg && <p className={/(^| )added\.$/i.test(msg) ? "hint left" : "err"} role={/(^| )added\.$/i.test(msg) ? "status" : "alert"}>{msg}</p>}
      <Prepared key={adds} st={st} focus={focus} onFocus={setFocus} adminKey={adminKey} onChanged={() => { onChanged(); void load(); }} />
      {rows.length > 0 && <>
        <div className="stw-steps" role="group" aria-label="How far the courses are" data-testid="stw-counts">{STEPS.map((x) => { const n = rows.filter(x.is).length; return <button key={x.k} data-step={x.k} className={`${left === x.k ? "on" : ""} ${x.warn && n ? "warn" : ""}`.trim()} aria-pressed={left === x.k} onClick={() => { setLeft(x.k); setMore(40); }}><b>{n}</b><span>{x.label}</span></button>; })}</div>
        <div className="cda-filters" role="group" aria-label="What is left to do">{LEFT.filter(([k, , f]) => k === left || !MAYBE.has(k) || rows.some(f)).map(([k, label, f]) => <button key={k} className={left === k ? "on" : ""} aria-pressed={left === k} onClick={() => { setLeft(k); setMore(40); }}>{label} <i>{rows.filter(f).length}</i></button>)}</div>
        <div className="cda-list" role="list">{shown.slice(0, more).map((r) => { const s = osmSay(r); return <button key={r.id} role="listitem" className="cda-row" data-osm={r.id} disabled={!!open} onClick={() => void pick(r)}><span className="cda-row-main"><b>{r.name || "Unnamed course"}</b><span className="cda-row-sub">{[r.st === "todo" ? "Not read yet" : r.st === "failed" ? r.why : "", toSettle(r)?.say, r.site && !r.card ? SITE_SAY[r.site as keyof typeof SITE_SAY]?.(r.url) : "", r.plays ? `Played ${r.plays} times` : ""].filter(Boolean).join(" · ")}</span></span>
          <span className="cda-chips">{open === r.id ? <span className="cda-chip"><span className="spin xs" /> Opening…</span> : <>{r.st === "done" && s && <span className={`cda-chip ${s[1]}`}>{s[0]}</span>}{r.st === "done" && <span className={`cda-chip ${r.card ? "ok" : "warn"}`}>{r.card ? "Scorecard" : r.read ? "Scorecard read" : r.site === "card" ? "Scorecard found" : "No scorecard"}</span>}{r.cid && <span className="cda-chip">{r.draft ? "Started" : r.off ? "Archived" : "In GS2"}</span>}</>}</span><ChevronRight size={18} className="cda-row-go" aria-hidden /></button>; })}</div>
        {shown.length > more && <button className="ghostbtn" onClick={() => setMore(more + 100)}>Show more ({shown.length - more})</button>}
        {!shown.length && <p className="hint left">None.</p>}
      </>}
    </div>
  );
}
