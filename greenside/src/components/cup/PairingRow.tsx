// WS-CUPSTATS — commissioner match-setup polish (rendered by Cup.tsx SessionEditor).
//   SessionPairingLine — one line per session: matches and points in play, and WHO is still unpaired (the count
//     itself stays in the existing "N golfers left without a full pairing" line), so nobody has to work it out.
//   PairingRow — a pairing with team colours, each golfer's handicap and the match's live status; the remove
//     button stays only while nothing is scored (the server refuses it after that anyway).
import { teamPairLabels } from "../../lib/teamLabels";
import { X } from "lucide-react";
import { matchResultFor, matchPointCapacity, isTeamBall } from "../../lib/cupState";
import { matchStatus, formatPoints as fp } from "../../lib/matchStatus";
import { markColor } from "../competition";
import { hcpText } from "../../lib/hcp";

export function sessionPairing(state: any, sessionId: string) {
  const ms = (state.matches || []).filter((m: any) => m.sessionId === sessionId);
  const booked = new Set<string>(ms.flatMap((m: any) => [...m.sideA, ...m.sideB]));
  const onTeams = (state.roster || []).filter((p: any) => p.team === "A" || p.team === "B");
  const unpaired = onTeams.filter((p: any) => !booked.has(p.id));
  const points = ms.reduce((t: number, m: any) => t + matchPointCapacity(state, m), 0);
  return { matches: ms.length, paired: onTeams.length - unpaired.length, total: onTeams.length, unpaired, points };
}

export function SessionPairingLine({ state, sessionId }: { state: any; sessionId: string }) {
  const p = sessionPairing(state, sessionId);
  if (!p.total) return null;
  return (
    <p className="cupset-line" data-testid={`cupset-line-${sessionId}`}>
      <b>{p.matches} match{p.matches === 1 ? "" : "es"}</b>{p.points ? ` · ${fp(p.points)} pt${p.points === 1 ? "" : "s"} in play` : ""}
      {p.unpaired.length > 0 && p.matches > 0 && <span className="cupset-wait">Not yet paired: {p.unpaired.map((x: any) => x.name.split(" ")[0]).join(", ")}</span>}
    </p>
  );
}

export function PairingRow({ state, m, byId, onRemove }: { state: any; m: any; byId: Record<string, any>; onRemove?: () => void }) {
  const ms = matchStatus(matchResultFor(state, m, byId));
  const who = (ids: string[], side: "A" | "B") => (
    <span className="cupset-side"><i style={{ background: markColor(state.teams[side].color) }} aria-hidden="true" />
      {ids.map((id, k) => <span key={id}>{k > 0 ? " & " : ""}{byId[id]?.name?.split(" ")[0] || "—"} <em>{m.lockedHcps?.[id] ?? hcpText(byId[id], "–")}</em></span>)}
    </span>
  );
  const short = (x: "A" | "B") => teamPairLabels(String(state.teams.A.name || "A"), String(state.teams.B.name || "B"))[x];
  const status = ms.phase === "upcoming" ? "Not started"
    : ms.phase === "final" ? (ms.outcome === "halved" || !ms.outcome ? "Halved" : `${short(ms.outcome)} won ${ms.score}`)
    : `${ms.leader ? `${short(ms.leader)} ${ms.score}` : ms.score} · ${ms.detail}`;
  return (
    <div className="cse-match cupset-row">
      <span className="cupset-pair">{who(m.sideA, "A")}<span className="cupset-v">v</span>{who(m.sideB, "B")}{isTeamBall(m.format) ? <span className="cupset-tb">team ball</span> : null}</span>
      <span className={`cupset-st is-${ms.phase}`}>{status}</span>
      {onRemove && <button onClick={onRemove} aria-label="Remove pairing"><X size={13} /></button>}
    </div>
  );
}
