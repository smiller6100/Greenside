// P13 (workstream D) — simulated course activity for the GS2 Test Golf Club.
//
// A PURE function of (when the simulation was started, how many groups, the speed, the current time): no storage, no
// timers, no round objects, no cost while nobody is looking. The Worker adds its result to the TEST CLUB's own board,
// clubhouse display and pace report only (see loadOrgRounds in index.ts): it is never a round, so it cannot reach a
// golfer's history, statistics or handicap estimate, the public field, a real course, or any other club.
//
// Everything it produces is marked: every event name says "Simulated", every golfer is "Sim ...", and every entry carries
// `simulated: true`. It is played on the synthetic test course only.
//
// [P15-LIVE] One simulated afternoon, seen by every view. The groups come from every format a club has out at once
// (everyday groups, an outing, a league week, a tournament, a Ryder Cup), already spread over the course at the start.
// Each third group plays slowly and the groups behind it wait, so alerts and queues are real consequences. Its clock runs
// at the chosen speed and is laid back from NOW: a hole finished ten simulated minutes ago is stamped ten minutes ago, so
// elapsed time and pace read the same at every speed. When the last group has finished the simulation is over by itself.
import type { PaceSource } from "../src/lib/pace.ts";
import { SANDBOX_NAME, SANDBOX_ORG_ID, SANDBOX_ORIGIN, sandboxCard, sandboxMap } from "./sandboxCourse.ts";

export { sandboxCard }; // the test course card (exact expected values in the test)
export type SimCfg = { on: boolean; startedAt: number; by: string; groups: number; speed: number; stoppedAt?: number; stoppedBy?: string };
export const SIM_CODE = "GS2SIM";                 // a label for the board; no round object is ever created under it
export const isSimCode = (c: unknown) => String(c || "").toUpperCase().startsWith(SIM_CODE);
export const SIM_MAX_GROUPS = 12, SIM_SPEEDS = [1, 10, 60], SIM_MAX_MS = 8 * 3600_000; // stops itself after 8 real hours
const MIN = 60_000, TEE_GAP_MIN = 10, CLEAR = 0.55; // the group behind may play a hole once the one ahead is this far along it
/** The course is already busy when the simulation starts: simulated minutes played before it. */
export const simLeadMin = (groups: number) => Math.max(90, (groups - 1) * TEE_GAP_MIN + 25);
/** The format of each group in tee order. Groups of one outing / tournament follow each other, as on a tee sheet. */
export const SIM_FORMATS: PaceSource[] = ["everyday", "outing", "outing", "league", "everyday", "tournament", "tournament", "cup", "everyday", "league", "cup", "everyday"];
const ENTRY: Record<string, { code: string; name: string }> = {
  outing: { code: SIM_CODE, name: "Simulated outing" }, tournament: { code: SIM_CODE + "T", name: "Simulated tournament" },
  league: { code: SIM_CODE + "L", name: "Simulated league week" }, cup: { code: SIM_CODE + "C", name: "Simulated Ryder Cup" },
};
const NO_GPS = new Set([6]); // one event group shares no location, so its place is an estimate, as with real golfers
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
/** Running right now: switched on, inside its eight-hour limit, and a group still playing. */
export const simRunning = (sim: SimCfg | null, now: number) => !!sim && sim.on && now >= sim.startedAt && now - sim.startedAt <= SIM_MAX_MS && simGroups(sim, now).some((g) => !g.done);

const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
function along(line: [number, number][], f: number): [number, number] {
  if (line.length < 2) return line[0];
  const seg = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1])); const total = seg.reduce((a, b) => a + b, 0) || 1;
  let d = Math.max(0, Math.min(1, f)) * total;
  for (let i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) return lerp(line[i], line[i + 1], seg[i] ? Math.min(1, d / seg[i]) : 0); d -= seg[i]; }
  return line[line.length - 1];
}

/** The simulated time at `now`, in ms since the first group teed off. */
const simClock = (sim: SimCfg, now: number) => simLeadMin(sim.groups) * MIN + Math.max(0, now - sim.startedAt) * sim.speed;
/** Each simulated group at `now`: holes completed, the hole it is on, and how far along that hole (0..1). */
export function simGroups(sim: SimCfg, now: number): { group: number; src: PaceSource; teeMs: number; thru: number; hole: number; frac: number; done: boolean; holeStartMs: number[]; holeEndMs: number[] }[] {
  const card = sandboxCard().holes; const simMs = simClock(sim, now);
  let clearAt: number[] = []; // per hole: when the group ahead is far enough along it
  return Array.from({ length: sim.groups }, (_, i) => {
    const group = i + 1, teeMs = i * TEE_GAP_MIN * MIN;
    const holeStartMs: number[] = [], holeEndMs: number[] = [], clear: number[] = []; let acc = teeMs, thru = 0;
    for (let k = 0; k < card.length; k++) {
      const dur = simHoleMin(group, card[k].par) * MIN, from = Math.max(acc, clearAt[k] || 0);
      holeStartMs.push(from); holeEndMs.push(from + dur); clear.push(from + dur * CLEAR); acc = from + dur;
      if (simMs >= acc) thru = k + 1;
    }
    clearAt = clear;
    const done = thru >= card.length, on = Math.min(thru, card.length - 1);
    const frac = done ? 1 : Math.max(0, Math.min(1, (simMs - holeStartMs[on]) / (holeEndMs[on] - holeStartMs[on])));
    return { group, src: SIM_FORMATS[i % SIM_FORMATS.length], teeMs, thru, hole: on + 1, frac, done, holeStartMs, holeEndMs };
  });
}

