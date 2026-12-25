import type { ReactNode } from "react";
import { computeStandings, fmtToPar, popsOn, playerHole } from "../lib/golf";
import { playerCardLabel } from "../lib/teeCat";
import Scorecard, { ScorecardStats } from "./Scorecard";
import { validHoleStat, statIssueOf } from "../lib/statValidity";

// A-01 — the OFFLINE historical scorecard. Renders entirely from a saved round SNAPSHOT (course, scores,
// players, stats) with NO network and NO live session, so a completed round is always reviewable — even
// for a guest, offline, or long after the live room is gone. Extracted verbatim from the proven Home "My
// rounds" detail so history and the home list render identical scorecards. Read-only: it never mutates.

function roundResult(snap: any) {
  const fmt = ["net", "gross", "stableford", "chicago", "skins"].find((f) => snap.formats?.[f]) || "net";
  try {
    const st = computeStandings(snap, fmt);
    if (!st.length) return null;
    const winner = st[0];
    const wname = snap.players.find((p: any) => p.id === winner.id)?.name || "—";
    return { fmt, winner: wname, st };
  } catch { return null; }
}

// Guard against a non-finite to-par (e.g. a mid-round snapshot, or a player with no handicap under net
// scoring) so the board never renders a bare "NaN". Falls back to the gross figure, then to nothing.
function tp(net: number, gross: number): string {
  const v = Number.isFinite(net) ? net : gross;
  return Number.isFinite(v) ? fmtToPar(v) : "";
}

// WS-CUPSTATS: `board={false}` drops the standings board (a one-golfer Cup record has no field to rank).
export default function RoundSnapshot({ snap, board = true, partialNote }: { snap: any; board?: boolean; partialNote?: ReactNode }) {
  const res = roundResult(snap);
  const useHcp = snap.handicapMode !== "gross";
  const course = snap.course || [];
  const players = snap.players || [];
  const scores = snap.scores || {};
  const labeled = course.some((h: any) => h.nine);
  let chunks: { label: string; holes: any[] }[] = [];
  if (labeled) {
    let s = 0; for (let i = 1; i <= course.length; i++) { if (i === course.length || course[i].nine !== course[s].nine) { chunks.push({ label: course[s].nine || "", holes: course.slice(s, i) }); s = i; } }
  } else { for (let i = 0; i < course.length; i += 9) chunks.push({ label: course.length <= 9 ? "Out" : ["Out", "In", "Third"][i / 9] || "", holes: course.slice(i, i + 9) }); }
  const rstats = snap.stats || {};
  const anyStats = players.some((p: any) => Object.keys(rstats[p.id] || {}).length);
  const pStat = (pid: string) => {
    const st = rstats[pid] || {}; let fwHit = 0, fwAtt = 0, girC = 0, girElig = 0, pt = 0, ph = 0;
    for (const h of course) { const sc = (scores[pid] || {})[h.num];
      const vh = validHoleStat(sc, st[h.num]); if (vh.excluded) continue; const cl = vh.cell || {}; // WS-SV — unresolved hole: no stats
      const hp = playerHole({ ...snap, course }, pid, h).par;
      if (hp >= 4 && (cl.fir === true || cl.fir === false)) { fwAtt++; if (cl.fir === true) fwHit++; }
      if (sc != null && cl.putts != null) { girElig++; if (sc - cl.putts <= hp - 2) girC++; }
      if (cl.putts != null) { pt += cl.putts; ph++; } }
    return { fwHit, fwAtt, girC, girElig, pt, ph };
  };
  return (
    <>
      {board && res && (
        <div className="rd-board">
          {res.st.map((s: any, i: number) => (
            <div className={`rd-brow ${snap.me && s.id === snap.me ? "me" : ""}`} key={s.id}>
              <span className="rd-rank">{i + 1}</span>
              <span className="rd-name">{s.name}</span>
              <span className="rd-score">{s.gross || "–"}{(() => { const t = useHcp ? tp(s.toParNet, s.toParGross) : tp(s.toParGross, s.toParGross); return t ? <em> ({useHcp && Number.isFinite(s.toParNet) ? "net " : ""}{t})</em> : null; })()}</span>{/* PREMIUM (PA-18): a gross total beside a NET to-par read as a contradiction ("77 (-6)" vs the card's +5) */}
            </div>
          ))}
        </div>
      )}

      <Scorecard
        holeNums={course.map((h: any) => h.num)} pars={course.map((h: any) => h.par)}
        yards={course.map((h: any) => h.yards ?? null)} sis={course.map((h: any) => h.si ?? null)}
        partialNote={partialNote}
        nines={chunks.map((c) => ({ label: c.label || "Holes", start: course.indexOf(c.holes[0]), len: c.holes.length }))}
        showNet={useHcp && players.some((p: any) => p.hcp != null)}
        players={players.map((p: any) => ({
          key: p.id, name: String(p.name || ""), isMe: !!snap.me && p.id === snap.me,
          scores: course.map((h: any) => (scores[p.id] || {})[h.num] ?? null),
          cellStatus: (hi: number) => (statIssueOf((scores[p.id] || {})[course[hi]?.num], (rstats[p.id] || {})[course[hi]?.num]) ? "fix" as const : undefined),   // WS-SV
          sub: playerCardLabel(snap, p.id) || undefined,
          cardLabel: playerCardLabel(snap, p.id) || undefined,
            pars: snap.playerCards?.[p.id] ? course.map((h: any) => playerHole({ ...snap, course }, p.id, h).par) : undefined,
          pops: useHcp ? course.map((h: any) => popsOn({ ...snap, course }, p, h)) : undefined,
        }))}
      />
      {anyStats && (
        <ScorecardStats rows={players.map((p: any) => { const s = pStat(p.id); return {
          key: p.id, name: String(p.name || ""), isMe: !!snap.me && p.id === snap.me,
          fw: s.fwAtt ? `${s.fwHit}/${s.fwAtt}` : "–", gir: s.girElig ? `${s.girC}/${s.girElig}` : "–", putts: s.ph ? String(s.pt) : "–",
        }; })} />
      )}
    </>
  );
}
