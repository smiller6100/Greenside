import { useState, useEffect, useCallback, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Users, UserPlus, UserMinus, Shuffle, Printer, AlertTriangle, Flag, RefreshCw, Check, Pencil } from "lucide-react";
import { authHeaders, getAccount } from "../lib/account";

// Stage A.2d — staff SCORING ASSIGNMENT + printable claim cards. Assign registered golfers to playing
// groups (independent of registration/competition teams) without retyping, auto-fill into foursomes with
// explicit confirmation, and print per-golfer / per-group / bulk scoring-pass cards. Each card carries an
// opaque claim link — never the scoring code — that redeems to a single scoring credential on tap.

interface Assignment { golferId: string; pid: string; name: string; gen: number; group: string | null; onRoster: boolean; scored: boolean; claimed: boolean; hcp: number | null; hcpSet: boolean }
interface RegGolfer { id: string; name: string }

export default function ScoringAssignment({ orgId, code }: { orgId: string; code: string }) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [registered, setRegistered] = useState<RegGolfer[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ok" | "denied" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [groupInput, setGroupInput] = useState<Record<string, string>>({});
  const [groupNames, setGroupNames] = useState<Record<string, string>>({});
  const [nameEdit, setNameEdit] = useState<Record<string, string>>({});
  const [editingName, setEditingName] = useState<string | null>(null);
  const [hcpInput, setHcpInput] = useState<Record<string, string>>({});
  const [confirmFill, setConfirmFill] = useState(false);
  const [cards, setCards] = useState<{ cards: any[]; pub: string | null; outingName: string | null; courseName: string | null } | null>(null);
  const [groupSize, setGroupSize] = useState(4);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const acctRef = useRef<string>(getAccount()?.id || "");
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; seqRef.current++; }; }, []);

  const flash = (m: string) => { setMsg(m); setTimeout(() => { if (mountedRef.current) setMsg(null); }, 2600); };

  // R2-F4 — scrub ALL privileged + sensitive state. Called on any authorization denial, account change,
  // organization/event change, or permission downgrade. Also tears down an open claim-card (secrets) view.
  const clearPrivileged = useCallback(() => {
    setAssignments([]); setRegistered([]); setCanManage(false);
    setCards(null); setHcpInput({}); setGroupInput({}); setConfirmFill(false);
    setGroupNames({}); setNameEdit({}); setEditingName(null);
  }, []);
  // A stable key for the (account, org, event) a response belongs to. A response whose key no longer
  // matches the current one is discarded — a delayed claim-card response can never restore secrets after
  // the account/event changed (R2-F4).
  const ctxKey = () => `${getAccount()?.id || ""}|${orgId}|${code}`;

  const load = useCallback(async () => {
    const seq = ++seqRef.current;
    const key = ctxKey();
    try {
      const [sr, rr] = await Promise.all([
        fetch(`/api/org/${orgId}/outing/${code}/scoring`, { headers: authHeaders() }),
        fetch(`/api/org/${orgId}/outing/${code}/registrations?status=registered&limit=100000`, { headers: authHeaders() }),
      ]);
      if (seq !== seqRef.current || !mountedRef.current || key !== ctxKey()) return; // superseded / context changed
      // R2-F4 — handle an auth failure from EITHER parallel fetch, and scrub on denial.
      if (sr.status === 401 || sr.status === 403 || rr.status === 401 || rr.status === 403) { clearPrivileged(); setLoadState("denied"); return; }
      const sd: any = await sr.json().catch(() => ({})); const rd: any = await rr.json().catch(() => ({}));
      if (seq !== seqRef.current || !mountedRef.current || key !== ctxKey()) return;
      if (!sd.ok) { setLoadState("error"); return; }
      setAssignments(sd.assignments || []);
      setCanManage(!!sd.canManage);
      setGroupNames(sd.groupNames || {});
      if (sd.groupSize) setGroupSize(sd.groupSize);
      // R2-F4 — a permission DOWNGRADE (lost manageEvents) closes the secrets view immediately.
      if (!sd.canManage) setCards(null);
      const regs: RegGolfer[] = [];
      for (const r of (rd.registrations || [])) for (const g of r.golfers) regs.push({ id: g.id, name: g.name });
      setRegistered(regs);
      setLoadState("ok");
    } catch { if (mountedRef.current) setLoadState("error"); }
  }, [orgId, code, clearPrivileged]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => { if (mountedRef.current) load(); }, 20000); return () => clearInterval(t); }, [load]);
  // Account change → scrub immediately and invalidate in-flight responses (don't wait for the next load).
  useEffect(() => { const id = getAccount()?.id || ""; if (id !== acctRef.current) { acctRef.current = id; seqRef.current++; clearPrivileged(); } });
  // Event/org change → scrub privileged state. load() (re-created on orgId/code change) bumps its own seq
  // and refetches, so we do NOT bump seqRef here (that would discard the fresh load that is about to run).
  useEffect(() => { clearPrivileged(); setLoadState("loading"); }, [orgId, code, clearPrivileged]);

  const op = useCallback(async (suffix: string, body: any): Promise<any> => {
    setBusy(true);
    const seq = seqRef.current; const key = ctxKey();
    try {
      const r = await fetch(`/api/org/${orgId}/outing/${code}/scoring/${suffix}`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(body) });
      // R2-F4 — a delayed response is discarded if the account/event changed meanwhile (binds to ctx + gen).
      if (seq !== seqRef.current || key !== ctxKey() || !mountedRef.current) return null;
      if (r.status === 401 || r.status === 403) { clearPrivileged(); setLoadState("denied"); return null; }
      const d: any = await r.json().catch(() => ({}));
      if (seq !== seqRef.current || key !== ctxKey() || !mountedRef.current) return null;
      if (!r.ok || d.ok === false) { flash(d.error ? labelErr(d.error) : "That didn't work."); return null; }
      return d;
    } catch { flash("Network error."); return null; }
    finally { if (mountedRef.current) setBusy(false); }
  }, [orgId, code, clearPrivileged]);

  const assigned = assignments.filter((a) => a.onRoster || a.scored);
  const assignedIds = new Set(assigned.map((a) => a.golferId));
  const unassigned = registered.filter((g) => !assignedIds.has(g.id));
  const groups = Array.from(new Set(assigned.map((a) => a.group || "—"))).sort((a, b) => (parseInt(a) || 999) - (parseInt(b) || 999));
  const needHcp = assigned.filter((a) => !a.hcpSet).length;
  const oversized = groups.filter((g) => g !== "—" && assigned.filter((a) => (a.group || "—") === g).length > groupSize);
  // The next group with room (first group under the group-size cap, else a new one). Used as the one-tap
  // default so "Assign" always drops a golfer somewhere sensible without the staffer typing a number.
  const suggestGroup = () => {
    const counts: Record<number, number> = {};
    for (const a of assigned) { const n = parseInt(a.group || "") || 0; if (n) counts[n] = (counts[n] || 0) + 1; }
    let g = 1; while ((counts[g] || 0) >= groupSize) g++; return String(g);
  };
  const clearGroupInput = (golferId: string) => setGroupInput((s) => { const n = { ...s }; delete n[golferId]; return n; });

  const doAssign = async (golferId: string, override = false) => {
    const group = (groupInput[golferId] || "").trim() || suggestGroup();
    const d = await op("assign", { golferId, group, code, ...(override ? { override: true } : {}) });
    if (d) { flash(`Added to group ${group}.`); clearGroupInput(golferId); load(); return; }
  };
  const assignWithCap = async (golferId: string) => {
    const group = (groupInput[golferId] || "").trim() || suggestGroup();
    const r = await fetch(`/api/org/${orgId}/outing/${code}/scoring/assign`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ golferId, group, code }) });
    const d: any = await r.json().catch(() => ({}));
    if (d.ok) { flash(`Added to group ${group}.`); clearGroupInput(golferId); load(); return; }
    if (d.error === "group-full") {
      if (confirm(`Group ${group} already has ${d.cap} golfers (your group size). Add anyway?`)) doAssign(golferId, true);
      return;
    }
    flash(d.error ? labelErr(d.error) : "That didn't work.");
  };
  const doUnassign = async (a: Assignment) => {
    const d = await op("unassign", { golferId: a.golferId });
    if (d) { flash(d.scored ? "Unassigned — scores kept." : "Unassigned."); load(); }
  };
  const doAutofill = async () => {
    setConfirmFill(false);
    const d = await op("autofill-groups", { size: groupSize, confirm: true, code });
    if (d) { flash(`Placed ${d.placed} golfer${d.placed === 1 ? "" : "s"} into ${d.groups} group${d.groups === 1 ? "" : "s"}.`); load(); }
  };
  const openCards = async () => {
    const d = await op("claim-cards", {});
    if (d) setCards({ cards: d.cards || [], pub: d.pub, outingName: d.outingName, courseName: d.courseName });
  };
  const setHcp = async (golferId: string) => {
    const raw = (hcpInput[golferId] ?? "").trim();
    if (raw === "") return;
    const h = Number(raw);
    if (!isFinite(h) || h < 0 || h > 54) { flash("Handicap must be 0–54."); return; }
    const d = await op("set-hcp", { updates: [{ golferId, hcp: h }] });
    if (d && d.set) { flash("Handicap saved."); setHcpInput((s) => { const n = { ...s }; delete n[golferId]; return n; }); load(); }
  };
  const doReissue = async (a: Assignment) => {
    const d = await op("reissue", { golferId: a.golferId });
    if (d) { flash(d.rotated ? "Pass reissued — the old device is locked out." : "New pass issued."); load(); }
  };
  const groupLabel = (grp: string) => grp === "—" ? "Ungrouped" : (groupNames[grp] || `Group ${grp}`);
  const startRename = (grp: string) => { setNameEdit((s) => ({ ...s, [grp]: groupNames[grp] || "" })); setEditingName(grp); };
  const saveGroupName = async (grp: string) => {
    const name = (nameEdit[grp] ?? "").trim();
    const d = await op("set-group-name", { group: grp, name });
    if (d) { flash(name ? `Renamed to "${name}".` : "Name cleared."); setEditingName(null); load(); }
  };

  if (loadState === "loading") return <div className="rm-loading">Loading groups…</div>;
  if (loadState === "denied") return <div className="rm-denied"><AlertTriangle size={18} /> Your access to this outing changed. Reopen it from your outings list.</div>;
  if (loadState === "error") return <div className="rm-denied">Couldn't load scoring groups. <button className="rm-link" onClick={() => load()}>Retry</button></div>;

  return (
    <div className="sa-wrap">
      <div className="sa-top">
        <div className="sa-counts">
          <span className="rm-count"><b>{assigned.length}</b> in groups</span>
          <span className="rm-count"><b>{unassigned.length}</b> not grouped</span>
          <span className="rm-count"><b>{groups.filter((g) => g !== "—").length}</b> groups</span>
          {needHcp > 0 && <span className="rm-count warn"><b>{needHcp}</b> need handicap</span>}
        </div>
        {canManage && (
          <div className="sa-actions">
            <label className="sa-gsize" title="Playing-group size (separate from registration teams)">Group size
              <select value={groupSize} disabled={busy} onChange={async (e) => { const n = parseInt(e.target.value); const d = await op("set-group-size", { size: n }); if (d) { setGroupSize(n); flash(`Groups of ${n}.`); } }}>
                {[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            {unassigned.length > 0 && <button className="rm-primary sm" disabled={busy} onClick={() => setConfirmFill(true)}><Shuffle size={15} /> Auto-fill into groups</button>}
            {assigned.length > 0 && <button className="rm-ghost sm" disabled={busy} onClick={openCards}><Printer size={15} /> Print scoring passes</button>}
          </div>
        )}
      </div>
      {msg && <div className="sa-msg">{msg}</div>}
      {confirmFill && (
        <div className="rm-confirm">
          This will place the {unassigned.length} unassigned golfer{unassigned.length === 1 ? "" : "s"} into about {Math.ceil(unassigned.length / groupSize)} new group{Math.ceil(unassigned.length / groupSize) === 1 ? "" : "s"} of {groupSize}, continuing after your existing groups. Already-assigned golfers keep their group — nothing is moved.
          <div className="rm-confirm-row"><button className="rm-primary" disabled={busy} onClick={doAutofill}>Place them</button><button className="rm-ghost sm" onClick={() => setConfirmFill(false)}>Cancel</button></div>
        </div>
      )}
      {oversized.length > 0 && <div className="sa-warn"><AlertTriangle size={14} /> Group{oversized.length === 1 ? "" : "s"} {oversized.join(", ")} {oversized.length === 1 ? "has" : "have"} more than {groupSize} golfers.</div>}

      {!canManage && <p className="cm-help" style={{ marginTop: 4 }}>You can view assignments. Managing groups and passes needs manager access.</p>}

      <div className="sa-cols">
        <div className="sa-col">
          <div className="sa-colhead"><UserPlus size={14} /> Not in a group <span>{unassigned.length}</span></div>
          {unassigned.length === 0 ? <p className="cm-help">Everyone registered is in a group.</p> : (<>
            {canManage && <p className="cm-help" style={{ marginTop: 0, marginBottom: 6 }}>Tap <b>Assign</b> to drop a golfer into the next open group, or type a group number first. Or use <b>Auto-fill</b> to place everyone at once.</p>}
            {unassigned.map((g) => (
              <div className="sa-row" key={g.id}>
                <span className="sa-name">{g.name}</span>
                {canManage && (<span className="sa-assign">
                  <input className="sa-grp" inputMode="numeric" placeholder={suggestGroup()} aria-label={`Group number for ${g.name}`} value={groupInput[g.id] || ""} onChange={(e) => setGroupInput((s) => ({ ...s, [g.id]: e.target.value.replace(/[^0-9]/g, "").slice(0, 2) }))} onKeyDown={(e) => { if (e.key === "Enter") assignWithCap(g.id); }} />
                  <button className="rm-primary sm" disabled={busy} aria-label={`Assign ${g.name} to a group`} onClick={() => assignWithCap(g.id)}><UserPlus size={14} /> Assign</button>
                </span>)}
              </div>
            ))}
          </>)}
        </div>

        <div className="sa-col">
          <div className="sa-colhead"><Users size={14} /> Groups <span>{assigned.length}</span></div>
          {groups.length === 0 ? <p className="cm-help">No one assigned yet.</p> : groups.map((grp) => (
            <div className="sa-group" key={grp}>
              <div className="sa-grouphd"><Flag size={13} />
                {editingName === grp ? (
                  <span className="sa-gname-edit">
                    <input className="sa-gname-in" autoFocus maxLength={40} placeholder={`Group ${grp}`} aria-label={`Name for group ${grp}`} value={nameEdit[grp] ?? ""} onChange={(e) => setNameEdit((s) => ({ ...s, [grp]: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") saveGroupName(grp); if (e.key === "Escape") setEditingName(null); }} />
                    <button className="rm-ic" disabled={busy} title="Save name" aria-label="Save group name" onClick={() => saveGroupName(grp)}><Check size={15} /></button>
                  </span>
                ) : (
                  <span className="sa-gname">{groupLabel(grp)}
                    {grp !== "—" && groupNames[grp] && <em className="sa-gname-num">Group {grp}</em>}
                    {canManage && grp !== "—" && <button className="rm-ic sm" disabled={busy} title="Rename group" aria-label={`Rename group ${grp}`} onClick={() => startRename(grp)}><Pencil size={13} /></button>}
                  </span>
                )}
                <span>{assigned.filter((a) => (a.group || "—") === grp).length}</span></div>
              {assigned.filter((a) => (a.group || "—") === grp).map((a) => (
                <div className="sa-row" key={a.golferId}>
                  <span className="sa-name">{a.name}
                    {a.scored && <em className="sa-scored" title="Has recorded scores"> scoring</em>}
                    <span className={`sa-tag ${a.claimed ? "on" : ""}`} title={a.claimed ? "Scoring pass opened on a device" : "Pass not opened yet"}>{a.claimed ? "pass active" : "not opened"}</span>
                  </span>
                  {canManage && (<span className="sa-rowctl">
                    <input className="sa-hcp" inputMode="decimal" placeholder={a.hcpSet ? String(a.hcp) : "hcp"} aria-label={`Handicap for ${a.name}`} value={hcpInput[a.golferId] ?? ""} onChange={(e) => setHcpInput((s) => ({ ...s, [a.golferId]: e.target.value.replace(/[^0-9.]/g, "").slice(0, 4) }))} onKeyDown={(e) => { if (e.key === "Enter") setHcp(a.golferId); }} />
                    {(hcpInput[a.golferId] ?? "") !== "" ? <button className="rm-ic" disabled={busy} aria-label={`Save handicap for ${a.name}`} title="Save handicap" onClick={() => setHcp(a.golferId)}><Check size={16} /></button>
                      : !a.hcpSet && <span className="sa-needhcp" title="Handicap not set">!</span>}
                    {a.claimed && <button className="rm-ic" disabled={busy} aria-label={`Reissue pass for ${a.name}`} title="Reissue pass (lost device)" onClick={() => doReissue(a)}><RefreshCw size={15} /></button>}
                    <button className="rm-ic danger" disabled={busy} aria-label={`Unassign ${a.name}`} title={a.scored ? "Unassign (scores kept)" : "Unassign"} onClick={() => doUnassign(a)}><UserMinus size={16} /></button>
                  </span>)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      {cards && <ClaimCards data={cards} groupNames={groupNames} orgId={orgId} code={code} onClose={() => setCards(null)} />}
    </div>
  );
}

function labelErr(e: string): string {
  return e === "forbidden" ? "You don't have access to manage this."
    : e === "confirm-required" ? "Please confirm first."
    : e === "not-eligible" ? "That golfer isn't registered."
    : e === "pid_taken" ? "That slot is already taken."
    : e === "group-full" ? "That group is already full."
    : e === "conflict" ? "Busy — please try again."
    : "That didn't work.";
}

// Printable scoring-pass cards. Each carries an opaque claim link (never the scoring code); print CSS
// isolates the sheet so the whole roster prints as cards, cut-apart style.
function ClaimCards({ data, groupNames, orgId, code, onClose }: { data: { cards: any[]; pub: string | null; outingName: string | null; courseName: string | null }; groupNames: Record<string, string>; orgId: string; code: string; onClose: () => void }) {
  const gLabel = (g: string) => g === "—" ? "Ungrouped" : (groupNames[g] || `Group ${g}`);
  // R2-F4 — an OPEN print view must stop exposing secrets once access is lost. Re-check authorization on a
  // short interval; if the account changed, or access/manage permission was revoked, close immediately.
  useEffect(() => {
    const acctAtOpen = getAccount()?.id || "";
    let alive = true;
    const check = async () => {
      if ((getAccount()?.id || "") !== acctAtOpen) { onClose(); return; }
      try {
        const r = await fetch(`/api/org/${orgId}/outing/${code}/scoring`, { headers: authHeaders() });
        if (!alive) return;
        if (r.status === 401 || r.status === 403) { onClose(); return; }
        const d: any = await r.json().catch(() => ({}));
        if (alive && (!d.ok || !d.canManage)) onClose();
      } catch { /* leave open on a transient network blip */ }
    };
    const t = setInterval(check, 8000);
    return () => { alive = false; clearInterval(t); };
  }, [orgId, code, onClose]);
  const base = `${location.origin}${location.pathname}`;
  const url = (c: any) => data.pub ? `${base}#/claim/${orgId}/${data.pub}/${c.golferId}~${c.secret}` : "";
  const byGroup: Record<string, any[]> = {};
  for (const c of data.cards) { const g = c.group || "—"; (byGroup[g] = byGroup[g] || []).push(c); }
  const groups = Object.keys(byGroup).sort((a, b) => (parseInt(a) || 999) - (parseInt(b) || 999));
  return (
    <div className="sa-print-overlay" role="dialog" aria-modal="true">
      <div className="sa-print-bar">
        <div><strong>{data.outingName || "Scoring passes"}</strong> · {data.cards.length} pass{data.cards.length === 1 ? "" : "es"}</div>
        <div className="sa-print-btns">
          {!data.pub && <span className="sa-print-warn"><AlertTriangle size={14} /> Open registration first to generate pass links.</span>}
          <button className="rm-primary" disabled={!data.pub} onClick={() => window.print()}><Printer size={15} /> Print</button>
          <button className="rm-ghost sm" onClick={onClose}>Close</button>
        </div>
      </div>
      <div className="sa-print-sheet">
        {groups.map((g) => (
          <div className="sa-print-group" key={g}>
            <div className="sa-print-grouphd">{gLabel(g)}</div>
            <div className="sa-print-cards">
              {byGroup[g].map((c) => (
                <div className="sa-card" key={c.golferId}>
                  <div className="sa-card-qr">{url(c) ? <QRCodeSVG value={url(c)} size={118} level="M" /> : <div className="sa-card-noqr">—</div>}</div>
                  <div className="sa-card-name">{c.name}</div>
                  <div className="sa-card-sub">{data.outingName || ""}{c.group ? ` · ${gLabel(String(c.group))}` : ""}</div>
                  <div className="sa-card-hint">Scan to open your scorecard</div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
