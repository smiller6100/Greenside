// F-E — historical pace reporting. PURE: built from the same inputs as the live board (round state,
// scheduled start, server-recorded progression) plus the org's ranger audit trail, so outings today and
// leagues / tournaments later feed it the same way (any source that yields a FieldRound works).
//
// Honesty rules: a number is reported only when it was measured. Batch-entered holes, holes without a
// completion stamp and groups without a known start are excluded and counted in the coverage block, which
// carries an overall confidence level the UI must show next to every figure.
import { geoOf, groupTimeline, normPaceSettings, roundPaceInputs, facilityKey, layoutOf, normSource, PACE_SOURCES, SOURCE_LABEL, type PaceSettings, type Timeline, type PaceSource, type Prov } from "./pace";
import { fieldGroupRows, resolveFacilities, type FieldRound } from "./paceField";

export type RangerAuditRow = { code: string; group: string; action: string; at: number; by?: string; hole?: number };

// WS-F — every report section carries its sample count and a confidence level from it. One vocabulary
// (shared with the coverage banner): good / partial / low / none. Thresholds are per section because a
// median of 3 round times and a median of 3 hole gaps do not deserve the same trust.
export type Conf = "good" | "partial" | "low" | "none";
export const confOf = (n: number, partialAt: number, goodAt: number): Conf => n <= 0 ? "none" : n >= goodAt ? "good" : n >= partialAt ? "partial" : "low";
export const CONF_RULES = {
  hole: [3, 8], rounds: [5, 15], wait: [5, 15], spacing: [10, 40], bottleneck: [3, 8], ranger: [3, 8], scoringHole: [5, 20],
} as const;

const median = (xs: number[]) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const pct = (xs: number[], p: number) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * p)))]; };
const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
const bucket = (xs: number[], edges: number[], fmt: (lo: number, hi: number | null) => string) => {
  const out = edges.map((lo, i) => ({ label: fmt(lo, i + 1 < edges.length ? edges[i + 1] : null), count: 0 }));
  for (const x of xs) { let i = edges.length - 1; while (i > 0 && x < edges[i]) i--; out[i].count++; }
  return out;
};

type GroupRec = { event: string; facility: string; group: string; teeAt: number | null; tl: Timeline; geo: ReturnType<typeof geoOf>; anchorAt: number | null; holes: number; src: PaceSource; staffFinish?: boolean };

/** When staff sent a group off and saw it finish: a start without a phone, and a finish without a last score. */
function staffLog(audit: RangerAuditRow[]): Map<string, { out?: number; in?: number }> {
  const staff = new Map<string, { out?: number; in?: number }>();
  for (const a of [...(audit || [])].sort((x, y) => x.at - y.at)) { const k = `${a.code}:${a.group}`, r = staff.get(k) || {}; if (a.action === "out") staff.set(k, { out: a.at }); else if (a.action === "notout") staff.delete(k); else if (a.action === "in") staff.set(k, { ...r, in: a.at }); else if (a.action === "notin") staff.set(k, { out: r.out }); }
  return staff;
}
const wentOut = (rnd: any, r: { groupId: string; thru: number }, staff: Map<string, { out?: number }>) => r.thru > 0 || !!rnd.progress?.[r.groupId]?.first || Object.keys(rnd.progress?.[r.groupId]?.h || {}).length > 0 || !!staff.get(`${rnd.code}:${r.groupId}`)?.out;
/** Visits are players in groups that went out. Different golfers are told apart by the account they played with; somebody without one is one golfer in
 *  one event. Golfers of a round its host shared are counted as visits and never compared with anybody (they agreed to pace, not to being recognized). The sets stay on the server. */
export function seatsOf(rounds: FieldRound[], log: RangerAuditRow[] | Map<string, { out?: number }>) {
  const staff = Array.isArray(log) ? staffLog(log) : log, known = new Set<string>(), guests = new Set<string>(); let visits = 0, shared = 0;
  for (const rnd of rounds as any[]) { const mine = !rnd.paceOnly || rnd._club, ev = String(rnd.code).replace(/^([A-Z0-9]{3,12})R[2-8]$/, "$1");
    for (const r of fieldGroupRows(rnd)) if (wentOut(rnd, r, staff)) for (const m of r.members) { visits++; if (!mine) { shared++; continue; } const t = rnd._ids?.[m.id]; if (t) known.add(String(t)); else guests.add(`${rnd._ev ? rnd._ref : ev}:${m.id}`); } }
  return { visits, shared, known, guests };
}

