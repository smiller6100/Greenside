import { useState, useEffect, useRef } from "react";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { ChevronLeft, Flag, Calendar, QrCode, MapPin, Copy, Check, Users, Building2, Image as ImageIcon, Send } from "lucide-react";
import { EventBrandSheet } from "../components/EventBrand";
import { QRCodeSVG } from "qrcode.react";
import QrShare from "../components/qr/QrShare"; // Workstream G
import InviteSheet from "../components/invite/InvitePanel"; // P13-H
import { computeStandings, computeTeams, fmtToPar } from "../lib/golf";
import { getOutingDetail, setOutingSchedule } from "../lib/org";
import { getAccount, authHeaders } from "../lib/account";
import { toDatetimeLocalInTz, datetimeLocalToUtc, formatInTz, validTz, wallClockExists, deviceTz } from "../lib/tz";
import DeleteComp from "../components/ui/DeleteComp"; import { outingFinal } from "../lib/outingFinal"; // P15-E
import RepeatOuting from "../components/RepeatOuting"; // P18 M6
import RegistrationManager from "./RegistrationManager";
import ScoringAssignment from "./ScoringAssignment";

// Stable, top-level outing-detail component (A.1). It is NOT nested in CourseMgmt, so periodic parent
// polling cannot remount it, interrupt editing, or reset its loading state. All requests are bound to the
// exact orgId/code/account from props; outstanding responses are invalidated on navigation/unmount via a
// monotonic sequence + a mounted flag. A foreign/unavailable org surfaces denied here — never a silent
// fallback to another org (the parent passes the deep link's orgId, and every fetch uses it).
export default function OutingDetailView({ orgId, code, onBack, onOpenLive }: {
  orgId: string; code: string; onBack: () => void; onOpenLive: (code: string, courseKey?: string | null) => void;
}) {
  const [d, setD] = useState<any>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "denied" | "notfound" | "deleted" | "error">("loading");
  const [editing, setEditing] = useState(false);
  const [schedLocal, setSchedLocal] = useState("");
  const [schedTz, setSchedTz] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState("");
  const [fmtSel, setFmtSel] = useState("");
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const editingRef = useRef(false);
  const acctRef = useRef<string>(getAccount()?.id || ""); // bind lifecycle to account identity too
  useEffect(() => { editingRef.current = editing; }, [editing]);

  // One fetch, bound to this orgId/code/account. Authorization is ALWAYS revalidated — even while the
  // schedule editor is open — but a successful refresh never overwrites an unsaved form.
  const load = async () => {
    const my = ++seqRef.current;
    const res = await getOutingDetail(orgId, code);
    // Invalidate on navigation, unmount, a newer request, or an account change.
    if (!mountedRef.current || my !== seqRef.current || (getAccount()?.id || "") !== acctRef.current) return;
    if (res.status === 401 || res.status === 403) { setD(null); setStatus("denied"); setEditing(false); return; } // revoked: drop sensitive data + close editor
    if (res.status === 410) { setD(null); setStatus("deleted"); setEditing(false); return; } // P15-E
    if (res.status === 404) { setD(null); setStatus("notfound"); setEditing(false); return; }
    if (!res.ok) { // transient refresh failure — keep data but EXPIRE GPS to unavailable
      if (d) setD((prev: any) => (prev ? { ...prev, gps: { available: false } } : prev)); else setStatus("error");
      return false;
    }
    if (editingRef.current) return; // authorization revalidated above; don't clobber the open editor
    setD(res); setStatus("ok");
  };

  useRefresh(load);
  // Mount/param change: bind to this exact orgId+code+account. Invalidate in-flight requests on change.
  useEffect(() => {
    mountedRef.current = true; seqRef.current++; acctRef.current = getAccount()?.id || "";
    setStatus("loading"); setD(null); setEditing(false); setSaveErr("");
    load();
    const t = setInterval(load, 20000); // keeps authorization revalidating, editor or not
    return () => { mountedRef.current = false; seqRef.current++; clearInterval(t); };
    /* eslint-disable-next-line */
  }, [orgId, code]);

  const o = d?.outing;
  // Seed the schedule editor from the stored value, in the EVENT's zone (not the device's).
  useEffect(() => {
    if (!o) return;
    const tz = o.schedule?.tz || deviceTz();
    setSchedTz(tz);
    setSchedLocal(o.schedule?.startsAt ? toDatetimeLocalInTz(o.schedule.startsAt, tz) : "");
    /* eslint-disable-next-line */
  }, [o?.code, o?.schedule?.startsAt, o?.schedule?.tz]);

  const back = <button className="cm-btn ghost sm" onClick={onBack}><ChevronLeft size={15} /> Outings</button>;
  if (status === "loading") return <div className="cm-panel">{back}<p className="cm-help" style={{ marginTop: 10 }}>Loading outing…</p></div>;
  if (status === "denied") return <div className="cm-panel">{back}<div className="cm-empty"><div className="eic"><Flag size={22} /></div><p>You don't have access to this outing.</p><p className="s">It may belong to another club, or your access changed.</p></div></div>;
  if (status === "deleted") return <div className="cm-panel">{back}<div className="cm-empty"><div className="eic"><Flag size={22} /></div><p>This outing was deleted.</p></div></div>;
  if (status === "notfound") return <div className="cm-panel">{back}<div className="cm-empty"><div className="eic"><Flag size={22} /></div><p>Outing not found.</p><p className="s">It may have been removed, or the link is for a different club.</p></div></div>;
  if (status === "error" || !o) return <div className="cm-panel">{back}<p className="cm-help" style={{ marginTop: 10 }}>Couldn't load this outing. <button className="cm-btn ghost sm" onClick={load}>Retry</button></p></div>;

  // ---- authoritative hole count (never assume 18) ----
  const holeCount = Number(o.holeCount) > 0 ? Number(o.holeCount) : 0; // 0 ⇒ unknown
  const isTeam = !!o.teamMode;
  // Count only VALID expected hole entries: integer hole numbers in range with a finite score — not
  // arbitrary object keys.
  const validHoles = (obj: any): number => {
    if (!obj || typeof obj !== "object") return 0;
    let n = 0;
    for (const k of Object.keys(obj)) {
      const hn = Number(k); const v = obj[k];
      // a valid entry is an in-range hole number with a positive NUMERIC score — null/""/NaN don't count
      if (Number.isInteger(hn) && hn >= 1 && (holeCount === 0 || hn <= holeCount) && typeof v === "number" && Number.isFinite(v) && v > 0) n++;
    }
    return n;
  };

  const byGroup: Record<string, any[]> = {};
  (o.players || []).forEach((p: any) => { const g = (p.group == null || p.group === "") ? "—" : String(p.group); (byGroup[g] ||= []).push(p); });
  const groupKeys = Object.keys(byGroup).sort();

  // Per-format progress. Individual: holes the WHOLE group has entered (min across golfers); completion
  // requires EVERY golfer to have holeCount entries. Team-ball: the team's entered holes (not per golfer).
  const groupEntered = (g: string): number => isTeam
    ? validHoles(o.teamScores?.[g])
    : (byGroup[g].length ? Math.min(...byGroup[g].map((p: any) => validHoles(o.scores?.[p.id]))) : 0);
  const groupStarted = (g: string): boolean => isTeam
    ? validHoles(o.teamScores?.[g]) > 0
    : byGroup[g].some((p: any) => validHoles(o.scores?.[p.id]) > 0);
  const groupComplete = (g: string): boolean => holeCount > 0 && (isTeam
    ? validHoles(o.teamScores?.[g]) >= holeCount
    : byGroup[g].every((p: any) => validHoles(o.scores?.[p.id]) >= holeCount));

  const rosterSize = (o.players || []).length;
  const scoringGroups = groupKeys.filter(groupStarted).length;
  const anyStarted = groupKeys.some(groupStarted);
  const allComplete = holeCount > 0 && groupKeys.length > 0 && groupKeys.every(groupComplete);
  const scoringLabel = !anyStarted ? "No scores entered yet" : allComplete ? "All holes entered" : "Scoring in progress";

  // GPS: distinguish unavailable from an authoritative zero.
  const gpsUnavail = d.gps && d.gps.available === false;
  const gpsGolfers = d.gps?.golfers ?? 0;
  const gpsLabel = gpsUnavail ? "GPS status unavailable" : gpsGolfers > 0 ? `${gpsGolfers} sharing GPS now${d.gps.groups ? ` · ${d.gps.groups} group${d.gps.groups > 1 ? "s" : ""}` : ""}` : "No one sharing GPS now";

  // ---- leaderboard via the authoritative engine. A.3 Phase 3: a team format (scramble / best ball /
  // best 2) shows ONE standing per playing group via computeTeams; otherwise it's the per-golfer board. ----
  const st: any = { players: o.players, scores: o.scores, course: (o.holes || []).map((h: any) => ({ num: h.num, par: h.par, si: h.si })), handicapMode: o.handicapMode, formats: o.formats, teamMode: o.teamMode, teamScores: o.teamScores, teams: o.teams, sixesMode: o.sixesMode, wolf: o.wolf };
  const teamLabel = o.teamMode === "scramble" ? "Scramble" : o.teamMode === "bestball" ? "Best ball" : o.teamMode === "best2" ? "Best 2" : "";
  const rankTies = (rows: any[], val: (s: any) => number) => {
    const pn: number[] = []; rows.forEach((s, i) => pn.push(i > 0 && val(s) === val(rows[i - 1]) ? pn[i - 1] : i + 1));
    const pc: Record<number, number> = {}; pn.forEach((r) => (pc[r] = (pc[r] || 0) + 1));
    return pn.map((r) => (pc[r] > 1 ? "T" + r : String(r)));
  };
  let enabledFormats: string[]; let fmt: string; let standings: any[]; let dispOf: (s: any) => string; let rankLabel: string[];
  if (isTeam) {
    enabledFormats = [teamLabel]; fmt = teamLabel; // single team standing — no format selector
    standings = computeTeams(st).filter((r: any) => r.thru > 0)
      .map((r: any) => ({ id: "g" + r.group, name: (o.groupNames && o.groupNames[r.group]) || (r.names || []).join(", ") || ("Group " + r.group), thru: r.thru, _val: r.toPar }));
    dispOf = (s: any) => fmtToPar(s._val);
    rankLabel = rankTies(standings, (s) => s._val);
  } else {
    enabledFormats = ["net", "gross", "stableford", "chicago"].filter((f) => o.formats?.[f]);
    fmt = enabledFormats.includes(fmtSel) ? fmtSel : (enabledFormats[0] || "net");
    standings = computeStandings(st, fmt).filter((s: any) => s.thru > 0);
    const valOf = (s: any) => fmt === "stableford" ? s.points : fmt === "chicago" ? s.chicago : fmt === "gross" ? s.toParGross : s.toParNet;
    dispOf = (s: any) => fmt === "stableford" ? `${s.points} pts` : fmt === "chicago" ? `${s.chicago} pts` : fmtToPar(valOf(s));
    rankLabel = rankTies(standings, valOf);
  }

  // The join front door (#/join/<code>): a registration-run outing asks the golfer to find their name and check in with
  // their group; a plain outing goes straight on to its scorecard. The scorecard address itself (#/r/<code>) offered a
  // self-join that the server refuses once the club runs registration.
  const joinLink = `${location.origin}${location.pathname}#/join/${o.code}`;
  const fmtNames = isTeam ? teamLabel : (enabledFormats.map((k) => k[0].toUpperCase() + k.slice(1)).join(" · ") || "Net");
  const schedText = o.schedule?.startsAt && o.schedule?.tz ? formatInTz(o.schedule.startsAt, o.schedule.tz) + ` (${o.schedule.tz})`
    : o.schedule?.startsAt ? formatInTz(o.schedule.startsAt, deviceTz()) : "Not scheduled";

  const handleSaveResult = (r: any) => {
    if (r && r.ok) { setEditing(false); load(); return; }
    if (r && (r.status === 401 || r.status === 403)) { setD(null); setStatus("denied"); setEditing(false); return; } // revoked: invalidate displayed data
    const msgs: Record<string, string> = { "invalid-tz": "That time zone isn't valid.", "missing-tz": "A scheduled time needs a valid time zone.", "invalid-startsAt": "That date/time isn't valid.", "missing-startsAt": "Enter a date and time.", "invalid-body": "Couldn't save — please try again." };
    setSaveErr((r && msgs[r.error]) || "Couldn't save the schedule — try again.");
  };
  const doSave = async (clear?: boolean) => {
    setSaveErr("");
    if (clear) { setSaving(true); const r = await setOutingSchedule(orgId, o.code, null, ""); if (!mountedRef.current) return; setSaving(false); handleSaveResult(r); return; }
    const tz = schedTz.trim();
    if (!validTz(tz)) { setSaveErr("Enter a valid time zone, e.g. America/Chicago."); return; }
    if (!schedLocal) { setSaveErr("Enter a date and time."); return; }
    if (!wallClockExists(schedLocal, tz)) { setSaveErr("That time doesn't exist on the daylight-saving change day — pick another time."); return; }
    const ms = datetimeLocalToUtc(schedLocal, tz);
    if (ms == null) { setSaveErr("Enter a valid date and time."); return; }
    setSaving(true);
    const r = await setOutingSchedule(orgId, o.code, ms, tz);
    if (!mountedRef.current) return;
    setSaving(false);
    handleSaveResult(r);
  };

  return <OutingDetailBody {...{ orgId, code, o, d, back, onBack, joinLink, fmtNames, schedText, editing, setEditing, schedLocal, setSchedLocal, schedTz, setSchedTz, saving, saveErr, onOpenLive, rosterSize, scoringGroups, gpsUnavail, gpsGolfers, scoringLabel, gpsLabel, groupKeys, byGroup, groupEntered, groupStarted, groupComplete, holeCount, enabledFormats, fmt, setFmtSel, standings, dispOf, rankLabel, saveSchedule: doSave }} />;
}

