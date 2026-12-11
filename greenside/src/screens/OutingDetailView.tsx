import { useState, useEffect, useRef } from "react";
import { ChevronLeft, Flag, Calendar, QrCode, MapPin, Copy, Check, Users, Building2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { computeStandings, fmtToPar } from "../lib/golf";
import { getOutingDetail, setOutingSchedule } from "../lib/org";
import { getAccount, authHeaders } from "../lib/account";
import { toDatetimeLocalInTz, datetimeLocalToUtc, formatInTz, validTz, wallClockExists, deviceTz } from "../lib/tz";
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
  const [status, setStatus] = useState<"loading" | "ok" | "denied" | "notfound" | "error">("loading");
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
    if (res.status === 404) { setD(null); setStatus("notfound"); setEditing(false); return; }
    if (!res.ok) { // transient refresh failure — keep data but EXPIRE GPS to unavailable
      if (d) setD((prev: any) => (prev ? { ...prev, gps: { available: false } } : prev)); else setStatus("error");
      return;
    }
    if (editingRef.current) return; // authorization revalidated above; don't clobber the open editor
    setD(res); setStatus("ok");
  };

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

  // ---- leaderboard via the authoritative engine; supports multiple enabled formats, ties, points ----
  const enabledFormats = ["net", "gross", "stableford", "chicago"].filter((f) => o.formats?.[f]);
  const fmt = enabledFormats.includes(fmtSel) ? fmtSel : (enabledFormats[0] || "net");
  const st: any = { players: o.players, scores: o.scores, course: (o.holes || []).map((h: any) => ({ num: h.num, par: h.par, si: h.si })), handicapMode: o.handicapMode, formats: o.formats, teamMode: o.teamMode, teamScores: o.teamScores, teams: o.teams, sixesMode: o.sixesMode, wolf: o.wolf };
  const standings = computeStandings(st, fmt).filter((s: any) => s.thru > 0);
  const valOf = (s: any) => fmt === "stableford" ? s.points : fmt === "chicago" ? s.chicago : fmt === "gross" ? s.toParGross : s.toParNet;
  const dispOf = (s: any) => fmt === "stableford" ? `${s.points} pts` : fmt === "chicago" ? `${s.chicago} pts` : fmtToPar(valOf(s));
  // Standard competition ranking with ties: equal scores share the same numeric position; then every
  // member of a tie (the FIRST one included) is labelled "T<pos>".
  const posNum: number[] = [];
  standings.forEach((s: any, i: number) => { posNum.push(i > 0 && valOf(s) === valOf(standings[i - 1]) ? posNum[i - 1] : i + 1); });
  const posCount: Record<number, number> = {};
  posNum.forEach((r) => { posCount[r] = (posCount[r] || 0) + 1; });
  const rankLabel = posNum.map((r) => (posCount[r] > 1 ? "T" + r : String(r)));

  const joinLink = `${location.origin}${location.pathname}#/r/${o.code}`;
  const fmtNames = enabledFormats.map((k) => k[0].toUpperCase() + k.slice(1)).join(" · ") || "Net";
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

  return <OutingDetailBody {...{ orgId, code, o, d, back, joinLink, fmtNames, schedText, editing, setEditing, schedLocal, setSchedLocal, schedTz, setSchedTz, saving, saveErr, onOpenLive, rosterSize, scoringGroups, gpsUnavail, gpsGolfers, scoringLabel, gpsLabel, groupKeys, byGroup, groupEntered, groupStarted, groupComplete, holeCount, enabledFormats, fmt, setFmtSel, standings, dispOf, rankLabel, saveSchedule: doSave }} />;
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
  useEffect(() => {
    let dead = false;
    const pull = async () => {
      try {
        const r = await fetch(`/api/org/${p.orgId}/outing/${p.code}/registrations?limit=1`, { headers: authHeaders() });
        if (!r.ok || dead) return;
        const d: any = await r.json();
        if (!dead && d.ok) setRegCounts(d.counts);
      } catch { /* leave blank */ }
    };
    pull(); const t = setInterval(pull, 20000);
    return () => { dead = true; clearInterval(t); };
  }, [p.orgId, p.code]);
  const rc = regCounts || {};
  const notArrived = regCounts ? Math.max(0, (rc.registered || 0) - (rc.checkedIn || 0)) : null;
  const goTo = (id: string) => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
  return (
    <>
      <div className="od-head">{p.back}{o.env === "test" && <span className="cm-chip">Sandbox · test</span>}
        <button className="cm-btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => copy(p.joinLink, "join")}>{copied === "join" ? <Check size={14} /> : <Copy size={14} />} Join link</button></div>

      <div className="od-nav">
        <button className="od-navbtn" onClick={() => goTo("od-overview")}>Overview</button>
        <button className="od-navbtn" onClick={() => goTo("od-registration")}>Registration</button>
        <button className="od-navbtn" onClick={() => goTo("od-groups")}>Groups &amp; passes</button>
        <button className="od-navbtn" onClick={() => p.onOpenLive(o.code, o.courseKey)}>Live course</button>
      </div>
      <div id="od-overview" />


      <div className="cm-panel"><div className="od-top">
        <div className="od-flag"><Flag size={22} /></div>
        <div style={{ minWidth: 0, flex: 1 }}><h2 style={{ margin: 0 }}>{o.name}</h2>
          <div className="cm-help" style={{ marginTop: 2 }}>{o.courseName || "Course not set"} · {p.fmtNames} · Code {o.code}</div></div>
        <div className="od-qr"><QRCodeSVG value={p.joinLink} size={84} bgColor="#ffffff" fgColor="#0f5a37" level="M" /><div className="cm-help" style={{ textAlign: "center", marginTop: 4, fontSize: 11 }}><QrCode size={11} /> Scan to join</div></div>
      </div></div>

      <div className="od-grid">
        <div className="cm-panel"><div className="sh">Schedule</div>
          {!p.editing ? (
            <div className="cm-roster"><span className="av"><Calendar size={15} /></span><div style={{ flex: 1 }}><div className="nm">{p.schedText}</div><div className="sub">{o.schedule?.startsAt ? "Event start time" : "No start time set"}</div></div>
              {p.d.canManageEvents && <button className="cm-btn ghost sm" onClick={() => p.setEditing(true)}>{o.schedule?.startsAt ? "Edit" : "Set"}</button>}</div>
          ) : (
            <div className="cm-field"><label>Start date &amp; time</label>
              <input className="cm-input" type="datetime-local" value={p.schedLocal} onChange={(e) => p.setSchedLocal(e.target.value)} />
              <label style={{ marginTop: 8 }}>Event time zone (IANA)</label>
              <input className="cm-input" value={p.schedTz} onChange={(e) => p.setSchedTz(e.target.value)} placeholder="e.g. America/Chicago" />
              <p className="cm-help" style={{ marginTop: 6 }}>The time is saved in this event's zone, so it stays correct for everyone regardless of device.</p>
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
            <div className="od-stat"><div className="n">{p.rosterSize}</div><div className="l">In groups</div></div>
            <div className="od-stat"><div className="n">{p.scoringGroups}</div><div className="l">Groups</div></div>
            <div className="od-stat"><div className="n">{p.gpsUnavail ? "—" : p.gpsGolfers}</div><div className="l">Sharing GPS</div></div>
          </div>
          {regCounts && (rc.registered || 0) > 0 && p.rosterSize === 0 && (
            <div className="od-nudge"><span>{rc.registered} registered, but no one's in a group yet.</span>
              <button className="cm-btn primary sm" onClick={() => goTo("od-groups")}>Put them in groups</button></div>
          )}
          <div className="od-status">
            <span className="cm-chip">{p.scoringLabel}</span> <span className="cm-chip">{p.gpsLabel}</span>
            {regCounts && notArrived > 0 && <span className="cm-chip">{notArrived} not arrived</span>}
            {regCounts && (rc.waitlisted || 0) > 0 && <span className="cm-chip">{rc.waitlisted} waitlisted</span>}
          </div>
          <button className="cm-btn primary sm" style={{ marginTop: 12 }} onClick={() => p.onOpenLive(o.code, o.courseKey)}><MapPin size={14} /> Open Live Course for this outing</button>
        </div>
      </div>

      <div className="od-grid">
        <div className="cm-panel"><div className="sh">Groups</div>
          {p.groupKeys.length === 0 ? (
            regCounts && (rc.registered || 0) > 0
              ? <div className="od-nudge"><span>{rc.registered} registered, not in a group yet.</span><button className="cm-btn primary sm" onClick={() => goTo("od-groups")}>Put them in groups</button></div>
              : <p className="cm-help">No one's in a group yet. Share the sign-up link to fill the field.</p>
          ) : p.groupKeys.map((g: string) => (
            <div key={g} style={{ marginBottom: 10 }}>
              <div className="nm" style={{ fontSize: 13 }}>{g === "—" ? "Ungrouped" : `Group ${g}`} <span className="cm-help" style={{ fontSize: 11, fontWeight: 400 }}>· {prog(g)}{p.groupComplete(g) ? " · complete" : ""}</span></div>
              {p.byGroup[g].map((pl: any) => <div className="cm-help" key={pl.id} style={{ marginTop: 2 }}>{pl.name}{Number.isFinite(pl.hcp) ? ` · ${pl.hcp} hcp` : ""}</div>)}
            </div>
          ))}
        </div>

        <div className="cm-panel"><div className="od-lbhead"><div className="sh">Leaderboard</div>
          {p.enabledFormats.length > 1 && <select className="cm-input" style={{ width: "auto", padding: "5px 8px", fontSize: 12 }} value={p.fmt} onChange={(e) => p.setFmtSel(e.target.value)}>{p.enabledFormats.map((f: string) => <option key={f} value={f}>{f[0].toUpperCase() + f.slice(1)}</option>)}</select>}</div>
          {p.standings.length === 0 ? <p className="cm-help">No scores yet — the leaderboard fills in as groups score.</p> : (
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

      <div className="cm-panel" id="od-groups"><div className="sh"><Flag size={15} /> Groups &amp; scoring passes</div>
        <p className="cm-help" style={{ marginTop: 0 }}>Put registered golfers into groups — the foursomes they walk and score in — and print their scoring passes. Golfers who sign up together as a group are kept together. A golfer gets a scoring credential only by opening their own pass; checking someone in doesn't.</p>
        <ScoringAssignment orgId={p.orgId} code={p.code} />
      </div>

      <div className="od-grid">
        <div className="cm-planned"><div className="pic"><Building2 size={28} /></div><h2>Sponsors</h2><div className="tg">Planned — later phase</div><p>An organization sponsor library with per-outing title, presenting and hole-sponsor assignments. Designed and approved; not built in this phase.</p></div>
      </div>

      <div className="cm-panel"><div className="sh">Management</div>
        <p className="cm-help" style={{ marginTop: 0 }}>Editing the schedule is available above. Editing other event details, cancelling, and ending an outing aren't yet wired to a server action, so they're marked <strong>Planned</strong> rather than shown as buttons that don't work.</p>
      </div>
    </>
  );
}
