import { useMemo, useState, useEffect, useRef } from "react";
import { ChevronLeft, Flag, Users, Trophy, ChevronRight, EyeOff, Play, Share2, Plus, MapPin } from "lucide-react";
import { getAccount, syncDown } from "../lib/account";
import { historyForDisplay, sourceOf, isIndividualEligible, isFinalized, hasUsablePar, fmtPlayedDate, playedAtOf, revisionOf, type RoundRecord } from "../lib/history";
import RoundSnapshot from "../components/RoundSnapshot";
import CupRecordDetail, { CupRowMeta } from "../components/cup/CupRecordDetail"; // WS-CUPSTATS
import { withCupRecords, hideCupRecord, refreshCupRecords } from "../lib/cupHistory";
import { isCupRecord } from "../lib/cupRecords";
import { useMediaQuery } from "../lib/useScrollLock"; // [DESK8] #24 list + detail side by side on desktop
import { DESK_QUERY } from "../lib/deskNav";

// Package A — one coherent personal golf history across GSS. Works on direct navigation (syncs on mount
// when signed in); filters by type; team-only (scramble) rounds appear as participation, never with
// fabricated individual results. Available to guests too (device rounds) — no sign-in wall to see your
// own play.

type Filter = "all" | "casual" | "import" | "outing" | "league" | "cup" | "tournament";

function loadRounds(): RoundRecord[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }
function saveRounds(rs: RoundRecord[]) { try { localStorage.setItem("gs:rounds", JSON.stringify(rs)); } catch { /* */ } }

// A compact, HONEST result for a row: individual rounds show gross vs par when computable; scramble shows
// "Team round"; an unfinished round shows "In progress". Never fabricates an individual score for a team ball.
// A row result can carry BOTH a numeric score AND a status (they are not mutually exclusive): a finished
// round shows its score; an in-progress round shows its recorded progress (holes) with an "In progress"
// badge, never a fabricated figure. To-par is shown ONLY when par is reliable for every played hole.
type RowResult = {
  gross?: string;                                            // valid gross, when individual-eligible with played holes
  toPar?: string;                                            // only when par is reliable for the played holes
  status?: { label: string; tone: "live" | "done" | "team" | "pending" };
  holes?: number;                                            // holes recorded (progress for unfinished rounds)
};
function rowResult(r: RoundRecord): RowResult {
  // D-1 — a provisional managed round is the golfer's own captured copy, not an authoritative result.
  if ((r as any).provisional) return { status: { label: "Pending", tone: "pending" } };
  // Never fabricate an individual score from a team ball.
  if (!isIndividualEligible(r)) return { status: { label: "Team round", tone: "team" } };

  const sc = (r.scores || {})[String(r.me)] || {};
  const holes: any[] = Array.isArray(r.course) ? r.course : [];
  // Validate every value: ignore blanks AND invalid entries (never silently coerce an invalid score to 0).
  let gross = 0, par = 0, played = 0, parHoles = 0;
  for (const h of holes) {
    const raw = sc[h.num] ?? sc[String(h.num)];
    if (raw == null || raw === "") continue;
    const sv = Number(raw);
    if (!Number.isFinite(sv) || sv <= 0) continue;
    gross += sv; played++;
    const pv = Number(h.par);
    if (Number.isFinite(pv) && pv > 0) { par += pv; parHoles++; }
  }
  // To-par is valid only when par is usable for this round AND known for every played hole.
  const parReliable = hasUsablePar(r) && played > 0 && parHoles === played && par > 0;
  const toPar = parReliable ? gross - par : null;
  const toParTxt = toPar == null ? undefined : toPar > 0 ? `+${toPar}` : toPar < 0 ? String(toPar) : "E";

  if (isFinalized(r)) {
    if (played > 0) return { gross: String(gross), toPar: toParTxt };         // gross; to-par only when valid
    return { status: { label: "Finished", tone: "done" } };                    // finished with no recorded score
  }
  // Unfinished: show recorded progress (holes), not merely "In progress".
  return { status: { label: "In progress", tone: "live" }, holes: played > 0 ? played : undefined };
}

