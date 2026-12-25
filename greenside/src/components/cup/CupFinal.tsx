// WS-CUPSTATS — the Cup's completion flow.
//   CupFinalSummary — once every match is final (or the commissioner finalizes), EVERYONE on the hub — golfers,
//     captains, the commissioner and spectators — sees the same final: how each session went, the top points
//     earners, their own record, and (when this device has them) a way into their personal History.
//   MatchComplete — when a golfer's own match ends WHILE they are in it, a one-time summary sheet in the match view: the result in
//     their words, holes played (an early finish says so), their own-ball stats, and the next step.
// Pure presentation over lib/cupState + lib/matchStatus + lib/golfStats; no writes.
import { useEffect, useRef, useState } from "react";
import { useOverlay } from "../../lib/overlay9"; // MODAL9
import { Trophy, Medal, ChevronRight, History as HistoryIcon, X, ClipboardList } from "lucide-react";
import { sessionSummaries, rosterIndex, namesOf, courseForSession, isTeamBall, type CupStanding } from "../../lib/cupState";
import { matchStatus, fromSide, formatInfo, formatPoints as fp } from "../../lib/matchStatus";
import { holeStats, pctLabel, missSideLine } from "../../lib/golfStats";
import { loadCupRecords, refreshCupRecords, cupHistoryEnabled } from "../../lib/cupHistory";
import type { MatchResult } from "../../lib/cup";
import { markColor } from "../competition";
import { decidingHoleIndex } from "../../lib/cupRecords";

export type PlayerLine = { id: string; name: string; team: "A" | "B"; W: number; L: number; H: number; pts: number; played: number };
// Per-golfer record. CUP9 (owner decision, Package 9 §13): a golfer's PERSONAL contribution is the full result of every
// match they played — a won four-ball credits each partner 1 point, a halved one ½ each — the convention of Ryder Cup
// player records ("points won"). This is individual statistics only: the team standing is computed from MATCHES
// (cupStanding), never from this list, so nothing is double counted on the board. (CUPSTATS2 split a pairs point
// between partners; that understated each partner's record.) W–L–H counts each match a golfer played.
export function playerRecords(state: any, resOf: Map<string, MatchResult>): PlayerLine[] {
  const byId = rosterIndex(state); const lines = new Map<string, PlayerLine>();
  for (const mt of state.matches || []) {
    const r = resOf.get(mt.id); if (!r) continue; const ms = matchStatus(r); if (ms.phase !== "final") continue;
    for (const side of ["A", "B"] as const) for (const id of side === "A" ? mt.sideA : mt.sideB) {
      const p = byId[id]; if (!p) continue;
      const l = lines.get(id) || { id, name: p.name, team: side, W: 0, L: 0, H: 0, pts: 0, played: 0 };
      l.played++; l.pts += r.points[side] || 0; // CUP9: full match result for each participating golfer
      if (ms.outcome === "halved") l.H++; else if (ms.outcome === side) l.W++; else l.L++;
      lines.set(id, l);
    }
  }
  return [...lines.values()].sort((a, b) => b.pts - a.pts || b.W - a.W || a.L - b.L || a.name.localeCompare(b.name));
}

