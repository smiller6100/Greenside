import { useMemo, useState } from "react";
import { ChevronLeft, BarChart3 } from "lucide-react";
import { fmtIndex } from "../lib/golf";
import { useHandicap } from "../lib/handicap";
import { eligibleForIndividualStats, historyForDisplay } from "../lib/history";
import { personalBests } from "../lib/highlights";
import { getAccount, unassociatedGuestCount } from "../lib/account";
import { dataSourceNote } from "../lib/dataSource"; // [CLEAN8]
import { roundMetrics, filterRounds, filterOptions, isFiltered, addFairway, emptyFairway, fairwaySummary, SMALL_SAMPLE, DEFAULT_FILTER, RANGE_LABEL, KIND_LABEL,
  type RM, type StatsFilter, type RangeKey, type KindKey, type FairwayTally } from "../lib/personalStats";

// Your performance across every round saved on this device — no account needed. Aggregates the
// same round history the "My rounds" list shows, keyed to whoever you were in each round (snap.me).

// Per-round metrics, filters and the fairway rule live in lib/personalStats (pure, unit-tested).

const fmtPar = (n: number) => (n > 0 ? `+${Math.round(n)}` : n < 0 ? `${Math.round(n)}` : "E");
const fmtParF = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : n < 0 ? n.toFixed(1) : "E");

