// Course Management > Course Setup: the course today (CmToday) for everybody who keeps it, and for its administrators the shared scorecard of the course GS2 linked to this club. It is the editor GS2 itself uses
// (admin12/ScorecardEditor); the server checks the club's link and this person's role on every read and every save.
import { useEffect, useState } from "react";
import { ChevronRight, Flag, Landmark, ListOrdered, MessageSquareWarning, RotateCcw } from "lucide-react";
import CmToday from "./CmToday"; import { SectionSwitch } from "./CmNav";
import ScorecardEditor from "../admin12/ScorecardEditor";
import ClaimCourse, { CLAIM_STATUS, myClaims, type MyClaim } from "../ClaimCourse";
import { authHeaders } from "../../lib/account";
import { forgetDiag, noteDiag, openReport } from "../../lib/diag";

type Linked = { id: string; name: string; where: string };
const read = async (p: string): Promise<any> => { try { const r = await fetch(p, { headers: authHeaders() as Record<string, string>, cache: "no-store" }), d: any = await r.json(); return d?.ok ? d : { ok: false, denied: r.status === 403 }; } catch { return { ok: false }; } };

export default function CmCourse({ orgId, canCard }: { orgId: string; canCard: boolean }) {
  const [tab, setTab] = useState<"today" | "card">("today"), card = canCard && tab === "card";
  const [list, setList] = useState<Linked[] | null>(null), [cid, setCid] = useState(""), [d, setD] = useState<any>(null), [bad, setBad] = useState(false), [claims, setClaims] = useState<MyClaim[]>([]), [claiming, setClaiming] = useState(false);
  const base = `/api/org/${encodeURIComponent(orgId)}/course-data`;
  const load = async () => { setBad(false); const r = await read(base); if (!r.ok) { setBad(true); return; } setList(r.courses); if (r.courses.length) setCid((c) => (r.courses.some((x: Linked) => x.id === c) ? c : r.courses[0].id)); else void myClaims().then(setClaims); };
  const open = async (id: string) => { const r = await read(`${base}/${encodeURIComponent(id)}`); if (r.ok) { setBad(false); setD(r); } else if (r.denied) { setD(null); setCid(""); void load(); } else setBad(true); };
  useEffect(() => { setList(null); setCid(""); setD(null); void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [orgId]);
  useEffect(() => { if (cid && card) { setD(null); void open(cid); } /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cid, card]);
  useEffect(() => { if (!d?.course) return; noteDiag({ course: d.course.name, courseId: d.course.id }); return () => forgetDiag("course", "courseId"); }, [d?.course?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const retry = <div className="cm-fail" role="alert" data-testid="cmc-fail"><h2>The course could not be loaded</h2><div className="acts"><button className="cm-btn primary" onClick={() => { void load(); if (cid && card) void open(cid); }}><RotateCcw size={15} aria-hidden /> Try again</button></div></div>;
  if (bad && !d) return retry;
  if (!list) return <p className="cm-help"><span className="spin xs" /> Loading…</p>;
  if (!list.length) return <>
    <div className="cm-empty cmc-none" data-testid="cmc-none"><div className="eic"><Landmark size={22} /></div><p>No course is linked to this club.</p>
      {canCard && <button className="cm-btn primary" data-testid="cmc-claim" onClick={() => setClaiming(true)}>Claim your course</button>}</div>
    {claims.length > 0 && <div data-testid="cmc-claims">{claims.map((c) => <div className="cm-roster" key={c.id}><div><div className="nm">{c.course}</div><div className="sub">{CLAIM_STATUS[c.status] || c.status}</div></div></div>)}</div>}
    {claiming && <ClaimCourse orgId={orgId} onClose={() => setClaiming(false)} onSent={() => void myClaims().then(setClaims)} />}
  </>;
  return <div className="cmc" data-testid="cm-course">
    {canCard && <SectionSwitch label="Course Setup" items={[{ id: "today", label: "Today", Icon: Flag }, { id: "card", label: "Scorecard", Icon: ListOrdered }]} cur={tab} go={setTab} />}
    {list.length > 1 ? <div className="sce-tees" role="group" aria-label="Course">{list.map((c) => <button key={c.id} className={c.id === cid ? "on" : ""} aria-pressed={c.id === cid} onClick={() => setCid(c.id)}>{c.name}</button>)}</div>
      : <h2 className="cmc-name">{list[0].name}{list[0].where && <span>{list[0].where}</span>}</h2>}
    {!card ? cid && <CmToday key={cid} orgId={orgId} id={cid} /> : !d ? <p className="cm-help"><span className="spin xs" /> Loading…</p> : <div className="cm-panel"><ScorecardEditor key={cid} d={d} id={cid} club={orgId} onDone={() => void open(cid)} /></div>}
    {card && <button className="cmc-report" data-testid="cmc-report" onClick={openReport}><MessageSquareWarning size={18} aria-hidden /><span>Tell GS2 a hole has changed</span><ChevronRight size={16} aria-hidden /></button>}
  </div>;
}
