// WS-CUPSTATS — a Ryder Cup match as it appears in personal History (row extras + the review screen).
// Own-ball (singles / four-ball): the golfer's own scorecard and stats via the shared RoundSnapshot.
// Shared-ball (foursomes / scramble): participation only — the result, partners and opponents, never an
// individual score. Either way it says plainly what counts where (Stats yes / handicap no).
import { Trophy, Users, Info } from "lucide-react";
import { formatPoints } from "../../lib/matchStatus";
import RoundSnapshot from "../RoundSnapshot";
import type { CupMeta } from "../../lib/cupRecords";

const toneCls = (t: string) => (t === "won" ? "won" : t === "lost" ? "lost" : t === "halved" ? "halved" : "live");

// Compact meta chips for a History row: "Singles · Won 3&2".
export function CupRowMeta({ cup }: { cup: CupMeta }) {
  return <span className="cuprec-meta"><span className="hist-holes-meta">{cup.formatLabel}</span><span className={`cuprec-res is-${toneCls(cup.tone)}`}>{cup.result}</span></span>;
}

export default function CupRecordDetail({ snap }: { snap: any }) {
  const cup: CupMeta = snap.cup;
  const vs = cup.opponents.join(" & ");
  const withP = cup.partners.length ? ` with ${cup.partners.join(" & ")}` : "";
  return (
    <>
      <div className="cuprec-card" data-testid="cuprec-card">
        <div className="cuprec-top">
          <span className="cuprec-team"><i style={{ background: cup.teamColor }} aria-hidden="true" />{cup.team}</span>
          <span className={`cuprec-res is-${toneCls(cup.tone)}`}>{cup.result}</span>
        </div>
        <div className="cuprec-line"><Trophy size={14} aria-hidden="true" /> {cup.formatLabel}{withP} v {vs}</div>
        <div className="cuprec-line"><Users size={14} aria-hidden="true" /> {cup.holesPlayed} of {cup.holesTotal} holes played{cup.closedOut ? " — the match ended early" : ""}{cup.phase === "final" && cup.points ? ` · ${cup.points === 0.5 ? "½" : cup.points} pt for ${cup.team}` : ""}</div>
        {cup.ownBall && cup.noScore && cup.noScore.length > 0 && (
          <div className="cuprec-line" data-testid="cuprec-noscore"><Info size={14} aria-hidden="true" /> {cup.noScore.length === 1 ? "Hole" : "Holes"} {cup.noScore.join(", ")}: picked up or conceded — no score of yours, not counted in Stats</div>
        )}
        <p className="cuprec-note"><Info size={13} aria-hidden="true" /> {cup.ownBall
          ? "Your own ball: these holes count toward your Stats. Match play isn't used for your handicap estimate."
          : `${cup.formatLabel} is a shared team ball, so it's in your History as participation only — no individual stats or handicap.`}</p>
      </div>
      {cup.ownBall && <RoundSnapshot snap={snap} board={false} partialNote={cup.phase === "final" ? <>Totals cover only the holes you scored{cup.noScore?.length ? " — no score on holes picked up or conceded" : ""}. The match is final.</> : undefined} />}
    </>
  );
}