export function CupFinalSummary({ code, state, st, resOf, meId }: { code: string; state: any; st: CupStanding; resOf: Map<string, MatchResult>; meId: string }) {
  const lines = playerRecords(state, resOf);
  const top = lines.filter((l) => l.pts > 0).slice(0, 3);
  const [rev, setRev] = useState(0);
  useEffect(() => { let alive = true; refreshCupRecords().then((ch) => { if (ch && alive) setRev((v) => v + 1); }).catch(() => {}); return () => { alive = false; }; }, [state.finalizedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  void rev;
  const hasHistory = loadCupRecords().some((r: any) => String(r.eventId).toUpperCase() === String(code).toUpperCase() && !r.hidden);
  return (
    <section className="cupfin" aria-label="Cup final summary" data-testid="cup-final">
      <div className="cupfin-h">
        <Trophy size={18} aria-hidden="true" />
        <div><b>{state.finalizedAt ? "Final results" : "Every match is final"}</b>
          {/* [CLEAN8] the result and score are on the board above; this card is the details (top points, History) */}
          <span>{state.finalizedAt ? "Locked by the commissioner" : "Awaiting the commissioner's final lock"}</span></div>
      </div>
      {/* WSF — how matches stopped by the finish were settled, for everyone (it was only in the commissioner's setup) */}
      {state.finalizedAt && state.unfinished && [...resOf.values()].some((r) => r.how === "stopped-halved" || r.how === "stopped-asis") && (
        <p className="cupfin-pol" data-testid="cup-final-policy">{state.unfinished === "asis" ? "Matches still under way at the finish went to the side ahead (all square was halved)." : "Matches still under way at the finish were halved, ½ point each."}</p>
      )}
      {/* [CLEAN8] per-session results are on the session strip, not repeated here */}
      {top.length > 0 && (
        <div className="cupfin-top">
          <span className="cupfin-lbl"><Medal size={13} aria-hidden="true" /> Top points<em className="cupfin-note"> · a pairs result counts for both partners</em></span>
          {top.map((l) => (
            <div key={l.id} className={`cupfin-p ${l.id === meId ? "is-me" : ""}`}>
              <i style={{ background: markColor(state.teams[l.team].color) }} aria-hidden="true" />
              <span className="cupfin-pn">{l.name}{l.id === meId && <em>you</em>}</span>
              <span className="cupfin-pr">{l.W}–{l.L}–{l.H}</span><b>{fp(l.pts)}</b>
            </div>
          ))}
        </div>
      )}
      {hasHistory && <button className="cupfin-hist" onClick={() => { location.hash = "#/history"; }}><HistoryIcon size={15} aria-hidden="true" /> Your matches are in your History<ChevronRight size={16} aria-hidden="true" /></button>}
    </section>
  );
}

export const MATCH_SETTLE_MS = 2000;
const seenKey = (code: string, id: string) => `gs:cup:${code}:matchdone:${id}`;
export function MatchComplete({ code, state, mt, result, meId, hold, onScorecard, onBack }: { code: string; state: any; mt: any; result: MatchResult; meId: string; hold?: boolean; onScorecard: () => void; onBack: () => void }) {
  const iAmIn = mt.sideA.includes(meId) || mt.sideB.includes(meId);
  const ms = matchStatus(result);
  // Only the MOMENT of completion: a match that was already final when this view opened (reviewing an old match,
  // a finalized Cup, another device) never pops a sheet over the card.
  const finalAtOpen = useRef(ms.phase === "final");
  const show0 = iAmIn && ms.phase === "final" && !finalAtOpen.current && (() => { try { return !localStorage.getItem(seenKey(code, mt.id)); } catch { return false; } })();
  const [open, setOpen] = useState(false);
  const [inHist, setInHist] = useState(cupHistoryEnabled());
  const ref = useRef<HTMLDivElement>(null);
  // `hold`: the score editor is open (e.g. "Save & next" on the clinching hole) — wait until it closes.
  // ...and wait until the scores have stopped changing. Each stepper tap commits a score, so on the deciding hole a
  // value passed on the way to the intended one can close the match for a moment: the sheet used to cover the stepper
  // there, showing a margin the next tap changed. It opens once the card has been still for MATCH_SETTLE_MS, on
  // the result as it then stands; a tap in between starts the wait again, or cancels it if the match is open again.
  const scoresKey = JSON.stringify(mt.scores || {});
  useEffect(() => {
    if (!show0 || hold) return;
    const id = setTimeout(() => {
      try { localStorage.setItem(seenKey(code, mt.id), String(Date.now())); } catch { /* */ }
      // The finished match goes into personal History / Stats now (where the server exports Cup matches).
      refreshCupRecords().then(() => setInHist(cupHistoryEnabled())).catch(() => {});
      setOpen(true); setTimeout(() => ref.current?.querySelector<HTMLElement>(".mcomp-primary")?.focus(), 40);
    }, MATCH_SETTLE_MS);
    return () => clearTimeout(id);
  }, [show0, hold, scoresKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // MODAL9 — shared overlay contract (Back closes, Escape for the topmost overlay only, focus returns to the opener).
  useOverlay({ open: open && !hold, onClose: () => setOpen(false), panel: ref, trapFocus: false });
  if (!open || hold) return null;
  const side: "A" | "B" = mt.sideA.includes(meId) ? "A" : "B";
  const view = fromSide(ms, side);
  const byId = rosterIndex(state);
  const opp = namesOf(side === "A" ? mt.sideB : mt.sideA, byId).join(" & ");
  const course = courseForSession(state, mt.sessionId);
  const own = !isTeamBall(mt.format);
  // CUPSTATS2: only holes up to the one that decided the match (scores entered after a close-out don't count).
  const cut = decidingHoleIndex(state, mt, byId, result);
  const upTo = (arr: any[]) => (arr || []).map((v: any, i: number) => (cut == null || i <= cut ? v : null));
  const myScores = upTo(mt.scores?.[meId] || []);
  const myStats: Record<number, any> = Object.fromEntries(Object.entries((mt.stats && mt.stats[meId]) || {}).filter(([i]) => myScores[Number(i)] != null)); // no score: no stats
  const t = own ? holeStats(course.holes, myScores, myStats) : null;
  const myHoles = own ? myScores.filter((v: any) => v != null).length : 0;
  const decidedHoles = cut == null ? result.holesPlayed : result.holeResults.slice(0, cut + 1).filter((x) => x != null).length;
  const close = () => setOpen(false);
  return (
    <div className="modal mcomp-modal" onClick={close} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <div className="sheet mcomp" ref={ref} role="dialog" aria-modal="true" aria-label="Match complete" onClick={(e) => e.stopPropagation()} data-testid="match-complete">
        <button className="mcomp-x" onClick={close} aria-label="Close"><X size={18} /></button>
        <span className="mcomp-eyebrow"><i style={{ background: markColor(state.teams[side].color) }} aria-hidden="true" />{state.teams[side].name} · {formatInfo(mt.format).label}</span>
        <h3 className={`mcomp-h is-${view.tone}`}>{view.text}</h3>
        <p className="mcomp-sub">v {opp} · {decidedHoles} of {result.holesTotal} holes{ms.closedOut ? " — closed out early" : ""}</p>
        {own && t && (t.puttsN > 0 || t.fwAtt > 0 || myHoles > 0) && (
          <div className="mcomp-stats">
            <div><b>{myHoles}</b><span>Holes you scored</span></div>
            <div><b>{t.puttsN ? t.putts : "—"}</b><span>Putts</span></div>
            <div><b>{pctLabel(t.fwHit, t.fwAtt)}</b><span>Fairways</span></div>
          </div>
        )}
        {own && t && missSideLine(t) && <p className="mcomp-fw" data-testid="mcomp-fw-line">{missSideLine(t)}</p>/* STATS-CI */}
        {inHist && <p className="mcomp-note">{own ? "Your own-ball holes go into your personal Stats and History. Match play isn't used for your handicap." : "Team ball — this match is in your History as participation; no individual stats."}</p>}
        <div className="mcomp-acts">
          <button className="primary mcomp-primary" onClick={() => { close(); onBack(); }}><Trophy size={16} aria-hidden="true" /> Back to the Cup</button>
          <button className="ghostbtn" onClick={() => { close(); onScorecard(); }}><ClipboardList size={16} aria-hidden="true" /> Match scorecard</button>
        </div>
      </div>
    </div>
  );
}
