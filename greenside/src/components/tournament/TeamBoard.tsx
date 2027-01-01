// WS-T5 (T4) — team stroke-play leaderboard (better ball, aggregate, scramble). Rows come from the server
// (src/lib/tourTeams.ts computeTeamBoard over the golfers' own cards); this screen only presents them, in the
// same tn-lb table language as the individual board. The golfer's own team is highlighted.
import { useState } from "react";
import { Users, AlertTriangle } from "lucide-react";
import type { TourView } from "../../lib/tournamentApi";
import { fmtRelPar } from "../../lib/tournament";
import { Seg } from "./TourPrimitives";

export default function TeamBoard({ v, staff }: { v: TourView; staff?: boolean }) {
  const t = v.team!;
  const comps = t.boards.map((b) => b.competition);
  const [comp, setComp] = useState<"gross" | "net">(comps.includes("net") ? "net" : comps[0]);
  // T6 — several rounds: the event total (default) or one round's board (official once that round closes)
  const [rd, setRd] = useState<string>("total");
  const rounds = t.multi ? (t.rounds || []).filter((r) => r.boards.length) : [];
  const pickR = rd !== "total" ? rounds.find((r) => String(r.n) === rd) || null : null;
  const boardsNow = pickR ? pickR.boards : t.boards;
  const board = boardsNow.find((b) => b.competition === comp) || boardsNow[0];
  const holes = (v.frozen?.course || v.cfg.course)?.holeNums.length || 18;
  const tot = !!t.multi && !pickR;
  return (
    <section className="tn-board t5-team" aria-label="Team leaderboard">
      <p className="tn-skins-rule"><Users size={15} /> <span><b>{t.label}</b> — {t.ruleText} Handicaps: {t.allowanceText}.</span></p>
      {rounds.length > 0 && <div className="tn-board-pick"><Seg small label="Team standings" value={rd} onChange={setRd} options={[{ id: "total", label: "Total" }, ...rounds.map((r) => ({ id: String(r.n), label: `R${r.n}` }))]} /></div>}
      {(pickR || (tot && t.official)) && <p className="tn-muted small t6-snap">{pickR ? (pickR.official ? `Round ${pickR.n}: official team result${pickR.at ? ` · ${new Date(pickR.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}` : `Round ${pickR.n}: live, provisional`) : "Official team standings"}{t.fixed && !pickR ? " · teams fixed after round 1" : ""}</p>}
      {comps.length > 1 && <div className="tn-board-pick"><Seg small label="Competition" value={comp} onChange={setComp} options={comps.map((c) => ({ id: c, label: c === "net" ? "Net" : "Gross" }))} /></div>}
      {!board || !board.rows.length ? <p className="tn-empty">Teams appear once the pairings are drawn.</p> : (
        <div className="tn-lb" role="table" aria-label={`${comp === "net" ? "Net" : "Gross"} team leaderboard`}>
          <div className="tn-lb-row tn-lb-th" role="row"><span role="columnheader">Pos</span><span role="columnheader">Team</span><span role="columnheader">Thru</span><span role="columnheader">{comp === "net" ? "Net" : "Gross"}</span></div>
          {board.rows.map((r) => (
            <div key={r.id} role="rowgroup" className={"tn-lb-item" + (t.mine === r.id ? " mine" : "") + (r.out ? " out" : "")}><div role="row" className="tn-lb-row">
              <span role="cell" className="tn-pos">{r.posLabel || "–"}</span>
              <span role="cell" className="tn-who"><b><span className="tn-nm">{r.name}</span>{t.mine === r.id ? <i className="tn-you">You</i> : null}</b><small>{r.members.map((m) => m.name).join(" · ")}{tot && (r as any).rounds ? <> · {Object.entries((r as any).rounds as Record<string, any>).filter(([, x]) => x && x.thru).map(([n, x]) => `R${n} ${x.out ? "NR" : x.toPar === 0 ? "E" : x.toPar > 0 ? `+${x.toPar}` : x.toPar}`).join(" ")}</> : null}</small>
                {staff && r.conflicts.length > 0 && <small className="t5-conflict"><AlertTriangle size={12} /> Cards differ on hole{r.conflicts.length > 1 ? "s" : ""} {r.conflicts.join(", ")} — the lowest counts</small>}</span>
              <span role="cell" className="tn-thru">{r.complete ? "F" : r.thru ? (tot ? String(r.thru) : `${r.thru}/${holes}`) : "–"}</span>
              <span role="cell" className={"tn-par " + (r.thru && !r.out ? (r.toPar < 0 ? "under" : r.toPar > 0 ? "over" : "even") : "")}>{r.out ? "NR" : r.thru ? fmtRelPar(r) : "–"}</span>
            </div></div>
          ))}
        </div>
      )}
    </section>
  );
}
