import { useState, useEffect, useRef } from "react";
import { ChevronLeft, Flag, Calendar, QrCode, MapPin, Copy, Check, Users, Building2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { computeStandings, fmtToPar } from "../lib/golf";
import { getOutingDetail, setOutingSchedule } from "../lib/org";
import { toDatetimeLocalInTz, datetimeLocalToUtc, formatInTz, validTz, deviceTz } from "../lib/tz";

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
  useEffect(() => { editingRef.current = editing; }, [editing]);

  const load = async () => {
    const my = ++seqRef.current;
    const res = await getOutingDetail(orgId, code);
    if (!mountedRef.current || my !== seqRef.current) return;   // superseded by navigation/unmount/newer load
    if (res.status === 401 || res.status === 403) { setD(null); setStatus("denied"); return; }
    if (res.status === 404) { setD(null); setStatus("notfound"); return; }
    if (!res.ok) { setStatus(d ? "ok" : "error"); return; }     // keep showing data on a transient refresh miss
    setD(res); setStatus("ok");
  };

  // Mount/param change: bind to this exact orgId+code. Invalidate any in-flight request on change/unmount.
  useEffect(() => {
    mountedRef.current = true; seqRef.current++; setStatus("loading"); setD(null); setEditing(false); setSaveErr("");
    load();
    const t = setInterval(() => { if (!editingRef.current) load(); }, 20000); // never clobber an unsaved edit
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
      const hn = Number(k);
      if (Number.isInteger(hn) && hn >= 1 && (holeCount === 0 || hn <= holeCount) && Number.isFinite(Number(obj[k]))) n++;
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
  // tie-aware ranks (T1, T1, 3…)
  const ranks: string[] = []; let lastVal: any = null; let lastRank = 0;
  standings.forEach((s: any, i: number) => { const v = valOf(s); if (i > 0 && v === lastVal) ranks.push(ranks[i - 1].replace(/^T?/, "T")); else { lastRank = i + 1; ranks.push(String(lastRank)); } lastVal = v; });
  // mark a rank "T" if it is shared
  const rankCount: Record<string, number> = {};
  ranks.forEach((r) => { rankCount[r] = (rankCount[r] || 0) + 1; });
  const rankLabel = ranks.map((r) => (rankCount[r] > 1 && !r.startsWith("T") ? "T" + r : r));

  const joinLink = `${location.origin}${location.pathname}#/r/${o.code}`;
  const fmtNames = enabledFormats.map((k) => k[0].toUpperCase() + k.slice(1)).join(" · ") || "Net";
  const schedText = o.schedule?.startsAt && o.schedule?.tz ? formatInTz(o.schedule.startsAt, o.schedule.tz) + ` (${o.schedule.tz})`
    : o.schedule?.startsAt ? formatInTz(o.schedule.startsAt, deviceTz()) : "Not scheduled";

  return <OutingDetailBody {...{ o, d, back, joinLink, fmtNames, schedText, editing, setEditing, schedLocal, setSchedLocal, schedTz, setSchedTz, saving, saveErr, onOpenLive, rosterSize, scoringGroups, gpsUnavail, gpsGolfers, scoringLabel, gpsLabel, groupKeys, byGroup, groupEntered, groupStarted, groupComplete, holeCount, enabledFormats, fmt, setFmtSel, standings, dispOf, rankLabel, saveSchedule: async (clear?: boolean) => {
    setSaveErr(""); setSaving(true);
    let startsAt: number | null = null; let tz = schedTz.trim();
    if (!clear) {
      if (!validTz(tz)) { setSaving(false); setSaveErr("Enter a valid time zone, e.g. America/Chicago."); return; }
      if (schedLocal) { const ms = datetimeLocalToUtc(schedLocal, tz); if (ms == null) { setSaving(false); setSaveErr("Enter a valid date and time."); return; } startsAt = ms; }
    }
    const r = await setOutingSchedule(orgId, o.code, clear ? null : startsAt, clear ? "" : tz);
    if (!mountedRef.current) return;
    setSaving(false);
    if (r && r.ok) { setEditing(false); load(); return; }
    if (r && (r.status === 401 || r.status === 403)) { setSaveErr("You no longer have permission to edit this outing."); return; }
    if (r && r.error === "invalid-tz") { setSaveErr("That time zone isn't valid."); return; }
    if (r && r.error === "invalid-startsAt") { setSaveErr("That date/time isn't valid."); return; }
    setSaveErr("Couldn't save the schedule — try again.");
  } }} />;
}

// Presentational body (keeps the data component above focused on lifecycle/compute).
function OutingDetailBody(p: any) {
  const [copied, setCopied] = useState("");
  const copy = async (t: string, k: string) => { try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(""), 1400); } catch { /* */ } };
  const o = p.o;
  const prog = (g: string) => p.holeCount > 0 ? `thru ${p.groupEntered(g)} of ${p.holeCount}` : `${p.groupEntered(g)} holes entered`;
  return (
    <>
      <div className="od-head">{p.back}{o.env === "test" && <span className="cm-chip">Sandbox · test</span>}
        <button className="cm-btn ghost sm" style={{ marginLeft: "auto" }} onClick={() => copy(p.joinLink, "join")}>{copied === "join" ? <Check size={14} /> : <Copy size={14} />} Join link</button></div>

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
            <div className="od-stat"><div className="n">{p.rosterSize}</div><div className="l">Roster</div></div>
            <div className="od-stat"><div className="n">{p.scoringGroups}</div><div className="l">Scoring groups</div></div>
            <div className="od-stat"><div className="n">{p.gpsUnavail ? "—" : p.gpsGolfers}</div><div className="l">Sharing GPS</div></div>
            <div className="od-stat plan"><div className="n">—</div><div className="l">Registered <span className="pl">Planned</span></div></div>
            <div className="od-stat plan"><div className="n">—</div><div className="l">Checked-in <span className="pl">Planned</span></div></div>
          </div>
          <div className="od-status"><span className="cm-chip">{p.scoringLabel}</span> <span className="cm-chip">{p.gpsLabel}</span></div>
          <button className="cm-btn primary sm" style={{ marginTop: 12 }} onClick={() => p.onOpenLive(o.code, o.courseKey)}><MapPin size={14} /> Open Live Course for this outing</button>
        </div>
      </div>

      <div className="od-grid">
        <div className="cm-panel"><div className="sh">Roster &amp; groups</div>
          {p.groupKeys.length === 0 ? <p className="cm-help">No players on the roster yet.</p> : p.groupKeys.map((g: string) => (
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

      <div className="od-grid">
        <div className="cm-planned"><div className="pic"><Users size={28} /></div><h2>Registration</h2><div className="tg">Planned — later phase</div><p>Public signup links, team registration, capacity, waitlist and check-in. Designed and approved; not built in this phase.</p></div>
        <div className="cm-planned"><div className="pic"><Building2 size={28} /></div><h2>Sponsors</h2><div className="tg">Planned — later phase</div><p>An organization sponsor library with per-outing title, presenting and hole-sponsor assignments. Designed and approved; not built in this phase.</p></div>
      </div>

      <div className="cm-panel"><div className="sh">Management</div>
        <p className="cm-help" style={{ marginTop: 0 }}>Editing the schedule is available above. Editing other event details, cancelling, and ending an outing aren't yet wired to a server action, so they're marked <strong>Planned</strong> rather than shown as buttons that don't work.</p>
      </div>
    </>
  );
}
