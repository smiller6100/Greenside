// Shared competition primitives — used by the Ryder Cup hub and designed for tournaments/leagues to
// reuse (keep the API small and data-shaped; no Cup state in here). Styles: `.cx-*` block at the end
// of src/styles.css. All three appearances; live pulses stop under reduced motion and Battery Saver.
//
//   <CompetitionHeader eyebrow="Ryder Cup" title="Fall Classic" meta="Pine Ridge · 18 holes" right={…} />
//   <TeamBadge name="Eagles" color="#15392a" size="sm|md" />              colour chip + legible name
//   <LiveStatus phase="live|upcoming|final" label="Live" />               status pill (live = pulsing dot)
//   <StatusChip text="2 UP" tone="up|down|even|won|lost|halved|idle" color? />   match-status chip
//   <MatchCard sides={[SideInfo, SideInfo]} status={{ text, detail, leader, phase }} format="Four-Ball"
//              mine onClick />                                             one match, side-vs-side
//   <TeamScoreboard a={TeamScore} b={TeamScore} center={node} footer={node} />  two-team hero score
//
// SideInfo = { name: string; color: string; players: string[] }  (players: display names)
// TeamScore = { name: string; color: string; score: string; sub?: string }
import type { ReactNode } from "react";
import { inkOn, readableOn, surfaceFor, currentAppearance, panelFill, canvasFor, markColor } from "./teamColor";
export { markColor } from "./teamColor";

export function CompetitionHeader({ eyebrow, title, meta, right }: { eyebrow?: ReactNode; title: ReactNode; meta?: ReactNode; right?: ReactNode }) {
  return (
    <div className="cx-head">
      <div className="cx-head-tx">
        {eyebrow && <span className="cx-eyebrow">{eyebrow}</span>}
        <h2 className="cx-title">{title}</h2>
        {meta && <span className="cx-meta">{meta}</span>}
      </div>
      {right && <div className="cx-head-r">{right}</div>}
    </div>
  );
}

export function TeamBadge({ name, color, size = "sm", solid = false }: { name: string; color: string; size?: "sm" | "md"; solid?: boolean }) {
  if (solid) { const fill = panelFill(color, canvasFor(currentAppearance())); return <span className={`cx-team is-solid is-${size}`} style={{ background: fill, color: inkOn(fill) }}>{name}</span>; }
  return (
    <span className={`cx-team is-${size}`}>
      <i className="cx-team-dot" style={{ background: markColor(color) }} aria-hidden="true" />
      <span className="cx-team-nm" style={{ color: readableOn(color, surfaceFor(currentAppearance())) }}>{name}</span>
    </span>
  );
}

export function LiveStatus({ phase, label }: { phase: "live" | "upcoming" | "final"; label?: string }) {
  const txt = label || (phase === "live" ? "Live" : phase === "final" ? "Final" : "Upcoming");
  return <span className={`cx-live is-${phase}`}>{phase === "live" && <i className="cx-pulse" aria-hidden="true" />}{txt}</span>;
}

export type Tone = "idle" | "up" | "down" | "even" | "won" | "lost" | "halved";
export function StatusChip({ text, tone, color }: { text: string; tone: Tone; color?: string }) {
  const style = color && (tone === "won" || tone === "up") ? { background: color, color: inkOn(color), borderColor: "transparent" } : undefined;
  return <span className={`cx-chip t-${tone}`} style={style}>{text}</span>;
}

export interface SideInfo { name: string; color: string; players: string[] }
export interface MatchCardStatus { text: string; detail?: string; leader: 0 | 1 | null; phase: "live" | "upcoming" | "final" }
export function MatchCard({ sides, status, format, mine, onClick, testId }: { sides: [SideInfo, SideInfo]; status: MatchCardStatus; format?: string; mine?: boolean; onClick?: () => void; testId?: string }) {
  const lead = status.leader;
  const leadColor = lead != null ? markColor(sides[lead].color) : null;
  const side = (i: 0 | 1) => {
    const s = sides[i];
    const won = status.phase === "final" && lead === i;
    const lost = status.phase === "final" && lead != null && lead !== i;
    return (
      <div className={`cx-mside ${lead === i ? "is-lead" : ""} ${won ? "is-won" : ""} ${lost ? "is-lost" : ""} ${i === 1 ? "is-b" : "is-a"}`}>
        <i className="cx-mbar" style={{ background: markColor(s.color) }} aria-hidden="true" />
        <div className="cx-mnames">
          {s.players.map((p, k) => <b key={k}>{p}</b>)}
        </div>
      </div>
    );
  };
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className={`cx-match is-${status.phase} ${mine ? "is-mine" : ""}`} onClick={onClick} data-testid={testId} {...(onClick ? { type: "button" as const } : {})}>
      {side(0)}
      <div className="cx-mmid" style={leadColor ? { background: leadColor, color: inkOn(leadColor) } : undefined}>
        <span className="cx-mscore">{status.text}</span>
        {status.detail && <span className="cx-mdetail">{status.phase === "live" && <i className="cx-pulse" aria-hidden="true" />}{status.detail}</span>}
      </div>
      {side(1)}
      {(format || mine) && <div className="cx-mfoot">{mine && <span className="cx-mine">Your match</span>}{format && <span>{format}</span>}</div>}
    </Tag>
  );
}

export interface TeamScore { name: string; color: string; score: string; sub?: ReactNode }
export function TeamScoreboard({ a, b, center, footer, winner }: { a: TeamScore; b: TeamScore; center?: ReactNode; footer?: ReactNode; winner?: "A" | "B" | null }) {
  const canvas = canvasFor(currentAppearance());
  const panel = (t: TeamScore, k: "a" | "b") => { const fill = panelFill(t.color, canvas); return (
    <div className={`cx-sbteam is-${k} ${winner === (k === "a" ? "A" : "B") ? "is-win" : ""}`} style={{ background: fill, color: inkOn(fill) }}>
      <span className="cx-sbname">{t.name}</span>
      <b className="cx-sbscore">{t.score}</b>
      {t.sub && <span className="cx-sbsub">{t.sub}</span>}
    </div>
  ); };
  return (
    <div className="cx-sb">
      <div className="cx-sbrow">
        {panel(a, "a")}
        {center && <div className="cx-sbmid">{center}</div>}
        {panel(b, "b")}
      </div>
      {footer && <div className="cx-sbfoot">{footer}</div>}
    </div>
  );
}
