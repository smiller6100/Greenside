import { useMemo, useState, useEffect, useRef } from "react";
import { ChevronLeft, BarChart3 } from "lucide-react";
import { roundDiffs, estimateHandicap, fmtIndex } from "../lib/golf";
import { eligibleForIndividualStats, eligibleForHandicapInput, historyForDisplay } from "../lib/history";
import { personalBests } from "../lib/highlights";
import { getAccount, syncDown, getHcpSeed, setHcpSeed } from "../lib/account";
import { unsettledRoundCodes } from "../lib/outbox";

// Your performance across every round saved on this device — no account needed. Aggregates the
// same round history the "My rounds" list shows, keyed to whoever you were in each round (snap.me).

type RM = {
  date: number; name: string; code: string; courseName: string;
  hp: number; gross: number; par: number; toPar: number; toPar18: number;
  fwHit: number; fwAtt: number; girC: number; girElig: number; putts: number; puttsN: number;
  byPar: Record<number, { d: number; n: number }>; ended: boolean;
  dist: { eagle: number; birdie: number; par: number; bogey: number; dbl: number };
  putt1: number; putt3: number; scrTries: number; scrMade: number;
};

function roundMetrics(r: any): RM | null {
  const course = r.course || []; const sc = (r.scores || {})[r.me] || {}; const st = (r.stats || {})[r.me] || {};
  let gross = 0, par = 0, hp = 0, fwHit = 0, fwAtt = 0, girC = 0, girElig = 0, putts = 0, puttsN = 0;
  let putt1 = 0, putt3 = 0, scrTries = 0, scrMade = 0;
  const byPar: Record<number, { d: number; n: number }> = { 3: { d: 0, n: 0 }, 4: { d: 0, n: 0 }, 5: { d: 0, n: 0 } };
  const dist = { eagle: 0, birdie: 0, par: 0, bogey: 0, dbl: 0 };
  for (const h of course) {
    const s = sc[h.num]; const cl = st[h.num] || {};
    if (s != null) {
      gross += s; par += h.par; hp++; const b = byPar[h.par]; if (b) { b.d += s - h.par; b.n++; }
      const rel = s - h.par;
      if (rel <= -2) dist.eagle++; else if (rel === -1) dist.birdie++; else if (rel === 0) dist.par++; else if (rel === 1) dist.bogey++; else dist.dbl++;
    }
    if (h.par >= 4 && (cl.fir === true || cl.fir === false)) { fwAtt++; if (cl.fir === true) fwHit++; }
    if (s != null && cl.putts != null) {
      girElig++; const gir = s - cl.putts <= h.par - 2; if (gir) girC++;
      if (!gir) { scrTries++; if (s <= h.par) scrMade++; } // scrambling: saved par after missing the green
    }
    if (cl.putts != null) { putts += cl.putts; puttsN++; if (cl.putts <= 1) putt1++; if (cl.putts >= 3) putt3++; }
  }
  if (hp === 0) return null;
  const norm = 18 / hp;
  return { date: r.endedAt || r.savedAt, name: r.name || r.code, code: r.code, courseName: r.courseName || "",
    hp, gross, par, toPar: gross - par, toPar18: (gross - par) * norm, fwHit, fwAtt, girC, girElig, putts, puttsN, byPar, ended: !!r.endedAt,
    dist, putt1, putt3, scrTries, scrMade };
}

const fmtPar = (n: number) => (n > 0 ? `+${Math.round(n)}` : n < 0 ? `${Math.round(n)}` : "E");
const fmtParF = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : n < 0 ? n.toFixed(1) : "E");

