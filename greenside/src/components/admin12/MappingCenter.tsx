// P12R3 — the MAPPING CENTER (Course Data Admin -> Mapping Center). The server files every course-map problem it meets
// while serving golfers as a review task here; nobody reports anything and golfers are never asked to fix a map.
//   - counts: courses affected, holes affected, corrections outstanding, completed work;
//   - tasks grouped by course -> layout -> hole, most severe and most-met first; one task per issue (repeats are counted);
//   - a task opens the exact course and hole in the mapping workspace with the issue highlighted; the task's own panel
//     shows the official scorecard row, the mapped (estimated) measurements and what OpenStreetMap geometry is there;
//   - assignment, in progress, resolve / dismiss / reopen (one tap; who and when are recorded), full history;
//   - tasks resolve themselves when a correction is published and checked, and re-open if the problem is met again;
//   - a map provider that could not be reached is listed apart ("Provider outages"): it is retried and clears itself;
//   - (P12F) "Not in the catalog": courses golfers typed that the catalog does not hold, one row per course, by demand;
//   - (P12F) "Stored maps check": an administrator re-judges every stored map against the current rules and the
//     scorecard on record. It reads only: it files tasks here and never changes a stored map.
import { useEffect, useState } from "react";
import { RefreshCw, ChevronRight, ChevronDown, AlertTriangle, MapPinned, UserCheck, Play, Check, X, RotateCcw, ScanSearch } from "lucide-react";
import { askConfirm } from "../ui/ask9";
import { measureHole } from "../../lib/holeAssoc";

export const MC_LABEL: Record<string, string> = {
  "map-missing": "No map: nothing drawn in OpenStreetMap", "provider-outage": "Map provider could not be reached", "card-absent": "No scorecard", "card-incomplete": "Scorecard incomplete", "card-par-doubt": "Scorecard par looks wrong",
  "hole-missing": "Hole not mapped", "hole-unnumbered": "Mapped holes without numbers", "tee-missing": "Tee not mapped", "green-missing": "Green not mapped", "hole-fails-card": "Hole does not fit the scorecard",
  "duplicate-number": "Hole number mapped twice", "ambiguous-build": "Several courses or nines blended", "course-mismatch": "Map does not match the scorecard", "map-unvalidated": "Map not confirmed yet: golfers get no distances", "numbering-suggestion": "Hole numbers look wrong",
  "verified-conflict": "Verified map and scorecard disagree", "routing-break": "Routing break", "hole-outside": "Hole outside the course boundary", "reversed-suspect": "Hole may be drawn backwards",
  "swap-suspect": "Hole numbers may be swapped", "shift-suspect": "Numbering may be shifted",
  "loop-unassigned": "Nine not assigned to its mapped loop", "pin-suggestion": "Golfer pin waiting for review", "location-missing": "No saved location: golfers get no map",
  "edit-check": "Look at this hole once: drawn while the editor had a fault", "card-conflict": "Scorecards disagree", "identity-duplicate": "Duplicate or ambiguous course record", "provider-failing": "Map provider keeps failing for this course" };
