// F-E — historical pace reporting. PURE: built from the same inputs as the live board (round state,
// scheduled start, server-recorded progression) plus the org's ranger audit trail, so outings today and
// leagues / tournaments later feed it the same way (any source that yields a FieldRound works).
//
// Honesty rules: a number is reported only when it was measured. Batch-entered holes, holes without a
// completion stamp and groups without a known start are excluded and counted in the coverage block, which
// carries an overall confidence level the UI must show next to every figure.
import { geoOf, groupTimeline, normPaceSettings, roundPaceInputs, facilityKey, type PaceSettings, type Timeline } from "./pace";
import { fieldGroupRows, type FieldRound } from "./paceField";

export type RangerAuditRow = { code: string; group: string; action: "contacted" | "clear"; at: number; by?: string };

const median = (xs: number[]) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const pct = (xs: number[], p: number) => { if (!xs.length) return null; const a = [...xs].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.round((a.length - 1) * p)))]; };
const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
const bucket = (xs: number[], edges: number[], fmt: (lo: number, hi: number | null) => string) => {
  const out = edges.map((lo, i) => ({ label: fmt(lo, i + 1 < edges.length ? edges[i + 1] : null), count: 0 }));
  for (const x of xs) { let i = edges.length - 1; while (i > 0 && x < edges[i]) i--; out[i].count++; }
  return out;
};

type GroupRec = { event: string; facility: string; group: string; teeAt: number | null; tl: Timeline; geo: ReturnType<typeof geoOf>; anchorAt: number | null; holes: number };

