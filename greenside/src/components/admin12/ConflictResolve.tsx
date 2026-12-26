// The scorecard disagrees with a verified (or administrator-published) map on some holes. Golfers get no distances on
// those holes until the map or the scorecard is corrected, or an administrator says here, with one tap, that the map is
// right. That answer is for this scorecard and this map only: it lapses by itself when either changes. The server
// records who and when (P13: nothing has to be written).
// Self-contained: it reads the mapping workspace's `mapview` answer and calls POST /api/admin/courses/mapresolve.
import { useState } from "react";
import { measureHole, cardRange, type CardHole } from "../../lib/holeAssoc";

export default function ConflictResolve({ adminKey, courseId, layout, view, onChanged }: { adminKey: string; courseId: string; layout: string | null; view: any; onChanged: () => void }) {
  const it = view?.integrity || null;
  const conflict: number[] = Array.isArray(it?.conflict) ? it.conflict.map(Number) : [], resolved: number[] = Array.isArray(it?.resolved) ? it.resolved.map(Number) : [], hold: number[] = Array.isArray(it?.hold) ? it.hold.map(Number) : [];
  const [pick, setPick] = useState<Set<number>>(() => new Set(hold));
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState("");
  if (!(view?.saved?.verified || view?.saved?.map?.tiedBy === "admin") || !conflict.length) return null;
  const card: CardHole[] = Array.isArray(view.card) ? view.card : [];
  const holes: any[] = Array.isArray(view.saved?.map?.holes) ? view.saved.map.holes : [];
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const post = async (body: any) => { try { return await (await fetch("/api/admin/courses/mapresolve", { method: "POST", headers: H, body: JSON.stringify({ id: courseId, layout, cardRev: it.cardRev, geoSig: it.geoSig, ...body }) })).json() as any; } catch { return { ok: false, error: "network" }; } };
  const say = (d: any, done: string) => setMsg(d.ok ? done : d.error === "stale-review" ? "The scorecard or the map changed since this was loaded. It has been reloaded; review it again." : d.error === "network" ? "That did not go through. Check the connection." : "That did not go through. Reload and try again.");
  const resolve = async () => {
    setBusy(true); setMsg("");
    const d = await post({ holes: [...pick].sort((a, b) => a - b) });
    say(d, `Done. Golfers see distances on ${pick.size === 1 ? "that hole" : "those holes"} again.`); setBusy(false);
    if (d.ok) { setPick(new Set()); } if (d.ok || d.error === "stale-review") onChanged();
  };
  const reopen = async (n: number) => {
    setBusy(true); const d = await post({ holes: [n], revoke: true }); say(d, `Hole ${n}: distances are hidden again.`); setBusy(false); if (d.ok || d.error === "stale-review") onChanged();
  };
  const ready = pick.size > 0 && !busy;
  return (
    <div className="cfr" data-testid="mw-conflict">
      <h3>The scorecard and the map disagree on {conflict.length === 1 ? `hole ${conflict[0]}` : `${conflict.length} holes`}</h3>
      <p className="hint left">Golfers get no distances on these holes. Correct the map or the scorecard, or, if the map is right, tick the holes and say so.</p>
      <div className="cfr-rows">{conflict.map((n) => { const c = card.find((x) => x.num === n) || null, h = holes.find((x) => Number(x?.ref) === n) || null; const r = c ? cardRange(c) : { min: null, max: null }; const m = h ? measureHole(h) : null; const isRes = resolved.includes(n);
        return (
          <div key={n} className={`cfr-row${isRes ? " res" : ""}`} data-testid={`mw-conflict-${n}`}>
            {isRes ? <span className="cda-chip ok">Shown</span> : <input type="checkbox" checked={pick.has(n)} onChange={(e) => setPick((s) => { const x = new Set(s); if (e.target.checked) x.add(n); else x.delete(n); return x; })} aria-label={`Resolve hole ${n}`} />}
            <b>Hole {n}</b>
            <span className="cfr-cmp"><em>Scorecard</em> {c ? `par ${c.par ?? "?"}${r.min != null ? ` · ${r.min === r.max ? r.min : `${r.min}-${r.max}`} yds` : ""}` : "no row"}</span>
            <span className="cfr-cmp"><em>Mapped</em> {m && m.lineYds ? `${Math.round(m.lineYds)} yds along the hole${m.straightYds ? ` · ${Math.round(m.straightYds)} straight` : ""}` : "not measurable"}</span>
            {isRes && <button type="button" className="ghostbtn" disabled={busy} onClick={(e) => { e.preventDefault(); void reopen(n); }}>Hide again</button>}
          </div>); })}</div>
      {hold.length > 0 && (
        <div className="cfr-form">
          <button className="primary" disabled={!ready} onClick={() => void resolve()} data-testid="mw-conflict-go">{busy ? "Saving…" : `The map is right${pick.size ? `: show ${pick.size === 1 ? "this hole" : `these ${pick.size} holes`}` : ""}`}</button>
        </div>)}
      {msg && <p className="hint left" role="status" data-testid="mw-conflict-msg">{msg}</p>}
    </div>
  );
}
