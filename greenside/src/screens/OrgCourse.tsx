import { useState, useEffect } from "react";
import { ChevronLeft, Copy, Check, Shield, Users, RotateCcw, KeyRound, LogOut } from "lucide-react";
import { getAccount, authHeaders, generateRecoveryCodes, rotateSecret } from "../lib/account";
import {
  createOrg, getOrg, inviteStaff, acceptInvite, setRole, revokeStaff, setBranding,
  transferInitiate, transferApply, resetTestOrg, ensureTestClub, type OrgView, type OrgRole,
} from "../lib/org";

const ROLES: OrgRole[] = ["admin", "manager", "proshop", "viewer"];
const roleLabel: Record<OrgRole, string> = { owner: "Owner", admin: "Administrator", manager: "Event manager", proshop: "Pro-shop", viewer: "Viewer" };

// Course-account cockpit. Builds on the golfer's existing GSS account (no separate login). The server
// is authoritative for every permission; this screen only shows what a role can do.
export default function OrgCourse() {
  const acct = getAccount();
  const goHome = () => { location.hash = ""; };

  const [myOrgs, setMyOrgs] = useState<any[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<OrgView | null>(null);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState("");

  const [newName, setNewName] = useState("");
  const [joinStr, setJoinStr] = useState("");
  const [inviteRole, setInviteRole] = useState<OrgRole>("manager");
  const [inviteOut, setInviteOut] = useState("");
  const [brandName, setBrandName] = useState("");
  const [recovery, setRecovery] = useState<string[] | null>(null);

  const copy = async (text: string, key: string) => { try { await navigator.clipboard.writeText(text); setCopied(key); setTimeout(() => setCopied(""), 1400); } catch { /* */ } };

  const loadMine = async () => {
    try { const r = await fetch("/api/account/me", { headers: authHeaders() }); const d: any = await r.json(); setMyOrgs(d.orgs || []); } catch { /* */ }
  };
  const open = async (orgId: string) => { setSelected(orgId); setView(null); setMsg(""); setInviteOut(""); const v = await getOrg(orgId); setView(v); if (v) setBrandName(v.org.branding?.displayName || ""); if (!v) setMsg("Couldn't open that organization."); };

  useEffect(() => { if (acct) loadMine(); /* eslint-disable-next-line */ }, []);

  if (!acct) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goHome}><ChevronLeft size={20} /></button><h2>Course management</h2><span /></header>
        <div className="panel">
          <div className="dash-lock"><Shield size={22} /></div>
          <p className="hint" style={{ textAlign: "center" }}>Course accounts are tied to your Greenside account. Sign in or create one first, then come back here.</p>
          <button className="primary" onClick={() => { location.hash = "#/profile"; }}>Go to your profile</button>
        </div>
      </div></div>
    );
  }

  const canManageStaff = view && (view.role === "owner" || view.role === "admin");
  const canManageEvents = view && (view.role === "owner" || view.role === "admin" || view.role === "manager");
  const isOwner = view && view.role === "owner";
  const isTest = view && view.org.env === "test";

  const doCreate = async () => {
    setMsg(""); if (!newName.trim()) return;
    const r = await createOrg(newName.trim());
    if (r.ok && r.orgId) { setNewName(""); await loadMine(); open(r.orgId); } else setMsg(r.error || "Couldn't create that organization.");
  };
  const doJoin = async () => {
    setMsg("");
    const [orgId, code] = joinStr.split("~");
    if (!orgId || !code) { setMsg("Paste the full invite (organization~code)."); return; }
    const r = await acceptInvite(orgId.trim(), code.trim());
    if (r.ok) { setJoinStr(""); await loadMine(); open(orgId.trim()); } else setMsg(r.error || "That invite didn't work.");
  };
  const doInvite = async () => {
    if (!selected) return;
    const r = await inviteStaff(selected, inviteRole);
    if (r.ok && r.code) setInviteOut(`${selected}~${r.code}`); else setMsg(r.error || "Couldn't create an invite.");
  };
  const changeRole = async (accountId: string, newRole: OrgRole) => { if (!selected) return; const r = await setRole(selected, accountId, newRole); if (!r.ok) setMsg(r.error || "Couldn't change that role."); open(selected); };
  const revoke = async (accountId: string) => { if (!selected) return; const r = await revokeStaff(selected, accountId); if (!r.ok) setMsg(r.error || "Couldn't remove that member."); open(selected); };
  const saveBrand = async () => { if (!selected) return; await setBranding(selected, { displayName: brandName.trim() }); open(selected); };
  const startTransfer = async (accountId: string) => { if (!selected) return; await transferInitiate(selected, accountId); setMsg("Transfer offered — it applies once they accept and you confirm."); };
  const applyTransfer = async () => { if (!selected) return; const r = await transferApply(selected); setMsg(r.ok ? "Ownership transferred." : (r.error || "They haven't accepted yet.")); open(selected); };
  const doReset = async () => { if (!selected) return; const r = await resetTestOrg(selected); setMsg(r.ok ? "Sandbox reset." : "Reset is only available on the test club."); open(selected); };
  const setupTestClub = async () => { const r = await ensureTestClub(); if (r.ok && r.orgId) { await loadMine(); open(r.orgId); } else setMsg(r.error || "Only a platform owner can set up the test club."); };
  const genCodes = async () => { const r = await generateRecoveryCodes(); if (r.ok && r.codes) setRecovery(r.codes); else setMsg(r.error || "Set a username + password first (in your profile) to use recovery codes."); };
  const signOutOthers = async () => { const r = await rotateSecret(); setMsg(r.ok ? "Signed out of all other devices." : (r.error || "Couldn't sign out other devices.")); };

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" aria-label="Back" onClick={() => (selected ? (setSelected(null), setView(null)) : goHome())}><ChevronLeft size={20} /></button>
        <h2>{selected && view ? view.org.name : "Course management"}</h2>
        {selected ? <button className="backbtn" onClick={() => selected && open(selected)} aria-label="refresh"><RotateCcw size={17} /></button> : <span />}
      </header>

      <div className="panel">
        {msg && <p className="hint" style={{ textAlign: "center" }}>{msg}</p>}

        {/* -------- Org list + create/join -------- */}
        {!selected && (
          <>
            {isTest ? null : null}
            {myOrgs.length > 0 && (
              <div className="field"><span>Your organizations</span>
                <div className="cards">
                  {myOrgs.map((o) => (
                    <button key={o.orgId} className="ghostbtn" style={{ justifyContent: "space-between", display: "flex", width: "100%" }} onClick={() => open(o.orgId)}>
                      <span>{o.name || o.orgId}</span><span className="badge">{roleLabel[(o.role as OrgRole)] || o.role}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="field"><span>Create an organization</span>
              <input className="dash-pw" style={{ margin: 0 }} value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Riverside Golf Club" onKeyDown={(e) => e.key === "Enter" && doCreate()} />
              <button className="primary" onClick={doCreate} style={{ marginTop: 8 }}>Create</button>
            </div>

            <div className="field"><span>Join with an invite</span>
              <input className="dash-pw" style={{ margin: 0 }} value={joinStr} onChange={(e) => setJoinStr(e.target.value)} placeholder="Paste the invite (organization~code)" onKeyDown={(e) => e.key === "Enter" && doJoin()} />
              <button className="ghostbtn" onClick={doJoin} style={{ marginTop: 8 }}>Join</button>
            </div>

            <div className="field"><span>Platform owner</span>
              <p className="hint" style={{ margin: "0 0 8px" }}>Set up or open the permanent GSS Test Golf Club — a sandbox that uses the real system but never touches live data.</p>
              <button className="ghostbtn" onClick={setupTestClub}><Shield size={15} style={{ marginRight: 6 }} />Set up / open the test club</button>
            </div>

            {/* -------- Account security (recovery codes + global sign-out) -------- */}
            <div className="field"><span>Account security</span>
              <button className="ghostbtn" onClick={genCodes}><KeyRound size={15} style={{ marginRight: 6 }} />Generate recovery codes</button>
              {recovery && (
                <div className="adminrules" style={{ marginTop: 8 }}>
                  <p className="hint">Save these somewhere safe — they're shown only once. Each works a single time to recover your account, and generating a new set replaces these.</p>
                  <div className="cards">{recovery.map((c) => <code key={c} style={{ display: "block", padding: "4px 0" }}>{c}</code>)}</div>
                  <button className="linkbtn" onClick={() => copy(recovery.join("\n"), "rec")}>{copied === "rec" ? <Check size={14} /> : <Copy size={14} />} Copy all</button>
                </div>
              )}
              <button className="ghostbtn" onClick={signOutOthers} style={{ marginTop: 8 }}><LogOut size={15} style={{ marginRight: 6 }} />Sign out of all other devices</button>
            </div>
          </>
        )}

        {/* -------- Selected org -------- */}
        {selected && view && (
          <>
            <p className="hint">You are <strong>{roleLabel[view.role]}</strong>{isTest ? " · sandbox (test) club — nothing here affects real data" : ""}.</p>

            <div className="field"><span><Users size={14} style={{ marginRight: 6, verticalAlign: "middle" }} />Staff</span>
              <div className="cards">
                {Object.entries(view.members).map(([id, role]) => (
                  <div key={id} className="adminrow">
                    <div className="adminrow-info"><strong>{id === acct.id ? "You" : id.slice(0, 10) + "…"}</strong> <span className="badge">{roleLabel[role]}</span></div>
                    {canManageStaff && id !== acct.id && role !== "owner" && (
                      <div className="adminedit-btns">
                        <select value={role} onChange={(e) => changeRole(id, e.target.value as OrgRole)}>
                          {(isOwner ? (["owner", ...ROLES] as OrgRole[]) : ROLES).map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
                        </select>
                        <button className="ag-del" onClick={() => revoke(id)}>Remove</button>
                        {isOwner && <button className="linkbtn" onClick={() => startTransfer(id)}>Make owner…</button>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {isOwner && <button className="linkbtn" onClick={applyTransfer} style={{ marginTop: 6 }}>Apply a pending ownership transfer</button>}
            </div>

            {canManageStaff && (
              <div className="field"><span>Invite staff</span>
                <div className="dash-load">
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as OrgRole)}>{ROLES.map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}</select>
                  <button className="ghostbtn" onClick={doInvite}>Create invite</button>
                </div>
                {inviteOut && (
                  <div className="adminrules" style={{ marginTop: 8 }}>
                    <p className="hint">Share this one-time invite. It expires in 7 days.</p>
                    <code style={{ wordBreak: "break-all" }}>{inviteOut}</code>
                    <button className="linkbtn" onClick={() => copy(inviteOut, "inv")}>{copied === "inv" ? <Check size={14} /> : <Copy size={14} />} Copy invite</button>
                  </div>
                )}
              </div>
            )}

            {canManageStaff && (
              <div className="field"><span>Branding</span>
                <input className="dash-pw" style={{ margin: 0 }} value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Display name shown to golfers" />
                <button className="ghostbtn" onClick={saveBrand} style={{ marginTop: 8 }}>Save branding</button>
              </div>
            )}

            <div className="field"><span>Events</span>
              {view.events.length === 0 ? <p className="hint">No events yet. Outings and leagues created for this organization will appear here.</p>
                : <div className="cards">{view.events.map((e) => <div key={e.code} className="adminrow"><div className="adminrow-info"><strong>{e.name || e.code}</strong> <span className="badge">{e.type}</span>{e.env === "test" ? <span className="badge">test</span> : null}</div></div>)}</div>}
              {!canManageEvents && <p className="hint">Your role can view events but not create them.</p>}
            </div>

            {isTest && canManageEvents && (
              <div className="field"><span>Sandbox</span>
                <p className="hint">Reset clears this test club's events. It only ever touches test data and never real customer or golfer data.</p>
                <button className="ag-del" onClick={doReset}>Reset sandbox</button>
              </div>
            )}
          </>
        )}
      </div>
    </div></div>
  );
}
