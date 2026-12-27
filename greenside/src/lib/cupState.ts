// Ryder Cup board model — pure helpers that read a Cup's broadcast state and answer the questions the
// hub needs: what does each match resolve to (with its frozen inputs), where does the Cup stand
// (confirmed vs projected, points to win / retain), how far along is each session, and what is THIS
// golfer's next action. Consolidates logic that used to live inline in screens/Cup.tsx so the hub,
// the board and the live match view all compute from one place. Unit-tested in
// worker/cup_matchstatus_test.mjs.
import { computeMatch, clinch, entityStrokes, type MatchResult, type Side } from "./cup";
import { matchCalc, cupCourseHcp, hcpWaiting, CUP_CALC } from "./cupWhs"; // CUP9
import { matchStatus, fromSide, formatInfo, type MatchStatus } from "./matchStatus";
import { applyCorrections } from "./courseRecon"; // PAR9
import { hcpUndecided } from "./hcp";

// Demo course (par 72, SI 1–18) so a Cup can be created and tested instantly.
export const DEMO_COURSE = {
  name: "Demo Course", where: "",
  holes: [4, 5, 4, 3, 4, 4, 5, 3, 4, 4, 4, 5, 3, 4, 4, 3, 5, 4].map((par, i) => ({
    num: i + 1, par,
    si: i < 9 ? [7, 3, 11, 1, 15, 5, 17, 13, 9][i] : [8, 4, 12, 2, 16, 6, 18, 14, 10][i - 9],
    yards: par === 3 ? 165 : par === 5 ? 530 : 400,
  })),
};

export const isTeamBall = (f: string) => f === "foursomes" || f === "scramble";