/** Before: the same days of the span before, beside which a report's figures stand. Only totals, and a figure only on what the report itself asks for it. */
export type Before = { from: number; to: number; events: number; played: number; visits: number; golfers: number; round: { n: number; medianMin: number | null }; wait: { n: number; medianWaitMin: number | null }; back: { of: number; n: number } | null; last: Record<string, { golfers: number; at: number | null }> };
/** Fewer than this many golfers with an account on either side: nothing about who came back. */
export const BACK_MIN = 5;
export function beforeOf(now: PaceReport, nowRounds: FieldRound[], rounds: FieldRound[], settings: PaceSettings, audit: RangerAuditRow[], window: { from: number; to: number }, series: Record<string, string> = {}): Before {
  const r = publishable(buildPaceReport(rounds, settings, audit, window)), log = audit || [], a = seatsOf(nowRounds, log).known, b = seatsOf(rounds, log).known, last: Before["last"] = {};
  // one day of a repeated outing beside the day before it, when both were played
  for (const e of now.events as any[]) { const s = series[e.id]; if (!s || !e.played) continue; const w = (r.events as any[]).filter((x) => x.played && x.id !== e.id && series[x.id] === s).sort((x, y) => (y.startsAt || 0) - (x.startsAt || 0))[0]; if (w) last[e.code] = { golfers: w.golfers, at: w.startsAt }; }
  return { ...window, events: r.events.length, played: (r.events as any[]).reduce((t, e) => t + (e.played || 0), 0), visits: r.people.visits, golfers: r.people.known + r.people.guests, round: { n: r.rounds.n, medianMin: r.rounds.medianMin }, wait: { n: r.playWait.n, medianWaitMin: r.playWait.medianWaitMin },
    back: a.size >= BACK_MIN && b.size >= BACK_MIN ? { of: a.size, n: [...a].filter((x) => b.has(x)).length } : null, last };
}

