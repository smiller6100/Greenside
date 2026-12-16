// P5 — live course intelligence: pace of play, group spacing and bottleneck detection.
//
// PURE module (no React, no fetch, no Date.now() inside the math — `now` is always passed in) so the same
// logic serves the staff Live Course view, the ranger list, the clubhouse pace board and the worker's
// settings validation, and is unit-tested directly (worker/p5_pace_test.mjs). It never scores anything: it
// consumes the hole a group is on (live GPS) or how many holes it has scored (the shared computeStandings
// `thru`), plus the outing's scheduled start. Unknown is never zero — a group with no usable start time
// reports status "unknown", never "on pace".

export type PaceSettings = {
  targetMin18: number;    // expected minutes for 18 holes (par-weighted per hole); 9 holes = half
  behindMin: number;      // minutes behind expected position that count as "behind"; 2x = "well behind"
  stackGroups: number;    // this many groups on one hole = stacking (bottleneck)
  tightGapMin: number;    // gap to the group ahead below this, while that group is behind pace = bottleneck
  teeIntervalMin: number; // minutes between consecutive tee times for non-shotgun starts
};

export const DEFAULT_PACE: PaceSettings = { targetMin18: 255, behindMin: 10, stackGroups: 2, tightGapMin: 10, teeIntervalMin: 10 };

const clampInt = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};

// Shared validation (client form + Organization DO). Out-of-range values clamp; garbage falls back to default.
export function normPaceSettings(x: any): PaceSettings {
  const s = x && typeof x === "object" ? x : {};
  return {
    targetMin18: clampInt(s.targetMin18, 150, 360, DEFAULT_PACE.targetMin18),
    behindMin: clampInt(s.behindMin, 3, 45, DEFAULT_PACE.behindMin),
    stackGroups: clampInt(s.stackGroups, 2, 6, DEFAULT_PACE.stackGroups),
    tightGapMin: clampInt(s.tightGapMin, 0, 30, DEFAULT_PACE.tightGapMin),
    teeIntervalMin: clampInt(s.teeIntervalMin, 0, 20, DEFAULT_PACE.teeIntervalMin),
  };
}

export const fmtDuration = (min: number) => {
  const m = Math.round(min); const h = Math.floor(m / 60);
  return h ? `${h}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`;
};

// Expected minutes per physical hole (index 0 = hole 1), distributed by par so a par 5 gets more time
// than a par 3. Missing pars read as 4. The round target scales with the layout length (9 holes = half).
export function holeMinutes(pars: number[], targetMin18: number): number[] {
  const p = pars.map((x) => (Number.isFinite(x) && x >= 3 && x <= 6 ? x : 4));
  const total = p.reduce((a, b) => a + b, 0) || 1;
  const target = targetMin18 * (p.length / 18);
  return p.map((x) => (target * x) / total);
}

// "10" | "10A" | "1B" → starting hole + wave (A=0, B=1 …). Absent/invalid → null.
export function parseStartHole(label: unknown, holes: number): { hole: number; wave: number } | null {
  const m = String(label ?? "").trim().toUpperCase().match(/^(\d{1,2})([A-D])?$/);
  if (!m) return null;
  const hole = Number(m[1]);
  if (hole < 1 || hole > holes) return null;
  return { hole, wave: m[2] ? m[2].charCodeAt(0) - 65 : 0 };
}

// The order a group plays the holes: start hole → last hole → wrap to 1 (shotgun / split tees).
export function routeFrom(startHole: number, holes: number): number[] {
  const r: number[] = [];
  for (let i = 0; i < holes; i++) r.push(((startHole - 1 + i) % holes) + 1);
  return r;
}

export type PaceGroupIn = {
  key: string;            // unique (eventCode + groupId)
  eventCode: string;
  groupId: string;
  label: string;
  courseKey: string;      // physical course; spacing/bottlenecks are only compared within one course
  pars: number[];         // per physical hole
  thru: number;           // holes scored (shared computeStandings thru)
  gpsHole: number;        // live GPS hole (0 = none)
  done: boolean;
  teeAt: number | null;   // ms; when this group was due to tee off (null = unknown)
  startHole: number;      // 1 for standard starts
};

