/// <reference types="@cloudflare/workers-types" />
// T6 — tournament additions, BESIDE the T0-T5 engine (no new Durable Object class, plain keys in the tournament
// record). Everything here runs inside the tournament's own GolfRound object, under the same write lock as every
// other organizer action, and its audit rows commit with the record (TourEngine.save).
//
//   four-ball knockout   better-ball PAIRS: "pairTeams" forms the pairs before seeding; each bracket side is a pair
//   golfer concessions   a golfer concedes THEIR OWN match from the phone ("x/concede"); recorded and audited, the
//                        golfer may withdraw it for CONCEDE_UNDO_MS; the committee can override at any time
//   names (privacy)      the organizer's name setting applies to the event page and the round API too:
//                          organizers/staff  full names
//                          entered golfers   full names for themselves and the golfers they play with (their
//                                            group / match / team); everyone else by the setting
//                          code holders      everyone by the setting (no handicap indexes, no penalty reasons)
//   team events          several rounds: teams fixed after round 1, kept together in later pairings, each round
//                        closed with an OFFICIAL team snapshot, the event standings summed over the rounds
import { boardHoles, isPreStart, isOfficial, competitionsOf } from "../src/lib/tournament.ts";
import { teamsFromGroups, computeTeamBoard, teamName, allowanceText, TEAM_LABEL, TEAM_RULE_TEXT, type TeamDef } from "../src/lib/tourTeams.ts";
import { pairTeams, pairName, aggregateTeamRounds, teamRoundGroups, initialsOf, type PairMode } from "../src/lib/tourT6.ts";
import { matchOf, type MatchDecision } from "../src/lib/tourMatch.ts";
import type { Tour, TourEngine, TourEntry } from "./tournament.ts";
import { bracketOf, courseHcpOf, roundCourse } from "./tourMatch.ts";
import { HCP_CALC, calcOf } from "../src/lib/whs.ts"; // WHS8
import { teamBallHole, pairKey } from "../src/lib/teamBall.ts"; // WHS8

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
const X = (t: Tour) => t as Tour & { pairs?: Record<string, string[]> | null; pairMode?: string | null; decisions?: Record<string, MatchDecision>; seats?: Record<string, number>; teamRoster?: TeamDef[] | null; teamSnaps?: Record<string, any>; share?: any; bracket?: any };
export const CONCEDE_UNDO_MS = 10 * 60 * 1000;   // a golfer may withdraw their own concession for ten minutes

// ---------------------------------------------------------------- bracket sides (singles: a golfer; four-ball: a pair)
export function sidesOf(t: Tour): Record<string, string[]> | null { return (t.cfg.match?.kind === "fourball" || t.cfg.match?.kind === "foursomes") ? /* TOUR7: foursomes */ (X(t).pairs || {}) : null; }
export function sidePids(t: Tour, side: string): string[] { const s = sidesOf(t); return s ? (s[side] || []) : [side]; }
export function sideOfPid(t: Tour, id: string): string {
  const s = sidesOf(t); if (!s || s[id]) return id;
  for (const [k, v] of Object.entries(s)) if (v.includes(id)) return k;
  return id;
}
export function sideName(t: Tour, side: string, nm: (pid: string) => string = (p) => t.entries[p]?.name || ""): string {
  const s = sidesOf(t);
  return s && s[side] ? pairName(s[side].map(nm)) : nm(side);
}

