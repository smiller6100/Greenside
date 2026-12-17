// WS-CUPSTATS — Ryder Cup matches as personal History / Stats records (pure; no DOM, no storage).
//
// Built SERVER-SIDE by CupEvent's per-golfer export (worker/cupExport.ts) and merged on the client through the
// ordinary record pipeline (lib/history: dedupeRecords / eligibleForIndividualStats / historyForDisplay). The same
// module is imported by both, so the client and the Durable Object can never disagree about what a record holds.
//
// Rules (owner-approved direction):
//   - ONE record per golfer per played match. Identity = history.recordId = `prod:CUP-<cup>-<match>:<rosterId>`.
//     The roster id is the golfer's seat ("acct_<id>" for an account golfer, the guest seat id otherwise), so the
//     same match fetched again, on another device, or by seat credential AND by account resolves to one record.
//   - Singles and four-ball are OWN-BALL: the golfer's own gross and own recorded putts / fairways feed Stats.
//   - Foursomes and scramble are SHARED-BALL: participation only. The record carries NO individual scores or stats
//     (the side's ball is never attributed to one golfer); history.isIndividualEligible fails closed on them anyway.
//   - Only holes actually played and recorded: `course` lists the holes the match recorded a score on (a match
//     won 4&3 with nothing entered on 16-18 has 15 holes); the golfer's scores/stats cover only their own recorded
//     holes. Nothing is invented for unplayed or picked-up holes.
//   - Handicap: EXCLUDED (handicapExcluded: true; history.eligibleForHandicap also refuses source "cup"). Match play
//     with conceded holes/putts and no hole-by-hole "most likely score" capture does not give a postable score in
//     GS2, so Cup matches never produce a handicap differential. They DO count toward performance Stats.
import { matchResultFor, rosterIndex, courseForSession, isTeamBall, namesOf, matchInputs } from "./cupState";
import { matchStatus, fromSide, formatInfo } from "./matchStatus";
import type { RoundRecord } from "./history";

export const CUP_CODE_PREFIX = "CUP-";
export const cupRecordCode = (cupCode: string, matchId: string) => `${CUP_CODE_PREFIX}${String(cupCode).toUpperCase()}-${matchId}`;
export const isCupRecord = (r: any) => !!r && typeof r.code === "string" && r.code.startsWith(CUP_CODE_PREFIX) && r.source === "cup";

const TEAM_MODE: Record<string, string> = { singles: "singles", fourball: "fourball", foursomes: "foursomes", scramble: "scramble" };
const okGross = (v: any) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 20;

export type CupMeta = {
  code: string; name: string; sessionId: string; sessionName: string; matchId: string;
  format: string; formatLabel: string; ownBall: boolean;
  side: "A" | "B"; team: string; teamColor: string; opponentTeam: string;
  partners: string[]; opponents: string[];
  phase: "live" | "final"; result: string; tone: string; points: number; pointsAvailable: number;
  holesPlayed: number; holesTotal: number; closedOut: boolean; cupFinal: boolean; corrected: boolean;
};

