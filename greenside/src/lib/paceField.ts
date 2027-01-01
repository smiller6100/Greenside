// F — shared field adapter: one org-board round (state + positions + recorded progression) → per-group pace
// rows. PURE (no React / fetch / clock). Used by the Worker's public TV route (so the public payload is built
// server-side and never needs names, codes or coordinates on the client) and by the staff views, so every
// surface computes the same verdict from the same inputs.
import { livePace } from "./liveNow";
import { computePace, roundPaceInputs, normSource, TV_KEEP_MS, type PaceSettings, type GpsEvidence, type GroupProg, type PaceSource, type Sighting } from "./pace";

// `src` labels where the round comes from; `facility` (set by resolveFacilities) is the physical-course key
// shared by every round played on the same course; `paceOnly` marks a round shared with the club by its host /
// commissioner (everyday, league, Cup): staff see its pace, never its golfers' names, scores or coordinates.
export type FieldRound = { code: string; name?: string; startsAt?: number | null; state?: any; positions?: Record<string, any>; progress?: Record<string, GroupProg> | null; src?: PaceSource; facility?: string; paceOnly?: boolean; createdAt?: number | null; /** when the first score came in, where no hole was timed */ scoredAt?: number | null };
export type FieldRow = { key: string; groupId: string; label: string; thru: number; done: boolean; holes: number; gps: GpsEvidence; members: any[]; eventCode: string; eventName: string; src: PaceSource };

export const groupKey = (code: string, group: string) => `${code}:${group}`;

// Holes scored per player (same rule as computeStandings' `thru`: course holes holding a score) and the
// group's latest GPS report. A team-scored group counts its team card too.
export function fieldGroupRows(rnd: FieldRound): FieldRow[] {
  const st = rnd.state || {};
  const course: any[] = Array.isArray(st.course) ? st.course : [];
  const nums = course.map((h: any, i: number) => Number(h?.num) || i + 1);
  const holes = course.length || 18;
  const scores = st.scores || {};
  const pos = rnd.positions || {};
  const byGroup: Record<string, any[]> = {};
  (Array.isArray(st.players) ? st.players : []).forEach((p: any) => { const g = p.group != null && p.group !== "" ? String(p.group) : "—"; (byGroup[g] ||= []).push(p); });
  return Object.keys(byGroup).sort((a, b) => (Number(a === "\u2014") - Number(b === "\u2014")) || ((Number(a) - Number(b)) || 0) || a.localeCompare(b)).map((g) => {
    const mem = byGroup[g];
    const played = (pid: string) => nums.filter((n) => scores?.[pid]?.[n] != null).length;
    const team = st.teamScores?.[g] ? nums.filter((n) => st.teamScores[g][n] != null).length : 0;
    const thru = Math.max(0, team, ...mem.map((p: any) => played(p.id)));
    let fix: any = null;
    for (const p of mem) { const f = pos[p.id]; if (f && Number.isFinite(Number(f.ts)) && (!fix || Number(f.ts) > Number(fix.ts))) fix = f; }
    return {
      key: groupKey(rnd.code, g), groupId: g, label: g === "—" ? "Group" : (st.groupNames?.[g] ? String(st.groupNames[g]) : `Group ${g}`),
      thru, done: thru >= holes && thru > 0, holes,
      gps: fix ? { hole: Number(fix.hole) || 0, ts: Number(fix.ts), acc: fix.acc ?? null } : null,
      members: mem, eventCode: rnd.code, eventName: rnd.name || st.courseName || rnd.code, src: normSource(rnd.src),
    };
  });
}

