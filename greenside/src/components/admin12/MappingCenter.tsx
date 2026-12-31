// NEEDS REVIEW (Course Data Admin): the one queue. What the server filed (below) and what a course record itself lacks (no location, no or unfinished
// scorecard, no or unfinished map, a possible duplicate, not published) are one list by course, layout and hole. A lack the server already has a task
// for is not listed twice, and it is gone the moment the course has it. Every line opens the place in the Course Workspace where it is put right.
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
import PinReview from "./PinReview";
import { useRefresh } from "../../lib/refresh"; // [P15-REFRESH]
import { useEffect, useRef, useState } from "react";
import { RefreshCw, ChevronRight, ChevronDown, AlertTriangle, MapPinned, UserCheck, Play, Check, X, RotateCcw, ScanSearch, ClipboardCheck } from "lucide-react";
import { askConfirm } from "../ui/ask9";
import { measureHole } from "../../lib/holeAssoc";
import More from "./More";
import CourseReconcilePanel from "../CourseReconcilePanel";

export const MC_LABEL: Record<string, string> = {
  "map-missing": "No map: nothing drawn in OpenStreetMap", "provider-outage": "Map provider could not be reached", "card-absent": "No scorecard", "card-incomplete": "Scorecard incomplete", "card-par-doubt": "Check the scorecard's par",
  "hole-missing": "Hole not mapped", "hole-unnumbered": "Mapped holes without numbers", "tee-missing": "Tee not mapped", "green-missing": "Green not mapped", "hole-fails-card": "Hole does not fit the scorecard",
  "duplicate-number": "Hole number mapped twice", "ambiguous-build": "Several courses or nines blended", "course-mismatch": "Map does not match the scorecard", "map-unvalidated": "Map not confirmed yet: golfers get no distances", "numbering-suggestion": "Hole numbers look wrong",
  "verified-conflict": "Verified map and scorecard disagree", "routing-break": "Routing break", "hole-outside": "Hole outside the course boundary", "reversed-suspect": "Hole may be drawn backwards", "shape-doubt": "Mapped shape held back",
  "swap-suspect": "Hole numbers may be swapped", "shift-suspect": "Numbering may be shifted",
  "loop-unassigned": "Nine not assigned to its mapped loop", "pin-suggestion": "Golfer pin waiting for review", "location-missing": "No saved location: golfers get no map", "location-state": "Saved position is in another state",
  "edit-check": "Look at this hole once: drawn while the editor had a fault", "card-conflict": "Scorecards disagree", "identity-duplicate": "Duplicate or ambiguous course record", "provider-failing": "Map provider keeps failing for this course",
  "report-map": "Reported: map or distances", "report-card": "Reported: scorecard or course" };
