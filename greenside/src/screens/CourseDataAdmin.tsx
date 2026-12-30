// P12 §3 — Course Data Admin: the full-screen PLATFORM workspace for course data (replaces the Home "Course admin"
// popup). Platform administration only: it is reached with the platform admin key, which the server checks on every
// request; it is separate from Course Management (a club's own events and staff), which has no route into it.
//   #/admin                      dashboard (real stored counts; each tile opens the matching database filter)
//   #/admin/courses[?f=filter]   the course database: search, filters, one row per course
//   #/admin/course/<id>[/tab]    one course: scorecard QA, the mapping workspace, history
//   #/admin/mapping              the Mapping Center: problems the server found with course maps, as review tasks
//   #/admin/review               what needs a person: map mismatches, scorecards in doubt; the geometry check
//   #/admin/duplicates           duplicate / identity reconciliation
//   #/admin/imports              OpenStreetMap import (dry run first)
//   #/admin/issues[/<id>]       reported issues and repeated app errors (platform owners)
//   #/admin/activity             the audit trail
// Nothing here deletes data: a course is archived (hidden from golfer search, restorable), merged or corrected.
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { useEffect, useMemo, useRef, useState } from "react";
import { LayoutDashboard, Database, ClipboardCheck, GitMerge, DownloadCloud, History as HistoryIcon, X, Search, ChevronLeft, ChevronRight, Archive, ArchiveRestore, Pencil, MapPinned, MessageSquareWarning } from "lucide-react";
import { LogoMark } from "../components/Logo";
import CourseQAPanel from "../components/CourseQAPanel";
import CourseReviewQueue from "../components/CourseReviewQueue";
import CourseReconcilePanel from "../components/CourseReconcilePanel";
import MapWorkspace, { type MapLink } from "../components/admin12/MapWorkspace";
import MappingCenter from "../components/admin12/MappingCenter";
import Issues from "../components/admin12/Issues"; // P16
import SystemPanel from "../components/admin12/SystemPanel"; // GAP-4h
import PinReview from "../components/admin12/PinReview"; // P12R3 — golfer pin review
import { askConfirm } from "../components/ui/ask9";
import { adminSessionEnd, adminKeyGet, adminKeySet, adminKeyClear, adminAccess, adminSignIn, adminWhoGet, adminWhoClear, type AdminAccess, type AdminWho } from "../lib/adminSession";

