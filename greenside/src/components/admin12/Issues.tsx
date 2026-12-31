// Package 16 — Issues (platform owners): what golfers and staff reported, and the app's own repeated errors. One row per
// issue however many people report it. A map or scorecard issue at a known course is worked on in the Mapping Center: it is
// listed here in that task's state, with the way to it, and has no second set of actions. Read when opened or pulled down.
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRefresh } from "../../lib/refresh";
import { askText } from "../ui/ask9";
import { courseLink, taskLink } from "./MappingCenter";
import { catLabel, diagRows } from "../../lib/issueShape";

const VIEWS = [["open", "Reported"], ["sync", "Scoring and syncing"], ["faults", "App errors"], ["resolved", "Resolved"]] as const;
const when = (t: number) => { try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
const many = (n: number, one: string, more = one + "s") => `${n.toLocaleString()} ${n === 1 ? one : more}`;
const HIST: Record<string, string> = { opened: "First reported", returned: "Reported again after it was resolved", open: "Reopened", investigating: "Investigating", resolved: "Resolved", note: "Note" };
const REVIEW: Record<string, [string, string]> = { course: ["Course not matched", "The course is not one the database knows, so no map task was made. If you can tell which course it is, correct it there."],
  nine: ["Nine not known", "This course has named nines and the report does not say which one, so no map task was made for a guessed hole."], hole: ["Hole not on the card", "The scorecard has no such hole, so no map task was made."] };
const Chips = ({ i }: { i: any }) => <span className="cda-chips">{i.status === "investigating" && <span className="cda-chip warn">Investigating</span>}{i.status === "resolved" && <span className="cda-chip ok">Resolved</span>}{i.reopened > 0 && <span className="cda-chip bad">Came back{i.reopened > 1 ? ` ${i.reopened} times` : ""}</span>}{(i.people > 1 || i.days > 1) && <span className="cda-chip">Recurring</span>}{i.task && <span className="cda-chip">Mapping Center</span>}{i.review && <span className="cda-chip warn">{REVIEW[i.review]?.[0]}</span>}</span>;
const where = (i: any) => [i.kind === "fault" ? "App error" : catLabel(i.cat), i.course && `${i.course}${i.place ? `, ${/^\d/.test(i.place) ? "hole " : ""}${i.place}` : ""}`, i.kind === "fault" || !i.course ? i.screen : ""].filter(Boolean).join(" · ");

export default function Issues({ adminKey, go, id, cards }: { adminKey: string; go: (to: string) => void; id?: string; cards: number | null }) {
  const [view, setView] = useState<string>("open"), [d, setD] = useState<any>(null), [one, setOne] = useState<any>(null), [msg, setMsg] = useState(""), [pics, setPics] = useState<Record<string, string>>({});
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const turn = useRef(0); // the last list asked for is the one shown
  const load = async () => {
    const n = ++turn.current;
    try { const r = await fetch(id ? `/api/admin/issues/one?id=${encodeURIComponent(id)}` : `/api/admin/issues?view=${view}`, { headers: H, cache: "no-store" }), j: any = await r.json(); if (n !== turn.current) return; if (!j.ok) { setMsg(r.status === 403 ? "Shown to platform owners." : j.error === "not-found" ? "This issue is no longer kept." : "The issues could not be loaded."); return false; } setMsg(""); if (id) setOne(j); else setD(j); return true; }
    catch { if (n !== turn.current) return; setMsg("The issues could not be loaded. Check the connection."); return false; }
  };
  useEffect(() => { setOne(null); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [view, id]);
  useEffect(() => () => { Object.values(pics).forEach((u) => URL.revokeObjectURL(u)); }, [pics]);
  useRefresh(load);
  const set = async (status: string) => {
    let note = ""; if (status === "resolved") { const t = await askText("", { title: "Resolve this issue", label: "What fixed it (optional)", confirmLabel: "Resolve" } as any); if (t == null) return; note = t; }
    try { const r = await fetch("/api/admin/issues", { method: "POST", headers: H, body: JSON.stringify({ id: Number(id), status, note }) }), j: any = await r.json(); if (!j.ok) return setMsg(j.message || "That could not be saved."); } catch { return setMsg("That could not be saved. Check the connection."); }
    void load();
  };
  const show = async (ref: string) => { try { const r = await fetch(`/api/admin/issues/picture?ref=${encodeURIComponent(ref)}`, { headers: { "x-admin-key": adminKey } }); if (!r.ok) throw 0; const u = URL.createObjectURL(await r.blob()); setPics({ [ref]: u }); } catch { setMsg("The screenshot is no longer kept."); } };
  const err = msg && <p className="err" role="alert">{msg} <button className="ghostbtn sm" onClick={() => void load()}>Try again</button></p>;

  if (id) {
    const i = one?.issue; if (!i) return <>{err || <p className="hint left"><span className="spin xs" /> Loading…</p>}<button className="cda-link" onClick={() => go("issues")}>All issues</button></>;
    return (
      <div className="isu" data-testid="issue-one" data-status={i.status}>
        <button className="cda-back" onClick={() => go("issues")}><ChevronLeft size={18} aria-hidden /> Issues</button>
        <div className="cda-h"><h1>{i.title}</h1></div>
        <p className="isu-sub">{where(i)}</p><Chips i={i} />
        {err}
        <div className="isu-acts">
          {i.task ? <button className="primary" onClick={() => go(i.cat === "card" ? courseLink({ ...i, code: "report-card" }) : taskLink({ cid: i.cid, layout: i.layout, hole: i.hole || 0, code: "report-map", detail: i.title }, "active"))}>{i.cat === "card" ? "Open the course" : "Open the map"}</button>
            : <>{i.status === "open" && <button className="ghostbtn" onClick={() => void set("investigating")}>Investigate</button>}{i.status !== "resolved" ? <button className="primary" onClick={() => void set("resolved")}>Resolve</button> : <button className="ghostbtn" onClick={() => void set("open")}>Reopen</button>}</>}
        </div>
        {i.review && <p className="hint left" data-testid="issue-review">{REVIEW[i.review]?.[1]}{i.cid && <> <button className="cda-link" onClick={() => go(`course/${i.cid}`)}>Open the course</button></>}</p>}
        <dl className="isu-facts"><div><dt>{i.kind === "fault" ? "Times" : "Reports"}</dt><dd>{i.n.toLocaleString()}{i.kind !== "fault" && i.people > 1 ? ` from ${i.people} people` : ""}</dd></div><div><dt>Days seen</dt><dd>{i.days}</dd></div><div><dt>First</dt><dd>{when(i.firstAt)}</dd></div><div><dt>Last</dt><dd>{when(i.lastAt)}</dd></div>{i.builds.length > 0 && <div><dt>Versions</dt><dd>{i.builds.join(", ")}</dd></div>}{i.spots.length > 0 && <div><dt>Where in the app</dt><dd>{i.spots.join(", ")}</dd></div>}</dl>
        {i.kind !== "fault" && !one.reports.length && <p className="hint left">The reports themselves are no longer kept.</p>}
        {one.reports.map((r: any) => (
          <section className="cda-panel isu-rep" key={r.ref} data-testid="issue-report"><div className="isu-rep-h"><b>{when(r.at)}</b><span>{r.ref}</span></div><p>{r.text}</p>
            {r.shot && (pics[r.ref] ? <img src={pics[r.ref]} alt="Screenshot sent with the report" /> : <button className="ghostbtn sm" onClick={() => void show(r.ref)}>Show screenshot</button>)}
            <details className="ri-what"><summary>Details<ChevronRight size={16} aria-hidden /></summary><dl>{diagRows(r.diag).map(([l, v]) => <div key={l}><dt>{l}</dt><dd>{v}</dd></div>)}</dl></details>
          </section>))}
        {!i.task && one.log.length > 0 && <><h2>History</h2><ul className="cda-activity">{one.log.map((x: any, k: number) => <li key={k}><div><b>{HIST[x.op] || x.op}</b></div>{x.note && <p>{x.note}</p>}<span>{when(x.at)}{x.by !== "system" ? ` · ${x.by === "admin-key" ? "Admin password" : "Administrator"}` : ""}</span></li>)}</ul></>}
      </div>
    );
  }
  const c = d?.counts, N: Record<string, number> = c ? { open: c.open, sync: c.sync, faults: c.faults } : {};
  return (
    <div className="isu" data-testid="issues">
      <div className="cda-h"><h1>Issues</h1></div>
      {c && <div className="cda-tiles isu-tiles">{([["Mapping tasks", c.mapping, "mapping"], ["Scorecards needing attention", cards, "courses?f=cardreview"], ["Map provider problems", c.provider, "mapping"]] as const).filter(([, n]) => n != null).map(([l, n, to]) => <button key={l} className={`cda-tile ${n ? "warn" : ""}`} onClick={() => go(to)}><b>{n}</b><span>{l}</span><ChevronRight size={16} className="cda-tile-go" /></button>)}</div>}
      <div className="cda-filters" role="group" aria-label="Show">{VIEWS.map(([k, l]) => <button key={k} className={view === k ? "on" : ""} aria-pressed={view === k} onClick={() => setView(k)}>{l}{N[k] != null && <i>{N[k]}</i>}</button>)}</div>
      {err}
      {!d ? !msg && <p className="hint left"><span className="spin xs" /> Loading…</p> : d.issues.length === 0 ? <p className="hint left" data-testid="issues-none">{d.view === "resolved" ? "Nothing resolved yet." : "Nothing open."}</p> : (
        <div className="cda-list" role="list">{d.issues.map((i: any) => (
          <button key={i.id} role="listitem" className="cda-row" data-issue={i.id} onClick={() => go(`issues/${i.id}`)}>
            <span className="cda-row-main"><b>{i.title}</b><span className="cda-row-sub">{where(i)}</span><span className="cda-row-sub">{i.kind === "fault" ? many(i.n, "time") : many(i.n, "report")} · {when(i.lastAt)}</span></span>
            <Chips i={i} /><ChevronRight size={18} className="cda-row-go" aria-hidden />
          </button>))}</div>)}
      {d && d.total > d.issues.length && <p className="hint left">The latest {d.issues.length} of {d.total}.</p>}
    </div>
  );
}