export function buildPaceReport(roundsIn: FieldRound[], settingsIn: PaceSettings, audit: RangerAuditRow[], window: { from: number; to: number }) {
  const s = normPaceSettings(settingsIn);
  const rounds = resolveFacilities(roundsIn);
  const recs: GroupRec[] = [];
  const staff = staffLog(audit);
  const events: any[] = [];
  const seen = seatsOf(rounds, staff);
  for (const rnd of rounds) {
    const src = normSource(rnd.src);
    const rows = fieldGroupRows(rnd);
    const ins = roundPaceInputs(rnd, rows.map((r) => ({ key: r.key, groupId: r.groupId, label: r.label, thru: r.thru, done: r.done, gpsHole: 0 })), s);
    const evRecs: GroupRec[] = []; let played = 0, golfers = 0;
    for (const r of rows) if (wentOut(rnd, r, staff)) { played++; golfers += r.members.length; }
    for (const g of ins) {
      const by = staff.get(`${rnd.code}:${g.groupId}`) || {}; if (!g.prog && !(by.out && by.in)) continue;
      const geo = geoOf(g, s);
      const tl0 = groupTimeline(g.prog, geo.nums, geo.pids, by.out ?? g.teeAt), tl = { ...tl0, finishAt: tl0.finishAt ?? by.in ?? null };
      const anchorAt = by.out ?? (g.teeAt == null ? null : (tl.startAt != null && tl.startAt > g.teeAt ? tl.startAt : g.teeAt));
      const rec = { event: rnd.code, facility: rnd.facility || facilityKey(rnd.state, rnd.code), group: g.groupId, teeAt: g.teeAt, tl, geo, anchorAt, holes: geo.holes, src, staffFinish: tl0.finishAt == null && by.in != null };
      recs.push(rec); evRecs.push(rec);
    }
    const x18 = evRecs.every((r) => r.holes === evRecs[0].holes), rt = evRecs.filter((r) => x18 && r.anchorAt != null && r.tl.finishAt != null).map((r) => (r.tl.finishAt! - r.anchorAt!) / 60000).filter((m) => m > 30 && m < 600);
    const fins = evRecs.map((r) => r.tl.finishAt).filter((x): x is number => x != null);
    // a league's week is many scoring objects and one event; a Ryder Cup is one event in several sessions
    const key = String((rnd as any)._ev || rnd.code); const ev = { key, id: String((rnd as any)._ev || rnd.code).replace(/^([A-Z0-9]{3,12})R[2-8]$/, "$1"), played, rt, fins, holes: layoutOf(rnd.state?.course).holes.length || 18, code: rnd.code, src, srcLabel: SOURCE_LABEL[src], facility: rnd.facility || facilityKey(rnd.state, rnd.code), name: rnd.name || rnd.state?.courseName || rnd.code, startsAt: rnd.startsAt ?? null, groups: rows.length, golfers, finished: rows.filter((r) => r.done).length, measuredGroups: evRecs.filter((r) => r.tl.measured >= r.holes / 2).length }; const same = (rnd as any)._ev ? events.find((e) => e.key === key && e.src === src) : null;
    if (!same) events.push(ev); else { for (const k of ["played", "groups", "golfers", "finished", "measuredGroups"] as const) same[k] += ev[k]; same.rt.push(...rt); same.fins.push(...fins); same.startsAt ??= ev.startsAt; }
  }
  // (the first and the last finish say something only when every group that went out has one)
  for (const e of events) { e.roundN = e.rt.length; e.medianRoundMin = r1(median(e.rt)); e.finishSpreadMin = e.fins.length >= 2 && e.fins.length >= e.played ? r1((Math.max(...e.fins) - Math.min(...e.fins)) / 60000) : null; delete e.rt; delete e.fins; }

  // ---- waits: time on a hole beyond its allowance that is explained by the group in front ----
  // A group is "held" on a hole when it completed it within HELD_MS of the group in front completing it (it
  // was playing up behind them). Only then is its time over the hole allowance counted as waiting; a group
  // that finished well clear of the group in front was not waiting, however long it took (that is playing
  // time). Derived from recorded completions only, so it is a conservative lower bound.
  const HELD_MS = 3 * 60000;
  type Visit = { rec: GroupRec; i: number; arr: number; comp: number; dur: number };
  const visits = new Map<string, Visit[]>();
  for (const rec of recs) rec.tl.holes.forEach((h, i) => {
    if (h.durMin == null || h.arriveAt == null || h.completeAt == null) return;
    const k = `${rec.facility}|${rec.event}|${h.pid}`; // same event; cross-event waits are not inferred
    (visits.get(k) || visits.set(k, []).get(k)!).push({ rec, i, arr: h.arriveAt, comp: h.completeAt, dur: h.durMin });
  });
  const waitOf = new Map<string, number>(); // `${event}|${group}|${i}` → minutes waiting
  const allComp = new Map<string, number[]>(); // per hole, every completion (incl. non-measured) for front-group lookup
  for (const rec of recs) rec.tl.holes.forEach((h) => { if (h.completeAt != null) { const k = `${rec.facility}|${rec.event}|${h.pid}`; (allComp.get(k) || allComp.set(k, []).get(k)!).push(h.completeAt); } });
  for (const [k, vs] of visits) {
    const comps = (allComp.get(k) || []).sort((a, b) => a - b);
    for (const v of vs) {
      // the group in front = the latest completion of this hole before this group's completion
      let front: number | null = null;
      for (const c of comps) { if (c < v.comp) front = c; else break; }
      const held = front != null && v.comp - front <= HELD_MS;
      const w = held ? Math.max(0, Math.min(v.dur, v.dur - v.rec.geo.mins[v.i])) : 0;
      waitOf.set(`${v.rec.event}|${v.rec.group}|${v.i}`, w);
    }
  }

  // ---- hole-by-hole ----
  // F2 — keyed by FACILITY + physical hole id: hole "#1" at two courses of one club is two different holes.
  const holeAgg = new Map<string, { facility: string; pid: string; num: number; par: number; exp: number; durs: number[]; waits: number[] }>();
  for (const rec of recs) rec.tl.holes.forEach((h, i) => {
    if (h.durMin == null) return;
    const hk = `${rec.facility}|${h.pid}`;
    const a = holeAgg.get(hk) || holeAgg.set(hk, { facility: rec.facility, pid: h.pid, num: h.num, par: 0, exp: rec.geo.mins[i], durs: [], waits: [] }).get(hk)!;
    a.durs.push(h.durMin);
    const w = waitOf.get(`${rec.event}|${rec.group}|${i}`); if (w != null) a.waits.push(w);
  });
  const holes = [...holeAgg.values()].map((a) => {
    const med = median(a.durs)!;
    return { facility: a.facility, pid: a.pid, num: a.num, n: a.durs.length, conf: confOf(a.durs.length, CONF_RULES.hole[0], CONF_RULES.hole[1]), medianMin: r1(med), p25: r1(pct(a.durs, 0.25)), p75: r1(pct(a.durs, 0.75)), expectedMin: r1(a.exp), overMin: r1(med - a.exp), medianWaitMin: r1(median(a.waits)), waitN: a.waits.length, waitShare: a.waits.length ? r1(a.waits.filter((w) => w >= 2).length / a.waits.length) : null };
  }).sort((x, y) => x.facility.localeCompare(y.facility) || (x.num - y.num) || x.pid.localeCompare(y.pid));

  // ---- playing vs waiting per group (measured holes only) ----
  const playTotals: number[] = [], waitTotals: number[] = [];
  for (const rec of recs) {
    let play = 0, wait = 0, n = 0;
    rec.tl.holes.forEach((h, i) => { if (h.durMin == null) return; const w = waitOf.get(`${rec.event}|${rec.group}|${i}`) || 0; wait += w; play += h.durMin - w; n++; });
    if (n >= Math.max(3, rec.holes / 2)) { playTotals.push((play / n) * rec.holes); waitTotals.push((wait / n) * rec.holes); }
  }
  // Eighteen and nine holes are two lengths of round: one median over both is the time of neither.
  const timed = recs.filter((r) => r.anchorAt != null && r.tl.finishAt != null).map((r) => ({ r, min: (r.tl.finishAt! - r.anchorAt!) / 60000 })).filter((x) => x.min > 30 && x.min < 600), long = timed.filter((x) => x.r.holes === 18), nine = timed.filter((x) => x.r.holes === 9).map((x) => x.min);
  const roundMins = long.map((x) => x.min), from = (x: GroupRec) => staff.get(`${x.event}:${x.group}`) || {};
  const basis = { startStaff: timed.filter((x) => from(x.r).out).length, startTee: timed.filter((x) => !from(x.r).out).length, finishStaff: timed.filter((x) => x.r.staffFinish).length, finishScore: timed.filter((x) => !x.r.staffFinish).length };

  // ---- recurring bottlenecks: holes where groups waited (>= 2 min) in more than one event ----
  const bn = new Map<string, { facility: string; pid: string; num: number; events: Set<string>; waits: number[]; srcs: Set<PaceSource> }>();
  for (const rec of recs) rec.tl.holes.forEach((h, i) => {
    const w = waitOf.get(`${rec.event}|${rec.group}|${i}`);
    if (w == null || w < 2) return;
    const hk = `${rec.facility}|${h.pid}`;
    const a = bn.get(hk) || bn.set(hk, { facility: rec.facility, pid: h.pid, num: h.num, events: new Set(), waits: [], srcs: new Set() }).get(hk)!;
    a.events.add(rec.event); a.waits.push(w); a.srcs.add(rec.src);
  });
  // WS-F — bottleneck confidence: the number of held-up waits behind it, raised one step when it recurs across
  // events and capped at "partial" when it was seen in a single event (one bad day is not a pattern).
  const bnConf = (waits: number, events: number): Conf => { const c = confOf(waits, CONF_RULES.bottleneck[0], CONF_RULES.bottleneck[1]); return events < 2 && c === "good" ? "partial" : c; };
  const bottlenecks = [...bn.values()].map((a) => ({ facility: a.facility, pid: a.pid, num: a.num, sources: [...a.srcs], events: a.events.size, waits: a.waits.length, medianWaitMin: r1(median(a.waits)), recurring: a.events.size >= 2, conf: bnConf(a.waits.length, a.events.size) }))
    .sort((x, y) => (y.events - x.events) || (y.waits - x.waits)).slice(0, 8);

  // ---- group spacing: minutes between consecutive groups completing the same hole (same event) ----
  const gaps: number[] = [];
  for (const [, cs] of allComp) { const a = [...cs].sort((x, y) => x - y); for (let i = 1; i < a.length; i++) { const g = (a[i] - a[i - 1]) / 60000; if (g >= 0 && g < 60) gaps.push(g); } }

  // ---- ranger intervention effectiveness: pace lost per hole before vs after a contact ----
  const deltaAt = (rec: GroupRec, i: number) => rec.anchorAt == null || rec.tl.holes[i]?.completeAt == null || rec.tl.holes[i].batch ? null : (rec.tl.holes[i].completeAt! - rec.anchorAt) / 60000 - rec.geo.cum[i + 1];
  const recBy = new Map(recs.map((r) => [`${r.event}:${r.group}`, r]));
  // a contact that was taken back (Undo) was none; what is on record about a round that is not in this report is not counted here
  const inRep = new Set(rounds.map((r) => r.code)), rows = (audit || []).filter((a) => a.at >= window.from && a.at <= window.to && inRep.has(a.code)).sort((x, y) => x.at - y.at), contacts: RangerAuditRow[] = [];
  for (const a of rows) { if (a.action === "contacted") contacts.push(a); else if (a.action === "clear") { const i = contacts.map((c) => `${c.code}:${c.group}`).lastIndexOf(`${a.code}:${a.group}`); if (i >= 0) contacts.splice(i, 1); } }
  // WS-F — staff sightings in the window (physical observations; provenance "observed").
  const sightings = rows.filter((a) => a.action === "seen").length;
  let notEvaluable = 0;
  const changes: number[] = []; let improved = 0, unchanged = 0, worsened = 0;
  for (const c of contacts) {
    const rec = recBy.get(`${c.code}:${c.group}`); if (!rec) { notEvaluable++; continue; }
    let i = -1; rec.tl.holes.forEach((h, k) => { if (h.completeAt != null && h.completeAt <= c.at) i = k; });
    if (i < 1) { notEvaluable++; continue; }
    const i0 = Math.max(0, i - 3), j = Math.min(rec.holes - 1, i + 3);
    const d0 = deltaAt(rec, i0), di = deltaAt(rec, i), dj = deltaAt(rec, j);
    if (d0 == null || di == null || dj == null || i === i0 || j === i) { notEvaluable++; continue; }
    const before = (di - d0) / (i - i0), after = (dj - di) / (j - i);
    const ch = after - before; changes.push(ch);
    if (ch <= -0.5) improved++; else if (ch >= 0.5) worsened++; else unchanged++;
  }

  // ---- coverage / confidence ----
  const totalGroups = events.reduce((a, e) => a + e.groups, 0);
  const withTl = recs.filter((r) => r.tl.measured >= r.holes / 2).length;
  const holeCells = recs.reduce((a, r) => a + r.tl.holes.filter((h) => h.completeAt != null).length, 0);
  const batchCells = recs.reduce((a, r) => a + r.tl.holes.filter((h) => h.batch).length, 0);
  const gpsGroups = recs.filter((r) => r.tl.holes.some((h) => h.arriveSrc === "gps" || h.arriveSrc === "start")).length;
  const share = totalGroups ? withTl / totalGroups : 0;
  const confidence = withTl === 0 ? "none" : share >= 0.6 && withTl >= 8 ? "good" : share >= 0.3 ? "partial" : "low";

  // F2 — coverage per source, and the provenance of every figure family (never "measured" for an estimate).
  const bySource = PACE_SOURCES.map((src) => {
    const ev = events.filter((e) => e.src === src), rs = recs.filter((r) => r.src === src);
    return { src, label: SOURCE_LABEL[src], events: ev.length, groups: ev.reduce((a, e) => a + e.groups, 0), measuredGroups: rs.filter((r) => r.tl.measured >= r.holes / 2).length };
  }).filter((x) => x.events > 0);
  const arrivals = { score: 0, gps: 0, start: 0 };
  for (const r of recs) for (const h of r.tl.holes) if (h.durMin != null && h.arriveSrc) arrivals[h.arriveSrc]++;
  // WS-F — "playing" is never measured: it is the time between score submissions less the estimated wait.
  const provenance: Record<string, Prov | Prov[]> = {
    holeTimes: arrivals.gps || arrivals.start ? ["score-time", "app-hole"] : "score-time",
    roundTimes: arrivals.start ? ["score-time", "app-hole", "scheduled"] : ["score-time", "scheduled"], spacing: "score-time", waiting: "est-wait", playing: ["score-time", "est-wait"],
    bottlenecks: "est-wait", ranger: sightings ? ["score-time", "observed"] : "score-time",
  };
  const outs: Record<string, number> = {}; for (const r of recs) { const t = r.anchorAt ?? r.tl.startAt; if (t != null) { const h = String(Math.floor(t / 1800000) * 1800000); outs[h] = (outs[h] || 0) + 1; } } // (half hours: some clubs are on a half-hour zone)
  return {
    outs,
    window: { from: window.from, to: window.to },
    events,
    people: { visits: seen.visits, shared: seen.shared, known: seen.known.size, guests: seen.guests.size },
    coverage: { events: events.length, groups: totalGroups, measuredGroups: withTl, holeCompletions: holeCells, batchShare: holeCells ? r1(batchCells / holeCells) : null, gpsGroups, confidence, bySource, arrivals },
    provenance,
    facilities: [...new Set(recs.map((r) => r.facility))],
    holes,
    nine: { n: nine.length, conf: confOf(nine.length, CONF_RULES.rounds[0], CONF_RULES.rounds[1]), medianMin: r1(median(nine)), p25: r1(pct(nine, 0.25)), p75: r1(pct(nine, 0.75)), targetMin: s.targetMin18 / 2 },
    rounds: { basis, n: roundMins.length, conf: confOf(roundMins.length, CONF_RULES.rounds[0], CONF_RULES.rounds[1]), medianMin: r1(median(roundMins)), p25: r1(pct(roundMins, 0.25)), p75: r1(pct(roundMins, 0.75)), targetMin18: s.targetMin18,
      buckets: bucket(roundMins, [0, 210, 240, 270, 300], (lo, hi) => hi == null ? `${Math.floor(lo / 60)}h ${lo % 60 || "00"}m +` : lo === 0 ? `under ${Math.floor(hi / 60)}h ${hi % 60 || "00"}m` : `${Math.floor(lo / 60)}h ${lo % 60 || "00"}m to ${Math.floor(hi / 60)}h ${hi % 60 || "00"}m`) },
    playWait: { n: playTotals.length, conf: confOf(playTotals.length, CONF_RULES.wait[0], CONF_RULES.wait[1]), medianPlayMin: r1(median(playTotals)), medianWaitMin: r1(median(waitTotals)),
      waitBuckets: bucket(waitTotals, [0, 5, 15, 30], (lo, hi) => hi == null ? `${lo}+ min` : `${lo} to ${hi} min`) },
    bottlenecks,
    spacing: { n: gaps.length, conf: confOf(gaps.length, CONF_RULES.spacing[0], CONF_RULES.spacing[1]), medianGapMin: r1(median(gaps)), p25: r1(pct(gaps, 0.25)), p75: r1(pct(gaps, 0.75)), scheduledMin: s.teeIntervalMin },
    ranger: { contacts: contacts.length, evaluated: changes.length, notEvaluable, sightings, conf: confOf(changes.length, CONF_RULES.ranger[0], CONF_RULES.ranger[1]), improved, unchanged, worsened, medianChangePerHoleMin: r1(median(changes)),
      p25ChangeMin: r1(pct(changes, 0.25)), p75ChangeMin: r1(pct(changes, 0.75)) },
  };
}
export type PaceReport = ReturnType<typeof buildPaceReport>;

