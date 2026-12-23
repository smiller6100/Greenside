// Tournament leaderboard — live (provisional) or official boards, one per competition (gross/net) per flight.
// Positions use standard competition ranking with ties ("T3"); official boards apply the frozen tie-break and
// say how a tie was decided. A row opens that golfer's card in the SHARED read-only Scorecard.
import { useMemo, useState } from "react";
import { ChevronDown, ShieldCheck, Activity, ArrowUp, ArrowDown, Scissors } from "lucide-react";
import { LiveStatus } from "../competition";
import Scorecard from "../Scorecard";
import { strokesOn } from "../../lib/golf";
import { fmtRelPar, fmtThru, fmtHcp, type Board, type BoardRow, type AggBoard, type AggRow } from "../../lib/tournament";
import { fmtToPar } from "../../lib/golf";
import type { TourView } from "../../lib/tournamentApi";
import { fmtWhen, roundHeaders } from "../../lib/tournamentApi";
import { Seg } from "./TourPrimitives";
import { thruLabel } from "../../lib/tourFormats";

export default function TourLeaderboard({ v, myPid }: { v: TourView; myPid: string | null }) {
  if (v.multi) return <AggLeaderboard v={v} myPid={myPid} />;
  return <SingleLeaderboard v={v} myPid={myPid} />;
}

// Provisional vs official band — shared by both boards (uses the shared competition LiveStatus pill).
function BoardState({ v }: { v: TourView }) {
  const official = v.official;
  const r = v.rounds?.[v.cur - 1];
  return (
    <div className={"tn-board-state " + (official ? "official" : "prov")}>
      {official
        ? <><ShieldCheck size={16} /><span><b>Official results</b>{official.version > 1 ? ` · corrected (v${official.version})` : ""} · {fmtWhen(official.at)}{official.rule ? <><br /><small className="tn-rule">{official.rule}</small></> : null}</span></>
        : <><Activity size={16} /><span><b>{v.multi && r ? `Round ${r.n} of ${v.rounds.length} · ` : ""}Unofficial</b> — provisional until the committee finalizes</span>{r && r.status === "suspended" ? <LiveStatus phase="live" label="Suspended" /> : null}</>}{/* SPECT — the hero chip carries "live"; this band says what the numbers are */}
    </div>
  );
}

