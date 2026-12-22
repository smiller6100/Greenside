// P11 — course reconciliation (Home -> Admin -> Manage courses). Three queues, one place:
//   Possible duplicates  every pair the catalog found, with its evidence and verdict. "Review" shows the exact merge
//                        plan (a preview bound to the records as they are now); applying it needs a reason, and an
//                        uncertain pair also needs evidence and the typed confirmation. Distinct courses can't be merged.
//   Merge history        who, when and why; any merge can be undone.
//   Identity conflicts   provider ids that point at two records, or listings that disagree; resolved with a note.
// Nothing here deletes a record: a merged record keeps resolving to its survivor.
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { askText } from "./ui/ask9";

type Tab = "dupes" | "history" | "conflicts";

export default function CourseReconcilePanel({ adminKey, onOpen }: { adminKey: string; onOpen?: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>("dupes");
  const [pairs, setPairs] = useState<any[] | null>(null);
  const [merges, setMerges] = useState<any[] | null>(null);
  const [conflicts, setConflicts] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<string>("");       // pair key under review
  const [plan, setPlan] = useState<any>(null);         // preview answer (plan + token)
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState("");
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const get = async (p: string) => (await fetch(p, { headers: H })).json() as Promise<any>;
  const post = async (p: string, b: any) => (await fetch(p, { method: "POST", headers: H, body: JSON.stringify(b) })).json() as Promise<any>;
  const load = async () => {
    setBusy(true); setErr("");
    try {
      const [d, m, c] = await Promise.all([get("/api/admin/courses/duplicates"), get("/api/admin/courses/merges"), get("/api/admin/courses/conflicts")]);
      setPairs(d.pairs || []); setMerges(m.merges || []); setConflicts(c.conflicts || []);
    } catch { setErr("Couldn't load the reconciliation queues — check the connection."); } finally { setBusy(false); }
  };
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const key = (p: any) => `${p.a.id}>${p.b.id}`;
  const review = async (p: any, survivor: string, absorbed: string) => {
    setMsg(""); setPlan(null); setConfirm(""); setOpen(key(p));
    const r = await post("/api/admin/courses/merge", { survivor, absorbed, reason: "preview", preview: true }).catch(() => null);
    if (!r?.ok) { setMsg(r?.error === "distinct-courses" ? "These are different courses; they can't be merged." : "Couldn't build the merge plan."); return; }
    setPlan({ ...r, survivor, absorbed, verdict: p.verdict });
  };
  const apply = async () => {
    if (!plan) return;
    setMsg("");
    const r = await post("/api/admin/courses/merge", { survivor: plan.survivor, absorbed: plan.absorbed, reason: reason.trim(), evidence: evidence.trim(), confirm: confirm.trim(), previewToken: plan.previewToken, opId: `rc-${plan.previewToken}` }).catch(() => null);
    if (!r?.ok) {
      setMsg(r?.error === "reason-required" ? "Add a reason."
        : r?.error === "evidence-required" ? "This pair isn't certain: add the evidence you checked (club, card, map)."
        : r?.error === "confirm-required" ? `Type exactly: ${r.expected}`
        : r?.error === "stale-preview" ? "One of these records changed since the preview. Review it again."
        : r?.error === "distinct-courses" ? "These are different courses; they can't be merged."
        : "Couldn't merge.");
      if (r?.error === "stale-preview") setPlan(null);
      return;
    }
    setPlan(null); setOpen(""); setReason(""); setEvidence(""); setConfirm(""); void load();
  };
  const undo = async (m: any) => {
    const why = (await askText("Why undo this merge?", { required: true, confirmLabel: "Undo merge", danger: true })) || "";
    if (why.trim().length < 3) return;
    const r = await post("/api/admin/courses/unmerge", { mergeId: m.id, reason: why.trim() }).catch(() => null);
    setMsg(r?.ok ? (r.notes?.length ? `Undone. ${r.notes.join("; ")}.` : "Undone.") : "Couldn't undo that merge."); void load();
  };
  const resolve = async (c: any) => {
    const note = (await askText("How was this conflict resolved?", { required: true, confirmLabel: "Mark resolved" })) || "";
    if (note.trim().length < 3) return;
    await post("/api/admin/courses/conflicts/resolve", { id: c.id, resolution: note.trim() }).catch(() => null); void load();
  };
  const openConf = (conflicts || []).filter((c) => !c.resolved);
  const side = (s: any) => <span><b>{s.name}</b>{s.where ? ` · ${s.where}` : ""}<em> · {s.holes} holes{s.verified ? " · verified" : ""}{s.coordSrc ? ` · location: ${s.coordSrc}` : " · no location"}{Object.keys(s.ext || {}).length ? ` · ${Object.entries(s.ext).map(([k, v]) => `${k} ${v}`).join(", ")}` : ""}</em></span>;
  return (
    <div className="crq crc" data-testid="course-reconcile">
      <div className="crq-h">
        <h3>Course identity</h3>
        <button className="cqa-re" onClick={load} aria-label="Reload reconciliation queues" disabled={busy}><RefreshCw size={14} /></button>
      </div>
      <div className="crc-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "dupes"} className={tab === "dupes" ? "on" : ""} onClick={() => setTab("dupes")}>Possible duplicates{pairs ? ` · ${pairs.filter((p) => p.verdict !== "distinct").length}` : ""}</button>
        <button role="tab" aria-selected={tab === "history"} className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>Merge history</button>
        <button role="tab" aria-selected={tab === "conflicts"} className={tab === "conflicts" ? "on" : ""} onClick={() => setTab("conflicts")}>Conflicts{conflicts ? ` · ${openConf.length}` : ""}</button>
      </div>
      {err && <p className="err">{err}</p>}
      {tab === "dupes" && pairs && (pairs.length ? pairs.map((p) => (
        <div className={`crc-pair crc-${p.verdict}`} key={key(p)} data-testid="dupe-pair">
          <div className="crc-sides">{side(p.a)}{side(p.b)}</div>
          <div className="crc-ev"><span className="crq-st">{p.verdict === "likely-same" ? "likely the same" : p.verdict}</span> {p.km != null ? `${p.km} km apart · ` : ""}{p.reasons.length ? p.reasons.join(" · ") : p.sharedProvider.length ? `same ${p.sharedProvider.join("/")} id` : "same card"}</div>
          {p.verdict !== "distinct" && open !== key(p) && <div className="crc-act">
            <button className="editbtn" onClick={() => review(p, p.a.id, p.b.id)}>Keep first, merge second</button>
            <button className="editbtn" onClick={() => review(p, p.b.id, p.a.id)}>Keep second, merge first</button>
            {onOpen && <button className="ghostbtn sm" onClick={() => onOpen(p.a.id)}>QA</button>}
          </div>}
          {open === key(p) && plan && (
            <div className="crc-plan" data-testid="merge-plan">
              <div className="cqa-row">Keep <b>{plan.plan.survivor.name}</b>; <b>{plan.plan.absorbed.name}</b> becomes an alias and its old links keep working.</div>
              <div className="cqa-row cqa-info">Provider ids moved: {plan.plan.mappingsMoved.length ? plan.plan.mappingsMoved.map((m: any) => `${m.provider} ${m.extId}`).join(", ") : "none"} · Location: {plan.plan.survivorLocation === "unchanged" ? "unchanged (keeps its map)" : "taken from the merged record"} · Its scorecard is kept as a candidate; the kept card doesn't change.</div>
              <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 200))} placeholder="Reason" aria-label="Merge reason" />
              {plan.verdict === "ambiguous" && <>
                <input value={evidence} onChange={(e) => { setEvidence(e.target.value.slice(0, 300)); setMsg(""); }} placeholder="Evidence (club website, scorecard, map)" aria-label="Merge evidence" />
                <input value={confirm} onChange={(e) => setConfirm(e.target.value.slice(0, 200))} placeholder={plan.expected} aria-label="Type the confirmation" />
              </>}
              <div className="crc-act"><button className="primary sm" onClick={apply} disabled={reason.trim().length < 3}>Merge</button><button className="ghostbtn sm" onClick={() => { setOpen(""); setPlan(null); }}>Cancel</button></div>
            </div>
          )}
        </div>
      )) : <p className="hint left">No possible duplicates.</p>)}
      {tab === "history" && merges && (merges.length ? merges.map((m) => (
        <div className="crq-row" key={m.id} data-testid="merge-row">
          <div><b>{m.absorbed} → {m.survivor}</b><em>{new Date(m.at).toLocaleDateString()} · {m.by_txt} · {m.reason}{m.undone ? " · undone" : ""}</em></div>
          {!m.undone && <button className="editbtn" onClick={() => undo(m)}>Undo</button>}
        </div>
      )) : <p className="hint left">No merges yet.</p>)}
      {tab === "conflicts" && conflicts && (conflicts.length ? conflicts.map((c) => (
        <div className="crq-row" key={c.id} data-testid="conflict-row">
          <div><b>{c.kind.replace(/-/g, " ")}</b><em>{JSON.stringify(c.detail).slice(0, 160)}{c.resolved ? ` · resolved: ${(() => { try { return JSON.parse(c.resolution).note; } catch { return ""; } })()}` : ""}</em></div>
          {!c.resolved && <button className="editbtn" onClick={() => resolve(c)}>Resolve</button>}
        </div>
      )) : <p className="hint left">No identity conflicts.</p>)}
      {msg && <p className="hint left">{msg}</p>}
    </div>
  );
}