export type PaceStatus = "ahead" | "onpace" | "behind" | "wellbehind" | "notstarted" | "done" | "unknown";

export type PaceGroupOut = PaceGroupIn & {
  curHole: number;        // physical hole being played (0 = not started)
  progress: number;       // holes completed along the route
  status: PaceStatus;
  deltaMin: number | null;     // + behind / - ahead of expected
  elapsedMin: number | null;
  expectedMin: number | null;  // expected elapsed at the current position
  finishAt: number | null;     // projected finish (ms)
  ahead: { key: string; label: string; holes: number; minutes: number } | null;  // gap to the group ahead
  waitingBehind: number;       // groups queued on/at this group's hole that it is holding up
  isCause: boolean;
};

export type Bottleneck = {
  courseKey: string;
  hole: number;
  groups: string[];       // keys of groups stacked/held at this hole
  causeKey: string | null;
  causeLabel: string | null;
  causeDeltaMin: number | null;
  reason: "stacked" | "tight-gap";
};

const isActive = (g: { status: PaceStatus; curHole: number }) => g.curHole > 0 && g.status !== "done" && g.status !== "notstarted";
const isBehind = (s: PaceStatus) => s === "behind" || s === "wellbehind";

// Tee time for each group of one outing. Shotgun (a starting-hole label) = everyone at the scheduled start
// (later waves one interval apart); otherwise sequential tee times in group order, one interval apart.
export function teeTimes(groupIds: string[], groupStarts: Record<string, string> | undefined, startAt: number | null, holes: number, s: PaceSettings): Record<string, { teeAt: number | null; startHole: number }> {
  const out: Record<string, { teeAt: number | null; startHole: number }> = {};
  const sorted = [...groupIds].sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
  let seq = 0;
  for (const g of sorted) {
    const sh = parseStartHole(groupStarts?.[g], holes);
    if (startAt == null || !Number.isFinite(startAt)) { out[g] = { teeAt: null, startHole: sh?.hole || 1 }; continue; }
    if (sh) out[g] = { teeAt: startAt + sh.wave * s.teeIntervalMin * 60000, startHole: sh.hole };
    else { out[g] = { teeAt: startAt + seq * s.teeIntervalMin * 60000, startHole: 1 }; seq++; }
  }
  return out;
}