export function buildPaceReport(rounds: FieldRound[], settingsIn: PaceSettings, audit: RangerAuditRow[], window: { from: number; to: number }) {
  const s = normPaceSettings(settingsIn);
  const recs: GroupRec[] = [];
  const events: any[] = [];
  for (const rnd of rounds) {
    const rows = fieldGroupRows(rnd);
    const ins = roundPaceInputs(rnd, rows.map((r) => ({ key: r.key, groupId: r.groupId, label: r.label, thru: r.thru, done: r.done, gpsHole: 0 })), s);
    const evRecs: GroupRec[] = [];
    for (const g of ins) {
      if (!g.prog) continue;
      const geo = geoOf(g, s);
      const tl = groupTimeline(g.prog, geo.nums, geo.pids, g.teeAt);
      const anchorAt = g.teeAt == null ? null : (tl.startAt != null && tl.startAt > g.teeAt ? tl.startAt : g.teeAt);
      const rec = { event: rnd.code, facility: facilityKey(rnd.state, rnd.code), group: g.groupId, teeAt: g.teeAt, tl, geo, anchorAt, holes: geo.holes };
      recs.push(rec); evRecs.push(rec);
    }
    const rt = evRecs.filter((r) => r.anchorAt != null && r.tl.finishAt != null).map((r) => (r.tl.finishAt! - r.anchorAt!) / 60000).filter((m) => m > 30 && m < 600);
    const fins = evRecs.map((r) => r.tl.finishAt).filter((x): x is number => x != null);
    events.push({ code: rnd.code, name: rnd.name || rnd.state?.courseName || rnd.code, startsAt: rnd.startsAt ?? null, groups: rows.length, measuredGroups: evRecs.filter((r) => r.tl.measured >= r.holes / 2).length, medianRoundMin: r1(median(rt)), finishSpreadMin: fins.length >= 2 ? r1((Math.max(...fins) - Math.min(...fins)) / 60000) : null });
  }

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
  const holeAgg = new Map<string, { pid: string; num: number; par: number; exp: number; durs: number[]; waits: number[] }>();
  for (const rec of recs) rec.tl.holes.forEach((h, i) => {
    if (h.durMin == null) return;
    const a = holeAgg.get(h.pid) || holeAgg.set(h.pid, { pid: h.pid, num: h.num, par: 0, exp: rec.geo.mins[i], durs: [], waits: [] }).get(h.pid)!;
    a.durs.push(h.durMin);
    const w = waitOf.get(`${rec.event}|${rec.group}|${i}`); if (w != null) a.waits.push(w);
  });
  const holes = [...holeAgg.values()].map((a) => {
    const med = median(a.durs)!;
    return { pid: a.pid, num: a.num, n: a.durs.length, medianMin: r1(med), expectedMin: r1(a.exp), overMin: r1(med - a.exp), medianWaitMin: r1(median(a.waits)), waitShare: a.waits.length ? r1(a.waits.filter((w) => w >= 2).length / a.waits.length) : null };
  }).sort((x, y) => (x.num - y.num) || x.pid.localeCompare(y.pid));

  // ---- playing vs waiting per group (measured holes only) ----
  const playTotals: number[] = [], waitTotals: number[] = [];
  for (const rec of recs) {
    let play = 0, wait = 0, n = 0;
    rec.tl.holes.forEach((h, i) => { if (h.durMin == null) return; const w = waitOf.get(`${rec.event}|${rec.group}|${i}`) || 0; wait += w; play += h.durMin - w; n++; });
    if (n >= Math.max(3, rec.holes / 2)) { playTotals.push((play / n) * rec.holes); waitTotals.push((wait / n) * rec.holes); }
  }
  const roundMins = recs.filter((r) => r.anchorAt != null && r.tl.finishAt != null).map((r) => (r.tl.finishAt! - r.anchorAt!) / 60000).filter((m) => m > 30 && m < 600);

  // ---- recurring bottlenecks: holes where groups waited (>= 2 min) in more than one event ----
  const bn = new Map<string, { pid: string; num: number; events: Set<string>; waits: number[] }>();
  for (const rec of recs) rec.tl.holes.forEach((h, i) => {
    const w = waitOf.get(`${rec.event}|${rec.group}|${i}`);
    if (w == null || w < 2) return;
    const a = bn.get(h.pid) || bn.set(h.pid, { pid: h.pid, num: h.num, events: new Set(), waits: [] }).get(h.pid)!;
    a.events.add(rec.event); a.waits.push(w);
  });
  const bottlenecks = [...bn.values()].map((a) => ({ pid: a.pid, num: a.num, events: a.events.size, waits: a.waits.length, medianWaitMin: r1(median(a.waits)), recurring: a.events.size >= 2 }))
    .sort((x, y) => (y.events - x.events) || (y.waits - x.waits)).slice(0, 8);

  // ---- group spacing: minutes between consecutive groups completing the same hole (same event) ----
  const gaps: number[] = [];
  for (const [, cs] of allComp) { const a = [...cs].sort((x, y) => x - y); for (let i = 1; i < a.length; i++) { const g = (a[i] - a[i - 1]) / 60000; if (g >= 0 && g < 60) gaps.push(g); } }

  // ---- ranger intervention effectiveness: pace lost per hole before vs after a contact ----
  const deltaAt = (rec: GroupRec, i: number) => rec.anchorAt == null || rec.tl.holes[i]?.completeAt == null || rec.tl.holes[i].batch ? null : (rec.tl.holes[i].completeAt! - rec.anchorAt) / 60000 - rec.geo.cum[i + 1];
  const recBy = new Map(recs.map((r) => [`${r.event}:${r.group}`, r]));
  const contacts = (audit || []).filter((a) => a.action === "contacted" && a.at >= window.from && a.at <= window.to);
  const changes: number[] = []; let improved = 0, unchanged = 0, worsened = 0;
  for (const c of contacts) {
    const rec = recBy.get(`${c.code}:${c.group}`); if (!rec) continue;
    let i = -1; rec.tl.holes.forEach((h, k) => { if (h.completeAt != null && h.completeAt <= c.at) i = k; });
    if (i < 1) continue;
    const i0 = Math.max(0, i - 3), j = Math.min(rec.holes - 1, i + 3);
    const d0 = deltaAt(rec, i0), di = deltaAt(rec, i), dj = deltaAt(rec, j);
    if (d0 == null || di == null || dj == null || i === i0 || j === i) continue;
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

  return {
    window: { from: window.from, to: window.to },
    events,
    coverage: { events: events.length, groups: totalGroups, measuredGroups: withTl, holeCompletions: holeCells, batchShare: holeCells ? r1(batchCells / holeCells) : null, gpsGroups, confidence },
    holes,
    rounds: { n: roundMins.length, medianMin: r1(median(roundMins)), p25: r1(pct(roundMins, 0.25)), p75: r1(pct(roundMins, 0.75)), targetMin18: s.targetMin18,
      buckets: bucket(roundMins, [0, 210, 240, 270, 300], (lo, hi) => hi == null ? `${Math.floor(lo / 60)}h ${lo % 60 || "00"}m +` : lo === 0 ? `under ${Math.floor(hi / 60)}h ${hi % 60 || "00"}m` : `${Math.floor(lo / 60)}h ${lo % 60 || "00"}m to ${Math.floor(hi / 60)}h ${hi % 60 || "00"}m`) },
    playWait: { n: playTotals.length, medianPlayMin: r1(median(playTotals)), medianWaitMin: r1(median(waitTotals)),
      waitBuckets: bucket(waitTotals, [0, 5, 15, 30], (lo, hi) => hi == null ? `${lo}+ min` : `${lo} to ${hi} min`) },
    bottlenecks,
    spacing: { n: gaps.length, medianGapMin: r1(median(gaps)), p25: r1(pct(gaps, 0.25)), p75: r1(pct(gaps, 0.75)), scheduledMin: s.teeIntervalMin },
    ranger: { contacts: contacts.length, evaluated: changes.length, improved, unchanged, worsened, medianChangePerHoleMin: r1(median(changes)) },
  };
}
export type PaceReport = ReturnType<typeof buildPaceReport>;