/** Tasks that are not corrected in the mapping editor: the course page (location, scorecard) is where they are fixed. */
const COURSE_PAGE = new Set(["location-missing", "card-conflict", "identity-duplicate", "card-par-doubt", "card-incomplete", "card-absent"]);
const COURSE_ACT: Record<string, string> = { "location-missing": "Open the course to set its location", "card-conflict": "Open the course to review its scorecards", "identity-duplicate": "Open the course to reconcile its records", "card-par-doubt": "Open the scorecard", "card-incomplete": "Open the scorecard", "card-absent": "Open the scorecard" };
const SEV: Record<string, [string, string]> = { block: ["Distances withheld", "bad"], review: ["Needs review", "warn"], info: ["For information", ""] };
const HIST: Record<string, string> = { detected: "Detected", reopened: "Met again: reopened", "auto-resolved": "Resolved automatically", assigned: "Assigned", unassigned: "Assignment removed", started: "Work started", stopped: "Work paused", resolved: "Marked resolved", dismissed: "Dismissed", retry: "Checked again" };
const VIEWS: [string, string][] = [["active", "Outstanding"], ["in-progress", "In progress"], ["resolved", "Completed"], ["dismissed", "Dismissed"], ["outage", "Provider outages"], ["missing", "Not in the catalog"], ["audit", "Stored maps check"]];
/** Views that are not a task status: they are drawn from the same response as the outstanding list. */
const LOCAL = new Set(["missing", "audit"]);
const AUDIT_KIND: Record<string, string> = { earlier: "Earlier map, not assigned to a course", orphan: "Its course record is gone", inactive: "Course not served to golfers" };
const when = (t: number | null) => { if (!t) return ""; try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
const layoutLabel = (l: string | null) => (l ? l.replace(/^n:/, "").split("+").map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(" + ") : "Whole course");
/** The deep link into the mapping workspace for a task: course, layout, hole, the issue highlighted. */
export const taskLink = (t: any, from?: string) => `course/${t.cid}/map?${from ? `from=mapping${from !== "active" ? "." + encodeURIComponent(from) : ""}&` : ""}${t.layout ? `layout=${encodeURIComponent(t.layout)}&` : ""}${t.hole ? `hole=${t.hole}&` : ""}issue=${encodeURIComponent(t.code)}&msg=${encodeURIComponent(`${MC_LABEL[t.code] || t.code}${t.detail ? `: ${t.detail}` : ""}`.slice(0, 240))}`;

export default function MappingCenter({ adminKey, go }: { adminKey: string; go: (p: string) => void }) {
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  // The selected view lives in the address (#/admin/mapping?view=outage), so Back from a course returns to the same list.
  const viewOf = () => { const v = new URLSearchParams(location.hash.split("?")[1] || "").get("view") || "active"; return VIEWS.some(([id]) => id === v) ? v : "active"; };
  const [view, setViewSt] = useState(viewOf);
  const setView = (v: string) => { setViewSt(v); try { history.replaceState(null, "", `#/admin/mapping${v !== "active" ? `?view=${encodeURIComponent(v)}` : ""}`); } catch { /* */ } };
  useEffect(() => { const on = () => { if (/^#\/admin\/mapping/.test(location.hash)) setViewSt(viewOf()); }; window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  // The list is kept with the view it was loaded for, so a view never shows (even for one frame) the rows of the view
  // that was open before it, and an answer that arrives late for an earlier view is ignored.
  const [dv, setD] = useState<{ view: string; data: any } | null>(null);
  const d: any = dv && dv.view === view ? dv.data : null;
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [detail, setDetail] = useState<any>(null);          // { task, history } for the open task
  const [facts, setFacts] = useState<Record<string, any>>({}); // mapview per course|layout (scorecard + saved map)
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const load = async (v = view) => {
    setErr("");
    try { const j: any = await (await fetch(`/api/admin/courses/mapcenter?status=${encodeURIComponent(LOCAL.has(v) ? "active" : v)}`, { headers: H })).json(); if (j.ok) setD({ view: v, data: j }); else setErr("Couldn't load the Mapping Center."); }
    catch { setErr("Couldn't load the Mapping Center — check the connection."); }
  };
  useEffect(() => { setD(null); setOpen(null); void load(view); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [view, adminKey]);
  const openTask = async (t: any) => {
    if (open === t.id) { setOpen(null); return; }
    setOpen(t.id); setDetail(null); setNote("");
    try { const j: any = await (await fetch(`/api/admin/courses/mapcenter/task?id=${t.id}`, { headers: H })).json(); if (j.ok) setDetail(j); } catch { /* the row still shows what the list has */ }
    const fk = `${t.cid}|${t.layout || ""}`;
    if (!facts[fk]) { try { const m: any = await (await fetch(`/api/admin/courses/mapview?id=${encodeURIComponent(t.cid)}${t.layout ? `&layout=${encodeURIComponent(t.layout)}` : ""}`, { headers: H })).json(); setFacts((f) => ({ ...f, [fk]: m && m.ok ? m : { ok: false } })); } catch { setFacts((f) => ({ ...f, [fk]: { ok: false } })); } }
  };
  const act = async (t: any, action: string, extra: Record<string, unknown> = {}) => {
    if (action === "dismiss" && !(await askConfirm("Dismiss this? It stays closed even if it is met again. You can reopen it.", { title: "Not a problem", confirmLabel: "Dismiss" }))) return;
    setBusy(true); setNote("");
    try {
      const j: any = await (await fetch("/api/admin/courses/mapcenter/task", { method: "POST", headers: H, body: JSON.stringify({ id: t.id, action, ...extra }) })).json();
      if (!j.ok) setNote(j.error === "closed" ? "This task is already closed." : j.error === "not-an-open-outage" ? "This outage is already closed." : "Couldn't update the task.");
      else if (action === "retry") setNote(j.retried === "map" ? "The provider answered: the course has a map. This outage is closed." : j.retried === "no-geometry" ? "The provider answered: nothing is mapped there. The outage is closed and a missing-map task was filed." : j.retried === "still-unavailable" ? "The provider still could not be reached." : "Checked again.");
      await load(view);
      if (j.ok) { try { const g: any = await (await fetch(`/api/admin/courses/mapcenter/task?id=${t.id}`, { headers: H })).json(); if (g.ok) setDetail(g); } catch { /* */ } }
    } catch { setNote("Couldn't update the task — check the connection."); } finally { setBusy(false); }
  };
  // P12F — the read-only check of stored maps. The server judges one bounded page per request; the pages are asked for
  // one after another here until it reports the end (or the administrator stops it).
  const [aud, setAud] = useState<any>(null); // { running, maps, records, filed, rows, unchanged, done, error }
  const [stop, setStop] = useState(false);
  const runAudit = async () => {
    const acc: any = { running: true, maps: 0, records: 0, filed: { created: 0, updated: 0, reopened: 0, resolved: 0, capped: 0 }, rows: [], unchanged: true, done: false, totals: null };
    setAud({ ...acc }); setStop(false); let cursor = ""; let halted = false;
    try {
      for (let page = 0; page < 400; page++) {
        const j: any = await (await fetch("/api/admin/courses/mapcenter/audit", { method: "POST", headers: H, body: JSON.stringify({ cursor }) })).json();
        if (!j.ok) { acc.error = "The check could not be completed."; break; }
        acc.totals = j.totals; if (j.phase === "maps") acc.maps += j.checked; else acc.records += j.checked;
        for (const k of Object.keys(acc.filed)) acc.filed[k] += Number(j.filed?.[k]) || 0;
        if (j.unchanged === false) acc.unchanged = false;
        for (const r of j.results || []) if ((r.kind === "course" && r.issues > 0) || (r.kind === "record" && r.codes.length) || AUDIT_KIND[r.kind]) acc.rows.push(r);
        if (j.done) { acc.done = true; break; }
        cursor = j.next; setAud({ ...acc, rows: [...acc.rows] });
        // eslint-disable-next-line no-loop-func
        await new Promise<void>((res) => setStop((x) => { halted = x; res(); return x; }));
        if (halted) break;
      }
    } catch { acc.error = "The check could not be completed — check the connection."; }
    setAud({ ...acc, running: false, stopped: halted && !acc.done }); void load(view);
  };
  const c = d?.counts, caps = d?.caps;
  const who = (a: string | null) => !a ? "" : a === d?.me ? "you" : (d?.admins || []).find((x: any) => x.actor === a)?.label || a;

  const factsFor = (t: any) => {
    const m = facts[`${t.cid}|${t.layout || ""}`];
    if (!m) return <p className="hint left"><span className="spin xs" /> Loading the scorecard and the map…</p>;
    if (!m.ok) return <p className="hint left">The scorecard and map for this course could not be loaded.</p>;
    const cardState = m.integrity?.cardState || (m.cardAuthoritative ? "authoritative" : (m.course?.holes || []).length ? "not-authoritative" : "absent");
    const cardTxt = cardState === "authoritative" ? "Official scorecard" : cardState === "layout" ? "Scorecard (a selection of nines: not checked hole by hole yet)" : cardState === "absent" ? "No scorecard in the catalog" : "Scorecard (not confirmed by a person yet)";
    // (review 3) with nothing published, the facts are those of the OpenStreetMap build golfers are served now
    const liveB = !m.saved && m.live && Array.isArray(m.live.holes) ? m.live : null;
    const holesMapped = Array.isArray(m.saved?.map?.holes) ? m.saved.map.holes : liveB ? liveB.holes : [];
    const what = m.saved ? "published map" : "OpenStreetMap build golfers are served";
    const mapTxt = m.saved ? `Published map: ${holesMapped.length} hole${holesMapped.length === 1 ? "" : "s"} · ${m.saved.verified ? "verified" : "not verified"} · version ${m.saved.version}${m.saved.provenance ? ` · source ${m.saved.provenance === "osm" ? "OpenStreetMap" : m.saved.provenance}` : ""}` : m.earlier ? `No map assigned to this course. An earlier map with ${m.earlier.holes} holes is stored for this location.` : m.location === false ? "No saved location: the course cannot be mapped until it has one." : liveB ? `No published map. Golfers are served the OpenStreetMap build made at the time${liveB.osmName ? ` (${liveB.osmName})` : ""}: ${holesMapped.length} hole${holesMapped.length === 1 ? "" : "s"}${liveB.guidance === "withheld" ? ", all distances withheld" : liveB.hold?.length ? `, hole${liveB.hold.length > 1 ? "s" : ""} ${liveB.hold.join(", ")} held` : ""}. It is not saved.` : m.liveState === "unreachable" ? "No published map, and OpenStreetMap could not be reached just now." : m.liveState === "none" ? "No published map, and OpenStreetMap has no holes drawn here: golfers get no map." : "No published map: golfers are served OpenStreetMap geometry built at the time, if any exists.";
    const row = t.hole ? (m.card || []).find((x: any) => x.num === t.hole) : null;
    const rec = t.hole ? (m.course?.holes || []).find((x: any) => x.num === t.hole) : null;
    const mh = t.hole ? holesMapped.find((x: any) => Number(x.ref) === t.hole) : null; const ms = mh ? measureHole(mh) : null;
    const lo = row?.yardsMin ?? row?.yards ?? null, hi = row?.yardsMax ?? row?.yards ?? null;
    return (
      <dl className="mc-facts" data-testid="mc-facts">
        <div><dt>Scorecard</dt><dd>{cardTxt}{t.hole ? (row || rec ? ` · hole ${t.hole}: par ${(row || rec).par ?? "not given"}${rec?.si != null ? `, stroke index ${rec.si}` : ""}${lo != null ? `, ${lo === hi ? lo : `${lo}–${hi}`} yds` : ", no yardage"}` : ` · hole ${t.hole} is not on the scorecard`) : ` · ${(m.course?.holes || []).length} holes`}</dd></div>
        <div><dt>Map</dt><dd>{mapTxt}</dd></div>
        {t.hole ? <div><dt>Measured (estimate)</dt><dd>{!m.saved && !liveB ? "Nothing published to measure." : !mh ? `Hole ${t.hole} is not in the ${what}.` : `${ms?.lineYds != null ? `${ms.lineYds} yds along the mapped line` : "no length"}${ms?.straightYds != null && ms.straightYds !== ms.lineYds ? `, ${ms.straightYds} yds straight` : ""} · tee ${ms?.hasTee ? "mapped" : "not mapped"} · green ${ms?.hasGreen ? "mapped" : "not mapped"}`}</dd></div> : null}
        {m.assoc && <div><dt>Check</dt><dd>{m.assoc.status === "ok" ? `The ${what} fits the scorecard.` : m.assoc.status === "mismatch" ? `The ${what} does not match the scorecard.` : `The ${what} partly fits the scorecard.`}</dd></div>}
      </dl>);
  };

  return (
    <div data-testid="mapping-center" className="mc">
      <div className="cda-h"><h1>Mapping Center</h1><button className="cda-icon" onClick={() => void load(view)} aria-label="Refresh"><RefreshCw size={18} /></button></div>
      <p className="hint left mc-lead">Course map and scorecard problems, found while golfers play. Open one, fix it, publish. It closes by itself.</p>
      {err && <p className="err" role="alert">{err}</p>}
      {c && (
        <div className="cda-tiles mc-tiles" data-testid="mc-counts">
          <div className={`cda-tile ${c.affectedCourses ? "warn" : ""}`} data-count="courses"><b>{c.affectedCourses}</b><span>Courses affected</span></div>
          <div className={`cda-tile ${c.affectedHoles ? "warn" : ""}`} data-count="holes"><b>{c.affectedHoles}</b><span>Holes affected</span></div>
          <div className={`cda-tile ${c.blocking ? "bad" : c.outstanding ? "warn" : ""}`} data-count="outstanding"><b>{c.outstanding}</b><span>Corrections outstanding{c.inProgress ? ` · ${c.inProgress} in progress` : ""}</span></div>
          <div className="cda-tile" data-count="completed"><b>{c.completed}</b><span>Completed{c.completed7 ? ` · ${c.completed7} in the last 7 days` : ""}</span></div>
        </div>
      )}
      {c && c.outages > 0 && view !== "outage" && <p className="hint left" data-testid="mc-outage-note">{c.outages} course{c.outages > 1 ? "s" : ""} could not be checked because the map provider was unreachable. That is not a missing map. It is checked again a limited number of times: when the Mapping Center is opened, or when a golfer next opens that course. Nothing runs in between. <button className="cda-link tap" onClick={() => setView("outage")}>Show</button></p>}
      {caps && (caps.full || caps.hit) && (
        <p className="mc-cap" role="status" data-testid="mc-cap"><AlertTriangle size={16} aria-hidden /> {caps.full ? `The queue is full (${caps.active} of ${caps.maxActive} tasks). New problems are not being filed until tasks are completed. ` : ""}{caps.hit ? `${caps.hit.dropped} problem${caps.hit.dropped === 1 ? " was" : "s were"} not filed because a limit was reached (${caps.hit.kind === "course" ? `${caps.perCourse} open tasks per course` : caps.hit.kind === "rate" ? `${caps.newPerHour} new tasks per hour` : `${caps.maxActive} open tasks in all`}), last ${when(caps.hit.at)}. They are filed again when they are next met.` : ""}</p>
      )}
      <div className="cda-filters" role="group" aria-label="Show tasks">
        {VIEWS.map(([id, label]) => <button key={id} className={view === id ? "on" : ""} aria-pressed={view === id} onClick={() => setView(id)}>{label}{c ? <i>{id === "active" ? c.outstanding : id === "in-progress" ? c.inProgress : id === "resolved" ? c.completed : id === "dismissed" ? c.dismissed : id === "outage" ? c.outages : id === "missing" ? (c.missingCourses || 0) : null}</i> : null}</button>)}
      </div>
      {!d && !err && <p className="hint left"><span className="spin xs" /> Loading tasks…</p>}
      {d && view === "missing" && (
        <section className="mc-course mc-extra" data-testid="mc-missing">
          <p className="hint left">Courses golfers played that the catalog does not hold as an official record. Golfers are not asked for anything: their round runs on the card they entered. One row per course, most played first; a row leaves by itself once the course has an official record.</p>
          {!(d.missing || []).length ? <p className="hint left" data-testid="mc-missing-empty">No golfer has played a course the catalog does not hold.</p> : (
            <ul className="mc-rows">
              {(d.missing || []).map((m: any, i: number) => (
                <li key={i} data-missing={m.name}>
                  <div><b>{m.name}</b><span>{[m.where, `played ${m.n} time${m.n === 1 ? "" : "s"}${m.days > 1 ? ` on ${m.days} days` : ""}`, `last ${when(m.lastAt)}`, m.located ? "" : "no location known"].filter(Boolean).join(" · ")}</span></div>
                  {m.cid ? <button className="ghostbtn" onClick={() => go(`course/${m.cid}`)} aria-label={`Open the golfer-entered record of ${m.name}`}>Open record</button> : <span className="cda-chip">No record</span>}
                </li>))}
            </ul>)}
          {(c?.missingCourses || 0) > (d.missing || []).length && <p className="hint left">Showing the {(d.missing || []).length} most played of {c.missingCourses}.</p>}
        </section>)}
      {d && view === "audit" && (
        <section className="mc-course mc-extra" data-testid="mc-audit">
          <p className="hint left">Judges every stored map again against the current rules and the scorecard on record, and files what it finds as tasks here. It only reads: no stored map is changed, verified or not. Nothing is asked of a map provider.</p>
          <div className="mc-acts">
            {!aud?.running ? <button className="primary" onClick={() => void runAudit()}><ScanSearch size={15} /> {aud ? "Check again" : "Check stored maps"}</button> : <button className="ghostbtn" onClick={() => setStop(true)}>Stop</button>}
          </div>
          {!aud && d.audit && <p className="hint left" data-testid="mc-audit-last">Last run {when(d.audit.at)}{d.audit.done ? "" : " (not finished)"}.</p>}
          {aud && (
            <div role="status" data-testid="mc-audit-result" data-done={aud.done ? "1" : "0"}>
              <p className="mc-audit-sum">{aud.running ? <><span className="spin xs" /> Checking… </> : aud.error ? `${aud.error} ` : aud.stopped ? "Stopped. " : "Finished. "}
                {aud.maps} of {aud.totals?.maps ?? "…"} stored map{aud.totals?.maps === 1 ? "" : "s"} and {aud.records} of {aud.totals?.courses ?? "…"} course record{aud.totals?.courses === 1 ? "" : "s"} checked · {aud.filed.created} task{aud.filed.created === 1 ? "" : "s"} filed, {aud.filed.reopened} reopened, {aud.filed.resolved} resolved{aud.filed.capped ? `, ${aud.filed.capped} not filed (limit reached)` : ""}.</p>
              <p className={aud.unchanged ? "hint left" : "err"} data-testid="mc-audit-unchanged">{aud.unchanged ? "No stored map was changed." : "A stored map changed while the check ran. Nothing was written by the check; run it again."}</p>
              {aud.done && !aud.rows.length && <p className="hint left">Every stored map fits its scorecard under the current rules.</p>}
              {aud.rows.length > 0 && (
                <ul className="mc-rows" data-testid="mc-audit-rows">
                  {aud.rows.slice(0, 200).map((r: any, i: number) => (
                    <li key={i} data-audit={r.kind} data-cid={r.cid || ""}>
                      <div><b>{r.name || r.key}</b><span>{r.kind === "course" ? [r.layout ? layoutLabel(r.layout) : "", `${r.holes} holes${r.verified ? " · verified" : ""}`, `${r.issues} problem${r.issues === 1 ? "" : "s"}${r.blocking ? ` (${r.blocking} withholding distances)` : ""}`, r.codes.map((x: string) => MC_LABEL[x] || x).join("; ")].filter(Boolean).join(" · ") : r.kind === "record" ? r.codes.map((x: string) => MC_LABEL[x] || x).join("; ") : `${AUDIT_KIND[r.kind]}${r.holes ? ` · ${r.holes} holes` : ""}${r.verified ? " · verified" : ""}`}</span></div>
                      {r.kind === "course" ? <button className="ghostbtn" onClick={() => go(`course/${r.cid}/map?from=mapping.audit${r.layout ? `&layout=${encodeURIComponent(r.layout)}` : ""}`)} aria-label={`Open the map of ${r.name}`}><MapPinned size={15} /> Open map</button> : r.kind === "record" ? <button className="ghostbtn" onClick={() => go(`course/${r.cid}`)} aria-label={`Open ${r.name}`}>Open course</button> : null}
                    </li>))}
                </ul>)}
              {aud.rows.length > 200 && <p className="hint left">Showing the first 200 of {aud.rows.length}. Every problem is filed under Outstanding.</p>}
            </div>)}
        </section>)}
      {d && !LOCAL.has(view) && !d.courses.length && <p className="hint left" data-testid="mc-empty">{view === "active" ? "Nothing is outstanding. New problems appear here by themselves when golfers meet them." : view === "outage" ? "No provider outage is open." : "No tasks in this view."}</p>}
      {d && !LOCAL.has(view) && d.total > d.shown && <p className="hint left">Showing the {d.shown} highest-priority tasks of {d.total}.</p>}
      <div className="mc-list">
        {(LOCAL.has(view) ? [] : d?.courses || []).map((co: any) => (
          <section key={co.cid} className="mc-course" data-course={co.cid}>
            <header className="mc-course-h">
              <div><b>{co.name}</b><span>{[co.where, `${co.tasks} task${co.tasks === 1 ? "" : "s"}`, co.holes ? `${co.holes} hole${co.holes === 1 ? "" : "s"}` : "", co.demand ? `met by ${co.demand} golfer request${co.demand === 1 ? "" : "s"} in the last ${d.demandDays} days` : ""].filter(Boolean).join(" · ")}</span></div>
              <button className="ghostbtn" onClick={() => go(`course/${co.cid}/map`)}><MapPinned size={15} /> Open map</button>
            </header>
            {co.layouts.map((l: any) => (
              <div key={l.layout || ""} className="mc-layout">
                {(co.layouts.length > 1 || l.layout) && <div className="mc-layout-h">{layoutLabel(l.layout)}</div>}
                {l.holes.map((hg: any) => (
                  <div key={hg.hole || 0} className="mc-hole">
                    <div className="mc-hole-h">{hg.hole ? `Hole ${hg.hole}` : "Course"}</div>
                    <div className="mc-tasks">
                      {hg.tasks.map((t: any) => { const sv = SEV[t.severity] || SEV.review; const isOpen = open === t.id; const outage = t.code === "provider-outage"; const closed = t.status === "resolved" || t.status === "dismissed"; return (
                        <div key={t.id} className={`mc-task ${isOpen ? "open" : ""}`} data-task={t.id} data-code={t.code} data-hole={t.hole || 0} data-status={t.status} data-n={t.n}>
                          <div className="mc-task-row">
                            <button className="mc-task-main" onClick={() => (outage ? void openTask(t) : COURSE_PAGE.has(t.code) ? go(`course/${t.cid}`) : go(taskLink(t, view)))} aria-label={outage ? `${MC_LABEL[t.code] || t.code}: show details` : COURSE_PAGE.has(t.code) ? `${MC_LABEL[t.code] || t.code}: open the course` : `${MC_LABEL[t.code] || t.code}${t.hole ? `, hole ${t.hole}` : ""}: open in the mapping editor`}>
                              <span className="mc-task-t"><b>{MC_LABEL[t.code] || t.code}</b><span className={`cda-chip ${closed ? (t.status === "resolved" ? "ok" : "") : sv[1]}`}>{t.status === "resolved" ? "Resolved" : t.status === "dismissed" ? "Dismissed" : t.status === "in-progress" ? "In progress" : sv[0]}</span></span>
                              <span className="mc-task-d">{t.detail}</span>
                              <span className="mc-task-m" data-testid="mc-task-meta">{t.n > 0 ? `Met ${t.n} time${t.n === 1 ? "" : "s"}${t.days > 1 ? ` on ${t.days} days` : ""}` : "Found by a check"} · first {when(t.firstAt)} · last {when(t.lastAt)}{t.assignee ? ` · assigned to ${who(t.assignee)}` : ""}{t.reopened ? ` · reopened ${t.reopened}×` : ""}</span>
                            </button>
                            <button className="cda-icon mc-more" onClick={() => void openTask(t)} aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} details and history`}>{isOpen ? <ChevronDown size={20} /> : <ChevronRight size={20} />}</button>
                          </div>
                          {isOpen && (
                            <div className="mc-detail" data-testid="mc-detail">
                              {!outage && factsFor(t)}
                              {closed && t.resolution && <p className="hint left">{t.status === "resolved" ? "Resolved" : "Dismissed"} {when(t.resolvedAt)} by {t.resolvedBy === "system" ? "the automatic check" : who(t.resolvedBy)}: {t.resolution}</p>}
                              {outage && <p className="hint left">No map source could be reached when this course was last asked for. This says nothing about the course itself.{t.retryN ? ` Asked again automatically ${t.retryN} time${t.retryN === 1 ? "" : "s"}.` : ""}{closed ? "" : t.retryN < (caps?.maxRetry ?? 6) ? (t.retryAt ? ` Next automatic check: the first time the Mapping Center is opened, or a golfer opens this course, after ${when(t.retryAt)} (${t.retryN} of ${caps?.maxRetry ?? 6} automatic checks used). Nothing checks in between.` : "") : ` Automatic checks have stopped after ${t.retryN} attempts. Use "Check again now"; the outage also closes by itself if a golfer's later request for this course gets an answer.`}</p>}
                              <div className="mc-acts">
                                {!outage && (COURSE_PAGE.has(t.code) ? <button className="primary" onClick={() => go(`course/${t.cid}`)}><MapPinned size={15} /> {COURSE_ACT[t.code]}</button> : <button className="primary" onClick={() => go(taskLink(t, view))}><MapPinned size={15} /> Open in the mapping editor</button>)}
                                {outage && !closed && <button className="primary" disabled={busy} onClick={() => void act(t, "retry")}><RefreshCw size={15} /> Check again now</button>}
                                {!closed && !outage && <button className="ghostbtn" disabled={busy} onClick={() => void act(t, "resolve")}><Check size={15} /> Mark resolved</button>}
                                {!closed && <button className="ghostbtn" disabled={busy} onClick={() => void act(t, "dismiss")}><X size={15} /> Dismiss</button>}
                                {closed && <button className="ghostbtn" disabled={busy} onClick={() => void act(t, "reopen")}><RotateCcw size={15} /> Reopen</button>}
                              </div>
                              {note && <p className="hint left" role="status">{note}</p>}
                              <details className="mc-extra-d" data-testid="mc-more"><summary>History{!closed && !outage ? " and assignment" : ""}</summary>
                                {!closed && !outage && <div className="mc-acts">
                                {!closed && !outage && t.assignee !== d.me && <button className="ghostbtn" disabled={busy} onClick={() => void act(t, "assign")}><UserCheck size={15} /> Assign to me</button>}
                                {!closed && !outage && (d.admins || []).filter((a: any) => a.actor !== d.me).length > 0 && (
                                  <select className="mc-assign" aria-label="Assign to an administrator" value="" disabled={busy} onChange={(e) => { if (e.target.value) void act(t, "assign", { assignee: e.target.value }); }}>
                                    <option value="">Assign to…</option>
                                    {(d.admins || []).filter((a: any) => a.actor !== d.me).map((a: any) => <option key={a.actor} value={a.actor}>{a.label || a.actor}</option>)}
                                  </select>)}
                                {!closed && t.assignee && <button className="ghostbtn" disabled={busy} onClick={() => void act(t, "unassign")}>Unassign</button>}
                                {t.status === "open" && !outage && <button className="ghostbtn" disabled={busy} onClick={() => void act(t, "start")}><Play size={15} /> Start work</button>}
                                {t.status === "in-progress" && <button className="ghostbtn" disabled={busy} onClick={() => void act(t, "stop")}>Pause work</button>}
                                </div>}
                              <ol className="mc-hist" data-testid="mc-history" aria-label="Task history">
                                {(detail?.task?.id === t.id ? detail.history : []).map((h: any, i: number) => <li key={i}><b>{HIST[h.op] || h.op}</b> · {when(h.at)} · {h.by === "system" ? "automatic" : who(h.by)}{h.reason ? <span> · {h.reason}</span> : null}</li>)}
                              </ol>
                              </details>
                            </div>
                          )}
                        </div>); })}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </section>
        ))}
      </div>
      {caps && <details className="mc-extra-d"><summary>How this list works</summary><p className="hint left cda-foot">One task per course, layout, hole and problem; repeats are counted, not duplicated. A completed task is kept {caps.resolvedDays} days; a dismissed task is kept for as long as golfers still meet the problem, and {caps.resolvedDays} days after the last time (at most {caps.keepResolved} closed tasks). Limits: {caps.maxActive} open tasks, {caps.perCourse} per course, {caps.newPerHour} new per hour.</p></details>}
    </div>
  );
}
