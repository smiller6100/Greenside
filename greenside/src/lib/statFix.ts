// WS-SV — client side of the score/statistic integrity rule (see lib/statValidity). Shared by the everyday/outing/
// league/tournament Round screen and the Ryder Cup so both turn a server refusal into the SAME fix prompt.
import { fixText } from "./statValidity";

export type FixAction = { label: string; onClick: () => void; primary?: boolean };

// Can this device change the golfer's recorded statistic? Mirrors worker/scoreRules (GolfRound) and the Cup rule:
// the golfer and an admin always may; another scorer only fills an empty value or changes one they recorded.
// Returns the reason it's locked (shown in the fix prompt), or null.
export function statLockReason(opts: { recorded: boolean; isSelf: boolean; isAdmin: boolean; by?: string | null; myTag: string; golferName?: string }): string | null {
  if (!opts.recorded || opts.isSelf || opts.isAdmin) return null;
  if (opts.by && opts.by === opts.myTag) return null;
  const who = (opts.golferName || "the golfer").split(" ")[0];
  return `The putts were recorded by ${opts.by === "admin" || opts.by === "commissioner" ? "an organizer" : who} — only ${who} or an organizer can change them, so correct the strokes instead.`;
}

// Recovery actions for a refused score/stat change. `strokes`/`putts` are the cell's CURRENT recorded values.
// Returns null when the reason isn't a score/stat integrity refusal (the caller keeps its default actions).
export function fixActionsFor(r: { kind: string; key?: string; value: any; rejected?: string }, c: {
  strokes: number | null; putts: number | null; locked: string | null;
  setPutts?: (v: number | null) => void; retry: () => void; discard: () => void;
}): FixAction[] | null {
  if (r.rejected === "strokes-below-putts" && (r.kind === "score") && typeof r.value === "number") {
    const s = r.value;
    if (c.putts != null && s >= c.putts) return [{ label: "Try again", onClick: c.retry, primary: true }, { label: "Discard", onClick: c.discard }];
    if (c.locked || !c.setPutts) return [{ label: "Discard", onClick: c.discard, primary: true }];
    // Putts first (the outbox is FIFO), then the strokes again.
    return [
      { label: `Set putts to ${s}`, onClick: () => { c.setPutts!(s); c.retry(); }, primary: true },
      { label: "Clear putts", onClick: () => { c.setPutts!(null); c.retry(); } },
      { label: "Discard", onClick: c.discard },
    ];
  }
  if (r.rejected === "putts-exceed" && r.kind === "stat") {
    const acts: FixAction[] = [];
    if (c.strokes != null && c.setPutts) acts.push({ label: `Set putts to ${c.strokes}`, onClick: () => { c.discard(); c.setPutts!(c.strokes); }, primary: true });
    acts.push({ label: "Discard", onClick: c.discard, primary: !acts.length });
    return acts;
  }
  if (r.rejected === "stat-owner") return [{ label: "Discard", onClick: c.discard, primary: true }];
  return null;
}

// Human copy for these refusals (Round + Cup).
export function integrityWhy(reason: string | undefined, c: { strokes: number | null; putts: number | null; value?: any }): string | null {
  if (reason === "strokes-below-putts") return typeof c.value === "number" && c.putts != null ? `${fixText(c.value, c.putts)} recorded — fix the putts or keep the strokes` : "strokes can't be fewer than the putts recorded";
  if (reason === "putts-exceed") return c.strokes != null && typeof c.value === "number" ? `${fixText(c.strokes, c.value)} — putts can't be more than strokes` : "putts can't be more than strokes";
  if (reason === "stat-owner") return "only the golfer (or an organizer) can change a stat they recorded";
  return null;
}
