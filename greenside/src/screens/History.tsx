import { useMemo, useState, useEffect, useRef } from "react";
import { ChevronLeft, Flag, Users, Trophy, ChevronRight, EyeOff, Play, Share2, Plus } from "lucide-react";
import { getAccount, syncDown } from "../lib/account";
import { historyForDisplay, sourceOf, isIndividualEligible, isFinalized, type RoundRecord } from "../lib/history";
import RoundSnapshot from "../components/RoundSnapshot";

// Package A — one coherent personal golf history across GSS. Works on direct navigation (syncs on mount
// when signed in); filters by type; team-only (scramble) rounds appear as participation, never with
// fabricated individual results. Available to guests too (device rounds) — no sign-in wall to see your
// own play.

type Filter = "all" | "casual" | "outing" | "league" | "cup";

function loadRounds(): RoundRecord[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }
function saveRounds(rs: RoundRecord[]) { try { localStorage.setItem("gs:rounds", JSON.stringify(rs)); } catch { /* */ } }

// A compact, HONEST result for a row: individual rounds show gross vs par when computable; scramble shows
// "Team round"; an unfinished round shows "In progress". Never fabricates an individual score for a team ball.
// A row's result is EITHER a numeric score (with to-par) or a non-numeric STATUS. The two render
// differently (a big number vs. a compact status pill), so status text can never take the score styling.
type RowResult =
  | { kind: "score"; label: string; sub: string }
  | { kind: "status"; label: string; tone: "live" | "done" | "team" | "pending" };
function rowResult(r: RoundRecord): RowResult {
  // D-1 — a provisional managed round is the golfer's own captured copy, not an authoritative result. Show it
  // as pending so an unverified score is never presented as a confirmed outing result.
  if ((r as any).provisional) return { kind: "status", label: "Pending", tone: "pending" };
  if (!isIndividualEligible(r)) return { kind: "status", label: "Team round", tone: "team" };
  if (!isFinalized(r)) return { kind: "status", label: "In progress", tone: "live" };
  try {
    const sc = (r.scores || {})[String(r.me)] || {};
    const holes: any[] = Array.isArray(r.course) ? r.course : [];
    let gross = 0, par = 0, played = 0;
    for (const h of holes) {
      const s = sc[h.num] ?? sc[String(h.num)];
      if (s != null && s !== "") { gross += Number(s) || 0; par += Number(h.par) || 0; played++; }
    }
    if (!played) return { kind: "status", label: "Finished", tone: "done" };
    const toPar = gross - par;
    return { kind: "score", label: String(gross), sub: toPar > 0 ? `+${toPar}` : toPar < 0 ? String(toPar) : "E" };
  } catch { return { kind: "status", label: "Finished", tone: "done" }; }
}

// Clean row title: the course name, never the composed "Course · date · type" string (which duplicates the
// type badge and date shown in the meta row). Falls back gracefully.
function rowTitle(r: RoundRecord): string {
  if (r.courseName) return r.courseName;
  if (r.name) return String(r.name).split(" · ")[0];
  return "Round";
}
// Authoritative PLAY date — when the round ended, else when it was saved. NEVER r.rev (a sync revision that
// bumps on every sync, which made a November round read as the December sync date).
function rowDate(r: RoundRecord): string {
  const when = r.endedAt || r.savedAt;
  return when ? new Date(when).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
}

const typeIcon = (s: string) => (s === "cup" ? <Trophy size={14} /> : s === "outing" || s === "league" ? <Users size={14} /> : <Flag size={14} />);
const typeLabel = (s: string) => (s === "cup" ? "Ryder Cup" : s === "outing" ? "Outing" : s === "league" ? "League" : "Casual");