// Resolve the course a session plays on: its own override, else the Cup default, else the legacy
// single course (mirrors the Durable Object's resolution).
export function courseForSession(state: any, sessionId: string): any {
  const sess = (state.sessions || []).find((s: any) => s.id === sessionId);
  const id = sess && sess.courseId ? sess.courseId : state.defaultCourseId;
  const reg = state.courses || {};
  // PAR9 — the immutable snapshot with the commissioner's audited corrections overlaid (original kept in storage).
  if (id && reg[id]) return applyCorrections(reg[id], state.courseCorrections, id);
  return state.course || DEMO_COURSE;
}
// The effective course snapshot id a session resolves to (for the stale-scorecard guard).
export function effCourseId(state: any, sessionId: string): string | null {
  const sess = (state.sessions || []).find((s: any) => s.id === sessionId);
  return (sess && sess.courseId ? sess.courseId : state.defaultCourseId) || null;
}
// A match's effective (frozen-when-played) scoring inputs so finished matches never change if the
// commissioner later edits a handicap or the scoring settings.
export function matchInputs(state: any, mt: any, byId: Record<string, any>) {
  const sess = (state.sessions || []).find((s: any) => s.id === mt.sessionId);
  const method = sess?.lockedMethod ?? state.method;
  const scoring = sess?.lockedScoring ?? state.scoring ?? "match";
  const hcpOf = (id: string) => (mt.lockedHcps && mt.lockedHcps[id] != null ? mt.lockedHcps[id] : (byId[id]?.hcp ?? 0));
  // CUP9 — the version this match computes with, and each golfer's unrounded Course Handicap under it (locked once
  // the match has a score; before that, from the roster and the session's course, so the preview matches the lock).
  const calc = matchCalc(state, mt);
  const snap = calc === CUP_CALC ? courseForSession(state, mt.sessionId) : null;
  const chOf = (id: string): number | undefined => calc !== CUP_CALC ? undefined
    : mt.lockedCh && mt.lockedCh[id] != null ? Number(mt.lockedCh[id]) : cupCourseHcp(byId[id] || { hcp: 0 }, snap);
  return { method, scoring, hcpOf, calc, chOf };
}
// CUP9 — the side input the engine takes (hcp for legacy, plus ch for the exact calculation).
export function sideInputs(state: any, mt: any, byId: Record<string, any>) {
  const { hcpOf, chOf } = matchInputs(state, mt, byId);
  const one = (id: string) => { const ch = chOf(id); return ch === undefined ? { id, hcp: hcpOf(id) } : { id, hcp: hcpOf(id), ch }; };
  return { sideA: (mt.sideA || []).map(one), sideB: (mt.sideB || []).map(one) };
}
// CUP9 — handicap strokes per score entity over the session's holes: the exact allocation computeMatch uses.
export function matchStrokes(state: any, mt: any, byId: Record<string, any> = rosterIndex(state)): Record<string, number[]> {
  const snap = courseForSession(state, mt.sessionId);
  const { method, calc } = matchInputs(state, mt, byId);
  const { sideA, sideB } = sideInputs(state, mt, byId);
  return entityStrokes({ format: mt.format, method: hcpWaiting(state, mt).length ? "gross" : method, sideA, sideB, calc: calc || undefined }, snap.holes.map((h: any) => h.si));
}
// Points a single match can award: Nassau on a full 18 is worth 3 (front/back/total), otherwise 1.
export function matchPointCapacity(state: any, mt: any): number {
  const sess = (state.sessions || []).find((s: any) => s.id === mt.sessionId);
  const scoring = sess?.lockedScoring ?? state.scoring;
  const n = courseForSession(state, mt.sessionId).holes.length;
  return scoring === "nassau" && n > 9 ? 3 : 1;
}
export function rosterIndex(state: any): Record<string, any> {
  return Object.fromEntries((state?.roster || []).map((p: any) => [p.id, p]));
}
export function matchResultFor(state: any, mt: any, byId: Record<string, any> = rosterIndex(state)): MatchResult {
  const snap = courseForSession(state, mt.sessionId);
  const pars: number[] = snap.holes.map((h: any) => h.par);
  const sis: number[] = snap.holes.map((h: any) => h.si);
  const { method, scoring, calc } = matchInputs(state, mt, byId);
  const { sideA, sideB } = sideInputs(state, mt, byId);
  const gross: Record<string, (number | null)[]> = {};
  if (isTeamBall(mt.format)) { gross["A"] = mt.scores?.["A"] || []; gross["B"] = mt.scores?.["B"] || []; }
  else for (const id of [...mt.sideA, ...mt.sideB]) gross[id] = mt.scores?.[id] || [];
  // CUP9 — hole concessions, a match concession, and the committee's recorded decision for matches stopped by the Cup's
  // finalize (only Cups finalized by this build carry `unfinished`; earlier finalized Cups keep "stopped, no points").
  const conc = mt.conc && typeof mt.conc === "object" ? mt.conc : undefined;
  const concededBy = mt.concede && (mt.concede.side === "A" || mt.concede.side === "B") ? mt.concede.side : null;
  const stop = state?.finalizedAt && (state.unfinished === "halve" || state.unfinished === "asis") ? state.unfinished : null;
  const input = { format: mt.format, method, scoring, sideA, sideB, gross, course: { pars, sis }, calc: calc || undefined, conceded: conc, concededBy, stop };
  // Nobody has given a golfer's handicap: the holes played are counted, but who won them is not known. (A side that
  // concedes the match has lost it whatever the strokes.)
  if (hcpWaiting(state, mt).length && !concededBy) {
    const { segments: _s, how: _h, ...r } = computeMatch({ ...input, stop: null }), none = { A: 0, B: 0 }, text = r.holesPlayed ? "Handicap needed" : r.statusShort;
    return { ...r, up: 0, leader: null, decided: false, final: false, dormie: false, label: r.holesPlayed ? text : r.label, statusShort: text, points: { ...none }, projected: { ...none }, holeResults: r.holeResults.map(() => null), waiting: true };
  }
  return computeMatch(input);
}

// ---- Cup standing -------------------------------------------------------------------------------
export interface CupStanding {
  totalPoints: number;
  banked: { A: number; B: number };      // CONFIRMED — finished matches / settled Nassau segments
  projected: { A: number; B: number };   // banked + current leaders of live matches
  remaining: number;                      // points not yet confirmed (live + upcoming)
  toWin: number;                          // strictly more than half
  toRetain: number;                       // half (a tie) — what the holder needs
  holder: Side | null;                    // defending team (retains on a tie), if the commissioner set one
  need: { A: number; B: number };         // points still needed to WIN outright (or retain, for the holder)
  alive: { A: boolean; B: boolean };      // can still reach their target
  clinchedBy: Side | null;                // reached its target (win, or retain for the holder)
  retained: boolean;                      // clinchedBy is the holder via a tie-level total
  complete: boolean;                      // every match final
  winner: Side | "tie" | null;            // known once clinched or complete
  started: boolean;
  liveMatches: number;
}