/** Fewer than this many timed rounds, groups or contacts: no figure, in any view, event or file. */
export const REPORT_MIN = 5;
/** P18A — the report as it may leave the server: what rests on too few is not in it (null, with how many there were), so that no screen, paper or file can show it. */
export function publishable(r: PaceReport): PaceReport {
  const few = <T extends { n: number }>(x: T, n: number, keys: (keyof T)[]): T => (x.n >= n ? x : { ...x, ...Object.fromEntries(keys.map((k) => [k, null])) });
  return { ...r, events: r.events.map((e) => (e.roundN >= REPORT_MIN ? e : { ...e, medianRoundMin: null })), holes: r.holes.map((h) => few(h.waitN >= REPORT_MIN ? h : { ...h, medianWaitMin: null, waitShare: null }, REPORT_MIN, ["medianMin", "p25", "p75", "overMin", "medianWaitMin", "waitShare"])),
    rounds: few(r.rounds, REPORT_MIN, ["medianMin", "p25", "p75"]), nine: few(r.nine, REPORT_MIN, ["medianMin", "p25", "p75"]), playWait: few(r.playWait, REPORT_MIN, ["medianPlayMin", "medianWaitMin"]), spacing: few(r.spacing, CONF_RULES.spacing[0], ["medianGapMin", "p25", "p75"]),
    bottlenecks: r.bottlenecks.filter((b) => b.waits >= REPORT_MIN), ranger: r.ranger.evaluated >= REPORT_MIN ? r.ranger : { ...r.ranger, medianChangePerHoleMin: null, p25ChangeMin: null, p75ChangeMin: null } };
}
/** When a round belongs to: the time it was set for, else when its first score came in, else when it was made. Null: never played and never set, so it is no part of any report. */
export function playedAt(r: FieldRound): number | null {
  const ok = (x: any) => (Number(x) > 0 ? Number(x) : null), set = ok(r.startsAt); if (set) return set;
  const first = Object.values(r.progress || {}).map((p: any) => ok(p?.first) ?? ok(Math.min(...Object.values<any>(p?.h || {}).flatMap((h) => [ok(h?.c), ok(h?.s)].filter((x): x is number => x != null))) )).filter((x): x is number => x != null && Number.isFinite(x));
  if (first.length) return Math.min(...first);
  return Object.values<any>(r.state?.scores || {}).some((x) => Object.keys(x || {}).length) || Object.values<any>(r.state?.teamScores || {}).some((x) => Object.keys(x || {}).length) ? ok(r.scoredAt ?? r.createdAt ?? r.state?.createdAt) : null;
}

