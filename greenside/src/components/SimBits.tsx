// Simulator golf — the small shared pieces: the indicator, a saved round's detail, and its records in My stats.
import { useState } from "react";
import { MonitorPlay } from "lucide-react";
import RoundSnapshot from "./RoundSnapshot";
import { isSimTotalOnly, simSettings } from "../lib/simRecord";
import type { SimBests, SimGroup } from "../lib/simStats";
import type { ScoringSummary } from "../lib/personalStats";

export const SimIcon = ({ size = 14 }: { size?: number }) => <MonitorPlay size={size} aria-hidden="true" />;
const fmtPar = (n: number) => (n > 0 ? `+${Math.round(n)}` : n < 0 ? `${Math.round(n)}` : "E");
const fmtDay = (t: number) => (t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");

/** The one switch that makes a round a simulator round, on Add a past round. */
export function SimSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return <label className="fr-toggle sim-switch"><SimIcon size={18} /><span>Simulator round<small>Kept out of handicaps</small></span><input type="checkbox" role="switch" className="gs-switch" data-testid="sim-switch" checked={on} onChange={(e) => onChange(e.target.checked)} /></label>;
}

/** A round saved as a total, outdoor or simulator. */
export const TotalCard = ({ gross, par, holes }: { gross: number; par?: number; holes: number }) => <div className="sim-total" data-testid="sim-total-card"><b>{gross}</b>{par != null && <em>{fmtPar(gross - par)}</em>}<span>{holes} holes, total only</span></div>;
/** A saved simulator round, opened from History. `snap` is the opened record (lib/simRecord openSim). */
export function SimDetail({ snap }: { snap: any }) {
  const s = snap.sim, set = simSettings(s);
  return (
    <div className="sim-detail" data-testid="sim-detail">
      <p className="sim-tags"><span className="hist-badge t-simulator"><SimIcon /> Simulator</span>{set.map((x) => <span key={x} className="sim-tag">{x}</span>)}</p>
      {isSimTotalOnly(snap)
        ? <TotalCard {...s} />
        : <RoundSnapshot snap={snap} board={false} partialNote={<p className="scard-note">Blank holes were not recorded.</p>} />}
    </div>
  );
}

export type Place = "outdoor" | "simulator" | "all";
export function PlaceTabs({ place, setPlace }: { place: Place; setPlace: (p: Place) => void }) {
  return (
    <div className="seg st-place" role="group" aria-label="Which rounds" data-testid="st-place">
      {([["all", "All"], ["outdoor", "Outdoor"], ["simulator", "Simulator"]] as const).map(([k, l]) => <button key={k} className={`seg-btn ${place === k ? "on" : ""}`} aria-pressed={place === k} data-testid={`st-place-${k}`} onClick={() => setPlace(k)}>{l}</button>)}
    </div>
  );
}

/** Records and averages of simulator rounds: 18 with 18, 9 with 9, mulligan rounds and partial rounds left out and said. */
export function SimRecords({ b }: { b: SimBests }) {
  const [open, setOpen] = useState(false);
  const col = (g: SimGroup, holes: number) => g.low && (<>
    <button className="st-pb sim-pb" onClick={() => { location.hash = `#/history/${encodeURIComponent(g.low!.code)}`; }} aria-label={`Lowest ${holes}: ${g.low.gross}, ${g.low.course || "Simulator round"}, open the round`}>
      <b>{g.low.gross}</b><span className="st-pb-l">Lowest {holes}</span><span className="st-pb-s">{[g.low.course, fmtDay(g.low.date), ...g.low.settings].filter(Boolean).join(" · ")}</span></button>
    <div className="st-pb"><b>{(g.avg as number).toFixed(g.n > 1 ? 1 : 0)}</b><span className="st-pb-l">Average {holes}</span><span className="st-pb-s">{g.n} {g.n === 1 ? "round" : "rounds"}</span></div></>);
  const left = [b.mulligans ? `${b.mulligans} with mulligans` : "", b.partial ? `${b.partial} not finished` : ""].filter(Boolean);
  return (
    <section className="st-section" aria-labelledby="sim-rec-h" data-testid="sim-records">
      <h3 className="st-h" id="sim-rec-h">Simulator records <span className="st-h-sub">all time</span></h3>
      {b.h18.low || b.h9.low ? <div className="st-pbs">{col(b.h18, 18)}{col(b.h9, 9)}</div> : <p className="hint left">Finish 9 or 18 holes to set a record.</p>}
      {left.length > 0 && <><button className="linkbtn sim-why" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Left out: {left.join(", ")}</button>{open && <p className="hint left">A round with mulligans, or without all its holes, is not compared with full rounds.</p>}</>}
    </section>
  );
}

/** Outdoor beside simulator. Averages and bests are never added together: the two are different games. */
export function SideBySide({ out, sim }: { out: ScoringSummary; sim: SimBests }) {
  const v = (n: number | null | undefined, d = 1) => (n == null ? "–" : n.toFixed(d));
  const rows: [string, string, string][] = [
    ["18-hole average", v(out.full18.avgGross), v(sim.h18.avg)], ["Best 18", out.full18.best ? String(out.full18.best.gross) : "–", sim.h18.low ? String(sim.h18.low.gross) : "–"],
    ...(out.full9.n || sim.h9.n ? [["Best 9", out.full9.best ? String(out.full9.best.gross) : "–", sim.h9.low ? String(sim.h9.low.gross) : "–"] as [string, string, string]] : []),
  ];
  return (
    <section className="st-section s9-card" data-testid="sim-side">
      <table className="sim-side"><caption className="sr-only">Outdoor and simulator scoring</caption>
        <thead><tr><th scope="col"><span className="sr-only">Figure</span></th><th scope="col">Outdoor</th><th scope="col">Simulator</th></tr></thead>
        <tbody>{rows.map(([l, a, b]) => <tr key={l}><th scope="row">{l}</th><td>{a}</td><td>{b}</td></tr>)}</tbody></table>
      <p className="hint left">Scores stay apart. The figures below combine holes from both; putting leaves out automatic putts and gimmies.</p>
    </section>
  );
}