// Presentational body (keeps the data component above focused on lifecycle/compute).
function OutingDetailBody(p: any) {
  const [copied, setCopied] = useState("");
  const copy = async (t: string, k: string) => { try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(""), 1400); } catch { /* */ } };
  const o = p.o;
  const prog = (g: string) => p.holeCount > 0 ? `thru ${p.groupEntered(g)} of ${p.holeCount}` : `${p.groupEntered(g)} holes entered`;
  // Real registration counts for "At a glance" (replaces the former Planned placeholders). Lightweight,
  // bound to this outing, refreshed on a gentle interval; failure leaves the tiles blank, never wrong.
  const [regCounts, setRegCounts] = useState<any>(null);
  const [inGroups, setInGroups] = useState<number | null>(null); // authoritative "in groups" (members),
  // fetched from /scoring which also auto-forms registered groups, so At a glance matches the roster below.
  useEffect(() => {
    let dead = false;
    const pull = async () => {
      try {
        const [rr, sr] = await Promise.all([
          fetch(`/api/org/${p.orgId}/outing/${p.code}/registrations?limit=1`, { headers: authHeaders() }),
          fetch(`/api/org/${p.orgId}/outing/${p.code}/scoring`, { headers: authHeaders() }),
        ]);
        if (dead) return;
        if (rr.ok) { const d: any = await rr.json(); if (!dead && d.ok) setRegCounts(d.counts); }
        if (sr.ok) { const d: any = await sr.json(); if (!dead && d.ok) setInGroups((d.members || []).length); }
      } catch { /* leave blank */ }
    };
    pull(); const t = setInterval(pull, 20000);
    return () => { dead = true; clearInterval(t); };
  }, [p.orgId, p.code]);
  const [brandOpen, setBrandOpen] = useState(false), [inviting, setInviting] = useState(false), [repeat, setRepeat] = useState(false);
  const rc = regCounts || {};
  const notArrived = regCounts ? Math.max(0, (rc.registered || 0) - (rc.checkedIn || 0)) : null;
  // The starter's "Check-in" opens here at the golfers. Panels above them fill in as they load, so the place is held
  // until the page has settled, or until the person moves it themselves.
  useEffect(() => {
    if (!/\/registration$/.test(location.hash)) return;
    const at = document.getElementById("od-registration"); if (!at?.parentElement) return; // (the body keeps the screen's height: the page that grows is the panels' own)
    const go = () => at.scrollIntoView({ block: "start" }), seen = new ResizeObserver(go), by = ["pointerdown", "wheel", "touchstart", "keydown"];
    const stop = () => { seen.disconnect(); clearTimeout(t); by.forEach((e) => removeEventListener(e, stop)); }, t = setTimeout(stop, 8000);
    go(); seen.observe(at.parentElement); by.forEach((e) => addEventListener(e, stop, { passive: true })); return stop;
  }, []);
  const goTo = (id: string) => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
  return (
    <>
      <div className="od-head">{p.back}{o.env === "test" && <span className="cm-chip">Sandbox · test</span>}
        <span className="od-acts">
          {/* A club outing's title banner and leaderboard sponsor: the same sheet a tournament uses. A club outing had no
              way to set them (the sponsor tools in the scorecard need the organiser key of a golfer-made outing). */}
          {p.d.canManageEvents && <button className="cm-btn ghost sm" data-testid="od-brand" onClick={() => setBrandOpen(true)}><ImageIcon size={14} /> Sponsor and banner</button>}
          {o.status !== "cancelled" && <button className="cm-btn ghost sm" data-testid="od-invite" onClick={() => setInviting(true)}><Send size={14} /> Invite</button>}
          <button className="cm-btn ghost sm" onClick={() => copy(p.joinLink, "join")}>{copied === "join" ? <Check size={14} /> : <Copy size={14} />} Join link</button></span></div>
      {inviting && <InviteSheet to={`#/join/${o.code}`} title={o.name || "Golf outing"} text={`You're invited to ${o.name || "our golf outing"}. Pick your group here:`} onClose={() => setInviting(false)} />}{/* P13-H */}
      {brandOpen && <EventBrandSheet orgId={p.orgId} code={o.code} onClose={() => setBrandOpen(false)} />}

      {repeat && <RepeatOuting orgId={p.orgId} code={o.code} name={o.name} startsAt={o.schedule?.startsAt ?? null} tz={o.schedule?.tz ?? null} onClose={() => setRepeat(false)} onList={() => { setRepeat(false); p.onBack(); }} />}

      <div className="od-nav">
        <button className="od-navbtn" onClick={() => goTo("od-overview")}>Overview</button>
        <button className="od-navbtn" onClick={() => goTo("od-registration")}>Registration</button>
        <button className="od-navbtn" onClick={() => goTo("od-groups")}>Groups</button>
        <button className="od-navbtn" onClick={() => p.onOpenLive(o.code, o.courseKey)}>Live course</button>
      </div>
      <div id="od-overview" />


      <div className="cm-panel"><div className="od-top">
        <div className="od-flag"><Flag size={22} /></div>
        <div style={{ minWidth: 0, flex: 1 }}><h2 style={{ margin: 0 }}>{o.name}</h2>
          <div className="cm-help" style={{ marginTop: 2 }}>{o.courseName || "Course not set"} · {p.fmtNames} · Code {o.code}</div></div>
        <div className="od-qr"><QRCodeSVG value={p.joinLink} size={84} bgColor="#ffffff" fgColor="#142640" level="M" title="Scan to join this outing" /><div className="cm-help" style={{ textAlign: "center", marginTop: 4, fontSize: 11 }}><QrCode size={11} /> Scan to join</div><QrShare value={p.joinLink} title={`Join ${o.name}`} className="qrs-compact" /></div>
      </div></div>

      <div className="od-grid">
        <div className="cm-panel"><div className="sh">Schedule</div>
          {!p.editing ? (
            <div className="cm-roster"><span className="av"><Calendar size={15} /></span><div style={{ flex: 1 }}><div className="nm">{p.schedText}</div><div className="sub">{o.schedule?.startsAt ? "Event start time" : "No start time set"}</div></div>
              {p.d.canManageEvents && <><button className="cm-btn ghost sm" data-testid="od-repeat" onClick={() => setRepeat(true)}>Repeat</button><button className="cm-btn ghost sm" onClick={() => p.setEditing(true)}>{o.schedule?.startsAt ? "Edit" : "Set"}</button></>}</div>
          ) : (
            <div className="cm-field"><label>Start date &amp; time</label>
              <input className="cm-input" type="datetime-local" value={p.schedLocal} onChange={(e) => p.setSchedLocal(e.target.value)} />
              <label style={{ marginTop: 8 }}>Event time zone (IANA)</label>
              <input className="cm-input" value={p.schedTz} onChange={(e) => p.setSchedTz(e.target.value)} placeholder="e.g. America/Chicago" />
              {p.saveErr && <div className="cm-msg" style={{ color: "var(--over)" }}>{p.saveErr}</div>}
              <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                <button className="cm-btn primary sm" disabled={p.saving} onClick={() => p.saveSchedule(false)}>{p.saving ? "Saving…" : "Save schedule"}</button>
                <button className="cm-btn ghost sm" onClick={() => { p.setEditing(false); }}>Cancel</button>
                {o.schedule?.startsAt && <button className="cm-btn ghost sm" style={{ marginLeft: "auto" }} disabled={p.saving} onClick={() => p.saveSchedule(true)}>Clear</button>}
              </div></div>
          )}
        </div>

        <div className="cm-panel"><div className="sh">At a glance</div>
          <div className="od-stats">
            <div className="od-stat"><div className="n">{regCounts ? (rc.registered || 0) : "—"}</div><div className="l">Registered</div></div>
            <div className="od-stat"><div className="n">{regCounts ? (rc.checkedIn || 0) : "—"}</div><div className="l">Checked-in</div></div>
            <div className="od-stat"><div className="n">{inGroups != null ? inGroups : p.rosterSize}</div><div className="l">In groups</div></div>
            <div className="od-stat"><div className="n">{p.gpsUnavail ? "—" : p.gpsGolfers}</div><div className="l">Sharing GPS</div></div>
          </div>
          <div className="od-status">
            <span className="cm-chip">{p.scoringLabel}</span> <span className="cm-chip">{p.gpsLabel}</span>
            {notArrived != null && notArrived > 0 && <span className="cm-chip">{notArrived} not arrived</span>}
            {regCounts && (rc.waitlisted || 0) > 0 && <span className="cm-chip">{rc.waitlisted} waitlisted</span>}
          </div>
          <button className="cm-btn primary sm" style={{ marginTop: 12 }} onClick={() => p.onOpenLive(o.code, o.courseKey)}><MapPin size={14} /> Open Live Course for this outing</button>
        </div>
      </div>

      <div className="od-grid">
        <div className="cm-panel"><div className="od-lbhead"><div className="sh">Leaderboard</div>
          {p.enabledFormats.length > 1 && <select className="cm-input" aria-label="Leaderboard format" style={{ width: "auto", padding: "5px 8px", fontSize: 12 }} value={p.fmt} onChange={(e) => p.setFmtSel(e.target.value)}>{p.enabledFormats.map((f: string) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1)}</option>)}</select>}</div>
          {p.standings.length === 0 ? <p className="cm-help">No scores yet.</p> : (
            <table className="od-lb"><tbody>
              {p.standings.map((s: any, i: number) => (
                <tr key={s.id}><td className="pos">{p.rankLabel[i]}</td><td className="nm">{s.name}</td><td className="sc">{p.dispOf(s)}</td><td className="th">thru {s.thru}</td></tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>

      <div className="cm-panel" id="od-registration"><div className="sh"><Users size={15} /> Registration</div>
        <RegistrationManager orgId={p.orgId} code={p.code} />
      </div>

      <div className="cm-panel" id="od-groups"><div className="sh"><Flag size={15} /> Groups</div>
        <ScoringAssignment orgId={p.orgId} code={p.code} />
      </div>
      {p.d.canManageEvents && <DeleteComp final={outingFinal({ ...o, course: o.holes }, false)} className="cm-btn ghost sm p15-del-out danger" name={o.name || "Outing"} comp={{ kind: "outing", code: o.code, orgId: p.orgId }} onDeleted={p.onBack} />}
    </>
  );
}
