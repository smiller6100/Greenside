// P12R3 — golfer pin review. A golfer's pin never changes the map everyone shares: it waits here until an
// administrator accepts it (with a reason, audited, written as a restorable map revision) or dismisses it (with a
// reason). Each pin is shown ON the hole it is for: the hole as mapped now, its neighbours, the suggested tee / green,
// how far each end would move, and the tee-to-green distance beside the scorecard's yardage. A pin made against a
// scorecard or hole geometry that has since changed is marked and cannot be accepted without a second confirmation.
import { useEffect, useState } from "react";
import { askText, askConfirm } from "../ui/ask9";

type LL = [number, number];
const isLL = (p: any): p is LL => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const FLAG: Record<string, string> = {
  "moves-far": "Moves an end over 150 m", "card-distance-review": "Distance does not fit the scorecard", "far-from-mapped": "Far from the mapped holes",
  "off-course": "Off the mapped course", "far-from-course": "Far from the course", "card-distance": "Cannot be this scorecard hole", "bad-separation": "Tee and green too close or too far", "bad-coordinate": "Unreadable position",
};
const WHY: Record<string, string> = { scorecard: "the scorecard changed", geometry: "this hole's mapped geometry changed", unbound: "it was filed before pins recorded what they were made against" };
export const staleText = (why: string[]) => why.map((w) => WHY[w] || w).join(" and ");

