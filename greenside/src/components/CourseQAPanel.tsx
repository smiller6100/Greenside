import { useEffect, useState } from "react";
import { AlertTriangle, Check, RefreshCw, ShieldCheck } from "lucide-react";
import MapClaimPanel from "./MapClaimPanel"; // LGCID
import ScorecardEditor from "./admin12/ScorecardEditor"; // P13

// The Scorecard tab of a course (administrators only). P13: the scorecard itself comes first, editable in place
// (./admin12/ScorecardEditor); everything technical (sources, tee boxes, card against map, earlier maps, the change
// log) is one tap away under "More". Reads /api/admin/courses/qa; it never touches a played round.
export default function CourseQAPanel({ id, adminKey, link, onSaved }: { onSaved?: () => void; id: string; adminKey: string; link?: { layout?: string | null; hole?: number | null } | null }) {
  const [tee, setTee] = useState<string>("");
  const [live, setLive] = useState(false);
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [adv, setAdv] = useState(false); // the technical part stays closed until it is asked for
  const load = async (t = tee, lv = live) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`/api/admin/courses/qa?id=${encodeURIComponent(id)}${t ? `&tee=${encodeURIComponent(t)}` : ""}${lv ? "&live=1" : ""}`, { headers: { "x-admin-key": adminKey } });
      const j: any = await r.json();
      if (!j.ok) { setErr(j.error === "not-found" ? "Course not found." : "QA failed."); setD(null); } else { setD(j); if (!t && j.geometry?.tee) setTee(j.geometry.tee); }
    } catch { setErr("Couldn't run the course check."); } finally { setBusy(false); }
  };
  useEffect(() => { load("", false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);
  const setVerified = async (v: boolean) => {
    await fetch("/api/admin/courses/verify", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id, verified: v }) }).catch(() => {});
    load();
  };
  // WS-G — confirm / assign / clear the mapped tee box for the selected card tee on one hole.
  const [pickBox, setPickBox] = useState<Record<number, number>>({});
  const [assocMsg, setAssocMsg] = useState("");
  const saveAssoc = async (hole: number, box: number | null) => {
    setAssocMsg("");
    try {
      const r = await fetch("/api/admin/courses/teeassoc", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify(box == null ? { id, tee: geoTee(), hole, clear: true } : { id, tee: geoTee(), hole, box }) });
      const j: any = await r.json();
      if (!j.ok) setAssocMsg(j.error === "no-saved-map" ? "Save the course map first (open a round there, or use live OSM)." : "Couldn't save that tee box.");
    } catch { setAssocMsg("Couldn't save that tee box."); }
    load();
  };
  const geoTee = () => d?.geometry?.tee || tee;
  if (busy && !d) return <div className="cqa"><span className="spin xs" /> Checking course data…</div>;
  if (err) return <div className="cqa"><span className="cqa-err">{err}</span></div>;
  if (!d) return null;
  const sev = (s: string) => (s === "error" ? "cqa-err" : s === "warn" ? "cqa-warn" : "cqa-info");
  const geo = d.geometry;
  return (
    <div className="cqa" data-testid="course-qa">
      <ScorecardEditor at={link} d={d} id={id} adminKey={adminKey} onDone={() => { void load(); onSaved?.(); }} />
      <details className="mc-extra-d" data-testid="course-advanced" open={adv} onToggle={(e) => setAdv((e.currentTarget as HTMLDetailsElement).open)}><summary>More: sources, tee boxes, card against map, changes</summary>
      {(d.trust?.notes || []).length > 0 && <><div className="cqa-h">Other copies that disagree</div>{d.trust.notes.map((n: string) => <div key={n} className="cqa-row" data-testid="card-note">{n} The scorecard in use is not changed by it.</div>)}</>}
      <div className="cqa-meta">
        <span>{d.course.holes} holes · tees: {d.course.tees.join(", ") || "none"} · default {d.course.defaultTee || "—"}</span>
        <span>Source: {d.course.provenance || "unrecorded"} · v{d.course.version} · {d.course.verified ? <b className="cqa-ok"><ShieldCheck size={12} /> verified (write-protected)</b> : "unverified"}</span>
        <span>Map: {d.map.source}{d.map.holes ? ` · ${d.map.holes} holes` : ""}{d.map.courses != null ? ` · ${d.map.courses} course boundar${d.map.courses === 1 ? "y" : "ies"}` : ""}</span>
      </div>
      {d.course.lat != null && <MapClaimPanel id={id} adminKey={adminKey} onAssigned={() => load()} />}
      {d.trust && <CardExtras d={d} id={id} adminKey={adminKey} onDone={() => load()} />}
      <div className="cqa-h">Card checks {d.card.ok ? <span className="cqa-ok"><Check size={12} /> no errors</span> : <span className="cqa-err"><AlertTriangle size={12} /> errors</span>}</div>
      {d.card.issues.length === 0 && <div className="cqa-row cqa-info">Par {d.card.parTotal ?? "?"} · {d.card.composition} holes · all structural checks pass.</div>}
      {d.card.issues.map((i: any, k: number) => <div key={k} className={`cqa-row ${sev(i.severity)}`}>{i.msg}</div>)}
      {d.course.tees.length > 0 && (
        <div className="cqa-tees">
          <span>Compare map with</span>
          {d.course.tees.map((t: string) => <button key={t} className={geo?.tee === t ? "on" : ""} onClick={() => { setTee(t); load(t); }}>{t}</button>)}
          <label><input type="checkbox" checked={live} onChange={(e) => { setLive(e.target.checked); load(tee, e.target.checked); }} /> live OSM if no saved map</label>
          <button className="cqa-re" onClick={() => load()} aria-label="Re-run"><RefreshCw size={13} /></button>
        </div>
      )}
      {!geo && <div className="cqa-row cqa-info">No hole map to compare (no saved map{d.course.lat == null ? " and no course location" : ""}).</div>}
      {geo && (
        <>
          <div className="cqa-h">Card vs map · {geo.tee || "card"} tee</div>
          <div className="cqa-row">{geo.summary}</div>
          {geo.facility.map((f: any) => <div key={f.code} className={`cqa-row ${sev(f.severity)}`}>{f.msg}</div>)}
          <table className="cqa-tbl">
            <thead><tr><th>Hole</th><th>Par</th><th>Card</th><th>Map</th><th>Δ</th><th>Likely cause</th></tr></thead>
            <tbody>
              {geo.holes.map((h: any) => (
                <tr key={h.num} className={h.status === "flag" ? "flag" : ""}>
                  <td>{h.num}</td><td>{h.par ?? "—"}</td><td>{h.cardYds ?? "—"}</td><td>{h.mapYds != null ? `≈${h.mapYds}` : "—"}</td>
                  <td>{h.delta != null ? (h.delta > 0 ? "+" : "") + h.delta : "—"}</td>
                  <td>{h.status === "ok" ? (h.matchedTee && h.matchedTee !== geo.tee ? `ok (also ≈ ${h.matchedTee})` : "ok") : h.status === "nomap" ? "not mapped" : h.status === "nocard" ? "no card yardage" : h.causes.join(" ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {d.teeAssoc && geo?.tee && (
        <div className="wsg-ta" data-testid="tee-assoc">
          <div className="cqa-h">Tee boxes · {geo.tee} tee</div>
          <div className="cqa-row cqa-info">Which mapped tee box the {geo.tee} card belongs to. Confirmed boxes become the golfer's measuring origin; unconfirmed holes keep "≈ mapped tee".</div>
          {assocMsg && <div className="cqa-row cqa-warn">{assocMsg}</div>}
          <div className="wsg-ta-list">
            {d.teeAssoc.filter((h: any) => h.mapped).map((h: any) => {
              const t = h.tees.find((x: any) => x.name === geo.tee);
              if (!t) return null;
              const onHole = h.boxes.filter((b: any) => b.onHole);
              const sel = pickBox[h.num] ?? (t.box ?? (onHole[0]?.idx ?? -1));
              const st = t.status;
              return (
                <div key={h.num} className={`wsg-ta-row st-${st}`} data-hole={h.num}>
                  <span className="wsg-ta-n">{h.num}</span>
                  <span className="wsg-ta-c">{t.cardYds ?? "—"}</span>
                  <span className={`wsg-ta-s st-${st}`}>{st === "verified" ? <><ShieldCheck size={12} /> confirmed</> : st === "probable" ? `probable ${Math.round(t.confidence * 100)}%` : st === "uncertain" ? (t.confidence ? `uncertain ${Math.round(t.confidence * 100)}%` : "uncertain") : "no match"}</span>
                  {onHole.length > 0 ? (
                    <select aria-label={`Tee box for hole ${h.num}`} value={sel} onChange={(e) => setPickBox((m) => ({ ...m, [h.num]: Number(e.target.value) }))}>
                      {onHole.map((b: any) => <option key={b.idx} value={b.idx}>≈{b.distYds} yds{b.lineStart ? " · line start" : ""}</option>)}
                    </select>
                  ) : <span className="wsg-ta-none">no box on this hole</span>}
                  {onHole.length > 0 && (st === "verified" && sel === t.box
                    ? <button className="ghostbtn xs" onClick={() => saveAssoc(h.num, null)}>Clear</button>
                    : <button className="ghostbtn xs" onClick={() => saveAssoc(h.num, sel)}>{t.box === sel && st !== "verified" ? "Confirm" : "Assign"}</button>)}
                  <span className="wsg-ta-why">{t.reasons[0]}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {d.candidates.length > 0 && (
        <>
          <div className="cqa-h">Pending contributions ({d.candidates.length})</div>
          {d.candidates.map((c: any, k: number) => <div key={k} className="cqa-row cqa-info">{c.provenance?.source || "unknown"} · {c.holes} holes · tees {c.tees.join(", ") || "—"}{c.provenance?.at ? ` · ${new Date(c.provenance.at).toLocaleDateString()}` : ""} — not applied</div>)}
        </>
      )}
      {d.course.verified && <div className="cqa-acts"><button className="ghostbtn sm" onClick={() => setVerified(false)}>Remove verified</button></div>}
      </details>
    </div>
  );
}

// What a person rarely needs: the unit the card is printed in, where the map and the card differ, and the change log.
const UNIT: Record<string, string> = { m: "metres", yd: "yards" };
function CardExtras({ d, id, adminKey, onDone }: { d: any; id: string; adminKey: string; onDone: () => void }) {
  const curUnit: string = d.cardUnitRecorded ? String(d.cardUnit || "") : "";
  const [unit, setUnit] = useState<string>(""); const [msg, setMsg] = useState("");
  const saveUnit = async () => {
    setMsg("");
    const r: any = await fetch("/api/admin/courses/correct", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ id, baseVersion: d.version, opId: `qa-${id}-${d.version}-u${unit}`, holes: [], unit }) }).then((x) => x.json()).catch(() => null);
    if (!r?.ok) { setMsg(r?.error === "version-conflict" ? "This card changed since you opened it. Reload it and check again." : "Couldn't save the unit."); return; }
    setUnit(""); onDone();
  };
  const alerts = (d.yardageAlerts || []).filter((a: any) => a.level === "alert").slice(0, 6);
  return (
    <div className="cqa-trust" data-testid="course-trust">
      <div className="cqa-fix">
        <label data-testid="cqa-unit-row">Card distances <select value={unit || curUnit} onChange={(e) => setUnit(e.target.value === curUnit ? "" : e.target.value)} aria-label="Unit of the scorecard distances" data-testid="cqa-unit">
          {!curUnit && <option value="">{d.cardUnit ? `Not recorded (reads as ${UNIT[d.cardUnit]})` : "Not recorded"}</option>}
          <option value="yd">Yards</option><option value="m">Metres</option></select></label>
        {unit && unit !== curUnit && <button className="editbtn" onClick={() => void saveUnit()} data-testid="cqa-unit-save">Save unit</button>}
      </div>
      {msg && <div className="cqa-row cqa-err" role="alert">{msg}</div>}
      {alerts.map((a: any) => <div key={a.num} className="cqa-row cqa-warn">Hole {a.num}: the card says {a.cardYds} yds, the map measures about {a.mapYds}.</div>)}
      {(d.corrections || []).length > 0 && <div className="cqa-h">Changes</div>}
      {(d.corrections || []).slice(-8).reverse().map((c: any, i: number) => <div key={i} className="cqa-row cqa-info">{new Date(c.at).toLocaleDateString()} · {c.mode === "replace" ? "whole card replaced" : c.mode === "revert" ? `card from before version ${c.fromVersion} restored` : (c.changes || []).slice(0, 8).map((x: any) => (x.field === "unit" ? `card distances ${UNIT[x.from] || "not recorded"} to ${UNIT[x.to] || "not recorded"}` : `${x.hole != null ? `hole ${x.hole} ` : ""}${x.field === "si" ? "stroke index" : x.field}${x.tee ? ` (${x.tee})` : ""} ${x.from ?? "none"} to ${x.to ?? "none"}`)).join("; ") || "marked verified"}{(c.changes || []).length > 8 ? ` and ${c.changes.length - 8} more` : ""} · {String(c.by || "").startsWith("recovery-key") ? "admin password" : c.by}</div>)}
    </div>
  );
}