/** The simulated entries for the test club's board, shaped like its own events, its own league week and Ryder Cup, and
 *  everyday groups shared with it. Shared formats are pace-only, exactly like real ones. Empty when nothing is running. */
export function simRounds(sim: SimCfg | null, now: number): any[] {
  if (!sim || !simRunning(sim, now)) return [];
  const card = sandboxCard().holes, map = sandboxMap().holes, simNow = simClock(sim, now);
  const at = (simMs: number) => Math.round(now - (simNow - simMs)); // simulated time laid back from now
  const out = new Map<string, any>();
  for (const g of simGroups(sim, now)) {
    if (simNow < g.teeMs) continue;
    const paceOnly = g.src !== "outing" && g.src !== "tournament";
    const E = g.src === "everyday" ? { code: `${SIM_CODE}E${g.group}`, name: "Simulated everyday group" } : ENTRY[g.src];
    let r = out.get(E.code);
    if (!r) {
      const state = { code: E.code, name: E.name, courseName: SANDBOX_NAME, courseId: null, lat: SANDBOX_ORIGIN[0], lng: SANDBOX_ORIGIN[1], env: "test", orgId: SANDBOX_ORG_ID, outing: !paceOnly, simulated: true, formats: { net: true },
        createdAt: at(g.teeMs), teeName: "White", course: card, players: [] as any[], scores: {} as any, groupNames: {} as any, ...(g.src === "tournament" ? { tournament: true, tourStatus: "in_progress", tourRoundStatus: "live" } : {}), ...(g.src === "cup" ? { cupTeamBall: {} } : g.src === "league" ? { clubLabels: true } : {}) };
      r = { code: E.code, name: E.name, outing: !paceOnly, env: "test", simulated: true, startsAt: paceOnly ? null : at(g.teeMs), createdAt: at(g.teeMs), state, positions: {}, progress: {}, src: g.src, ...(paceOnly ? { paceOnly: true, _club: true } : {}), _ref: E.code, _ev: E.code, _auth: 2, _ids: {}, _n: 0 };
      out.set(E.code, r);
    }
    r._n++;
    const gid = g.src === "everyday" ? "\u2014" : String(g.group);
    if (g.src !== "everyday") r.state.groupNames[gid] = `${g.src === "cup" ? "Match" : "Group"} ${r._n}`;
    const hrec: Record<string, any> = {};
    const gps = !paceOnly && !NO_GPS.has(g.group);
    for (let k = 0; k < g.thru; k++) hrec[String(card[k].num)] = { s: at(g.holeStartMs[k] + (g.holeEndMs[k] - g.holeStartMs[k]) * 0.9), c: at(g.holeEndMs[k]), ...(gps ? { gf: at(g.holeStartMs[k]), gl: at(g.holeEndMs[k]) } : {}) };
    if (!g.done && gps && simNow >= g.holeStartMs[g.hole - 1]) hrec[String(card[g.hole - 1].num)] = { gf: at(g.holeStartMs[g.hole - 1]), gl: now };
    r.progress[gid] = { h: hrec, first: at(g.holeStartMs[0]), upd: g.thru ? at(g.holeEndMs[g.thru - 1]) : at(g.teeMs) };
    for (let seat = 0; seat < 4; seat++) {
      const id = `sim${g.group}${"abcd"[seat]}`;
      r.state.players.push({ id, name: `Sim ${FIRST[(g.group * 4 + seat) % FIRST.length]}`, hcp: 6 + ((g.group * 5 + seat * 7) % 22), ...(gid === "\u2014" ? {} : { group: gid }), simulated: true });
      const sc: Record<number, number> = {}; for (let k = 0; k < g.thru; k++) sc[card[k].num] = simStrokes(g.group, seat, card[k].num, card[k].par);
      r.state.scores[id] = sc;
    }
    if (!g.done && gps) {
      const line: [number, number][] = (map[g.hole - 1] && map[g.hole - 1].line) || [SANDBOX_ORIGIN];
      const p = along(line, g.frac);
      r.positions[`sim${g.group}a`] = { lat: Math.round(p[0] * 1e6) / 1e6, lng: Math.round(p[1] * 1e6) / 1e6, hole: card[g.hole - 1].num, acc: 8, ts: now, ageMs: 0, fresh: true, simulated: true };
    }
  }
  return [...out.values()].map(({ _n, ...r }) => r);
}