export default function Stats() {
  // Package A — Stats works on DIRECT navigation: if signed in, trigger the shared account sync on mount
  // and reflect it, so a golfer's history appears without visiting Home first. While a first sync is
  // pending with nothing cached, show a loading state — never a misleading "no rounds yet" empty state.
  const [syncing, setSyncing] = useState(() => !!getAccount());
  const [dataRev, setDataRev] = useState(0);
  const [seed, setSeed] = useState(getHcpSeed());
  const [editingSeed, setEditingSeed] = useState(false);
  const [seedInput, setSeedInput] = useState("");
  const [seedErr, setSeedErr] = useState("");
  const [seedBusy, setSeedBusy] = useState(false);
  // A-07 — strict validation (empty/blank never becomes 0) and honest sync status (only after confirmation).
  const saveSeed = async () => {
    const t = seedInput.trim();
    if (t === "" || t === "-" || t === "." || t === "-.") { setSeedErr("Enter your index, e.g. 12.4"); return; }
    const v = Number(t);
    if (!isFinite(v)) { setSeedErr("Enter a number, e.g. 12.4"); return; }
    if (v < -10 || v > 54) { setSeedErr("Index must be between -10 and 54"); return; }
    setSeedBusy(true); setSeedErr("");
    const s = await setHcpSeed(v);
    setSeedBusy(false);
    if (s) { setSeed(s); setEditingSeed(false); setSeedInput(""); if (getAccount() && !s.synced) setSeedErr("Saved on this device — will sync when back online."); }
    else setSeedErr("Couldn't save that index.");
  };
  const renderSeed = () => (
    <div className="st-seed">
      <span className="st-seed-info">{seed ? <>Entered index <b>{fmtIndex(seed.index)}</b> <em>golfer-reported{seed.synced === false ? " · not yet synced" : ""} · {new Date(seed.enteredAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</em></> : <>No entered index — add your current GHIN/index as a starting point.</>}</span>
      {getAccount() ? (editingSeed ? (
        <span className="st-seed-edit">
          <input className="st-seed-in" inputMode="decimal" value={seedInput} onChange={(e) => { setSeedInput(e.target.value.replace(/[^0-9.\-]/g, "")); setSeedErr(""); }} placeholder="e.g. 12.4" autoFocus />
          <button className="st-seed-save" disabled={seedBusy} onClick={saveSeed}>Save</button>
          <button className="st-seed-x" onClick={() => { setEditingSeed(false); setSeedErr(""); }}>Cancel</button>
        </span>
      ) : (
        <button className="st-seed-btn" onClick={() => { setSeedInput(seed ? String(seed.index) : ""); setEditingSeed(true); }}>{seed ? "Update" : "Enter your index"}</button>
      )) : <span className="st-seed-hint">Sign in to save your index across devices.</span>}
      {seedErr && <span className="st-seed-err">{seedErr}</span>}
    </div>
  );
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!getAccount()) { setSyncing(false); return; }
    let done = false;
    syncDown().finally(() => { if (!mounted.current || done) return; done = true; setSyncing(false); setSeed(getHcpSeed()); setDataRev((v) => v + 1); });
  }, []);

  // Individual stats + handicap derive ONLY from format-eligible, finalized, prod-env, active records
  // (scramble/team-ball are participation only and never fabricate an individual gross/FIR/GIR/putts/
  // differential). `played` counts all visible participation for the empty-state wording.
  const rawRounds = useMemo(() => { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }, [dataRev]);
  // Correction 1 (completion integrity) — a round that is NOT fully SETTLED is NOT promoted to eligible
  // statistics or the handicap input: that means a round whose scores have not reached the authoritative
  // GolfRound (un-sent, e.g. finished offline), AND a round with an UNRESOLVED CONFLICT or a REJECTED score
  // (its value isn't authoritative-confirmed). The reconciler flushes un-sent ops in the background; conflicts
  // and rejections are surfaced for the golfer to resolve. Once a round settles it drops out of this set and
  // counts normally. Polled so the screen updates live as reconciliation/resolution completes.
  const [unsettledCodes, setUnsettledCodes] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let alive = true;
    const scan = async () => { try { const codes = await unsettledRoundCodes(); if (alive) setUnsettledCodes(new Set(codes.map((c) => String(c)))); } catch { /* best-effort */ } };
    scan(); const iv = setInterval(scan, 4000);
    return () => { alive = false; clearInterval(iv); };
  }, [dataRev]);
  const settled = useMemo(() => rawRounds.filter((r: any) => !unsettledCodes.has(String(r.code))), [rawRounds, unsettledCodes]);
  const eligible = useMemo(() => eligibleForIndividualStats(settled, "prod"), [settled]);
  const played = useMemo(() => historyForDisplay(rawRounds, "prod").length, [rawRounds]);
  const rms = useMemo(() => eligible.map(roundMetrics).filter(Boolean) as RM[], [eligible]);
  // Handicap uses the STRICTER eligible set (complete individual rounds only) — the shared contract — and the
  // same settled-only gate, so an unconfirmed offline-finished round never shifts the index until it syncs.
  const hcp = useMemo(() => estimateHandicap(roundDiffs(eligibleForHandicapInput(settled, "prod"))), [settled]);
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
    const fwHit = sum((r) => r.fwHit), fwAtt = sum((r) => r.fwAtt);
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
    return { fwHit, fwAtt, girC, girElig, puttsN, avgToPar, best, byPar, puttsPerHole, puttsPerRound: puttsPerHole * 18,
      dist, distTotal, putt1, putt3, scrTries, scrMade };
  }, [rms, N]);

  const hasStats = !!agg && (agg.fwAtt > 0 || agg.girElig > 0 || agg.puttsN > 0);

  // Trend: oldest→newest, last 12 rounds, normalized to par per 18.
  const trend = useMemo(() => [...rms].sort((a, b) => a.date - b.date).slice(-12), [rms]);

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" onClick={goHome}><ChevronLeft size={20} /></button>
        <h2>My stats</h2><span />
      </header>

      <div className="panel">
        {!agg && syncing && played === 0 ? (
          <div className="st-empty">
            <BarChart3 size={30} />
            <p>Loading your rounds…</p>
          </div>
        ) : !agg && played > 0 ? (
          <>
            <div className="st-empty">
              <BarChart3 size={30} />
              <p>Your rounds so far were team or scramble play, which count as participation but don't produce individual stats. Play an individual or best-ball round and your stats show up here.</p>
            </div>
            {renderSeed()}
          </>
        ) : !agg ? (
          <>
            <div className="st-empty">
              <BarChart3 size={30} />
              <p>Play a round and your stats show up here — scoring, fairways, greens and putts.{getAccount() ? " Sign-in keeps them on every device." : ""}</p>
            </div>
            {renderSeed()}
          </>
        ) : (
          <>
            <div className="st-hcp">
              <div className="st-hcp-v">{hcp ? fmtIndex(hcp.index) : "–"}</div>
              <div className="st-hcp-l"><b>GSS estimate</b><span>{hcp ? `unofficial · best ${hcp.used} of your last ${hcp.n} eligible` : `building — ${seed ? "" : "enter your index, or "}play ${Math.max(0, 3 - N)} more eligible round${3 - N === 1 ? "" : "s"}`}</span></div>
            </div>
            {renderSeed()}
            <div className="st-tiles">
              <div className="st-tile"><b>{played}</b><span>rounds</span></div>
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

            {hasStats ? (
              <div className="st-section">
                <div className="st-h">Tee to green</div>
                <div className="st-bars">
                  <div className="st-bar">
                    <div className="st-bar-top"><span>Fairways hit</span><b>{agg.fwAtt ? `${Math.round((agg.fwHit / agg.fwAtt) * 100)}%` : "–"}</b></div>
                    <div className="st-track"><span style={{ width: `${agg.fwAtt ? (agg.fwHit / agg.fwAtt) * 100 : 0}%` }} /></div>
                    <div className="st-bar-sub">{agg.fwHit} of {agg.fwAtt}</div>
                  </div>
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
              <p className="hint" style={{ textAlign: "center", marginTop: 4 }}>Turn on <b>fairways &amp; putts</b> on the scorecard during a round to unlock tee-to-green stats.</p>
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

            <p className="hint" style={{ textAlign: "center" }}>Saved on this device — scoring normalizes 9-hole rounds to 18 so they compare fairly.</p>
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
