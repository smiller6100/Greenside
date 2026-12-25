// P13 (workstream D) — simulated course activity for the GS2 Test Golf Club.
//
// A PURE function of (when the simulation was started, how many groups, the speed, the current time): no storage, no
// timers, no round objects, no cost while nobody is looking. The Worker adds its result to the TEST CLUB's own board,
// clubhouse display and pace report only (see loadOrgRounds in index.ts): it is never a round, so it cannot reach a
// golfer's history, statistics or handicap estimate, the public field, a real course, or any other club.
//
// Everything it produces is marked: the event is named "Simulated course activity", every group "Simulated group N",
// every golfer "Sim ...", and the entry carries `simulated: true`. It is played on the synthetic test course only.
import { SANDBOX_NAME, SANDBOX_ORG_ID, SANDBOX_ORIGIN, sandboxCard, sandboxMap } from "./sandboxCourse.ts";

export type SimCfg = { on: boolean; startedAt: number; by: string; groups: number; speed: number; stoppedAt?: number; stoppedBy?: string };
export const SIM_CODE = "GS2SIM";                 // a label for the board; no round object is ever created under it
export const SIM_EVENT_NAME = "Simulated course activity";
export const SIM_MAX_GROUPS = 12, SIM_SPEEDS = [1, 10, 60], SIM_MAX_MS = 8 * 3600_000; // stops itself after 8 real hours
const MIN = 60_000, TEE_GAP_MIN = 10;
const FIRST = ["Avery", "Blake", "Casey", "Devon", "Ellis", "Finley", "Gray", "Harper", "Indy", "Jules", "Kit", "Lane", "Morgan", "Noel", "Oakley", "Parker"];

// A small deterministic hash (no randomness, no clock): the same inputs always give the same golfer and score.
const h32 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const DELTAS = [-1, 0, 0, 0, 0, 1, 1, 2];
/** Simulated strokes for one golfer on one hole (par -1 .. par +2). */
export const simStrokes = (group: number, seat: number, hole: number, par: number) => par + DELTAS[h32(`${group}:${seat}:${hole}`) % DELTAS.length];
/** Minutes a simulated group takes on a hole: by par, and every third group is a slow group (so a bottleneck forms). */
export const simHoleMin = (group: number, par: number) => (par === 3 ? 11 : par === 5 ? 17 : 14) * (group % 3 === 0 ? 1.3 : 1);

export function normSim(v: any): SimCfg | null {
  if (!v || typeof v !== "object" || !Number.isFinite(Number(v.startedAt))) return null;
  const groups = Math.max(1, Math.min(SIM_MAX_GROUPS, Math.round(Number(v.groups) || 4)));
  const speed = SIM_SPEEDS.includes(Number(v.speed)) ? Number(v.speed) : 1;
  return { on: v.on === true, startedAt: Number(v.startedAt), by: String(v.by || "").slice(0, 80), groups, speed, ...(Number.isFinite(Number(v.stoppedAt)) ? { stoppedAt: Number(v.stoppedAt) } : {}), ...(v.stoppedBy ? { stoppedBy: String(v.stoppedBy).slice(0, 80) } : {}) };
}
/** Running right now: switched on, and inside its eight-hour limit. */
export const simRunning = (sim: SimCfg | null, now: number) => !!sim && sim.on && now >= sim.startedAt && now - sim.startedAt <= SIM_MAX_MS;

const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function along(line: [number, number][], f: number): [number, number] {
  if (line.length < 2) return line[0];
  const seg = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1])); const total = seg.reduce((a, b) => a + b, 0) || 1;
  let d = Math.max(0, Math.min(1, f)) * total;
  for (let i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) return lerp(line[i], line[i + 1], seg[i] ? Math.min(1, d / seg[i]) : 0); d -= seg[i]; }
  return line[line.length - 1];
}

