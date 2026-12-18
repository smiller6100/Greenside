// PAR9 — the commissioner's view of a Cup course snapshot's par integrity, and the audited correction for a snapshot
// that was locked in with bad course data (the owner's "Hole 9, par 5, 170 yds"). Golfers never see this or get
// interrupted mid-round: it lives in Cup setup next to the session's course line.
//   * Shows nothing when the card is consistent; "corrected · hole 9" once a correction is on record.
//   * "Par in doubt on hole 9" + Review (commissioner) opens a sheet: per hole, the card yardage, the catalog card's
//     current par (when the catalog is not itself in doubt), a par choice, the impact on this Cup (scores on the hole,
//     scores that equal the wrong par, results that would change), a required reason and optional evidence.
//   * The snapshot is never edited: "Apply correction" sends the append-only "courseCorrect" (worker/courseCorrect.ts).
// Sheet rules (MODAL9): visible 44x44 X close labelled "Close", Escape closes, focus returns to the opener, closing
// never applies anything.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, X } from "lucide-react";
import { applyCorrections, correctionImpact, type CorrHole } from "../../lib/courseRecon";
import { assessCard, competitionParGate } from "../../lib/scorecardTrust";
import { matchResultFor } from "../../lib/cupState";

export default function CourseCardCheck({ state, snapshotId, send, isAdmin }: { state: any; snapshotId: string | null; send: (o: any) => void; isAdmin: boolean }) {
  const snap = snapshotId ? state?.courses?.[snapshotId] : null;
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  if (!snap) return null;
  const eff = applyCorrections(snap, state.courseCorrections, snapshotId!);
  const gate = competitionParGate(eff.holes);
  const corrected: number[] = (eff as any).corrected?.holes || [];
  if (gate.parOk && !corrected.length) return null;
  return (
    <div className="ccc" data-testid="course-card-check">
      {!gate.parOk ? (
        <span className="ccc-warn"><AlertTriangle size={13} aria-hidden /> Par in doubt on hole{gate.suspectHoles.length > 1 ? "s" : ""} {gate.suspectHoles.join(", ")}</span>
      ) : (
        <span className="ccc-ok"><Check size={13} aria-hidden /> Card corrected · hole{corrected.length > 1 ? "s" : ""} {corrected.join(", ")}</span>
      )}
      {isAdmin && !gate.parOk && <button ref={opener} className="linkbtn" onClick={() => setOpen(true)}>Review</button>}
      {open && <CorrectionSheet state={state} snapshotId={snapshotId!} eff={eff} holes={gate.suspectHoles} send={send} onClose={() => { setOpen(false); setTimeout(() => opener.current?.focus(), 0); }} />}
    </div>
  );
}

function CorrectionSheet({ state, snapshotId, eff, holes, send, onClose }: { state: any; snapshotId: string; eff: any; holes: number[]; send: (o: any) => void; onClose: () => void }) {
  const [pick, setPick] = useState<Record<number, number>>({});
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [catalogPar, setCatalogPar] = useState<Record<number, number>>({});
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const catId = state.courses?.[snapshotId]?.catalogCourseId || null;
  // The catalog card's CURRENT par for these holes — offered as evidence only when the catalog isn't in doubt itself.
  useEffect(() => {
    if (!catId) return;
    let alive = true;
    fetch(`/api/courses/${catId}`).then((r) => (r.ok ? r.json() : null)).then((d: any) => {
      if (!alive || !d) return;
      const t = assessCard({ holes: d.holes || [], tees: d.tees || [] });
      const out: Record<number, number> = {};
      for (const n of holes) { const h = t.holes.find((x) => x.num === n); if (h && h.status !== "suspect" && h.par != null) out[n] = h.par; }
      setCatalogPar(out);
    }).catch(() => { /* offline: the commissioner decides from the published card */ });
    return () => { alive = false; };
  }, [catId, holes.join(",")]);
  useEffect(() => { sheetRef.current?.querySelector<HTMLElement>("button")?.focus(); }, []);
  const changes: CorrHole[] = holes.filter((n) => pick[n] != null).map((n) => ({ num: n, field: "par", from: eff.holes.find((h: any) => h.num === n)?.par ?? null, to: pick[n] }));
  const impact = changes.length ? correctionImpact(state, snapshotId, changes, (st, mt) => matchResultFor(st, mt)) : null;
  const can = changes.length > 0 && reason.trim().length >= 3;
  const apply = () => {
    if (!can) return;
    send({ type: "courseCorrect", snapshotId, holes: changes.map((c) => ({ num: c.num, field: "par", to: c.to })), reason: reason.trim(), evidence: evidence.trim() || undefined });
    onClose();
  };
  const onKeyDown = (e: React.KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
  return (
    <div className="modal" onClick={onClose} onKeyDown={onKeyDown}>
      <div className="sheet ccc-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-labelledby="ccc-title" onClick={(e) => e.stopPropagation()}>
        <div className="ag-head">
          <h3 id="ccc-title">Correct the course card</h3>
          <button className="ag-x ccc-x" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="ag-scroll ccc-body">
          <p className="ccc-lead">{eff.name}{eff.teeName ? ` · ${eff.teeName} tees` : ""}. Scores already entered stay as they are; the original card is kept in the audit trail.</p>
          {holes.map((n) => {
            const h = eff.holes.find((x: any) => x.num === n) || {};
            return (
              <div className="ccc-hole" key={n}>
                <div className="ccc-hh"><b>Hole {n}</b><span>{h.yards ? `${h.yards} yds` : "no yardage"} · card says par {h.par}</span></div>
                {catalogPar[n] != null && catalogPar[n] !== h.par && <div className="ccc-cat">Course catalog now says par {catalogPar[n]}</div>}
                <div className="ccc-seg" role="radiogroup" aria-label={`Par for hole ${n}`}>
                  {[3, 4, 5].map((p) => (
                    <button key={p} role="radio" aria-checked={pick[n] === p} className={pick[n] === p ? "on" : ""} onClick={() => setPick((x) => ({ ...x, [n]: p }))}>Par {p}</button>
                  ))}
                </div>
              </div>
            );
          })}
          {impact && (
            <div className="ccc-impact" role="status">
              <b>Effect on this Cup</b>
              <span>{impact.scoresOnHoles} score{impact.scoresOnHoles === 1 ? "" : "s"} on {changes.length > 1 ? "these holes" : "this hole"}{impact.parTapSuspects.length ? ` · ${impact.parTapSuspects.length} equal the old par (likely one-tap entries — check with the golfers)` : ""}</span>
              <span>{impact.resultChanges.length ? `${impact.resultChanges.length} match result${impact.resultChanges.length === 1 ? "" : "s"} change` : "No match result changes (match play doesn't use par)"}</span>
            </div>
          )}
          <label className="ccc-f">Reason (required)<input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 200))} placeholder="e.g. Published scorecard shows par 3" /></label>
          <label className="ccc-f">Evidence (optional)<input value={evidence} onChange={(e) => setEvidence(e.target.value.slice(0, 300))} placeholder="Where you checked it" /></label>
        </div>
        <div className="ccc-acts">
          <button className="ghostbtn" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!can} onClick={apply}>Apply correction</button>
        </div>
        {!can && <p className="ccc-need">{changes.length ? "Add a reason to apply." : "Choose the correct par."}</p>}
      </div>
    </div>
  );
}
