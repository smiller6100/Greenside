import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, BarChart3, Info, X, ArrowLeft, ArrowRight, Check, ChevronRight } from "lucide-react";
import { fmtIndex } from "../lib/golf";
import { useHandicap } from "../lib/handicap";
import { eligibleForIndividualStats, historyForDisplay, isFinalized, isIndividualEligible } from "../lib/history";
import { personalBests } from "../lib/highlights";
import { isSimulator } from "../lib/simRecord";
import { simBests, simEntries, simMetrics } from "../lib/simStats"; // Package 13 M: simulator rounds, kept apart
import { PlaceTabs, SideBySide, SimRecords, type Place } from "../components/SimBits";
import { getAccount, unassociatedGuestCount } from "../lib/account";
import { dataSourceNote } from "../lib/dataSource"; // [CLEAN8]
import { Sheet } from "../components/ui/Sheet"; // MODAL9
import { roundMetrics, filterRounds, filterOptions, isFiltered, addFairway, emptyFairway, fairwaySummary, scoringSummary, SMALL_SAMPLE, DEFAULT_FILTER, RANGE_LABEL, KIND_LABEL,
  MISS_NO_DIR, NOT_TRACKED, canonicalizeCourses, catalogIdsOf, EXCLUSION_TEXT, type RM, type StatsFilter, type RangeKey, type KindKey, type FairwayTally, type Exclusion } from "../lib/personalStats";

// Your performance across every round saved on this device (and your account, when signed in). Aggregates the same
// round history the History list shows, keyed to whoever you were in each round (snap.me).
// Per-round metrics, filters, the fairway rule and the scoring summary live in lib/personalStats (pure, unit-tested).
//
// STATS9 (Package 9 §12) — redesigned:
//   - Actual results vs estimates are separate. "Best 18" / "Best 9" and per-round averages come only from complete
//     rounds of that length. A partial round (e.g. 8 holes) feeds per-hole performance only and is named as partial.
//     Any per-18 figure built from a per-hole average is labelled "estimate" (was: an 8-hole round shown as the best
//     18-hole round, and putting scaled to 18 under "putts / round").
//   - Off the tee: a spatial Left · Hit · Right figure with one stated denominator; "Miss direction not tracked" (a
//     recorded miss with no side) and "Not tracked" (no fairway result) are named separately.
//   - Every left-out entry is listed with its round, hole and reason, and opens the round in History to correct it.
//   - Methodology sits behind an info control (a sheet with a visible X), not in paragraphs on the page.
//   Built from existing tokens only, so the Coastal/Apex design system re-skins it.

