import { holesFor } from "../lib/teeCat";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { useMemo, useState, useEffect, useRef } from "react";
import { ChevronLeft, Flag, Users, Trophy, ChevronRight, Pencil, Trash2, RotateCcw, Play, Share2, Plus, MapPin, ChevronDown, CalendarPlus } from "lucide-react";
import { getAccount, rereadAccount, syncDown, deleteRound, restoreRound, listDeletedRounds, setRoundPlayedDate, roundCardInfo, correctRoundCard, type CardInfo } from "../lib/account";
import CoursePicker, { type CoursePick } from "../components/CoursePicker";
import { askConfirm } from "../components/ui/ask9";
import { Sheet } from "../components/ui/Sheet";
import { whyNotInHandicap, historyForDisplay, sourceOf, playedAsOf, isIndividualEligible, isFinalized, hasUsablePar, fmtPlayedDate, playedAtOf, revisionOf, type RoundRecord } from "../lib/history";
import RoundSnapshot from "../components/RoundSnapshot";
import RoundReport from "../components/RoundReport"; // Package 16
import { invitePlay } from "../lib/plays"; // P13-K
import CupRecordDetail, { CupRowMeta } from "../components/cup/CupRecordDetail"; // WS-CUPSTATS
import { withCupRecords, hideCupRecord, refreshCupRecords } from "../lib/cupHistory";
import { isCupRecord } from "../lib/cupRecords";
import { useMediaQuery } from "../lib/useScrollLock"; // [DESK8] #24 list + detail side by side on desktop
import { DESK_QUERY } from "../lib/deskNav";
import { isSimulator, isSimTotalOnly, openSim } from "../lib/simRecord"; // Package 13 M: simulator rounds
import { SimDetail, SimIcon, TotalCard } from "../components/SimBits";
import { isRoundTotal, withTypedPar } from "../lib/pastCard";

// Package A — one coherent personal golf history across GSS. Works on direct navigation (syncs on mount
// when signed in); filters by type; team-only (scramble) rounds appear as participation, never with
// fabricated individual results. Available to guests too (device rounds) — no sign-in wall to see your
// own play.

type Filter = "all" | "outdoor" | "simulator" | "casual" | "import" | "outing" | "league" | "cup" | "tournament";

function loadRounds(): RoundRecord[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }

