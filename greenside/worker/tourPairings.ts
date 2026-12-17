/// <reference types="@cloudflare/workers-types" />
// Tournaments T3 (+ T4 views) — server-side administration that sits BESIDE the T0-T2 engine (worker/tournament.ts)
// rather than inside it: pairings and starts (tee times / two tees / shotgun, waves), per-group counted holes for
// shortened split/shotgun rounds, eligibility, waitlist promotion, audited substitutions, per-flight cuts,
// tournament skins and order-of-merit rows. Every handler here runs inside the same GolfRound write lock as the
// rest of the tournament record (it is called from adminAction / view), so serialization with scoring is unchanged.
//
// The rules themselves live in src/lib/tourFormats.ts (pure, shared with the screens).
import { seriesShowFlag } from "./tourT6.ts"; // T6
import {
  boardHoles, flightFor, playingHandicap, applyCut, computeAggregateBoard, isPreStart, isOfficial, playoffTies,
  type BoardHole, type CutRule, type AggBoard,
} from "../src/lib/tournament.ts";
import { seriesShowFlag } from "./tourT6.ts"; // T6
import {
  planStarts, pairingBuckets, drawGroupsFrom, countedHoles, eligibilityProblem, eligibilityText, waveCapacity, computeTourSkins, startSummary,
  type PairingMode,
} from "../src/lib/tourFormats.ts";
import { seriesShowFlag } from "./tourT6.ts"; // T6
import { sha256Hex } from "./registration.ts";
import { seriesShowFlag } from "./tourT6.ts"; // T6
import type { Tour, TourEngine, TourRound, TourEntry } from "./tournament.ts";
import { seriesShowFlag } from "./tourT6.ts"; // T6
import { adminT4, viewT4, applyLocks, seatDraw } from "./tourMatch.ts"; // WS-T5 — manual pairing, match play, teams, sharing
import { calcOf } from "../src/lib/whs.ts"; // TOUR7

const H = { "cache-control": "no-store" } as const;
const J = (d: any, status = 200) => Response.json(d, { status, headers: H });
const cleanReason = (v: any) => String(v || "").trim().slice(0, 200);
const cleanIndex = (v: any): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) && n >= -10 && n <= 54 ? Math.round(n * 10) / 10 : null; };
const isEligible = (e: TourEntry) => !e.wait && e.status === "active" && !(e.cut && e.cut.made === false);

// ---------------------------------------------------------------- starts
const startNum = (label: unknown): number | null => { const m = String(label ?? "").match(/^(\d{1,2})/); return m ? Number(m[1]) : null; };
const roundCourseOf = (t: Tour, r: TourRound) => r.course || (r.n === 1 ? (t.frozen?.course || t.cfg.course) : null);

// The hole NUMBER a golfer's group starts on in round r (null = the first hole / unknown).
export function startHoleOf(t: Tour, r: TourRound, pid: string, groupOf: Record<string, string | null>, state: any): number | null {
  const g = r.n > 1 ? r.groups?.[pid] : groupOf[pid];
  if (!g) return null;
  const label = r.n === 1 ? (state?.groupStarts?.[g] ?? (r as any).starts?.[g]) : (r as any).starts?.[g];
  return startNum(label);
}
// Per-golfer counted holes for a SHORTENED round: the first N holes of each golfer's own play order (a 10th-tee
// group counts 10..). Undefined when the round is not shortened (everyone counts every hole).
export function holesByFor(t: Tour, r: TourRound, groupOf: Record<string, string | null>, state: any): Record<string, BoardHole[]> | undefined {
  if (!r.count) return undefined;
  const all = boardHoles(roundCourseOf(t, r));
  const out: Record<string, BoardHole[]> = {};
  for (const e of Object.values(t.entries)) if (!e.wait) out[e.pid] = countedHoles(all, startHoleOf(t, r, e.pid, groupOf, state), r.count);
  return out;
}
export function countedNumsFor(t: Tour, r: TourRound, pid: string, groupOf: Record<string, string | null> | undefined, state: any, fallback: number[]): number[] {
  if (!r.count || !groupOf) return fallback;
  return countedHoles(boardHoles(roundCourseOf(t, r)), startHoleOf(t, r, pid, groupOf, state), r.count).map((h) => h.num);
}

