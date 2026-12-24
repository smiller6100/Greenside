// GAP-4h/g/i — "System": one compact, collapsed-by-default panel at the foot of the Course Data Admin dashboard (no new
// navigation). Read-only readiness preflight and health; the security log; and the two owner review lists — account
// deletion REQUESTS (with the precise preview of what deletion would do; nothing here deletes anything) and course
// claims (approve / decline is recorded and audited; it grants no access).
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { askText } from "../ui/ask9";

const when = (t: number) => { try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
const num = (n: any) => (n == null ? "not available" : Number(n).toLocaleString());
const SEC_LABEL: Record<string, string> = {
  "admin-signin": "Administrator signed in", "admin-signin-refused": "Administrator sign-in refused", "admin-key-refused": "Wrong admin password", "admin-key-signin": "Signed in with the admin password",
  "staff-invite": "Club invite created", "staff-accept": "Club invite accepted", "staff-revoke": "Club member removed", "staff-setrole": "Club role changed", "staff-transfer-initiate": "Ownership transfer started", "staff-transfer-accept": "Ownership transfer accepted", "staff-transfer-apply": "Ownership transferred",
  "account-delete-requested": "Account deletion requested", "account-delete-withdrawn": "Deletion request withdrawn", "account-delete-acknowledged": "Deletion request acknowledged", "account-delete-declined": "Deletion request declined",
  "course-claim-requested": "Course claim received", "course-claim-withdrawn": "Course claim withdrawn", "course-claim-approved": "Course claim approved", "course-claim-declined": "Course claim declined",
};
const STATUS: Record<string, [string, string]> = { requested: ["Waiting", "warn"], acknowledged: ["Acknowledged", "ok"], approved: ["Approved", "ok"], declined: ["Declined", ""], withdrawn: ["Withdrawn", ""] };

export default function SystemPanel({ adminKey }: { adminKey: string }) {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<{ health: any; ready: any; sec: any; del: any; claims: any } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const get = async (p: string) => { try { const r = await fetch(p, { headers: { "x-admin-key": adminKey }, cache: "no-store" }); const j: any = await r.json().catch(() => null); return r.ok && j && j.ok ? j : { ok: false, status: r.status }; } catch { return { ok: false, status: 0 }; } };
  const load = async () => {
    setBusy(true);
    const [health, ready, sec, del, claims] = await Promise.all([get("/api/admin/health"), get("/api/admin/readiness"), get("/api/admin/security-log"), get("/api/admin/account-deletions"), get("/api/admin/course-claims")]);
    setD({ health, ready, sec, del, claims }); setBusy(false);
  };
  useEffect(() => { if (open && !d) void load(); /* eslint-disable-next-line */ }, [open]);
  const decide = async (path: string, id: string, decision: string, title: string) => {
    const reason = await askText("Kept in the audit trail.", { title, label: "Reason", required: true, confirmLabel: "Record" } as any);
    if (!reason) return;
    setMsg("");
    try {
      const r = await fetch(path, { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id, decision, reason }) });
      const j: any = await r.json().catch(() => null);
      setMsg(r.ok && j && j.ok ? "Recorded. No access or data was changed." : (j && j.message) || "That could not be recorded.");
    } catch { setMsg("That could not be recorded (offline)."); }
    await load();
  };
  const waiting = d ? [d.del, d.claims].reduce((n, x) => n + (x.ok ? (x.requests as any[]).filter((r) => r.status === "requested").length : 0), 0) : 0;
  const ownerOnly = (x: any) => !x.ok && <p className="hint left" data-testid="sys-owner-only">{x.status === 403 ? "Shown to platform owners." : "Could not be read just now."}</p>;
  return (
    <div className="cda-panel sys" data-testid="cda-system">
      <button className="sys-head" aria-expanded={open} data-testid="sys-toggle" onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}<h2>System</h2>
        <span className="sys-sub">{open && d && waiting > 0 ? `${waiting} request${waiting === 1 ? "" : "s"} waiting` : "Readiness, health, security log and requests"}</span>
      </button>
      {open && (!d ? <p className="hint left"><span className="spin xs" /> Loading</p> : (
        <div className="sys-body">
          <div className="cda-h"><h3>Readiness</h3><button className="cda-icon" disabled={busy} onClick={() => void load()} aria-label="Refresh system"><RefreshCw size={18} /></button></div>
          {d.ready.ok ? (
            <ul className="sys-list" data-testid="sys-readiness">
              {(d.ready.checks as any[]).map((c) => <li key={c.id} data-check={c.id} data-pass={c.pass ? "1" : "0"}><span className={`cda-chip ${c.pass ? "ok" : "warn"}`}>{c.pass ? "Ready" : "Not yet"}</span><span>{c.detail}</span></li>)}
            </ul>
          ) : ownerOnly(d.ready)}
          <h3>Health</h3>
          {d.health.ok ? (
            <dl className="sys-kv" data-testid="sys-health">
              <div><dt>Build</dt><dd>{String(d.health.build || "unknown")}</dd></div>
              <div><dt>Courses</dt><dd data-k="courses">{num(d.health.counts.courses)}</dd></div>
              <div><dt>Saved maps</dt><dd>{num(d.health.counts.holeMaps)}</dd></div>
              <div><dt>Live rounds</dt><dd>{num(d.health.queues.liveRoundsRegistered)}</dd></div>
              <div><dt>Mapping tasks open</dt><dd>{num(d.health.queues.mappingTasksOpen)}</dd></div>
              <div><dt>Pin suggestions open</dt><dd>{num(d.health.queues.pinSuggestionsOpen)}</dd></div>
              <div><dt>Rounds today / 7 days</dt><dd>{num(d.health.usage.roundsStarted.today)} / {num(d.health.usage.roundsStarted.d7)}</dd></div>
              <div><dt>Map provider unreachable, 7 days</dt><dd>{num(d.health.providerRequests.d7.unavailable)} of {num(d.health.providerRequests.d7.total)}</dd></div>
              <div><dt>Requests and errors</dt><dd>{d.health.requests.enabled ? `${num(d.health.requests.today.total)} today, ${num(d.health.requests.today.status5xx + d.health.requests.today.exceptions)} failed` : "Not counted (off)"}</dd></div>
              <div><dt>Rate limiter</dt><dd>{d.health.config && d.health.config.rateLimiter ? "On" : "Not configured"}</dd></div>
            </dl>
          ) : ownerOnly(d.health)}

          <h3>Account deletion requests</h3>
          {d.del.ok ? ((d.del.requests as any[]).length === 0 ? <p className="hint left" data-testid="sys-del-none">No requests.</p> : (
            <div className="sys-reqs" data-testid="sys-deletions">
              <p className="hint left">Nothing is deleted from here. Acknowledging or declining is recorded; the account is untouched.</p>
              {(d.del.requests as any[]).map((q) => (
                <div className="sys-req" key={q.id} data-req={q.id} data-status={q.status}>
                  <div className="sys-req-h"><b>{q.account ? (q.account.username ? "@" + q.account.username : q.account.name || "Golfer") : "Account " + String(q.by).slice(0, 8)}</b><span className={`cda-chip ${STATUS[q.status]?.[1] || ""}`}>{STATUS[q.status]?.[0] || q.status}</span></div>
                  <p className="sys-meta">Asked {when(q.created)}{q.body && q.body.reason ? ` · "${q.body.reason}"` : ""}{q.decision ? ` · ${q.decision.reason}` : ""}</p>
                  {q.preview && (
                    <details className="sys-prev" data-testid="sys-del-preview">
                      <summary>What deletion would do</summary>
                      {q.preview.blockers.length > 0 && <><h4>Must be settled first</h4><ul>{q.preview.blockers.map((b: any, i: number) => <li key={i} data-blocker="1">{b.what}: {b.detail}</li>)}</ul></>}
                      <h4>Would be removed</h4><ul>{q.preview.remove.filter((x: any) => x.count).map((x: any, i: number) => <li key={i}>{x.what}: {x.count}</li>)}{q.preview.remove.every((x: any) => !x.count) && <li>Nothing stored.</li>}</ul>
                      <h4>Would be kept without the golfer's identity</h4><ul>{q.preview.anonymise.map((x: any, i: number) => <li key={i}>{x.what}: {x.count}. {x.note}</li>)}</ul>
                      <h4>Not checked here</h4><ul>{q.preview.notChecked.map((x: string, i: number) => <li key={i}>{x}</li>)}</ul>
                    </details>
                  )}
                  {q.previewError && <p className="sys-meta">{q.previewError}</p>}
                  {q.status === "requested" && <div className="sys-acts"><button className="ghostbtn" data-act="acknowledged" onClick={() => void decide("/api/admin/account-deletions", q.id, "acknowledged", "Acknowledge this request?")}>Acknowledge</button><button className="ghostbtn" data-act="declined" onClick={() => void decide("/api/admin/account-deletions", q.id, "declined", "Decline this request?")}>Decline</button></div>}
                </div>
              ))}
            </div>
          )) : ownerOnly(d.del)}

          <h3>Course claims</h3>
          {d.claims.ok ? ((d.claims.requests as any[]).length === 0 ? <p className="hint left" data-testid="sys-claims-none">No claims.</p> : (
            <div className="sys-reqs" data-testid="sys-claims">
              <p className="hint left">Approving records your decision only. Give the club access separately, in the usual way.</p>
              {(d.claims.requests as any[]).map((q) => (
                <div className="sys-req" key={q.id} data-req={q.id} data-status={q.status}>
                  <div className="sys-req-h"><b>{q.body.courseName}{q.body.where ? `, ${q.body.where}` : ""}</b><span className={`cda-chip ${STATUS[q.status]?.[1] || ""}`}>{STATUS[q.status]?.[0] || q.status}</span></div>
                  <p className="sys-meta">{q.body.role} · {q.body.contact} · {when(q.created)}</p>
                  <p className="sys-evidence" data-testid="sys-claim-evidence">{q.body.evidence}</p>
                  {q.decision && <p className="sys-meta">{STATUS[q.status]?.[0]}: {q.decision.reason}</p>}
                  {q.status === "requested" && <div className="sys-acts"><button className="ghostbtn" data-act="approved" onClick={() => void decide("/api/admin/course-claims", q.id, "approved", "Approve this claim?")}>Approve</button><button className="ghostbtn" data-act="declined" onClick={() => void decide("/api/admin/course-claims", q.id, "declined", "Decline this claim?")}>Decline</button></div>}
                </div>
              ))}
            </div>
          )) : ownerOnly(d.claims)}
          {msg && <p className="hint left" role="status" data-testid="sys-msg">{msg}</p>}

          <h3>Security log</h3>
          {d.sec.ok ? ((d.sec.events as any[]).length === 0 ? <p className="hint left">Nothing recorded yet.</p> : (
            <ul className="sys-log" data-testid="sys-security">
              {(d.sec.events as any[]).slice(0, 30).map((e, i) => <li key={i} data-op={e.op}><b>{SEC_LABEL[e.op] || e.op}</b><span>{when(e.at)}{e.key && String(e.key).startsWith("org:") ? ` · club ${String(e.key).slice(4, 16)}` : ""}</span></li>)}
            </ul>
          )) : ownerOnly(d.sec)}
        </div>
      ))}
    </div>
  );
}
