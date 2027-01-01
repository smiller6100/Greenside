// [P15-LIVE] Course Management, Live Course: who is on the course now. Every view (map, groups, attention, leaderboard)
// and every count is drawn from one board (src/lib/liveBoard.ts) through one filter, so they always agree.
// Privacy: a group shared for pace (everyday, league, Ryder Cup) has no names, scores or location here; it is placed on
// the hole its scores put it on, and drawn as an estimate. Only a golfer's own shared location is drawn as a location.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Maximize2, Tv, SlidersHorizontal, X } from "lucide-react";
import CourseBoardMap, { type MapDot } from "../tv/CourseBoardMap";
import { ProvTag } from "../PaceProv";
import GsLoading from "../GsLoading";
import { useOverlay } from "../../lib/overlay9";
import { useMediaQuery } from "../../lib/useScrollLock";
import { authHeaders } from "../../lib/account";
import { validCourseId, courseMapIdent, idMapKey } from "../../lib/courseMapIdentity";
import { useCourseDisplay } from "../../lib/courseDisplay";
import { bottleneckText, fmtDuration, isBehind, needsAttention, paceLabel, SOURCE_LABEL, type RangerMark } from "../../lib/pace";
import { drawingCovers, filterBoard, liveCounts, liveLeaderboards, placeGroups, type LiveBoard } from "../../lib/liveBoard";
import type { FieldAct, markRanger } from "../../lib/org";
import { plural } from "../../lib/spectStatus";
import { askText } from "../ui/ask9";
const CourseMapGL = lazy(() => import("../CourseMapGL"));

export type LiveTab = "map" | "groups" | "attention" | "leaders";
type LL = [number, number];
type Props = {
  orgId: string; board: LiveBoard; intel: any; ranger: Record<string, RangerMark | null>; seen: Record<string, any>;
  tab: LiveTab; setTab: (t: LiveTab) => void; event: string; setEvent: (e: string) => void;
  canBoard: boolean; canCheck: boolean; busy: string; act: (code: string, group: string, action: FieldAct, more?: { hole?: number; text?: string; groups?: string[]; was?: number }) => Promise<Awaited<ReturnType<typeof markRanger>> | null>; byWho: (m?: RangerMark | null) => string;
  updated: number | null; connErr: string; refresh: () => void; now: number;
  sim: { on: boolean; can: boolean; busy: boolean; start: () => void } | null;
};
const COLOR: Record<string, string> = { onpace: "#1d7a4a", ahead: "#1d7a4a", behind: "#a35a00", wellbehind: "#b3271b", unknown: "#566274" };
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const age = (ms: number) => (ms < 60_000 ? "now" : `${Math.round(ms / 60_000)} min ago`);
const badge = (g: any) => String(g.tvNo ?? (g.groupId === "\u2014" ? "\u2022" : g.groupId)).slice(0, 3);
const titleOf = (g: any) => (g.src === "everyday" ? (g.simulated ? g.eventName : "Everyday group") : g.label);
const subOf = (g: any) => (g.src === "everyday" ? "" : g.eventName);
const ahead = (p: any, by: Map<string, any>) => { const q = by.get(p.ahead.key); return q ? `${q.src === "everyday" ? "everyday group" : titleOf(q)}${q.tvNo ? ` ${q.tvNo}` : ""}` : "the next group"; };
const gapText = (p: any, by: Map<string, any>) => (!p?.ahead ? "" : p.ahead.holes === 0 ? `Same hole as ${ahead(p, by)}` : `${plural(p.ahead.holes, "hole")} to ${ahead(p, by)}`);

function Pace({ g }: { g: any }) {
  if (g.quietMin != null) return <span className="pz-chip pz-unknown">No update {g.quietMin} min</span>;
  const p = g.pace; return <span className={`pz-chip pz-${p.status}`} title={p.basis === "estimated" ? "Estimated from holes scored" : p.basis === "measured" ? "From score times" : undefined}>{p.basis === "estimated" && /min (behind|ahead)/.test(paceLabel(p)) ? "~" : ""}{paceLabel(p)}</span>;
}
const Badge = ({ g }: { g: any }) => <span className="lc-badge" style={{ background: COLOR[g.quietMin != null ? "unknown" : g.pace?.status] || COLOR.unknown }} aria-hidden="true">{badge(g)}</span>;
const at0 = (g: any) => (g.curHole ? `Hole ${g.curHole}` : g.pace?.sentOff ? `Off at ${clock(g.pace.sentOff)}` : "Not started");
const where = (g: any) => (g.live ? "GPS" : g.pace?.posSource === "observed" ? "Seen by staff" : "Estimated");

