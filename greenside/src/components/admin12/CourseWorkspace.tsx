// The Course Workspace: one place to create, correct and review a course. Overview (how far it is, publishing, its details and history), Scorecard, Map.
// Scorecard and map can be done in either order. A course that is not published is seen by administrators only.
import { useEffect, useState } from "react";
import { ChevronLeft, Check, Circle, CircleDashed, Pencil, Building2, Archive, ArchiveRestore, ArrowRight } from "lucide-react";
import CourseQAPanel from "../CourseQAPanel";
import MapWorkspace, { type MapLink } from "./MapWorkspace";
import { preparedCard } from "./preparedCard";
import PinReview from "./PinReview";
import More from "./More";
import ClubAccess from "./ClubAccess";
import { askConfirm } from "../ui/ask9";
import { ActivityList, go, type Row } from "./shared";
import { cardLevel } from "../../lib/cardLevel";
import { cardStep, courseStage, mapStep, placeStep, nextStep, STAGE_LABEL, type Step } from "../../lib/courseReady";

export type From = { to: string; label: string; state?: string } | null;
const TABS: [string, string][] = [["overview", "Overview"], ["scorecard", "Scorecard"], ["map", "Map"]];
export default function CourseWorkspace({ id, tab, row, adminKey, onChanged, link, from, fromQ }: { id: string; tab: string; row: Row | null; adminKey: string; onChanged: () => void; link?: MapLink | null; from: From; fromQ: string }) {
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const [qa, setQa] = useState<any>(null), [mv, setMv] = useState<any>(null), [edit, setEdit] = useState(false), [clubs, setClubs] = useState(false), [name, setName] = useState(""), [where, setWhere] = useState(""), [msg, setMsg] = useState<{ bad?: boolean; text: string; to?: string } | null>(null), [busy, setBusy] = useState(false), [hist, setHist] = useState<any[] | null>(null);
  const load = async () => { const get = (p: string) => fetch(p, { headers: H }).then((r) => r.json()).catch(() => null); const [a, b]: any[] = await Promise.all([get(`/api/admin/courses/qa?id=${encodeURIComponent(id)}`), get(`/api/admin/courses/mapview?id=${encodeURIComponent(id)}`)]); if (a?.ok) setQa(a); else setMsg({ bad: true, text: a?.error === "not-found" ? "This course is not in the database." : "Couldn't load the course. Check the connection." }); if (b?.ok) setMv(b); };
  useEffect(() => { if (tab === "overview" || tab === "history") void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id, tab]);
  const readHist = () => { fetch(`/api/admin/courses/activity?id=${encodeURIComponent(id)}`, { headers: H }).then((r) => r.json()).then((d: any) => setHist(d.activity || [])).catch(() => setHist([])); };
  useEffect(() => { if (tab === "history") readHist(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [tab, id]);
  const title = qa?.name || row?.name || "Course", place = qa?.where ?? row?.where ?? "", draft = qa ? !!qa.draft : !!row?.draft, archived = qa ? !!qa.archived : !!row?.archived;
  const rename = async () => { if (!name.trim()) return; try { const d: any = await (await fetch("/api/admin/courses/rename", { method: "POST", headers: H, body: JSON.stringify({ id, name: name.trim(), where: where.trim() }) })).json(); if (d.ok) { setEdit(false); setMsg({ text: "Saved." }); onChanged(); void load(); } else setMsg({ bad: true, text: "Couldn't rename the course." }); } catch { setMsg({ bad: true, text: "Couldn't rename the course. Check the connection." }); } };
  const archive = async () => {
    if (!archived && !(await askConfirm("Archive this course? Golfers no longer find it in search. Its scorecard, maps and played rounds are kept, and you can restore it.", { confirmLabel: "Archive" }))) return;
    try { const d: any = await (await fetch("/api/admin/courses/archive", { method: "POST", headers: H, body: JSON.stringify({ id, restore: archived }) })).json(); setMsg(d.ok ? { text: archived ? "Course restored." : "Course archived." } : { bad: true, text: "Couldn't update the course." }); if (d.ok) { onChanged(); void load(); } } catch { setMsg({ bad: true, text: "Couldn't update the course. Check the connection." }); } };
  const publish = async () => { setBusy(true); setMsg(null);
    try { const d: any = await (await fetch("/api/admin/courses/publish", { method: "POST", headers: H, body: JSON.stringify({ id }) })).json();
      if (d.ok) { onChanged(); void load(); }
      else setMsg(d.error === "duplicate" ? { bad: true, text: `GS2 already has ${d.name}${d.where ? `, ${d.where}` : ""}, at this place. Use that course.`, to: `course/${d.id}/overview` } : d.error === "not-ready" ? { bad: true, text: `Not ready. ${(d.need || []).includes("location") ? "Set the location. " : ""}${(d.missing || []).slice(0, 2).join(" ")}` } : { bad: true, text: "Couldn't publish. Try again." }); }
    catch { setMsg({ bad: true, text: "Couldn't publish. Check the connection." }); } finally { setBusy(false); } };
  // the next unfinished course of the state this one was opened from
  const nextCourse = async () => { if (!from?.state) return; setBusy(true); setMsg(null);
    try { const j: any = await (await fetch(`/api/admin/osm-import?region=${from.state}`, { headers: H })).json(), rows: any[] = j.rows || [], open = rows.filter((r) => r.name && r.st === "done" && !(r.card && (r.map || r.geo === "none")) && !r.off), i = open.findIndex((r) => r.cid === id), at = rows.findIndex((r) => r.cid === id), n = i >= 0 ? open[i + 1] : open.find((r) => rows.indexOf(r) > at) || open[0];
      if (!n || n.cid === id) { setMsg({ text: "That was the last unfinished course on this list." }); return; }
      if (n.cid) { go(`course/${n.cid}/overview?from=state.${from.state}`); return; }
      const c: any = await (await fetch("/api/admin/courses/create", { method: "POST", headers: H, body: JSON.stringify({ osm: n.id }) })).json(); if (c.ok) { onChanged(); go(`course/${c.id}/overview?from=state.${from.state}`); } else setMsg({ bad: true, text: `${n.name} could not be opened: the map service did not answer.` }); }
    catch { setMsg({ bad: true, text: "The next course could not be opened. Check the connection." }); } finally { setBusy(false); } };

  const lvl = qa ? cardLevel({ holes: qa.cardFull?.holes, tees: qa.cardFull?.tees, verified: !!qa.course?.verified, status: qa.trust?.status, doubt: (qa.trust?.holes || []).filter((h: any) => h.status === "suspect").map((h: any) => h.num), scan: qa.scanIssues || 0 }) : null;
  const card = qa?.cardFull?.holes || [], nines = new Set(card.map((h: any) => h.nine || "")).size > 1, want = nines ? [] : card.map((h: any) => Number(h.num)), drawn = mv?.draft?.holes?.length ? mv.draft.holes : mv?.saved?.map?.holes?.length ? mv.saved.map.holes : mv?.live?.holes || [];
  const steps: Step[] = qa && lvl ? [placeStep({ lat: qa.course?.lat, lng: qa.course?.lng }), cardStep(lvl.level, lvl.missing, card.length, !!qa.cardDraft), mv ? mapStep(drawn, want, { mismatch: !mv.draft && (mv.assoc?.status === "mismatch" || row?.map?.assoc === "mismatch"), verified: !!mv.saved?.verified && !mv.draft, draft: !!mv.draft, live: !mv.draft && !mv.saved }) : { id: "map", label: "Map", state: "part", say: "The map could not be loaded." }] : [];
  const mapDone = steps[2]?.state === "done" && !mv?.draft, stage = lvl && steps.length ? courseStage({ card: { level: lvl.level }, map: { status: mapDone ? (mv?.saved?.verified ? "verified" : "complete") : "none" } }) : null;
  const todo = nextStep(steps), ready = steps.length > 0 && steps[0].state === "done" && lvl!.level !== "attention", off = (qa?.yardageAlerts || []).filter((a: any) => a.level === "alert"), src = Object.keys(qa?.sources || {}).map((k) => (k === "osm" ? "OpenStreetMap" : k)), at = `course/${id}`, tail = fromQ ? `?from=${encodeURIComponent(fromQ)}` : "", show = tab === "history" ? "overview" : tab;
  const goStep = (s: Step) => go(s.id === "card" ? `${at}/scorecard${tail}` : `${at}/map${tail}`);
  // Build Course: the scorecard already read for this course becomes its unfinished scorecard, to be compared with the club's; with a scorecard, the holes are built.
  const [read, setRead] = useState<Awaited<ReturnType<typeof preparedCard>>>(null), needsCard = !!qa && todo?.id === "card" && todo.state === "todo" && !card.length && !qa.cardDraft;
  useEffect(() => { let on = true; setRead(null); if (needsCard) preparedCard(adminKey, qa.sources, place).then((c) => { if (on) setRead(c); }).catch(() => { /* it is typed or scanned instead */ }); return () => { on = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [needsCard, id]);
  const builds = !!todo && ((todo.id === "card" && !!read) || (todo.id === "map" && !mv?.draft));
  const buildIt = async () => { if (todo!.id === "map") { go(`${at}/map?build=1${fromQ ? `&from=${encodeURIComponent(fromQ)}` : ""}`); return; } setBusy(true); setMsg(null);
    try { const { from: url, ask, ...c } = read!, d: any = await (await fetch("/api/admin/courses/carddraft", { method: "POST", headers: H, body: JSON.stringify({ id, op: "save", baseVersion: qa.version, card: { ...c, from: url, ask } }) })).json(); if (d.ok) { onChanged(); go(`${at}/scorecard${tail}`); } else setMsg({ bad: true, text: "The scorecard could not be started. Try again." }); }
    catch { setMsg({ bad: true, text: "The scorecard could not be started. Check the connection." }); } finally { setBusy(false); } };
  const back = from || { to: "courses", label: "Course Database" };
  return (
    <div data-testid="cda-course" data-tab={show} className="cws">
      <div className="cws-head">
        <button className="cda-back" data-testid={fromQ.startsWith("mapping") ? "cda-back-mapping" : "cda-back"} onClick={() => go(back.to)} aria-label={`Back to ${back.label}`}><ChevronLeft size={20} aria-hidden /><span>{back.label}</span></button>
        <div className="cws-name"><h1>{title}</h1><p>{[place, row?.holes ? row.layout : ""].filter(Boolean).join(" · ")}</p></div>
        <div className="cda-tabs" role="tablist">{TABS.map(([t, l]) => <button key={t} role="tab" aria-selected={show === t} className={show === t ? "on" : ""} onClick={() => go(`${at}/${t}${tail}`)}>{l}</button>)}</div>
        {from?.state && <button className="ghostbtn cws-next" disabled={busy} onClick={() => void nextCourse()}>Next course <ArrowRight size={16} aria-hidden /></button>}
      </div>
      {msg && <p className={msg.bad ? "err" : "sce-note ok"} role={msg.bad ? "alert" : "status"} data-testid="cws-msg">{!msg.bad && <Check size={16} aria-hidden />}<span>{msg.text}</span>{msg.to && <button className="cda-link tap" onClick={() => go(msg.to!)}>Open it</button>}</p>}
      {show === "overview" && <div className="cws-over" data-testid="cws-overview">
        {!qa && !msg && <p className="hint left"><span className="spin xs" /> Loading the course…</p>}
        {qa && <>
          <div className="cda-panel cws-steps">
            <div className="cws-top"><span className="cda-chips"><span className={`cda-chip ${draft || archived ? "" : "ok"}`} data-testid="cws-state">{archived ? "Archived" : draft ? "Not published" : "Published"}</span>{stage && <span className={`cda-chip ${stage === "verified" || stage === "playable" ? "ok" : ""}`} data-testid="cws-stage" data-stage={stage}>{STAGE_LABEL[stage]}</span>}</span>
              <More id="cws-more" label="Course actions" items={[{ label: "Rename", icon: <Pencil size={16} aria-hidden />, on: () => { setName(title); setWhere(place); setEdit(true); } }, { label: "Course access", icon: <Building2 size={16} aria-hidden />, on: () => setClubs(true) }, { label: archived ? "Restore" : "Archive", icon: archived ? <ArchiveRestore size={16} aria-hidden /> : <Archive size={16} aria-hidden />, on: () => void archive(), bad: !archived }]} /></div>
            {clubs && <ClubAccess id={id} adminKey={adminKey} onClose={() => setClubs(false)} />}
            {edit && <div className="cda-rename">
              <input className="admin-pw" value={name} onChange={(e) => setName(e.target.value)} placeholder="Course name" aria-label="Course name" /><input className="admin-pw" value={where} onChange={(e) => setWhere(e.target.value)} placeholder="City, State" aria-label="City and state" />
              <div><button className="primary" onClick={() => void rename()}>Save</button><button className="ghostbtn" onClick={() => setEdit(false)}>Cancel</button></div></div>}
            <ol>{steps.map((s) => <li key={s.id} data-step={s.id} data-state={s.state}><button onClick={() => goStep(s)}>{s.state === "done" ? <Check size={20} aria-hidden /> : s.state === "part" ? <CircleDashed size={20} aria-hidden /> : <Circle size={20} aria-hidden />}<span><b>{s.label}</b><em>{s.say}</em></span><i>{s.state === "done" ? "Done" : s.state === "part" ? "Not finished" : "Not started"}</i></button></li>)}</ol>
            {off.length > 0 && <p className="hint left" data-testid="cws-yards">The map and the scorecard measure differently on {off.length === 1 ? `hole ${off[0].num}` : `holes ${off.slice(0, 6).map((a: any) => a.num).join(", ")}`}. Look at {off.length === 1 ? "it" : "them"} before you verify.</p>}
            <div className="cws-acts">
              {draft && ready && <button className="primary" disabled={busy} onClick={() => void publish()} data-testid="cws-publish">{busy ? "Publishing…" : "Publish course"}</button>}
              {todo && !archived && <button className={draft && ready ? "ghostbtn" : "primary"} data-testid="cws-todo" disabled={busy} onClick={() => (builds ? void buildIt() : goStep(todo))}>{builds ? "Build Course" : todo.id === "card" ? todo.state === "todo" ? "Add the scorecard" : "Finish the scorecard" : todo.id === "place" ? "Set the location" : "Finish the map"}</button>}
              {!draft && !archived && !todo && <span className="cws-live" role="status"><Check size={16} aria-hidden /> Published. Golfers can find and play this course.</span>}
            </div>
          </div>
          <details className="cda-panel cws-more" open={tab === "history" || undefined} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && !hist) readHist(); }}><summary>History and sources</summary>
            <p className="hint left">{[qa.course?.lat != null ? `${Number(qa.course.lat).toFixed(5)}, ${Number(qa.course.lng).toFixed(5)}` : "", src.length ? `Known to ${src.join(", ")}` : "", qa.course?.provenance ? `Scorecard from ${qa.course.provenance}` : ""].filter(Boolean).join(" · ")}</p>
            {!hist ? <p className="hint left"><span className="spin xs" /> Loading…</p> : <ActivityList rows={hist} showCourse={false} />}</details>
        </>}
      </div>}
      {show === "scorecard" && <div className="cda-panel"><CourseQAPanel key={link ? JSON.stringify(link) : ""} id={id} adminKey={adminKey} link={link} onSaved={onChanged} /></div>}
      {show === "map" && <><PinReview adminKey={adminKey} onChanged={onChanged} cid={id} go={go} /><MapWorkspace key={`${id}|${link ? JSON.stringify(link) : ""}`} adminKey={adminKey} courseId={id} onChanged={onChanged} link={link} /></>}
    </div>
  );
}
