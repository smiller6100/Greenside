import { Timer, Tv } from "lucide-react";
import { fmtDuration, type TvPayload } from "../lib/pace";

// F-D — the clubhouse pace board. Renders ONLY the public TvPayload from /api/org/:id/tv (tracking number,
// hole, thru, pace status, delay-hole notes). It has no access to names, group numbers, scores or positions:
// the server never sends them on that route. Shared by Course management (staff preview) and the standalone
// clubhouse display (#/tv/<org>/<key>).
export default function PaceTvBoard({ data, error, full, onToggleFull }: { data: TvPayload | null; error?: string; full?: boolean; onToggleFull?: () => void }) {
  const t = data?.updatedAt ? new Date(data.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  // F2 — the event type column appears only when the board mixes types (an outing plus league groups...).
  const kinds = new Set((data?.rows || []).map((r) => r.kind).filter(Boolean));
  const showKind = kinds.size > 1;
  const anyEst = (data?.rows || []).some((r) => r.est);
  return (
    <div className={"pz-tv" + (full ? " full" : "")} role="region" aria-label="Pace of play board">
      <div className="pz-tv-head">
        <div style={{ minWidth: 0 }}><div className="pz-tv-org">{data?.club || "Clubhouse"}</div>
          <div className="pz-tv-sub">Pace of play{t ? ` · updated ${t}` : ""}</div></div>
        {data && <div className="pz-tv-sum"><span><b>{data.onPace}</b> on pace</span><span className={data.behind ? "warn" : ""}><b>{data.behind}</b> behind</span></div>}
        {onToggleFull && <button className="cm-btn ghost sm pz-tv-btn" onClick={onToggleFull}><Tv size={14} /> {full ? "Exit TV mode" : "TV mode"}</button>}
      </div>
      {error && <div className="pz-tv-empty" role="alert">{error}</div>}
      {data?.notes.map((n, i) => <div className="pz-tv-note" key={i}><Timer size={18} aria-hidden="true" /> {n}</div>)}
      {!data ? (!error && <div className="pz-tv-empty">Loading the board…</div>) : data.rows.length === 0 ? <div className="pz-tv-empty">No groups on the course right now.</div> : (
        <table className="pz-tv-table"><thead><tr><th>Tracking no.</th>{showKind && <th>Event</th>}<th>Hole</th><th>Thru</th><th>Pace</th></tr></thead>
          <tbody>{data.rows.map((r) => (
            <tr key={r.no} data-tvno={r.no} data-kind={r.kind}><td><span className="pz-tvno">{r.no}</span></td>
              {showKind && <td className="pz-tv-kind">{r.kind}</td>}
              <td>{r.hole ?? "—"}</td><td>{r.thru}</td><td><span className={`pz-chip pz-${r.status}`} data-est={r.est ? "1" : "0"}>{r.est ? "~" : ""}{r.pace}</span></td></tr>
          ))}</tbody></table>
      )}
      <p className="pz-tv-foot">{data ? `Target round ${fmtDuration(data.targetMin18)} · ` : ""}{anyEst ? "~ estimated from holes scored · " : ""}groups shown by tracking number only, no names, group numbers or scores</p>
    </div>
  );
}