// Start (tee time + label) for group g of the round-1 draw under the configured plan.
export function groupStart(t: Tour, g: number, groups: number, course = t.cfg.course, first = t.cfg.startsAt) {
  const s = planStarts({ groups: Math.max(g, groups), plan: t.cfg.start, holeNums: course?.holeNums || [], pars: course?.pars, first, interval: t.cfg.teeInterval });
  return s[String(g)];
}
// Re-time every drawn round-1 group (the first tee, interval or start plan changed before the start).
export async function retime(eng: TourEngine, t: Tour) {
  const gs = Object.keys(t.teeTimes).map(Number).filter((n) => n > 0);
  const n = Math.max(0, ...gs);
  if (!n) return;
  const starts = planStarts({ groups: n, plan: t.cfg.start, holeNums: t.cfg.course?.holeNums || [], pars: t.cfg.course?.pars, first: t.cfg.startsAt, interval: t.cfg.teeInterval });
  for (const g of Object.keys(t.teeTimes)) t.teeTimes[g] = starts[g]?.teeTime ?? null;
  (t.rounds[0] as any).starts = Object.fromEntries(Object.keys(t.teeTimes).map((g) => [g, starts[g]?.label || ""]));
  await eng.gr.mutateState((s: any) => { s.groupStarts = { ...(t.rounds[0] as any).starts }; });
}
// Later rounds: tee times + starting holes for the round's groups under the same plan.
export function applyRoundStarts(t: Tour, r: TourRound, groups: number, first: number | null) {
  const c = r.course || t.frozen?.course || t.cfg.course;
  const s = planStarts({ groups, plan: t.cfg.start, holeNums: c?.holeNums || [], pars: c?.pars, first, interval: t.cfg.teeInterval });
  r.teeTimes = {}; (r as any).starts = {};
  for (let g = 1; g <= groups; g++) { r.teeTimes[String(g)] = s[String(g)].teeTime; (r as any).starts[String(g)] = s[String(g)].label; }
}

// ---------------------------------------------------------------- the draw
export async function drawT3(eng: TourEngine, t: Tour, mode: PairingMode, seed: number): Promise<{ ok: true; groups: number } | { ok: false; error: string; max?: number }> {
  const active = Object.values(t.entries).filter((e) => !e.wait && e.status === "active");
  const pe = active.map((e) => { const h = playingHandicap(e.hcpIndex, t.cfg.course, t.cfg.allowance, t.cfg.maxHcp); return { pid: e.pid, createdAt: e.createdAt, playingHcp: h.playingHcp, flight: flightFor(t.cfg.flights, h.playingHcp) }; });
  const buckets = pairingBuckets(pe, mode, seed, t.cfg.flights.map((f) => f.name));
  // WS-T5 — locked groups keep their golfers and numbers; everyone else is drawn into the free numbers.
  const cur0: Record<string, string | null> = {}; for (const p of ((await eng.storage.get<any>("state"))?.players || [])) cur0[p.id] = p.group != null ? String(p.group) : null;
  const assign = applyLocks(t, drawGroupsFrom(buckets, t.cfg.groupSize), cur0);
  seatDraw(t, assign);
  const n = Object.values(assign).reduce((m, g) => Math.max(m, Number(g)), 0);
  const holes = t.cfg.course?.holeNums.length || 18;
  const max = waveCapacity(t.cfg.start, holes) * t.cfg.start.waves;
  if (n > max) return { ok: false, error: "too-many-groups", max };
  const starts = planStarts({ groups: n, plan: t.cfg.start, holeNums: t.cfg.course?.holeNums || [], pars: t.cfg.course?.pars, first: t.cfg.startsAt, interval: t.cfg.teeInterval });
  t.teeTimes = {};
  for (let g = 1; g <= n; g++) t.teeTimes[String(g)] = starts[String(g)].teeTime;
  (t.rounds[0] as any).starts = Object.fromEntries(Object.entries(starts).map(([g, s]) => [g, s.label]));
  await eng.gr.mutateState((state: any) => {
    for (const p of state.players || []) { if (assign[p.id]) p.group = assign[p.id]; else delete p.group; }
    state.groupStarts = { ...(t.rounds[0] as any).starts };
  });
  return { ok: true, groups: n };
}