export function cupStanding(state: any, results?: MatchResult[]): CupStanding {
  const byId = rosterIndex(state);
  const ms = state?.matches || [];
  const rs = results || ms.map((mt: any) => matchResultFor(state, mt, byId));
  const banked = { A: 0, B: 0 }, projected = { A: 0, B: 0 };
  let total = 0, live = 0, anyStarted = false;
  ms.forEach((mt: any, i: number) => {
    const r = rs[i]; total += matchPointCapacity(state, mt);
    banked.A += r.points.A; banked.B += r.points.B;
    // projected = banked for a final match, leader's share for a live one, nothing for an unstarted one
    projected.A += r.final ? r.points.A : r.projected.A;
    projected.B += r.final ? r.points.B : r.projected.B;
    if (r.holesPlayed > 0) anyStarted = true;
    if (r.holesPlayed > 0 && !r.final) live++;
  });
  const { toWin, toRetain } = clinch(total);
  const holder: Side | null = state?.holder === "A" || state?.holder === "B" ? state.holder : null;
  const target = (s: Side) => (holder === s ? toRetain : toWin);
  const remaining = Math.max(0, total - banked.A - banked.B);
  const need = { A: Math.max(0, target("A") - banked.A), B: Math.max(0, target("B") - banked.B) };
  const alive = { A: banked.A + remaining >= target("A"), B: banked.B + remaining >= target("B") };
  // Holder retains at half the points; anyone else needs strictly more than half. The two targets
  // sum to more than the points in play, so at most one side can ever reach its target.
  const clinchedBy: Side | null = total <= 0 ? null : banked.A >= target("A") ? "A" : banked.B >= target("B") ? "B" : null;
  const complete = ms.length > 0 && rs.every((r: MatchResult) => r.final);
  const retained = !!clinchedBy && clinchedBy === holder && banked[clinchedBy] < toWin;
  let winner: CupStanding["winner"] = null;
  if (clinchedBy) winner = clinchedBy;
  else if (complete) winner = banked.A > banked.B ? "A" : banked.B > banked.A ? "B" : holder || "tie";
  return { totalPoints: total, banked, projected, remaining, toWin, toRetain, holder, need, alive, clinchedBy, retained, complete, winner, started: anyStarted, liveMatches: live };
}

// ---- Sessions -----------------------------------------------------------------------------------
export interface SessionSummary {
  id: string; name: string; format: string; formatLabel: string;
  course: any; courseName: string; holes: number;
  matches: number; final: number; live: number;
  phase: "empty" | "upcoming" | "live" | "complete";
  banked: { A: number; B: number }; points: number;
}
export function sessionSummaries(state: any, results?: MatchResult[]): SessionSummary[] {
  const ms = state?.matches || [];
  const byId = rosterIndex(state);
  const rs = results || ms.map((mt: any) => matchResultFor(state, mt, byId));
  const byMatch = new Map<string, MatchResult>(ms.map((mt: any, i: number) => [mt.id, rs[i]]));
  return [...(state?.sessions || [])].sort((a: any, b: any) => (a.order ?? 0) - (b.order ?? 0)).map((s: any) => {
    const sm = ms.filter((m: any) => m.sessionId === s.id);
    const course = courseForSession(state, s.id);
    let final = 0, live = 0, points = 0; const banked = { A: 0, B: 0 };
    for (const m of sm) {
      const r = byMatch.get(m.id)!; points += matchPointCapacity(state, m);
      banked.A += r.points.A; banked.B += r.points.B;
      if (r.final) final++; else if (r.holesPlayed > 0) live++;
    }
    const phase = sm.length === 0 ? "empty" : final === sm.length ? "complete" : (live > 0 || final > 0 || !!s.startedAt) ? "live" : "upcoming";
    return { id: s.id, name: s.name, format: s.format, formatLabel: formatInfo(s.format).label, course, courseName: course.name, holes: course.holes.length, matches: sm.length, final, live, phase, banked, points };
  });
}
/** The session to show first: the live one, else the next upcoming, else the last completed. */
export function currentSessionId(sums: SessionSummary[]): string | null {
  return (sums.find((s) => s.phase === "live") || sums.find((s) => s.phase === "upcoming") || sums.find((s) => s.phase === "empty") || sums[sums.length - 1])?.id || null;
}

// ---- The golfer's next action -------------------------------------------------------------------
export type NextAction =
  | { kind: "resume" | "start"; matchId: string; side: Side; status: MatchStatus; opponents: string[]; partners: string[]; sessionName: string; format: string; headline: string; sub: string }
  | { kind: "awaiting-team" | "awaiting-pairing" | "all-done" | "spectator"; headline: string; sub: string };

const first = (n: string) => String(n || "").trim().split(/\s+/)[0] || "—";
export function namesOf(ids: string[], byId: Record<string, any>, full = false): string[] {
  return ids.map((id) => (full ? byId[id]?.name : first(byId[id]?.name)) || "—");
}