const fmtPar = (n: number) => (n > 0 ? `+${Math.round(n)}` : n < 0 ? `${Math.round(n)}` : "E");
const fmtParF = (n: number, d = 1) => { const v = Number(n.toFixed(d)); return v > 0 ? `+${v.toFixed(d)}` : v < 0 ? v.toFixed(d) : "E"; };
const fmtDay = (t: number) => (t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
const plural = (n: number, w: string, ws = w + "s") => `${n} ${n === 1 ? w : ws}`;
const parTone = (v: number | null) => (v == null ? "" : v > 0 ? "over" : v < 0 ? "under" : "");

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
  const [infoOpen, setInfoOpen] = useState(false);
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
  // individual gross/FIR/GIR/putts/differential.
  const eligible = useMemo(() => eligibleForIndividualStats(settled, "prod"), [settled]);
  const shownRounds = useMemo(() => historyForDisplay(rawRounds, "prod"), [rawRounds]);
  const played = shownRounds.filter((r) => !isSimulator(r)).length;
  // STATS9 — why there is nothing to show, honestly: rounds still in progress are not "team or scramble play".
  const inProgress = useMemo(() => shownRounds.filter((r) => !isFinalized(r) && isIndividualEligible(r)).length, [shownRounds]);
  const rawRms = useMemo(() => eligible.map(roundMetrics).filter(Boolean) as RM[], [eligible]);
  // P11 — group by canonical course identity: catalog ids are resolved through any admin merge (one fetch, cached in
  // the session); offline, rounds still group by their own id.
  const [canon, setCanon] = useState<Record<string, string>>({});
  useEffect(() => {
    const ids = catalogIdsOf(rawRms).filter((id) => !(id in canon)); if (!ids.length) return;
    let live = true;
    fetch(`/api/courses/canonical?ids=${encodeURIComponent(ids.slice(0, 200).join(","))}`).then((r) => r.json()).then((j: any) => { if (live && j && j.ok) setCanon((m) => ({ ...m, ...(j.ids || {}) })); }).catch(() => {});
    return () => { live = false; };
  }, [rawRms]); // eslint-disable-line react-hooks/exhaustive-deps
  // Outdoor (as always) unless the golfer picks otherwise; the choice only exists once a simulator round does.
  const sims = useMemo(() => simEntries(rawRounds, "prod"), [rawRounds]);
  const sb = useMemo(() => simBests(sims), [sims]);
  const [placeSel, setPlace] = useState<Place | null>(null);
  const place: Place = !sims.length ? "outdoor" : placeSel ?? (rawRms.length ? "outdoor" : "simulator");
  const outRms = useMemo(() => canonicalizeCourses(rawRms, canon), [rawRms, canon]);
  const allRms = useMemo(() => (place === "outdoor" ? outRms : place === "simulator" ? simMetrics(sims, false) : [...outRms, ...simMetrics(sims, true)]), [place, outRms, sims]);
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
    const byPar: Record<number, { d: number; n: number }> = { 3: { d: 0, n: 0 }, 4: { d: 0, n: 0 }, 5: { d: 0, n: 0 } };
    for (const r of rms) for (const p of [3, 4, 5]) { byPar[p].d += r.byPar[p].d; byPar[p].n += r.byPar[p].n; }
    const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 };
    for (const r of rms) for (const k of ["eagle", "birdie", "par", "bogey", "dbl"] as const) dist[k] += r.dist[k];
    const distTotal = dist.eagle + dist.birdie + dist.par + dist.bogey + dist.dbl;
    const putt1 = sum((r) => r.putt1), putt3 = sum((r) => r.putt3);
    const scrTries = sum((r) => r.scrTries), scrMade = sum((r) => r.scrMade);
    const excl: Exclusion[] = rms.flatMap((r) => r.excl || []).sort((a, b) => b.date - a.date || a.hole - b.hole);
    return { fw, holes, girC, girElig, putts, puttsN, byPar, dist, distTotal, putt1, putt3, scrTries, scrMade, excl, score: scoringSummary(rms) };
  }, [rms, N]);

  const hasAny = allRms.length > 0 || sims.length > 0;
  const src = dataSourceNote({ signedIn: !!getAccount(), syncing, syncOk, deviceOnly: getAccount() ? unassociatedGuestCount() : 0 }); // [CLEAN8]
  const hasStats = !!agg && (agg.fw.opps > 0 || agg.girElig > 0 || agg.puttsN > 0);

  // Trend, oldest → newest: complete 18-hole rounds (actual to-par) when there are two or more; otherwise every
  // round's average vs par PER HOLE (honest for mixed lengths — nothing is scaled to 18).
  const trend = useMemo(() => {
    const byDate = [...rms].sort((a, b) => a.date - b.date);
    const f18 = byDate.filter((r) => r.kind === "full18");
    if (f18.length >= 2) return { mode: "18" as const, rounds: f18.slice(-12) };
    return { mode: "hole" as const, rounds: byDate.slice(-12) };
  }, [rms]);

  return (
    <div className="gs"><div className="frame home s9-stats">
      <header className="dash-head">
        <button className="backbtn" onClick={goHome} aria-label="Back to home"><ChevronLeft size={20} /></button>
        <h2>My stats</h2>
        <button className="s9-info-btn" onClick={() => setInfoOpen(true)} aria-label="How these stats are counted" aria-haspopup="dialog"><Info size={19} /></button>
      </header>

      <div className="panel">
        {!hasAny && syncing && played === 0 ? (
          <div className="st-empty" role="status">
            <BarChart3 size={30} />
            <p>Loading your rounds…</p>
          </div>
        ) : !hasAny ? (
          <>
            <div className="st-empty">
              <BarChart3 size={30} />
              <p>{inProgress > 0
                ? <>{plural(inProgress, "round")} in progress. End a round when you finish and its scoring, fairways, greens and putts appear here.</>
                : played > 0
                  ? <>Your rounds so far were team or scramble play, which count as participation but don't produce individual stats. Play an individual or best-ball round and your stats show up here.</>
                  : <>Play a round and your stats show up here — scoring, fairways, greens and putts.{getAccount() ? " They follow your account to every device." : ""}</>}</p>
            </div>
            {renderSeed()}
          </>
        ) : (
          <>
            {hcpStatus === "unavailable" && (
              <div className="st-unavail">Can’t confirm which rounds are settled right now — these figures may update once it reconciles. Retrying…</div>
            )}
            {sims.length > 0 && <PlaceTabs place={place} setPlace={(p) => { setPlace(p); setFilter(DEFAULT_FILTER); }} />}
            {place !== "simulator" && <><div className="st-hcp">
              <div className="st-hcp-v">{hcpStatus === "unavailable" ? "n/a" : !hcpReady ? "…" : hcp ? fmtIndex(hcp.index) : "–"}</div>
              <div className="st-hcp-l"><b>GS2 estimate{sims.length ? " (outdoor)" : ""}</b><span>{hcpStatus === "unavailable" ? "unavailable — retrying" : !hcpReady ? "calculating…" : hcp ? `unofficial · best ${hcp.used} of your last ${hcp.n} eligible` : `building — ${seed ? "" : "enter your index, or "}play ${Math.max(0, 3 - outRms.length)} more eligible round${3 - outRms.length === 1 ? "" : "s"}`}</span></div>
            </div>
            {renderSeed()}</>}
            {place === "simulator" && <SimRecords b={sb} />}
            {place === "all" && <SideBySide out={scoringSummary(outRms)} sim={sb} />}
            {allRms.length > 0 && <FilterBar filter={filter} setFilter={setFilter} kinds={opts.kinds} courses={opts.courses} />}
            {!allRms.length ? (
              <p className="hint left" data-testid="st-noholes">{place === "outdoor" ? "No outdoor rounds yet." : "Enter scores and par hole by hole to see more here."}</p>
            ) : !agg ? (
              <div className="st-nomatch" role="status">
                <p>No eligible rounds match {describeFilter(filter, opts.courses.find((c) => c.key === filter.course)?.label)}.</p>
                <button className="ghostbtn st-clear" onClick={() => setFilter(DEFAULT_FILTER)}>Show all rounds</button>
              </div>
            ) : (<>
            <p className="st-sample" role="status">
              <b>{plural(N, "round")}</b> · {agg.holes} holes{filtered ? <> · {describeFilter(filter, opts.courses.find((c) => c.key === filter.course)?.label)}</> : null}
              {agg.score.partial.length ? <span className="st-sample-x"> · {agg.score.partial.length} partial</span> : null}
              {place === "outdoor" && allRms.length !== played ? <span className="st-sample-x"> · team and scramble rounds are participation only and never counted</span> : null}
            </p>

            {place !== "all" && <ScoringTiles s={agg.score} hasPutts={hasStats && agg.puttsN > 0} />}
            {agg.score.partial.length > 0 && <PartialNote rounds={agg.score.partial} />}
            {agg.excl.length > 0 && <Exclusions list={agg.excl} />}

            <FairwaySection fw={agg.fw} />

            {hasStats ? (
              <section className="st-section s9-card" aria-labelledby="s9-green-h">
                <h3 className="st-h" id="s9-green-h">Greens &amp; putting</h3>
                <div className="st-bars">
                  {agg.girElig > 0 && <Meter label="Greens in regulation" n={agg.girC} d={agg.girElig} sub={`${agg.girC} of ${plural(agg.girElig, "hole")}${place === "outdoor" ? " with putts" : ""}`} />}
                  {agg.puttsN > 0 && <Meter label="One-putt holes" n={agg.putt1} d={agg.puttsN} sub={`${agg.putt1} of ${agg.puttsN}`} />}
                  {agg.puttsN > 0 && <Meter label="Three-putt holes" n={agg.putt3} d={agg.puttsN} sub={`${agg.putt3} of ${agg.puttsN} · lower is better`} warn />}
                  {agg.scrTries > 0 && <Meter label="Scrambling" n={agg.scrMade} d={agg.scrTries} sub={`par saved on ${agg.scrMade} of ${plural(agg.scrTries, "green")} missed`} />}
                </div>
              </section>
            ) : (
              <p className="hint s9-hint">Track fairways &amp; putts during a round (Play tab, or the score editor) to add greens, putting and off-the-tee stats.</p>
            )}

            <section className="st-section s9-card" aria-labelledby="s9-score-h">
              <h3 className="st-h" id="s9-score-h">Scoring <span className="st-h-sub">{agg.distTotal} holes</span></h3>
              <div className="st-pars">
                {[3, 4, 5].map((p) => {
                  const b = agg.byPar[p]; const avg = b.n ? b.d / b.n : null;
                  return (
                    <div className="st-par" key={p}>
                      <div className="st-par-n">Par {p}</div>
                      <div className={`st-par-v ${parTone(avg)}`}>{avg != null ? fmtParF(avg, 2) : "–"}</div>
                      <div className="st-par-sub">{b.n ? `avg · ${b.n} played` : "none yet"}</div>
                    </div>
                  );
                })}
              </div>
              {agg.distTotal > 0 && <Distribution dist={agg.dist} total={agg.distTotal} />}
            </section>

            {place !== "all" && trend.rounds.length >= 2 && (
              <section className="st-section s9-card" aria-labelledby="s9-trend-h">
                <h3 className="st-h" id="s9-trend-h">Recent rounds <span className="st-h-sub">{trend.mode === "18" ? "18-hole rounds, vs par" : "average vs par per hole"}</span></h3>
                <Trend rounds={trend.rounds} mode={trend.mode} />
              </section>
            )}

            {(() => {
              if (place === "simulator" || !pb || pb.rounds === 0) return null;
              const fmtWhen = (t: number) => t ? new Date(t).toLocaleDateString(undefined, { month: "short", year: "numeric" }) : "";
              const items: { label: string; val: string; sub: string }[] = [];
              if (pb.mostBirdies) items.push({ label: "Most birdies+", val: String(pb.mostBirdies.birdies + pb.mostBirdies.eagles), sub: `${pb.mostBirdies.course || "—"} · ${fmtWhen(pb.mostBirdies.when)}` });
              if (pb.firstEagle) items.push({ label: "First eagle", val: "★", sub: `${pb.firstEagle.course || "—"} · ${fmtWhen(pb.firstEagle.when)}` });
              if (pb.bestGross18) items.push({ label: "Lowest 18", val: String(pb.bestGross18.gross), sub: `${pb.bestGross18.course || "—"} · ${fmtWhen(pb.bestGross18.when)}` });
              if (pb.bestGross9) items.push({ label: "Lowest 9", val: String(pb.bestGross9.gross), sub: `${pb.bestGross9.course || "—"} · ${fmtWhen(pb.bestGross9.when)}` });
              if (!items.length) return null;
              return (
                <section className="st-section" aria-labelledby="s9-pb-h">
                  <h3 className="st-h" id="s9-pb-h">{sims.length ? "Outdoor bests" : "Personal bests"} <span className="st-h-sub">all time</span></h3>
                  <div className="st-pbs">
                    {items.map((it, i) => (
                      <div className="st-pb" key={i}><b>{it.val}</b><span className="st-pb-l">{it.label}</span><span className="st-pb-s">{it.sub}</span></div>
                    ))}
                  </div>
                </section>
              );
            })()}

            {place !== "simulator" && clubs.length > 0 && (
              <section className="st-section" aria-labelledby="s9-club-h">
                <h3 className="st-h" id="s9-club-h">Club distances <span className="st-h-sub">your tracked shots</span></h3>
                <div className="st-clubs">
                  {clubs.map((c) => (
                    <div className="st-club" key={c.club}>
                      <span className="st-club-n">{c.club}</span>
                      <div className="st-club-track"><span style={{ width: `${(c.avg / clubs[0].avg) * 100}%` }} /></div>
                      <span className="st-club-v">{c.avg}<em>{plural(c.n, "shot")}</em></span>
                    </div>
                  ))}
                </div>
              </section>
            )}
            </>)}
            {/* [CLEAN8] accurate local vs synchronized wording */}
            <p className="hint st-source" data-source={src.kind}>{src.text}</p>
          </>
        )}
      </div>
      {infoOpen && <MethodSheet onClose={() => setInfoOpen(false)} />}
    </div></div>
  );
}