/** Each simulated group at `now`: holes completed, the hole it is on, and how far along that hole (0..1). */
export function simGroups(sim: SimCfg, now: number): { group: number; teedOff: boolean; thru: number; hole: number; frac: number; done: boolean; holeStartMs: number[]; holeEndMs: number[] }[] {
  const card = sandboxCard().holes; const simMs = Math.max(0, now - sim.startedAt) * sim.speed;
  return Array.from({ length: sim.groups }, (_, i) => {
    const group = i + 1; const t = simMs - i * TEE_GAP_MIN * MIN;
    const holeStartMs: number[] = [], holeEndMs: number[] = []; let acc = i * TEE_GAP_MIN * MIN, thru = 0, hole = 1, frac = 0;
    for (let k = 0; k < card.length; k++) {
      const dur = simHoleMin(group, card[k].par) * MIN; holeStartMs.push(acc); holeEndMs.push(acc + dur);
      if (simMs >= acc + dur) thru = k + 1; else if (simMs >= acc && thru === k) { hole = k + 1; frac = (simMs - acc) / dur; }
      acc += dur;
    }
    const done = thru >= card.length;
    return { group, teedOff: t >= 0, thru, hole: done ? card.length : hole, frac: done ? 1 : frac, done, holeStartMs, holeEndMs };
  });
}

/** The simulated entry for the test club's board, shaped like one of its own outings. Null when nothing is running. */
export function simRound(simIn: SimCfg | null, now: number, courseId?: string | null): any | null {
  const sim = simIn; if (!sim || !simRunning(sim, now)) return null;
  const card = sandboxCard().holes; const map = sandboxMap().holes;
  const players: any[] = [], scores: Record<string, Record<number, number>> = {}, positions: Record<string, any> = {}, progress: Record<string, any> = {}, groupNames: Record<string, string> = {};
  const real = (simMs: number) => Math.round(sim.startedAt + simMs / sim.speed);
  for (const g of simGroups(sim, now)) {
    if (!g.teedOff) continue;
    const gid = String(g.group); groupNames[gid] = `Simulated group ${g.group}`;
    const hrec: Record<string, any> = {};
    for (let k = 0; k < g.thru; k++) hrec[String(card[k].num)] = { s: real(g.holeStartMs[k] + (g.holeEndMs[k] - g.holeStartMs[k]) * 0.9), c: real(g.holeEndMs[k]), gf: real(g.holeStartMs[k]), gl: real(g.holeEndMs[k]) };
    if (!g.done) hrec[String(card[g.hole - 1].num)] = { gf: real(g.holeStartMs[g.hole - 1]), gl: now };
    progress[gid] = { h: hrec, first: real(g.holeStartMs[0]), upd: g.done ? real(g.holeEndMs[card.length - 1]) : now };
    for (let seat = 0; seat < 4; seat++) {
      const id = `sim${g.group}${"abcd"[seat]}`;
      players.push({ id, name: `Sim ${FIRST[(g.group * 4 + seat) % FIRST.length]}`, hcp: 6 + ((g.group * 5 + seat * 7) % 22), group: gid, simulated: true });
      const sc: Record<number, number> = {}; for (let k = 0; k < g.thru; k++) sc[card[k].num] = simStrokes(g.group, seat, card[k].num, card[k].par);
      scores[id] = sc;
    }
    if (!g.done) {
      const line: [number, number][] = (map[g.hole - 1] && map[g.hole - 1].line) || [SANDBOX_ORIGIN];
      const p = along(line, g.frac);
      positions[`sim${g.group}a`] = { lat: Math.round(p[0] * 1e6) / 1e6, lng: Math.round(p[1] * 1e6) / 1e6, hole: card[g.hole - 1].num, acc: 8, ts: now, ageMs: 0, fresh: true, simulated: true };
    }
  }
  if (!players.length) return null;
  const state = { code: SIM_CODE, name: SIM_EVENT_NAME, courseName: SANDBOX_NAME, courseId: courseId || null, lat: SANDBOX_ORIGIN[0], lng: SANDBOX_ORIGIN[1], env: "test", orgId: SANDBOX_ORG_ID, outing: true, simulated: true,
    createdAt: sim.startedAt, teeName: "White", course: card, players, scores, groupNames };
  return { code: SIM_CODE, name: SIM_EVENT_NAME, outing: true, env: "test", simulated: true, startsAt: sim.startedAt, createdAt: sim.startedAt, state, positions, progress, src: "outing", _ref: SIM_CODE, _auth: 2, _ids: [] };
}