// ---------------------------------------------------------------- organizer actions (called from tourMatch.adminT4)
export async function adminT6(_gr: any, eng: TourEngine, t: Tour, b: any, action: string, finish: (t: Tour, extra?: any) => Promise<Response>): Promise<Response | null> {
  const x = X(t); const actor = String(b.actorId);
  if (action === "pairTeams") {
    if (t.cfg.match?.kind !== "fourball" && t.cfg.match?.kind !== "foursomes") return J({ ok: false, error: "not-fourball" }, 409); // TOUR7: foursomes pairs too
    if (!isPreStart(t.status)) return J({ ok: false, error: "already-started" }, 409);
    const field = Object.values(t.entries).filter((e) => !e.wait && e.status === "active");
    const mode: PairMode = (["entry", "balanced", "random", "manual"].includes(b.mode) ? b.mode : "balanced") as PairMode;
    const seed = Number.isInteger(Number(b.seed)) && Number(b.seed) > 0 ? Number(b.seed) : Math.floor(Math.random() * 2 ** 31) + 1;
    const manual: string[][] = Array.isArray(b.pairs) ? b.pairs.slice(0, 64).map((p: any) => (Array.isArray(p) ? p.slice(0, 2).map(String) : [])) : [];
    const { pairs, left } = pairTeams(field.map((e) => ({ pid: e.pid, createdAt: e.createdAt, hcpIndex: e.hcpIndex })), mode, seed, manual);
    if (left.length) return J({ ok: false, error: "pairs-odd", left: t.entries[left[0]]?.name || "" }, 409);
    if (pairs.length < 2) return J({ ok: false, error: "bracket-too-small" }, 409);
    x.pairs = Object.fromEntries(pairs.map((p, i) => [`P${i + 1}`, p]));
    x.pairMode = mode; x.bracket = null; x.decisions = {};
    eng.audit(actor, "pairs-formed", { mode, pairs: pairs.map((p) => p.map((q) => t.entries[q]?.name).join(" / ")), ...(mode === "random" ? { seed } : {}) });
    return finish(t, { pairs: pairs.length });
  }
  if (action === "selfConcede") {
    if (!t.cfg.match) return J({ ok: false, error: "not-match-play" }, 409);
    if (isOfficial(t.status) || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const on = b.on !== false;
    t.cfg = { ...t.cfg, match: { ...t.cfg.match, selfConcede: on } };
    eng.audit(actor, "golfer-concessions", { on });
    return finish(t);
  }
  // WHS8 — the committee resolves a foursomes hole where the partners' cards disagree: the side's ONE score for that
  // hole, bound to the card values it was made for (a later card edit re-opens the hole). Audited with both cards.
  if (action === "resolveTeamBall") {
    if (t.cfg.match?.kind !== "foursomes") return J({ ok: false, error: "not-foursomes" }, 409);
    if (isPreStart(t.status) || isOfficial(t.status) || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const n = Number(b.round) || t.cur; const r = t.rounds[n - 1];
    if (!r || !(r.status === "live" || r.status === "suspended")) return J({ ok: false, error: "round-closed" }, 409);
    const pids = sidePids(t, String(b.side || "")); if (!sidesOf(t)?.[String(b.side || "")] || pids.length !== 2) return J({ ok: false, error: "bad-side" }, 400);
    const hole = Number(b.hole); const v = Number(b.value);
    const nums = roundCourse(t, n)?.holeNums || [];
    if (!nums.includes(hole)) return J({ ok: false, error: "bad-hole" }, 400);
    if (!Number.isInteger(v) || v < 1 || v > 20) return J({ ok: false, error: "bad-score" }, 400);
    const sc = await eng.roundScores(t, r); if (sc == null) return J({ ok: false, error: "round-unreachable", round: n }, 503);
    const h = teamBallHole(pids, sc, hole, null, true);
    if (h.state !== "conflict") return J({ ok: false, error: "no-conflict", state: h.state }, 409);
    const why = String(b.reason || "").trim().slice(0, 200);
    if (!Object.values(h.cards).includes(v) && !why) return J({ ok: false, error: "reason-required" }, 400);
    const all = { ...((x as any).fsRes || {}) }; const rk = String(n), pk = pairKey(pids);
    all[rk] = { ...(all[rk] || {}), [pk]: { ...(all[rk]?.[pk] || {}), [String(hole)]: { v, cards: h.cards, by: actor, at: Date.now(), reason: why || null } } };
    (x as any).fsRes = all;
    eng.audit(actor, "teamball-resolved", { round: n, side: sideName(t, String(b.side)), hole, score: v, cards: pids.map((p) => ({ name: t.entries[p]?.name || "", v: h.cards[p] })), ...(why ? { reason: why } : {}) });
    return finish(t, { resolved: true });
  }
  if ((action === "decideMatch" || action === "clearDecision") && t.cfg.match) {
    const prev = x.decisions?.[String(b.matchId || "")];
    if (prev?.self) eng.audit(actor, "concession-overridden", { match: String(b.matchId), conceded: sideName(t, prev.conceded || ""), action }); // the ruling itself is audited by tourMatch
  }
  // the field changed: pairs must be formed again before seeding (and the bracket is stale)
  if ((action === "addPlayer" || action === "promote" || action === "substitute" || action === "remove") && t.cfg.match?.kind === "fourball" && isPreStart(t.status) && x.pairs && Object.keys(x.pairs).length) {
    // nothing to do here: seedBracket refuses pairs that do not cover the field ("pairs-required")
  }
  return null;
}

// ---------------------------------------------------------------- golfer-side segments (tourShare.handleTourX)
type XH = { locked: (fn: () => Promise<Response>) => Promise<Response>; finish: (t: Tour, extra?: any) => Promise<Response>; resolveMe: (t: Tour) => Promise<TourEntry | null> };
export async function handleT6X(eng: TourEngine, seg: string, b: any, h: XH): Promise<Response | null> {
  if (seg === "concede") {
    return h.locked(async () => {
      const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
      const me = await h.resolveMe(t); if (!me) return J({ ok: false, error: "not-entered" }, 403);
      if (!t.cfg.match) return J({ ok: false, error: "not-match-play" }, 409);
      if (t.cfg.match.selfConcede === false) return J({ ok: false, error: "concede-off" }, 403);
      const r = t.rounds[t.cur - 1];
      if (isPreStart(t.status) || isOfficial(t.status) || t.status === "cancelled" || !(r.status === "live" || r.status === "suspended")) return J({ ok: false, error: "round-closed" }, 409);
      const scores = await eng.allScores(t);
      const br = bracketOf(t, scores); if (!br) return J({ ok: false, error: "bad-match" }, 400);
      const mySide = sideOfPid(t, me.pid);
      const cell = matchOf(br, t.cur, mySide);
      if (!cell || cell.bye || !cell.a || !cell.b) return J({ ok: false, error: "no-match" }, 409);
      // the golfer's own match only — the id in the request must be it (no conceding someone else's match)
      if (b.matchId && String(b.matchId) !== cell.id) return J({ ok: false, error: "not-your-match" }, 403);
      const x = X(t); const cur = x.decisions?.[cell.id] || null;
      const who = me.accountId || "guest";
      if (b.undo === true) {
        if (!cur || !cur.self || cur.self.pid !== me.pid) return J({ ok: false, error: "no-concession" }, 409);
        if (Date.now() > cur.self.undoUntil) return J({ ok: false, error: "undo-window-closed" }, 409);
        const d = { ...(x.decisions || {}) }; delete d[cell.id]; x.decisions = d;
        eng.audit(who, "concession-withdrawn", { match: cell.id, pid: me.pid, name: me.name });
        return h.finish(t, { withdrawn: true });
      }
      if (cur) return J({ ok: false, error: "already-decided", label: cell.label }, 409);
      if (cell.winner) return J({ ok: false, error: "already-decided", label: cell.label }, 409);
      if (b.confirm !== true) return J({ ok: false, error: "confirm-required" }, 400);
      const winner = cell.a === mySide ? cell.b : cell.a;
      const at = Date.now();
      x.decisions = { ...(x.decisions || {}), [cell.id]: { how: "concession", winner, conceded: mySide, holes: null, reason: "Conceded by the golfer", at, by: who, self: { pid: me.pid, undoUntil: at + CONCEDE_UNDO_MS } } };
      eng.audit(who, "golfer-conceded", { match: cell.id, pid: me.pid, name: me.name, conceded: sideName(t, mySide), winner: sideName(t, winner), thru: cell.holesPlayed, undoUntil: at + CONCEDE_UNDO_MS });
      return h.finish(t, { conceded: true, undoUntil: at + CONCEDE_UNDO_MS });
    });
  }
  if (seg === "round-names") {
    // Worker-internal (the public round route asks before serving a tournament round's state).
    const t = await eng.load(); if (!t) return J({ ok: false, error: "not-a-tournament" }, 404);
    const n = Math.max(1, Math.min(t.rounds.length, Number(b.round) || 1));
    if (b.staff === true) return J({ ok: true, full: true, staff: true });
    const mode = shareMode(t);
    const me = await h.resolveMe(t);
    if (mode === "full") return J({ ok: true, full: true, me: me?.pid || null }); // TOUR7: the caller still narrows statistics
    const st: any = await eng.storage.get("state");
    const r = t.rounds[n - 1];
    const gm: Record<string, string | null> = {};
    if (n > 1 && r?.groups) Object.assign(gm, r.groups); else for (const p of st?.players || []) gm[p.id] = p.group != null ? String(p.group) : null;
    const circle = circleOf(t, me?.pid || null, gm, n);
    const names: Record<string, string> = {};
    for (const e of Object.values(t.entries)) names[e.pid] = circle.has(e.pid) ? e.name : maskedName(t, e.pid, mode);
    return J({ ok: true, full: false, names, me: me?.pid || null });   // TOUR7: `me` narrows statistics to the group
  }
  return null;
}

// ---------------------------------------------------------------- names (privacy)
export const shareMode = (t: Tour): "full" | "initials" | "consent" => { const m = X(t).share?.names; return m === "full" || m === "initials" ? m : "consent"; };
export function maskedName(t: Tour, pid: string, mode: "full" | "initials" | "consent"): string {
  const e = t.entries[pid]; if (!e) return "—";
  if (mode === "full" || (mode === "consent" && (e as any).showName)) return e.name;
  return initialsOf(e.name);
}
// The golfers an entrant plays with in round n: their group, their match opponent(s) and partner, their team.
function circleOf(t: Tour, pid: string | null, gm: Record<string, string | null>, n: number): Set<string> {
  const out = new Set<string>(); if (!pid) return out;
  out.add(pid);
  const g = gm[pid]; if (g) for (const [p, gg] of Object.entries(gm)) if (gg === g) out.add(p);
  if (t.cfg.match) for (const p of sidePids(t, sideOfPid(t, pid))) out.add(p);
  if (t.cfg.team && X(t).teamRoster) for (const tm of X(t).teamRoster!) if (tm.pids.includes(pid)) tm.pids.forEach((p) => out.add(p));
  void n; return out;
}
// Apply the policy to an event view (called last, from tourShare.viewShare). Staff views are untouched.
export function redactView(t: Tour, view: any, o: { staff: boolean; groupOf: Record<string, string | null> }) {
  if (o.staff) return;
  // the view shares objects with the stored record (e.g. the official boards): redact a private copy
  const copy = structuredClone(view); for (const k of Object.keys(view)) delete view[k]; Object.assign(view, copy);
  const mode = shareMode(t);
  const mePid: string | null = view.me?.pid || null;
  const circle = circleOf(t, mePid, o.groupOf, t.cur);
  // golfers the viewer plays against in the current bracket round see each other's names too
  if (mePid && view.match?.me?.opp) for (const p of sidePids(t, view.match.me.opp)) circle.add(p);
  view.privacy = { names: mode, you: mePid ? "entrant" : "visitor" };
  // code holders never see handicap indexes or the committee's penalty reasons
  for (const w of view.waitlist || []) delete w.hcpIndex;
  if (mode === "full") return;
  const nm = (pid: string) => (circle.has(pid) ? t.entries[pid]?.name || "" : maskedName(t, pid, mode));
  const walk = (v: any, depth: number) => {
    if (!v || typeof v !== "object" || depth > 8) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    if (typeof v.pid === "string" && typeof v.name === "string" && t.entries[v.pid]) v.name = nm(v.pid);
    if (typeof v.winner === "string" && typeof v.winnerName === "string" && t.entries[v.winner]) v.winnerName = nm(v.winner);
    for (const k of Object.keys(v)) if (k !== "me" && k !== "cfg" && k !== "frozen") walk(v[k], depth + 1);
  };
  walk(view, 0);
  if (view.me && typeof view.me.name === "string") view.me.name = t.entries[mePid!]?.name || view.me.name;
  if (view.match?.names) for (const k of Object.keys(view.match.names)) view.match.names[k] = sideName(t, k, nm);
  if (view.match?.me?.opp) view.match.me.opponent = sideName(t, view.match.me.opp, nm);
  if (view.team) {
    for (const bd of view.team.boards || []) for (const row of bd.rows || []) row.name = teamName((row.pids || []).map(nm));
    for (const tm of view.team.teams || []) tm.name = teamName((tm.pids || []).map(nm));
    for (const rd of view.team.rounds || []) for (const bd of rd.boards || []) for (const row of bd.rows || []) row.name = teamName((row.pids || []).map(nm));
  }
  if (view.subs) for (const s of view.subs) { if (s.out?.pid) s.out.name = nm(s.out.pid); if (s.in?.pid) s.in.name = nm(s.in.pid); }
  // other golfers' penalty reasons stay with the committee (the strokes still show on the board)
  for (const f of view.field || []) if (f.pid !== mePid && Array.isArray(f.penalties)) f.penalties = f.penalties.map((p: any) => ({ ...p, reason: "" }));
}

// ---------------------------------------------------------------- team events over several rounds
function rosterOf(t: Tour, state: any): TeamDef[] {
  const x = X(t);
  if (x.teamRoster && x.teamRoster.length) return x.teamRoster;
  const gm: Record<string, string | null> = {};
  for (const e of Object.values(t.entries)) if (!e.wait && !(e.status === "wd" && isPreStart(t.status))) gm[e.pid] = null;
  for (const p of state?.players || []) if (p.id in gm) gm[p.id] = p.group != null ? String(p.group) : null;
  return teamsFromGroups(gm, x.seats || {}, t.cfg.team!.size);
}
function roundTeamRows(t: Tour, n: number, scores: Record<string, Record<string, number>>, teams: TeamDef[], competition: "gross" | "net") {
  const r = t.rounds[n - 1];
  const holes = boardHoles(roundCourse(t, n)).slice(0, r?.count || undefined);
  const ch: Record<string, number> = {}; for (const tm of teams) for (const p of tm.pids) ch[p] = courseHcpOf(t, n, p);
  const out = (p: string) => !t.entries[p] || t.entries[p].status !== "active";
  return computeTeamBoard({ holes, teams, rule: t.cfg.team!, scores, courseHcp: ch, competition, out, calc: t.frozen ? calcOf((t.frozen as any).calc) : HCP_CALC }); // WHS8: versioned team rounding
}
const counted = (s: string) => s !== "cancelled" && s !== "scheduled";
// The team boards of the event: one per competition; single-round events are that round's board.
export function teamViewT6(t: Tour, view: any, o: { state: any; scores: Record<number, any>; groupOf: Record<string, string | null> }) {
  const x = X(t); const rule = t.cfg.team!;
  const name = (p: string) => t.entries[p]?.name || "";
  const teams = rosterOf(t, o.state);
  const comps = competitionsOf(t.frozen?.format || t.cfg.format);
  const multiR = t.rounds.length > 1;
  const decorate = (row: any) => ({ ...row, name: teamName(row.pids.map(name)), members: row.pids.map((p: string) => ({ pid: p, name: name(p) })) });
  // each round: its official snapshot once closed, otherwise live from its cards
  const off = (t.official as any)?.teams;
  const rounds = t.rounds.map((r) => {
    const os = off && isOfficial(t.status) ? off.rounds?.find((q: any) => q.n === r.n) : null;
    const snap = x.teamSnaps?.[String(r.n)] || (os ? { at: t.official!.at, boards: os.boards } : null);
    if (snap) return { n: r.n, status: r.status, official: true, at: snap.at, boards: snap.boards };
    if (!counted(r.status) && !(r.n === 1 && isPreStart(t.status))) return { n: r.n, status: r.status, official: false, at: null, boards: [] };
    return { n: r.n, status: r.status, official: false, at: null, boards: comps.map((competition) => ({ competition, rows: roundTeamRows(t, r.n, o.scores[r.n] || {}, teams, competition) })) };
  });
  let boards: any[];
  if (off && isOfficial(t.status)) boards = off.boards;
  else if (!multiR) boards = rounds[0].boards;
  else boards = comps.map((competition) => ({ competition, rows: totalRows(t, rounds, competition) }));
  boards = boards.map((bd: any) => ({ competition: bd.competition, rows: bd.rows.map(decorate) }));
  view.team = { rule, label: TEAM_LABEL[rule.kind], ruleText: TEAM_RULE_TEXT[rule.kind], allowanceText: allowanceText(rule), boards,
    teams: teams.map((tm) => ({ id: tm.id, group: tm.group, pids: tm.pids, name: teamName(tm.pids.map(name)) })),
    multi: multiR, fixed: !!(x.teamRoster && x.teamRoster.length),
    rounds: multiR ? rounds.map((r) => ({ ...r, boards: r.boards.map((bd: any) => ({ competition: bd.competition, rows: bd.rows.map(decorate) })) })) : undefined,
    official: off ? { version: t.official!.version, at: t.official!.at } : null };
  const me = view.me?.pid; if (me) view.team.mine = teams.find((tm) => tm.pids.includes(me))?.id || null;
  for (const g of view.groups || []) g.teams = teams.filter((tm) => tm.pids.some((p) => g.players?.some((q: any) => q.pid === p))).map((tm) => ({ id: tm.id, pids: tm.pids }));
}
function totalRows(t: Tour, rounds: { n: number; status: string; boards: any[] }[], competition: "gross" | "net") {
  const agg = aggregateTeamRounds(rounds.map((r) => ({ n: r.n, counted: counted(r.status), rows: (r.boards.find((b: any) => b.competition === competition)?.rows || []) })));
  return agg.map((a) => ({ id: a.id, group: "", pids: a.pids, thru: a.thru, complete: a.complete, gross: a.gross, net: a.net, toPar: a.toPar, hcp: null, strokes: {}, pos: a.pos, posLabel: a.posLabel, out: a.out, conflicts: [], rounds: a.rounds }));
}
const slim = (rows: any[]) => rows.map((r) => ({ ...(r.rounds ? { rounds: r.rounds } : {}), id: r.id, group: r.group, pids: r.pids, thru: r.thru, complete: r.complete, gross: r.gross, net: r.net, toPar: r.toPar, hcp: r.hcp, strokes: r.strokes, pos: r.pos, posLabel: r.posLabel, out: r.out, conflicts: r.conflicts }));
// Hook (tournament.ts completeRound, after the round is settled): the OFFICIAL team result of round n, and the team
// roster fixed for the rest of the event.
export async function teamRoundSnap(eng: TourEngine, t: Tour, n: number, actor: string) {
  if (!t.cfg.team) return;
  const x = X(t); const st: any = await eng.storage.get("state");
  const teams = rosterOf(t, st);
  if (!x.teamRoster || !x.teamRoster.length) x.teamRoster = teams;
  const scores = await eng.allScores(t, st);
  const comps = competitionsOf(t.frozen?.format || t.cfg.format);
  x.teamSnaps = { ...(x.teamSnaps || {}), [String(n)]: { at: Date.now(), by: actor, boards: comps.map((competition) => ({ competition, rows: slim(roundTeamRows(t, n, scores[n] || {}, teams, competition)) })) } };
  eng.audit(actor, "team-round-official", { round: n, teams: teams.length });
}
// Hook (TourEngine.officialize): the team standings join the official record (every version, so a correction after
// the finish re-publishes them from the corrected cards).
export async function teamOfficial(eng: TourEngine, t: Tour, state: any): Promise<any | null> {
  if (!t.cfg.team || !t.official) return null;
  const x = X(t); const teams = rosterOf(t, state);
  if (!x.teamRoster || !x.teamRoster.length) x.teamRoster = teams;
  const scores = await eng.allScores(t, state);
  const comps = competitionsOf(t.frozen?.format || t.cfg.format);
  const rounds = t.rounds.map((r) => ({ n: r.n, status: r.status === "live" || r.status === "suspended" ? "complete" : r.status, boards: comps.map((competition) => ({ competition, rows: roundTeamRows(t, r.n, scores[r.n] || {}, teams, competition) })) }));
  const boards = comps.map((competition) => ({ competition, rows: slim(t.rounds.length > 1 ? totalRows(t, rounds, competition) : rounds[0].boards.find((b: any) => b.competition === competition).rows) }));
  return { boards, rounds: rounds.map((r) => ({ n: r.n, boards: r.boards.map((b: any) => ({ competition: b.competition, rows: slim(b.rows) })) })) };
}
// Hook (tourMatch.matchRoundGroups, called by startRound): later-round pairings for a team event — teams stay
// together, leaders out last, as many teams per group as the group size allows.
export function teamRoundGroupsT6(t: Tour, n: number, scores: Record<number, any>): Record<string, string> | null {
  if (!t.cfg.team || n < 2) return null;
  const teams = X(t).teamRoster; if (!teams || !teams.length) return null;
  const comp = competitionsOf(t.frozen?.format || t.cfg.format)[0];
  const rounds = t.rounds.filter((r) => r.n < n).map((r) => ({ n: r.n, counted: counted(r.status), rows: roundTeamRows(t, r.n, scores[r.n] || {}, teams, comp) }));
  const agg = aggregateTeamRounds(rounds);
  const live = (p: string) => t.entries[p] && t.entries[p].status === "active";
  const order = agg.map((a) => a.pids.filter(live)).filter((ps) => ps.length).reverse();
  const g = teamRoundGroups(order, Math.max(1, Math.floor(t.cfg.groupSize / t.cfg.team.size)));
  return Object.keys(g).length ? g : null;
}

// ---------------------------------------------------------------- series names (privacy)
// A series row's display name for someone who is not staff: the full name if, in the most recent event the golfer
// played, the club showed full names or the golfer consented; initials otherwise.
export function seriesShowFlag(t: Tour, pid: string): boolean {
  const mode = shareMode(t); const e = t.entries[pid];
  return mode === "full" || (mode === "consent" && !!(e as any)?.showName);
}