// ---- STATS9: scoring tiles — actual results first, estimates labelled ------------------------------------
function ScoringTiles({ s, hasPutts }: { s: ReturnType<typeof scoringSummary>; hasPutts: boolean }) {
  const f18 = s.full18, f9 = s.full9;
  // Tile 1: the scoring average. Complete 18s if any; else complete 9s; else per hole (partial rounds only).
  const avg = f18.n ? { v: fmtParF(f18.avgToPar as number), tone: parTone(f18.avgToPar), l: "avg · 18 holes", sub: `from ${plural(f18.n, "full 18", "full 18s")}` }
    : f9.n ? { v: fmtParF(f9.avgToPar as number), tone: parTone(f9.avgToPar), l: "avg · 9 holes", sub: `from ${plural(f9.n, "full 9", "full 9s")}` }
    : { v: s.perHole.toPar == null ? "–" : fmtParF(s.perHole.toPar, 2), tone: parTone(s.perHole.toPar), l: "vs par per hole", sub: `${s.perHole.holes} holes, no full 9 or 18 yet` };
  // Tile 2: best ACTUAL round — never a partial round, never scaled.
  const best = f18.best ? { v: fmtPar(f18.best.toPar), tone: parTone(f18.best.toPar), l: "best 18", sub: `${f18.best.gross} · ${fmtDay(f18.best.date)}` }
    : f9.best ? { v: fmtPar(f9.best.toPar), tone: parTone(f9.best.toPar), l: "best 9", sub: `${f9.best.gross} · ${fmtDay(f9.best.date)}` }
    : { v: "–", tone: "", l: "best round", sub: "finish 9 or 18 holes" };
  // Tile 3: putting. An actual per-18 average needs complete 18s with putts on every hole; otherwise per hole + estimate.
  const p = s.putting;
  const putt = !hasPutts || p.perHole == null ? { v: "–", l: "putts", sub: "not tracked yet" }
    : p.per18Actual != null ? { v: p.per18Actual.toFixed(1), l: "putts · 18 holes", sub: `avg of ${plural(p.per18N, "full 18", "full 18s")}` }
    : { v: p.perHole.toFixed(2), l: "putts per hole", sub: `≈ ${Math.round(p.est18 as number)} per 18 (estimate)` };
  const tiles = [avg, best, putt];
  return (
    <div className="st-tiles s9-tiles">
      {tiles.map((t, i) => (
        <div className="st-tile" key={i}><b className={(t as any).tone || ""}>{t.v}</b><span>{t.l}</span><em className="s9-tile-sub">{t.sub}</em></div>
      ))}
    </div>
  );
}

