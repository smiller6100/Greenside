// The Cup's headline board: team panels in their own colours with auto-contrast ink, CONFIRMED points
// big, the live PROJECTION as a separate, clearly-labelled line, a progress track (solid = confirmed,
// hatched = projected) with the winning line marked, and the "what each side needs" sentence.
import { Trophy, Shield } from "lucide-react";
import { TeamScoreboard, LiveStatus, markColor } from "../competition";
import { formatPoints as fp } from "../../lib/matchStatus";
import type { CupStanding, SessionSummary } from "../../lib/cupState";
import { cupSpectStatus } from "../../lib/spectStatus"; // [DESK8] #23

const ptWord = (n: number) => (n === 1 ? "pt" : "pts");
export default function CupScoreboard({ state, st, current }: { state: any; st: CupStanding; current: SessionSummary | null }) {
  const A = state.teams.A, B = state.teams.B;
  const total = st.totalPoints;
  const pct = (n: number) => `${total ? Math.max(0, Math.min(100, (n / total) * 100)) : 0}%`;
  const projDiff = st.projected.A !== st.banked.A || st.projected.B !== st.banked.B;
  const done = !!st.winner;
  const holderName = st.holder ? state.teams[st.holder].name : null;

  let center;
  if (done) {
    center = (
      <div className="cupsb-mid is-final">
        <Trophy size={22} aria-hidden="true" />
        <span>{st.winner === "tie" ? "Tied" : st.complete || state.finalizedAt ? "Final" : "Clinched"}</span>
      </div>
    );
  } else if (st.liveMatches > 0) {
    center = <div className="cupsb-mid"><LiveStatus phase="live" /><span className="cupsb-of">{fp(total)} {ptWord(total)}</span></div>;
  } else {
    // [DESK8] #23 — the shared public status: a Cup the commissioner locked early reads "Final" (it used to show a bare
    // "vs"), and a Cup with nothing played reads "Upcoming", exactly as on the session chips.
    const ss = cupSpectStatus(st.banked.A + st.banked.B > 0 ? ["final", "upcoming"] : ["upcoming"], !!state.finalizedAt);
    center = <div className="cupsb-mid">{ss.key === "finalized" ? <LiveStatus phase="final" label={ss.label} /> : <span className="cupsb-vs">vs</span>}{ss.key === "upcoming" && total > 0 ? <span className="cupsb-of">{ss.label} · {fp(total)} {ptWord(total)}</span> : total > 0 && <span className="cupsb-of">{fp(total)} {ptWord(total)}</span>}</div>;
  }

  const headline = (() => {
    if (!total) return null;
    if (st.winner === "tie") return "The Cup is tied";
    if (st.winner) {
      const w = state.teams[st.winner].name;
      if (st.retained) return `${w} retain the Cup`;
      return st.complete || state.finalizedAt ? `${w} win the Cup` : `${w} have clinched the Cup`;
    }
    return null;
  })();

  const needLine = (() => {
    if (!total || st.winner) return null;
    const part = (s: "A" | "B") => {
      const t = state.teams[s];
      if (!st.alive[s]) return <span key={s}><b>{t.name}</b> can't reach {st.holder === s ? "a tie" : fp(st.toWin)}</span>;
      return <span key={s}><b>{t.name}</b> need {fp(st.need[s])}{st.holder === s ? " to retain" : " to win"}</span>;
    };
    return <>{part("A")}<i aria-hidden="true">·</i>{part("B")}<i aria-hidden="true">·</i><span>{fp(st.remaining)} left</span></>;
  })();

  return (
    <section className={`cupsb ${done ? "is-done" : ""}`} aria-label="Cup score">
      {headline && (
        <div className="cupsb-banner" style={st.winner && st.winner !== "tie" ? { borderColor: state.teams[st.winner].color } : undefined}>
          <Trophy size={16} aria-hidden="true" /><b>{headline}</b>{/* [CLEAN8] score shown once, big, directly below */}
        </div>
      )}
      <TeamScoreboard
        winner={st.winner === "A" || st.winner === "B" ? st.winner : null}
        a={{ name: A.name, color: A.color, score: fp(st.banked.A), sub: st.holder === "A" ? <><Shield size={11} aria-hidden="true" /> Holders</> : undefined }}
        b={{ name: B.name, color: B.color, score: fp(st.banked.B), sub: st.holder === "B" ? <><Shield size={11} aria-hidden="true" /> Holders</> : undefined }}
        center={center}
        footer={total > 0 ? (
          <>
            <div className="cupsb-track" role="img" aria-label={`Confirmed ${fp(st.banked.A)} to ${fp(st.banked.B)}; projected ${fp(st.projected.A)} to ${fp(st.projected.B)}; ${fp(st.toWin)} to win`}>
              <div className="cupsb-fill" style={{ width: pct(st.banked.A), background: markColor(A.color) }} />
              <div className="cupsb-fill is-proj" style={{ width: pct(st.projected.A - st.banked.A), color: markColor(A.color) }} />
              <div className="cupsb-gap" />
              <div className="cupsb-fill is-proj" style={{ width: pct(st.projected.B - st.banked.B), color: markColor(B.color) }} />
              <div className="cupsb-fill" style={{ width: pct(st.banked.B), background: markColor(B.color) }} />
              <span className="cupsb-line" style={{ left: pct(st.holder === "A" ? st.toRetain : st.toWin) }} />
              <span className="cupsb-line" style={{ left: pct(total - (st.holder === "B" ? st.toRetain : st.toWin)) }} />
            </div>
            {state.finalizedAt ? ( /* WSF: a finalized Cup has no projection and nothing left to win */
              <div className="cupsb-legend" data-testid="cup-final-legend"><span className="cupsb-key"><Trophy size={11} aria-hidden="true" />Final · {fp(st.banked.A + st.banked.B)} of {fp(total)} points awarded</span></div>
            ) : (
              <div className="cupsb-legend">
                <span className="cupsb-key"><i className="is-solid" />Confirmed</span>
                {projDiff ? <span className="cupsb-key"><i className="is-hatch" />Projected <b>{fp(st.projected.A)}–{fp(st.projected.B)}</b></span> : <span className="cupsb-key"><i className="is-hatch" />Projected</span>}
                <span className="cupsb-key"><Trophy size={11} aria-hidden="true" />{fp(st.toWin)} to win{holderName ? ` · ${fp(st.toRetain)} retains` : ""}</span>
              </div>
            )}
            {needLine && <div className="cupsb-need">{needLine}</div>}
          </>
        ) : <div className="cupsb-need"><span>No matches yet — the board fills in as pairings are set.</span></div>}
      />
    </section>
  );
}