// Clean row title: the course name, never the composed "Course · date · type" string (which duplicates the
// type badge and date shown in the meta row). Falls back gracefully.
function rowTitle(r: RoundRecord): string {
  // A tournament round is titled by the TOURNAMENT (its identity); the course goes in the meta line.
  if (isCupRecord(r) && (r as any).cup?.name) return String((r as any).cup.name); // WS-CUPSTATS: titled by the Cup
  const tn = (r as any).tournament;
  if (tn?.name) return tn.rounds > 1 ? `${tn.name} · Round ${tn.round}` : String(tn.name);
  if (r.courseName) return r.courseName;
  if (r.name) return String(r.name).split(" · ")[0];
  return "Round";
}
// Authoritative PLAY date. Prefer a real played/started date when a record carries one (imports, managed
// events may), then the finalized time, then the client save time. NEVER r.rev (a sync revision that bumps
// on every sync — that made a November round read as its December sync date). No stored data is rewritten.
function rowDate(r: RoundRecord): string { return fmtPlayedDate(r, "short"); }
// Holes in this round's course layout (9 / 18), for the card metadata.
function holeCount(r: RoundRecord): number { return Array.isArray(r.course) ? r.course.length : 0; }

const typeIcon = (s: string) => (s === "cup" || s === "tournament" ? <Trophy size={14} /> : s === "outing" || s === "league" ? <Users size={14} /> : <Flag size={14} />);
const typeLabel = (s: string) => (s === "tournament" ? "Tournament" : s === "cup" ? "Ryder Cup" : s === "outing" ? "Outing" : s === "league" ? "League" : s === "import" ? "Imported" : "Casual");