/** Tasks that are not corrected in the mapping editor: the course page (location, scorecard) is where they are fixed. */
const COURSE_PAGE = new Set(["location-missing", "location-state", "card-conflict", "identity-duplicate", "card-par-doubt", "card-incomplete", "card-absent", "report-card"]);
const COURSE_ACT: Record<string, string> = { "report-card": "Open the course", "location-missing": "Open the course to set its location", "location-state": "Open the course to correct its location", "card-conflict": "Open the course to review its scorecards", "identity-duplicate": "Open the course to reconcile its records", "card-par-doubt": "Open the scorecard", "card-incomplete": "Open the scorecard", "card-absent": "Open the scorecard" };
const SEV: Record<string, [string, string]> = { block: ["Distances withheld", "bad"], review: ["Needs review", "warn"], info: ["For information", ""] };
const HIST: Record<string, string> = { detected: "Detected", reopened: "Met again: reopened", "auto-resolved": "Resolved automatically", assigned: "Assigned", unassigned: "Assignment removed", started: "Work started", stopped: "Work paused", resolved: "Marked resolved", dismissed: "Dismissed", retry: "Checked again" };
const VIEWS: [string, string][] = [["active", "Outstanding"], ["in-progress", "In progress"], ["resolved", "Completed"], ["dismissed", "Dismissed"], ["outage", "Provider outages"], ["missing", "Not in GS2"], ["duplicates", "Duplicates"], ["audit", "Stored maps check"]];
const MAIN = new Set(["active", "in-progress", "missing", "duplicates"]); // the rest is in the menu
const MAPPY = ["map-missing", "provider-outage", "provider-failing", "hole-missing", "hole-unnumbered", "tee-missing", "green-missing", "hole-fails-card", "duplicate-number", "ambiguous-build", "course-mismatch", "map-unvalidated", "numbering-suggestion", "verified-conflict", "routing-break", "hole-outside", "reversed-suspect", "swap-suspect", "shift-suspect", "loop-unassigned", "report-map"];
/** Views that are not a task status: they are drawn from the same response as the outstanding list. */
const LOCAL = new Set(["missing", "audit", "duplicates"]);
/** What a course record lacks, as lines of the queue. `have`: the codes the server already has a task for on this course. */
type Lack = { code: string; label: string; say: string; to: string; bad?: boolean };
export function lacks(c: any, have: Set<string>): Lack[] {
  if (c.archived) return []; const out: Lack[] = [], q = c.card?.ask, sc = `course/${c.id}/scorecard${q ? `?${q.nine ? `layout=${encodeURIComponent(`n:${String(q.nine).toLowerCase()}`)}&` : ""}hole=${q.hole}` : ""}`, any = (...k: string[]) => k.some((x) => have.has(x)), at = `course/${c.id}`, map = c.map || {}, card = c.card || {};
  if (card.wait) { const w = card.wait, q2 = [w.nine ? `layout=${encodeURIComponent(`n:${String(w.nine).toLowerCase()}`)}` : "", w.hole ? `hole=${w.hole}` : "", w.tee ? `tee=${encodeURIComponent(w.tee)}` : ""].filter(Boolean).join("&"); return [{ code: "compare", label: "Compare the scorecard", say: `Read by software. ${w.n} question${w.n === 1 ? "" : "s"} to settle.`, to: `course/${c.id}/scorecard${q2 ? `?${q2}` : ""}` }]; }
  if (c.draft) { const need = [!c.located && "its location", card.level !== "complete" && card.level !== "verified" && "its scorecard", map.status !== "complete" && map.status !== "verified" && "its map"].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " and $1"); return [{ code: "draft", label: "Not published yet", say: q ? card.missing[0] : need ? `Still needs ${need}.` : "Ready to publish.", to: q ? sc : `${at}/overview` }]; }
  if (!c.located && !any("location-missing", "location-state")) out.push({ code: "location", label: "No location", say: "Golfers get no map until the course has a place.", to: `${at}/map` });
  if ((card.level === "attention" || card.level === "usable") && !any("card-absent", "card-incomplete", "card-par-doubt", "card-conflict", "report-card")) out.push({ code: "card", label: !c.holes ? "No scorecard" : card.level === "usable" ? "Scorecard not complete" : "Scorecard", say: (card.missing || [])[0] || "", to: sc, bad: card.level === "attention" });
  if (c.located && !any(...MAPPY)) { if (map.assoc === "mismatch") out.push({ code: "mismatch", label: "Map does not match the scorecard", say: map.assocNote || "", to: `${at}/map`, bad: true }); else if (map.status === "none") out.push({ code: "nomap", label: "No saved map", say: "Generate it from OpenStreetMap, or draw it.", to: `${at}/map` }); else if (map.status === "partial") out.push({ code: "partial", label: "Map not complete", say: `${map.holes} of ${map.want} holes.`, to: `${at}/map` }); else if (map.assoc === "review") out.push({ code: "check", label: "Some holes do not fit the scorecard", say: map.assocNote || "", to: `${at}/map` }); }
  if (c.conflicts > 0 && !any("identity-duplicate")) out.push({ code: "twin", label: "Possible duplicate", say: "Two records may be the same course.", to: "review?view=duplicates" });
  return out;
}
const AUDIT_KIND: Record<string, string> = { earlier: "Earlier map, not assigned to a course", orphan: "Its course record is gone", inactive: "Course not served to golfers" };
const when = (t: number | null) => { if (!t) return ""; try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
const layoutLabel = (l: string | null) => (l ? l.replace(/^n:/, "").split("+").map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(" + ") : "Whole course");
/** The deep link into the mapping workspace for a task: course, layout, hole, the issue highlighted. */
/** The course page for a task about the record itself. A reported scorecard opens at its hole. */
export const courseLink = (t: any, from?: string) => { const q = [from ? `from=mapping${from !== "active" ? `.${encodeURIComponent(from)}` : ""}` : "", ...(t.hole && t.code === "report-card" ? [t.layout ? `layout=${encodeURIComponent(t.layout)}` : "", `hole=${t.hole}`] : [])].filter(Boolean).join("&"); return `course/${t.cid}/${t.code === "location-missing" || t.code === "location-state" ? "map" : t.code === "identity-duplicate" ? "overview" : "scorecard"}${q ? `?${q}` : ""}`; };
export const taskLink = (t: any, from?: string) => `course/${t.cid}/map?${from ? `from=mapping${from !== "active" ? "." + encodeURIComponent(from) : ""}&` : ""}${t.layout ? `layout=${encodeURIComponent(t.layout)}&` : ""}${t.hole ? `hole=${t.hole}&` : ""}issue=${encodeURIComponent(t.code)}&msg=${encodeURIComponent(`${MC_LABEL[t.code] || t.code}${t.detail ? `: ${t.detail}` : ""}`.slice(0, 240))}`;

export default function MappingCenter({ adminKey, go, list, onChanged }: { adminKey: string; go: (p: string) => void; list?: any[] | null; onChanged?: () => void }) {
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  // The selected view lives in the address (#/admin/mapping?view=outage), so Back from a course returns to the same list.
  const viewOf = () => { const v = new URLSearchParams(location.hash.split("?")[1] || "").get("view") || "active"; return VIEWS.some(([id]) => id === v) ? v : "active"; };
  const [view, setViewSt] = useState(viewOf);
  const setView = (v: string) => { setViewSt(v); try { history.replaceState(null, "", `#/admin/review${v !== "active" ? `?view=${encodeURIComponent(v)}` : ""}`); } catch { /* */ } };
  useEffect(() => { const on = () => { if (/^#\/admin\/(mapping|review)/.test(location.hash)) setViewSt(viewOf()); }; window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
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
  const turn = useRef(0); // the last list asked for is the one shown: a slower answer to an earlier one is dropped
  const load = async (v = view) => {
    const n = ++turn.current; setErr("");
    try { const j: any = await (await fetch(`/api/admin/courses/mapcenter?status=${encodeURIComponent(LOCAL.has(v) ? "active" : v)}`, { headers: H })).json(); if (n !== turn.current) return; if (j.ok) setD({ view: v, data: j }); else setErr("Couldn't load the list."); }
    catch { if (n === turn.current) setErr("Couldn't load the list. Check the connection."); }
  };
  useEffect(() => { setD(null); setOpen(null); void load(view); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [view, adminKey]);
  useRefresh(() => load(view));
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
  // every stored map compared with its scorecard once more, a page at a time
  const [geo, setGeo] = useState("");
  const checkAll = async () => { let after = "", done = 0; setGeo("Checking…");
    try { do { const x: any = await (await fetch("/api/admin/courses/geoqa", { method: "POST", headers: H, body: JSON.stringify({ after, limit: 10 }) })).json(); if (!x.ok) break; done += x.checked.length; after = x.next || ""; setGeo(`Checking… ${done}/${x.total}`); } while (after); setGeo(`Checked ${done} saved map${done === 1 ? "" : "s"}.`); } catch { setGeo("The check stopped. Check the connection and run it again."); }
    onChanged?.(); };
  // the states whose courses were read, with what GS2 does not have yet: worked through where the state is
  const [states, setStates] = useState<any[]>([]);
  useEffect(() => { let on = true; void (async () => { try { const j: any = await (await fetch("/api/admin/osm-import?action=left", { headers: H })).json(); if (on && Array.isArray(j.states)) setStates(j.states); } catch { /* the list below stands on its own */ } })(); return () => { on = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [adminKey]);
  const c = d?.counts, caps = d?.caps;
  const [more, setMore] = useState(30);
  const codes = new Map<string, Set<string>>(); if (view === "active") for (const co of d?.courses || []) codes.set(co.cid, new Set(co.layouts.flatMap((l: any) => l.holes.flatMap((h: any) => h.tasks.map((t: any) => t.code)))));
  const lack = new Map<string, Lack[]>(); if (d && view === "active") for (const x of list || []) { const l = lacks(x, codes.get(x.id) || new Set()); if (l.length) lack.set(x.id, l); }
  const own = (list || []).filter((x) => lack.has(x.id) && !codes.has(x.id)).sort((a, b) => (b.plays || 0) - (a.plays || 0) || (lack.get(b.id)!.some((l) => l.bad) ? 1 : 0) - (lack.get(a.id)!.some((l) => l.bad) ? 1 : 0) || String(a.name).localeCompare(b.name));
  const lackN = [...lack.values()].reduce((n, l) => n + l.length, 0);
  const lackRow = (l: Lack) => <button key={l.code} className="mc-task mc-lack" data-lack={l.code} onClick={() => (l.code === "twin" ? setView("duplicates") : go(`${l.to}${l.to.includes("?") ? "&" : "?"}from=mapping`))}><span className="mc-task-t"><b>{l.label}</b>{l.bad && <span className="cda-chip bad">Needs attention</span>}</span>{l.say && <span className="mc-task-d">{l.say}</span>}<ChevronRight size={20} aria-hidden /></button>;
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
      <div className="cda-h"><h1>Needs Review</h1><More id="mc-menu" label="More lists and checks" items={[...VIEWS.filter(([id]) => !MAIN.has(id)).map(([id, l]) => ({ label: l, on: () => setView(id), id: `mc-view-${id}` })), { label: "Compare all maps with their scorecards", icon: <ClipboardCheck size={16} aria-hidden />, on: () => void checkAll(), id: "mc-geoqa" }]} /></div>
      {geo && <p className="hint left" role="status" data-testid="mc-geoqa-say">{geo}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {c && (
        <div className="mc-sum" data-testid="mc-counts">
          <span data-count="courses"><b>{c.affectedCourses + own.length}</b> {c.affectedCourses + own.length === 1 ? "course" : "courses"}</span>
          <span data-count="holes"><b>{c.affectedHoles}</b> {c.affectedHoles === 1 ? "hole" : "holes"}</span>
          <span data-count="outstanding"><b>{c.outstanding + lackN}</b> to do{c.inProgress ? `, ${c.inProgress} in progress` : ""}</span>
          <span data-count="completed"><b>{c.completed}</b> completed</span>
        </div>
      )}
      {c && c.outages > 0 && view !== "outage" && <p className="hint left" data-testid="mc-outage-note">{c.outages} course{c.outages > 1 ? "s" : ""} could not be checked because the map provider was unreachable. That is not a missing map. It is checked again a limited number of times: when this list is opened, or when a golfer next opens that course. Nothing runs in between. <button className="cda-link tap" onClick={() => setView("outage")}>Show</button></p>}
      {caps && (caps.full || caps.hit) && (
        <p className="mc-cap" role="status" data-testid="mc-cap"><AlertTriangle size={16} aria-hidden /> {caps.full ? `The queue is full (${caps.active} of ${caps.maxActive} tasks). New problems are not being filed until tasks are completed. ` : ""}{caps.hit ? `${caps.hit.dropped} problem${caps.hit.dropped === 1 ? " was" : "s were"} not filed because a limit was reached (${caps.hit.kind === "course" ? `${caps.perCourse} open tasks per course` : caps.hit.kind === "rate" ? `${caps.newPerHour} new tasks per hour` : `${caps.maxActive} open tasks in all`}), last ${when(caps.hit.at)}. They are filed again when they are next met.` : ""}</p>
      )}
      <div className="cda-filters" role="group" aria-label="Show tasks">
        {VIEWS.filter(([id]) => MAIN.has(id) || view === id).map(([id, label]) => <button key={id} className={view === id ? "on" : ""} aria-pressed={view === id} onClick={() => setView(id)}>{label}{c ? <i>{id === "active" ? c.outstanding + lackN : id === "in-progress" ? c.inProgress : id === "resolved" ? c.completed : id === "dismissed" ? c.dismissed : id === "outage" ? c.outages : id === "missing" ? (c.missingCourses || 0) : id === "duplicates" ? (list || []).filter((x) => x.conflicts > 0).length : null}</i> : null}</button>)}
      </div>
      {!d && !err && <p className="hint left"><span className="spin xs" /> Loading tasks…</p>}
      {view === "duplicates" && <div className="cda-panel"><CourseReconcilePanel adminKey={adminKey} onOpen={(id) => go(`course/${id}?from=mapping.duplicates`)} /></div>}
      {d && view === "missing" && (
        <section className="mc-course mc-extra" data-testid="mc-missing">
          {!(d.missing || []).length ? <p className="hint left" data-testid="mc-missing-empty">Every course golfers played is in GS2.</p> : (
            <ul className="mc-rows">
              {(d.missing || []).map((m: any, i: number) => (
                <li key={i} data-missing={m.name}>
                  <div><b>{m.name}</b><span>{[m.where, m.n ? `played ${m.n} time${m.n === 1 ? "" : "s"}${m.days > 1 ? ` on ${m.days} days` : ""}` : "opened, not played yet", `last ${when(m.lastAt)}`, m.located ? "" : "no location known"].filter(Boolean).join(" · ")}</span>{m.why && <span>{m.why}</span>}</div>
                  {m.cid ? <button className="ghostbtn" onClick={() => go(`course/${m.cid}`)} aria-label={`Open the record of ${m.name}`}>Open record</button> : <button className="ghostbtn" onClick={() => { try { sessionStorage.setItem("gs2_find_course", m.name); } catch { /* */ } go(""); }} aria-label={`Find ${m.name}`}>Find course</button>}
                </li>))}
            </ul>)}
          {(c?.missingCourses || 0) > (d.missing || []).length && <p className="hint left">Showing the {(d.missing || []).length} most played of {c.missingCourses}.</p>}
        </section>)}
      {d && view === "audit" && (
        <section className="mc-course mc-extra" data-testid="mc-audit">
          <p className="hint left">Checks every stored map against its scorecard. No map is changed.</p>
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
      {d && !LOCAL.has(view) && !d.courses.length && !own.length && !(view === "active" && states.length) && <p className="hint left" data-testid="mc-empty">{view === "active" ? "Nothing is outstanding." : view === "outage" ? "No provider outage is open." : "No tasks in this view."}</p>}
      {d && !LOCAL.has(view) && d.total > d.shown && <p className="hint left">Showing the {d.shown} highest-priority tasks of {d.total}.</p>}
      {view === "active" && <PinReview adminKey={adminKey} onChanged={() => { void load(view); onChanged?.(); }} go={go} />}
      <div className="mc-list">
        {(LOCAL.has(view) ? [] : d?.courses || []).map((co: any) => (
          <section key={co.cid} className="mc-course" data-course={co.cid}>
            <header className="mc-course-h">
              <div><b>{co.name}</b><span>{[co.where, `${co.tasks} task${co.tasks === 1 ? "" : "s"}`, co.holes ? `${co.holes} hole${co.holes === 1 ? "" : "s"}` : "", co.demand ? `met by ${co.demand} golfer request${co.demand === 1 ? "" : "s"} in the last ${d.demandDays} days` : ""].filter(Boolean).join(" · ")}</span></div>
              <button className="ghostbtn" onClick={() => go(`course/${co.cid}/overview?from=mapping${view !== "active" ? `.${view}` : ""}`)}>Open course</button>
            </header>
            {lack.has(co.cid) && <div className="mc-tasks mc-lacks">{lack.get(co.cid)!.map(lackRow)}</div>}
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
                            <button className="mc-task-main" onClick={() => (outage ? void openTask(t) : COURSE_PAGE.has(t.code) ? go(courseLink(t, view)) : go(taskLink(t, view)))}>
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
                              {outage && <p className="hint left">No map source could be reached when this course was last asked for. This says nothing about the course itself.{t.retryN ? ` Asked again automatically ${t.retryN} time${t.retryN === 1 ? "" : "s"}.` : ""}{closed ? "" : t.retryN < (caps?.maxRetry ?? 6) ? (t.retryAt ? ` Next automatic check: the first time this list is opened, or a golfer opens this course, after ${when(t.retryAt)} (${t.retryN} of ${caps?.maxRetry ?? 6} automatic checks used). Nothing checks in between.` : "") : ` Automatic checks have stopped after ${t.retryN} attempts. Use "Check again now"; the outage also closes by itself if a golfer's later request for this course gets an answer.`}</p>}
                              <div className="mc-acts">
                                {!outage && (COURSE_PAGE.has(t.code) ? <button className="primary" onClick={() => go(courseLink(t, view))}><MapPinned size={15} /> {COURSE_ACT[t.code]}</button> : <button className="primary" onClick={() => go(taskLink(t, view))}><MapPinned size={15} /> Open in the mapping editor</button>)}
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
        {own.slice(0, more).map((x) => <section key={x.id} className="mc-course" data-course={x.id}><header className="mc-course-h"><div><b>{x.name}</b><span>{[x.where, x.plays ? `played ${x.plays} time${x.plays === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}</span></div><button className="ghostbtn" onClick={() => go(`course/${x.id}/overview?from=mapping`)}>Open course</button></header><div className="mc-tasks mc-lacks">{lack.get(x.id)!.map(lackRow)}</div></section>)}
      </div>
      {d && view === "active" && states.length > 0 && <section className="mc-course" data-testid="mc-states"><header className="mc-course-h"><div><b>Not in GS2 yet</b></div></header><div className="mc-tasks mc-lacks">{states.map((s) => <button key={s.id} className="mc-task mc-lack" data-state={s.id} onClick={() => go(`imports?state=${s.id}`)}><span className="mc-task-t"><b>{s.name}</b></span><span className="mc-task-d">{s.left} course{s.left === 1 ? "" : "s"} to finish</span><ChevronRight size={20} aria-hidden /></button>)}</div></section>}
      {own.length > more && <button className="ghostbtn" onClick={() => setMore(more + 60)}>Show more ({own.length - more})</button>}
      {caps && <details className="mc-extra-d"><summary>How this list works</summary><p className="hint left cda-foot">One task per course, layout, hole and problem; repeats are counted, not duplicated. A completed task is kept {caps.resolvedDays} days; a dismissed task is kept for as long as golfers still meet the problem, and {caps.resolvedDays} days after the last time (at most {caps.keepResolved} closed tasks). Limits: {caps.maxActive} open tasks, {caps.perCourse} per course, {caps.newPerHour} new per hour.</p></details>}
    </div>
  );
}
