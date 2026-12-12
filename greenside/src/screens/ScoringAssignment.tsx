import { useState, useEffect, useCallback, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Users, UserPlus, Shuffle, Printer, AlertTriangle, Flag, Check, Pencil, Ticket, UserCheck, ChevronDown, ChevronRight, X, Search, Ban, RefreshCw } from "lucide-react";
import { authHeaders, getAccount } from "../lib/account";

// Stage A.2h — CONSOLIDATED golfer management. One authoritative roster for an outing: registered golfers,
// auto-formed playing groups (membership), an unassigned pool, check-in, handicaps and scoring-pass status
// — grouped or as a flat list. Playing-group MEMBERSHIP is separate from CREDENTIALS: a group auto-forms
// with no pass; staff issue/print passes explicitly, and revoke is distinct from removal.

interface Pass { issued: boolean; bound: boolean; revoked: boolean }
interface Member { pid: string; golferId: string | null; name: string; group: string | null; hcp: number | null; hcpSet: boolean; scored: boolean; src: string; pass: Pass }
interface PoolGolfer { golferId: string; name: string; kind: string; teamName: string | null; regId: string }

export default function ScoringAssignment({ orgId, code }: { orgId: string; code: string }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [pool, setPool] = useState<PoolGolfer[]>([]);
  const [groupNames, setGroupNames] = useState<Record<string, string>>({});
  const [checkin, setCheckin] = useState<Record<string, string>>({});
  const [counts, setCounts] = useState<{ registered: number; checkedIn: number }>({ registered: 0, checkedIn: 0 });
  const [canManage, setCanManage] = useState(false);
  const [canBoard, setCanBoard] = useState(false);
  const [loadState, setLoadState] = useState<"loading" | "ok" | "denied" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [groupSize, setGroupSize] = useState(4);
  const [view, setView] = useState<"groups" | "list">("groups");
  const [search, setSearch] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [placeInput, setPlaceInput] = useState<Record<string, string>>({});
  const [hcpInput, setHcpInput] = useState<Record<string, string>>({});
  const [nameEdit, setNameEdit] = useState<Record<string, string>>({});
  const [editingName, setEditingName] = useState<string | null>(null);
  const [confirmFill, setConfirmFill] = useState(false);
  const [cards, setCards] = useState<{ cards: any[]; pub: string | null; outingName: string | null; courseName: string | null } | null>(null);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const acctRef = useRef<string>(getAccount()?.id || "");
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; seqRef.current++; }; }, []);

  const flash = (m: string) => { setMsg(m); setTimeout(() => { if (mountedRef.current) setMsg(null); }, 2600); };

  // R2-F4 — scrub ALL privileged + sensitive state on any denial / account / event change.
  const clearPrivileged = useCallback(() => {
    setMembers([]); setPool([]); setGroupNames({}); setCheckin({}); setCounts({ registered: 0, checkedIn: 0 });
    setCanManage(false); setCanBoard(false); setCards(null); setHcpInput({}); setPlaceInput({});
    setNameEdit({}); setEditingName(null); setConfirmFill(false);
  }, []);
  const ctxKey = () => `${getAccount()?.id || ""}|${orgId}|${code}`;

  const load = useCallback(async () => {
    const seq = ++seqRef.current; const key = ctxKey();
    try {
      const [sr, rr] = await Promise.all([
        fetch(`/api/org/${orgId}/outing/${code}/scoring`, { headers: authHeaders() }),
        fetch(`/api/org/${orgId}/outing/${code}/registrations?status=registered&limit=100000`, { headers: authHeaders() }),
      ]);
      if (seq !== seqRef.current || !mountedRef.current || key !== ctxKey()) return;
      if (sr.status === 401 || sr.status === 403 || rr.status === 401 || rr.status === 403) { clearPrivileged(); setLoadState("denied"); return; }
      const sd: any = await sr.json().catch(() => ({})); const rd: any = await rr.json().catch(() => ({}));
      if (seq !== seqRef.current || !mountedRef.current || key !== ctxKey()) return;
      if (!sd.ok) { setLoadState("error"); return; }
      setMembers(sd.members || []);
      setPool(sd.pool || []);
      setGroupNames(sd.groupNames || {});
      setCanManage(!!sd.canManage);
      if (sd.groupSize) setGroupSize(sd.groupSize);
      if (!sd.canManage) setCards(null);
      // registration-side status: check-in per golfer + authoritative counts + board permission
      const ci: Record<string, string> = {};
      for (const r of (rd.registrations || [])) for (const g of r.golfers) ci[g.id] = g.checkin || "none";
      setCheckin(ci);
      setCanBoard(!!rd.canBoard);
      if (rd.counts) setCounts({ registered: rd.counts.registered || 0, checkedIn: rd.counts.checkedIn || 0 });
      setLoadState("ok");
    } catch { if (mountedRef.current) setLoadState("error"); }
  }, [orgId, code, clearPrivileged]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setInterval(() => { if (mountedRef.current) load(); }, 20000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const id = getAccount()?.id || ""; if (id !== acctRef.current) { acctRef.current = id; seqRef.current++; clearPrivileged(); } });
  useEffect(() => { clearPrivileged(); setLoadState("loading"); }, [orgId, code, clearPrivileged]);

  const op = useCallback(async (suffix: string, body: any): Promise<any> => {
    setBusy(true);
    const seq = seqRef.current; const key = ctxKey();
    try {
      const r = await fetch(`/api/org/${orgId}/outing/${code}/scoring/${suffix}`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(body) });
      if (seq !== seqRef.current || key !== ctxKey() || !mountedRef.current) return null;
      if (r.status === 401 || r.status === 403) { clearPrivileged(); setLoadState("denied"); return null; }
      const d: any = await r.json().catch(() => ({}));
      if (seq !== seqRef.current || key !== ctxKey() || !mountedRef.current) return null;
      if (!r.ok || d.ok === false) { flash(d.error ? labelErr(d.error) : "That didn't work."); return d; }
      return d;
    } catch { flash("Network error."); return null; }
    finally { if (mountedRef.current) setBusy(false); }
  }, [orgId, code, clearPrivileged]);

  const regAction = useCallback(async (body: any): Promise<any> => {
    setBusy(true);
    const seq = seqRef.current; const key = ctxKey();
    try {
      const r = await fetch(`/api/org/${orgId}/outing/${code}/registrations`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(body) });
      if (seq !== seqRef.current || key !== ctxKey() || !mountedRef.current) return null;
      if (r.status === 401 || r.status === 403) { clearPrivileged(); setLoadState("denied"); return null; } // permission revoked
      const d: any = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) { flash(d.error ? labelErr(d.error) : "That didn't work."); return null; }
      return d;
    } catch { flash("Network error."); return null; } finally { if (mountedRef.current) setBusy(false); }
  }, [orgId, code, clearPrivileged]);

  // ----- derived -----
  const groupKeys = Array.from(new Set(members.map((m) => m.group || "—"))).sort((a, b) => (parseInt(a) || 999) - (parseInt(b) || 999));
  const inGroup = (grp: string) => members.filter((m) => (m.group || "—") === grp);
  const needHcp = members.filter((m) => !m.hcpSet).length;
  const oversized = groupKeys.filter((g) => g !== "—" && inGroup(g).length > groupSize);
  const anyPassless = members.some((m) => !m.pass.issued);
  const anyUnchecked = [...members, ...pool].some((x) => checkin[(x as any).golferId] !== "checkedin");
  const suggestGroup = () => { const c: Record<number, number> = {}; for (const m of members) { const n = parseInt(m.group || "") || 0; if (n) c[n] = (c[n] || 0) + 1; } let g = 1; while ((c[g] || 0) >= groupSize) g++; return String(g); };
  const match = (s: string) => !search.trim() || s.toLowerCase().includes(search.trim().toLowerCase());
  const groupLabel = (grp: string) => grp === "—" ? "Ungrouped" : (groupNames[grp] || `Group ${grp}`);
  const passState = (p: Pass) => p.revoked ? "revoked" : p.bound ? "active" : p.issued ? "issued" : "none";

  // ----- actions -----
  const placeGolfer = async (golferId: string, toGroup?: string) => {
    const group = (toGroup ?? (placeInput[golferId] || "").trim()) || suggestGroup();
    const d = await op("place", { golferId, group });
    if (d && d.ok) { flash(`Added to ${groupNames[group] || `group ${group}`}.`); setPlaceInput((s) => { const n = { ...s }; delete n[golferId]; return n; }); load(); }
    else if (d && d.error === "group-full") { if (confirm(`Group ${group} is full (${d.cap}). Add anyway?`)) { const o = await op("place", { golferId, group, override: true }); if (o && o.ok) { flash("Added."); load(); } } }
  };
  const removeMember = async (m: Member) => { const d = await op("remove-member", { golferId: m.golferId }); if (d && d.ok) { flash("Moved to unassigned."); load(); } };
  const revokePass = async (m: Member) => { if (!confirm(`Revoke ${m.name}'s scoring pass? They stay in the group but lose scoring access.`)) return; const d = await op("revoke-pass", { golferId: m.golferId }); if (d && d.ok) { flash("Pass revoked."); load(); } };
  const reissuePass = async (m: Member) => { if (!confirm(`Reissue ${m.name}'s pass? Their current device is locked out and they rescan the new pass.`)) return; const d = await op("reissue", { golferId: m.golferId, code }); if (d && d.ok) { flash(d.rotated ? "Pass reissued — old device locked out." : "New pass issued."); load(); } };
  const issuePasses = async (scope: any, label: string) => { const d = await op("issue-passes", { ...scope, code }); if (d && d.ok) { flash(d.issued ? `Issued ${d.issued} pass${d.issued === 1 ? "" : "es"} (${label}).` : `Everyone in ${label} already has a pass.`); load(); } };
  const doAutofill = async () => { setConfirmFill(false); const d = await op("autofill-groups", { size: groupSize, confirm: true, code }); if (d && d.ok) { flash(`Placed ${d.placed} golfer${d.placed === 1 ? "" : "s"}.` + (d.skipped ? ` ${d.skipped} left for you to place (a group bigger than ${groupSize}, or the roster is full).` : "")); load(); } };
  const printPasses = async () => { const need = members.filter((m) => !m.pass.issued).length; if (need) await op("issue-passes", { all: true, code }); const d = await op("claim-cards", {}); if (d && d.ok) setCards({ cards: d.cards || [], pub: d.pub, outingName: d.outingName, courseName: d.courseName }); };
  const setHcp = async (golferId: string) => { const raw = (hcpInput[golferId] ?? "").trim(); if (raw === "") return; const h = Number(raw); if (!isFinite(h) || h < 0 || h > 54) { flash("Handicap must be 0–54."); return; } const d = await op("set-hcp", { updates: [{ golferId, hcp: h }] }); if (d && d.set) { flash("Handicap saved."); setHcpInput((s) => { const n = { ...s }; delete n[golferId]; return n; }); load(); } };
  const checkInOne = async (golferId: string, on: boolean) => { const d = await regAction({ action: "checkin", golferId, checkedIn: on }); if (d) { setCheckin((s) => ({ ...s, [golferId]: on ? "checkedin" : "none" })); } };
  const checkInGroup = async (grp: string) => { for (const m of inGroup(grp)) if (m.golferId && checkin[m.golferId] !== "checkedin") await checkInOne(m.golferId, true); load(); };
  const checkInAll = async () => { for (const x of [...members, ...pool]) { const gid = (x as any).golferId; if (gid && checkin[gid] !== "checkedin") await checkInOne(gid, true); } load(); };
  const startRename = (grp: string) => { setNameEdit((s) => ({ ...s, [grp]: groupNames[grp] || "" })); setEditingName(grp); };
  const saveGroupName = async (grp: string) => { const name = (nameEdit[grp] ?? "").trim(); const d = await op("set-group-name", { group: grp, name }); if (d && d.ok) { flash(name ? `Renamed to "${name}".` : "Name cleared."); setEditingName(null); load(); } };

  if (loadState === "loading") return <div className="rm-loading">Loading roster…</div>;
  if (loadState === "denied") return <div className="rm-denied"><AlertTriangle size={18} /> Your access to this outing changed. Reopen it from your outings list.</div>;
  if (loadState === "error") return <div className="rm-denied">Couldn't load the roster. <button className="rm-link" onClick={() => load()}>Retry</button></div>;

  const CheckChip = ({ gid }: { gid: string }) => canBoard
    ? <button className={"sa-ci " + (checkin[gid] === "checkedin" ? "on" : "")} disabled={busy} onClick={() => checkInOne(gid, checkin[gid] !== "checkedin")} title={checkin[gid] === "checkedin" ? "Checked in — tap to undo" : "Tap to check in"}><UserCheck size={13} /> {checkin[gid] === "checkedin" ? "In" : "Check in"}</button>
    : <span className={"sa-tag " + (checkin[gid] === "checkedin" ? "on" : "")}>{checkin[gid] === "checkedin" ? "checked in" : "not arrived"}</span>;
  const PassChip = ({ p }: { p: Pass }) => { const s = passState(p); return <span className={"sa-pass " + s} title={s === "active" ? "Pass opened on a device" : s === "issued" ? "Pass issued, not opened" : s === "revoked" ? "Pass revoked" : "No pass issued"}>{s === "active" ? "pass active" : s === "issued" ? "pass issued" : s === "revoked" ? "revoked" : "no pass"}</span>; };

  const memberRow = (m: Member) => (
    <div className="sa-row" key={m.pid}>
      <span className="sa-name">{m.name}
        {m.golferId && <CheckChip gid={m.golferId} />}
        <PassChip p={m.pass} />
        {m.scored && <em className="sa-scored" title="Has recorded scores">scoring</em>}
      </span>
      {canManage && (<span className="sa-rowctl">
        <input className="sa-hcp" inputMode="decimal" placeholder={m.hcpSet ? String(m.hcp) : "hcp"} aria-label={`Handicap for ${m.name}`} value={hcpInput[m.golferId || ""] ?? ""} onChange={(e) => setHcpInput((s) => ({ ...s, [m.golferId || ""]: e.target.value.replace(/[^0-9.]/g, "").slice(0, 4) }))} onKeyDown={(e) => { if (e.key === "Enter") setHcp(m.golferId || ""); }} />
        {(hcpInput[m.golferId || ""] ?? "") !== "" && <button className="rm-ic" disabled={busy} aria-label="Save handicap" title="Save handicap" onClick={() => setHcp(m.golferId || "")}><Check size={16} /></button>}
        <input className="sa-grp" inputMode="numeric" placeholder={m.group || "grp"} aria-label={`Move ${m.name} to group`} value={placeInput[m.golferId || ""] ?? ""} onChange={(e) => setPlaceInput((s) => ({ ...s, [m.golferId || ""]: e.target.value.replace(/[^0-9]/g, "").slice(0, 2) }))} onKeyDown={(e) => { if (e.key === "Enter" && m.golferId) placeGolfer(m.golferId); }} title="Move to another group" />
        {m.pass.bound && <button className="rm-ic" disabled={busy} aria-label={`Reissue ${m.name}'s pass (lost device)`} title="Reissue pass (lost device)" onClick={() => reissuePass(m)}><RefreshCw size={15} /></button>}
        {m.pass.issued && !m.pass.revoked ? <button className="rm-ic danger" disabled={busy} aria-label={`Revoke ${m.name}'s pass`} title="Revoke scoring pass" onClick={() => revokePass(m)}><Ban size={15} /></button>
          : <button className="rm-ic danger" disabled={busy} aria-label={`Remove ${m.name} from group`} title="Move to unassigned" onClick={() => removeMember(m)}><X size={16} /></button>}
      </span>)}
    </div>
  );

  return (
    <div className="sa-wrap">
      <div className="sa-counts">
        <span className="rm-count"><b>{members.length}</b> in {groupKeys.filter((g) => g !== "—").length} group{groupKeys.filter((g) => g !== "—").length === 1 ? "" : "s"}</span>
        <span className="rm-count"><b>{pool.length}</b> unassigned</span>
        {needHcp > 0 && <span className="rm-count warn"><b>{needHcp}</b> need handicap</span>}
      </div>

      {canManage && (
        <div className="sa-toolbar">
          <div className="sa-seg">
            <button className={view === "groups" ? "on" : ""} onClick={() => setView("groups")}><Users size={14} /> Groups</button>
            <button className={view === "list" ? "on" : ""} onClick={() => setView("list")}><Flag size={14} /> List</button>
          </div>
          <label className="sa-searchbox"><Search size={14} /><input placeholder="Search golfers…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search golfers" /></label>
        </div>
      )}

      {canManage && (
        <div className="sa-bulk">
          <label className="sa-gsize" title="Playing-group size">Group of
            <select aria-label="Playing-group size" value={groupSize} disabled={busy} onChange={async (e) => { const n = parseInt(e.target.value); const d = await op("set-group-size", { size: n }); if (d && d.ok) { setGroupSize(n); flash(`Groups of ${n}.`); } }}>{[2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select>
          </label>
          {pool.length > 0 && <button className="rm-primary sm" disabled={busy} onClick={() => setConfirmFill(true)}><Shuffle size={15} /> Auto-fill unassigned</button>}
          {anyPassless && members.length > 0 && <button className="rm-ghost sm" disabled={busy} onClick={() => issuePasses({ all: true }, "everyone")}><Ticket size={15} /> Issue all passes</button>}
          {members.length > 0 && <button className="rm-ghost sm" disabled={busy} onClick={printPasses}><Printer size={15} /> Print passes</button>}
          {canBoard && anyUnchecked && <button className="rm-ghost sm" disabled={busy} onClick={checkInAll}><UserCheck size={15} /> Check in all</button>}
        </div>
      )}

      {msg && <div className="sa-msg">{msg}</div>}
      {confirmFill && (
        <div className="rm-confirm">Place the {pool.length} unassigned golfer{pool.length === 1 ? "" : "s"} into groups of {groupSize}? Registered groups stay together; already-placed golfers aren't moved.
          <div className="rm-confirm-row"><button className="rm-primary" disabled={busy} onClick={doAutofill}>Place them</button><button className="rm-ghost sm" onClick={() => setConfirmFill(false)}>Cancel</button></div></div>
      )}
      {oversized.length > 0 && <div className="sa-warn"><AlertTriangle size={14} /> {oversized.map(groupLabel).join(", ")} {oversized.length === 1 ? "has" : "have"} more than {groupSize} golfers.</div>}
      {!canManage && <p className="cm-help" style={{ marginTop: 4 }}>You can view the roster. Managing groups and passes needs manager access.</p>}

      {/* ---------- GROUPS VIEW ---------- */}
      {view === "groups" && (<>
        <div className="sa-pool">
          <div className="sa-colhead"><UserPlus size={14} /> Unassigned <span>{pool.length}</span></div>
          {pool.length === 0 ? <p className="cm-help" style={{ margin: "4px 0" }}>Everyone registered is in a group.</p>
            : pool.filter((p) => match(p.name)).map((p) => (
              <div className="sa-row" key={p.golferId}>
                <span className="sa-name">{p.name}{p.kind === "team" && <em className="sa-of" title={p.teamName || "Registered as a group"}> · {p.teamName || "group"}</em>}{checkin[p.golferId] === "checkedin" && <span className="sa-tag on">checked in</span>}</span>
                {canManage && (<span className="sa-assign">
                  <input className="sa-grp" inputMode="numeric" placeholder={suggestGroup()} aria-label={`Group for ${p.name}`} value={placeInput[p.golferId] || ""} onChange={(e) => setPlaceInput((s) => ({ ...s, [p.golferId]: e.target.value.replace(/[^0-9]/g, "").slice(0, 2) }))} onKeyDown={(e) => { if (e.key === "Enter") placeGolfer(p.golferId); }} />
                  <button className="rm-primary sm" disabled={busy} aria-label={`Add ${p.name} to a group`} onClick={() => placeGolfer(p.golferId)}><UserPlus size={14} /> Add</button>
                </span>)}
              </div>
            ))}
        </div>

        {groupKeys.map((grp) => {
          const gm = inGroup(grp).filter((m) => match(m.name) || !search.trim());
          if (search.trim() && gm.length === 0) return null;
          const open = !collapsed[grp];
          return (
            <div className="sa-group" key={grp}>
              <div className="sa-grouphd">
                <button className="sa-collapse" aria-label={open ? "Collapse" : "Expand"} onClick={() => setCollapsed((s) => ({ ...s, [grp]: open }))}>{open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                {editingName === grp ? (
                  <span className="sa-gname-edit"><input className="sa-gname-in" autoFocus maxLength={40} placeholder={`Group ${grp}`} value={nameEdit[grp] ?? ""} onChange={(e) => setNameEdit((s) => ({ ...s, [grp]: e.target.value }))} onKeyDown={(e) => { if (e.key === "Enter") saveGroupName(grp); if (e.key === "Escape") setEditingName(null); }} /><button className="rm-ic" disabled={busy} title="Save name" onClick={() => saveGroupName(grp)}><Check size={15} /></button></span>
                ) : (
                  <span className="sa-gname"><Flag size={13} /> {groupLabel(grp)}{grp !== "—" && groupNames[grp] && <em className="sa-gname-num">Group {grp}</em>}{canManage && grp !== "—" && <button className="rm-ic sm" disabled={busy} title="Rename group" aria-label={`Rename ${groupLabel(grp)}`} onClick={() => startRename(grp)}><Pencil size={13} /></button>}</span>
                )}
                <span className="sa-gcount">{inGroup(grp).length}</span>
              </div>
              {open && (<>
                {gm.map(memberRow)}
                {canManage && grp !== "—" && (
                  <div className="sa-grpactions">
                    {inGroup(grp).some((m) => !m.pass.issued) && <button className="rm-ghost xs" disabled={busy} onClick={() => issuePasses({ group: grp }, groupLabel(grp))}><Ticket size={13} /> Issue passes</button>}
                    {canBoard && inGroup(grp).some((m) => m.golferId && checkin[m.golferId] !== "checkedin") && <button className="rm-ghost xs" disabled={busy} onClick={() => checkInGroup(grp)}><UserCheck size={13} /> Check in group</button>}
                  </div>
                )}
              </>)}
            </div>
          );
        })}
      </>)}

      {/* ---------- LIST VIEW ---------- */}
      {view === "list" && (
        <div className="sa-list">
          {[...members.map((m) => ({ kind: "m" as const, m })), ...pool.map((p) => ({ kind: "p" as const, p }))]
            .filter((row) => match(row.kind === "m" ? row.m.name : row.p.name))
            .sort((a, b) => (a.kind === "m" ? a.m.name : a.p.name).localeCompare(b.kind === "m" ? b.m.name : b.p.name))
            .map((row) => row.kind === "m" ? (
              <div className="sa-lrow" key={row.m.pid}>
                <span className="sa-lname">{row.m.name}</span>
                <span className="sa-ltags">{row.m.golferId && <CheckChip gid={row.m.golferId} />}<span className="sa-tag">{groupLabel(row.m.group || "—")}</span><PassChip p={row.m.pass} /></span>
              </div>
            ) : (
              <div className="sa-lrow" key={row.p.golferId}>
                <span className="sa-lname">{row.p.name}</span>
                <span className="sa-ltags">{checkin[row.p.golferId] === "checkedin" ? <span className="sa-tag on">checked in</span> : <CheckChip gid={row.p.golferId} />}<span className="sa-tag warn">unassigned</span>{canManage && <button className="rm-ghost xs" disabled={busy} onClick={() => placeGolfer(row.p.golferId)}><UserPlus size={13} /> Add</button>}</span>
              </div>
            ))}
        </div>
      )}

      {cards && <ClaimCards data={cards} groupNames={groupNames} orgId={orgId} code={code} onClose={() => setCards(null)} />}
    </div>
  );
}

function labelErr(e: string): string {
  return e === "forbidden" ? "You don't have access to manage this."
    : e === "confirm-required" ? "Please confirm first."
    : e === "not-eligible" ? "That golfer isn't registered."
    : e === "has-pass" ? "Revoke the scoring pass first."
    : e === "scored" ? "That golfer has scores — keep them in a group."
    : e === "roster-full" ? "The roster is full."
    : e === "group-full" ? "That group is already full."
    : e === "conflict" ? "Busy — please try again."
    : "That didn't work.";
}

// Printable scoring-pass cards. Each carries an opaque claim link (never the scoring code); print CSS
// isolates the sheet so the whole roster prints as cards, cut-apart style.
function ClaimCards({ data, groupNames, orgId, code, onClose }: { data: { cards: any[]; pub: string | null; outingName: string | null; courseName: string | null }; groupNames: Record<string, string>; orgId: string; code: string; onClose: () => void }) {
  const gLabel = (g: string) => g === "—" ? "Ungrouped" : (groupNames[g] || `Group ${g}`);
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
      } catch { /* leave open on a transient blip */ }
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
                  <div className="sa-card-qr">{url(c) ? <QRCodeSVG value={url(c)} size={118} level="M" title={`Scan to open ${c.name}'s scorecard`} /> : <div className="sa-card-noqr">—</div>}</div>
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
