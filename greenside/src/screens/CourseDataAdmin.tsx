// Course Data Admin: find a course, build its map, add its scorecard, check it, publish it, go on to the next. Platform administration only: every request
// is checked by the server; it is separate from Course Management (a club's own events and staff), which has no route into it.
//   #/admin                       Find a Course: GS2 and OpenStreetMap in one search
//   #/admin/courses[?f=filter]    Course Database
//   #/admin/review[?view=]        Needs Review: the one queue (#/admin/mapping, the old address, opens it too)
//   #/admin/imports[?state=wi]    Statewide Imports
//   #/admin/course/<id>/{overview|scorecard|map}   the Course Workspace, wherever the course was picked
//   in the menu: #/admin/issues (platform owners), #/admin/activity, #/admin/system
// Nothing here deletes data: a course is archived (hidden from golfer search, restorable), merged or corrected.
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { useEffect, useMemo, useState } from "react";
import { Database, ClipboardCheck, DownloadCloud, History as HistoryIcon, X, Search, ChevronRight, MessageSquareWarning, Settings2 } from "lucide-react";
import { LogoMark } from "../components/Logo";
import MappingCenter from "../components/admin12/MappingCenter";
import FindCourse from "../components/admin12/FindCourse";
import CourseWorkspace, { type From } from "../components/admin12/CourseWorkspace";
import Statewide from "../components/admin12/Statewide";
import More from "../components/admin12/More";
import Issues from "../components/admin12/Issues"; // P16
import SystemPanel from "../components/admin12/SystemPanel"; // GAP-4h
import { Chips, Tile, ActivityList, OP_LABEL, when, go, type Row } from "../components/admin12/shared";
import { courseStage, isMapped, isPlayable, isVerified } from "../lib/courseReady";
import { askConfirm } from "../components/ui/ask9";
import { adminSessionEnd, adminKeyGet, adminKeySet, adminKeyClear, adminAccess, adminSignIn, adminWhoGet, adminWhoClear, type AdminAccess, type AdminWho } from "../lib/adminSession";

// [route, label, icon, short label for a phone]
const NAV: [string, string, any, string][] = [["", "Find a Course", Search, "Find"], ["courses", "Course Database", Database, "Database"], ["review", "Needs Review", ClipboardCheck, "Review"], ["imports", "Statewide Imports", DownloadCloud, "Statewide"]];
const FILTERS: [string, string, (c: Row) => boolean][] = [
  ["all", "All", (c) => !c.archived],
  ["discovered", "Discovered", (c) => !c.archived && courseStage(c) === "discovered"],
  ["mapped", "Mapped", (c) => !c.archived && isMapped(c)],
  ["playable", "Playable", (c) => !c.archived && isPlayable(c)],
  ["both", "Verified", (c) => !c.archived && isVerified(c)],
  ["draft", "Not published", (c) => c.draft],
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
const parse = () => { const h = location.hash.replace(/^#\/admin\/?/, ""); const [p, q] = h.split("?"); const seg = p.split("/").filter(Boolean); const qs = new URLSearchParams(q || "");
  // P12R3 — deep link to a hole: #/admin/course/<id>/map?layout=<layout>&hole=<n>&issue=<code>&msg=<text>
  const hole = Number(qs.get("hole")); const link = qs.has("hole") || qs.has("issue") || qs.has("layout") || qs.has("msg") || qs.has("build") ? { layout: qs.get("layout") || null, hole: Number.isInteger(hole) && hole >= 1 && hole <= 36 ? hole : null, tee: qs.get("tee"), issue: qs.get("issue"), msg: qs.get("msg"), ...(qs.has("build") ? { build: true } : {}) } : null;
  // where the course was opened from: Back returns there, and a state's list goes on to its next course
  const fq = qs.get("from") || "", mc = /^mapping(?:\.([a-z-]{1,20}))?$/.exec(fq), st = /^state\.([a-z]{2})$/.exec(fq);
  const from: From = mc ? { to: `review${mc[1] ? `?view=${mc[1]}` : ""}`, label: "Needs Review" } : st ? { to: `imports?state=${st[1]}`, label: "Statewide Imports", state: st[1] } : fq === "find" ? { to: "", label: "Find a Course" } : null;
  return { seg, f: qs.get("f") || "all", link, from, fromQ: from ? fq : "" }; };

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
  const sec = route.seg[0] === "mapping" || route.seg[0] === "duplicates" ? "review" : route.seg[0] || "";
  useRefresh(reload, !!key && sec !== "course"); // never under a course being edited
  const owner = !who || who.role === "owner", navOn = sec !== "course" ? sec : route.from ? route.from.to.split("?")[0] : "courses";
  const whoSay = who ? `${who.name || "Signed in"} · ${who.role === "owner" ? "Owner" : "Data admin"}` : "Admin password";
  const tab = route.seg[2] || (route.link ? "scorecard" : "overview"), mapping = sec === "course" && tab === "map"; // a reported hole without a tab is a hole of the scorecard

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
    <div className={`cda ${mapping ? "cda-map" : ""}`} data-testid="course-data-admin">
      <header className="cda-top">
        <div className="cda-brand"><LogoMark size={22} /><span>GS2</span><em>Course Data Admin</em></div>
        <span className="cda-who" data-testid="cda-who">{whoSay}</span>
        <More id="cda-more" label="More" head={whoSay} items={[owner && { label: `Reported issues${dash?.counts?.issues ? ` (${dash.counts.issues})` : ""}`, icon: <MessageSquareWarning size={16} aria-hidden />, on: () => go("issues") }, { label: "Activity", icon: <HistoryIcon size={16} aria-hidden />, on: () => go("activity") }, { label: "System", icon: <Settings2 size={16} aria-hidden />, on: () => go("system") }]} />
        <button className="cda-icon" onClick={exit} aria-label="Exit Course Data Admin"><X size={20} /></button>
      </header>
      <nav className="cda-nav n4" aria-label="Course Data Admin sections">
        {NAV.map(([p, label, Icon, short]) => <button key={p} className={navOn === p ? "on" : ""} aria-current={navOn === p ? "page" : undefined} title={label} onClick={() => go(p)}><Icon size={18} aria-hidden /><span className="cda-nav-l">{label}</span><span className="cda-nav-s">{short}</span></button>)}
      </nav>
      <main className={`cda-main ${mapping ? "wide" : ""}`}>
        {err && <p className="err" role="alert">{err} <button className="ghostbtn sm" onClick={() => void reload()}>Try again</button></p>}
        {sec === "" && <FindCourse adminKey={key} list={list} counts={dash?.counts} onChanged={reload} />}
        {sec === "courses" && <CourseDb list={list} f={route.f} q={q} setQ={setQ} />}
        {sec === "course" && route.seg[1] && <CourseWorkspace key={route.seg[1]} id={route.seg[1]} tab={tab} row={(list || []).find((c) => c.id === route.seg[1]) || null} adminKey={key} onChanged={reload} link={route.link} from={route.from} fromQ={route.fromQ} />}
        {sec === "review" && <MappingCenter adminKey={key} go={go} list={list} onChanged={reload} />}
        {sec === "imports" && <Statewide adminKey={key} onChanged={reload} />}
        {sec === "system" && <Dashboard dash={dash} adminKey={key} onReset={reload} />}
        {sec === "system" && access && access.accounts && (!who || who.role === "owner") && <Administrators adminKey={key} me={who ? who.account : ""} />}
        {sec === "system" && dash && <SystemPanel adminKey={key} />}{/* GAP-4h: read-only readiness + health, owner review lists */}
        {sec === "issues" && <Issues adminKey={key} go={go} id={route.seg[1]} cards={dash?.counts?.cardAttention ?? null} />}
        {sec === "activity" && <Activity adminKey={key} />}
      </main>
    </div>
  );
}