export default function Stats() {
  // Package A — Stats works on DIRECT navigation: if signed in, trigger the shared account sync on mount
  // and reflect it, so a golfer's history appears without visiting Home first. While a first sync is
  // pending with nothing cached, show a loading state — never a misleading "no rounds yet" empty state.
  // Account + Stats consume the ONE shared handicap service — same authoritative inputs AND readiness state,
  // so the two screens can never disagree or show a figure built on not-yet-settled/not-yet-loaded data.
  const { hcp, ready: hcpReady, status: hcpStatus, seed, saveSeed: saveSeedGuarded, syncing, syncOk, rawRounds, settled } = useHandicap("prod");
  const [editingSeed, setEditingSeed] = useState(false);
  const [seedInput, setSeedInput] = useState("");
  const [seedErr, setSeedErr] = useState("");
  const [seedBusy, setSeedBusy] = useState(false);
  // Validation + persistence go through the shared seed service; the save is account-guarded (a late save
  // can't update another account's displayed seed).
  // WS-H — focus restoration: closing the inline index editor (Save or Cancel) returns focus to its trigger.
  const refocusSeed = () => setTimeout(() => (document.querySelector(".st-seed-btn") as HTMLElement | null)?.focus(), 0);
  const saveSeed = async () => {
    setSeedBusy(true); setSeedErr("");
    const res = await saveSeedGuarded(seedInput);
    setSeedBusy(false);
    if (res.ok) { setEditingSeed(false); setSeedInput(""); refocusSeed(); if (getAccount() && !res.synced) setSeedErr("Saved on this device — will sync when back online."); }
    else setSeedErr(res.error);
  };
  const renderSeed = () => (
    <div className="st-seed">
      <span className="st-seed-info">{seed ? <>Entered index <b>{fmtIndex(seed.index)}</b> <em>golfer-reported{seed.synced === false ? " · not yet synced" : ""} · {new Date(seed.enteredAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</em></> : <>No entered index — add your current GHIN/index as a starting point.</>}</span>
      {getAccount() ? (editingSeed ? (
        <span className="st-seed-edit">
          <input className="st-seed-in" aria-label="Your handicap index" inputMode="decimal" onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setEditingSeed(false); setSeedErr(""); refocusSeed(); } else if (e.key === "Enter") { e.preventDefault(); saveSeed(); } }} value={seedInput} onChange={(e) => { setSeedInput(e.target.value.replace(/[^0-9.\-]/g, "")); setSeedErr(""); }} placeholder="e.g. 12.4" autoFocus />
          <button className="st-seed-save" disabled={seedBusy} onClick={saveSeed}>Save</button>
          <button className="st-seed-x" onClick={() => { setEditingSeed(false); setSeedErr(""); refocusSeed(); }}>Cancel</button>
        </span>
      ) : (
        <button className="st-seed-btn" onClick={() => { setSeedInput(seed ? String(seed.index) : ""); setEditingSeed(true); }}>{seed ? "Update" : "Enter your index"}</button>
      )) : <span className="st-seed-hint">Sign in to save your index across devices.</span>}
      {seedErr && <span className="st-seed-err">{seedErr}</span>}
    </div>
  );
  // Individual stats derive ONLY from format-eligible, finalized, prod-env, active, SETTLED records (the hook
  // applies the settled-only gate); scramble/team-ball are participation only and never fabricate an
  // individual gross/FIR/GIR/putts/differential. `played` counts all visible participation for the empty-state
  // wording. rawRounds/settled/hcp all come from the shared handicap hook so Stats and Account agree.
  const eligible = useMemo(() => eligibleForIndividualStats(settled, "prod"), [settled]);
  const played = useMemo(() => historyForDisplay(rawRounds, "prod").length, [rawRounds]);
  const allRms = useMemo(() => eligible.map(roundMetrics).filter(Boolean) as RM[], [eligible]);
  // WS-H — performance filters (date range / format / course). They narrow the PERFORMANCE figures only; the
  // handicap estimate and personal bests always use the full eligible history (an index is never "filtered").
  const [filter, setFilter] = useState<StatsFilter>(DEFAULT_FILTER);
  const opts = useMemo(() => filterOptions(allRms), [allRms]);
  const rms = useMemo(() => filterRounds(allRms, filter, Date.now()), [allRms, filter]);
  const filtered = isFiltered(filter);
  const pb = useMemo(() => personalBests(settled, "prod"), [settled]);

  // Per-club average distance from every tracked shot across all rounds on this device.
  const clubs = useMemo(() => {
    const acc: Record<string, { sum: number; n: number }> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i); if (!k || !k.startsWith("gs:shots:")) continue;
        const data = JSON.parse(localStorage.getItem(k) || "{}");
        for (const hn in data) for (const s of data[hn] || []) {
          if (s && s.dist != null && s.club) { (acc[s.club] ||= { sum: 0, n: 0 }); acc[s.club].sum += s.dist; acc[s.club].n++; }
        }
      }
    } catch { /* */ }
    return Object.entries(acc).map(([club, v]) => ({ club, avg: Math.round(v.sum / v.n), n: v.n })).sort((a, b) => b.avg - a.avg);
  }, []);

  const goHome = () => { location.hash = ""; };

  const N = rms.length;
  const agg = useMemo(() => {
    if (!N) return null;
    const sum = (f: (r: RM) => number) => rms.reduce((t, r) => t + f(r), 0);
    const fw: FairwayTally = rms.reduce((t, r) => addFairway(t, r.fw), emptyFairway());
    const holes = sum((r) => r.hp);
    const girC = sum((r) => r.girC), girElig = sum((r) => r.girElig);
    const putts = sum((r) => r.putts), puttsN = sum((r) => r.puttsN);
    const avgToPar = sum((r) => r.toPar18) / N;
    const best = rms.reduce((b, r) => (r.toPar18 < b.toPar18 ? r : b), rms[0]);
    const byPar: Record<number, { d: number; n: number }> = { 3: { d: 0, n: 0 }, 4: { d: 0, n: 0 }, 5: { d: 0, n: 0 } };
    for (const r of rms) for (const p of [3, 4, 5]) { byPar[p].d += r.byPar[p].d; byPar[p].n += r.byPar[p].n; }
    const puttsPerHole = puttsN ? putts / puttsN : 0;
    const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 };
    for (const r of rms) for (const k of ["eagle", "birdie", "par", "bogey", "dbl"] as const) dist[k] += r.dist[k];
    const distTotal = dist.eagle + dist.birdie + dist.par + dist.bogey + dist.dbl;
    const putt1 = sum((r) => r.putt1), putt3 = sum((r) => r.putt3);
    const scrTries = sum((r) => r.scrTries), scrMade = sum((r) => r.scrMade);
    const statExcluded = sum((r) => r.statExcluded || 0);   // WS-SV — unresolved holes (putts > strokes), not counted
    return { fw, holes, girC, girElig, puttsN, avgToPar, best, byPar, puttsPerHole, puttsPerRound: puttsPerHole * 18,
      dist, distTotal, putt1, putt3, scrTries, scrMade, statExcluded };
  }, [rms, N]);

  const hasAny = allRms.length > 0;
  const src = dataSourceNote({ signedIn: !!getAccount(), syncing, syncOk, deviceOnly: getAccount() ? unassociatedGuestCount() : 0 }); // [CLEAN8]
  const hasStats = !!agg && (agg.fw.opps > 0 || agg.girElig > 0 || agg.puttsN > 0);

  // Trend: oldest→newest, last 12 rounds, normalized to par per 18.
  const trend = useMemo(() => [...rms].sort((a, b) => a.date - b.date).slice(-12), [rms]);

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" onClick={goHome} aria-label="Back to home"><ChevronLeft size={20} /></button>
        <h2>My stats</h2><span />
      </header>

      <div className="panel">
        {!hasAny && syncing && played === 0 ? (
          <div className="st-empty">
            <BarChart3 size={30} />
            <p>Loading your rounds…</p>
          </div>
        ) : !hasAny && played > 0 ? (
          <>
            <div className="st-empty">
              <BarChart3 size={30} />
              <p>Your rounds so far were team or scramble play, which count as participation but don't produce individual stats. Play an individual or best-ball round and your stats show up here.</p>
            </div>
            {renderSeed()}
          </>
        ) : !hasAny ? (
          <>
            <div className="st-empty">
              <BarChart3 size={30} />
              <p>Play a round and your stats show up here — scoring, fairways, greens and putts.{getAccount() ? " Sign-in keeps them on every device." : ""}</p>
            </div>
            {renderSeed()}
          </>
        ) : (
          <>
            {hcpStatus === "unavailable" && (
              <div className="st-unavail">Can’t confirm which rounds are settled right now — these figures may update once it reconciles. Retrying…</div>
            )}
            <div className="st-hcp">
              <div className="st-hcp-v">{hcpStatus === "unavailable" ? "n/a" : !hcpReady ? "…" : hcp ? fmtIndex(hcp.index) : "–"}</div>
              <div className="st-hcp-l"><b>GS2 estimate</b><span>{hcpStatus === "unavailable" ? "unavailable — retrying" : !hcpReady ? "calculating…" : hcp ? `unofficial · best ${hcp.used} of your last ${hcp.n} eligible` : `building — ${seed ? "" : "enter your index, or "}play ${Math.max(0, 3 - allRms.length)} more eligible round${3 - allRms.length === 1 ? "" : "s"}`}</span></div>
            </div>
            {renderSeed()}
            <FilterBar filter={filter} setFilter={setFilter} kinds={opts.kinds} courses={opts.courses} />
            {!agg ? (
              <div className="st-nomatch" role="status">
                <p>No eligible rounds match {describeFilter(filter)}.</p>
                <button className="ghostbtn st-clear" onClick={() => setFilter(DEFAULT_FILTER)}>Show all rounds</button>
              </div>
            ) : (<>
            <p className="st-sample" role="status">
              <b>{N} round{N === 1 ? "" : "s"}</b> · {agg.holes} holes{filtered ? <> · {describeFilter(filter)}</> : null}
              {allRms.length !== played ? <span className="st-sample-x"> · team and scramble rounds are participation only and never counted</span> : null}
              {agg.statExcluded > 0 ? <span className="st-sample-x sv-excl"> · {agg.statExcluded} hole{agg.statExcluded === 1 ? "" : "s"} with putts above strokes left out of the stats until fixed</span> : null}
            </p>
            <div className="st-tiles">
              {/* [CLEAN8] the round count lives once, in the sample line above (was also a "rounds" tile and in the fairway note) */}
              <div className="st-tile"><b className={agg.avgToPar > 0 ? "over" : "under"}>{fmtParF(agg.avgToPar)}</b><span>avg vs par</span></div>
              <div className="st-tile"><b className={agg.best.toPar18 > 0 ? "over" : "under"}>{fmtPar(agg.best.toPar18)}</b><span>best round</span></div>
              <div className="st-tile"><b>{hasStats && agg.puttsN ? Math.round(agg.puttsPerRound) : "–"}</b><span>putts / round</span></div>
            </div>

            {/* B5 — personal bests & highlights (eligible rounds only; nulls when there isn't data yet). */}
            {(() => {
              if (!pb || pb.rounds === 0) return null;
              const fmtWhen = (t: number) => t ? new Date(t).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "";
              const items: { label: string; val: string; sub: string }[] = [];
              if (pb.bestGross18) items.push({ label: "Best 18", val: String(pb.bestGross18.gross), sub: `${pb.bestGross18.course || "—"} · ${fmtWhen(pb.bestGross18.when)}` });
              if (pb.bestGross9) items.push({ label: "Best 9", val: String(pb.bestGross9.gross), sub: `${pb.bestGross9.course || "—"} · ${fmtWhen(pb.bestGross9.when)}` });
              if (pb.mostBirdies) items.push({ label: "Most birdies+", val: String(pb.mostBirdies.birdies + pb.mostBirdies.eagles), sub: `${pb.mostBirdies.course || "—"} · ${fmtWhen(pb.mostBirdies.when)}` });
              if (pb.firstEagle) items.push({ label: "First eagle", val: "★", sub: `${pb.firstEagle.course || "—"} · ${fmtWhen(pb.firstEagle.when)}` });
              if (!items.length) return null;
              return (
                <div className="st-section">
                  <div className="st-h">Personal bests</div>
                  <div className="st-pbs">
                    {items.map((it, i) => (
                      <div className="st-pb" key={i}><b>{it.val}</b><span className="st-pb-l">{it.label}</span><span className="st-pb-s">{it.sub}</span></div>
                    ))}
                  </div>
                </div>
              );
            })()}

            <FairwaySection fw={agg.fw} />

            {hasStats ? (
              <div className="st-section">
                <div className="st-h">Tee to green <span className="st-h-sub">greens &amp; putting</span></div>
                <div className="st-bars">
                  <div className="st-bar">
                    <div className="st-bar-top"><span>Greens in regulation</span><b>{agg.girElig ? `${Math.round((agg.girC / agg.girElig) * 100)}%` : "–"}</b></div>
                    <div className="st-track"><span style={{ width: `${agg.girElig ? (agg.girC / agg.girElig) * 100 : 0}%` }} /></div>
                    <div className="st-bar-sub">{agg.girC} of {agg.girElig}</div>
                  </div>
                  <div className="st-bar">
                    <div className="st-bar-top"><span>Putts per hole</span><b>{agg.puttsN ? agg.puttsPerHole.toFixed(2) : "–"}</b></div>
                    <div className="st-track"><span style={{ width: `${agg.puttsN ? Math.min(100, (agg.puttsPerHole / 3) * 100) : 0}%` }} /></div>
                    <div className="st-bar-sub">over {agg.puttsN} hole{agg.puttsN === 1 ? "" : "s"} tracked</div>
                  </div>
                </div>
              </div>
            ) : (
              <p className="hint" style={{ textAlign: "center", marginTop: 4 }}>During a round, tap <b>Track fairways &amp; putts</b> on the Scorecard tab (or add putts in the score editor) to unlock tee-to-green stats.</p>
            )}

            {hasStats && (agg.puttsN > 0 || agg.scrTries > 0) && (
              <div className="st-section">
                <div className="st-h">Around the green</div>
                <div className="st-bars">
                  {agg.puttsN > 0 && (
                    <div className="st-bar">
                      <div className="st-bar-top"><span>One-putt rate</span><b>{Math.round((agg.putt1 / agg.puttsN) * 100)}%</b></div>
                      <div className="st-track"><span style={{ width: `${(agg.putt1 / agg.puttsN) * 100}%` }} /></div>
                      <div className="st-bar-sub">{agg.putt1} of {agg.puttsN} holes</div>
                    </div>
                  )}
                  {agg.puttsN > 0 && (
                    <div className="st-bar">
                      <div className="st-bar-top"><span>Three-putt rate</span><b>{Math.round((agg.putt3 / agg.puttsN) * 100)}%</b></div>
                      <div className="st-track"><span className="warnbar" style={{ width: `${(agg.putt3 / agg.puttsN) * 100}%` }} /></div>
                      <div className="st-bar-sub">{agg.putt3} of {agg.puttsN} holes · lower is better</div>
                    </div>
                  )}
                  {agg.scrTries > 0 && (
                    <div className="st-bar">
                      <div className="st-bar-top"><span>Scrambling</span><b>{Math.round((agg.scrMade / agg.scrTries) * 100)}%</b></div>
                      <div className="st-track"><span style={{ width: `${(agg.scrMade / agg.scrTries) * 100}%` }} /></div>
                      <div className="st-bar-sub">par saved on {agg.scrMade} of {agg.scrTries} greens missed</div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {clubs.length > 0 && (
              <div className="st-section">
                <div className="st-h">Club distances <span className="st-h-sub">avg · your tracked shots</span></div>
                <div className="st-clubs">
                  {clubs.map((c) => (
                    <div className="st-club" key={c.club}>
                      <span className="st-club-n">{c.club}</span>
                      <div className="st-club-track"><span style={{ width: `${(c.avg / clubs[0].avg) * 100}%` }} /></div>
                      <span className="st-club-v">{c.avg}<em>{c.n} shot{c.n === 1 ? "" : "s"}</em></span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="st-section">
              <div className="st-h">Scoring by par</div>
              <div className="st-pars">
                {[3, 4, 5].map((p) => {
                  const b = agg.byPar[p]; const avg = b.n ? b.d / b.n : null;
                  return (
                    <div className="st-par" key={p}>
                      <div className="st-par-n">Par {p}</div>
                      <div className={`st-par-v ${avg != null && avg > 0 ? "over" : avg != null && avg < 0 ? "under" : ""}`}>{avg != null ? fmtParF(avg) : "–"}</div>
                      <div className="st-par-sub">{b.n ? `${b.n} played` : "none yet"}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {agg.distTotal > 0 && (
              <div className="st-section">
                <div className="st-h">Scoring <span className="st-h-sub">{agg.distTotal} holes · per round</span></div>
                <div className="st-dist">
                  {([["eagle", "Eagles+"], ["birdie", "Birdies"], ["par", "Pars"], ["bogey", "Bogeys"], ["dbl", "Doubles+"]] as const).map(([k, label]) => {
                    const c = (agg.dist as any)[k]; const pct = (c / agg.distTotal) * 100;
                    return (
                      <div className="st-drow" key={k}>
                        <span className="st-dlbl">{label}</span>
                        <div className="st-dtrack"><span className={`sd-${k}`} style={{ width: `${pct}%` }} /></div>
                        <span className="st-dval">{c}<em>{(c / N).toFixed(1)}/rd</em></span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {trend.length >= 2 && (
              <div className="st-section">
                <div className="st-h">Recent rounds <span className="st-h-sub">vs par, per 18</span></div>
                <Spark rounds={trend} />
              </div>
            )}

            </>)}
            {/* [CLEAN8] accurate local vs synchronized wording (was "Saved on this device" even when signed in and syncing) */}
            <p className="hint st-source" data-source={src.kind} style={{ textAlign: "center" }}>{src.text} 9-hole rounds are scaled to 18 so they compare fairly.</p>
          </>
        )}
      </div>
    </div></div>
  );
}

function Spark({ rounds }: { rounds: RM[] }) {
  const W = 320, H = 96, PAD = 14;
  const vals = rounds.map((r) => r.toPar18);
  const lo = Math.min(...vals, 0), hi = Math.max(...vals, 0);
  const span = Math.max(hi - lo, 1);
  const x = (i: number) => PAD + (i * (W - 2 * PAD)) / Math.max(1, rounds.length - 1);
  const y = (v: number) => PAD + ((hi - v) / span) * (H - 2 * PAD);
  const zeroY = y(0);
  const pts = rounds.map((r, i) => `${x(i).toFixed(1)},${y(r.toPar18).toFixed(1)}`).join(" ");
  return (
    <svg className="st-spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Recent rounds vs par">
      <line x1={PAD} y1={zeroY} x2={W - PAD} y2={zeroY} className="st-spark-zero" />
      <polyline className="st-spark-line" points={pts} />
      {rounds.map((r, i) => (
        <circle key={i} cx={x(i)} cy={y(r.toPar18)} r="3.5" className={`st-spark-dot ${r.toPar18 > 0 ? "over" : "under"}`} />
      ))}
    </svg>
  );
}

// ---- WS-H: filters + the full fairway experience ------------------------------------------------------
function describeFilter(f: StatsFilter): string {
  const parts: string[] = [];
  if (f.range !== "all") parts.push(RANGE_LABEL[f.range].toLowerCase());
  if (f.kind !== "all") parts.push(KIND_LABEL[f.kind].toLowerCase() + " rounds");
  if (f.course) parts.push("at " + f.course);
  return parts.length ? parts.join(", ") : "all time";
}

function FilterBar({ filter, setFilter, kinds, courses }: { filter: StatsFilter; setFilter: (f: StatsFilter) => void; kinds: KindKey[]; courses: string[] }) {
  return (
    <div className="st-filters" role="group" aria-label="Filter performance stats">
      <label className="st-fsel"><span>Dates</span>
        <select value={filter.range} onChange={(e) => setFilter({ ...filter, range: e.target.value as RangeKey })}>
          {(Object.keys(RANGE_LABEL) as RangeKey[]).map((k) => <option key={k} value={k}>{RANGE_LABEL[k]}</option>)}
        </select>
      </label>
      <label className="st-fsel"><span>Format</span>
        <select value={filter.kind} onChange={(e) => setFilter({ ...filter, kind: e.target.value as KindKey })}>
          <option value="all">{KIND_LABEL.all}</option>
          {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          {filter.kind !== "all" && !kinds.includes(filter.kind) ? <option value={filter.kind}>{KIND_LABEL[filter.kind]}</option> : null}
        </select>
      </label>
      <label className="st-fsel"><span>Course</span>
        <select value={filter.course} onChange={(e) => setFilter({ ...filter, course: e.target.value })}>
          <option value="">All courses</option>
          {courses.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
    </div>
  );
}

// STATS-CI — Off the tee, refined. One denominator (scored par 4/5 holes with a valid fairway result) for every
// percentage; spatial Left · Hit · Right layout; a "most common miss" only from MISS_SIDE_MIN misses with a recorded
// side (its own stated denominator); everything left out (not recorded, invalid entries, par 3s) is named.
function FairwaySection({ fw }: { fw: FairwayTally }) {
  const s = fairwaySummary(fw);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const t = s.tendency;
  const tendency = t.kind === "side" ? <><b>Most common miss: {t.side}</b> — {t.n} of {plural(t.of, "miss")} with a recorded side ({t.pct}%){t.unknown ? <>; {t.unknown} more without a side</> : null}.</>
    : t.kind === "even" ? <><b>No single miss side</b> — {t.each} left and {t.each} right.</>
    : t.kind === "need" ? <>Most common miss appears once {t.need} misses have a side recorded ({t.have} so far).</>
    : null;
  const notCounted = [
    s.excluded.unrecorded ? `${s.excluded.unrecorded} not recorded (not counted)` : "",
    s.excluded.invalid ? `${plural(s.excluded.invalid, "invalid entry").replace("entrys", "entries")} left out` : "",
    "par 3s excluded",
  ].filter(Boolean);
  const lhr = s.rows.filter((r) => r.k !== "miss"), unk = s.rows.find((r) => r.k === "miss")!;
  return (
    <section className="st-section st-fw" aria-labelledby="st-fw-h">
      <h3 className="st-h" id="st-fw-h">Off the tee <span className="st-h-sub">fairways · par 4s &amp; 5s</span></h3>
      {fw.opps === 0 ? (
        <p className="st-fw-none">No fairway results recorded{fw.unrecorded ? ` — ${fw.unrecorded} par 4/5 hole${fw.unrecorded === 1 ? "" : "s"} scored without one (not counted)` : ""}{fw.invalid ? ` · ${fw.invalid} invalid entr${fw.invalid === 1 ? "y" : "ies"} left out` : ""}. Mark hit, left or right on each par 4 and 5 to build this.</p>
      ) : (
        <>
          <div className="st-fw-head"><b>{s.hitPct}%</b><span>fairways hit <em>{fw.hit} of {fw.opps}</em></span></div>
          <div className="st-fw-strip" role="img" aria-label={s.rows.filter((r) => r.n).map((r) => `${r.label} ${r.pct}%`).join(", ")}>
            {s.rows.map((r) => r.n ? <span key={r.k} className={`fw-${r.k}`} style={{ width: `${(r.n / fw.opps) * 100}%` }} /> : null)}
          </div>
          <div className="st-fw-rows st-fw-lhr">
            {lhr.map((r) => (
              <div className={`st-fw-row fwr-${r.k}`} key={r.k}>
                <span className={`st-fw-sw fw-${r.k}`} aria-hidden="true" />
                <span className="st-fw-l">{r.label}</span>
                <span className="st-fw-v"><b className="st-fw-c">{r.n}</b><span className="st-fw-p">{r.pct}%</span></span>
              </div>
            ))}
          </div>
          <div className={`st-fw-row fwr-miss st-fw-unk${unk.n ? "" : " is-zero"}`}>
            <span className="st-fw-sw fw-miss" aria-hidden="true" />
            <span className="st-fw-l">{unk.label}</span>
            <span className="st-fw-v"><b className="st-fw-c">{unk.n}</b><span className="st-fw-p">{unk.pct}%</span></span>
          </div>
          {tendency && <p className={`st-fw-tend${t.kind === "need" ? " is-need" : ""}`}>{tendency}</p>}
          <p className="st-fw-n">
            <span className="st-fw-n1">Based on {fw.opps} tee shot{fw.opps === 1 ? "" : "s"} on par 4s and 5s with a fairway result · every percentage above is a share of these {fw.opps}</span>
            <span className="st-fw-n2">{notCounted.join(" · ")}</span>
          </p>
          {s.small && <p className="st-fw-small">Small sample — these percentages steady after about {SMALL_SAMPLE} holes.</p>}
        </>
      )}
    </section>
  );
}
