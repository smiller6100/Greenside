import { AlertTriangle, CloudUpload, HelpCircle, ShieldCheck, Smartphone } from "lucide-react";
import type { RoundReadiness } from "../lib/leagueReadiness";

// LGCID — one honest readiness line for a round being filed to a league (shared by the player's "Submit to league"
// sheet and the commissioner's "File a round" sheet). Three sync states are kept apart:
//   confirmed  cards complete on the server and every phone that joined or scored checked in with nothing unsent
//   unsynced   a phone reported scores that haven't reached the round (known)
//   unknown    a phone that joined or scored hasn't checked in recently: we can't see its outbox, so we say so
// plus the card states that come first (incomplete, conflict). The copy never claims every phone is synced just
// because no phone reported anything.
const TITLE: Record<string, string> = {
  confirmed: "Ready to file", unknown: "Phone not checked in", unsynced: "Scores still on a phone", incomplete: "Card not finished", conflict: "Score conflict",
};
export default function LeagueReadiness({ r, compact }: { r: RoundReadiness | null | undefined; compact?: boolean }) {
  if (!r) return null;
  const Icon = r.state === "confirmed" ? ShieldCheck : r.state === "unknown" ? HelpCircle : r.state === "unsynced" ? CloudUpload : AlertTriangle;
  // Per-golfer lines only where they differ (missing holes / conflicting holes); an unknown or unsynced phone is one
  // fact about the round, already in the summary.
  const golfers = (r.golfers || []).filter((g) => (g.state === "incomplete" || g.state === "conflict") && g.message);
  return (
    <div className={`lgr lgr-${r.state}`} aria-live="polite" data-testid="league-readiness" data-state={r.state}>
      <span className="lgr-ic" aria-hidden="true"><Icon size={16} /></span>
      <div className="lgr-body">
        <b className="lgr-t">{TITLE[r.state] || "Readiness"}</b>
        <span className="lgr-s">{r.summary}</span>
        {!compact && (r.state === "incomplete" || r.state === "conflict") && golfers.length > 0 && (
          <ul className="lgr-list">{golfers.slice(0, 6).map((g) => <li key={g.playerId}>{g.message}</li>)}</ul>
        )}
        {r.phones && r.phones.expected > 0 && (
          <span className="lgr-ph"><Smartphone size={12} aria-hidden="true" /> {r.phones.clean} of {r.phones.expected} other phone{r.phones.expected === 1 ? "" : "s"} checked in{r.phones.pending ? ` · ${r.phones.pending} with unsent scores` : ""}{r.phones.unknown ? ` · ${r.phones.unknown} unknown` : ""}</span>
        )}
      </div>
    </div>
  );
}
