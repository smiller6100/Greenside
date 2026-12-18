// PAR9 — admin course-data review queue (Home -> Admin -> Manage courses). Runs the scorecard trust validator over
// the WHOLE stored catalog (GET /api/admin/courses/audit) and lists every card whose par / yardage / layout is in doubt,
// worst first, each with its first reason. "Review" opens the existing course QA panel for that course, where the
// admin checks the published scorecard and records a correction. Golfers are never asked to fix course data mid-round.
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

export default function CourseReviewQueue({ adminKey, onReview }: { adminKey: string; onReview: (id: string) => void }) {
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = async () => {
    setBusy(true); setErr("");
    try { const r = await fetch("/api/admin/courses/audit", { headers: { "x-admin-key": adminKey } }); const j: any = await r.json(); if (j.ok) setD(j); else setErr("Couldn't run the catalog audit."); }
    catch { setErr("Couldn't run the catalog audit — check the connection."); } finally { setBusy(false); }
  };
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const queue = (d?.courses || []).filter((c: any) => c.status === "review" || c.status === "invalid").sort((a: any, b: any) => b.parErrors - a.parErrors);
  return (
    <div className="crq" data-testid="course-review-queue">
      <div className="crq-h">
        <h3>Course data review{d ? ` · ${queue.length}` : ""}</h3>
        <button className="cqa-re" onClick={load} aria-label="Re-run catalog audit" disabled={busy}><RefreshCw size={14} /></button>
      </div>
      {busy && !d && <p className="hint left"><span className="spin xs" /> Auditing every scorecard…</p>}
      {err && <p className="err">{err}</p>}
      {d && <p className="hint left">{d.counts.courses} cards · {d.counts.verified} verified · {d.counts.consistent} consistent · {d.counts.review} need review{d.counts.invalid ? ` · ${d.counts.invalid} invalid` : ""}</p>}
      {queue.map((c: any) => (
        <div className="crq-row" key={c.id}>
          <div><b>{c.name}</b><em>{c.suspect.length ? `Holes ${c.suspect.slice(0, 6).map((h: any) => h.num).join(", ")} · ` : ""}{(c.issues.find((i: any) => i.severity === "error") || c.issues[0])?.msg || ""}</em></div>
          <div><span className="crq-st">{c.status}</span> <button className="editbtn" onClick={() => onReview(c.id)}>Review</button></div>
        </div>
      ))}
      {d && !queue.length && <p className="hint left">Every scorecard passes the checks.</p>}
    </div>
  );
}