// ---------------------------------------------------------------- organizer actions (T3)
// Returns a Response when it handled the action, or null to let the T0-T2 handler run (after any audited
// pre-checks, e.g. an eligibility override on a desk entry).
export async function adminT3(gr: any, eng: TourEngine, t: Tour, b: any, action: string, finish: (t: Tour, extra?: any) => Promise<Response>): Promise<Response | null> {
  const actor = String(b.actorId);
  const reason = cleanReason(b.reason);
  const official = isOfficial(t.status);
  const entry = () => t.entries[String(b.pid || "")] || null;
  { const t4 = await adminT4(gr, eng, t, b, action, finish); if (t4) return t4; } // WS-T5

  if (action === "drawGroups") {
    if (!isPreStart(t.status)) return J({ ok: false, error: "already-started" }, 409);
    const mode: PairingMode = (["registration", "handicap", "random", "flight"].includes(b.order) ? b.order : "registration") as PairingMode;
    if (mode === "flight" && !t.cfg.flights.length) return J({ ok: false, error: "no-flights" }, 409);
    const seed = Number.isInteger(Number(b.seed)) && Number(b.seed) > 0 ? Number(b.seed) : (Math.floor(Math.random() * 2 ** 31) + 1);
    const d = await drawT3(eng, t, mode, seed);
    if (!d.ok) return J({ ok: false, error: d.error, max: d.max }, 409);
    eng.audit(actor, "groups-drawn", { groups: d.groups, order: mode, ...(mode === "random" ? { seed } : {}), start: t.cfg.start.type, waves: t.cfg.start.waves });
    return finish(t, { groups: d.groups, ...(mode === "random" ? { seed } : {}) });
  }

  if (action === "addPlayer") {
    // Eligibility at the desk: refused unless the committee overrides it with a recorded reason.
    const prob = eligibilityProblem(t.cfg.eligibility, cleanIndex(b.hcpIndex));
    if (prob && !b.override) return J({ ok: false, error: prob, overridable: true }, 409);
    if (prob) { if (!reason) return J({ ok: false, error: "reason-required" }, 400); eng.audit(actor, "eligibility-override", { name: String(b.name || "").slice(0, 40), problem: prob, reason }); }
    return null;
  }

  if (action === "promote") {
    // Move a waitlisted golfer into the field now (a place is free). Out of turn = an audited override.
    const e = entry(); if (!e || !e.wait) return J({ ok: false, error: "not-waitlisted" }, 409);
    if (official || t.status === "cancelled" || (!isPreStart(t.status) && (t.cur > 1 || t.rounds[0].status === "complete"))) return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const g = eng.store.getGolfer(e.gid); if (!g) return J({ ok: false, error: "no-entry" }, 404);
    // In line and a place is free: an ordinary promotion. Otherwise (field full, or golfers ahead in line) the
    // committee admits them with a recorded reason: the field limit rises by one so nobody already in loses a
    // place, and golfers ahead of them keep their place in line.
    let res = eng.store.promoteRegistration(g.regId, { actor, override: false });
    let raised: number | null = null;
    if (!res.ok && (res.error === "fifo" || res.error === "capacity")) {
      if (!reason) return J({ ok: false, error: res.error === "capacity" ? "full-needs-reason" : "fifo" }, 409);
      if (res.error === "capacity" || (t.cfg.capacity != null && eng.store.countGolfers("registered") + 1 > t.cfg.capacity)) {
        raised = eng.store.countGolfers("registered") + 1;
        if (!eng.store.setConfig({ capacity: raised } as any).ok) return J({ ok: false, error: "full" }, 409);
        t.cfg.capacity = raised;
      }
      res = eng.store.promoteRegistration(g.regId, { actor, override: true });
    }
    if (!res.ok) return J({ ok: false, error: res.error === "capacity" ? "full" : res.error }, 409);
    e.wait = false;
    if (e.accountId) eng.store.claimSlot(e.gid, e.accountId, "invite", false, Date.now());
    if (t.frozen && !t.frozen.players[e.pid]) { const h = playingHandicap(e.hcpIndex, t.frozen.course, t.frozen.allowance, t.frozen.maxHcp, calcOf((t.frozen as any).calc)); t.frozen.players[e.pid] = { hcpIndex: e.hcpIndex, ...h, flight: flightFor(t.frozen.flights, h.playingHcp) }; }
    await eng.addPlayer(t, e);
    if (!isPreStart(t.status)) await eng.placeUngrouped(t);
    eng.audit(actor, "promoted", { pid: e.pid, name: e.name, manual: true, override: res.overridden, ...(raised != null ? { capacity: raised } : {}), ...(reason ? { reason } : {}) });
    return finish(t);
  }

  if (action === "substitute") {
    // Replace a golfer who cannot play with another golfer: same group and tee time, recorded with a reason.
    // Before the start, or in round 1 of a live event while the outgoing golfer has no score.
    const e = entry(); if (!e || e.wait || e.status !== "active") return J({ ok: false, error: "no-entry" }, 404);
    if (!reason) return J({ ok: false, error: "reason-required" }, 400);
    if (official || t.status === "cancelled") return J({ ok: false, error: `tournament-${t.status}` }, 409);
    const state: any = await eng.storage.get("state");
    const live = !isPreStart(t.status);
    if (live && (t.cur !== 1 || !(t.rounds[0].status === "live" || t.rounds[0].status === "suspended"))) return J({ ok: false, error: "sub-closed" }, 409);
    if (live && Object.keys(state?.scores?.[e.pid] || {}).length) return J({ ok: false, error: "has-scores" }, 409);
    const name = String(b.name || "").trim().replace(/\s+/g, " ").slice(0, 40); if (name.length < 2) return J({ ok: false, error: "bad-name" }, 400);
    const idx = cleanIndex(b.hcpIndex);
    const prob = eligibilityProblem(t.cfg.eligibility, idx);
    if (prob && !b.override) return J({ ok: false, error: prob, overridable: true }, 409);
    const group = (state?.players || []).find((p: any) => p.id === e.pid)?.group ?? null;
    // Release the outgoing golfer's slot, then seat the incoming golfer in it (ahead of the waitlist: the slot
    // belongs to the pairing, not the queue — recorded as an override when there was a queue).
    const og = eng.store.getGolfer(e.gid); if (og) eng.store.cancelRegistration(og.regId);
    delete t.entries[e.pid]; if (t.frozen) delete t.frozen.players[e.pid];
    await eng.removePlayer(e.pid);
    const rr = await eng.register(t, { name, hcpIndex: idx, hcpSource: "committee", accountId: null, kind: "staff", opKey: "sub:" + String(b.opId || crypto.randomUUID()).slice(0, 80), actor });
    if (!rr.ok) return J({ ok: false, error: rr.error }, 400);
    const ne = rr.entry;
    if (ne.wait) {
      const g = eng.store.getGolfer(ne.gid);
      if (g) eng.store.promoteRegistration(g.regId, { actor, override: true });
      ne.wait = false; await eng.addPlayer(t, ne);
      if (t.frozen && !t.frozen.players[ne.pid]) { const h = playingHandicap(ne.hcpIndex, t.frozen.course, t.frozen.allowance, t.frozen.maxHcp, calcOf((t.frozen as any).calc)); t.frozen.players[ne.pid] = { hcpIndex: ne.hcpIndex, ...h, flight: flightFor(t.frozen.flights, h.playingHcp) }; }
    }
    ne.createdAt = e.createdAt; // keeps the outgoing golfer's place in entry order
    if (group != null) await eng.gr.mutateState((s: any) => { const p = (s.players || []).find((x: any) => x.id === ne.pid); if (p) p.group = group; });
    const sub = { at: Date.now(), by: actor, out: { pid: e.pid, name: e.name }, in: { pid: ne.pid, name: ne.name }, group, reason, ...(prob ? { override: prob } : {}) };
    (t as any).subs = [...((t as any).subs || []), sub];
    eng.audit(actor, "substituted", { name: e.name, out: e.name, in: ne.name, group, reason, ...(prob ? { override: prob } : {}) });
    return finish(t, { pid: ne.pid });
  }
  return null;
}