export default function History() {
  const [filter, setFilter] = useState<Filter>("all");
  const [syncing, setSyncing] = useState(() => !!getAccount());
  const [rev, setRev] = useState(0);
  const [detail, setDetail] = useState<RoundRecord | null>(null);  // A-01 offline scorecard being reviewed
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!getAccount()) { setSyncing(false); return; }
    let done = false;
    syncDown().finally(() => { if (!mounted.current || done) return; done = true; setSyncing(false); setRev((v) => v + 1); });
  }, []);

  const all = useMemo(() => historyForDisplay(loadRounds(), "prod"), [rev]);
  const rounds = useMemo(() => (filter === "all" ? all : all.filter((r) => sourceOf(r) === filter)), [all, filter]);
  // B5 — lifetime history pagination: render a page at a time so a golfer with hundreds of rounds (a full
  // playing history is retained, never truncated) doesn't render them all at once. Reset on filter change.
  const PAGE = 20;
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { setShown(PAGE); }, [filter]);
  const pageRounds = useMemo(() => rounds.slice(0, shown), [rounds, shown]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length, casual: 0, outing: 0, league: 0, cup: 0 };
    for (const r of all) c[sourceOf(r)] = (c[sourceOf(r)] || 0) + 1;
    return c;
  }, [all]);

  const hide = (r: RoundRecord) => {
    // Personal-history hide — does NOT delete the authoritative competition record.
    const next = loadRounds().map((x) => (x.code === r.code && String(x.me) === String(r.me) ? { ...x, hidden: true } : x));
    saveRounds(next); setRev((v) => v + 1);
  };
  // A-01 — open the OFFLINE snapshot for review (no live session needed). An in-progress round offers a
  // live "Resume"; a completed round is reviewed from its saved scorecard and can still be reopened live.
  const open = (r: RoundRecord) => { setDetail(r); };
  const resume = (r: RoundRecord) => { try { localStorage.removeItem(`gs:ended:${r.code}`); } catch { /* */ } location.hash = `#/r/${r.code}`; };
  const openLive = (r: RoundRecord) => { location.hash = `#/r/${r.code}`; };
  const goHome = () => { location.hash = ""; };

  const chips: Filter[] = ["all", "casual", "outing", "league", "cup"];

  // A-01 — offline scorecard review for one round, rendered from the stored snapshot.
  if (detail) {
    const finished = isFinalized(detail);
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head">
          <button className="backbtn" onClick={() => setDetail(null)}><ChevronLeft size={20} /></button>
          <h2 className="rd-title">{detail.name || detail.courseName || "Round"}</h2><span />
        </header>
        <div className="panel">
          <p className="hint left">{detail.courseName || "Course"}{detail.savedAt ? ` · ${new Date(detail.savedAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}` : ""}{finished ? "" : " · in progress"}</p>
          <RoundSnapshot snap={detail} />
          <div className="hist-detail-acts">
            {finished
              ? <button className="ghostbtn" onClick={() => openLive(detail)}><Share2 size={15} /> Open live view</button>
              : <button className="primary" onClick={() => resume(detail)}><Play size={15} /> Resume scoring</button>}
          </div>
        </div>
      </div></div>
    );
  }

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" onClick={goHome}><ChevronLeft size={20} /></button>
        <h2>History</h2><span />
      </header>
      <div className="panel">
        <button className="hist-import" onClick={() => { location.hash = "#/import"; }}>
          <Plus size={16} /> Add a past round — scan a scorecard or enter it
        </button>
        <div className="hist-filters">
          {chips.map((f) => ((f === "all" || counts[f] > 0) && (
            <button key={f} className={"hist-chip " + (filter === f ? "on" : "")} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : typeLabel(f)}{counts[f] ? <span className="hist-n">{counts[f]}</span> : null}
            </button>
          )))}
        </div>

        {syncing && all.length === 0 ? (
          <p className="hint left">Loading your rounds…</p>
        ) : rounds.length === 0 ? (
          <div className="hist-empty"><Flag size={26} /><p>{all.length === 0 ? "No rounds yet — play a round and it shows up here." : "No rounds of this type yet."}</p></div>
        ) : (
          <div className="hist-list">
            {pageRounds.map((r) => {
              const res = rowResult(r);
              const s = sourceOf(r);
              return (
                <div key={r.code + ":" + r.me} className="hist-row">
                  <button className="hist-main" onClick={() => open(r)}>
                    <span className="hist-row-l">
                      <span className="hist-name">{rowTitle(r)}</span>
                      <span className="hist-meta">
                        <span className={"hist-badge t-" + s}>{typeIcon(s)} {typeLabel(s)}</span>
                        {rowDate(r) ? <span className="hist-date">{rowDate(r)}</span> : null}
                      </span>
                    </span>
                    <span className="hist-row-r">
                      {res.kind === "score"
                        ? <span className="hist-score"><b>{res.label}</b><em>{res.sub}</em></span>
                        : <span className={"hist-status st-" + res.tone}>{res.label}</span>}
                      <ChevronRight size={18} className="hist-chev" />
                    </span>
                  </button>
                  <button className="hist-hide" title="Hide from my history" onClick={() => hide(r)}><EyeOff size={14} /></button>
                </div>
              );
            })}
            {rounds.length > shown && (
              <button className="hist-more" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({rounds.length - shown} older)
              </button>
            )}
          </div>
        )}
        <p className="hint left" style={{ marginTop: 14 }}>Team and scramble rounds show as participation. Hiding a round removes it from your history only — it never changes a competition's official record.</p>
      </div>
    </div></div>
  );
}
