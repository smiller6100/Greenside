import { useEffect, useState } from "react";
import { AlertTriangle, Check, RefreshCw, ShieldCheck } from "lucide-react";
import MapClaimPanel from "./MapClaimPanel"; // LGCID

// P3 — course QA (course-management tooling, admin only; never shown in the golfer's playing UI). Reads the
// STORED catalog record + the SAVED hole map through /api/admin/courses/qa and shows: provenance / verified
// state, structural card checks (par, stroke index, 9/18/27 composition, tee yardage order, scaled rows,
// rating/slope), and the per-hole card-vs-map comparison for a chosen tee with likely causes. Read-only apart
// from the explicit "Mark verified" toggle; it never edits the card, the map or any played snapshot.
export default function CourseQAPanel({ id, adminKey }: { id: string; adminKey: string }) {
  const [tee, setTee] = useState<string>("");
  const [live, setLive] = useState(false);
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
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
      <div className="cqa-meta">
        <span>{d.course.holes} holes · tees: {d.course.tees.join(", ") || "none"} · default {d.course.defaultTee || "—"}</span>
        <span>Source: {d.course.provenance || "unrecorded"} · v{d.course.version} · {d.course.verified ? <b className="cqa-ok"><ShieldCheck size={12} /> verified (write-protected)</b> : "unverified"}</span>
        <span>Map: {d.map.source}{d.map.holes ? ` · ${d.map.holes} holes` : ""}{d.map.courses != null ? ` · ${d.map.courses} course boundar${d.map.courses === 1 ? "y" : "ies"}` : ""}</span>
      </div>
      {d.course.lat != null && <MapClaimPanel id={id} adminKey={adminKey} onAssigned={() => load()} />}
      {d.trust && <TrustSection d={d} id={id} adminKey={adminKey} onDone={() => load()} />}{/* PAR9 */}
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
      <div className="cqa-acts">
        {d.course.verified
          ? <button className="ghostbtn sm" onClick={() => setVerified(false)}>Remove verified</button>
          : <button className="ghostbtn sm" disabled={!d.card.ok} onClick={() => setVerified(true)}>Mark card verified</button>}
      </div>
    </div>
  );
}