export function computePace(groups: PaceGroupIn[], now: number, settings: PaceSettings = DEFAULT_PACE) {
  const s = normPaceSettings(settings);
  const out: PaceGroupOut[] = groups.map((g) => {
    const holes = g.pars.length || 18;
    const route = routeFrom(g.startHole >= 1 && g.startHole <= holes ? g.startHole : 1, holes);
    const mins = holeMinutes(g.pars.length ? g.pars : new Array(18).fill(4), s.targetMin18);
    const cum: number[] = [0];
    route.forEach((h, i) => cum.push(cum[i] + mins[h - 1]));
    const base = { ...g, curHole: 0, progress: 0, deltaMin: null, elapsedMin: null, expectedMin: null, finishAt: null, ahead: null, waitingBehind: 0, isCause: false };
    if (g.done) return { ...base, status: "done" as PaceStatus, progress: holes };
    const gpsIdx = g.gpsHole > 0 ? route.indexOf(g.gpsHole) : -1;
    const started = gpsIdx >= 0 || g.thru > 0;
    if (!started) return { ...base, status: "notstarted" as PaceStatus };
    const progress = gpsIdx >= 0 ? gpsIdx : Math.min(holes - 1, g.thru);
    const curHole = route[progress];
    if (g.teeAt == null) return { ...base, curHole, progress, status: "unknown" as PaceStatus };
    const elapsedMin = (now - g.teeAt) / 60000;
    // An implausible elapsed time (e.g. a start time far in the past) is unknown, never "3000 min behind".
    if (elapsedMin < -5 || elapsedMin > cum[holes] * 2.5 + 60) return { ...base, curHole, progress, status: "unknown" as PaceStatus };
    const expectedMin = cum[progress] + mins[curHole - 1] / 2;
    const deltaMin = elapsedMin - expectedMin;
    const status: PaceStatus = deltaMin >= 2 * s.behindMin ? "wellbehind" : deltaMin >= s.behindMin ? "behind" : deltaMin <= -s.behindMin ? "ahead" : "onpace";
    const finishAt = now + Math.max(0, cum[holes] - expectedMin) * 60000;
    return { ...base, curHole, progress, status, deltaMin, elapsedMin, expectedMin, finishAt };
  });

  // ---- spacing: the nearest group ahead on this group's remaining route (same physical course) ----
  const active = out.filter(isActive);
  for (const b of active) {
    const holes = b.pars.length || 18;
    const route = routeFrom(b.startHole >= 1 && b.startHole <= holes ? b.startHole : 1, holes);
    const mins = holeMinutes(b.pars.length ? b.pars : new Array(18).fill(4), s.targetMin18);
    const cum: number[] = [0]; route.forEach((h, i) => cum.push(cum[i] + mins[h - 1]));
    const bi = route.indexOf(b.curHole);
    let best: { g: PaceGroupOut; d: number } | null = null;
    for (const a of active) {
      if (a === b || a.courseKey !== b.courseKey) continue;
      const ai = route.indexOf(a.curHole);
      if (ai < 0) continue;
      const d = ai - bi;
      if (d < 0) continue;
      // Same hole: the earlier tee time is the group in front (ties fall back to key order).
      if (d === 0 && !((a.teeAt ?? Infinity) < (b.teeAt ?? Infinity) || ((a.teeAt ?? 0) === (b.teeAt ?? 0) && a.key < b.key))) continue;
      if (!best || d < best.d || (d === best.d && (a.teeAt ?? 0) > (best.g.teeAt ?? 0))) best = { g: a, d };
    }
    if (best) {
      const minutes = best.d === 0 ? 0 : (cum[bi + best.d] + mins[best.g.curHole - 1] / 2) - (cum[bi] + mins[b.curHole - 1] / 2);
      b.ahead = { key: best.g.key, label: best.g.label, holes: best.d, minutes: Math.max(0, minutes) };
    }
  }

  // ---- bottlenecks: stacking on one hole, or a tight gap behind a group that is off pace ----
  const byHole = new Map<string, PaceGroupOut[]>();
  for (const g of active) { const k = g.courseKey + "|" + g.curHole; (byHole.get(k) || byHole.set(k, []).get(k)!).push(g); }
  const bnMap = new Map<string, Bottleneck>();
  const byKey = new Map(out.map((g) => [g.key, g]));
  for (const [k, gs] of byHole) {
    if (gs.length >= s.stackGroups) bnMap.set(k, { courseKey: gs[0].courseKey, hole: gs[0].curHole, groups: gs.map((g) => g.key), causeKey: null, causeLabel: null, causeDeltaMin: null, reason: "stacked" });
  }
  for (const b of active) {
    if (!b.ahead || b.ahead.holes === 0) continue;
    const a = byKey.get(b.ahead.key)!;
    if (b.ahead.minutes < s.tightGapMin && isBehind(a.status)) {
      const k = a.courseKey + "|" + a.curHole;
      const bn = bnMap.get(k) || { courseKey: a.courseKey, hole: a.curHole, groups: [a.key], causeKey: null, causeLabel: null, causeDeltaMin: null, reason: "tight-gap" as const };
      if (!bn.groups.includes(b.key)) bn.groups.push(b.key);
      bnMap.set(k, bn);
    }
  }
  const bottlenecks: Bottleneck[] = [];
  for (const bn of bnMap.values()) {
    // Cause: the most-behind (behind-pace) group on the hole, or the group directly in front of the
    // stack when it is within a hole and further behind. No behind-pace candidate → congestion, no cause.
    const onHole = bn.groups.map((k) => byKey.get(k)!).filter((g) => g.curHole === bn.hole);
    const cands = [...onHole];
    const front = onHole.slice().sort((x, y) => (x.teeAt ?? 0) - (y.teeAt ?? 0))[0];
    if (front?.ahead && front.ahead.holes <= 1) { const a = byKey.get(front.ahead.key); if (a) cands.push(a); }
    const cause = cands.filter((g) => isBehind(g.status)).sort((x, y) => (y.deltaMin ?? 0) - (x.deltaMin ?? 0))[0] || null;
    if (cause) {
      bn.causeKey = cause.key; bn.causeLabel = cause.label; bn.causeDeltaMin = cause.deltaMin;
      cause.isCause = true;
      cause.waitingBehind = Math.max(cause.waitingBehind, bn.groups.filter((k) => k !== cause.key).length);
    }
    bottlenecks.push(bn);
  }
  bottlenecks.sort((x, y) => (y.groups.length - x.groups.length) || ((y.causeDeltaMin ?? 0) - (x.causeDeltaMin ?? 0)));
  return { groups: out, bottlenecks };
}