// Pace across every round on the board, computed once so groups from two outings on the same facility are
// spaced against each other.
// WS-F — `seen` (optional) holds staff sightings keyed `code:group`; a fresh one positions a group that has no
// usable app hole (provenance "observed").
export function computeField(roundsIn: FieldRound[], settings: PaceSettings, now: number, seen?: Record<string, Sighting | null | undefined> | null) {
  const { rows, ins } = fieldInputs(roundsIn, settings, now, seen);
  return { rows, ...computePace(ins, now, settings) };
}
function fieldInputs(roundsIn: FieldRound[], settings: PaceSettings, now: number, seen?: Record<string, Sighting | null | undefined> | null) {
  const rounds = resolveFacilities(roundsIn);
  const rows: FieldRow[] = [], roundOf = new Map<string, FieldRound>();
  const ins = rounds.flatMap((rnd) => {
    const r = fieldGroupRows(rnd); rows.push(...r); for (const x of r) roundOf.set(x.key, rnd);
    return roundPaceInputs(rnd, r.map((x) => ({ key: x.key, groupId: x.groupId, label: x.label, thru: x.thru, done: x.done, gps: x.gps, seen: seen?.[x.key] ? { hole: Number(seen[x.key]!.hole), at: Number(seen[x.key]!.at), out: seen[x.key]!.out, in: seen[x.key]!.in } : null })), settings, now);
  });
  return { rows, ins, roundOf };
}
/** [P15-LIVE] The field as it is NOW: the groups that are out (lib/liveNow.ts). Every live surface uses this one. */
export function computeLiveField(roundsIn: FieldRound[], settings: PaceSettings, now: number, seen?: Record<string, Sighting | null | undefined> | null) {
  const { rows, ins, roundOf } = fieldInputs(roundsIn, settings, now, seen);
  return { rows, ...livePace(ins, (k) => roundOf.get(k), now, settings, seen) };
}

// ---------------------------------------------------------------- F2: stable facility identity ----
// Rounds on one physical course must be spaced against each other even when their stored coordinates differ
// slightly (geocoded vs device GPS vs a Cup's course snapshot) or one of them has none. Rounds whose
// coordinates are within FACILITY_M of each other, or whose normalized course names match, share one
// facility key (union-find; the key is the smallest member key, so it is stable across polls). A round
// with neither stays on its own (`code:<code>`), never merged by guesswork.
export const FACILITY_M = 800;
const normCourseName = (x: unknown) => String(x || "").toLowerCase().replace(/\b(golf|country|club|course|links|gc|cc|the|and)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const distM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
};
export function resolveFacilities(rounds: FieldRound[]): FieldRound[] {
  const n = rounds.length, par = rounds.map((_, i) => i);
  const find = (i: number): number => (par[i] === i ? i : (par[i] = find(par[i])));
  const coord = rounds.map((r) => { const la = Number(r.state?.lat), ln = Number(r.state?.lng); return Number.isFinite(la) && Number.isFinite(ln) && (la || ln) ? { lat: la, lng: ln } : null; });
  const nm = rounds.map((r) => normCourseName(r.state?.courseName));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const ci = coord[i], cj = coord[j];
    if ((ci && cj && distM(ci, cj) <= FACILITY_M) || (nm[i] && nm[i] === nm[j] && (!ci || !cj || distM(ci, cj) <= 25000))) par[find(i)] = find(j);
  }
  const own = rounds.map((r, i) => coord[i] ? `${coord[i]!.lat.toFixed(4)},${coord[i]!.lng.toFixed(4)}` : nm[i] ? `name:${nm[i]}` : `code:${r.code}`);
  const keyOf: Record<number, string> = {};
  rounds.forEach((_, i) => { const root = find(i); if (keyOf[root] == null || own[i] < keyOf[root]) keyOf[root] = own[i]; });
  // [INTEL8] multi-course facilities: one club with two courses (same coordinates / name) is still two layouts.
  // When rounds on one facility name two different catalog course ids, each course gets its own key so groups on
  // North #1 and South #1 are never spaced against each other or associated as one group. A round without a course id
  // keeps the plain facility key (it cannot be attributed to either course). A single-course facility is unchanged.
  const cidOf = (r: FieldRound) => { const c = r.state?.courseId; return c != null && String(c).trim() ? String(c).trim() : ""; };
  const cids: Record<string, Set<string>> = {};
  rounds.forEach((r, i) => { const c = cidOf(r); if (c) (cids[keyOf[find(i)]] ||= new Set()).add(c); });
  return rounds.map((r, i) => { const k = keyOf[find(i)], c = cidOf(r); return { ...r, facility: r.facility || (c && (cids[k]?.size || 0) > 1 ? `${k}|cid:${c}` : k) }; });
}

