// [DESK8] One event-list row for Course Management: club outings, club tournaments, club leagues and club Ryder Cups
// all render through this component (they used to be three look-alike row implementations). Same anatomy everywhere:
//   [icon]  Name                                   [flags] [status chip] [secondary action] [chevron]
//           One summary line (date · format · field)
//           Next step (optional, accent colour)
// The whole row is the primary action (a link or a button). A secondary action (e.g. "Live Course") is a separate
// button, never nested inside the row's own button. Read-only roles get the same row without the chevron.
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

export type EventChipTone = "live" | "ready" | "setup" | "final" | "off" | "warn";
export interface EventRowProps {
  icon: ReactNode; name: string; line?: ReactNode; next?: string | null;
  chip?: { t: string; k: EventChipTone } | null; flags?: ReactNode;
  href?: string; onOpen?: () => void; onLinkClick?: () => void; readOnly?: boolean; busy?: boolean;
  secondary?: { label: string; onClick: () => void } | null; testId?: string;
  rowClass?: string; tailClass?: string; nextClass?: string; // keep each list's existing hooks (tests, scoped styles)
}

export function EventRow(p: EventRowProps) {
  const body = (<>
    <span className="av">{p.icon}</span>
    <span className="cc-row-main">
      <span className="nm">{p.name}</span>
      {p.line ? <span className="sub">{p.line}</span> : null}
      {p.next ? <span className={"sub cc-next" + (p.nextClass ? " " + p.nextClass : "")}>{p.next}</span> : null}
    </span>
    {(p.flags || p.chip) && <span className={"ev-tail" + (p.tailClass ? " " + p.tailClass : "")}>{p.flags}{p.chip && <span className={"cc-chip " + p.chip.k}>{p.chip.t}</span>}</span>}
    {!p.readOnly && (p.busy ? <span className="spin sm" aria-label="Opening" /> : <ChevronRight size={16} className="cc-chev" aria-hidden />)}
  </>);
  const cls = "cm-roster cc-row ev-row" + (p.rowClass ? " " + p.rowClass : "") + (p.readOnly ? " ro" : "");
  const main = p.readOnly ? <div className={cls} data-testid={p.testId}>{body}</div>
    : p.href ? <a className={cls} href={p.href} onClick={p.onLinkClick} data-testid={p.testId}>{body}</a>
    : <button type="button" className={cls} onClick={p.onOpen} aria-label={`Open ${p.name}`} data-testid={p.testId}>{body}</button>;
  if (!p.secondary) return main;
  return <div className="ev-wrap">{main}<button type="button" className="cm-btn ghost sm ev-sec" onClick={p.secondary.onClick}>{p.secondary.label}</button></div>;
}

/** Tournament lifecycle tone -> the shared chip tone. */
export const toneOf = (t: string): EventChipTone => (t === "live" ? "live" : t === "warn" ? "warn" : t === "final" ? "final" : t === "off" ? "off" : "ready");