// ---------------------------------------------------------------- cut (T2 carry-over: per flight)
export function cutResult(eng: TourEngine, t: Tour, scores: Record<number, any>, upTo: number, cut: CutRule): { made: Set<string>; line: number | null; lines: Record<string, number | null> } {
  const flights = (t.frozen?.flights || t.cfg.flights).map((f) => f.name);
  if (!cut.perFlight || !flights.length) { const r = applyCut(eng.cutBoard(t, scores, upTo, cut.competition), cut); return { ...r, lines: {} }; }
  const made = new Set<string>(); const lines: Record<string, number | null> = {};
  const all = eng.cutBoard(t, scores, upTo, cut.competition);
  for (const f of flights) {
    const ents = eng.aggEntries(t, {}).filter((e) => e.flight === f);
    const fb: AggBoard = computeAggregateBoard({ rounds: eng.aggInput(t, scores, upTo), entries: ents, competition: cut.competition, breakTies: false });
    const r = applyCut(fb, cut); for (const p of r.made) made.add(p); lines[f] = r.line;
  }
  void all;
  const line = Object.values(lines).filter((x): x is number => x != null).reduce((m, x) => Math.max(m, x), -999);
  return { made, line: line > -999 ? line : null, lines };
}

// ---------------------------------------------------------------- view additions
export function viewT3(t: Tour, view: any, o: { state: any; scores: Record<number, any>; groupOf: Record<string, string | null>; staff: boolean; boards: any[] }) {
  const r = t.rounds[t.cur - 1];
  const starts: Record<string, string> = r.n === 1 ? (o.state?.groupStarts || (r as any).starts || {}) : ((r as any).starts || {});
  view.start = { ...t.cfg.start, summary: startSummary(t.cfg.start, t.cfg.groupSize, t.cfg.teeInterval) };
  view.firstHole = (roundCourseOf(t, r)?.holeNums || [])[0] ?? 1;
  for (const g of view.groups || []) if (starts[g.group]) g.start = starts[g.group];
  if (view.me && view.me.group) view.me.start = starts[String(view.me.group)] || null;
  view.eligibilityText = eligibilityText(t.cfg.eligibility);
  // waitlist order (first in line first), so golfers and staff see their place
  const waiting = Object.values(t.entries).filter((e) => e.wait).sort((a, b) => a.createdAt - b.createdAt);
  if (view.me && view.me.wait) view.me.waitPos = waiting.findIndex((e) => e.pid === view.me.pid) + 1;
  if (o.staff) { view.waitlist = waiting.map((e, i) => ({ pid: e.pid, name: e.name, pos: i + 1, hcpIndex: e.hcpIndex })); view.subs = (t as any).subs || []; }
  // playoff ties for every prize position (T2 carry-over: beyond first place)
  if (o.staff) view.playoffCandidates = (o.boards || []).flatMap((b: any) => playoffTies(b.rows, t.cfg.prizePlaces || 1).map((x) => ({ competition: b.competition, flight: b.flight, pos: x.pos, pids: x.pids })));
  // tournament skins (current round)
  if (t.cfg.skins && !isPreStart(t.status)) {
    const course = roundCourseOf(t, r);
    const ents = Object.values(t.entries).filter((e) => isEligible(e) && (r.n === 1 || (r.groups && e.pid in r.groups)));
    const hcp = (e: TourEntry) => (r.n > 1 && r.hcp?.[e.pid] ? r.hcp[e.pid].playingHcp : (t.frozen?.players[e.pid]?.playingHcp ?? 0));
    // A shortened round counts each golfer's own first N holes of play (split/shotgun): only those scores play.
    const hb = holesByFor(t, r, o.groupOf, o.state);
    const raw = o.scores[r.n] || {};
    const sc: Record<string, Record<string, number>> = hb ? Object.fromEntries(Object.entries(raw).map(([p, m]) => [p, Object.fromEntries(Object.entries(m as any).filter(([h]) => (hb[p] || []).some((x) => String(x.num) === h)))])) : raw;
    const res = computeTourSkins({ holes: boardHoles(course), entries: ents.map((e) => ({ pid: e.pid, name: e.name, playingHcp: hcp(e) })), scores: sc as any, competition: t.cfg.skins.competition, closed: r.status === "complete" || isOfficial(t.status) });
    const name = (pid: string) => t.entries[pid]?.name || "";
    view.skins = { competition: t.cfg.skins.competition, round: r.n, settled: res.settled, holes: res.holes.map((h) => ({ ...h, winnerName: h.winner ? name(h.winner) : null })),
      leaders: Object.entries(res.won).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1] || name(a[0]).localeCompare(name(b[0]))).map(([pid, n]) => ({ pid, name: name(pid), skins: n })) };
  }
  // multi-course summary
  view.courses = t.rounds.map((x) => { const c = roundCourseOf(t, x) || (x.n > 1 ? (t.cfg.laterRounds[x.n - 2]?.course || t.cfg.course) : t.cfg.course); return { n: x.n, name: c?.name || "", teeName: c?.teeName || null }; });
  view.series = t.cfg.series || null;
  viewT4(t, view, o); // WS-T5 — locks, bracket, team boards, sharing
}