export type RangerMark = { at: number; by: string };
export const RANGER_RECENT_MS = 30 * 60000;

// Ranger "Needs attention": groups behind pace or causing a backup. Groups not yet contacted (in the last
// 30 min) come first; within that, bottleneck causes first, then the furthest behind.
export function needsAttention(groups: PaceGroupOut[], ranger: Record<string, RangerMark>, now: number) {
  const rows = groups.filter((g) => isActive(g) && (g.isCause || isBehind(g.status))).map((g) => {
    const mark = ranger[`${g.eventCode}:${g.groupId}`] || null;
    const recent = !!mark && now - mark.at < RANGER_RECENT_MS && mark.at >= (g.teeAt ?? 0);
    return { g, mark, recent };
  });
  rows.sort((x, y) => (Number(x.recent) - Number(y.recent)) || (Number(y.g.isCause) - Number(x.g.isCause)) || ((y.g.deltaMin ?? 0) - (x.g.deltaMin ?? 0)));
  return rows;
}

export const paceLabel = (g: Pick<PaceGroupOut, "status" | "deltaMin">) => {
  const d = g.deltaMin == null ? 0 : Math.round(Math.abs(g.deltaMin));
  switch (g.status) {
    case "wellbehind": case "behind": return `${d} min behind`;
    case "ahead": return `${d} min ahead`;
    case "onpace": return "On pace";
    case "done": return "Finished";
    case "notstarted": return "Not started";
    default: return "Pace unknown";
  }
};

// Adapter used by every live view (Live Course, ranger list, clubhouse boards): turns one org-board round
// (state + scheduled start) plus its per-group progress into pace inputs. Physical course = the round's
// rounded coordinates, so groups from two events on the same course are spaced against each other.
export function roundPaceInputs(
  rnd: { code: string; startsAt?: number | null; state?: any },
  groups: { key: string; groupId: string; label: string; thru: number; gpsHole: number; done: boolean }[],
  settings: PaceSettings,
): PaceGroupIn[] {
  const st = rnd.state || {};
  const pars: number[] = Array.isArray(st.course) ? st.course.map((h: any) => Number(h?.par)) : [];
  const holes = pars.length || 18;
  const start = rnd.startsAt != null && Number.isFinite(Number(rnd.startsAt)) ? Number(rnd.startsAt) : null;
  const tees = teeTimes(groups.map((g) => g.groupId), st.groupStarts, start, holes, settings);
  const courseKey = Number.isFinite(st.lat) && Number.isFinite(st.lng) ? `${Number(st.lat).toFixed(4)},${Number(st.lng).toFixed(4)}` : `code:${rnd.code}`;
  return groups.map((g) => ({ ...g, eventCode: rnd.code, courseKey, pars, teeAt: tees[g.groupId]?.teeAt ?? null, startHole: tees[g.groupId]?.startHole || 1 }));
}

// Clubhouse TV privacy (owner decision 2026-12-16): the public board shows no names and no group
// numbers. Each group gets an anonymous three-digit tracking number (101–998) derived from a hash of
// its event code + group id, so it is stable across refreshes and devices but reveals nothing about
// who is in the group or which tee slot it holds. Staff views show the same number next to the real
// group so the two can be matched. Collisions are resolved by probing in sorted key order, so every
// device computes the same numbers for the same set of groups.
export function trackingNumbers(keys: string[]): Map<string, number> {
  const out = new Map<string, number>();
  const used = new Set<number>();
  const span = 898; // 101..998
  for (const k of [...new Set(keys)].sort()) {
    let h = 0x811c9dc5;
    for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    let n = 101 + (h % span);
    for (let t = 0; used.has(n) && t < span; t++) n = 101 + ((n - 101 + 1) % span);
    used.add(n); out.set(k, n);
  }
  return out;
}