// ---------------------------------------------------------------- F2: scoring statistics per course ----
// Historical scoring by hole from ELIGIBLE individual cards only:
//   - an individual player's own gross scores (never a team card: no `teamScores`, no scramble outing, no
//     foursomes / scramble Cup match);
//   - the card holds at least half of the layout (abandoned / one-hole cards are noise);
//   - a hole is reported only with at least MIN_CARDS cards, so no single golfer's score can be read back.
// Grouped by facility + physical hole id (27-hole combos share a nine's holes; different courses never mix).
// Output is aggregate only: counts, averages, distribution shares. No names, ids or cards.
export const MIN_CARDS = 3;
export function eligibleCards(rnd: FieldRound): { pid: string; scores: Record<string, number> }[] {
  const st = rnd.state || {};
  if (st.teamMode === "scramble") return [];
  const course: any[] = Array.isArray(st.course) ? st.course : [];
  const holes = course.length || 18;
  const nums = course.map((h: any, i: number) => Number(h?.num) || i + 1);
  const teamBall: Record<string, boolean> = st.cupTeamBall || {};
  const teamGroups = new Set(Object.keys(st.teamScores || {}).filter((g) => Object.keys(st.teamScores[g] || {}).length));
  const out: { pid: string; scores: Record<string, number> }[] = [];
  for (const p of Array.isArray(st.players) ? st.players : []) {
    const g = p.group != null && p.group !== "" ? String(p.group) : "";
    if (teamBall[g] || teamGroups.has(g)) continue;
    const row = st.scores?.[p.id] || {};
    const sc: Record<string, number> = {};
    for (const n of nums) { const v = Number(row[n]); if (Number.isInteger(v) && v >= 1 && v <= 20) sc[String(n)] = v; }
    if (Object.keys(sc).length >= Math.max(1, Math.ceil(holes / 2))) out.push({ pid: p.id, scores: sc });
  }
  return out;
}
export function buildScoringStats(roundsIn: FieldRound[]) {
  const rounds = resolveFacilities(roundsIn);
  type Agg = { facility: string; course: string; pid: string; num: number; nine: string; par: number; n: number; sum: number; birdie: number; par0: number; bogey: number; dbl: number };
  const agg = new Map<string, Agg>();
  const fac = new Map<string, { facility: string; course: string; cards: number; full: number[]; layouts: Set<string>; srcs: Record<string, number> }>();
  for (const rnd of rounds) {
    const st = rnd.state || {};
    const L = layoutOf(st.course);
    if (!L.holes.length) continue;
    const facility = rnd.facility || facilityKey(st, rnd.code);
    const cards = eligibleCards(rnd);
    if (!cards.length) continue;
    const f = fac.get(facility) || fac.set(facility, { facility, course: st.courseName || "", cards: 0, full: [], layouts: new Set(), srcs: {} }).get(facility)!;
    if (!f.course && st.courseName) f.course = st.courseName;
    f.layouts.add(L.key);
    const src = normSource(rnd.src);
    for (const c of cards) {
      f.cards++; f.srcs[src] = (f.srcs[src] || 0) + 1;
      let toPar = 0, all = true;
      for (const h of L.holes) {
        const v = c.scores[String(h.num)];
        const par = Number.isFinite(h.par) && h.par >= 3 && h.par <= 6 ? h.par : 0;
        if (v == null || !par) { all = false; continue; }
        toPar += v - par;
        const k = `${facility}|${h.pid}`;
        const a = agg.get(k) || agg.set(k, { facility, course: st.courseName || "", pid: h.pid, num: h.num, nine: h.nine, par, n: 0, sum: 0, birdie: 0, par0: 0, bogey: 0, dbl: 0 }).get(k)!;
        a.n++; a.sum += v; const d = v - par;
        if (d <= -1) a.birdie++; else if (d === 0) a.par0++; else if (d === 1) a.bogey++; else a.dbl++;
      }
      if (all && L.holes.length >= 9) f.full.push((toPar * 18) / L.holes.length);
    }
  }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const holes = [...agg.values()].map((a) => a.n < MIN_CARDS
    ? { facility: a.facility, pid: a.pid, num: a.num, nine: a.nine, par: a.par, n: a.n, conf: "none" as Conf, suppressed: true as const, avg: null, vsPar: null, dist: null }
    : { facility: a.facility, pid: a.pid, num: a.num, nine: a.nine, par: a.par, n: a.n, conf: confOf(a.n, CONF_RULES.scoringHole[0], CONF_RULES.scoringHole[1]), suppressed: false as const, avg: r2(a.sum / a.n), vsPar: r2(a.sum / a.n - a.par),
        dist: { birdieOrBetter: r2(a.birdie / a.n), par: r2(a.par0 / a.n), bogey: r2(a.bogey / a.n), doublePlus: r2(a.dbl / a.n) } })
    .sort((x, y) => x.facility.localeCompare(y.facility) || (x.num - y.num) || x.pid.localeCompare(y.pid));
  const facilities = [...fac.values()].map((f) => ({ facility: f.facility, course: f.course, cards: f.cards, conf: confOf(f.cards, CONF_RULES.scoringHole[0], CONF_RULES.scoringHole[1]), layouts: [...f.layouts], bySource: f.srcs,
    avgVsPar18: f.full.length >= MIN_CARDS ? r2(f.full.reduce((a, b) => a + b, 0) / f.full.length) : null, completeCards: f.full.length,
    hardest: holes.filter((h) => h.facility === f.facility && !h.suppressed).sort((a, b) => (b.vsPar! - a.vsPar!)).slice(0, 3).map((h) => ({ pid: h.pid, num: h.num, vsPar: h.vsPar })) }));
  return { minCards: MIN_CARDS, rule: "Individual gross scores only; team-ball cards (scramble, foursomes, team scores) and cards with fewer than half the holes are excluded.", facilities, holes };
}
export type ScoringStats = ReturnType<typeof buildScoringStats>;