/** The hole map of the course being watched when the club's own drawing does not show it (a round on another course). */
function useHoleMap(c: { lat: number; lng: number; courseId: string | null; round: any } | null) {
  const [d, setD] = useState<{ key: string; holes: any[] } | null>(null);
  const st = c?.round?.state; const cid = c && validCourseId(c.courseId) && !st?.courseLayout && !(Array.isArray(st?.nines) && st.nines.length) ? c.courseId : null;
  const key = c ? `${c.lat.toFixed(4)},${c.lng.toFixed(4)},${cid || ""}` : "";
  useEffect(() => {
    if (!c) return; let on = true;
    (async () => { let holes: any[] = []; try { const r = await fetch(`/api/holemap?lat=${c.lat}&lng=${c.lng}${cid ? `&cid=${encodeURIComponent(cid)}` : ""}`, cid ? { headers: authHeaders() } : undefined); const x: any = await r.json(); holes = x?.available && Array.isArray(x.holes) ? x.holes : []; } catch { /* the holes are listed instead */ } if (on) setD({ key, holes }); })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return d && d.key === key ? d.holes : null;
}

export default function LiveCourse(p: Props) {
  const { board: all, now, tab, setTab } = p;
  const wide = useMediaQuery("(min-width: 720px)");
  const [courseKey, setCourseKey] = useState(""); const [loc, setLoc] = useState<"all" | "on" | "off">("all"); const [people, setPeople] = useState(false);
  const [open, setOpen] = useState(false); const [sel, setSel] = useState<string | null>(null);
  const [last, setLast] = useState<{ x: any; act: "out" | "in"; keys: string[]; at: Record<string, number> } | null>(null); // the last start or finish recorded HERE, which one more tap takes back
  const go = async (x: any, act: "out" | "in", groups?: string[]) => { const r = await p.act(x.eventCode, x.groupId, act, groups ? { groups } : undefined), keys = r?.ok && !r.already ? r.fresh || [] : []; // (what a colleague recorded first is theirs to take back)
    setLast(keys.length ? { x, act, keys, at: Object.fromEntries(keys.map((g) => [g, r!.all?.[`${x.eventCode}:${g}`]?.[act] || 0])) } : null); };
  const back = () => { if (!last) return; for (const k of last.keys) void p.act(last.x.eventCode, k, last.act === "out" ? "notout" : "notin", { was: last.at[k] }); setLast(null); };
  const [fs, setFs] = useState(false); const fsRef = useRef<HTMLDivElement>(null);
  useOverlay({ open: fs, onClose: () => setFs(false), panel: fsRef, lockScroll: false, trapFocus: false });

  const course = all.courses.find((c) => c.key === courseKey) || [...all.courses].sort((a, b) => n(all, b.key) - n(all, a.key))[0] || null;
  const here = useMemo(() => filterBoard(all, { course: course?.key }), [all, course?.key]);
  const evOk = p.event === "all" || (p.event === "everyday" ? here.groups.some((g) => g.src === "everyday") : here.events.some((e) => e.code === p.event));
  const event = evOk ? p.event : "all", mixed = here.groups.some((g) => g.sharingCount > 0) && here.groups.some((g) => !g.sharingCount), locOn = mixed && (tab === "map" || tab === "groups") ? loc : "all";
  const b = useMemo(() => filterBoard(here, { event, location: locOn }), [here, event, locOn]);
  const c = liveCounts(b), attention = needsAttention(b.paceGroups, p.ranger as any, now), todo = attention.filter((a) => !a.recent).length;
  const byKey = new Map(all.groups.map((g) => [g.key, g])), g = (sel && b.groups.find((x) => x.key === sel)) || null;

  // the drawing: the course of the groups being watched; the club's own course when nobody is out
  const mapKey = useMemo(() => { const st = course?.round?.state; const id = st ? courseMapIdent({ courseId: st.courseId, layout: st.courseLayout, nines: st.nines }) : null; return id ? idMapKey(id).slice(4) : null; }, [course]);
  const disp = useCourseDisplay(p.orgId, undefined, !!p.orgId, mapKey);
  const map = disp.data?.state === "mapped" ? disp.data.map : null;
  const drawn = map && (!course || drawingCovers(map.bounds, course.lat, course.lng)) ? map : null;
  const other = useHoleMap(!drawn && course && disp.data ? course : null); // no drawing for this course: the round's own hole map, over satellite
  const line = useMemo(() => { const m = new Map<number, LL[]>(); if (drawn) for (const h of drawn.holes) m.set(h.n, h.line.length ? h.line : h.green ? [h.green] : []); else for (const h of other || []) if (h?.ref && Array.isArray(h.tee) && Array.isArray(h.greenC)) m.set(Number(h.ref), [h.tee, h.greenC]); return m; }, [drawn, other]);
  const places = placeGroups(b.groups, (k) => { const l = line.get(k); return l ? { line: l } : null; }, (la, ln) => (drawn ? drawingCovers(drawn.bounds, la, ln, 0.002) : true));
  const at = new Map(places.map((x) => [x.key, x]));
  const canPeople = b.groups.some((x) => x.roster.filter((m: any) => m.fix).length > 1), showPeople = people && canPeople;
  const dots: MapDot[] = showPeople
    ? b.groups.flatMap((x) => x.roster.filter((m: any) => m.fix).map((m: any) => ({ key: `${x.key}|${m.id}`, label: (m.name || "?").slice(0, 1).toUpperCase(), title: `${m.name}, ${titleOf(x)}`, lat: m.fix.lat, lng: m.fix.lng, hole: x.curHole, color: COLOR[x.pace.status] || COLOR.unknown, fresh: true, estimated: false })))
    : b.groups.filter((x) => at.has(x.key)).map((x) => { const q = at.get(x.key)!; return { key: x.key, label: badge(x), title: `${titleOf(x)}, hole ${x.curHole || "not known"}, ${x.quietMin != null ? "no recent update" : paceLabel(x.pace)}, ${q.how === "live" ? "GPS" : q.how === "last" ? "last known place" : "estimated from scores"}`, lat: q.lat, lng: q.lng, hole: q.hole, color: COLOR[x.quietMin != null ? "unknown" : x.pace.status] || COLOR.unknown, fresh: q.how === "live", estimated: q.how === "hole", alert: isBehind(x.pace.status) }; });
  const kinds = new Set(showPeople ? ["live"] : places.map((x) => x.how)), unplaced = b.groups.filter((x) => !at.has(x.key));
  const name = (drawn ? disp.data?.course?.name || course?.name : course?.name) || "";

  const filters = [
    all.courses.length > 1 && <label key="c">Course<select value={course?.key || ""} onChange={(e) => { setCourseKey(e.target.value); setSel(null); }}>{all.courses.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>,
    (here.events.length > 1 || (here.events.length > 0 && here.groups.some((x) => x.src === "everyday"))) && <label key="e">Playing<select value={event} onChange={(e) => p.setEvent(e.target.value)}><option value="all">Everyone</option>{here.groups.some((x) => x.src === "everyday") && <option value="everyday">Everyday golf</option>}{here.events.map((e) => <option key={e.code} value={e.code}>{e.name}</option>)}</select></label>,
    mixed && (tab === "map" || tab === "groups") && <label key="l">Location<select value={loc} onChange={(e) => setLoc(e.target.value as any)}><option value="all">All groups</option><option value="on">Sharing GPS</option><option value="off">Not sharing</option></select></label>,
    canPeople && tab === "map" && <label key="m">Markers<select value={people ? "p" : "g"} onChange={(e) => setPeople(e.target.value === "p")}><option value="g">Groups</option><option value="p">Golfers</option></select></label>,
  ].filter(Boolean);
  const active = (event !== "all" ? 1 : 0) + (locOn !== "all" ? 1 : 0) + (showPeople ? 1 : 0);
  const sum = [plural(c.groups, "group"), plural(c.golfers, "golfer"), ...(c.events ? [plural(c.events, "event")] : [])];

  const holesOf = (q: any): number[] => (q.nums && q.nums.length ? q.nums : Array.from({ length: q.pars?.length || 18 }, (_: any, i: number) => i + 1));
  const seenOn = (x: any) => <select className="cm-input sm" aria-label={`Seen on hole: ${titleOf(x)}`} value="" disabled={p.busy === x.key} onChange={(e) => { const h = Number(e.target.value); if (h) p.act(x.eventCode, x.groupId, "seen", { hole: h }); }}><option value="">Seen on…</option>{holesOf(x.pace).map((h) => <option key={h} value={h}>Hole {h}</option>)}</select>;
  /** What staff recorded about a group. */
  const said = (k: string) => { const r = p.seen[k]; return !r ? null : <>{r.hole > 0 && <div className="sub pz-mark">Seen on hole {r.hole} {age(now - r.at)}</div>}{r.note?.text && <div className="sub lc-said">{r.note.text}</div>}</>; };
  const note = async (x: any) => { const t = await askText(titleOf(x), { title: "Note for staff", initial: p.seen[x.key]?.note?.text || "", line: 140, confirmLabel: "Save" }); if (t != null) p.act(x.eventCode, x.groupId, "note", { text: t }); };
  const many = b.events.length > 1 || b.groups.some((x) => x.src === "everyday"); // one event out: its name on every row says nothing
  const row = (x: any) => (
    <button type="button" className={"lc-row" + (sel === x.key ? " on" : "")} data-group={x.key} data-src={x.src} aria-pressed={sel === x.key} onClick={() => setSel(sel === x.key ? null : x.key)}>
      <Badge g={x} /><span className="lc-row-m"><b>{titleOf(x)}</b>{many && subOf(x) && <small>{subOf(x)}</small>}
        <small><span>{at0(x)} · thru {x.thru}</span>{x.pace.elapsedMin != null ? ` · ${fmtDuration(x.pace.elapsedMin)}` : ""}</small></span>
      <span className="lc-row-r"><Pace g={x} /><small>{x.pace.isCause && x.pace.waitingBehind ? `${plural(x.pace.waitingBehind, "group")} waiting` : where(x)}</small></span>
    </button>);
  const detail = () => !g ? null : (
    <section className="lc-detail" data-testid="lc-detail" aria-label={titleOf(g)}>
      <div className="lc-detail-h"><Badge g={g} /><div><b>{titleOf(g)}</b><small>{[g.srcLabel, subOf(g)].filter(Boolean).join(" · ")}</small></div>{(wide || tab !== "map") && <button type="button" className="lc-x" aria-label="Close group" onClick={() => setSel(null)}><X size={18} /></button>}</div>
      <dl><div><dt>Hole</dt><dd>{g.curHole || "Not known"} <em>{where(g)}{g.live && g.acc != null ? ` ±${Math.round(g.acc)} m` : ""}</em></dd></div>
        <div><dt>Thru</dt><dd>{g.thru} of {g.holes}</dd></div>
        <div><dt>Pace</dt><dd><Pace g={g} /></dd></div>
        {g.pace.elapsedMin != null && <div><dt>Time</dt><dd>{fmtDuration(g.pace.elapsedMin)}</dd></div>}
        {g.pace.finishAt && <div><dt>Finish</dt><dd>~{clock(g.pace.finishAt)}</dd></div>}
        {gapText(g.pace, byKey) && <div><dt>Gap</dt><dd>{gapText(g.pace, byKey)}</dd></div>}
        {!g.paceOnly && <div><dt>Sharing GPS</dt><dd>{g.sharingCount} of {g.total}{!g.live && g.ageMs != null ? <em>last {age(g.ageMs)}</em> : null}</dd></div>}
        {g.quietMin == null && g.pace.status !== "unknown" && <div><dt>Based on</dt><dd><ProvTag p={g.pace.prov.pace} /></dd></div>}</dl>
      {said(g.key)}
      {p.canBoard && <div className="lc-acts">{seenOn(g)}<button type="button" className="cm-btn ghost sm" disabled={p.busy === g.key} onClick={() => note(g)}>Note</button>
        {g.pace.sentOff && !g.thru && <button type="button" className="cm-btn ghost sm" disabled={p.busy === g.key} onClick={() => p.act(g.eventCode, g.groupId, "notout")}>Not started</button>}
        <button type="button" className="cm-btn ghost sm" disabled={p.busy === g.key} onClick={() => { go(g, "in"); setSel(null); }}>Finished</button></div>}
      {g.roster.length > 0 && <ul className="lc-people">{g.roster.map((m: any) => <li key={m.id}><span>{m.name}</span><b>{m.score || "\u2013"}</b></li>)}</ul>}
    </section>);
  const nobody = () => (
    <div className="lc-none" data-testid="lc-none"><b>{all.groups.length ? "No groups match" : "Nobody is on the course"}</b>
      {all.groups.length ? <button className="cm-btn ghost sm" onClick={() => { p.setEvent("all"); setLoc("all"); }}>Show everyone</button>
        : p.sim && !p.sim.on && p.sim.can ? <button className="cm-btn primary sm" data-testid="lc-sim-start" disabled={p.sim.busy} onClick={p.sim.start}>Start simulation</button> : null}</div>);
  const waiting = () => { // who goes next: by event, in the order they go
    const by = new Map<string, any[]>(); for (const x of b.waiting) by.set(x.eventCode, [...(by.get(x.eventCode) || []), x]);
    return [...by.values()].map((l) => { const holes = new Set(l.map((x) => x.pace.startHole)), e = l[0], first = [...l].sort((x, y) => (x.pace.teeAt ?? 0) - (y.pace.teeAt ?? 0) || x.pace.startHole - y.pace.startHole || String(x.groupId).localeCompare(String(y.groupId), undefined, { numeric: true }));
      const page = e.src === "outing" ? `#/org/outing/${p.orgId}/${e.eventCode}/registration` : e.src === "tournament" ? `#/t/${e.eventCode}?cm=${p.orgId}` : "";
      return <div className="lc-wait" data-testid="lc-waiting" key={e.eventCode}><h3>{subOf(e) || "Everyday golf"}<span>{l.length} not started</span>{page && p.canCheck && <a className="lc-link" href={page}>Check-in</a>}
        {p.canBoard && holes.size > 1 && <button type="button" className="cm-btn primary sm" data-testid="lc-allout" disabled={!!p.busy} onClick={() => go(e, "out", l.map((x) => x.groupId))}>Send all {l.length} off</button>}</h3>
        {first.map((x) => <div key={x.key} className="lc-wrow" data-group={x.key}><Badge g={x} /><span><b>{titleOf(x)}</b><small>{[x.pace.teeAt ? clock(x.pace.teeAt) : "", holes.size > 1 ? `Hole ${holesOf(x.pace)[x.pace.startHole - 1]}` : "", x.roster.length ? x.roster.map((m: any) => m.name).join(", ") : plural(x.total, "golfer")].filter(Boolean).join(" \u00b7 ")}</small>{said(x.key)}</span>
          {p.canBoard && <button type="button" className="cm-btn ghost sm" disabled={p.busy === x.key} onClick={() => go(x, "out")}>Send off</button>}</div>)}</div>; }); };
  const jams = b.bottlenecks.filter((x) => x.causeKey || x.groups.length > 2); // two groups near each other, neither slow, is ordinary golf
  const unsure: any[] = (p.intel?.dedup?.possible || []) as any[];

  return (
    <div className="lc" data-testid="live-course" data-groups={c.groups} data-golfers={c.golfers} data-events={c.events}>
      <div className="lc-top">
        <div className="lc-sum" role="status" data-testid="lc-sum">{p.updated ? <><b>{sum[0]}</b>{sum.slice(1).map((x) => <span key={x}>{x}</span>)}{c.waiting > 0 && <span>{c.waiting} not started</span>}</> : <span>{p.connErr ? "Not available" : "Loading"}</span>}</div>
        <button type="button" className={"lc-upd" + (p.connErr ? " err" : "")} data-testid="lc-refresh" onClick={p.refresh} aria-label={`${p.connErr === "denied" ? "Access removed" : p.connErr ? "Offline" : "Live"}${p.updated && p.connErr !== "denied" ? ` · ${clock(p.updated)}` : ""}. Refresh`}>{p.connErr === "denied" ? "Access removed" : p.connErr ? `Offline${p.updated ? ` · ${clock(p.updated)}` : ""}` : p.updated ? `Live · ${clock(p.updated)}` : ""}</button>
        {filters.length > 0 && <button type="button" className={"lc-filt" + (active ? " on" : "")} aria-label={`Filter${active ? `, ${active} on` : ""}`} aria-expanded={open} aria-controls="lc-filters" onClick={() => setOpen(!open)}><SlidersHorizontal size={16} aria-hidden="true" /><span className="lc-w">Filter</span>{active ? <i>{active}</i> : null}</button>}
        <a className="lc-scr" href="#/org/clubhouse" data-testid="lc-screens" aria-label="Clubhouse screens"><Tv size={16} aria-hidden="true" /><span className="lc-w">Screens</span></a>
      </div>
      {open && filters.length > 0 && <div className="lc-filters" id="lc-filters">{filters}</div>}
      <div className="cm-lctabs lc-tabs" role="group" aria-label="Live Course views">
        {([["map", "Map", "Course map"], ["groups", "Groups", "Groups and pace"], ["attention", "Attention", "Needs attention"], ["leaders", "Leaders", "Leaders, live leaderboard"]] as const).map(([k, t, l]) => (
          <button key={k} type="button" className={tab === k ? "on" : ""} aria-pressed={tab === k} aria-label={k === "attention" && todo ? `${l}, ${todo}` : l} onClick={() => setTab(k)}>{t}{k === "attention" && todo > 0 && <span className="pz-count" aria-hidden="true">{todo}</span>}</button>))}
      </div>

      {last && <div className="lc-undo" role="status" data-testid="lc-undo"><span>{last.keys.length > 1 ? `${last.keys.length} groups` : titleOf(last.x)} {last.act === "out" ? "sent off" : "finished"}</span><button type="button" onClick={back}>Undo</button><button type="button" className="lc-x" aria-label="Dismiss" onClick={() => setLast(null)}><X size={16} /></button></div>}

      {tab === "map" && <div className="lc-mapgrid"><div>
        <div ref={fsRef} className={"cm-mapwrap lc-map" + (fs ? " fsmap" : "") + (drawn || (other && other.length > 0) || !disp.data ? "" : " none")} style={fs ? { position: "fixed", inset: 12, zIndex: 80, minHeight: 0 } : undefined}>
          {(drawn || (other && other.length > 0)) && <div className="cm-maptools"><button type="button" aria-label={fs ? "Close full screen" : "Full screen"} onClick={() => setFs(!fs)}>{fs ? <X size={20} /> : <Maximize2 size={16} />}</button></div>}
          {drawn ? (
            <div className="dsp-staffmap" data-testid="lc-course" data-groups={dots.length} data-course-id={disp.data?.course?.id || ""}>
              <CourseBoardMap holes={drawn.holes} markers={[]} dots={dots} selected={sel} onPick={(k) => { const id = k.split("|")[0]; setSel(sel === id ? null : id); }} label={`${name || "Course"} map with ${plural(dots.length, "marker")}`} /></div>
          ) : course && other && other.length > 0 ? (
            <Suspense fallback={<div className="cm-gl-load"><GsLoading inline label="Loading course map" timeoutMs={0} /></div>}>
              <div data-testid="lc-satellite" data-groups={dots.length} className="lc-sat"><CourseMapGL center={{ lat: course.lat, lng: course.lng }} greens={other.filter((h) => h.greenC && isFinite(h.greenC[0])).map((h) => ({ num: h.ref || 0, lat: h.greenC[0], lng: h.greenC[1] }))} groups={dots as any} holes={other} focus={g && at.get(g.key) ? { ...at.get(g.key)!, key: g.key } : null} /></div>
            </Suspense>
          ) : (
            <div className="lc-nomap" data-testid="lc-nocourse" data-state={disp.data?.state || ""}>
              <b>{!disp.data ? (disp.status ? "Course map unavailable" : "Loading the course") : course && drawingCovers(map?.bounds, course.lat, course.lng) === false ? `${name}: no hole map` : disp.data.state === "unset" ? "No course is set for this club yet" : disp.data.state === "checking" ? `${name}: map being checked` : disp.data.state === "unavailable" ? `${name}: map unavailable right now` : `${name}: not mapped yet`}</b>
              {disp.data?.state === "unset" && !course && <a className="cm-btn primary sm" href="#/org/clubhouse">Choose the course</a>}
              {b.groups.length > 0 && <HoleStrip groups={b.groups} sel={sel} pick={setSel} />}
            </div>)}
          {g && (fs || !wide) && (drawn || (other && other.length > 0)) ? <div className="lc-strip" data-testid="lc-strip"><Badge g={g} /><span><b>{titleOf(g)}</b><small>{at0(g)} · thru {g.thru} · {where(g)}</small></span><Pace g={g} /><button type="button" className="lc-x" aria-label="Close group" onClick={() => setSel(null)}><X size={18} /></button></div>
          : (drawn || (other && other.length > 0)) && <div className="lc-legend" aria-label="Markers">{name && <b>{name}{disp.data?.course?.layout && drawn ? ` · ${disp.data.course.layout}` : ""}</b>}
            {kinds.has("live") && <span className="k-live">GPS</span>}{kinds.has("hole") && <span className="k-hole">Estimated</span>}{kinds.has("last") && <span className="k-last">Last known</span>}{p.updated && !b.groups.length ? <span>No groups out</span> : null}</div>}
        </div>
        {(drawn || (other && other.length > 0)) && unplaced.length > 0 && <p className="lc-note" data-testid="lc-unplaced">Not on the map: {unplaced.map(titleOf).join(", ")}</p>}
        {p.updated && !b.groups.length ? nobody() : null}
      </div>{(g || wide) && <aside>{g ? detail() : b.groups.length > 0 && <div className="lc-list">{[...b.groups].sort(order).map((x) => <div key={x.key}>{row(x)}</div>)}</div>}</aside>}</div>}

      {tab === "groups" && <>
        {!b.groups.length ? (p.updated ? nobody() : null) : wide ? (
          <div className="cm-panel lc-tablewrap"><table className="cm-gtable"><thead><tr><th>Group</th><th className="c-play">Playing</th><th>Hole</th><th>Thru</th><th>Time</th><th>Pace</th><th className="c-gap">Gap ahead</th><th>Position</th></tr></thead>
            <tbody>{[...b.groups].sort(order).map((x) => <tr key={x.key} data-group={x.key} className={sel === x.key ? "on" : ""} onClick={() => setSel(sel === x.key ? null : x.key)}>
              <td><button type="button" className="lc-namebtn" aria-pressed={sel === x.key}><Badge g={x} /> <span>{titleOf(x)}<small className="c-sub">{x.src === "everyday" ? "" : subOf(x) || x.srcLabel}</small></span></button></td><td className="c-play"><span className={"pz-src pz-src-" + x.src} data-src={x.src}>{x.srcLabel}</span> {subOf(x)}</td><td>{x.curHole || "\u2013"}</td><td>{x.thru} of {x.holes}</td><td>{x.pace.elapsedMin != null ? fmtDuration(x.pace.elapsedMin) : "\u2013"}</td>
              <td><Pace g={x} />{x.pace.isCause && x.pace.waitingBehind ? <span className="pz-cause">{plural(x.pace.waitingBehind, "group")} waiting</span> : null}</td><td className="c-gap">{gapText(x.pace, byKey) || "\u2013"}</td><td>{where(x)}</td></tr>)}</tbody></table></div>
        ) : <div className="lc-list">{[...b.groups].sort(order).map((x) => <div key={x.key}>{row(x)}{sel === x.key && detail()}</div>)}</div>}
        {wide && g && detail()}
        {waiting()}
        {unsure.length > 0 && <p className="lc-note inav-unsure" role="note" data-intel8="uncertain">Possibly the same golfers, counted twice: {unsure.slice(0, 4).map((u: any) => `${SOURCE_LABEL[u.a as keyof typeof SOURCE_LABEL] || u.a} and ${SOURCE_LABEL[u.b as keyof typeof SOURCE_LABEL] || u.b}`).join("; ")}</p>}
      </>}

      {tab === "attention" && <div data-testid="lc-attention">
        {jams.map((x) => <div className={"pz-alert pz-conf-" + x.confidence} role="status" key={x.courseKey + x.pid} data-hole={x.hole} data-confidence={x.confidence}><AlertTriangle size={18} className="pz-alert-ic" aria-hidden="true" /><div className="pz-alert-body">
          <div className="pz-alert-t">{x.confidence === "confirmed" ? "Bottleneck" : x.causeKey ? "Likely bottleneck" : "Groups close together"} at hole {x.hole}</div><div className="pz-alert-s">{bottleneckText(x, (k) => { const q: any = byKey.get(k); return q ? titleOf(q) + (b.events.length > 1 && subOf(q) ? ` (${subOf(q)})` : "") : "a group"; })}</div></div></div>)}
        {!attention.length && jams.length ? null : !attention.length ? (p.updated ? (b.groups.length ? <div className="lc-none"><Check size={20} aria-hidden="true" /><b>No slow groups</b></div> : nobody()) : null)
          : attention.map(({ g: q, mark, recent, blocked }) => { const x: any = byKey.get(q.key); const k = q.key, [ev, gid] = [q.eventCode, q.groupId]; return (
            <div className={"pz-row lc-att" + (recent ? " done" : "")} key={k} data-key={k}><Badge g={x} />
              <div className="pz-main"><div className="nm">{titleOf(x)} <Pace g={x} /></div>
                <div className="sub">{[subOf(x), `Hole ${q.curHole}`, q.isCause && q.waitingBehind ? `${plural(q.waitingBehind, "group")} waiting behind` : "", blocked ? `held up by ${byKey.get(q.blockedByKey!) ? titleOf(byKey.get(q.blockedByKey!)) : "the group ahead"}` : ""].filter(Boolean).join(" · ")}</div>
                {mark && <div className="sub pz-mark">Contacted {age(now - mark.at)} by {p.byWho(mark)}</div>}{said(k)}</div>
              {p.canBoard && <div className="pz-acts">{recent ? <button className="cm-btn ghost sm" disabled={p.busy === k} onClick={() => p.act(ev, gid, "clear")}>Undo</button> : <button className="cm-btn primary sm" disabled={p.busy === k} onClick={() => p.act(ev, gid, "contacted")}>Contacted</button>}
                {seenOn(x)}</div>}
            </div>); })}
      </div>}

      {tab === "leaders" && <Leaders b={b} updated={!!p.updated} empty={nobody()} />}
    </div>
  );
}
const n = (b: LiveBoard, key: string) => b.groups.filter((g) => g.courseKey === key).length;
const order = (a: any, b: any) => (b.pace.progress - a.pace.progress) || String(a.key).localeCompare(String(b.key));

/** No map to draw on: the holes with the groups on them, so a group is never missing because its course is not mapped. */
function HoleStrip({ groups, sel, pick }: { groups: any[]; sel: string | null; pick: (k: string | null) => void }) {
  const by = new Map<number, any[]>(); for (const g of groups) by.set(g.curHole || 0, [...(by.get(g.curHole || 0) || []), g]);
  return <ul className="lc-holes" data-testid="lc-holes">{[...by.entries()].sort((a, b) => a[0] - b[0]).map(([h, l]) => <li key={h}><span>{h ? `Hole ${h}` : "Hole not known"}</span>{l.map((g) => <button type="button" key={g.key} data-group={g.key} aria-pressed={sel === g.key} aria-label={`${titleOf(g)}, ${paceLabel(g.pace)}`} onClick={() => pick(sel === g.key ? null : g.key)}><Badge g={g} /></button>)}</li>)}</ul>;
}
function Leaders({ b, updated, empty }: { b: LiveBoard; updated: boolean; empty: any }) {
  const boards = liveLeaderboards(b), kept = b.groups.filter((g) => g.paceOnly).length;
  if (!updated) return null; if (!b.groups.length) return empty;
  return <div data-testid="lc-leaders">{boards.map((x) => <section className="cm-panel lc-board" key={x.code} data-event={x.code}><h3>{x.name}<span>{x.format}</span></h3>
    {!x.rows.length ? <p className="lc-note">No scores yet</p> : <ol>{x.rows.map((r) => <li key={r.id}><i>{r.pos}</i><span>{r.name}</span><b>{r.text}</b><small>{r.thru >= 18 ? "F" : `thru ${r.thru}`}</small></li>)}</ol>}</section>)}
    {kept > 0 && <p className="lc-note" data-testid="lc-kept">{plural(kept, "group")} {kept === 1 ? "shares its" : "share their"} pace with the club, not {kept === 1 ? "its" : "their"} scores.</p>}</div>;
}
