// PAR9 — the commissioner's view of a Cup's own copy of the scorecard. A Cup keeps the card it was set up with, so a
// wrong par there ("Hole 9, par 5, 170 yds") stays wrong in the Cup even after the course itself was corrected.
//   * "Par looks wrong on hole 9" + Fix (commissioner). P13: when the course's own card has the right pars, one tap uses
//     them; any hole can also be set by hand. Nothing has to be written, except on a Cup that is already final.
//   * With nothing in doubt the commissioner still has "Check scorecard" (a hole whose par is wrong but plausible).
//   * It says what changes before it is applied. The stored copy is never edited: the correction is added to it with who
//     and when (worker/courseCorrect.ts), and golfers' scores are never touched.
// Sheet rules (MODAL9): built on the shared <Sheet> — visible 44x44 X close labelled "Close", Escape / Back close,
// focus returns to the opener, closing never applies anything; a started correction asks before it is discarded.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { Sheet } from "../ui/Sheet";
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
  const own = isAdmin && !!snap.catalogCourseId;
  if (gate.parOk && !corrected.length && !own) return null;
  return (
    <div className="ccc" data-testid="course-card-check">
      {!gate.parOk ? (
        <span className="ccc-warn"><AlertTriangle size={13} aria-hidden /> Par looks wrong on hole{gate.suspectHoles.length > 1 ? "s" : ""} {gate.suspectHoles.join(", ")}</span>
      ) : corrected.length ? (

        <span className="ccc-ok"><Check size={13} aria-hidden /> Card corrected · hole{corrected.length > 1 ? "s" : ""} {corrected.join(", ")}</span>
      ) : null}
      {isAdmin && (!gate.parOk || own) && <button ref={opener} className="linkbtn" onClick={() => setOpen(true)}>{gate.parOk ? "Check scorecard" : "Fix"}</button>}
      {open && <CorrectionSheet state={state} snapshotId={snapshotId!} eff={eff} holes={gate.suspectHoles} send={send} onClose={() => { setOpen(false); setTimeout(() => opener.current?.focus(), 0); }} />}
    </div>
  );
}

