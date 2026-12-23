// P12R3 — a VERIFIED map that the official scorecard contradicts on some holes. Golfers are shown no distances on
// those holes until an administrator either corrects the map / the scorecard, or records here (reason + evidence) that
// the map is right for exactly this scorecard revision and geometry. The resolution lapses by itself when either changes.
// Self-contained: it reads the mapping workspace's `mapview` answer and calls POST /api/admin/courses/mapresolve.
import { useState } from "react";
import { askText } from "../ui/ask9";
import { measureHole, cardRange, type CardHole } from "../../lib/holeAssoc";

export default function ConflictResolve({ adminKey, courseId, layout, view, onChanged }: { adminKey: string; courseId: string; layout: string | null; view: any; onChanged: () => void }) {
  const it = view?.integrity || null;
  const conflict: number[] = Array.isArray(it?.conflict) ? it.conflict.map(Number) : [], resolved: number[] = Array.isArray(it?.resolved) ? it.resolved.map(Number) : [], hold: number[] = Array.isArray(it?.hold) ? it.hold.map(Number) : [];
  const [pick, setPick] = useState<Set<number>>(() => new Set(hold));
  const [reason, setReason] = useState(""); const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  if (!view?.saved?.verified || !conflict.length) return null;
  const card: CardHole[] = Array.isArray(view.card) ? view.card : [];
  const holes: any[] = Array.isArray(view.saved?.map?.holes) ? view.saved.map.holes : [];
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const post = async (body: any) => { try { return await (await fetch("/api/admin/courses/mapresolve", { method: "POST", headers: H, body: JSON.stringify({ id: courseId, layout, cardRev: it.cardRev, geoSig: it.geoSig, ...body }) })).json() as any; } catch { return { ok: false, error: "network" }; } };
  const say = (d: any, done: string) => setMsg(d.ok ? done : d.error === "stale-review" ? "The scorecard or the map changed since this was loaded. It has been reloaded; review it again." : d.error === "evidence-required" ? "Say what the map was checked against (at least a few words)." : d.error === "reason-required" ? "A reason is needed." : d.error === "network" ? "That did not go through. Check the connection." : "That did not go through. Reload and try again.");
  const resolve = async () => {
    setBusy(true); setMsg("");
    const d = await post({ holes: [...pick].sort((a, b) => a - b), reason: reason.trim(), evidence: evidence.trim() });
    say(d, `Recorded. Golfers see ${[...pick].length === 1 ? "that hole" : "those holes"} again.`); setBusy(false);
    if (d.ok) { setReason(""); setEvidence(""); setPick(new Set()); } if (d.ok || d.error === "stale-review") onChanged();
  };
  const reopen = async (n: number) => {
    const why = await askText(`Withdraw the resolution for hole ${n}? Golfers will stop seeing distances on it until it is resolved again.`, { title: "Reopen conflict", placeholder: "Reason", required: true, confirmLabel: "Reopen" });
    if (!why || !why.trim()) return;
    setBusy(true); const d = await post({ holes: [n], reason: why.trim(), revoke: true }); say(d, `Hole ${n} is held again.`); setBusy(false); if (d.ok || d.error === "stale-review") onChanged();
  };
  const ready = pick.size > 0 && reason.trim().length >= 3 && evidence.trim().length >= 8 && !busy;
  return (
    <div className="cfr" data-testid="mw-conflict">
      <h3>The official scorecard contradicts this verified map on {conflict.length === 1 ? `hole ${conflict[0]}` : `${conflict.length} holes`}</h3>
      <p className="hint left">Golfers get no distances on a held hole. Correct the map or the scorecard, or record that the map is right. A resolution applies only to this scorecard revision and this geometry.</p>
      <div className="cfr-rows">{conflict.map((n) => { const c = card.find((x) => x.num === n) || null, h = holes.find((x) => Number(x?.ref) === n) || null; const r = c ? cardRange(c) : { min: null, max: null }; const m = h ? measureHole(h) : null; const isRes = resolved.includes(n);
        return (
          <div key={n} className={`cfr-row${isRes ? " res" : ""}`} data-testid={`mw-conflict-${n}`}>
            {isRes ? <span className="cda-chip ok">Resolved</span> : <input type="checkbox" checked={pick.has(n)} onChange={(e) => setPick((s) => { const x = new Set(s); if (e.target.checked) x.add(n); else x.delete(n); return x; })} aria-label={`Resolve hole ${n}`} />}
            <b>Hole {n}</b>
            <span className="cfr-cmp"><em>Scorecard</em> {c ? `par ${c.par ?? "?"}${r.min != null ? ` · ${r.min === r.max ? r.min : `${r.min}-${r.max}`} yds` : ""}` : "no row"}</span>
            <span className="cfr-cmp"><em>Mapped</em> {m && m.lineYds ? `${Math.round(m.lineYds)} yds along the hole${m.straightYds ? ` · ${Math.round(m.straightYds)} straight` : ""}` : "not measurable"}</span>
            {isRes && <button type="button" className="ghostbtn" disabled={busy} onClick={(e) => { e.preventDefault(); void reopen(n); }}>Reopen</button>}
          </div>); })}</div>
      {hold.length > 0 && (
        <div className="cfr-form">
          <label><span>Reason</span><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why the map is right for this hole" maxLength={300} data-testid="mw-conflict-reason" /></label>
          <label><span>Evidence</span><input value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="What it was checked against (document, imagery, date)" maxLength={300} data-testid="mw-conflict-evidence" /></label>
          <button className="primary" disabled={!ready} onClick={() => void resolve()} data-testid="mw-conflict-go">{busy ? "Saving…" : `Record that the map is right${pick.size ? ` (${pick.size})` : ""}`}</button>
        </div>)}
      {msg && <p className="hint left" role="status" data-testid="mw-conflict-msg">{msg}</p>}
    </div>
  );
}