export default function History() {
  const [filter, setFilter] = useState<Filter>("all");
  const [syncing, setSyncing] = useState(() => !!getAccount());
  const [rev, setRev] = useState(0);
  const [detail, setDetail] = useState<RoundRecord | null>(null);  // A-01 offline scorecard being reviewed
  const wide = useMediaQuery(DESK_QUERY); // [DESK8] >= 1024 px: the review opens beside the list instead of replacing it
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!getAccount()) { setSyncing(false); return; }
    let done = false;
    syncDown().finally(() => { if (!mounted.current || done) return; done = true; setSyncing(false); setRev((v) => v + 1); });
  }, []);
  // WS-CUPSTATS — the golfer's Ryder Cup matches (seat or account), merged through the same record pipeline.
  // PERF8 (CLS) — the first time this device fetches its Ryder Cup records (it knows a Cup but has none cached yet),
  // the newest card can arrive just after first paint and push every round down (CLS 0.101). Keep the list laid out
  // but invisible until that first answer, for at most 350 ms: nothing moves, and later visits (records cached, or
  // the server says Cup history is off) never wait.
  const [cupHold, setCupHold] = useState(() => { try { return JSON.parse(localStorage.getItem("gs:cups") || "[]").length > 0 && localStorage.getItem("gs:cuprec:on") !== "0" && withCupRecords([]).length === 0; } catch { return false; } });
  useEffect(() => {
    const t = setTimeout(() => setCupHold(false), 350);
    refreshCupRecords().then((ch) => { if (ch && mounted.current) setRev((v) => v + 1); }).catch(() => {}).finally(() => { if (mounted.current) setCupHold(false); });
    return () => clearTimeout(t);
  }, []);

  // PREMIUM (PA-13) — the list showed PLAY dates but was ordered by sync revision, so a round synced later read
  // out of date order ("Dec 16" above "Dec 17"). Unfinished rounds stay on top (the natural next action is to
  // resume them); everything else is newest play date first. Ties fall back to the revision order.
  const all = useMemo(() => {
    const base = historyForDisplay(withCupRecords(loadRounds()), "prod");
    const key = (r: RoundRecord) => playedAtOf(r) ?? revisionOf(r);
    return base.map((r, i) => ({ r, i })).sort((a, b) => (Number(isFinalized(a.r)) - Number(isFinalized(b.r))) || (key(b.r) - key(a.r)) || (a.i - b.i)).map((x) => x.r);
  }, [rev]);
  const rounds = useMemo(() => (filter === "all" ? all : all.filter((r) => sourceOf(r) === filter)), [all, filter]);
  // B5 — lifetime history pagination: render a page at a time so a golfer with hundreds of rounds (a full
  // playing history is retained, never truncated) doesn't render them all at once. Reset on filter change.
  const PAGE = 20;
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { setShown(PAGE); }, [filter]);
  const pageRounds = useMemo(() => rounds.slice(0, shown), [rounds, shown]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length, casual: 0, import: 0, outing: 0, league: 0, cup: 0, tournament: 0 };
    for (const r of all) c[sourceOf(r)] = (c[sourceOf(r)] || 0) + 1;
    return c;
  }, [all]);

  const hide = (r: RoundRecord) => {
    // Personal-history hide — does NOT delete the authoritative competition record.
    if (isCupRecord(r)) { hideCupRecord(r); setRev((v) => v + 1); return; }
    const next = loadRounds().map((x) => (x.code === r.code && String(x.me) === String(r.me) ? { ...x, hidden: true } : x));
    saveRounds(next); setRev((v) => v + 1);
  };
  // A-01 — open the OFFLINE snapshot for review (no live session needed). An in-progress round offers a
  // live "Resume"; a completed round is reviewed from its saved scorecard and can still be reopened live.
  // WS-H — focus restoration: returning from a round's review puts focus back on that round's card (not the top
  // of the page), and opening a review moves focus to its heading.
  const lastOpened = useRef<string | null>(null);
  const open = (r: RoundRecord) => { lastOpened.current = r.code + ":" + r.me; setDetail(r); };
  const closeDetail = () => { setDetail(null); };
  useEffect(() => {
    if (detail) { setTimeout(() => (document.querySelector(".rd-title") as HTMLElement | null)?.focus(), 0); return; }
    const id = lastOpened.current; if (!id) return;
    setTimeout(() => (document.querySelector(`[data-rid="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus(), 0);
  }, [detail]);
  // STATS9 — deep link #/history/<code>: Stats' "Open round" (the correction path for a left-out entry) opens that
  // round's review directly. The hash is reset to #/history so Back from the review shows the list.
  useEffect(() => {
    const m = /^#\/history\/([^/?]+)/.exec(location.hash); if (!m) return;
    const code = decodeURIComponent(m[1]); const r = all.find((x) => x.code === code);
    if (r) { open(r); try { history.replaceState(null, "", location.pathname + location.search + "#/history"); } catch { /* */ } }
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const resume = (r: RoundRecord) => { try { localStorage.removeItem(`gs:ended:${r.code}`); } catch { /* */ } location.hash = `#/r/${r.code}`; };
  const openLive = (r: RoundRecord) => { location.hash = `#/r/${r.code}`; };
  const goHome = () => { location.hash = ""; };

  // WS-H — imported rounds get their own label + chip (they used to read "Casual" and had no filter).
  const chips: Filter[] = ["all", "casual", "import", "outing", "league", "cup", "tournament"];

  // A-01 — offline scorecard review for one round, rendered from the stored snapshot.
  // [DESK8] the review body is shared by the phone (full screen) and desktop (beside the list) layouts.
  const detailPanel = (detail: RoundRecord) => {
    const finished = isFinalized(detail);
    return (
        <div className="panel">
          {/* PREMIUM (PA-14) — titled like its History row (a synced round's internal name, e.g. "Finished Round",
              no longer replaces the course); the course is not repeated when it already is the title. */}
          <p className="hint left">{[rowTitle(detail) !== detail.courseName ? (detail.courseName || null) : null, fmtPlayedDate(detail, "long") || null, finished ? null : "in progress"].filter(Boolean).join(" · ")}</p>
          {isCupRecord(detail) ? <CupRecordDetail snap={detail} /> : <RoundSnapshot snap={detail} />}
          <div className="hist-detail-acts">
            {/* P3 — later catalog association for a round imported without a course (scores keep their hole numbers). */}
            {(detail as any).imported && !(detail as any).courseId && <button className="primary" onClick={() => { location.hash = "#/import/attach/" + detail.code; }}><MapPin size={15} /> Attach the course</button>}
            {isCupRecord(detail) ? <button className="ghostbtn" onClick={() => { location.hash = "#/cup/" + (detail as any).cup.code; }}><Trophy size={15} /> Open the Cup</button>
              : finished
              ? <button className="ghostbtn" onClick={() => openLive(detail)}><Share2 size={15} /> Open live view</button>
              : <button className="primary" onClick={() => resume(detail)}><Play size={15} /> Resume scoring</button>}
          </div>
        </div>
    );
  };
  if (detail && !wide) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head">
          <button className="backbtn" onClick={closeDetail} aria-label="Back to history"><ChevronLeft size={20} /></button>
          <h2 className="rd-title" tabIndex={-1}>{rowTitle(detail)}</h2><span />
        </header>
        {detailPanel(detail)}
      </div></div>
    );
  }

  return (
    <div className="gs"><div className={"frame home" + (wide ? " hist-wide" : "")}>
      <header className="dash-head">
        <button className="backbtn" onClick={goHome} aria-label="Back to home"><ChevronLeft size={20} /></button>
        <h2>History</h2><span />
      </header>
      <div className={wide ? "hist-split" : undefined}>{/* [DESK8] desktop: list | review */}
      <div className="panel">
        <button className="hist-import" onClick={() => { location.hash = "#/import"; }}>
          <Plus size={16} /> Add a past round — scan your finished card or enter it
        </button>
        <div className="hist-filters">
          {chips.map((f) => ((f === "all" || counts[f] > 0) && (
            <button key={f} className={"hist-chip " + (filter === f ? "on" : "")} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : typeLabel(f)}{counts[f] ? <span className="hist-n">{counts[f]}</span> : null}
            </button>
          )))}
        </div>

        {syncing && all.length === 0 ? (
          <p className="hint left">Loading your rounds…</p>
        ) : rounds.length === 0 ? (
          <div className="hist-empty"><Flag size={26} /><p>{all.length === 0 ? "No rounds yet — play a round and it shows up here." : "No rounds of this type yet."}</p></div>
        ) : (
          <div className="hist-list" style={cupHold ? { visibility: "hidden" } : undefined} aria-busy={cupHold || undefined}>
            {pageRounds.map((r) => {
              const res = rowResult(r);
              const s = sourceOf(r);
              return (
                <div key={r.code + ":" + r.me} className={"hist-card" + (wide && detail && detail.code === r.code && detail.me === r.me ? " on" : "")}>
                  <button className="hist-open" data-rid={r.code + ":" + r.me} onClick={() => open(r)}>
                    <span className="hist-card-top">
                      <span className="hist-name">{rowTitle(r)}</span>
                      <span className="hist-meta">
                        <span className={"hist-badge t-" + s}>{typeIcon(s)} {typeLabel(s)}</span>
                        {rowDate(r) ? <span className="hist-date">{rowDate(r)}</span> : null}
                        {(r as any).tournament?.name && r.courseName ? <span className="hist-holes-meta">{r.courseName}</span> : null}
                        {isCupRecord(r) && (r as any).cup ? <CupRowMeta cup={(r as any).cup} /> : null}
                        {holeCount(r) ? <span className="hist-holes-meta">{holeCount(r)} holes</span> : null}
                      </span>
                    </span>
                    <span className="hist-card-bot">
                      <span className="hist-result">
                        {res.gross ? <span className="hist-score"><b>{res.gross}</b>{res.toPar ? <em>{res.toPar}</em> : null}</span> : null}
                        {res.status ? <span className={"hist-status st-" + res.status.tone}>{res.status.label}</span> : null}
                        {res.holes ? <span className="hist-holes">{res.holes} holes played</span> : null}
                      </span>
                      <ChevronRight size={18} className="hist-chev" />
                    </span>
                  </button>
                  <button className="hist-hide" title="Hide from my history" onClick={() => hide(r)} aria-label="Hide from my history"><EyeOff size={15} /></button>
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
      {wide && (
        <section className="hist-aside" aria-label="Round review">
          {detail ? <>
            <header className="hist-aside-h"><h2 className="rd-title" tabIndex={-1}>{rowTitle(detail)}</h2><button className="ghostbtn sm" onClick={closeDetail} aria-label="Close the review">Close</button></header>
            {detailPanel(detail)}
          </> : <div className="hist-aside-empty"><Flag size={24} /><p>Select a round to review its scorecard.</p></div>}
        </section>
      )}
      </div>
    </div></div>
  );
}