type Row = any;
// [route, label, icon, short label]: on a phone every section is visible at once, icon over the short label
// (exactly one of the two labels is rendered at any width, so the accessible name is always the words on screen)
const NAV: [string, string, any, string][] = [["", "Dashboard", LayoutDashboard, "Home"], ["courses", "Courses", Database, "Courses"], ["mapping", "Mapping Center", MapPinned, "Mapping"], ["review", "Review", ClipboardCheck, "Review"], ["duplicates", "Duplicates", GitMerge, "Dupes"], ["imports", "Imports", DownloadCloud, "Imports"], ["activity", "Activity", HistoryIcon, "Activity"], ["issues", "Issues", MessageSquareWarning, "Issues"]]; // Issues: platform owners (the server decides)
const FILTERS: [string, string, (c: Row) => boolean][] = [
  ["all", "All", (c) => !c.archived],
  ["review", "Needs attention", (c) => !c.archived && c.review.length > 0],
  ["mismatch", "Map does not match", (c) => !c.archived && c.map.assoc === "mismatch"],
  ["nomap", "No map", (c) => !c.archived && c.map.status === "none"],
  ["partial", "Map incomplete", (c) => !c.archived && c.map.status === "partial"],
  ["noloc", "No location", (c) => !c.archived && !c.located],
  ["cardreview", "Scorecard needs attention", (c) => !c.archived && c.card.level === "attention"],
  ["cardincomplete", "Scorecard usable, not complete", (c) => !c.archived && c.card.level === "usable"],
  ["cardcomplete", "Scorecard complete, not verified", (c) => !c.archived && c.card.level === "complete"],
  ["cardverified", "Scorecard verified", (c) => !c.archived && c.card.level === "verified"],
  ["verified", "Map verified", (c) => !c.archived && c.map.status === "verified"],
  ["archived", "Archived", (c) => c.archived],
];
// the same four words for a scorecard and for a map (src/lib/cardLevel.ts): nothing is called complete that is not
const CARD_TONE: Record<string, string> = { verified: "ok", complete: "ok", usable: "warn", attention: "bad" };
const CARD_WORD: Record<string, string> = { verified: "Scorecard verified", complete: "Scorecard complete", usable: "Scorecard usable", attention: "Scorecard needs attention" };
const MAP_CHIP: Record<string, [string, string]> = { verified: ["Map verified", "ok"], complete: ["Map complete", ""], partial: ["Map usable", "warn"], none: ["No map", "warn"] };
const OP_LABEL: Record<string, string> = { "admin-edit": "Map edited", "admin-verify": "Map verified", "admin-create": "Map started", "admin-replace": "Map replaced from OpenStreetMap", "admin-publish": "Map published", "admin-publish-override": "Map published with an override", "admin-restore": "Earlier map revision restored", "admin-restore-override": "Earlier map revision restored with an override", "conflict-resolve": "Scorecard conflict resolved", "conflict-reopen": "Scorecard conflict reopened", "course-archive": "Course archived", "course-restore": "Course restored", claim: "Earlier map assigned", "claim.refused": "Map assignment refused", "admin-action": "Admin change", "admin-grant": "Administrator added", "admin-revoke": "Administrator removed", "suggestion-accept": "Golfer pin accepted", "suggestion-dismiss": "Golfer pin dismissed", "suggestion-accept.refused": "Out-of-date golfer pin not accepted", "admin-pin": "Administrator pin", "loop-map": "Nine assigned to an OpenStreetMap loop", "loop-unmap": "Nine-to-loop assignment removed", "card-unit": "Scorecard unit recorded", "task-assigned": "Mapping task assigned", "task-unassigned": "Mapping task unassigned", "task-started": "Mapping task started", "task-stopped": "Mapping task paused", "task-resolved": "Mapping task resolved", "task-dismissed": "Mapping task dismissed", "task-reopened": "Mapping task reopened" };
const when = (t: number) => { try { return new Date(t).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
const parse = () => { const h = location.hash.replace(/^#\/admin\/?/, ""); const [p, q] = h.split("?"); const seg = p.split("/").filter(Boolean); const qs = new URLSearchParams(q || "");
  // P12R3 — deep link to a hole: #/admin/course/<id>/map?layout=<layout>&hole=<n>&issue=<code>&msg=<text>
  const hole = Number(qs.get("hole")); const link = qs.has("hole") || qs.has("issue") || qs.has("layout") || qs.has("msg") ? { layout: qs.get("layout") || null, hole: Number.isInteger(hole) && hole >= 1 && hole <= 36 ? hole : null, issue: qs.get("issue"), msg: qs.get("msg") } : null;
  const fm = /^mapping(?:\.([a-z-]{1,20}))?$/.exec(qs.get("from") || ""); // opened from the Mapping Center (and which of its views)
  return { seg, f: qs.get("f") || "all", link, from: fm ? { view: fm[1] || "active" } : null }; };
const go = (p: string) => { location.hash = `#/admin${p ? "/" + p : ""}`; };

export function Chips({ c }: { c: Row }) {
  const lv = c.card.level || "attention", mc = MAP_CHIP[c.map.status] || ["Map", ""], off = c.map.assoc === "mismatch";
  return (
    <span className="cda-chips">
      <span className={`cda-chip ${CARD_TONE[lv]}`} data-level={lv}>{CARD_WORD[lv]}</span>
      {off ? <span className="cda-chip bad">Map needs attention</span> : <span className={`cda-chip ${mc[1]}`}>{mc[0]}{c.map.status === "partial" && c.map.holes != null ? ` ${c.map.holes}/${c.map.want}` : ""}</span>}
      {!c.located && <span className="cda-chip warn">No location</span>}
      {c.conflicts > 0 && <span className="cda-chip warn">Possible duplicate</span>}
      {c.archived && <span className="cda-chip">Archived</span>}
    </span>
  );
}

export default function CourseDataAdmin() {
  const [key, setKey] = useState(adminKeyGet());
  const [pw, setPw] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [route, setRoute] = useState(parse());
  const [list, setList] = useState<Row[] | null>(null);
  const [dash, setDash] = useState<any>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => { const on = () => setRoute(parse()); window.addEventListener("hashchange", on); return () => window.removeEventListener("hashchange", on); }, []);
  // P12R3 — account sign-in: `access` is what the server offers this account; `who` is the signed-in administrator.
  const [access, setAccess] = useState<AdminAccess | null>(null);
  const [who, setWho] = useState<AdminWho | null>(adminWhoGet());
  const endSession = (msg: string) => { adminSessionEnd(adminKeyGet()); adminKeyClear(); adminWhoClear(); setWho(null); setKey(""); setAuthMsg(msg); };
  // P12R3 (review) — the account on this tab changed (sign-out, sign-in, switch): the admin credential was dropped by
  // adminSession; this screen forgets it too, shows nothing of the previous administrator's workspace, and asks the
  // server afresh what the account now on the tab may do.
  const [acctGen, setAcctGen] = useState(0);
  useEffect(() => {
    const on = () => { if (!adminKeyGet()) { setWho(null); setKey(""); setList(null); setDash(null); } setAccess(null); setAcctGen((n) => n + 1); };
    window.addEventListener("gs-account", on); window.addEventListener("gs-admin-ended", on);
    return () => { window.removeEventListener("gs-account", on); window.removeEventListener("gs-admin-ended", on); };
  }, []);
  useEffect(() => {
    let live = true;
    void (async () => {
      const a = await adminAccess(); if (!live) return;
      if (!adminKeyGet() && a.accounts && a.role) { const w = await adminSignIn(); if (!live) return; if (w) { setWho(w); setKey(adminKeyGet()); } }
      setAccess(a);
    })();
    return () => { live = false; };
  }, [acctGen]);
  // Renew shortly before the session expires, for as long as the account is still authorized.
  useEffect(() => {
    if (!who || !key) return;
    const t = setTimeout(() => { void adminSignIn().then((w) => { if (w) { setWho(w); setKey(adminKeyGet()); } else endSession("Your admin session ended. Your account no longer has access."); }); }, Math.max(5000, who.exp - Date.now() - 60000));
    return () => clearTimeout(t);
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [who, key]);
  const H = { "x-admin-key": key, "content-type": "application/json" };
  const get = async (p: string) => { const r = await fetch(p, { headers: H }); if ((r.status === 401 || r.status === 403) && adminWhoGet()) endSession("Your admin session ended. Your account no longer has access."); return r.json(); };
  const reload = async () => {
    setErr("");
    try { const [l, d]: any[] = await Promise.all([get("/api/admin/courses/list"), get("/api/admin/courses/dashboard")]); if (l.ok) setList(l.courses); if (d.ok) setDash(d); if (!l.ok) setErr("Couldn't load the course database."); }
    catch { setErr("Couldn't load the course database — check the connection."); }
  };
  useEffect(() => { if (key) void reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [key]);
  // An account session can end at any time (role removed): each screen change asks the server whether it still stands.
  useEffect(() => { if (key && adminWhoGet()) void get("/api/admin/session").catch(() => {}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [route]);
  const login = async () => {
    setAuthMsg("");
    try {
      const d: any = await (await fetch("/api/admin/check", { method: "POST", headers: { "x-admin-key": pw } })).json();
      if (d.ok) { adminKeySet(pw); setKey(pw); setPw(""); }
      else setAuthMsg(d.configured === false ? "Admin isn't set up yet — add the ADMIN_KEY secret in Cloudflare." : "Wrong password.");
    } catch { setAuthMsg("Couldn't reach the server."); }
  };
  const exit = () => { adminSessionEnd(adminKeyGet()); adminKeyClear(); adminWhoClear(); setWho(null); setKey(""); location.hash = "#/"; };
  const sec = route.seg[0] || "";
  useRefresh(reload, !!key && sec !== "course"); // never under a course being edited
  const owner = !who || who.role === "owner", nav = NAV.filter(([p]) => p !== "issues" || owner);
  const navOn = sec === "course" ? (route.from ? "mapping" : "courses") : sec;

  if (!key && !access) return <div className="cda cda-auth"><div className="cda-authscroll"><div className="cda-authcard"><div className="cda-brand"><LogoMark size={26} /><span>GS2</span></div><h1>Course Data Admin</h1><p className="hint left"><span className="spin xs" /> Checking your access…</p></div></div></div>;
  if (!key) return (
    <div className="cda cda-auth" data-testid="cda-auth">
      {/* the card scrolls inside the fixed layer when it is taller than the screen (a phone on its side) */}
      <div className="cda-authscroll"><div className="cda-authcard">
        <div className="cda-brand"><LogoMark size={26} /><span>GS2</span></div>
        <h1>Course Data Admin</h1>
        {access && access.key ? <>
          <p>Platform administration for course scorecards and maps. {access.accounts ? "Your account is not a platform administrator. The platform admin password still opens it." : "Sign in with the platform admin password."}</p>
          <input className="admin-pw" type="password" placeholder="Password" aria-label="Admin password" value={pw} autoFocus onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void login(); }} />
        </> : <p data-testid="cda-noaccess">Platform administration for course scorecards and maps. It opens for accounts a platform owner has added as administrators; this account is not one of them.</p>}
        {authMsg && <p className="err" role="alert">{authMsg}</p>}
        {access && access.key && <button className="primary" onClick={() => void login()}>Log in</button>}
        <button className="ghostbtn" onClick={() => { location.hash = "#/"; }}>Back to GS2</button>
      </div></div>
    </div>
  );

  return (
    <div className={`cda ${sec === "course" && (route.seg[2] || "scorecard") === "map" ? "cda-map" : ""}`} data-testid="course-data-admin">
      <header className="cda-top">
        <div className="cda-brand"><LogoMark size={22} /><span>GS2</span><em>Course Data Admin</em></div>
        <span className="cda-who" data-testid="cda-who">{who ? `${who.name || "Signed in"} · ${who.role === "owner" ? "Owner" : "Data admin"}` : "Admin password"}</span>
        <button className="cda-icon" onClick={exit} aria-label="Exit Course Data Admin"><X size={20} /></button>
      </header>
      <nav className={`cda-nav ${owner ? "n8" : ""}`} aria-label="Course Data Admin sections">
        {nav.map(([p, label, Icon, short]) => <button key={p} className={navOn === p ? "on" : ""} aria-current={navOn === p ? "page" : undefined} title={label} onClick={() => go(p)}><Icon size={18} aria-hidden /><span className="cda-nav-l">{label}</span><span className="cda-nav-s">{short}</span></button>)}
      </nav>
      <main className={`cda-main ${sec === "course" && (route.seg[2] || "scorecard") === "map" ? "wide" : ""}`}>
        {err && <p className="err" role="alert">{err} <button className="ghostbtn sm" onClick={() => void reload()}>Try again</button></p>}
        {sec === "" && <Dashboard owner={owner} dash={dash} adminKey={key} onReset={reload} />}
        {sec === "" && access && access.accounts && (!who || who.role === "owner") && <Administrators adminKey={key} me={who ? who.account : ""} />}
        {sec === "" && dash && <SystemPanel adminKey={key} />}{/* GAP-4h: read-only readiness + health, owner review lists */}
        {sec === "courses" && <CourseDb list={list} f={route.f} q={q} setQ={setQ} />}
        {sec === "course" && route.seg[1] && <CoursePage key={route.seg[1]} id={route.seg[1]} tab={route.seg[2] || "scorecard"} row={(list || []).find((c) => c.id === route.seg[1]) || null} adminKey={key} onChanged={reload} link={route.link} from={route.from} />}
        {sec === "mapping" && <MappingCenter adminKey={key} go={go} />}
        {sec === "review" && <Review list={list} adminKey={key} onChanged={reload} />}
        {sec === "duplicates" && <div className="cda-panel"><CourseReconcilePanel adminKey={key} onOpen={(id) => go(`course/${id}`)} /></div>}
        {sec === "imports" && <Imports adminKey={key} />}
        {sec === "issues" && <Issues adminKey={key} go={go} id={route.seg[1]} cards={dash?.counts?.cardAttention ?? null} />}
        {sec === "activity" && <Activity adminKey={key} />}
      </main>
    </div>
  );
}

function Tile({ n, label, to, tone }: { n: number | string; label: string; to?: string; tone?: string }) {
  const body = <><b>{n}</b><span>{label}</span></>;
  return to != null ? <button className={`cda-tile ${tone || ""}`} onClick={() => go(to)}>{body}<ChevronRight size={16} className="cda-tile-go" /></button> : <div className={`cda-tile ${tone || ""}`}>{body}</div>;
}

function Dashboard({ dash, adminKey, onReset, owner }: { owner: boolean; dash: any; adminKey: string; onReset: () => void }) {
  const [imp, setImp] = useState<any>(null);
  useEffect(() => { fetch("/api/admin/osm-import", { headers: { "x-admin-key": adminKey } }).then((r) => r.json()).then(setImp).catch(() => {}); }, [adminKey]);
  if (!dash) return <p className="hint left"><span className="spin xs" /> Loading the dashboard…</p>;
  const c = dash.counts, p = dash.provider;
  const resetUsage = async () => { if (!(await askConfirm("Reset all usage counts? This clears the rounds and scans totals (used before launch to clear test data).", { confirmLabel: "Reset counts" }))) return; await fetch("/api/admin/stats/reset", { method: "POST", headers: { "x-admin-key": adminKey } }).catch(() => {}); onReset(); };
  return (
    <div data-testid="cda-dashboard">
      <div className="cda-h"><h1>Dashboard</h1></div>
      <h2>Needs attention</h2>
      <div className="cda-tiles">
        <Tile n={c.needsReview} label="Courses needing attention" to="courses?f=review" tone={c.needsReview ? "warn" : ""} />
        <Tile n={c.mapMismatch} label="Maps that do not match the scorecard" to="courses?f=mismatch" tone={c.mapMismatch ? "bad" : ""} />
        <Tile n={c.cardAttention} label="Scorecards needing attention" to="courses?f=cardreview" tone={c.cardAttention ? "warn" : ""} />
        <Tile n={c.conflicts} label="Possible duplicates" to="duplicates" tone={c.conflicts ? "warn" : ""} />
        {owner && c.issues != null && <Tile n={c.issues} label="Reported issues" to="issues" tone={c.issues ? "warn" : ""} />}
      </div>
      <h2>Catalog</h2>
      <div className="cda-tiles">
        <Tile n={c.courses} label="Courses" to="courses" />
        <Tile n={c.cardVerified} label="Verified scorecards" to="courses?f=cardverified" />
        <Tile n={c.cardComplete - c.cardVerified} label="Complete, not verified" to="courses?f=cardcomplete" />
        <Tile n={c.cardUsable} label="Usable, not complete" to="courses?f=cardincomplete" />
        <Tile n={c.mapComplete} label="Complete maps" />
        <Tile n={c.mapVerified} label="Verified maps" to="courses?f=verified" />
        <Tile n={c.mapPartial} label="Incomplete maps" to="courses?f=partial" />
        <Tile n={c.mapMissing} label="Courses with no map" to="courses?f=nomap" />
        <Tile n={c.noLocation} label="Courses with no location" to="courses?f=noloc" />
        <Tile n={c.merges} label="Duplicates merged" to="duplicates" />
        <Tile n={c.archived} label="Archived" to="courses?f=archived" />
      </div>
      {c.mapUnchecked > 0 && <p className="hint left">{c.mapUnchecked} saved map{c.mapUnchecked > 1 ? "s have" : " has"} not been compared with the scorecard yet. Use "Check all maps" under Review.</p>}
      <h2>Usage</h2>
      <div className="cda-tiles">
        <Tile n={c.rounds7} label="Rounds · last 7 days" />
        <Tile n={c.rounds30} label="Rounds · last 30 days" />
        <Tile n={c.scans30} label="Scorecards scanned · 30 days" />
      </div>
      <h2>Map provider · last {p.days} days</h2>
      {p.total === 0 ? <p className="hint left">No live OpenStreetMap lookups were recorded in this period (saved maps are served without one).</p> : (
        <div className="cda-tiles">
          <Tile n={p.total} label="Live lookups" />
          <Tile n={p.ok} label="Map found" />
          <Tile n={p.none} label="Nothing mapped there" />
          <Tile n={p.unavailable} label="Provider unreachable" tone={p.unavailable ? "warn" : ""} />
          <Tile n={p.withheld} label="Distances withheld" tone={p.withheld ? "warn" : ""} />
        </div>
      )}
      {(p.search || []).length > 0 && <>
        <h2>Course search · last {p.days} days</h2>
        <ul className="cda-svc" data-testid="cda-search">{p.search.map((s: any) => <li key={`${s.service}${s.status}`}><b>{s.service}</b><span>{s.status === 429 ? "Limit reached" : s.status === 401 || s.status === 403 ? "Key not accepted" : "No answer"}{s.status ? ` (${s.status})` : ""} · {s.n} {s.n === 1 ? "time" : "times"}, last on {s.last}</span></li>)}</ul>
      </>}
      <h2>Imports</h2>
      {imp && imp.counts ? <p className="hint left">{imp.name} on OpenStreetMap: {imp.counts.read} of {imp.counts.found} courses read, {imp.counts.holes} with nine or more holes. <button className="cda-link" onClick={() => go("imports")}>Open imports</button></p> : <p className="hint left">No state has been read. <button className="cda-link" onClick={() => go("imports")}>Open imports</button></p>}
      <p className="hint left cda-foot">{dash.lastMapEdit ? `Last map change ${when(dash.lastMapEdit)}. ` : ""}<button className="cda-link" onClick={() => void resetUsage()}>Reset usage counts</button></p>
    </div>
  );
}

function CourseDb({ list, f, q, setQ }: { list: Row[] | null; f: string; q: string; setQ: (s: string) => void }) {
  const flt = FILTERS.find((x) => x[0] === f) || FILTERS[0];
  const toks = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = useMemo(() => (list || []).filter(flt[2]).filter((c) => { const hay = `${c.name} ${c.where}`.toLowerCase(); return toks.every((t) => hay.includes(t)); }), [list, f, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const [n, setN] = useState(60);
  useEffect(() => { setN(60); }, [f, q]);
  return (
    <div data-testid="cda-courses">
      <div className="cda-h"><h1>Courses</h1><span className="cda-count">{list ? `${rows.length} of ${list.filter((c) => !c.archived).length}` : ""}</span></div>
      <div className="cda-search"><Search size={18} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by course or town" aria-label="Search the course database" />{q && <button className="cda-icon sm" onClick={() => setQ("")} aria-label="Clear search"><X size={16} /></button>}</div>
      <div className="cda-filters" role="group" aria-label="Filter courses">
        {FILTERS.map(([id, label, fn]) => { const cnt = (list || []).filter(fn).length; return <button key={id} className={f === id ? "on" : ""} aria-pressed={f === id} onClick={() => go(`courses${id === "all" ? "" : `?f=${id}`}`)}>{label}{list && id !== "all" ? <i>{cnt}</i> : null}</button>; })}
      </div>
      {!list && <p className="hint left"><span className="spin xs" /> Loading courses…</p>}
      {list && !rows.length && <p className="hint left">{q ? "No course matches that search." : "No courses in this view."}</p>}
      <div className="cda-list" role="list">
        {rows.slice(0, n).map((c) => (
          <button key={c.id} role="listitem" className="cda-row" data-course={c.id} onClick={() => go(`course/${c.id}`)}>
            <span className="cda-row-main"><b>{c.name}</b><span className="cda-row-sub">{[c.where, c.layout].filter(Boolean).join(" · ")}</span></span>
            <Chips c={c} />
            <ChevronRight size={18} className="cda-row-go" aria-hidden />
          </button>
        ))}
      </div>
      {rows.length > n && <button className="ghostbtn" onClick={() => setN(n + 120)}>Show more ({rows.length - n} more)</button>}
    </div>
  );
}

function CoursePage({ id, tab, row, adminKey, onChanged, link, from }: { id: string; tab: string; row: Row | null; adminKey: string; onChanged: () => void; link?: MapLink | null; from?: { view: string } | null }) {
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(""); const [where, setWhere] = useState("");
  const [msg, setMsg] = useState("");
  const [hist, setHist] = useState<any[] | null>(null);
  useEffect(() => { if (tab === "history") fetch(`/api/admin/courses/activity?id=${encodeURIComponent(id)}`, { headers: H }).then((r) => r.json()).then((d: any) => setHist(d.activity || [])).catch(() => setHist([])); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [tab, id]);
  const rename = async () => {
    if (!name.trim()) return;
    try { const d: any = await (await fetch("/api/admin/courses/rename", { method: "POST", headers: H, body: JSON.stringify({ id, name: name.trim(), where: where.trim() }) })).json(); if (d.ok) { setEdit(false); setMsg("Saved."); onChanged(); } else setMsg("Couldn't rename the course."); }
    catch { setMsg("Couldn't rename the course — check the connection."); }
  };
  const archive = async () => {
    const restore = !!row?.archived;
    if (!restore && !(await askConfirm("Archive this course? Golfers no longer find it in search. Its scorecard, maps and played rounds are kept, and you can restore it.", { confirmLabel: "Archive" }))) return;
    try { const d: any = await (await fetch("/api/admin/courses/archive", { method: "POST", headers: H, body: JSON.stringify({ id, restore }) })).json(); setMsg(d.ok ? (restore ? "Course restored." : "Course archived.") : "Couldn't update the course."); if (d.ok) onChanged(); }
    catch { setMsg("Couldn't update the course — check the connection."); }
  };
  const tabs: [string, string][] = [["scorecard", "Scorecard"], ["map", "Map"], ["history", "History"]];
  return (
    <div data-testid="cda-course" data-tab={tab}>
      {from ? <button className="cda-back" data-testid="cda-back-mapping" onClick={() => go(`mapping${from.view !== "active" ? `?view=${encodeURIComponent(from.view)}` : ""}`)}><ChevronLeft size={18} /> Mapping Center</button>
        : <button className="cda-back" onClick={() => go("courses")}><ChevronLeft size={18} /> Courses</button>}
      <div className="cda-coursehead">
        {edit ? (
          <div className="cda-rename">
            <input className="admin-pw" value={name} onChange={(e) => setName(e.target.value)} placeholder="Course name" aria-label="Course name" />
            <input className="admin-pw" value={where} onChange={(e) => setWhere(e.target.value)} placeholder="City, State" aria-label="City and state" />
            <div><button className="primary" onClick={() => void rename()}>Save</button><button className="ghostbtn" onClick={() => setEdit(false)}>Cancel</button></div>
          </div>
        ) : (
          <>
            <div className="cda-coursename"><h1>{row ? row.name : "Course"}</h1><p>{row ? [row.where, row.layout, row.tees ? `${row.tees} tee${row.tees > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ") : ""}</p>{row && <Chips c={row} />}</div>
            <div className="cda-courseacts">
              <button className="ghostbtn" onClick={() => { setName(row?.name || ""); setWhere(row?.where || ""); setEdit(true); }}><Pencil size={15} /> Rename</button>
              <button className="ghostbtn" onClick={() => void archive()}>{row?.archived ? <><ArchiveRestore size={15} /> Restore</> : <><Archive size={15} /> Archive</>}</button>
            </div>
          </>
        )}
      </div>
      {msg && <p className="hint left" role="status">{msg}</p>}
      {row?.map.assoc === "mismatch" && tab !== "map" && <div className="mw-suggest"><span>The map and the scorecard do not match{row.map.assocNote ? ` (${row.map.assocNote})` : ""}. Golfers get no distances until one of them is corrected.</span><button className="ghostbtn" onClick={() => go(`course/${id}/map`)}>Open the map</button></div>}
      <div className="cda-tabs" role="tablist">{tabs.map(([t, l]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => go(`course/${id}${t === "scorecard" ? "" : "/" + t}`)}>{l}</button>)}</div>
      {tab === "scorecard" && <div className="cda-panel"><CourseQAPanel key={link ? JSON.stringify(link) : ""} id={id} adminKey={adminKey} link={link} /></div>}
      {tab === "map" && <PinReview adminKey={adminKey} onChanged={onChanged} cid={id} go={go} />}
      {tab === "map" && <MapWorkspace key={`${id}|${link ? JSON.stringify(link) : ""}`} adminKey={adminKey} courseId={id} onChanged={onChanged} link={link} />}
      {tab === "history" && <div className="cda-panel">{!hist ? <p className="hint left"><span className="spin xs" /> Loading…</p> : <ActivityList rows={hist} showCourse={false} />}</div>}
    </div>
  );
}

function Review({ list, adminKey, onChanged }: { list: Row[] | null; adminKey: string; onChanged: () => void }) {
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [note, setNote] = useState("");
  const maps = (list || []).filter((c) => !c.archived && (c.map.assoc === "mismatch" || c.map.assoc === "review"));
  const noloc = (list || []).filter((c) => !c.archived && !c.located);
  const check = async () => {
    setNote(""); let after = "", done = 0, total = 0;
    try {
      do { const d: any = await (await fetch("/api/admin/courses/geoqa", { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify({ after, limit: 10 }) })).json(); if (!d.ok) break; done += d.checked.length; total = d.total; after = d.next || ""; setRun({ done, total }); } while (after);
      setNote(`Checked ${done} saved map${done === 1 ? "" : "s"}. The ones that need attention are listed here.`);
    } catch { setNote("The check stopped — check the connection and run it again."); }
    setRun(null); onChanged();
  };
  return (
    <div data-testid="cda-review">
      <div className="cda-h"><h1>Review</h1></div>
      <div className="cda-panel">
        <div className="cda-h"><h2>Maps to check{list ? ` · ${maps.length}` : ""}</h2><button className="ghostbtn" disabled={!!run} onClick={() => void check()}>{run ? `Checking… ${run.done}/${run.total}` : "Check all maps"}</button></div>
        {note && <p className="hint left" role="status">{note}</p>}
        <div className="cda-list">{maps.map((c) => (
          <button key={c.id} className="cda-row" onClick={() => go(`course/${c.id}/map`)}>
            <span className="cda-row-main"><b>{c.name}</b><span className="cda-row-sub">{c.map.assocNote || (c.map.assoc === "mismatch" ? "The mapped holes cannot be this scorecard" : "Some holes do not fit the scorecard")}</span></span>
            <span className="cda-chips"><span className={`cda-chip ${c.map.assoc === "mismatch" ? "bad" : "warn"}`}>{c.map.assoc === "mismatch" ? "Does not match" : "Check"}</span></span>
            <ChevronRight size={18} className="cda-row-go" aria-hidden />
          </button>
        ))}</div>
        {list && !maps.length && <p className="hint left">No saved map is flagged.</p>}
      </div>
      {noloc.length > 0 && (
        <div className="cda-panel">
          <h2>No location · {noloc.length}</h2>
          <div className="cda-list">{noloc.slice(0, 40).map((c) => <button key={c.id} className="cda-row" onClick={() => go(`course/${c.id}`)}><span className="cda-row-main"><b>{c.name}</b><span className="cda-row-sub">{[c.where, c.layout].filter(Boolean).join(" · ")}</span></span><ChevronRight size={18} className="cda-row-go" aria-hidden /></button>)}</div>
        </div>
      )}
      <PinReview adminKey={adminKey} onChanged={onChanged} go={go} />
      <div className="cda-panel"><CourseReviewQueue adminKey={adminKey} onReview={(id) => go(`course/${id}`)} /></div>
    </div>
  );
}

const LEFT: [string, string, (r: any) => boolean][] = [["all", "All", () => true], ["none", "No holes", (r) => r.st === "done" && !r.holes], ["part", "Not complete", (r) => r.st === "done" && r.holes > 0 && !r.whole], ["held", "Shapes to check", (r) => !!r.held], ["twice", "Drawn twice", (r) => !!r.twice], ["failed", "Not read", (r) => r.st === "failed"], ["card", "No scorecard", (r) => r.st === "done" && !r.card]];
// What OpenStreetMap has of a whole state, course by course. It reads and lists; nothing is imported from here.
function Imports({ adminKey }: { adminKey: string }) {
  const [job, setJob] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [running, setRunning] = useState(false);
  const [left, setLeft] = useState("all");
  const [more, setMore] = useState(40);
  const live = useRef(false);
  const ask = async (action: string, body?: any): Promise<any> => { const r = await fetch(`/api/admin/osm-import${action ? `?action=${action}` : ""}`, body === undefined ? { headers: { "x-admin-key": adminKey } } : { method: "POST", headers: { "x-admin-key": adminKey, "content-type": "application/json" }, body: JSON.stringify(body) }); if (!r.ok) throw new Error("http"); return r.json(); };
  const load = async () => { try { const j = await ask(""); setJob(j); if (Array.isArray(j.rows)) setRows(j.rows); } catch { /* the last answer stays */ } };
  useRefresh(load);
  useEffect(() => { void load(); return () => { live.current = false; }; /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const go2 = async (action: "start" | "resume" | "") => {
    if (live.current) return; live.current = true; setRunning(true); let bad = 0;
    try {
      let j: any = action ? await ask(action, action === "start" ? { region: "wi" } : {}) : job; setJob(j); if (action === "start") setRows([]);
      while (live.current && j?.status === "running") {
        await new Promise((r) => setTimeout(r, 1500)); if (!live.current) break;
        try { j = await ask("step", {}); bad = 0; setJob(j); if (j.row) setRows((l) => (l.length ? l.map((x) => (x.id === j.row.id ? j.row : x)) : l)); else await load(); } catch { if (++bad >= 5) break; }
      }
      await load();
    } catch { /* */ }
    live.current = false; setRunning(false);
  };
  const stop = async () => { live.current = false; try { setJob(await ask("cancel")); } catch { /* */ } setRunning(false); };
  const c = job?.counts, on = LEFT.find((x) => x[0] === left)!, shown = rows.filter(on[2]), open = job?.status === "running" || job?.status === "stopped";
  return (
    <div data-testid="cda-imports">
      <div className="cda-h"><h1>Imports</h1></div>
      <div className="cda-panel">
        <h2>Wisconsin on OpenStreetMap</h2>
        <p className="hint left">Reads and lists. Nothing is imported.</p>
        {c && <div className="cda-tiles"><Tile n={c.found} label="Found" /><Tile n={c.holes} label="Nine or more holes" /><Tile n={c.card} label="Scorecard" /><Tile n={c.confirmed} label="Confirmed" /><Tile n={c.held} label="Shapes to check" tone={c.held ? "warn" : ""} /><Tile n={c.failed} label="Not read" tone={c.failed ? "warn" : ""} /></div>}
        {c && <p className="hint left" role="status">{running ? "Reading" : job.status === "done" ? "Done" : "Stopped"} · {c.read} of {c.found} read{running && job.lastMessage ? ` · ${job.lastMessage}` : ""}</p>}
        {running ? <button className="ghostbtn" onClick={() => void stop()}>Stop</button> : <button className="primary" onClick={() => void go2(!c ? "start" : open || c.failed ? "resume" : "start")}>{!c ? "Read the state" : open ? "Continue" : c.failed ? "Ask again for those not read" : "Read the state again"}</button>}
      </div>
      {rows.length > 0 && <>
        <div className="cda-filters" role="group" aria-label="Which courses">{LEFT.map(([k, label, f]) => <button key={k} className={left === k ? "on" : ""} aria-pressed={left === k} onClick={() => { setLeft(k); setMore(40); }}>{label} <i>{rows.filter(f).length}</i></button>)}</div>
        <ul className="cda-activity">{shown.slice(0, more).map((r) => <li key={r.id}><div><b>{r.name || "Unnamed course"}</b></div><p>{r.st === "todo" ? "Not read yet" : r.why || "The map has its whole card."}{r.held ? ` ${r.held} shape${r.held > 1 ? "s" : ""} to check.` : ""}{r.twice ? " Drawn twice, or inside another of the same name." : ""}</p><span>{[r.holes ? `${r.holes} holes` : "", r.card ? "scorecard" : "", r.conf ? "confirmed" : ""].filter(Boolean).join(" · ") || "Not in GS2"}</span></li>)}</ul>
        {shown.length > more && <button className="ghostbtn" onClick={() => setMore(more + 100)}>Show more</button>}
        {!shown.length && <p className="hint left">None.</p>}
      </>}
    </div>
  );
}

function ActivityList({ rows, showCourse }: { rows: any[]; showCourse: boolean }) {
  if (!rows.length) return <p className="hint left">No changes recorded yet.</p>;
  return (
    <ul className="cda-activity">
      {rows.map((a, i) => (
        <li key={i}>
          <div><b>{OP_LABEL[a.op] || a.op}</b>{showCourse && a.course ? <button className="cda-link" onClick={() => a.courseId && go(`course/${a.courseId}/history`)}>{a.course}</button> : null}</div>
          <p>{a.reason}{a.evidence ? ` · ${a.evidence}` : ""}{a.changes ? ` · ${a.changes} change${a.changes > 1 ? "s" : ""}` : ""}</p>
          <span>{when(a.at)} · {String(a.by || "").startsWith("acct:") ? (a.byName || `Account ${String(a.by).slice(5, 13)}`) : String(a.by || "").startsWith("recovery-key") ? "Recovery password" : a.by}</span>
        </li>
      ))}
    </ul>
  );
}
// P12R3 — who may administer the platform. Owners only (the server enforces it; this panel is not shown otherwise).
// Adding and removing are confirmed and recorded with the acting account.
const whoLabel = (a: any, me: string) => (a.account === me ? "You" : a.label || `Account ${String(a.account).slice(0, 8)}`);
function Administrators({ adminKey, me }: { adminKey: string; me: string }) {
  const [d, setD] = useState<any>(null);
  const [uname, setUname] = useState("");
  const [role, setRole] = useState("data-admin");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const H = { "x-admin-key": adminKey, "content-type": "application/json" };
  const load = () => { fetch("/api/admin/administrators", { headers: H }).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => setD(null)); };
  useEffect(load, [adminKey]);
  const send = async (body: any, done: string) => {
    setBusy(true); setNote("");
    try { const r: any = await (await fetch("/api/admin/administrators", { method: "POST", headers: H, body: JSON.stringify(body) })).json(); setNote(r.ok ? done : r.message || (r.error === "forbidden" ? "Only a platform owner can do that." : "That did not go through.")); if (r.ok) setUname(""); }
    catch { setNote("That did not go through. Check the connection."); }
    setBusy(false); load();
  };
  const add = async () => {
    const u = uname.trim().toLowerCase(); if (!u) return;
    if (!(await askConfirm(`Add ${u} as ${role === "owner" ? "a platform owner? They can add and remove administrators" : "a data admin? They can change course scorecards and maps"}.`, { title: "Add administrator", confirmLabel: "Add" }))) return;
    await send({ action: "grant", username: u, role }, `${u} added.`);
  };
  const remove = async (a: any) => {
    if (!(await askConfirm(`Remove ${whoLabel(a, me)} as an administrator? Their access ends immediately, including any session they have open.`, { confirmLabel: "Remove" }))) return;
    await send({ action: "revoke", accountId: a.account }, "Administrator removed.");
  };
  if (!d || !d.ok) return null;
  const active = (d.admins as any[]).filter((a) => a.active);
  return (
    <div className="cda-panel cda-admins" data-testid="cda-administrators">
      <h2>Administrators</h2>
      <div className="cda-list">{active.map((a) => (
        <div key={a.account} className="cda-row cda-row-static" data-admin={a.account}>
          <span className="cda-row-main"><b>{whoLabel(a, me)}</b><span className="cda-row-sub">{a.role === "owner" ? "Owner" : "Data admin"}{a.bootstrap ? " · set in the deployment configuration" : a.reason ? ` · ${a.reason}` : ""}</span></span>
          {!a.bootstrap && <span className="cda-chips"><button className="ghostbtn" disabled={busy} onClick={() => void remove(a)}>Remove</button></span>}
        </div>
      ))}</div>
      <div className="cda-adminadd">
        <input aria-label="Username to add" placeholder="GS2 username" value={uname} autoCapitalize="none" autoCorrect="off" onChange={(e) => setUname(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
        <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}><option value="data-admin">Data admin</option><option value="owner">Owner</option></select>
        <button className="ghostbtn" disabled={busy || !uname.trim()} onClick={() => void add()}>Add</button>
      </div>
      {note && <p className="hint left" role="status">{note}</p>}
      {d.keyMode === "recovery" && <p className="hint left">Password kept for recovery. Its use is recorded.</p>}
      {d.audit.length > 0 && <details className="cda-adminlog"><summary>Changes ({d.audit.length})</summary>
        <ul className="cda-activity">{(d.audit as any[]).map((x, i) => <li key={i}><div><b>{OP_LABEL[x.op] || x.op}</b></div><p>{x.label || `Account ${String(x.account).slice(0, 8)}`}{x.role ? ` · ${x.role === "owner" ? "Owner" : "Data admin"}` : ""} · {x.reason}</p><span>{when(x.at)} · {byLabel(x.by, d.admins, me)}</span></li>)}</ul>
      </details>}
    </div>
  );
}
const byLabel = (by: string, admins: any[], me: string) => { const id = String(by || "").startsWith("acct:") ? String(by).slice(5) : ""; if (!id) return String(by || "").startsWith("recovery-key") ? "Recovery password" : by; const a = (admins || []).find((x) => x.account === id); return a ? whoLabel(a, me) : `Account ${id.slice(0, 8)}`; };
function Activity({ adminKey }: { adminKey: string }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { fetch("/api/admin/courses/activity", { headers: { "x-admin-key": adminKey } }).then((r) => r.json()).then((d: any) => setRows(d.activity || [])).catch(() => setRows([])); }, [adminKey]);
  return <div data-testid="cda-activity"><div className="cda-h"><h1>Activity</h1></div><div className="cda-panel">{!rows ? <p className="hint left"><span className="spin xs" /> Loading…</p> : <ActivityList rows={rows} showCourse />}</div></div>;
}
