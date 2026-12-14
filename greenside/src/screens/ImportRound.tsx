import { useState, useRef } from "react";
import { ChevronLeft, Camera, PenLine, AlertTriangle, Check } from "lucide-react";
import { normalizeScan, recomputeTotal, readyToImport, findDuplicate, buildImportedRound, manualRoundTemplate, type ReviewModel } from "../lib/scorecardImport";
import { getAccount, pushRound } from "../lib/account";

// B5 — completed-scorecard import. Two ways in: scan a photo of a finished card (handwriting read by the
// existing Workers AI vision model, reused — no new service), or enter a past round by hand. Both land in the
// SAME editable review grid: uncertain cells are highlighted, totals are recomputed independently, duplicates
// are flagged, and nothing is saved until the golfer confirms. Never fabricates a score.

function loadRounds(): any[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }

export default function ImportRound() {
  const [stage, setStage] = useState<"choose" | "scanning" | "review">("choose");
  const [review, setReview] = useState<ReviewModel | null>(null);
  const [holes, setHoles] = useState<9 | 18>(18);
  const [whenISO, setWhenISO] = useState(() => new Date().toISOString().slice(0, 10));
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const back = () => { location.hash = "#/history"; };

  const onFile = async (f: File) => {
    setErr(""); setStage("scanning");
    try {
      const r = await fetch(`/api/scorecard/scan?holes=${holes}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: await f.arrayBuffer() });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error((d as any).error === "unreadable" ? "Couldn't read that card — try a clearer, straight-on photo, or enter it by hand." : "Scan failed — try again or enter it by hand."); }
      const raw = await r.json() as any;
      setReview(normalizeScan(raw, { holes }));
      setStage("review");
    } catch (e: any) { setErr(String(e?.message || e)); setStage("choose"); }
  };
  const startManual = () => { setReview(manualRoundTemplate(holes, ["You"])); setStage("review"); };

  const setCell = (pi: number, hole: number, raw: string) => {
    setReview((rv) => { if (!rv) return rv; const v = raw.trim() === "" ? null : Math.max(1, Math.min(20, parseInt(raw) || 0)) || null;
      const players = rv.players.map((p, i) => i === pi ? { ...p, cells: p.cells.map((c) => c.hole === hole ? { hole, value: v, uncertain: false } : c) } : p);
      return { ...rv, players, anyUncertain: players.some((p) => p.cells.some((c) => c.uncertain)) }; });
  };
  const setName = (pi: number, name: string) => setReview((rv) => rv ? { ...rv, players: rv.players.map((p, i) => i === pi ? { ...p, name } : p) } : rv);

  const dupCode = review ? findDuplicate({ course: review.course, whenTs: new Date(whenISO).getTime(), meName: review.players[0]?.name || "", scores: (review.players[0]?.cells || []).map((c) => c.value) }, loadRounds()) : null;
  const gate = review ? readyToImport(review) : { ready: false, reason: "" };

  const doImport = () => {
    if (!review) return;
    const round = buildImportedRound(review, { whenTs: new Date(whenISO).getTime(), meName: review.players[0]?.name, acct: getAccount()?.id });
    try {
      const list = loadRounds().filter((r) => r.code !== round.code);
      list.unshift(round);
      localStorage.setItem("gs:rounds", JSON.stringify(list.slice(0, 2000)));
    } catch { /* */ }
    if (getAccount()) pushRound(round);
    setSaved(true);
    setTimeout(() => { location.hash = "#/history"; }, 900);
  };

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" onClick={back}><ChevronLeft size={20} /></button>
        <h2>Add a past round</h2><span />
      </header>
      <div className="panel">
        {stage === "choose" && (
          <div className="imp-choose">
            <div className="imp-holes">
              <span>Holes</span>
              <button className={holes === 18 ? "on" : ""} onClick={() => setHoles(18)}>18</button>
              <button className={holes === 9 ? "on" : ""} onClick={() => setHoles(9)}>9</button>
            </div>
            <button className="imp-opt" onClick={() => fileRef.current?.click()}>
              <Camera size={20} /><div><b>Scan a scorecard</b><span>Take or upload a photo of the finished card</span></div>
            </button>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
            <button className="imp-opt" onClick={startManual}>
              <PenLine size={20} /><div><b>Enter it by hand</b><span>Type the scores from a past round</span></div>
            </button>
            {err && <div className="imp-err"><AlertTriangle size={15} /> {err}</div>}
            <p className="imp-note">Scanned scores are read by the app and shown for you to check before anything is saved. Unclear digits are highlighted — nothing is guessed.</p>
          </div>
        )}

        {stage === "scanning" && <div className="imp-scanning"><span className="spin sm" /> Reading your scorecard…</div>}

        {stage === "review" && review && (
          <div className="imp-review">
            <label className="imp-field">Course<input value={review.course} onChange={(e) => setReview((rv) => rv ? { ...rv, course: e.target.value } : rv)} placeholder="Course name" /></label>
            <label className="imp-field">Date<input type="date" value={whenISO} onChange={(e) => setWhenISO(e.target.value)} /></label>
            {review.anyUncertain && <div className="imp-warn"><AlertTriangle size={15} /> Some scores couldn't be read clearly — the highlighted cells need a value (or leave blank).</div>}
            {dupCode && <div className="imp-dup"><AlertTriangle size={15} /> This looks like a round you already have. Saving will update it, not add a duplicate.</div>}
            <div className="imp-grid-wrap">
              <table className="imp-grid">
                <thead><tr><th>Player</th>{Array.from({ length: review.holes }, (_, i) => <th key={i}>{i + 1}</th>)}<th>Tot</th></tr></thead>
                <tbody>
                  {review.players.map((p, pi) => {
                    const t = recomputeTotal(p.cells);
                    return (
                      <tr key={pi}>
                        <td><input className="imp-pname" value={p.name} onChange={(e) => setName(pi, e.target.value)} /></td>
                        {p.cells.map((c) => (
                          <td key={c.hole}><input className={`imp-cell ${c.uncertain ? "unc" : ""}`} inputMode="numeric" value={c.value ?? ""} onChange={(e) => setCell(pi, c.hole, e.target.value)} /></td>
                        ))}
                        <td className="imp-tot">{t.total}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!gate.ready && gate.reason && <div className="imp-gate">{gate.reason}</div>}
            <button className="imp-save" disabled={!gate.ready || saved} onClick={doImport}>{saved ? <><Check size={16} /> Saved</> : "Save to my history"}</button>
            <button className="imp-cancel" onClick={() => { setReview(null); setStage("choose"); }}>Start over</button>
          </div>
        )}
      </div>
    </div></div>
  );
}