export function nextAction(state: any, meId: string, results?: MatchResult[]): NextAction {
  const byId = rosterIndex(state);
  const me = meId ? byId[meId] : null;
  if (!me) return { kind: "spectator", headline: "Following the Cup", sub: "Live scores update as every group plays." };
  const ms = state.matches || [];
  const rs = results || ms.map((mt: any) => matchResultFor(state, mt, byId));
  const mine = ms.map((mt: any, i: number) => ({ mt, r: rs[i] })).filter(({ mt }: any) => mt.sideA.includes(meId) || mt.sideB.includes(meId));
  const order = new Map<string, number>((state.sessions || []).map((s: any) => [s.id, s.order ?? 0]));
  mine.sort((x: any, y: any) => (order.get(x.mt.sessionId) ?? 0) - (order.get(y.mt.sessionId) ?? 0));
  const pick = mine.find(({ r }: any) => r.holesPlayed > 0 && !r.final) || mine.find(({ r }: any) => !r.final && r.holesPlayed === 0);
  if (!pick) {
    if (!me.team) return { kind: "awaiting-team", headline: `You're in, ${first(me.name)}`, sub: "The commissioner will put you on a team." };
    if (mine.length) return { kind: "all-done", headline: "Your matches are done", sub: "Follow the rest of the Cup live below." };
    return { kind: "awaiting-pairing", headline: "Pairings coming soon", sub: "You'll see your match here the moment the commissioner sets it." };
  }
  const { mt, r } = pick;
  const side: Side = mt.sideA.includes(meId) ? "A" : "B";
  const opp = namesOf(side === "A" ? mt.sideB : mt.sideA, byId);
  const partners = namesOf((side === "A" ? mt.sideA : mt.sideB).filter((id: string) => id !== meId), byId);
  const st = matchStatus(r);
  const sess = (state.sessions || []).find((s: any) => s.id === mt.sessionId);
  const live = r.holesPlayed > 0;
  const view = fromSide(st, side);
  return {
    kind: live ? "resume" : "start", matchId: mt.id, side, status: st, opponents: opp, partners,
    sessionName: sess?.name || "", format: mt.format,
    headline: live ? `Resume your match vs ${opp.join(" & ")}` : `Tee off vs ${opp.join(" & ")}`,
    sub: live ? `${view.text} ${st.phase === "live" ? st.detail : ""}`.trim() : `${sess?.name ? sess.name + " · " : ""}${formatInfo(mt.format).label}${partners.length ? ` with ${partners.join(" & ")}` : ""}`,
  };
}

// ---- Commissioner setup progress -----------------------------------------------------------------
export interface SetupStep { key: string; label: string; done: boolean; status: string }
export function setupSteps(state: any): SetupStep[] {
  const defCourse = state.defaultCourseId && state.courses?.[state.defaultCourseId] ? state.courses[state.defaultCourseId] : state.course;
  const courseDone = !!defCourse && defCourse.name !== "Demo Course";
  const roster = state.roster || [];
  const unassigned = roster.filter((p: any) => !p.team).length;
  const draftMode = state.teamMode === "draft";
  const teamsDone = roster.length >= 2 && unassigned === 0 && (!draftMode || (!!state.captains?.A && !!state.captains?.B));
  const sessions = state.sessions || [];
  const withMatch = sessions.filter((s: any) => (state.matches || []).some((m: any) => m.sessionId === s.id)).length;
  const scheduleDone = sessions.length > 0 && withMatch === sessions.length;
  const sums = sessionSummaries(state);
  const startedAny = sums.some((s) => s.phase === "live" || s.phase === "complete");
  const st = cupStanding(state);
  const noHcps = roster.filter(hcpUndecided).length;
  return [
    { key: "course", label: "Course & tees", done: courseDone, status: courseDone ? `${defCourse.name} · ${defCourse.holes.length} holes` : "Pick the real course" },
    { key: "teams", label: "Players & teams", done: teamsDone, status: roster.length === 0 ? "Invite golfers" : teamsDone ? `${roster.length} ${roster.length === 1 ? "player" : "players"} · ${noHcps ? `${noHcps} no handicap` : "all on teams"}` : `${roster.length} in · ${unassigned} to assign` },
    { key: "schedule", label: "Schedule & pairings", done: scheduleDone, status: sessions.length === 0 ? "Add sessions" : scheduleDone ? `${sessions.length} session${sessions.length === 1 ? "" : "s"} · ${(state.matches || []).length} ${(state.matches || []).length === 1 ? "match" : "matches"}` : `${sessions.length} session${sessions.length === 1 ? "" : "s"} · add pairings` },
    { key: "live", label: "Start & monitor", done: startedAny, status: st.liveMatches ? `${st.liveMatches} match${st.liveMatches === 1 ? "" : "es"} live` : startedAny ? "Underway" : "Start the first session" },
    { key: "finalize", label: "Finalize the Cup", done: !!state.finalizedAt, status: state.finalizedAt ? "Final — results locked" : st.complete ? "All matches final — ready" : "After the last match" },
  ];
}
