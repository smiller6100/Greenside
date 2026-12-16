// Tournament leaderboard — live (provisional) or official boards, one per competition (gross/net) per flight.
// Positions use standard competition ranking with ties ("T3"); official boards apply the frozen tie-break and
// say how a tie was decided. A row opens that golfer's card in the SHARED read-only Scorecard.
import { useMemo, useState } from "react";
import { ChevronDown, ShieldCheck, Activity } from "lucide-react";
import Scorecard from "../Scorecard";
import { strokesOn } from "../../lib/golf";
import { fmtRelPar, fmtThru, type Board, type BoardRow } from "../../lib/tournament";
import type { TourView } from "../../lib/tournamentApi";
import { fmtWhen } from "../../lib/tournamentApi";
import { Seg } from "./TourPrimitives";

export default function TourLeaderboard({ v, myPid }: { v: TourView; myPid: string | null }) {
  const official = v.official;
  const boards: Board[] = official ? official.boards : v.boards;
  const comps = Array.from(new Set(boards.map((b) => b.competition)));
  const flights = Array.from(new Set(boards.map((b) => b.flight)));
  const myFlight = myPid ? boards.flatMap((b) => b.rows).find((r) => r.pid === myPid)?.flight ?? null : null;
  const [comp, setComp] = useState<"gross" | "net">(comps[0] || "net");
  const [flight, setFlight] = useState<string | null>(myFlight ?? flights[0] ?? null);
  const board = boards.find((b) => b.competition === comp && b.flight === flight) || boards[0];
  const [open, setOpen] = useState<string | null>(null);
  const [round, setRound] = useState<any>(null);
  const loadRound = async () => { if (round) return; try { setRound(await (await fetch(`/api/round/${v.code}`, { cache: "no-store" })).json()); } catch { /* */ } };
  const course = v.frozen?.course || v.cfg.course;
  const totalLabel = comp === "gross" ? "Gross" : "Net";
  const any = board && board.rows.some((r) => r.thru > 0);

  return (
    <section className="tn-board" aria-label="Leaderboard">
      <div className={"tn-board-state " + (official ? "official" : "prov")}>
        {official
          ? <><ShieldCheck size={16} /><span><b>Official results</b>{official.version > 1 ? ` · corrected (v${official.version})` : ""} · {fmtWhen(official.at)}</span></>
          : <><Activity size={16} /><span><b>Live · provisional</b> — becomes official when the committee finalizes</span></>}
      </div>
      {(comps.length > 1 || flights.length > 1) && (
        <div className="tn-board-pick">
          {comps.length > 1 && <Seg small label="Competition" value={comp} onChange={(c) => setComp(c)} options={comps.map((c) => ({ id: c, label: c === "net" ? "Net" : "Gross" }))} />}
          {flights.length > 1 && <Seg small label="Flight" value={(flight ?? "") as string} onChange={(f) => setFlight(f || null)} options={flights.map((f) => ({ id: (f ?? "") as string, label: f || "All" }))} />}
        </div>
      )}
      {!board || !board.rows.length ? <p className="tn-empty">No golfers in this field yet.</p> : (
        <div className="tn-lb" role="table" aria-label={`${totalLabel} leaderboard${board.flight ? `, ${board.flight} flight` : ""}`}>
          <div className="tn-lb-row tn-lb-th" role="row">
            <span role="columnheader">Pos</span><span role="columnheader">Golfer</span><span role="columnheader">To par</span><span role="columnheader">Thru</span><span role="columnheader">{totalLabel}</span>
          </div>
          {board.rows.map((r) => (
            <Row key={r.pid} r={r} comp={comp} mine={r.pid === myPid} open={open === r.pid} onToggle={() => { setOpen(open === r.pid ? null : r.pid); loadRound(); }}>
              {open === r.pid && course && (
                <div className="tn-lb-card">
                  {round ? (
                    <Scorecard
                      holeNums={course.holeNums} pars={course.pars || undefined} sis={course.si || undefined} yards={course.yards || undefined}
                      showNet={comp === "net"} rowLabel="golfer"
                      caption={<>{course.name}{course.teeName ? ` · ${course.teeName} tees` : ""}</>}
                      players={[{ key: r.pid, name: r.name, isMe: r.pid === myPid, sub: comp === "net" ? `Plays ${r.playingHcp}` : undefined,
                        scores: course.holeNums.map((n) => (round.scores?.[r.pid]?.[n] ?? null)),
                        pops: comp === "net" ? course.holeNums.map((_, i) => strokesOn(r.playingHcp, Number(course.si?.[i]) || 18)) : undefined }]}
                      notes={r.penalty ? <>Includes {r.penalty} penalty stroke{r.penalty > 1 ? "s" : ""} added by the committee (not shown on the card).</> : undefined}
                    />
                  ) : <p className="tn-empty">Loading scorecard…</p>}
                </div>
              )}
            </Row>
          ))}
        </div>
      )}
      {any && official && board.rows.some((r) => r.decidedBy) && <p className="tn-foot">Ties decided by card-off (last 9, 6, 3, then last hole{comp === "net" ? ", with the matching handicap fraction" : ""}).</p>}
      {!official && <p className="tn-foot">Positions marked T are tied. Scores still waiting to sync from a device appear once they reach the server.</p>}
    </section>
  );
}

function Row({ r, comp, mine, open, onToggle, children }: { r: BoardRow; comp: "gross" | "net"; mine: boolean; open: boolean; onToggle: () => void; children?: React.ReactNode }) {
  const tone = r.thru ? (r.toPar < 0 ? "under" : r.toPar > 0 ? "over" : "even") : "";
  return (
    <div className={"tn-lb-item" + (mine ? " mine" : "") + (r.status !== "active" ? " out" : "")} role="rowgroup">
      <button className="tn-lb-row" role="row" aria-expanded={open} onClick={onToggle}>
        <span role="cell" className="tn-pos">{r.posLabel || "–"}</span>
        <span role="cell" className="tn-who"><b><span className="tn-nm">{r.name}</span>{mine ? <i className="tn-you">You</i> : null}</b>
          <small>{comp === "net" ? `HCP ${r.playingHcp}` : ""}{r.penalty ? `${comp === "net" ? " · " : ""}+${r.penalty} pen` : ""}{r.decidedBy ? ` · won on ${r.decidedBy}` : ""}</small></span>
        <span role="cell" className={"tn-par " + tone}>{r.status !== "active" ? r.posLabel : fmtRelPar(r)}</span>
        <span role="cell" className="tn-thru">{fmtThru(r) || "–"}</span>
        <span role="cell" className="tn-tot">{r.thru ? (comp === "gross" ? r.gross : r.net) : "–"}<ChevronDown size={14} className={"tn-chev" + (open ? " up" : "")} aria-hidden /></span>
      </button>
      {children}
    </div>
  );
}

export function useMyRow(v: TourView | null, myPid: string | null): { row: BoardRow | null; board: Board | null } {
  return useMemo(() => {
    if (!v || !myPid) return { row: null, board: null };
    const boards = v.official ? v.official.boards : v.boards;
    for (const b of boards) { const row = b.rows.find((x) => x.pid === myPid); if (row) return { row, board: b }; }
    return { row: null, board: null };
  }, [v, myPid]);
}