// Every played match of `rosterId` in this Cup, as personal records. `rev` is the server's export revision: a later
// export always supersedes an earlier one for the same identity (history.supersedes: authority, then revision).
export function cupRecordsFor(state: any, rosterId: string, rev: number): RoundRecord[] {
  if (!state || !rosterId) return [];
  const byId = rosterIndex(state);
  const me = byId[rosterId];
  if (!me) return [];
  const out: RoundRecord[] = [];
  for (const mt of state.matches || []) {
    const inA = (mt.sideA || []).includes(rosterId), inB = (mt.sideB || []).includes(rosterId);
    if (!inA && !inB) continue;
    const side: "A" | "B" = inA ? "A" : "B";
    const teamBall = isTeamBall(mt.format);
    const snap = courseForSession(state, mt.sessionId);
    const holes: any[] = snap.holes || [];
    const slots: string[] = teamBall ? ["A", "B"] : [...mt.sideA, ...mt.sideB];
    // Holes the MATCH actually recorded (any ball). Unplayed holes after a close-out are simply absent.
    const played: number[] = [];
    holes.forEach((_h, i) => { if (slots.some((s) => okGross(mt.scores?.[s]?.[i]))) played.push(i); });
    if (!played.length) continue; // not started: nothing to put in History
    const r = matchResultFor(state, mt, byId);
    const st = matchStatus(r);
    const view = fromSide(st, side);
    const sess = (state.sessions || []).find((s: any) => s.id === mt.sessionId) || {};
    const cupFinal = !!state.finalizedAt;
    const done = r.final || cupFinal;                         // a match stopped by finalizing the Cup is final as played
    const corrected = (state.audit || []).some((a: any) => a && a.matchId === mt.id);
    const ownBall = !teamBall;
    const course = played.map((i) => ({ num: holes[i].num ?? i + 1, par: holes[i].par, si: holes[i].si ?? null, ...(holes[i].yards != null ? { yards: holes[i].yards } : {}) }));
    const scores: Record<string, Record<string, number>> = {};
    const stats: Record<string, Record<string, any>> = {};
    if (ownBall) {
      const sc: Record<string, number> = {}; const stt: Record<string, any> = {};
      const mine = mt.scores?.[rosterId] || []; const ms = (mt.stats && mt.stats[rosterId]) || {};
      for (const i of played) {
        const g = mine[i]; if (!okGross(g)) continue;         // picked up / not entered: no score, no stats
        const num = holes[i].num ?? i + 1; sc[num] = g;
        const c = ms[i] || ms[String(i)];
        if (c) {
          const cell: any = {};
          if (Number.isInteger(c.putts) && c.putts >= 0 && c.putts <= g) cell.putts = c.putts; // putts can't exceed strokes
          if (c.fir === true || c.fir === false) {
            cell.fir = c.fir; if (c.fir === false && (c.fwMiss === "L" || c.fwMiss === "R")) cell.fwMiss = c.fwMiss;
          }
          if (Object.keys(cell).length) stt[num] = cell;
        }
      }
      scores[rosterId] = sc; if (Object.keys(stt).length) stats[rosterId] = stt;
    }
    const playedAt = Number(sess.startedAt) || Number(state.createdAt) || undefined;
    const { hcpOf } = matchInputs(state, mt, byId);
    const opp = side === "A" ? "B" : "A";
    const meta: CupMeta = {
      code: String(state.code || ""), name: String(state.name || "Ryder Cup"), sessionId: String(mt.sessionId), sessionName: String(sess.name || "Session"), matchId: String(mt.id),
      format: String(mt.format), formatLabel: formatInfo(mt.format).label, ownBall,
      side, team: state.teams?.[side]?.name || side, teamColor: state.teams?.[side]?.color || "#15392a", opponentTeam: state.teams?.[opp]?.name || opp,
      partners: namesOf((side === "A" ? mt.sideA : mt.sideB).filter((id: string) => id !== rosterId), byId, true),
      opponents: namesOf(side === "A" ? mt.sideB : mt.sideA, byId, true),
      phase: done ? "final" : "live", result: done && st.phase !== "final" ? `Stopped · ${view.text}` : view.text, tone: view.tone,
      points: r.final ? (r.points[side] || 0) : 0, pointsAvailable: r.scoring === "nassau" ? 3 : 1,
      holesPlayed: played.length, holesTotal: holes.length, closedOut: st.closedOut, cupFinal, corrected,
    };
    out.push({
      code: cupRecordCode(state.code, mt.id), me: rosterId, source: "cup", env: "prod",
      eventId: String(state.code || "").toUpperCase(), associations: [String(state.code || "").toUpperCase()],
      teamMode: TEAM_MODE[mt.format] || String(mt.format), // fourball/singles own-ball; foursomes/scramble shared
      name: `${meta.name} · ${meta.sessionName}`, courseName: snap.name || "Course", courseId: snap.catalogCourseId ?? null, teeName: snap.teeName ?? null,
      course, scores, stats,
      players: [{ id: rosterId, name: me.name, hcp: hcpOf(rosterId) }], formats: { gross: true }, handicapMode: "gross",
      playedAt, startedAt: playedAt, endedAt: done ? (Number(state.finalizedAt) || playedAt || 0) : 0,
      lifecycle: done ? (corrected ? "corrected" : "finalized") : undefined,
      rev, handicapExcluded: true, cup: meta,
    } as RoundRecord);
  }
  return out;
}