function PartialNote({ rounds }: { rounds: RM[] }) {
  return (
    <div className="s9-partial" role="note">
      <b>{rounds.length === 1 ? "Partial round" : `${rounds.length} partial`}</b>
      <span>{rounds.slice(0, 3).map((r) => `${r.hp} holes ${fmtPar(r.toPar)} · ${fmtDay(r.date)}`).join(" · ")}{rounds.length > 3 ? " · …" : ""} — counted per hole only, never as a best round.</span>
    </div>
  );
}

// Every left-out entry, named, with the way to fix it (the round opens in History, which flags the hole).
function Exclusions({ list }: { list: Exclusion[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="s9-excl">
      <button className="s9-excl-btn" aria-expanded={open} aria-controls="s9-excl-list" onClick={() => setOpen((o) => !o)}>
        <Info size={15} aria-hidden="true" /><span>{plural(list.length, "entry", "entries")} left out of the stats</span><ChevronRight size={16} className={open ? "s9-rot" : ""} aria-hidden="true" />
      </button>
      {open && (
        <ul className="s9-excl-list" id="s9-excl-list">
          {list.map((e, i) => (
            <li key={i}>
              <span><b>Hole {e.hole}</b> · {e.name} · {fmtDay(e.date)}<em>{EXCLUSION_TEXT[e.reason]}{e.reason === "putts-exceed" && e.putts != null && e.strokes != null ? ` (${e.putts} putts, ${e.strokes} strokes)` : ""}. Your score still counts; fix the entry and its stats return.</em></span>
              <button className="s9-excl-open" onClick={() => { location.hash = `#/history/${encodeURIComponent(e.code)}`; }}>Open round</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Meter({ label, n, d, sub, warn }: { label: string; n: number; d: number; sub: string; warn?: boolean }) {
  const pctV = d ? Math.round((n / d) * 100) : 0;
  return (
    <div className="st-bar s9-meter">
      <div className="st-bar-top"><span>{label}</span><b>{d ? `${pctV}%` : "–"}</b></div>
      <div className="st-track" role="img" aria-label={`${label}: ${pctV}%, ${sub}`}><span className={warn ? "warnbar" : ""} style={{ width: `${pctV}%` }} /></div>
      <div className="st-bar-sub">{sub}</div>
    </div>
  );
}

// One stacked bar (diverging around par: better than par on the left, worse on the right) + a labelled legend.
function Distribution({ dist, total }: { dist: Record<string, number>; total: number }) {
  const keys = [["eagle", "Eagle+"], ["birdie", "Birdie"], ["par", "Par"], ["bogey", "Bogey"], ["dbl", "Double+"]] as const;
  return (
    <div className="s9-dist">
      <div className="s9-dist-bar" role="img" aria-label={keys.map(([k, l]) => `${l} ${dist[k]}`).join(", ") + ` of ${total} holes`}>
        {keys.map(([k, l]) => dist[k] ? <span key={k} className={`sd-${k}`} style={{ width: `${(dist[k] / total) * 100}%` }} title={`${l}: ${dist[k]} (${Math.round((dist[k] / total) * 100)}%)`} /> : null)}
      </div>
      <ul className="s9-dist-key">
        {keys.map(([k, l]) => (
          <li key={k}><i className={`sd-${k}`} aria-hidden="true" /><span>{l}</span><b>{dist[k]}</b><em>{Math.round((dist[k] / total) * 100)}%</em></li>
        ))}
      </ul>
    </div>
  );
}

function Trend({ rounds, mode }: { rounds: RM[]; mode: "18" | "hole" }) {
  const val = (r: RM) => (mode === "18" ? r.toPar : r.toPar / r.hp);
  const fmt = (v: number) => (mode === "18" ? fmtPar(v) : fmtParF(v, 2));
  const vals = rounds.map(val);
  const lo = Math.min(...vals, 0), hi = Math.max(...vals, 0);
  const span = Math.max(hi - lo, mode === "18" ? 1 : 0.1);
  // P12E — the axis gutter is sized from the widest label it has to hold ("+108", "+1.25"), and the top / bottom
  // margins leave room for the latest round's value above or below its point, so no value is ever cut by the chart.
  const axisChars = Math.max(1, ...[hi, lo].map((v) => fmt(v).length));
  const W = 320, H = 122, PL = Math.max(34, 12 + axisChars * 6.4), PR = 12, PT = 24, PB = 26;
  const x = (i: number) => PL + (i * (W - PL - PR)) / Math.max(1, rounds.length - 1);
  const y = (v: number) => PT + ((hi - v) / span) * (H - PT - PB);
  const pts = rounds.map((r, i) => `${x(i).toFixed(1)},${y(val(r)).toFixed(1)}`).join(" ");
  const label = (r: RM) => `${fmtDay(r.date)} · ${r.name} · ${r.hp} holes · ${r.gross} (${fmtPar(r.toPar)})${mode === "hole" ? ` · ${fmtParF(r.toPar / r.hp, 2)} per hole` : ""}`;
  return (
    <figure className="s9-trend">
      <svg className="st-spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Recent rounds: ${rounds.map((r) => fmt(val(r))).join(", ")}`}>
        <line x1={PL} y1={y(0)} x2={W - PR} y2={y(0)} className="st-spark-zero" />
        <text x={PL - 6} y={y(0) + 4} className="s9-axis" textAnchor="end">E</text>
        {hi > 0 && <text x={PL - 6} y={y(hi) + 4} className="s9-axis" textAnchor="end">{fmt(hi)}</text>}
        {lo < 0 && <text x={PL - 6} y={y(lo) + 4} className="s9-axis" textAnchor="end">{fmt(lo)}</text>}
        <polyline className="st-spark-line" points={pts} />
        {rounds.map((r, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(val(r))} r="4.5" className={`st-spark-dot ${val(r) > 0 ? "over" : "under"}${r.kind === "partial" ? " s9-partial-dot" : ""}`}><title>{label(r)}</title></circle>
            <circle cx={x(i)} cy={y(val(r))} r="12" className="s9-hit"><title>{label(r)}</title></circle>
          </g>
        ))}
        {(() => {
          // The latest value sits on the side of its point the line does not arrive from (the line used to run
          // through it), and inside the chart at either extreme.
          const n = rounds.length - 1, ly = y(val(rounds[n]));
          const fromAbove = n > 0 && y(val(rounds[n - 1])) < ly;
          return <text x={n > 0 ? x(n) + 4 : x(n) + 10} y={fromAbove ? ly + 18 : ly - 10} className="s9-axis s9-last" textAnchor={n > 0 ? "end" : "start"}>{fmt(val(rounds[n]))}</text>;
        })()}
      </svg>
      <div className="sr-only"><table><caption>Recent rounds</caption><thead><tr><th>Date</th><th>Course</th><th>Holes</th><th>Score</th><th>Vs par</th></tr></thead>
        <tbody>{rounds.map((r, i) => <tr key={i}><td>{fmtDay(r.date)}</td><td>{r.name}</td><td>{r.hp}</td><td>{r.gross}</td><td>{fmtPar(r.toPar)}</td></tr>)}</tbody></table></div>
    </figure>
  );
}

// ---- WS-H: filters --------------------------------------------------------------------------------------
function describeFilter(f: StatsFilter, courseLabel?: string): string {
  const parts: string[] = [];
  if (f.range !== "all") parts.push(RANGE_LABEL[f.range].toLowerCase());
  if (f.kind !== "all") parts.push(KIND_LABEL[f.kind].toLowerCase() + " rounds");
  if (f.course) parts.push("at " + (courseLabel || "one course"));
  return parts.length ? parts.join(", ") : "all time";
}

function FilterBar({ filter, setFilter, kinds, courses }: { filter: StatsFilter; setFilter: (f: StatsFilter) => void; kinds: KindKey[]; courses: { key: string; label: string }[] }) {
  return (
    <div className="st-filters" role="group" aria-label="Filter performance stats">
      <label className="st-fsel"><span>Dates</span>
        <select value={filter.range} onChange={(e) => setFilter({ ...filter, range: e.target.value as RangeKey })}>
          {(Object.keys(RANGE_LABEL) as RangeKey[]).map((k) => <option key={k} value={k}>{RANGE_LABEL[k]}</option>)}
        </select>
      </label>
      {kinds.length > 0 && <label className="st-fsel"><span>Format</span>
        <select value={filter.kind} onChange={(e) => setFilter({ ...filter, kind: e.target.value as KindKey })}>
          <option value="all">{KIND_LABEL.all}</option>
          {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          {filter.kind !== "all" && !kinds.includes(filter.kind) ? <option value={filter.kind}>{KIND_LABEL[filter.kind]}</option> : null}
        </select>
      </label>}
      <label className="st-fsel"><span>Course</span>
        <select value={filter.course} onChange={(e) => setFilter({ ...filter, course: e.target.value })}>
          <option value="">All courses</option>
          {courses.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
        </select>
      </label>
    </div>
  );
}

// ---- Off the tee ------------------------------------------------------------------------------------------
// One denominator (scored par 4/5 holes with a valid fairway result) for every percentage; spatial Left · Hit · Right;
// "Miss direction not tracked" (recorded miss, no side) is its own row; "Not tracked" (no result) is named and never
// counted; a "most common miss" only from MISS_SIDE_MIN misses with a recorded side. Results only — no shot
// trajectories or GPS are implied.
function FairwaySection({ fw }: { fw: FairwayTally }) {
  const s = fairwaySummary(fw);
  const t = s.tendency;
  const tendency = t.kind === "side" ? <><b>Most common miss: {t.side}</b> — {t.n} of {plural(t.of, "miss", "misses")} with a direction ({t.pct}%){t.unknown ? <>; {t.unknown} more without one</> : null}.</>
    : t.kind === "even" ? <><b>No single miss side</b> — {t.each} left and {t.each} right.</>
    : t.kind === "need" ? <>Most common miss appears once {t.need} misses have a direction ({t.have} so far).</>
    : null;
  const notCounted = [
    s.excluded.unrecorded ? `${NOT_TRACKED}: ${s.excluded.unrecorded}` : "",
    s.excluded.invalid ? `${plural(s.excluded.invalid, "entry", "entries")} left out` : "",
    "par 3s excluded",
  ].filter(Boolean);
  const row = (k: "left" | "hit" | "right") => s.rows.find((r) => r.k === k)!;
  const unk = s.rows.find((r) => r.k === "miss")!;
  const Icon = { left: ArrowLeft, hit: Check, right: ArrowRight };
  return (
    <section className="st-section st-fw s9-card" aria-labelledby="st-fw-h">
      <h3 className="st-h" id="st-fw-h">Off the tee <span className="st-h-sub">par 4s &amp; 5s</span></h3>
      {fw.opps === 0 ? (
        <p className="st-fw-none">No fairway results yet{fw.unrecorded ? ` — ${NOT_TRACKED.toLowerCase()} on ${plural(fw.unrecorded, "par 4/5 hole")}` : ""}{fw.invalid ? ` · ${plural(fw.invalid, "entry", "entries")} left out` : ""}. Mark left, hit or right on each par 4 and 5.</p>
      ) : (
        <>
          <div className="st-fw-head"><b>{s.hitPct}%</b><span>fairways hit <em>{fw.hit} of {fw.opps}</em></span></div>
          <div className="st-fw-strip" role="img" aria-label={s.rows.filter((r) => r.n).map((r) => `${r.label} ${r.pct}%`).join(", ")}>
            {s.rows.map((r) => r.n ? <span key={r.k} className={`fw-${r.k}`} style={{ width: `${(r.n / fw.opps) * 100}%` }} title={`${r.label}: ${r.n} (${r.pct}%)`} /> : null)}
          </div>
          <div className="st-fw-rows st-fw-lhr">
            {(["left", "hit", "right"] as const).map((k) => { const r = row(k); const I = Icon[k]; return (
              <div className={`st-fw-row fwr-${k}`} key={k}>
                <span className={`st-fw-sw fw-${k}`} aria-hidden="true"><I size={13} strokeWidth={3} /></span>
                <span className="st-fw-l">{r.label}</span>
                <span className="st-fw-v"><b className="st-fw-c">{r.n}</b><span className="st-fw-p">{r.pct}%</span></span>
              </div>
            ); })}
          </div>
          <div className={`st-fw-row fwr-miss st-fw-unk${unk.n ? "" : " is-zero"}`}>
            <span className="st-fw-sw fw-miss" aria-hidden="true" />
            <span className="st-fw-l">{MISS_NO_DIR}</span>
            <span className="st-fw-v"><b className="st-fw-c">{unk.n}</b><span className="st-fw-p">{unk.pct}%</span></span>
          </div>
          {tendency && <p className={`st-fw-tend${t.kind === "need" ? " is-need" : ""}`}>{tendency}</p>}
          <p className="st-fw-n">
            <span className="st-fw-n1">Based on {fw.opps} tee shot{fw.opps === 1 ? "" : "s"} on par 4s and 5s with a result</span>
            <span className="st-fw-n2">{notCounted.join(" · ")}</span>
          </p>
          {s.small && <p className="st-fw-small">Small sample — steadies after about {SMALL_SAMPLE} holes.</p>}
        </>
      )}
    </section>
  );
}

// ---- Methodology, behind the info control (MODAL9 rules: visible 44px X labelled "Close", Escape, focus returns to
// the opener, closing performs no action) ---------------------------------------------------------------------
function MethodSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="How your stats are counted" onClose={() => { onClose(); }} backdropClassName="modal s9-modal" className="sheet s9-sheet" headClassName="s9-sheet-hd" closeClassName="s9-close">
        <dl className="s9-method">
          <dt>Which rounds</dt><dd>Finished rounds you played with your own ball. Team-ball formats (scramble, foursomes), provisional and hidden rounds are left out.</dd>
          <dt>Actual vs estimate</dt><dd>Averages and bests come only from complete 18- or 9-hole rounds. A partial round counts per hole and is never shown as a round result. A figure marked "estimate" is a per-hole average × 18.</dd>
          <dt>Off the tee</dt><dd>Par 4s and 5s with a scored hole and a fairway result. "{MISS_NO_DIR}" is a recorded miss with no side; "{NOT_TRACKED}" means no result was entered — never counted as a miss. These are your recorded results only, not shot tracking.</dd>
          <dt>Greens &amp; putting</dt><dd>Holes with putts recorded. A green in regulation is strokes minus putts at or below par minus two.</dd>
          <dt>Left-out entries</dt><dd>Putts above strokes, or a fairway result on an unscored hole. The score still counts; open the round from the list to fix it.</dd>
        </dl>
    </Sheet>
  );
}