function SingleLeaderboard({ v, myPid }: { v: TourView; myPid: string | null }) {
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
  const loadRound = async () => { if (round) return; try { setRound(await (await fetch(`/api/round/${v.code}`, { cache: "no-store", headers: roundHeaders(v.code) /* T6 */ })).json()); } catch { /* */ } };
  const course = v.frozen?.course || v.cfg.course;
  const totalLabel = comp === "gross" ? "Gross" : "Net";
  const any = board && board.rows.some((r) => r.thru > 0);

  return (
    <section className="tn-board" aria-label="Leaderboard">
      <BoardState v={v} />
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
            <Row key={r.pid} r={r} firstHole={v.firstHole ?? course?.holeNums[0] ?? 1} comp={comp} mine={r.pid === myPid} open={open === r.pid} onToggle={() => { setOpen(open === r.pid ? null : r.pid); loadRound(); }}>
              {open === r.pid && course && (
                <div className="tn-lb-card">
                  {round ? (
                    <Scorecard
                      holeNums={course.holeNums} pars={course.pars || undefined} sis={course.si || undefined} yards={course.yards || undefined}
                      showNet={comp === "net"} rowLabel="golfer"
                      caption={<>{course.name}{course.teeName ? ` · ${course.teeName} tees` : ""}</>}
                      players={[{ key: r.pid, name: r.name, isMe: r.pid === myPid, sub: comp === "net" ? `Plays ${fmtHcp(r.playingHcp)}` : undefined,
                        scores: course.holeNums.map((n) => (round.scores?.[r.pid]?.[n] ?? null)),
                        pops: comp === "net" ? course.holeNums.map((_, i) => strokesOn(r.playingHcp, Number(course.si?.[i]) || 18, course.si || undefined)) : undefined }]}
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
      {board?.rows.some((r) => r.start != null && r.start !== (v.firstHole ?? 1) && r.thru > 0 && !r.complete) && <p className="tn-foot">* started on another hole (split tee or shotgun).</p>}
      {!official && <p className="tn-foot">Positions marked T are tied. Scores still waiting to sync from a device appear once they reach the server.</p>}
    </section>
  );
}

function Row({ r, comp, mine, open, onToggle, children, firstHole }: { r: BoardRow; comp: "gross" | "net"; mine: boolean; open: boolean; onToggle: () => void; children?: React.ReactNode; firstHole: number }) {
  const tone = r.thru ? (r.toPar < 0 ? "under" : r.toPar > 0 ? "over" : "even") : "";
  return (
    <div className={"tn-lb-item" + (mine ? " mine" : "") + (r.status !== "active" ? " out" : "")} role="rowgroup">
      <button className="tn-lb-row" role="row" aria-expanded={open} onClick={onToggle}>
        <span role="cell" className="tn-pos">{r.posLabel || "–"}</span>
        <span role="cell" className="tn-who"><b><span className="tn-nm">{r.name}</span>{mine ? <i className="tn-you">You</i> : null}</b>
          <small>{comp === "net" ? `HCP ${fmtHcp(r.playingHcp)}` : ""}{r.penalty ? `${comp === "net" ? " · " : ""}+${r.penalty} pen` : ""}{r.decidedBy ? ` · won on ${r.decidedBy}` : ""}</small></span>
        <span role="cell" className={"tn-par " + tone}>{r.status !== "active" ? r.posLabel : fmtRelPar(r)}</span>
        <span role="cell" className="tn-thru">{r.status !== "active" ? "" : r.start != null ? thruLabel(r.thru, r.complete, r.start, firstHole) : (fmtThru(r) || "–")}</span>
        <span role="cell" className="tn-tot">{r.thru ? (comp === "gross" ? r.gross : r.net) : "–"}<ChevronDown size={14} className={"tn-chev" + (open ? " up" : "")} aria-hidden /></span>
      </button>
      {children}
    </div>
  );
}

export function useMyRow(v: TourView | null, myPid: string | null): { row: (BoardRow & Partial<AggRow>) | null; board: (Board | AggBoard) | null } {
  return useMemo(() => {
    if (!v || !myPid) return { row: null, board: null };
    const boards: any[] = v.multi ? ((v.official?.agg || v.agg || []) as any[]) : (v.official ? v.official.boards : v.boards);
    for (const b of boards) { const row = b.rows.find((x: any) => x.pid === myPid); if (row) return { row, board: b }; }
    return { row: null, board: null };
  }, [v, myPid]);
}

// ---------------------------------------------------------------- T2: multi-round aggregate board
// Professional layout: a round selector (Total / R1 / R2 ...), per-round to-par columns, the total, thru, position
// movement (only when every earlier round is closed), the cut line (projected while the cut round is in play),
// missed-cut (MC) golfers below the line, and provisional vs official labelling.
type View = "total" | number;
export function AggLeaderboard({ v, myPid }: { v: TourView; myPid: string | null }) {
  const official = v.official;
  const boards: AggBoard[] = (official?.agg || v.agg || []) as AggBoard[];
  const comps = Array.from(new Set(boards.map((b) => b.competition)));
  const flights = Array.from(new Set(boards.map((b) => b.flight)));
  const myFlight = myPid ? boards.flatMap((b) => b.rows).find((r) => r.pid === myPid)?.flight ?? null : null;
  const [comp, setComp] = useState<"gross" | "net">(comps[0] || "net");
  const [flight, setFlight] = useState<string | null>(myFlight ?? flights[0] ?? null);
  const played = v.rounds.filter((r) => r.status !== "scheduled");
  const [sel, setSel] = useState<View>("total");
  const board = boards.find((b) => b.competition === comp && b.flight === flight) || boards[0];
  const rounds = v.rounds;
  const cols = `30px minmax(0,1fr) ${rounds.map(() => "34px").join(" ")} 42px 30px`;
  const colsW = `52px minmax(0,1fr) ${rounds.map(() => "56px").join(" ")} 72px 56px`;
  const rows = useMemo(() => {
    if (!board) return [] as (AggRow & { rpos?: string })[];
    if (sel === "total") return board.rows;
    // a single round's standings: rank on that round's to par (ties shared), others after
    const withR = board.rows.filter((r) => r.status === "active" && r.rounds.find((c) => c.n === sel)?.toPar != null);
    const sorted = [...withR].sort((a, b) => (a.rounds.find((c) => c.n === sel)!.toPar! - b.rounds.find((c) => c.n === sel)!.toPar!) || a.name.localeCompare(b.name));
    const out = sorted.map((r, i) => { const tp = r.rounds.find((c) => c.n === sel)!.toPar!; const first = sorted.findIndex((x) => x.rounds.find((c) => c.n === sel)!.toPar === tp); const tied = sorted.filter((x) => x.rounds.find((c) => c.n === sel)!.toPar === tp).length > 1; void i; return { ...r, rpos: (tied ? "T" : "") + (first + 1) }; });
    return [...out, ...board.rows.filter((r) => !withR.includes(r)).map((r) => ({ ...r, rpos: r.status !== "active" ? r.posLabel : "" }))];
  }, [board, sel]);
  // The official snapshot freezes rows; the cut line itself comes from the live view when the snapshot predates it.
  const cutLine = board?.cutLine || ((v.agg || []) as AggBoard[]).find((b) => b.competition === board?.competition && b.flight === board?.flight)?.cutLine || null;
  const cutIdx = sel === "total" && cutLine ? rows.findIndex((r) => r.status === "active" && (r.missedCut || (cutLine.projected && r.started && r.toPar > cutLine.toPar))) : -1;
  return (
    <section className="tn-board" aria-label="Leaderboard">
      <BoardState v={v} />
      <div className="tn-board-pick">
        <div className="tn-seg sm" role="radiogroup" aria-label="Round">
          <button type="button" role="radio" aria-checked={sel === "total"} className={sel === "total" ? "on" : ""} onClick={() => setSel("total")}>Total</button>
          {played.map((r) => <button key={r.n} type="button" role="radio" aria-checked={sel === r.n} className={sel === r.n ? "on" : ""} onClick={() => setSel(r.n)}>Round {r.n}{r.status === "cancelled" ? " (void)" : ""}</button>)}
        </div>
        {comps.length > 1 && <Seg small label="Competition" value={comp} onChange={(c) => setComp(c)} options={comps.map((c) => ({ id: c, label: c === "net" ? "Net" : "Gross" }))} />}
        {flights.length > 1 && <Seg small label="Flight" value={(flight ?? "") as string} onChange={(f) => setFlight(f || null)} options={flights.map((f) => ({ id: (f ?? "") as string, label: f || "All" }))} />}
      </div>
      {!board || !rows.length ? <p className="tn-empty">No golfers in this field yet.</p> : (
        <div className="tn-lb tn-agg" role="table" aria-label={`${comp === "net" ? "Net" : "Gross"} ${sel === "total" ? "tournament" : `round ${sel}`} leaderboard`} style={{ ["--tn-agg-cols" as any]: cols, ["--tn-agg-cols-w" as any]: colsW }}>
          <div className="tn-lb-row tn-lb-th" role="row">
            <span role="columnheader">Pos</span><span role="columnheader">Golfer</span>
            {rounds.map((r) => <span key={r.n} role="columnheader" className={sel === r.n ? "sel" : ""}>R{r.n}</span>)}
            <span role="columnheader">{sel === "total" ? "Total" : "Rd"}</span><span role="columnheader">Thru</span>
          </div>
          {rows.map((r, i) => (
            <div key={r.pid} className={"tn-lb-item" + (r.pid === myPid ? " mine" : "") + (r.status !== "active" || r.missedCut ? " out" : "")} role="rowgroup">
              {i === cutIdx && cutLine && <div className="tn-cutline" role="row"><Scissors size={13} /><span>{cutLine.projected ? "Projected cut" : "Cut"} {fmtToPar(cutLine.toPar)} after round {cutLine.after}{cutLine.projected ? "" : ` · ${cutLine.made} made it`}</span></div>}
              <div className="tn-lb-row" role="row">
                <span role="cell" className="tn-pos">{sel === "total" ? (r.posLabel || "–") : ((r as any).rpos || "–")}</span>
                <span role="cell" className="tn-who"><b><span className="tn-nm">{r.name}</span>{r.pid === myPid ? <i className="tn-you">You</i> : null}</b>
                  <small>{sel === "total" && r.move ? <span className={"tn-move " + (r.move > 0 ? "up" : "down")} aria-label={`${r.move > 0 ? "up" : "down"} ${Math.abs(r.move)}`}>{r.move > 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />}{Math.abs(r.move)}</span> : null}{comp === "net" ? `HCP ${fmtHcp(r.playingHcp)}` : ""}{r.penalty ? ` · +${r.penalty} pen` : ""}{r.decidedBy ? ` · won on ${r.decidedBy}` : ""}</small></span>
                {rounds.map((rd) => { const c = r.rounds.find((x) => x.n === rd.n); return <span key={rd.n} role="cell" className={"tn-rd" + (sel === rd.n ? " sel" : "") + (c && !c.counted ? " void" : "")}>{c && c.toPar != null ? (c.complete ? fmtToPar(c.toPar) : <em>{fmtToPar(c.toPar)}</em>) : "–"}</span>; })}
                <span role="cell" className={"tn-par " + (r.started ? (r.toPar < 0 ? "under" : r.toPar > 0 ? "over" : "even") : "")}>{r.status !== "active" ? r.posLabel : sel === "total" ? (r.started ? fmtToPar(r.toPar) : "–") : (() => { const c = r.rounds.find((x) => x.n === sel); return c && c.toPar != null ? fmtToPar(c.toPar) : "–"; })()}</span>
                <span role="cell" className="tn-thru">{r.status !== "active" || r.missedCut ? "" : (() => { const c = sel === "total" ? r.rounds.find((x) => x.n === v.cur) : r.rounds.find((x) => x.n === sel); return c ? (c.complete ? "F" : c.thru ? String(c.thru) : "–") : "–"; })()}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="tn-foot">{official ? "Official totals over the counted rounds." : "Totals are to par over the rounds played; italic round scores are in progress."}{v.cutText ? ` ${v.cutText}.` : ""}{official && board?.rows.some((r) => r.decidedBy) ? " Ties for first decided as shown; others by card-off on the final round." : ""}</p>
    </section>
  );
}