function CorrectionSheet({ state, snapshotId, eff, holes, send, onClose }: { state: any; snapshotId: string; eff: any; holes: number[]; send: (o: any) => void; onClose: () => void }) {
  const [pick, setPick] = useState<Record<number, number>>({});
  const [reason, setReason] = useState("");
  const [more, setMore] = useState<number[]>([]); // holes the commissioner added by hand
  const [catalogPar, setCatalogPar] = useState<Record<number, number> | null>(null);
  const parOf = (n: number) => eff.holes.find((x: any) => x.num === n)?.par ?? null;
  const catId = state.courses?.[snapshotId]?.catalogCourseId || null;
  // The course's current card, hole by hole; a par that is itself in doubt there is not offered.
  useEffect(() => {
    if (!catId) return;
    let alive = true;
    fetch(`/api/courses/${catId}`).then((r) => (r.ok ? r.json() : null)).then((d: any) => {
      if (!alive || !d) return;
      const t = assessCard({ holes: d.holes || [], tees: d.tees || [] });
      const out: Record<number, number> = {};
      for (const { num: n } of eff.holes) { const h = t.holes.find((x) => x.num === n); if (h && h.status !== "suspect" && h.par != null) out[n] = h.par; }
      setCatalogPar(out);
    }).catch(() => { /* offline: the commissioner decides from the published card */ });
    return () => { alive = false; };
  }, [catId, holes.join(",")]);
  const differ: number[] = catalogPar ? eff.holes.map((h: any) => h.num).filter((n: number) => catalogPar[n] != null && catalogPar[n] !== parOf(n)) : [];
  const shown: number[] = [...new Set<number>([...holes, ...differ, ...more])].sort((a, b) => a - b);
  const useCourse = () => setPick((x) => { const o = { ...x }; for (const n of differ) o[n] = catalogPar![n]; return o; });
  const changes: CorrHole[] = shown.filter((n) => pick[n] != null && pick[n] !== parOf(n)).map((n) => ({ num: n, field: "par", from: eff.holes.find((h: any) => h.num === n)?.par ?? null, to: pick[n] }));
  const impact = changes.length ? correctionImpact(state, snapshotId, changes, (st, mt) => matchResultFor(st, mt)) : null;
  const final = !!state.finalizedAt; // a final Cup is an official record: changing it still says why
  const can = changes.length > 0 && (!final || reason.trim().length >= 3);
  const apply = () => {
    if (!can) return;
    send({ type: "courseCorrect", snapshotId, holes: changes.map((c) => ({ num: c.num, field: "par", to: c.to })), reason: reason.trim() || undefined });
    onClose();
  };
  const dirty = changes.length > 0 || reason.trim().length > 0;
  return (
    <Sheet title="Fix the scorecard" onClose={() => { onClose(); }} dirty={dirty} dirtyMessage="Discard this correction? Nothing has been applied."
      className="sheet ccc-sheet" headClassName="ag-head" closeClassName="ag-x ccc-x" bodyClassName="ag-scroll ccc-body"
      foot={<>
        <div className="ccc-acts">
          <button className="ghostbtn" onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!can} onClick={apply}>{changes.length > 1 ? `Fix ${changes.length} holes` : "Fix scorecard"}</button>
        </div>
        {!can && <p className="ccc-need">{changes.length ? "This Cup is final. Say why the card is being changed." : "Choose the correct par."}</p>}
      </>}>
          <p className="ccc-lead">{eff.name}{eff.teeName ? ` · ${eff.teeName} tees` : ""}. Scores already entered stay as they are.</p>
          {differ.length > 0 && (
            <div className="ccc-use" data-testid="ccc-use">
              <p>The course's current scorecard says {differ.map((n) => `hole ${n} is par ${catalogPar![n]}`).join(", ")}.</p>
              <button className="ghostbtn" onClick={useCourse} disabled={differ.every((n) => pick[n] === catalogPar![n])}>{differ.every((n) => pick[n] === catalogPar![n]) ? "Selected below" : "Use the course's scorecard"}</button>
            </div>)}
          {!shown.length && <p className="ccc-lead" role="status">{!catId ? "No par on this card looks wrong." : catalogPar ? "This matches the course's scorecard." : "Checking the course's scorecard…"}</p>}
          {shown.map((n) => {
            const h = eff.holes.find((x: any) => x.num === n) || {};
            return (
              <div className="ccc-hole" key={n}>
                <div className="ccc-hh"><b>Hole {n}</b><span>{h.yards ? `${h.yards} yds` : "no yardage"} · now par {h.par}</span></div>

                <div className="ccc-seg" role="radiogroup" aria-label={`Par for hole ${n}`}>
                  {[3, 4, 5].map((p) => (
                    <button key={p} role="radio" aria-checked={pick[n] === p} className={pick[n] === p ? "on" : ""} onClick={() => setPick((x) => ({ ...x, [n]: p }))}>Par {p}</button>
                  ))}
                </div>
              </div>
            );
          })}
          {eff.holes.length > shown.length && (
            <select className="ccc-more" aria-label="Change another hole" value="" onChange={(e) => { const n = Number(e.target.value); if (n) setMore((x) => [...x, n]); }}>
              <option value="">Change another hole…</option>
              {eff.holes.filter((h: any) => !shown.includes(h.num)).map((h: any) => <option key={h.num} value={h.num}>Hole {h.num}, par {h.par}</option>)}
            </select>)}
          {impact && (
            <div className="ccc-impact" role="status">
              <b>Effect on this Cup</b>
              <span>{impact.scoresOnHoles} score{impact.scoresOnHoles === 1 ? "" : "s"} on {changes.length > 1 ? "these holes" : "this hole"}{impact.parTapSuspects.length ? ` · ${impact.parTapSuspects.length} equal the old par (likely one-tap entries — check with the golfers)` : ""}</span>
              <span>{impact.resultChanges.length ? `${impact.resultChanges.length} match result${impact.resultChanges.length === 1 ? "" : "s"} change` : "No match result changes (match play doesn't use par)"}</span>
            </div>
          )}
          <label className="ccc-f">{final ? "Reason" : "Note (optional)"}<input value={reason} onChange={(e) => setReason(e.target.value.slice(0, 200))} /></label>
    </Sheet>
  );
}