/** The hole as mapped now (grey) with the suggested ends (accent) over it. North is up; the bar is 100 yards. */
export function PinMiniMap({ sg }: { sg: any }) {
  const ex = sg.existing || null, around: any[] = Array.isArray(sg.around) ? sg.around.filter(Boolean) : [];
  const exLine: LL[] = ex ? (Array.isArray(ex.line) && ex.line.filter(isLL).length >= 2 ? ex.line.filter(isLL) : [ex.tee, ex.greenC].filter(isLL)) : [];
  const nbH = around.map((h) => ({ ref: h.ref, l: (Array.isArray(h.line) && h.line.filter(isLL).length >= 2 ? h.line.filter(isLL) : [h.tee, h.greenC].filter(isLL)) as LL[] })).filter((x) => x.l.length >= 2);
  const nb: LL[][] = nbH.map((x) => x.l);
  const tee: LL | null = isLL(sg.tee) ? sg.tee : null, green: LL | null = isLL(sg.green) ? sg.green : null;
  // the frame: the hole and the pins; when the hole is not mapped yet, the neighbouring holes give the pin its place
  const focus: LL[] = [...exLine, ...(tee ? [tee] : []), ...(green ? [green] : []), ...(exLine.length ? [] : nb.flat())];
  if (!focus.length) return null;
  const lat0 = focus.reduce((s, p) => s + p[0], 0) / focus.length, lng0 = focus.reduce((s, p) => s + p[1], 0) / focus.length;
  const mx = 111320 * Math.cos((lat0 * Math.PI) / 180), my = 110540;
  const xy = (p: LL): [number, number] => [(p[1] - lng0) * mx, -(p[0] - lat0) * my];
  const pts = focus.map(xy); const W = 300, H = 200, pad = 26;
  const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0])), minY = Math.min(...pts.map((p) => p[1])), maxY = Math.max(...pts.map((p) => p[1]));
  const span = Math.max(maxX - minX, (maxY - minY) * (W / H), 60); const k = (W - pad * 2) / span;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const P = (p: LL) => { const [x, y] = xy(p); return [W / 2 + (x - cx) * k, H / 2 + (y - cy) * k]; };
  const path = (l: LL[]) => l.map((p, i) => `${i ? "L" : "M"}${P(p)[0].toFixed(1)} ${P(p)[1].toFixed(1)}`).join(" ");
  const bar = 91.44 * k; // 100 yards
  const a = tee || (ex && isLL(ex.tee) ? ex.tee : null), b = green || (ex && isLL(ex.greenC) ? ex.greenC : null);
  return (
    <svg className="pinrev-map" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Hole ${sg.hole}: mapped geometry and the suggested ${[tee ? "tee" : "", green ? "green" : ""].filter(Boolean).join(" and ")}`} data-testid="pinrev-map">
      <rect x="0" y="0" width={W} height={H} rx="10" className="pinrev-bg" />
      {nb.map((l, i) => <g key={i}><path d={path(l)} className="pinrev-nb" />{!exLine.length && <text x={P(l[0])[0] + 6} y={P(l[0])[1] - 4} className="pinrev-nbt">{nbH[i].ref}</text>}</g>)}
      {exLine.length >= 2 && <path d={path(exLine)} className="pinrev-ex" />}
      {ex && isLL(ex.tee) && <rect x={P(ex.tee)[0] - 5} y={P(ex.tee)[1] - 5} width="10" height="10" className="pinrev-exmark" />}
      {ex && isLL(ex.greenC) && <circle cx={P(ex.greenC)[0]} cy={P(ex.greenC)[1]} r="6" className="pinrev-exmark" />}
      {a && b && <path d={path([a, b])} className="pinrev-new" />}
      {tee && ex && isLL(ex.tee) && <path d={path([ex.tee, tee])} className="pinrev-move" />}
      {green && ex && isLL(ex.greenC) && <path d={path([ex.greenC, green])} className="pinrev-move" />}
      {tee && <g data-testid="pinrev-tee"><rect x={P(tee)[0] - 7} y={P(tee)[1] - 7} width="14" height="14" rx="2" className="pinrev-pin" /><text x={P(tee)[0]} y={P(tee)[1] + 4} className="pinrev-lab">T</text></g>}
      {green && <g data-testid="pinrev-green"><circle cx={P(green)[0]} cy={P(green)[1]} r="8" className="pinrev-pin" /><text x={P(green)[0]} y={P(green)[1] + 4} className="pinrev-lab">G</text></g>}
      <path d={`M10 ${H - 10} h${Math.max(6, Math.min(bar, W - 80)).toFixed(1)}`} className="pinrev-scale" />
      <text x={14 + Math.max(6, Math.min(bar, W - 80))} y={H - 7} className="pinrev-scalet">{bar <= W - 80 ? "100 yds" : `${Math.round(((W - 80) / k) * 1.0936)} yds`}</text>
    </svg>
  );
}

export default function PinReview({ adminKey, onChanged, cid, go }: { adminKey: string; onChanged: () => void; cid?: string; go: (p: string) => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const load = () => { fetch(`/api/admin/courses/suggestions${cid ? `?cid=${encodeURIComponent(cid)}` : ""}`, { headers: H }).then((r) => r.json()).then((d: any) => { setRows(d.suggestions || []); setTotal(Number(d.total) || 0); }).catch(() => setRows([])); };
  useEffect(load, [adminKey, cid]);
  const decide = async (sg: any, action: "accept" | "dismiss") => {
    let extra: any = {};
    if (action === "accept" && sg.stale) {
      const yes = await askConfirm(`This pin was made before ${staleText(sg.staleWhy || [])}. Compare it with the hole as it is mapped now before accepting it.`, { title: "Pin is out of date", confirmLabel: "I have checked it" });
      if (!yes) return;
      extra = { acceptStale: true, cardRev: sg.now?.cardRev ?? null, geoSig: sg.now?.geoSig ?? null };
    }
    const reason = await askText(action === "accept" ? `Accept this pin for hole ${sg.hole} into the shared map? Say what you checked it against.` : `Dismiss this pin for hole ${sg.hole}? A short reason is kept in the course history.`, { title: action === "accept" ? "Accept pin" : "Dismiss pin", placeholder: "Reason", required: true, confirmLabel: action === "accept" ? "Accept" : "Dismiss" });
    if (!reason || !reason.trim()) return;
    // A verified map changes only with evidence, as every other edit of it does.
    if (action === "accept" && sg.mapVerified) {
      const ev = await askText("This course's map is verified. What evidence supports changing it (a survey, the course's own plan, imagery you checked)?", { title: "Evidence for a verified map", placeholder: "Evidence", required: true, confirmLabel: "Accept" });
      if (!ev || ev.trim().length < 8) { if (ev != null) setNote("Not accepted: a verified map needs evidence of at least 8 characters."); return; }
      extra = { ...extra, evidence: ev.trim() };
    }
    setBusy(sg.id); setNote("");
    try { const send = async (more: Record<string, unknown> = {}) => (await fetch("/api/admin/courses/suggestion", { method: "POST", headers: H, body: JSON.stringify({ id: sg.id, action, reason: reason.trim(), ...extra, ...more }) })).json();
      let d: any = await send();
      // An accepted pin is the administrator's write: far from the course's stored location it needs their own reason.
      if (!d.ok && d.error === "far-from-course") {
        setBusy(null);
        const why = await askText(`This pin is ${d.far?.maxM ? (d.far.maxM / 1000).toFixed(1) + " km" : "a long way"} from the course's stored location. If the position is right (the stored location is wrong, or the hole really is there), say why. The reason is recorded.`, { title: "Far from the course", placeholder: "Why this position is right", required: true, confirmLabel: "Accept anyway" });
        if (!why || why.trim().length < 12) { setNote(why == null ? "Not accepted: the pin is far from the course's stored location." : "Not accepted: the override reason needs at least 12 characters."); load(); onChanged(); return; }
        setBusy(sg.id); d = await send({ geoOverride: why.trim() });
      }
      setNote(d.ok ? (action === "accept" ? `Hole ${sg.hole} pin accepted into the shared map.` : `Hole ${sg.hole} pin dismissed.`)
        : d.error === "not-a-catalog-course" ? "This pin is for a course that is not in the course database, so it cannot be added to a shared map."
        : d.error === "evidence-required" ? "Not accepted: this course's map is verified, so changing it needs evidence."
        : d.error === "far-from-course" ? "Not accepted: the pin is far from the course's stored location."
        : d.error === "stale-suggestion" ? `Not accepted: ${staleText(d.staleWhy || [])} since this list was loaded. The list has been refreshed; check the pin again.`
        : "That did not go through. Reload and try again.");
    } catch { setNote("That did not go through. Check the connection."); }
    setBusy(null); load(); onChanged();
  };
  if (cid && (!rows || !rows.length) && !note) return null; // inside a course page: nothing to show when no pin waits
  const yd = (v: any) => (v == null ? "" : `${v} yds`);
  return (
    <div className="cda-panel" data-testid="cda-suggestions">
      <h2>Golfer pins to review{rows ? ` · ${rows.length}${!cid && total > rows.length ? ` of ${total}` : ""}` : ""}</h2>
      <p className="hint left">When a golfer marks a tee or green, it is kept on their own phone and listed here. The shared map changes only when you accept a pin.</p>
      {note && <p className="hint left" role="status" data-testid="pinrev-note">{note}</p>}
      {!rows ? <p className="hint left"><span className="spin xs" /> Loading…</p> : !rows.length ? <p className="hint left">No pins are waiting.</p> : (
        <div className="cda-list">{rows.map((sg) => { const m = sg.measures || {}, c = sg.card || null;
          const cardTxt = c && c.yardsMin != null ? `${c.yardsMin === c.yardsMax ? c.yardsMin : `${c.yardsMin}-${c.yardsMax}`} yds${c.unit === "m" ? " (card in metres)" : ""}` : c && c.state === "layout" ? "nines course: not compared" : "no yardage on file";
          return (
          <div key={sg.id} className="pinrev" data-testid={`pinrev-${sg.id}`} data-hole={sg.hole}>
            <div className="pinrev-h"><b>{sg.course || "Unknown course"} · hole {sg.hole}</b>
              <span className="cda-chips">
                {sg.stale && <span className="cda-chip bad" data-testid="pinrev-stale">Out of date</span>}
                {(sg.flags || []).map((f: string) => <span key={f} className="cda-chip warn">{FLAG[f] || f}</span>)}
                {sg.count > 1 && <span className="cda-chip ok" data-testid="pinrev-count">{sg.count} golfers agree</span>}
                {sg.mapVerified && <span className="cda-chip">Verified map</span>}
              </span></div>
            <div className="pinrev-b">
              <PinMiniMap sg={sg} />
              <dl className="pinrev-facts">
                <div><dt>Suggested</dt><dd>{[sg.tee ? "tee" : "", sg.green ? "green" : ""].filter(Boolean).join(" and ")} · {new Date(sg.lastAt || sg.at).toLocaleDateString()} · {sg.by === "guest" ? "guest" : "signed-in golfer"}</dd></div>
                <div><dt>Scorecard</dt><dd data-testid="pinrev-card">{c && c.par != null ? `par ${c.par} · ` : ""}{cardTxt}</dd></div>
                <div><dt>Mapped now</dt><dd>{sg.existing ? (m.mappedYds != null ? `${yd(m.mappedYds)} tee to green` : "one end only") : "hole not mapped"}</dd></div>
                <div><dt>With this pin</dt><dd data-testid="pinrev-sep">{m.sepYds != null ? `${yd(m.sepYds)} tee to green${m.mappedYds != null ? ` (${m.sepYds - m.mappedYds >= 0 ? "+" : ""}${m.sepYds - m.mappedYds})` : ""}` : "needs the other end"}</dd></div>
                {(m.teeMoveM != null || m.greenMoveM != null) && <div><dt>Moves</dt><dd data-testid="pinrev-move">{[m.teeMoveM != null ? `tee ${m.teeMoveM} m` : "", m.greenMoveM != null ? `green ${m.greenMoveM} m` : ""].filter(Boolean).join(" · ")}</dd></div>}
                {sg.stale && <div><dt>Out of date</dt><dd>Made before {staleText(sg.staleWhy || [])}.</dd></div>}
              </dl>
            </div>
            <div className="pinrev-acts">
              {sg.link && <button className="ghostbtn" data-testid="pinrev-open" onClick={() => go(sg.link)}>Open hole {sg.hole} in the map</button>}
              <button className="ghostbtn" disabled={busy === sg.id || !sg.cid} onClick={() => void decide(sg, "accept")}>Accept</button>
              <button className="ghostbtn" disabled={busy === sg.id} onClick={() => void decide(sg, "dismiss")}>Dismiss</button>
            </div>
          </div>); })}</div>
      )}
    </div>
  );
}