function Dashboard({ dash, adminKey, onReset }: { dash: any; adminKey: string; onReset: () => void }) {
  if (!dash) return <p className="hint left"><span className="spin xs" /> Loading…</p>;
  const c = dash.counts, p = dash.provider;
  const resetUsage = async () => { if (!(await askConfirm("Reset all usage counts? This clears the rounds and scans totals (used before launch to clear test data).", { confirmLabel: "Reset counts" }))) return; await fetch("/api/admin/stats/reset", { method: "POST", headers: { "x-admin-key": adminKey } }).catch(() => {}); onReset(); };
  return (
    <div data-testid="cda-dashboard">
      <div className="cda-h"><h1>System</h1></div>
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
      <div className="cda-h"><h1>Course Database</h1><span className="cda-count">{list ? `${rows.length} of ${list.filter((c) => !c.archived).length}` : ""}</span></div>
      <div className="cda-search"><Search size={18} aria-hidden /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by course or town" aria-label="Search the course database" />{q && <button className="cda-icon sm" onClick={() => setQ("")} aria-label="Clear search"><X size={16} /></button>}</div>
      <div className="cda-filters" role="group" aria-label="Filter courses">
        {FILTERS.map(([id, label, fn]) => { const cnt = (list || []).filter(fn).length; return <button key={id} className={f === id ? "on" : ""} aria-pressed={f === id} onClick={() => go(`courses${id === "all" ? "" : `?f=${id}`}`)}>{label}{list && id !== "all" ? <i>{cnt}</i> : null}</button>; })}
      </div>
      {!list && <p className="hint left"><span className="spin xs" /> Loading courses…</p>}
      {list && !rows.length && <p className="hint left">{q ? "No course matches that search." : "No courses in this view."}</p>}
      <div className="cda-list" role="list">
        {rows.slice(0, n).map((c) => (
          <button key={c.id} role="listitem" className="cda-row" data-course={c.id} onClick={() => go(`course/${c.id}/overview`)}>
            <span className="cda-row-main"><b>{c.name}</b><span className="cda-row-sub">{[c.where, c.holes ? c.layout : ""].filter(Boolean).join(" · ")}</span></span>
            <Chips c={c} />
            <ChevronRight size={18} className="cda-row-go" aria-hidden />
          </button>
        ))}
      </div>
      {rows.length > n && <button className="ghostbtn" onClick={() => setN(n + 120)}>Show more ({rows.length - n} more)</button>}
    </div>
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