// PAR9 — scorecard trust (par integrity, swaps, placeholders, conflicts) + the admin correction. A correction needs a
// reason; it is logged (who / when / from -> to / evidence), bumps the card version and marks the card admin-sourced.
// It never touches competition snapshots or played rounds (those are reconciled explicitly by their commissioner).
function TrustSection({ d, id, adminKey, onDone }: { d: any; id: string; adminKey: string; onDone: () => void }) {
  const t = d.trust;
  const doubt = (t.holes || []).filter((h: any) => h.status === "suspect" || h.status === "unknown");
  const [hole, setHole] = useState<number>(doubt[0]?.num ?? 0);
  const [par, setPar] = useState<string>("");
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const allTees: string[] = Array.isArray(d.course?.tees) ? d.course.tees : [];
  const [onTees, setOnTees] = useState<string[]>([]); // review 3: a par edit names the tees it applies to
  const [msg, setMsg] = useState("");
  // P12R3 — the unit this card's distances are printed in (yards / metres); "" = leave as it is
  const curUnit: string = d.cardUnitRecorded ? String(d.cardUnit || "") : "";
  const [unit, setUnit] = useState<string>("");
  const save = async (verify: boolean) => {
    setMsg("");
    const edit: any = par ? { num: hole, par: Number(par), ...(allTees.length ? { tees: onTees } : {}) } : null;
    const body: any = { id, reason: reason.trim(), evidence: evidence.trim(), verify, baseVersion: d.version, opId: `qa-${id}-${d.version}-${hole}-${par}-${onTees.join(".")}-${verify ? 1 : 0}`, holes: edit ? [edit] : [], ...(unit && unit !== curUnit ? { unit } : {}) };
    if (unit && unit !== curUnit) body.opId += `-u${unit}`;
    const r = await fetch("/api/admin/courses/correct", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify(body) }).then((x) => x.json() as Promise<any>).catch(() => null as any);
    if (!r || !r.ok) {
      setMsg(r?.error === "reason-required" ? "Add a reason (what you checked)."
        : r?.error === "no-change" ? "Nothing to change."
        : r?.error === "bad-unit" ? "The unit must be yards or metres."
        : r?.error === "version-conflict" ? "This card changed since you opened it. Reload it and check again."
        : r?.error === "not-verifiable" ? `The card can't be verified yet: ${(r.issues || []).slice(0, 3).map((i: any) => `${i.code}${i.tee ? ` (${i.tee}${i.hole ? ` hole ${i.hole}` : ""})` : i.hole ? ` (hole ${i.hole})` : ""}`).join(", ")}.`
        : r?.error === "si-not-permutation" ? "That stroke index is already used on another hole. Change both holes together."
        : r?.error === "target-required" ? "Pick the tee or tees this par applies to."
        : r?.error === "evidence-required" ? "Verifying needs evidence: say where the official card is (a link, file or photo)."
        : "Couldn't save the correction.");
      return;
    }
    setPar(""); setReason(""); setEvidence(""); setOnTees([]); setUnit(""); onDone();
  };
  const sev = (s: string) => (s === "error" ? "cqa-err" : s === "warn" ? "cqa-warn" : "cqa-info");
  return (
    <div className="cqa-trust" data-testid="course-trust">
      <div className="cqa-h">Scorecard trust · {t.status} · confidence {Math.round(t.confidence * 100)}%</div>
      <div className="cqa-row">{t.summary}</div>
      {(t.issues || []).filter((i: any) => !["yards-par", "tee-order"].includes(i.code)).slice(0, 8).map((i: any, k: number) => <div key={k} className={`cqa-row ${sev(i.severity)}`}>{i.msg}{i.suggestion ? ` (${i.suggestion})` : ""}</div>)}
      {(d.yardageAlerts || []).filter((a: any) => a.level === "alert").slice(0, 6).map((a: any) => <div key={a.num} className="cqa-row cqa-warn">Hole {a.num}: card {a.cardYds} yds vs map ≈{a.mapYds} — check the tee or the map line (par is not changed by distance).</div>)}
      {(d.corrections || []).slice(-3).map((c: any, k: number) => <div key={k} className="cqa-row cqa-info">Corrected {new Date(c.at).toLocaleDateString()}: {c.mode === "replace" ? "whole card replaced from an official source" : c.mode === "revert" ? `restored the card from before v${c.fromVersion}` : (c.changes || []).map((x: any) => x.field === "unit" ? `card distances ${x.from === "m" ? "metres" : x.from === "yd" ? "yards" : "not recorded"}→${x.to === "m" ? "metres" : x.to === "yd" ? "yards" : "not recorded"}` : x.hole == null ? `${x.field} ${x.from ?? "–"}→${x.to}` : `hole ${x.hole} ${x.field}${x.tee ? ` (${x.tee})` : ""} ${x.from ?? "–"}→${x.to}`).join(", ")} — {c.reason}</div>)}
      <div className="cqa-fix">
        {doubt.length > 0 && <>
          <label>Hole <select value={hole} onChange={(e) => setHole(Number(e.target.value))}>{doubt.map((h: any) => <option key={h.num} value={h.num}>{h.num} (par {h.par ?? "?"})</option>)}</select></label>
          <label>Par <select value={par} onChange={(e) => setPar(e.target.value)}><option value="">keep</option>{[3, 4, 5, 6].map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
          {par && allTees.length > 0 && <div className="cqa-fixtees" role="group" aria-label="Tees this par applies to">
            {allTees.map((tn) => <label key={tn}><input type="checkbox" checked={onTees.includes(tn)} onChange={(e) => setOnTees(e.target.checked ? [...onTees, tn] : onTees.filter((x) => x !== tn))} /> {tn}</label>)}
          </div>}
        </>}
        <label data-testid="cqa-unit-row">Card distances <select value={unit || curUnit} onChange={(e) => setUnit(e.target.value === curUnit ? "" : e.target.value)} aria-label="Unit of the scorecard distances" data-testid="cqa-unit">
          {!curUnit && <option value="">{d.cardUnit ? `Not recorded (reads as ${d.cardUnit === "m" ? "metres" : "yards"})` : "Not recorded"}</option>}
          <option value="yd">Yards</option><option value="m">Metres</option></select></label>
        {unit && unit !== curUnit && <button className="editbtn" onClick={() => save(false)} data-testid="cqa-unit-save">Save unit</button>}
        <input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 200))} placeholder="Reason (what you changed and why)" aria-label="Correction reason" />
        <input value={evidence} onChange={(e) => setEvidence(e.target.value.slice(0, 300))} placeholder="Evidence (official card link, file or photo)" aria-label="Correction evidence" />
        {doubt.length > 0 && <button className="editbtn" onClick={() => save(false)} disabled={!par || (allTees.length > 0 && !onTees.length)}>Save</button>}
        {!d.course.verified && <button className="editbtn" onClick={() => save(true)}>{par ? "Save & verify" : "Verify card"}</button>}
      </div>
      {msg && <div className="cqa-row cqa-err">{msg}</div>}
    </div>
  );
}