// P12 §5 — what the golfer may do with a round, decided in one place.
//   own everyday round (played in GS2 or entered / scanned): EDIT and DELETE;
//   a round still in progress: DISCARD (the same recoverable delete, worded for what it is);
//   a round shared with other players: removed from MY history only (theirs is untouched);
//   a competition round (outing / league / tournament / Ryder Cup): no personal edit (the organizer corrects the
//     official card); it can be removed from MY history, which never changes the competition's results.
type RoundKind = "own" | "shared" | "unfinished" | "competition";
function kindOf(r: RoundRecord): RoundKind {
  const s = sourceOf(r);
  if (isCupRecord(r) || s === "outing" || s === "league" || s === "tournament" || s === "cup" || (r as any).provisional) return "competition";
  if (!isFinalized(r)) return "unfinished";
  return Array.isArray(r.players) && r.players.length > 1 && s !== "import" ? "shared" : "own";
}
const canEdit = (r: RoundRecord) => kindOf(r) !== "competition";
function deleteCopy(r: RoundRecord): { title: string; msg: string; confirm: string; label: string } {
  const k = kindOf(r), d = rowDate(r), name = rowTitle(r) + (d ? ` (${d})` : ""); const keep = "You can restore it from Recently deleted for 30 days.";
  if (k === "unfinished") return { label: "Discard round", title: "Discard this round?", confirm: "Discard round", msg: `${name} leaves your history and Home on all your devices, and never counts in your stats.${Array.isArray(r.players) && r.players.length > 1 ? " Other players keep the round." : ""} ${keep}` };
  if (k === "shared") return { label: "Remove from my history", title: "Remove this round from your history?", confirm: "Remove round", msg: `${name} leaves your history, stats and handicap estimate on all your devices. The other players keep their own record of it. ${keep}` };
  if (k === "competition") return { label: "Remove from my history", title: "Remove this from your history?", confirm: "Remove", msg: `${name} leaves your personal history only. The competition's official results are not changed.${isCupRecord(r) ? "" : " " + keep}` };
  return { label: "Delete round", title: "Delete this round?", confirm: "Delete round", msg: `${name} leaves your history${isSimulator(r) ? " and simulator statistics" : ", stats and handicap estimate"} on all your devices. ${keep}` };
}
const isoOf = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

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
  of?: number;                                               // finished short of the card: "8 of 18 holes" beside the gross
};
function rowResult(r: RoundRecord): RowResult {
  // D-1 — a provisional managed round is the golfer's own captured copy, not an authoritative result.
  if ((r as any).provisional) return { status: { label: "Pending", tone: "pending" } };
  // Never fabricate an individual score from a team ball.
  if (!isIndividualEligible(r)) return { status: { label: "Team round", tone: "team" } };

  if (isSimTotalOnly(r) || isRoundTotal(r)) { const { gross, par } = (r as any).sim || (r as any).totalOnly; const d = par == null ? null : gross - par; return { gross: String(gross), toPar: d == null ? undefined : d > 0 ? `+${d}` : d < 0 ? String(d) : "E", status: { label: "Total only", tone: "done" } }; }
  const sc = (r.scores || {})[String(r.me)] || {};
  const holes: any[] = Array.isArray(r.course) ? holesFor<any>(r as any, String(r.me)) : []; // tee categories: the golfer's own par row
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
    // PREMIUM — a round ended early used to read "33 +1" beside "18 holes": a figure with nothing saying it covers 8 holes.
    if (played > 0) return { gross: String(gross), toPar: toParTxt, ...(played < holes.length ? { holes: played, of: holes.length } : {}) };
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
function holeCount(r: RoundRecord): number { return isSimulator(r) ? (r as any).sim.holes : isRoundTotal(r) ? (r as any).totalOnly.holes : Array.isArray(r.course) ? r.course.length : 0; }

const typeIcon = (s: string) => (s === "simulator" ? <SimIcon /> : s === "cup" || s === "tournament" ? <Trophy size={14} /> : s === "outing" || s === "league" ? <Users size={14} /> : <Flag size={14} />);
const typeLabel = (s: string) => (s === "simulator" ? "Simulator" : s === "outdoor" ? "Outdoor" : s === "tournament" ? "Tournament" : s === "cup" ? "Ryder Cup" : s === "outing" ? "Outing" : s === "league" ? "League" : s === "import" ? "Imported" : "Casual");

// P13-K — a new plan for the same golfers at the same course. Names only: the round keeps no account ids.
const playAgain = (r: any) => invitePlay({ people: (r.players || []).filter((p: any) => p.id !== r.me && String(p.name || "").trim()).slice(0, 23).map((p: any) => ({ name: String(p.name).trim() })), course: r.courseName ? { id: r.courseId || null, name: r.courseName, where: r.courseWhere || "", lat: r.lat ?? null, lng: r.lng ?? null } : null, holes: (r.course || []).length === 9 ? 9 : 18 });
export default function History({ hash = "" }: { hash?: string }) {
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
  useRefresh(async () => { const d = await rereadAccount(); if (d && mounted.current) setRev((v) => v + 1); return !!d; }, !!getAccount());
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
  const rawAll = useMemo(() => withCupRecords(loadRounds()), [rev]);   // as stored: the round report reads them through the Stats rules
  const rawOf = (r: RoundRecord) => (isSimulator(r) ? rawAll.find((x) => x.code === r.code && String(x.me) === String(r.me)) || r : withTypedPar(r));
  const all = useMemo(() => {
    const base = historyForDisplay(withCupRecords(loadRounds()), "prod").map((r) => openSim(r));
    const key = (r: RoundRecord) => playedAtOf(r) ?? revisionOf(r);
    return base.map((r, i) => ({ r, i })).sort((a, b) => (Number(isFinalized(a.r)) - Number(isFinalized(b.r))) || (key(b.r) - key(a.r)) || (a.i - b.i)).map((x) => x.r);
  }, [rev]);
  const rounds = useMemo(() => (filter === "all" ? all : filter === "outdoor" ? all.filter((r) => !isSimulator(r)) : all.filter((r) => playedAsOf(r) === filter)), [all, filter]);
  // B5 — lifetime history pagination: render a page at a time so a golfer with hundreds of rounds (a full
  // playing history is retained, never truncated) doesn't render them all at once. Reset on filter change.
  const PAGE = 20;
  const [shown, setShown] = useState(PAGE);
  useEffect(() => { setShown(PAGE); }, [filter]);
  const pageRounds = useMemo(() => rounds.slice(0, shown), [rounds, shown]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: all.length, casual: 0, import: 0, outing: 0, league: 0, cup: 0, tournament: 0 };
    for (const r of all) c[playedAsOf(r)] = (c[playedAsOf(r)] || 0) + 1;
    if (c.simulator) c.outdoor = all.length - c.simulator;       // All / Outdoor / Simulator, once there is something to tell apart
    return c;
  }, [all]);

  // P12 §5 — Delete (trash) asks first, then removes the round durably: the account's server tombstone means no
  // other device, stale cache or offline replay brings it back; it stays restorable for 30 days. A Ryder Cup record
  // is a server projection of the Cup, so it is hidden from this history (the Cup itself is untouched).
  // PREMIUM — the confirmation used to be written under the whole list (20 cards down), so a golfer who deleted the
  // round at the top never saw it, nor where to undo. It now sits above the list, and carries the undo itself.
  const [note, setNoteText] = useState("");
  const [undo, setUndo] = useState<{ code: string; title: string } | null>(null);
  const setNote = (t: string, u: { code: string; title: string } | null = null) => { setNoteText(t); setUndo(u); };
  const remove = async (r: RoundRecord) => {
    const c = deleteCopy(r);
    if (!(await askConfirm(c.msg, { title: c.title, confirmLabel: c.confirm, danger: true }))) return;
    if (isCupRecord(r)) hideCupRecord(r); else deleteRound(r.code);
    if (detail && detail.code === r.code) { toList(); setDetail(null); }
    setNote(isCupRecord(r) ? "Removed from your history." : `${rowTitle(r)} removed.`, isCupRecord(r) ? null : { code: r.code, title: rowTitle(r) });
    setRev((v) => v + 1);
  };
  const [trashOpen, setTrashOpen] = useState(false);
  const trash = useMemo(() => listDeletedRounds().filter((x) => (x.rec?.env === "test" ? "test" : "prod") === "prod"), [rev]);
  const restore = async (code: string, title: string) => { const ok = await restoreRound(code); setNote(ok ? `${title} restored.` : "Couldn't restore that round on this device."); setRev((v) => v + 1); };
  // Edit (pencil): an entered / scanned round reopens in the same review screen it was saved from; a round played
  // in GS2 keeps its live card as the one source of truth, so its scores, putts and fairways are corrected there
  // (every player sees the correction) and its play date is corrected here.
  const [editing, setEditing] = useState<RoundRecord | null>(null);
  const [editDate, setEditDate] = useState("");
  // P12E — course / tee of a round played live: corrected on the round's own card by the server (see
  // lib/account.correctRoundCard). The sheet asks the server what this golfer may change; nothing is offered that the
  // server would refuse.
  const [cardInfo, setCardInfo] = useState<CardInfo | null>(null);
  const [teeSel, setTeeSel] = useState("");
  // Tee categories — one golfer's tee / scorecard category, corrected on its own (an everyday round only).
  const [pSel, setPSel] = useState<Record<string, { tee: string; cat: string }>>({});
  const [cardBusy, setCardBusy] = useState(false);
  const [cardErr, setCardErr] = useState("");
  const [pickCourse, setPickCourse] = useState(false);
  const edit = (r: RoundRecord) => {
    if (isSimulator(r)) { location.hash = "#/import/sim/" + r.code; return; }
    if ((r as any).imported) { location.hash = "#/import/edit/" + r.code; return; }
    setEditDate(isoOf(playedAtOf(r) || Date.now())); setEditing(r);
    setCardInfo(null); setCardErr(""); setTeeSel(""); setPSel({});
    roundCardInfo(r.code).then((ci) => { if (!mounted.current) return; setCardInfo(ci); setTeeSel(ci.current?.teeName || ""); });
  };
  const CARD_WHY: Record<string, string> = { "hole-count": "That card has a different number of holes than you played.", "hole-numbers": "That layout is not the holes you played.", "par-range": "That course's card is missing a par.",
    "si-duplicate": "That course's card has a repeated stroke index.", "si-partial": "That course's card has an incomplete stroke index row.", "yards-range": "That course's card has a yardage that cannot be right.", "course-name": "That course has no name." };
  const applyCard = async (change: { tee?: string; card?: any; revert?: boolean; refresh?: boolean; player?: string; category?: string | null }, done: string) => {
    if (!editing || cardBusy) return;
    setCardBusy(true); setCardErr("");
    const r = await correctRoundCard(editing.code, change);
    if (!mounted.current) return;
    setCardBusy(false);
    if (!r.ok) { setCardErr(r.status === 0 ? "You're offline. Connect and try again." : r.status === 403 ? "Only the golfer who started this round can change its course or tee." : r.status === 409 && r.error === "protected" ? "This round is part of a competition. Its organizer corrects the card." : (CARD_WHY[String(r.reason)] || "That change could not be saved. Nothing was changed.")); return; }
    const fresh = loadRounds().find((x) => x.code === editing.code) || null;
    if (detail && detail.code === editing.code && fresh) setDetail(fresh);
    setNote(r.unchanged ? "That is already the course and tee on this round." : done); setRev((v) => v + 1); setEditing(null);
  };
  const onCoursePick = (pick: CoursePick) => {
    setPickCourse(false);
    if (!editing) return;
    const nums = (Array.isArray(editing.course) ? editing.course : []).map((h: any) => Number(h.num));
    if (pick.holeNums.length !== nums.length || pick.holeNums.some((n, i) => n !== nums[i])) { setCardErr(pick.holeNums.length !== nums.length ? CARD_WHY["hole-count"] : CARD_WHY["hole-numbers"]); return; }
    if (!pick.pars || !pick.parsComplete) { setCardErr("That course has no complete scorecard yet, so the round cannot be moved to it."); return; }
    const siOk = !!pick.si && pick.si.every((v) => Number.isInteger(v) && (v as number) >= 1);
    const course = nums.map((num, i) => ({ num, par: Number(pick.pars![i]), si: siOk ? Number(pick.si![i]) : 0, yards: pick.yards && pick.yards[i] != null ? Number(pick.yards[i]) : 0 }));
    const tee = pick.teeName || "";
    void applyCard({ card: { courseName: pick.name, courseWhere: pick.where || "", courseId: pick.id, course, teeName: tee, rating: pick.rating ?? null, slope: pick.slope ?? null, lat: pick.lat ?? null, lng: pick.lng ?? null,
      tees: tee ? [{ name: tee, holes: course, rating: pick.rating ?? null, slope: pick.slope ?? null }] : null } }, `Course changed to ${pick.name}. Net scores, stats and your handicap estimate are updated.`);
  };
  const newerLine = (ch: { hole: number; field: "par" | "si" | "yards"; from: number; to: number }[]) => { const par = ch.filter((c) => c.field === "par"), rest = [ch.some((c) => c.field === "si") ? "stroke index" : "", ch.some((c) => c.field === "yards") ? "yardages" : ""].filter(Boolean).join(" and ");
    return [par.length ? `${par.slice(0, 5).map((c) => `Hole ${c.hole}: par ${c.from || "none"} is now ${c.to}`).join(". ")}${par.length > 5 ? `. And ${par.length - 5} more pars` : ""}.` : "", rest ? `${par.length ? "Some" : "The"} ${rest} changed${par.length ? " too" : ""}.` : ""].filter(Boolean).join(" "); };
  const cardLine = (c: { courseName: string; teeName: string; par: number }) => [c.courseName || "Course", c.teeName ? `${c.teeName} tees` : null, c.par ? `par ${c.par}` : null].filter(Boolean).join(" \u00b7 ");
  const today = isoOf(Date.now());
  const editDateTs = /^\d{4}-\d{2}-\d{2}$/.test(editDate) && editDate <= today ? new Date(editDate + "T12:00:00").getTime() : NaN;
  const saveDate = () => { if (!editing || !Number.isFinite(editDateTs)) return; if (setRoundPlayedDate(editing.code, editDateTs)) { setNote("Date updated."); setRev((v) => v + 1); if (detail && detail.code === editing.code) setDetail({ ...detail, playedAt: editDateTs } as any); } setEditing(null); };
  // Opening a round from History is an explicit re-entry: it lifts the "ended on this device" block that keeps an
  // ended round from reopening by itself (App resolveRoute), exactly as Resume scoring does.
  const reenter = (code: string) => { try { localStorage.removeItem(`gs:ended:${code}`); } catch { /* */ } };
  const editScores = (r: RoundRecord) => { reenter(r.code); try { sessionStorage.setItem(`gs:openScore:${r.code}`, "1"); } catch { /* */ } location.hash = `#/r/${r.code}`; };
  const editSheet = editing && (
    <>
    <Sheet title="Edit round" subtitle={rowTitle(editing)} onClose={() => setEditing(null)} testId="hist-edit">
      <label className="hist-edit-f"><span>Date played</span>
        <input type="date" value={editDate} max={today} onChange={(e) => setEditDate(e.target.value)} />
      </label>
      {!Number.isFinite(editDateTs) && <p className="hint left" role="alert">Choose a date that is not in the future.</p>}
      <button className="primary" disabled={!Number.isFinite(editDateTs) || editDate === isoOf(playedAtOf(editing) || 0)} onClick={saveDate}>Save date</button>
      <button className="pf-link hist-edit-go" onClick={() => editScores(editing)}><Pencil size={18} /><span>Edit scores, putts and fairways</span><ChevronRight size={16} /></button>
      {Array.isArray(editing.players) && editing.players.length > 1 && <p className="hint left">Every player in the round sees the correction.</p>}
      <section className="hist-fix" aria-labelledby="hist-fix-h" data-testid="hist-fix" aria-busy={cardBusy || !cardInfo || undefined}>
        <h3 id="hist-fix-h">Course and tee</h3>
        {!cardInfo ? <p className="hint left" role="status">Checking this round…</p>
          : !cardInfo.ok ? <p className="hint left" data-testid="hist-fix-na">{cardInfo.status === 0 ? "Connect to change the course or tee." : cardInfo.status === 403 ? (getAccount() ? "The course and tee can be changed by the golfer who started this round." : "Sign in as the golfer who started this round to change its course or tee.") : cardInfo.status === 409 ? "This round is part of a competition. Its organizer corrects the card." : "The course and tee of this round cannot be changed here."}</p>
          : <>
            <p className="hist-fix-cur" data-testid="hist-fix-cur">{cardLine(cardInfo.current!)}</p>
            {cardInfo.newer && (
              <div className="hist-newer" data-testid="hist-newer">
                <p><b>This course's scorecard was corrected after you played.</b> {newerLine(cardInfo.newer.changes)}</p>
                <button className="primary" data-testid="hist-newer-use" disabled={cardBusy} onClick={() => applyCard({ refresh: true }, "This round now uses the corrected scorecard. Your scores are unchanged; net scores, stats and your handicap estimate are updated.")}>Use the corrected scorecard</button>
              </div>
            )}
            {(cardInfo.tees || []).length > 1 && (
              <div className="hist-fix-row">
                <label className="hist-edit-f"><span>Tee played</span>
                  <select data-testid="hist-fix-tee" value={teeSel} onChange={(e) => setTeeSel(e.target.value)} disabled={cardBusy}>
                    {!(cardInfo.tees || []).some((t) => t.name === teeSel) && <option value={teeSel}>{teeSel || "Choose a tee"}</option>}
                    {(cardInfo.tees || []).map((t) => <option key={t.name} value={t.name}>{t.name}{t.total ? ` \u00b7 ${t.total} yds` : ""}{t.par ? ` \u00b7 par ${t.par}` : ""}</option>)}
                  </select>
                </label>
                <button className="primary" data-testid="hist-fix-save" disabled={cardBusy || !teeSel || teeSel === cardInfo.current!.teeName} onClick={() => applyCard({ tee: teeSel }, `Tee changed to ${teeSel}. Net scores, stats and your handicap estimate are updated.`)}>Save tee</button>
              </div>
            )}
            {(cardInfo.players || []).length > 0 && ((cardInfo.tees || []).length > 1 || Object.keys(cardInfo.teeCats || {}).length > 0) && (
              <div className="hist-fix-players" data-testid="hist-fix-players">
                <h4>Each golfer's tee</h4>
                {(cardInfo.players || []).map((pl) => {
                  const sel = pSel[pl.id] || { tee: pl.tee, cat: pl.category || "" };
                  const opts = (cardInfo.teeCats || {})[sel.tee] || [];
                  const cat = opts.some((o) => o.value === sel.cat) ? sel.cat : "";
                  const changed = sel.tee !== pl.tee || cat !== (pl.category || "");
                  const label = [sel.tee ? `${sel.tee} tees` : null, cat ? opts.find((o) => o.value === cat)?.label : null].filter(Boolean).join(", ");
                  return (
                    <div className="hist-fix-prow" key={pl.id} data-testid={`hist-fix-p-${pl.id}`}>
                      <span className="hist-fix-pn">{pl.name}</span>
                      {(cardInfo.tees || []).length > 1 && (
                        <select aria-label={`${pl.name} tee`} data-testid={`hist-fix-ptee-${pl.id}`} value={sel.tee} disabled={cardBusy} onChange={(e) => setPSel({ ...pSel, [pl.id]: { tee: e.target.value, cat: "" } })}>
                          {!(cardInfo.tees || []).some((t) => t.name === sel.tee) && <option value={sel.tee}>{sel.tee || "Tee"}</option>}
                          {(cardInfo.tees || []).map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
                        </select>
                      )}
                      {opts.length > 0 && (
                        <select aria-label={`${pl.name} scorecard category`} data-testid={`hist-fix-pcat-${pl.id}`} value={cat} disabled={cardBusy} onChange={(e) => setPSel({ ...pSel, [pl.id]: { tee: sel.tee, cat: e.target.value } })}>
                          {opts.map((o) => <option key={o.value || "base"} value={o.value}>{o.label}</option>)}
                        </select>
                      )}
                      <button className="ghostbtn" data-testid={`hist-fix-psave-${pl.id}`} disabled={cardBusy || !changed} onClick={() => applyCard({ player: pl.id, tee: sel.tee, category: cat || null }, `${pl.name} is now scored on the ${label || "round's"} card. Net scores and stats are updated.`)}>Save</button>
                    </div>
                  );
                })}
              </div>
            )}
            <button className="ghostbtn" data-testid="hist-fix-course" disabled={cardBusy} onClick={() => { setCardErr(""); setPickCourse(true); }}><MapPin size={15} /> Change course</button>
            {cardInfo.corrected && cardInfo.asPlayed && (
              <p className="hint left" data-testid="hist-fix-orig">First recorded as {cardLine(cardInfo.asPlayed)}.</p>
            )}
            {cardInfo.corrected && cardInfo.asPlayed && (
              <button className="ghostbtn" data-testid="hist-fix-revert" disabled={cardBusy} onClick={() => applyCard({ revert: true }, "The round is back on the course and tee it was first recorded with.")}><RotateCcw size={15} /> Restore the first recorded course and tee</button>
            )}
            <p className="hint left">Scores stay as entered. Net scores and stats are worked out again{Array.isArray(editing.players) && editing.players.length > 1 ? ", for every player in the round" : ""}.</p>
          </>}
        {cardErr && <p className="hint left hist-fix-err" role="alert">{cardErr}</p>}
      </section>
    </Sheet>
    {pickCourse && <CoursePicker open onClose={() => setPickCourse(false)} onPick={onCoursePick} defaultHoles={Array.isArray(editing.course) ? editing.course.length : 18} initialQuery="" />}
    </>
  );
  // A-01 — open the OFFLINE snapshot for review (no live session needed). An in-progress round offers a
  // live "Resume"; a completed round is reviewed from its saved scorecard and can still be reopened live.
  // WS-H — focus restoration: returning from a round's review puts focus back on that round's card (not the top
  // of the page), and opening a review moves focus to its heading.
  const lastOpened = useRef<string | null>(null);
  // The address keeps the round it names while that round is open (a refresh, or iOS restoring the page, shows it again);
  // choosing another round, or going back to the list, takes it out.
  const linked = useRef<string | null>(null);
  // Going back to the list changes the address without the App hearing of it, so a link to the same round again is not a new `hash`.
  const [went, setWent] = useState(0);
  useEffect(() => { const f = () => setWent((n) => n + 1); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);
  const toList = () => { linked.current = null; try { if (/^#\/history\/./.test(location.hash)) history.replaceState(null, "", location.pathname + location.search + "#/history"); } catch { /* */ } };
  const justEnded = !!detail && linked.current === detail.code && /\?done/.test(location.hash);  // End round lands on the report: Back and Done then go Home
  const show = (r: RoundRecord) => { lastOpened.current = r.code + ":" + r.me; setDetail(r); };
  const open = (r: RoundRecord) => { toList(); show(r); };
  const closeDetail = () => { if (justEnded) { goHome(); return; } toList(); setDetail(null); };
  useEffect(() => {
    if (detail) { setTimeout(() => (document.querySelector(".rd-title") as HTMLElement | null)?.focus(), 0); return; }
    const id = lastOpened.current; if (!id) return;
    setTimeout(() => (document.querySelector(`[data-rid="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus(), 0);
  }, [detail]);
  // STATS9 — deep link #/history/<code>: Stats' "Open round" (the correction path for a left-out entry) and End round open
  // that round's review directly.
  useEffect(() => {
    const m = /^#\/history\/([^/?]+)/.exec(location.hash);
    if (!m) { if (linked.current) { linked.current = null; setDetail(null); } return; }
    const code = decodeURIComponent(m[1]); if (linked.current === code) return;
    const r = all.find((x) => x.code === code); if (r) { linked.current = code; show(r); }
  }, [all, hash, went]); // eslint-disable-line react-hooks/exhaustive-deps
  const resume = (r: RoundRecord) => { if (isSimulator(r)) { location.hash = "#/import/sim/" + r.code; return; } try { localStorage.removeItem(`gs:ended:${r.code}`); } catch { /* */ } location.hash = `#/r/${r.code}`; };
  const openLive = (r: RoundRecord) => { reenter(r.code); location.hash = `#/r/${r.code}`; };
  const goHome = () => { location.hash = ""; };

  // WS-H — imported rounds get their own label + chip (they used to read "Casual" and had no filter).
  const chips: Filter[] = ["all", "outdoor", "simulator", "casual", "import", "outing", "league", "cup", "tournament"];

  // A-01 — offline scorecard review for one round, rendered from the stored snapshot.
  // [DESK8] the review body is shared by the phone (full screen) and desktop (beside the list) layouts.
  const cardRef = useRef<HTMLDivElement>(null);
  const detailPanel = (detail: RoundRecord) => {
    const finished = isFinalized(detail);
    return (
        <div className="panel">
          {/* PREMIUM (PA-14) — titled like its History row (a synced round's internal name, e.g. "Finished Round",
              no longer replaces the course); the course is not repeated when it already is the title. */}
          <p className="hint left">{[rowTitle(detail) !== detail.courseName ? (detail.courseName || null) : null, (detail as any).teeName ? `${(detail as any).teeName} tees` : null, fmtPlayedDate(detail, "long") || null, finished ? null : "in progress", (detail as any).cardFix ? "course or tee corrected" : null].filter(Boolean).join(" · ")}</p>
          <RoundReport round={rawOf(detail)} all={rawAll} onCard={() => { const c = cardRef.current; c?.scrollIntoView({ block: "start", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); c?.focus({ preventScroll: true }); }} />
          <div ref={cardRef} tabIndex={-1} className="rd-card" aria-label="Scorecard" role="region">
          {isCupRecord(detail) ? <CupRecordDetail snap={detail} /> : isSimulator(detail) ? <SimDetail snap={detail} /> : isRoundTotal(detail) ? <div className="sim-detail" data-testid="total-detail"><TotalCard {...(detail as any).totalOnly} /><p className="hint left">Not counted in your handicap or statistics.</p></div> : <RoundSnapshot snap={withTypedPar(detail)} />}
          </div>
          {!isCupRecord(detail) && !isSimulator(detail) && !isRoundTotal(detail) && whyNotInHandicap(detail) && <p className="hint left" data-testid="hist-nohcp">Not in your handicap estimate: {whyNotInHandicap(detail)}.</p>}
          {kindOf(detail) === "competition" && !isCupRecord(detail) && <p className="hint left">Scores in a competition are corrected by its organizer.</p>}
          <div className="hist-detail-acts">
            {justEnded && <button className="primary" data-testid="hist-done" onClick={goHome}>Done</button>}
            {/* P3 — later catalog association for a round imported without a course (scores keep their hole numbers). */}
            {(detail as any).imported && !isSimulator(detail) && !isRoundTotal(detail) && !(detail as any).courseId && <button className="primary" onClick={() => { location.hash = "#/import/attach/" + detail.code; }}><MapPin size={15} /> Attach the course</button>}
            {isCupRecord(detail) ? <button className="ghostbtn" onClick={() => { location.hash = "#/cup/" + (detail as any).cup.code; }}><Trophy size={15} /> Open the Cup</button>
              : (isSimulator(detail) || isRoundTotal(detail)) && finished ? null
              : finished
              ? <button className="ghostbtn" onClick={() => openLive(detail)}><Share2 size={15} /> Open live view</button>
              : <button className="primary" onClick={() => resume(detail)}><Play size={15} /> Resume scoring</button>}
            {finished && !isCupRecord(detail) && !(detail as any).tournament && (detail.players || []).length > 1 && <button className="ghostbtn" data-testid="hist-again" onClick={() => playAgain(detail)}><CalendarPlus size={15} /> Play again with this group</button>}{/* P13-K */}
            {canEdit(detail) && finished && <button className="ghostbtn" onClick={() => edit(detail)}><Pencil size={15} /> Edit round</button>}
            <button className="ghostbtn hist-del" onClick={() => remove(detail)}><Trash2 size={15} /> {deleteCopy(detail).label}</button>
          </div>
        </div>
    );
  };
  if (detail && !wide) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head">
          <button className="backbtn" onClick={closeDetail} aria-label={justEnded ? "Back to home" : "Back to history"}><ChevronLeft size={20} /></button>
          <h2 className="rd-title" tabIndex={-1}>{rowTitle(detail)}</h2><span />
        </header>
        {detailPanel(detail)}
        {editSheet}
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
          <Plus size={16} /> Add a past round
        </button>
        {/* PREMIUM — a lone "All" chip (no rounds), or "All 30 / Casual 30" (nothing but everyday rounds), filtered
            nothing: the row appears once there is a second kind of round to pick out. */}
        {all.length > 0 && counts.casual < all.length && <div className="hist-filters">
          {chips.map((f) => ((f === "all" || counts[f] > 0 && (f === "outdoor" || f === "simulator" || counts[f] !== counts.outdoor)) && (
            <button key={f} className={"hist-chip " + (filter === f ? "on" : "")} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : typeLabel(f)}{counts[f] ? <span className="hist-n">{counts[f]}</span> : null}
            </button>
          )))}
        </div>}

        {note && <p className="hist-note" role="status"><span>{note}</span>{undo && <button className="hist-undo" data-testid="hist-undo" onClick={() => restore(undo.code, undo.title)}><RotateCcw size={15} /> Undo</button>}</p>}
        {syncing && all.length === 0 ? (
          <p className="hint left">Loading your rounds…</p>
        ) : rounds.length === 0 ? (
          <div className="hist-empty"><Flag size={26} /><p>{all.length === 0 ? "No rounds yet." : "No rounds of this type yet."}</p></div>
        ) : (
          <div className="hist-list" style={cupHold ? { visibility: "hidden" } : undefined} aria-busy={cupHold || undefined}>
            {pageRounds.map((r) => {
              const res = rowResult(r);
              const s = playedAsOf(r); // a league week's round reads "League" (its rules stay a casual round's)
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
                        {res.holes ? <span className="hist-holes">{res.of ? `${res.holes} of ${res.of} holes` : `${res.holes} holes played`}</span> : null}
                      </span>
                      <ChevronRight size={18} className="hist-chev" />
                    </span>
                  </button>
                  <span className="hist-acts">
                    {canEdit(r) && isFinalized(r) && <button className="hist-act" title="Edit round" onClick={() => edit(r)} aria-label={`Edit ${rowTitle(r)}`}><Pencil size={16} /></button>}
                    <button className="hist-act" title={deleteCopy(r).label} onClick={() => remove(r)} aria-label={`${deleteCopy(r).label}: ${rowTitle(r)}`}><Trash2 size={16} /></button>
                  </span>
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
        {trash.length > 0 && (
          <section className="hist-trash" data-testid="hist-trash">
            <button className="hist-trash-h" aria-expanded={trashOpen} onClick={() => setTrashOpen((v) => !v)}><span>Recently deleted<em>{trash.length}</em></span><ChevronDown size={16} className={trashOpen ? "up" : ""} /></button>
            {trashOpen && <>
              {trash.map((x) => { const days = Math.max(1, Math.ceil((x.ts + 30 * 86400000 - Date.now()) / 86400000)); return (
                <div key={x.code} className="hist-trash-row">
                  <span className="hist-trash-nm"><b>{rowTitle(x.rec)}</b><em>{[fmtPlayedDate(x.rec, "short"), `${days} day${days === 1 ? "" : "s"} left`].filter(Boolean).join(" · ")}</em></span>
                  <button className="ghostbtn sm" onClick={() => restore(x.code, rowTitle(x.rec))}><RotateCcw size={14} /> Restore</button>
                </div>); })}
              <p className="hint left">Kept for 30 days.</p>
            </>}
          </section>
        )}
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
      {editSheet}
    </div></div>
  );
}