// ---------------------------------------------------------------- order of merit rows (T4)
// One event's official finishing positions for a series. Account golfers are keyed by an opaque hash of the
// account (so they accumulate across events without exposing the account id); guests and desk entries are keyed
// to this event only (never name-matched).
export async function seriesRowsOf(t: Tour): Promise<any> {
  if (!t.official) return { ok: true, official: false, series: t.cfg.series, name: t.cfg.name, at: t.cfg.startsAt || t.createdAt };
  const comp = (t.frozen?.format || t.cfg.format) === "gross" ? "gross" : "net";
  const boards: any[] = (t.official.agg && t.official.agg.length ? t.official.agg : t.official.boards).filter((b: any) => b.competition === comp);
  let rows: { pid: string; pos: number | null; flight?: string | null; fpos?: number | null }[];
  if (boards.length === 1) rows = boards[0].rows.map((r: any) => ({ pid: r.pid, pos: r.pos, flight: r.flight ?? null, fpos: r.pos }));
  else {
    // flights: field-wide order on score (shared ties) for the overall series; WS-T5 — plus each golfer's position
    // INSIDE their flight (flight standings: series rows of the same flight name accumulate across events)
    const all = boards.flatMap((b) => b.rows).filter((r: any) => r.pos != null).sort((a: any, b: any) => a.toPar - b.toPar);
    rows = boards.flatMap((b) => b.rows).map((r: any) => ({ pid: r.pid, pos: r.pos == null ? null : all.findIndex((x: any) => x.toPar === r.toPar) + 1, flight: r.flight ?? null, fpos: r.pos }));
  }
  const out: { key: string; name: string; pos: number | null; flight: string | null; fpos: number | null }[] = [];
  for (const r of rows) {
    const e = t.entries[r.pid]; if (!e) continue;
    // WS-T5 — a guest who proved the same device series pass is keyed by it (accumulates across events); other
    // guests and desk entries stay keyed to this event only (never name-matched).
    const sk = (e as any).seriesKey as string | undefined;
    const key = e.accountId ? "a:" + (await sha256Hex("series:" + e.accountId)).slice(0, 20) : sk ? "g:" + (await sha256Hex("series-g:" + sk)).slice(0, 20) : "p:" + t.code + ":" + e.pid;
    const inPlay = e.status === "active" && !(e.cut && e.cut.made === false);
    out.push({ key, name: e.name, pos: inPlay ? r.pos : null, flight: r.flight ?? null, fpos: inPlay ? (r.fpos ?? null) : null, show: seriesShowFlag(t, r.pid) /* T6: name shown to non-staff */ });
  }
  return { ok: true, official: true, series: t.cfg.series, name: t.cfg.name, at: t.cfg.startsAt || t.createdAt, rows: out };
}
