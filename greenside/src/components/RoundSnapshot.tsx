import { computeStandings, fmtToPar } from "../lib/golf";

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

export default function RoundSnapshot({ snap }: { snap: any }) {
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
  const sumSc = (pid: string, hs: any[]) => hs.reduce((t, h) => t + ((scores[pid] || {})[h.num] || 0), 0);
  const rstats = snap.stats || {};
  const anyStats = players.some((p: any) => Object.keys(rstats[p.id] || {}).length);
  const pStat = (pid: string) => {
    const st = rstats[pid] || {}; let fwHit = 0, fwAtt = 0, girC = 0, girElig = 0, pt = 0, ph = 0;
    for (const h of course) { const cl = st[h.num] || {}; const sc = (scores[pid] || {})[h.num];
      if (h.par >= 4 && (cl.fir === true || cl.fir === false)) { fwAtt++; if (cl.fir === true) fwHit++; }
      if (sc != null && cl.putts != null) { girElig++; if (sc - cl.putts <= h.par - 2) girC++; }
      if (cl.putts != null) { pt += cl.putts; ph++; } }
    return { fwHit, fwAtt, girC, girElig, pt, ph };
  };
  return (
    <>
      {res && (
        <div className="rd-board">
          {res.st.map((s: any, i: number) => (
            <div className={`rd-brow ${snap.me && s.id === snap.me ? "me" : ""}`} key={s.id}>
              <span className="rd-rank">{i + 1}</span>
              <span className="rd-name">{s.name}</span>
              <span className="rd-score">{s.gross || "–"}{(() => { const t = useHcp ? tp(s.toParNet, s.toParGross) : tp(s.toParGross, s.toParGross); return t ? <em> ({t})</em> : null; })()}</span>
            </div>
          ))}
        </div>
      )}

      <div className="rd-cards">
        {chunks.map((c, ci) => (
          <div className="rd-chunk" key={ci}>
            {c.label && <div className="rd-ninelabel">{c.label}</div>}
            <div className="rd-scroll">
              <table className="rd-grid">
                <thead>
                  <tr><th>Hole</th>{c.holes.map((h) => <th key={h.num}>{h.num}</th>)}<th className="tot">Tot</th></tr>
                  <tr className="rd-par"><th>Par</th>{c.holes.map((h) => <th key={h.num}>{h.par}</th>)}<th className="tot">{c.holes.reduce((t, h) => t + h.par, 0)}</th></tr>
                </thead>
                <tbody>
                  {players.map((p: any) => (
                    <tr key={p.id} className={snap.me && p.id === snap.me ? "me" : ""}>
                      <th>{String(p.name || "").split(" ")[0]}</th>
                      {c.holes.map((h) => <td key={h.num}>{(scores[p.id] || {})[h.num] || "·"}</td>)}
                      <td className="tot">{sumSc(p.id, c.holes) || "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      {anyStats && (
        <div className="rd-cards">
          <div className="rd-chunk">
            <div className="rd-ninelabel">Stats</div>
            <div className="rd-scroll">
              <table className="rd-grid">
                <thead><tr><th>Player</th><th>Fairways</th><th>GIR</th><th className="tot">Putts</th></tr></thead>
                <tbody>
                  {players.map((p: any) => { const s = pStat(p.id); return (
                    <tr key={p.id} className={snap.me && p.id === snap.me ? "me" : ""}>
                      <th>{String(p.name || "").split(" ")[0]}</th>
                      <td>{s.fwAtt ? `${s.fwHit}/${s.fwAtt}` : "–"}</td>
                      <td>{s.girElig ? `${s.girC}/${s.girElig}` : "–"}</td>
                      <td className="tot">{s.ph ? s.pt : "–"}</td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