// ---------------------------------------------------------------- F2: Ryder Cup adapter ----
// A Cup (CupEvent state + `cprog:<matchId>` stamps keyed by hole POSITION) becomes one FieldRound per session:
// each match is a group, its slots are the members (player ids, or "A"/"B" for team-ball formats). Scores are
// mapped onto the session course's hole numbers so the shared pace / report code reads them unchanged.
// Team-ball matches carry `teamBall` so scoring statistics never use them.
export const CUP_TEAM_BALL = new Set(["foursomes", "scramble"]);
export function cupFieldRounds(cup: any, progress: Record<string, GroupProg> | null | undefined, code: string): FieldRound[] {
  if (!cup || !Array.isArray(cup.matches)) return [];
  const out: FieldRound[] = [];
  for (const sess of Array.isArray(cup.sessions) ? cup.sessions : []) {
    const snap = (cup.courses || {})[sess.courseId || cup.defaultCourseId || ""] || cup.course || null;
    const holes: any[] = Array.isArray(snap?.holes) ? snap.holes : [];
    if (!holes.length) continue;
    const course = holes.map((h: any, i: number) => ({ num: Number(h?.num) || i + 1, par: Number(h?.par) || 4, si: Number(h?.si) || i + 1, ...(h?.nine ? { nine: h.nine } : {}) }));
    const players: any[] = [], scores: Record<string, Record<number, number>> = {}, prog: Record<string, GroupProg> = {}, teamBall: Record<string, boolean> = {}, groupNames: Record<string, string> = {};
    cup.matches.filter((m: any) => m.sessionId === sess.id).forEach((mt: any, mi: number) => {
      const tb = CUP_TEAM_BALL.has(String(mt.format)); teamBall[mt.id] = tb; groupNames[mt.id] = `Match ${mi + 1}`;
      const slots: string[] = tb ? ["A", "B"] : [...(mt.sideA || []), ...(mt.sideB || [])];
      for (const sl of slots) {
        const id = `${mt.id}.${sl}`; players.push({ id, group: mt.id, name: "" });
        const arr: any[] = mt.scores?.[sl] || [];
        arr.forEach((v, i) => { if (v != null && i < course.length) (scores[id] ||= {})[course[i].num] = Number(v); });
      }
      const p = progress?.[mt.id];
      if (p && p.h) { const h: Record<string, any> = {}; for (const [k, v] of Object.entries(p.h)) { const i = Number(k) - 1; if (i >= 0 && i < course.length) h[String(course[i].num)] = v; } prog[mt.id] = { ...p, h }; }
    });
    if (!players.length) continue;
    out.push({ code, name: `${cup.name || "Ryder Cup"} · ${sess.name || "Session"}`, startsAt: null, src: "cup", paceOnly: true,
      state: { course, players, scores, groupNames, courseName: snap?.name || "", lat: snap?.lat ?? undefined, lng: snap?.lng ?? undefined, cupTeamBall: teamBall, courseWhere: snap?.where || "", courseLayout: snap?.layout ?? null, nines: snap?.nines ?? null, ...(snap?.catalogCourseId ? { courseId: String(snap.catalogCourseId) } : {}) }, // [INTEL8] courseId: physical course identity
      positions: {}, progress: prog, createdAt: cup.createdAt ?? null, ...(Number(sess.courseLockedAt) > 0 ? { scoredAt: Number(sess.courseLockedAt) } : {}) }); // (a session's card is locked by its first score)
  }
  return out;
}

// ---------------------------------------------------------------- P15-LIVE: club league adapter ----
// A round started from a week of a league the club runs, as one FieldRound under the LEAGUE's code (which the club's own
// index holds): the round's code never reaches the board. `tag` (a one-way short name of the round) keeps the group keys
// apart; `first` is the number of the round's first group in the week. Pace-only, like the club's Ryder Cup.
export function leagueFieldRound(o: { league: string; name: string; tag: string; first: number; state: any; progress?: Record<string, GroupProg> | null }): { round: FieldRound; groups: number } {
  const gid = (g: string) => (g === "\u2014" ? o.tag : `${o.tag}-${g}`.slice(0, 12));
  const of = (p: any) => (p?.group != null && p.group !== "" ? String(p.group) : "\u2014");
  const players = (o.state?.players || []).map((p: any) => ({ ...p, group: gid(of(p)) }));
  const ids = [...new Set<string>(players.map((p: any) => p.group))];
  const progress: Record<string, GroupProg> = {}; for (const [g, v] of Object.entries(o.progress || {})) progress[gid(g)] = v as GroupProg;
  const groupNames = Object.fromEntries(ids.map((g, i) => [g, `Group ${o.first + i}`]));
  return { groups: ids.length, round: { code: o.league, name: o.name, startsAt: null, createdAt: o.state?.createdAt ?? null, src: "league", paceOnly: true, positions: {}, progress,
    state: { ...o.state, players, teamScores: {}, groupStarts: undefined, groupNames, clubLabels: true } } };
}

// ---------------------------------------------------------------- F2: pace-only view of a shared round ----
// What the staff board may hold for a round shared by its host / commissioner: layout, coordinates of the
// COURSE, groups, and which holes each anonymous member has scored (as 0) — enough for thru / pace, nothing
// that identifies a golfer or reveals a score. Positions (precise coordinates) are never included.
export function paceOnlyState(st: any): any {
  const course = Array.isArray(st?.course) ? st.course.map((h: any, i: number) => ({ num: Number(h?.num) || i + 1, par: Number(h?.par) || 4, ...(h?.nine ? { nine: h.nine } : {}) })) : [];
  const ids: Record<string, string> = {};
  const players = (Array.isArray(st?.players) ? st.players : []).map((p: any, i: number) => { const id = `g${i + 1}`; ids[p.id] = id; return { id, name: `Golfer ${i + 1}`, group: p.group != null && p.group !== "" ? String(p.group) : undefined }; });
  const scores: Record<string, Record<string, number>> = {};
  for (const [pid, row] of Object.entries<any>(st?.scores || {})) { const id = ids[pid]; if (!id || !row) continue; for (const n of Object.keys(row)) if (row[n] != null) (scores[id] ||= {})[n] = 0; }
  const teamScores: Record<string, Record<string, number>> = {};
  for (const [g, row] of Object.entries<any>(st?.teamScores || {})) for (const n of Object.keys(row || {})) if (row[n] != null) (teamScores[g] ||= {})[n] = 0;
  const groupNames = st?.cupTeamBall || st?.clubLabels ? st.groupNames : undefined; // Cup "Match N" and club-league "Group N" labels; golfer-chosen names are dropped
  return { course, players, scores, teamScores, groupNames, courseName: st?.courseName || "", lat: st?.lat, lng: st?.lng, groupStarts: st?.groupStarts || undefined, paceOnly: true };
}

// ---------------------------------------------------------------- F2: tracking-number activity ----
// Latest activity of one group (ms): its newest progression stamp, newest GPS fix, the scheduled start once
// it is within the reservation window, or the round's creation. Fixes without a usable time count as nothing.
export function groupActivity(rnd: FieldRound, groupId: string, now: number): number {
  let a = 0;
  const p: any = rnd.progress?.[groupId];
  if (p) { a = Math.max(a, Number(p.upd) || 0, Number(p.first) || 0); for (const h of Object.values<any>(p.h || {})) a = Math.max(a, Number(h?.s) || 0, Number(h?.c) || 0, Number(h?.gl) || 0); }
  const mem = (rnd.state?.players || []).filter((x: any) => (x.group != null && x.group !== "" ? String(x.group) : "\u2014") === groupId);
  for (const m of mem) { const ts = Number(rnd.positions?.[m.id]?.ts); if (Number.isFinite(ts) && ts > 0) a = Math.max(a, ts); }
  const sa = Number(rnd.startsAt);
  if (Number.isFinite(sa) && sa > 0 && sa - now <= TV_KEEP_MS) a = Math.max(a, Math.min(now, sa));
  const ca = Number(rnd.createdAt ?? rnd.state?.createdAt);
  if (Number.isFinite(ca) && ca > 0) a = Math.max(a, Math.min(now, ca));
  return Math.min(a, now);
}
// Every group on the board with its latest activity, for the tracking registry. Groups idle for longer than
// the reservation window are left out (they are no longer on the board and get no number).
export function tvKeys(rounds: FieldRound[], now: number): { k: string; act: number }[] {
  const out: { k: string; act: number }[] = [];
  for (const r of rounds) {
    const gs = new Set<string>();
    for (const p of r.state?.players || []) gs.add(p.group != null && p.group !== "" ? String(p.group) : "\u2014");
    for (const g of gs) { const act = groupActivity(r, g, now); if (act > 0 && now - act <= TV_KEEP_MS) out.push({ k: groupKey(r.code, g), act }); }
  }
  return out;
}
