import { useState, useEffect, useCallback, useRef } from "react";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { QRCodeSVG } from "qrcode.react";
import QrShare from "../components/qr/QrShare"; // Workstream G
import InviteSheet from "../components/invite/InvitePanel"; // P13-H
import { Users, Search, Plus, Upload, Download, Check, X, Trash2, Pencil, Link2, RotateCw, Power, ChevronLeft, ChevronRight, ChevronDown, ArrowUpCircle, UserCheck, Eye, AlertTriangle, Send } from "lucide-react";
import { authHeaders, getAccount } from "../lib/account";
import AddGolfers, { nameKey, type PickedGolfer } from "../components/AddGolfers";
import ContactStep, { type WithContact } from "../components/ContactStep";
import { EventGroup, useOpenGroups } from "../components/ui/EventGroup"; // P14-J
import { Sheet } from "../components/ui/Sheet"; // MODAL9
import { askConfirm } from "../components/ui/ask9"; // WSF: no native confirm()

// Stage A.2c/A.2d — staff registration management panel (A.2d-review hardening F4/F5/F6). Rendered in
// the outing detail, bound to the deep-link orgId/code. Responsive for phone/tablet/desktop.
// F4 reliability: every request is sequenced (stale responses ignored); on an authorization denial or
// an account/org/event change the panel CLEARS roster, contact PII, private links, editors and
// privileged actions; authorization is revalidated while the panel stays open; busy state uses
// try/finally; a response that is not explicitly ok is treated as a failure.

type Policy = "off" | "optional" | "required";
interface Cfg { enabled: boolean; mode: "individual" | "team" | "both"; teamSize: number; capacity: number | null; waitlist: boolean; autoFill?: boolean; deadline: number | null; collectEmail: Policy; collectPhone: Policy; counts?: { registered: number; waitlisted: number }; spotsRemaining: number | null; }
interface Golfer { id: string; name: string; email: string | null; phone: string | null; checkin: string; }
interface Reg { id: string; status: string; kind: string; teamName: string | null; golfers: Golfer[]; }
const PAGE = 25;

const regBase = (o: string, c: string) => `/api/org/${o}/outing/${c}/registration`;
const rosBase = (o: string, c: string, p = "") => `/api/org/${o}/outing/${c}/registrations${p}`;

export default function RegistrationManager({ orgId, code }: { orgId: string; code: string }) {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [regLink, setRegLink] = useState<string | null>(null);
  const [roster, setRoster] = useState<Reg[]>([]);
  const [counts, setCounts] = useState<any>({ registered: 0, waitlisted: 0, cancelled: 0, checkedIn: 0, total: 0 });
  const [total, setTotal] = useState(0);
  const [canManage, setCanManage] = useState(false);
  const [canContact, setCanContact] = useState(false);
  const [canBoard, setCanBoard] = useState(false);
  const [search, setSearch] = useState("");
  const [statusF, setStatusF] = useState("");
  const [pageN, setPageN] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ok" | "denied" | "error">("loading");
  const [showSettings, setShowSettings] = useState(false);
  const [showList, setShowList] = useState(false);
  const [showWalkin, setShowWalkin] = useState(false);
  const [importPreview, setImportPreview] = useState<any>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [editG, setEditG] = useState<{ regId: string; g: Golfer } | null>(null);
  const [addTo, setAddTo] = useState<Reg | null>(null); // R-SHARED-2 — team registration receiving golfers
  const [step, setStep] = useState<{ names: string[]; save: (g: WithContact[]) => Promise<boolean | string> } | null>(null); // golfers picked, contact details still to come
  const groups = useOpenGroups(!!search.trim());
  const [copied, setCopied] = useState(false);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const acctRef = useRef<string>(getAccount()?.id || "");
  const searchTimer = useRef<any>(null);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; seqRef.current++; }; }, []);

  const flash = (m: string) => { setMsg(m); setTimeout(() => { if (mountedRef.current) setMsg(null); }, 2400); };
  // F4 — clear everything sensitive on an authorization loss or identity change.
  const clearPrivileged = useCallback(() => { setRoster([]); setCounts({ registered: 0, waitlisted: 0, cancelled: 0, checkedIn: 0, total: 0 }); setTotal(0); setRegLink(null); setEditG(null); setAddTo(null); setStep(null); setShowWalkin(false); setImportPreview(null); setShowSettings(false); setCanManage(false); setCanContact(false); setCanBoard(false); }, []);
  const stale = (my: number) => !mountedRef.current || my !== seqRef.current || (getAccount()?.id || "") !== acctRef.current;

  const load = useCallback(async () => {
    const my = ++seqRef.current;
    try {
      const q = new URLSearchParams({ q: search, status: statusF, limit: String(PAGE), offset: String(pageN * PAGE) });
      const [rr, cr] = await Promise.all([
        fetch(rosBase(orgId, code) + "?" + q.toString(), { headers: authHeaders() }),
        fetch(regBase(orgId, code), { headers: authHeaders() }),
      ]);
      if (stale(my)) return;
      if (rr.status === 401 || rr.status === 403) { clearPrivileged(); setLoadState("denied"); return false; }
      const d = await rr.json().catch(() => null);
      const cd = await cr.json().catch(() => null);
      if (stale(my)) return;
      if (!d || d.ok !== true) { setLoadState((s) => (s === "ok" ? s : "error")); return false; } // a missed refresh keeps what is on screen
      setRoster(d.registrations || []); setTotal(d.total || 0); setCounts(d.counts || {});
      setCanManage(!!d.canManage); setCanContact(!!d.canContact); setCanBoard(!!d.canBoard);
      if (cd && cd.ok) setCfg(cd.config);
      setLoadState("ok");
    } catch { if (!stale(my)) setLoadState((s) => (s === "ok" ? s : "error")); return false; }
  }, [orgId, code, search, statusF, pageN, clearPrivileged]);

  useEffect(() => { load(); }, [load]);
  useRefresh(load);
  // F4 — revalidate authorization periodically while the panel stays open.
  useEffect(() => { const t = setInterval(() => { if (mountedRef.current) load(); }, 20000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (searchTimer.current) clearTimeout(searchTimer.current); searchTimer.current = setTimeout(() => { setPageN(0); }, 300); return () => clearTimeout(searchTimer.current); }, [search]);

  // A mutation. try/finally for busy; explicit ok handling; clears privileged state on denial.
  const act = useCallback(async (body: any): Promise<any> => {
    setBusy(true);
    try {
      const r = await fetch(rosBase(orgId, code), { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 401 || r.status === 403) { clearPrivileged(); setLoadState("denied"); flash("Your access changed — refresh to continue."); return { ok: false, error: "forbidden" }; }
      const d: any = await r.json().catch(() => ({ ok: false }));
      if (d.ok !== true && (d.error || d.reason)) flash(labelErr(d.error || d.reason));
      else { await load(); if (d.filled) flash(d.filled === 1 ? "Cancelled. The next in line has the place." : `${d.filled} from the waitlist have a place now.`); }
      return d;
    } catch { flash("Network error — please try again."); return { ok: false, error: "network" }; }
    finally { if (mountedRef.current) setBusy(false); }
  }, [orgId, code, load, clearPrivileged]);

  // R2-F6 — bulk/team check-in: check in every not-yet-arrived golfer in a registration in one action
  // (a team arriving together), then refresh once. Check-in grants no scoring credential or GPS consent.
  const checkInTeam = useCallback(async (reg: any) => {
    const pending = (reg.golfers || []).filter((g: any) => g.checkin !== "checkedin");
    if (!pending.length) return;
    setBusy(true);
    try {
      for (const g of pending) {
        const r = await fetch(rosBase(orgId, code), { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ action: "checkin", golferId: g.id, checkedIn: true }) });
        if (r.status === 401 || r.status === 403) { clearPrivileged(); setLoadState("denied"); return; }
      }
      flash(`Checked in ${pending.length} golfer${pending.length === 1 ? "" : "s"}.`);
      await load();
    } catch { flash("Network error — please try again."); }
    finally { if (mountedRef.current) setBusy(false); }
  }, [orgId, code, load, clearPrivileged]);

  const regPost = useCallback(async (body: any): Promise<any> => {
    setBusy(true);
    try {
      const r = await fetch(regBase(orgId, code), { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 401 || r.status === 403) { clearPrivileged(); setLoadState("denied"); return { ok: false }; }
      return await r.json().catch(() => ({ ok: false }));
    } catch { flash("Network error — please try again."); return { ok: false }; }
    finally { if (mountedRef.current) setBusy(false); }
  }, [orgId, code, clearPrivileged]);

  const openReg = async () => { const d = await regPost({ rotate: true, patch: cfg ? {} : { mode: "both", teamSize: 4, collectEmail: "optional" } }); if (d.ok) { setCfg(d.config); setRegLink(d.regLinkId); flash("Registration is open — share the link below."); } else flash(labelErr(d.error)); };
  const showLink = async () => { const d = await regPost({ show: true }); if (d.ok && d.regLinkId) { setRegLink(d.regLinkId); } else if (d.ok) { flash(d.recoverable === false ? "This link can't be redisplayed on this setup — generate a new one." : "Registration is closed."); } };
  const doRotate = async () => { setConfirmRotate(false); const d = await regPost({ rotate: true }); if (d.ok) { setCfg(d.config); setRegLink(d.regLinkId); flash("New link generated — the previous link no longer works."); } else flash(labelErr(d.error)); };
  const disable = async () => { const d = await regPost({ disable: true }); if (d.ok) { setCfg(d.config); setRegLink(null); flash("Registration closed. You can still manage existing registrations."); } };
  const patchCfg = async (patch: any) => { const d = await regPost({ patch }); if (d.ok) setCfg(d.config); else flash(labelErr(d.detail || d.error)); };

  const [inviting, setInviting] = useState(false);
  const signupUrl = regLink ? `${location.origin}${location.pathname}#/signup/${regLink}` : null;

  // ---- CSV ----
  const onFile = async (file: File) => {
    if (file.size > 1_000_000) { flash("That file is too large (max 1 MB)."); return; }
    const rows = parseCsv(await file.text());
    if (!rows.length) { flash("No rows found — check the file has a name column."); return; }
    try {
      const r = await fetch(rosBase(orgId, code, "/import"), { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ rows }) });
      const dd = await r.json().catch(() => ({ ok: false }));
      if (dd.ok) setImportPreview({ rows, importId: "imp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8), ...dd });
      else flash(labelErr(dd.error));
    } catch { flash("Network error — please try again."); }
  };
  const commitImport = async (includeGroups: string[]) => {
    setBusy(true);
    try {
      const r = await fetch(rosBase(orgId, code, "/import"), { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ rows: importPreview.rows, commit: true, importId: importPreview.importId, includeGroups }) });
      const d = await r.json().catch(() => ({ ok: false }));
      setImportPreview(null);
      if (d.ok) { flash(`Imported ${d.created}${d.waitlisted ? ` (${d.waitlisted} waitlisted)` : ""}${d.failed ? `, ${d.failed} failed` : ""}.`); await load(); }
      else flash(labelErr(d.error));
    } catch { flash("Network error — please try again."); /* the preview stays: the same importId makes a retry safe */ }
    finally { if (mountedRef.current) setBusy(false); }
  };
  const doExport = async () => { const r = await fetch(rosBase(orgId, code, "/export"), { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: "{}" }).catch(() => null); if (!r) { flash("Network error — please try again."); return; } if (!r.ok) { flash("Export not permitted."); return; } const blob = await r.blob(); const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = `registrations-${code}.csv`; a.click(); URL.revokeObjectURL(u); };
  const downloadTemplate = () => { const csv = 'Name,Email,Phone,Team\r\nAlex Morgan,alex@example.com,555-0100,Fairway Four\r\nJordan Lee,jordan@example.com,,Fairway Four\r\nSam Rivera,sam@example.com,,\r\n'; const blob = new Blob([csv], { type: "text/csv" }); const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = "registration-template.csv"; a.click(); URL.revokeObjectURL(u); };

  if (loadState === "loading") return <div className="rm-wrap"><div className="rm-loading">Loading registration…</div></div>;
  if (loadState === "denied") return <div className="rm-wrap"><div className="rm-denied"><AlertTriangle size={20} /> Your access to this outing changed. Reopen it from your outings list.</div></div>;
  if (loadState === "error") return <div className="rm-wrap"><div className="rm-denied">Couldn't load registration. <button className="rm-link" onClick={() => load()}>Retry</button></div></div>;
  if (!cfg) return <div className="rm-wrap"><div className="rm-loading">Loading…</div></div>;

  // The picker only picks. Where the outing collects contact details they are the next step; where it doesn't, save at once.
  const withContact = async (names: string[], save: (g: WithContact[]) => Promise<boolean | string>): Promise<boolean | string> => {
    if (cfg.collectEmail === "off" && cfg.collectPhone === "off") return save(names.map((name) => ({ name })));
    setStep({ names, save }); return true;
  };
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const remaining = cfg.capacity != null ? Math.max(0, cfg.capacity - counts.registered) : null;
  const notArrived = Math.max(0, counts.registered - counts.checkedIn);

  return (
    <div className="rm-wrap">
      {msg && <div className="rm-toast">{msg}</div>}

      {!cfg.enabled ? (
        <div className="rm-cta">
          <div className="rm-cta-ic"><Users size={26} /></div>
          <h3>Public registration</h3>
          <p>Open a no-login signup page golfers use on their phone. You'll get a shareable link and QR code.</p>
          {canManage ? <button className="rm-primary" onClick={openReg} disabled={busy}>Open registration</button> : <p className="rm-muted">Ask an organizer to open registration.</p>}
          {canManage && counts.total > 0 && <p className="rm-muted" style={{ marginTop: 10 }}>Signup is closed, but you can still manage {counts.total} existing registration{counts.total === 1 ? "" : "s"} below.</p>}
        </div>
      ) : (
        <div className="rm-linkcard">
          <div className="rm-linkrow">
            <div className="rm-qr">{signupUrl ? <QRCodeSVG title="Signup link QR code" value={signupUrl} size={92} level="M" /> : <button className="rm-qr-ph" onClick={showLink} title="Show signup link"><Eye size={22} /></button>}</div>
            <div className="rm-linkmeta">
              <div className="rm-badge-open"><span className="dot" /> Signup QR — registration open</div>
              {signupUrl ? (
                <><div className="rm-link" title={signupUrl}>{signupUrl}</div>
                <button className="rm-ghost sm" onClick={() => { navigator.clipboard?.writeText(signupUrl); setCopied(true); setTimeout(() => setCopied(false), 1600); }}><Link2 size={13} /> {copied ? "Copied" : "Copy link"}</button>
                <button className="rm-ghost sm" data-testid="rm-invite" onClick={() => setInviting(true)}><Send size={13} /> Invite</button>
                <QrShare value={signupUrl} title="Outing registration" />
                {inviting && <InviteSheet to={signupUrl.slice(signupUrl.indexOf("#"))} title="Outing registration" text="You're invited to our golf outing. Sign up here:" caption="Scan to sign up" onClose={() => setInviting(false)} />}{/* P13-H */}</>
              ) : canManage ? <button className="rm-ghost sm" onClick={showLink}><Eye size={13} /> Show signup link &amp; QR</button> : <div className="rm-muted">Registration is open.</div>}
            </div>
          </div>
          {canManage && (
            <div className="rm-linkactions">
              {!confirmRotate ? <button className="rm-ghost sm" onClick={() => setConfirmRotate(true)}><RotateCw size={13} /> New link</button>
                : <span className="rm-rotwarn"><AlertTriangle size={12} /> Replaces the current link. <button className="rm-ghost sm danger" onClick={doRotate}>Confirm</button> <button className="rm-ghost sm" onClick={() => setConfirmRotate(false)}>Cancel</button></span>}
              <button className="rm-ghost sm" onClick={() => setShowSettings((s) => !s)}><Pencil size={13} /> Settings</button>
              <button className="rm-ghost sm danger" onClick={disable} disabled={busy}><Power size={13} /> Close</button>
            </div>
          )}
          {showSettings && canManage && <SettingsPanel cfg={cfg} onPatch={patchCfg} />}
        </div>
      )}

      {canManage && (
        <div className="rm-toolbar">
          <button className="rm-ghost" onClick={() => setShowWalkin(true)}><Plus size={14} /> Walk-in</button>
          <label className="rm-ghost rm-file"><Upload size={14} /> Import<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { if (e.target.files?.[0]) onFile(e.target.files[0]); e.currentTarget.value = ""; }} /></label>
          <button className="rm-ghost" onClick={doExport}><Download size={14} /> Export</button>
        </div>
      )}

      {counts.total > 0 && <button className="rm-disclose" onClick={() => setShowList((v) => !v)} aria-expanded={showList}>{showList ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Registrations &amp; contacts <span>{counts.total}</span></button>}

      {showList && (<>
      <div className="rm-toolbar">
        <div className="rm-searchbox"><Search size={15} /><input placeholder="Search golfers or groups" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search registrations" /></div>
        <select className="rm-select" value={statusF} onChange={(e) => { setStatusF(e.target.value); setPageN(0); }} aria-label="Filter by status">
          <option value="">All</option><option value="registered">Registered</option><option value="waitlisted">Waitlisted</option><option value="cancelled">Cancelled</option>
        </select>
      </div>

      <div className="rm-list">
        {roster.length === 0 && <div className="rm-empty">{search || statusF ? "No matching registrations." : "No registrations yet."}</div>}
        {roster.map((r) => {
          const team = r.kind === "team", actions = (
              <div className="rm-regactions">
                {canBoard && r.kind === "team" && r.status === "registered" && r.golfers.length > 1 && r.golfers.some((g: any) => g.checkin !== "checkedin") && <button className="rm-ghost sm" disabled={busy} aria-label={`Check in all of ${r.teamName || "group"}`} title="Check in the whole group" onClick={() => checkInTeam(r)}><UserCheck size={14} /> Check in all</button>}
                {canManage && (<>
                  {r.status === "waitlisted" && <button className="rm-ic" aria-label="Promote from waitlist" title="Promote" onClick={async () => { const d = await act({ action: "promote", regId: r.id }); if (d && d.error === "fifo" && (await askConfirm("An earlier waitlisted entry is ahead in line. This override is recorded.", { title: "Promote this entry anyway?", confirmLabel: "Promote anyway" }))) act({ action: "promote", regId: r.id, override: true }); }}><ArrowUpCircle size={16} /></button>}
                  {r.status !== "cancelled" && <button className="rm-ic" aria-label="Cancel registration" title="Cancel" onClick={() => act({ action: "cancel", regId: r.id })}><X size={16} /></button>}
                  <button className={"rm-ic danger" + (confirmId === r.id ? " on" : "")} aria-label={confirmId === r.id ? "Confirm delete" : "Delete registration"} title="Delete" onClick={() => { if (confirmId === r.id) { act({ action: "delete", regId: r.id }); setConfirmId(null); } else { setConfirmId(r.id); setTimeout(() => { if (mountedRef.current) setConfirmId((c) => c === r.id ? null : c); }, 3000); } }}><Trash2 size={16} />{confirmId === r.id && <span className="rm-confirm">Confirm</span>}</button>
                </>)}
              </div>);
          const golfers = (
            <div className="rm-golfers">
              {r.golfers.map((g) => (
                <div className="rm-golfer" key={g.id}>
                  {canBoard && r.status === "registered" && <button className={"rm-check" + (g.checkin === "checkedin" ? " on" : "")} aria-label={g.checkin === "checkedin" ? `${g.name} checked in` : `Check in ${g.name}`} title={g.checkin === "checkedin" ? "Checked in" : "Check in"} onClick={() => act({ action: "checkin", golferId: g.id, checkedIn: g.checkin !== "checkedin" })}><UserCheck size={15} /></button>}
                  <div className="rm-gname">{g.name}{canContact && (g.email || g.phone) && <em>{[g.email, g.phone].filter(Boolean).join(" · ")}</em>}</div>
                  {canManage && <button className="rm-ic sm" aria-label={`Edit ${g.name}`} title="Edit" onClick={() => setEditG({ regId: r.id, g })}><Pencil size={13} /></button>}
                  {canManage && r.kind === "team" && r.golfers.length > 1 && <button className="rm-ic sm" aria-label={`Remove ${g.name}`} title="Remove golfer" onClick={() => act({ action: "removeGolfer", golferId: g.id })}><X size={13} /></button>}
                </div>
              ))}
              {canManage && r.kind === "team" && r.golfers.length < cfg.teamSize && r.status !== "cancelled" && <button className="rm-addg" onClick={() => setAddTo(r)}><Plus size={13} /> Add golfer</button>}
            </div>);
          const status = <span className={"rm-st rm-st-" + r.status}>{r.status}</span>;
          return team ? (
            <EventGroup key={r.id} id={r.id} name={r.teamName || "Group"} count={r.golfers.length} checkedIn={r.status === "registered" ? r.golfers.filter((g) => g.checkin === "checkedin").length : null}
              tags={r.status !== "registered" && status} className={"rm-reg-" + r.status} open={groups.isOpen(r.id)} onToggle={() => groups.toggle(r.id)}>
              {golfers}{actions}
            </EventGroup>
          ) : (
            <div className={"rm-reg rm-reg-" + r.status} key={r.id}>
              <div className="rm-reghead"><div className="rm-regname">{r.golfers[0]?.name}<span className="rm-kind individual">Individual</span>{status}</div>{actions}</div>
              {golfers}
            </div>
          );
        })}
      </div>

      {pages > 1 && (
        <div className="rm-pager">
          <button className="rm-ghost sm" disabled={pageN === 0} aria-label="Previous page" onClick={() => setPageN((p) => Math.max(0, p - 1))}><ChevronLeft size={15} /></button>
          <span>Page {pageN + 1} of {pages} · {total}</span>
          <button className="rm-ghost sm" disabled={pageN + 1 >= pages} aria-label="Next page" onClick={() => setPageN((p) => p + 1)}><ChevronRight size={15} /></button>
        </div>
      )}

      {canManage && counts.total > 0 && <button className="rm-purge" onClick={async () => { if (await askConfirm("Names and history stay.", { title: "Remove all stored email and phone for this outing?", confirmLabel: "Remove contact data", danger: true })) { const d = await act({ action: "purgeContact" }); if (d.ok) flash("Contact data purged."); } }}>Purge contact data</button>}
      </>)}

      <WalkinPicker open={showWalkin} cfg={cfg} onClose={() => setShowWalkin(false)} contact={withContact} onSave={async (body) => { const d = await act({ ...body, opId: "walk_" + Date.now() }); if (d.ok) { flash(d.status === "waitlisted" ? "Added to the waitlist (event is full)." : "Walk-in added."); return true; } return labelErr(d.error || d.reason || ""); }} />
      <AddGolfers open={!!addTo} onClose={() => setAddTo(null)} title={addTo ? `Add to ${addTo.teamName || "group"}` : "Add golfers"}
        friends={[]} recent={[]} signedIn={false} lookup={false} existingKeys={new Set((addTo?.golfers || []).map((g) => nameKey(g.name)))}
        maxAdd={addTo ? Math.max(0, cfg.teamSize - addTo.golfers.length) : 0}
        nameMax={60} fullNote="That fills this group." onConfirm={(sel) => { const regId = addTo!.id; return withContact(sel.map((p) => p.name), async (picks) => {
          // One server call per golfer (the existing addGolfer contract); stop at the first refusal.
          let n = 0;
          for (const p of picks) {
            const d = await act({ action: "addGolfer", regId, name: p.name, email: p.email || null, phone: p.phone || null });
            if (!d.ok) { if (n) { flash(`Added ${n} of ${picks.length} — ${labelErr(d.error || d.reason || "")}`); return true; } return labelErr(d.error || d.reason || ""); }
            n++;
          }
          flash(n === 1 ? "Golfer added." : `${n} golfers added.`);
          return true;
        }); }} />
      {step && <ContactStep names={step.names} email={cfg.collectEmail} phone={cfg.collectPhone} onSave={step.save} onClose={() => setStep(null)} />}
      {editG && <GolferModal entry={editG} busy={busy} onClose={() => setEditG(null)} onSave={async (body) => { const d = await act(body); if (d.ok || d.changed) setEditG(null); }} />}
      {importPreview && <ImportModal data={importPreview} busy={busy} onClose={() => setImportPreview(null)} onCommit={commitImport} onTemplate={downloadTemplate} />}
    </div>
  );
}

function labelErr(e: string): string {
  const m: Record<string, string> = { capacity: "The event is full — raise capacity to add more.", team_full: "That group is already full.", last_golfer: "Cancel the registration instead of removing its last golfer.", fifo: "An earlier waitlisted entry is ahead in line.", forbidden: "You don't have permission for that.", ownership: "That outing isn't available.", "not-a-member": "Your access changed — refresh to continue.", not_team: "Only group entries can have golfers added.", "stale-rotation": "Someone else just changed the link — reload and try again.", network: "Network error — please try again." };
  return m[e] || "Couldn't complete that action.";
}

function SettingsPanel({ cfg, onPatch }: { cfg: Cfg; onPatch: (p: any) => void }) {
  return (
    <div className="rm-settings">
      <label>Entries<select value={cfg.mode} onChange={(e) => onPatch({ mode: e.target.value })}><option value="both">Both</option><option value="individual">Individuals</option><option value="team">Groups</option></select></label>
      {cfg.mode !== "individual" && <label>Group size<input type="number" min={2} max={8} value={cfg.teamSize} onChange={(e) => onPatch({ teamSize: Math.max(2, Math.min(8, Number(e.target.value) || 4)) })} /></label>}
      <label>Capacity<input type="number" min={0} placeholder="Unlimited" value={cfg.capacity ?? ""} onChange={(e) => onPatch({ capacity: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0) })} /></label>
      <label>Waitlist<select value={!cfg.waitlist ? "off" : cfg.autoFill ? "auto" : "hand"} onChange={(e) => onPatch({ waitlist: e.target.value !== "off", autoFill: e.target.value === "auto" })}><option value="off">Off</option><option value="auto">Automatic</option><option value="hand">Staff choose</option></select></label>
      <label>Email<select value={cfg.collectEmail} onChange={(e) => onPatch({ collectEmail: e.target.value })}><option value="optional">Optional</option><option value="required">Required</option><option value="off">Don't collect</option></select></label>
      <label>Phone<select value={cfg.collectPhone} onChange={(e) => onPatch({ collectPhone: e.target.value })}><option value="off">Don't collect</option><option value="optional">Optional</option><option value="required">Required</option></select></label>
    </div>
  );
}

// R-SHARED-2 — a staff walk-in uses the SAME shared Add Golfers picker as everyday golf; the registration
// rules ride on it: Individual vs Group (and the group's name) in the picker's top slot and the group-size limit;
// email and phone, per the outing's collection policy, are the next step (ContactStep). Names only — registration rows
// link to a golfer's account through the golfer's own claim/invite flow, never by staff lookup, so the
// @username lookup and the staffer's personal friends are not offered here.
function WalkinPicker({ open, cfg, onClose, contact, onSave }: { open: boolean; cfg: Cfg; onClose: () => void; contact: (names: string[], save: (g: WithContact[]) => Promise<boolean | string>) => Promise<boolean | string>; onSave: (b: any) => Promise<boolean | string> }) {
  const [kind, setKind] = useState<"individual" | "team">(cfg.mode === "team" ? "team" : "individual");
  const [teamName, setTeamName] = useState("");
  useEffect(() => { if (open) { setKind(cfg.mode === "team" ? "team" : "individual"); setTeamName(""); } }, [open, cfg.mode]);
  const top = (cfg.mode === "both" || kind === "team") ? (
    <div className="ag-top">
      {cfg.mode === "both" && <div className="rm-kind2"><button className={kind === "individual" ? "on" : ""} aria-pressed={kind === "individual"} onClick={() => setKind("individual")}>Individual</button><button className={kind === "team" ? "on" : ""} aria-pressed={kind === "team"} onClick={() => setKind("team")}>Group</button></div>}
      {kind === "team" && <input className="rm-in" placeholder="Group name (optional)" aria-label="Group name" value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={60} />}
    </div>
  ) : null;
  return (
    <AddGolfers open={open} onClose={onClose} title="Add a walk-in" top={top} nameMax={60}
      friends={[]} recent={[]} signedIn={false} lookup={false} existingKeys={new Set()}
      maxAdd={kind === "individual" ? 1 : cfg.teamSize}
      fullNote={kind === "individual" ? "An individual entry is one golfer — choose Group for more." : `A group is up to ${cfg.teamSize} golfers.`}
      onConfirm={(picks: PickedGolfer[]) => contact(picks.map((g) => g.name.trim().slice(0, 60)),
        (golfers) => onSave({ action: "create", kind, teamName: kind === "team" ? (teamName.trim() || null) : null, golfers }))} />
  );
}

function GolferModal({ entry, busy, onClose, onSave }: { entry: { regId: string; g: Golfer }; busy: boolean; onClose: () => void; onSave: (b: any) => void }) {
  const isNew = !entry.g.id;
  const [name, setName] = useState(entry.g.name);
  const [email, setEmail] = useState(entry.g.email || "");
  const [phone, setPhone] = useState(entry.g.phone || "");
  return (
    <Sheet title={isNew ? "Add golfer" : "Edit golfer"} backdropClassName="rm-modal-bg" className="rm-modal" onClose={() => onClose()} focusFirst
      dirty={name !== entry.g.name || email !== (entry.g.email || "") || phone !== (entry.g.phone || "")}>{/* MODAL9 */}
      <input className="rm-in" placeholder="Name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      <input className="rm-in" placeholder="Email" value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} />
      <input className="rm-in" placeholder="Phone" value={phone} maxLength={24} onChange={(e) => setPhone(e.target.value)} />
      <button className="rm-primary" disabled={busy} onClick={() => { if (!name.trim()) return; if (isNew) onSave({ action: "addGolfer", regId: entry.regId, name: name.trim(), email: email.trim() || null, phone: phone.trim() || null }); else onSave({ action: "updateGolfer", golferId: entry.g.id, patch: { name: name.trim(), email: email.trim() || null, phone: phone.trim() || null } }); }}>Save</button>
    </Sheet>
  );
}

// Import preview: duplicates are WARNINGS (toggleable); invalid rows can't be included. Staff choose
// which groups to import; the commit sends the selected group keys + a stable importId (retry-safe).
function ImportModal({ data, busy, onClose, onCommit, onTemplate }: { data: any; busy: boolean; onClose: () => void; onCommit: (groups: string[]) => void; onTemplate: () => void }) {
  const groups: string[] = Array.from(new Set(data.preview.filter((p: any) => p.ok).map((p: any) => p.group)));
  const dupGroups = new Set(data.preview.filter((p: any) => p.duplicate).map((p: any) => p.group));
  const [included, setIncluded] = useState<Set<string>>(() => new Set(groups.filter((g) => !dupGroups.has(g)))); // duplicates unchecked by default
  const toggle = (g: string) => setIncluded((s) => { const n = new Set(s); n.has(g) ? n.delete(g) : n.add(g); return n; });
  const n = included.size;
  return (
    <Sheet title="Import preview" backdropClassName="rm-modal-bg" className="rm-modal rm-modal-wide" onClose={() => onClose()}>{/* MODAL9 — closing imports nothing */}
      <p className="rm-muted">{data.groups} entr{data.groups === 1 ? "y" : "ies"} · {data.duplicates} duplicate-name warning{data.duplicates === 1 ? "" : "s"} · {data.preview.length - data.valid} invalid row{data.preview.length - data.valid === 1 ? "" : "s"}. Tick a duplicate to include it.</p>
      <div className="rm-preview">
        {data.preview.map((p: any) => (
          <label className={"rm-prow" + (!p.ok ? " bad" : p.duplicate ? " dup" : "")} key={p.row}>
            {p.ok ? <input type="checkbox" checked={included.has(p.group)} onChange={() => toggle(p.group)} /> : <span className="rm-prow-x"><X size={12} /></span>}
            <span className="rm-pname">{p.name || <em>(no name)</em>}{p.team && <span className="rm-pteam"> · {p.team}</span>}</span>
            <span className="rm-ptag">{!p.ok ? (p.error || "invalid") : p.duplicate ? "duplicate name" : <><Check size={13} /> new</>}</span>
          </label>
        ))}
      </div>
      <div className="rm-modal-actions">
        <button className="rm-ghost sm" onClick={onTemplate}><Download size={13} /> Template</button>
        <button className="rm-primary" disabled={busy || n === 0} onClick={() => onCommit(Array.from(included))}>{n === 0 ? "Select rows to import" : `Import ${n} entr${n === 1 ? "y" : "ies"}`}</button>
      </div>
    </Sheet>
  );
}

// CSV parser: header maps name/email/phone/team columns (case-insensitive); quoted fields supported.
function parseCsv(text: string): any[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.trim());
  if (!lines.length) return [];
  const parseLine = (line: string) => { const out: string[] = []; let cur = "", q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else { if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c; } } out.push(cur); return out; };
  const header = parseLine(lines[0]).map((h) => h.trim().toLowerCase());
  const col = (names: string[]) => { for (const nm of names) { const i = header.indexOf(nm); if (i >= 0) return i; } return -1; };
  const ni = col(["name", "golfer", "full name"]), ei = col(["email", "e-mail"]), pi = col(["phone", "mobile", "cell"]), ti = col(["team", "team name"]);
  const hasHeader = ni >= 0 || ei >= 0 || pi >= 0 || ti >= 0;
  const body = hasHeader ? lines.slice(1) : lines;
  const nameIdx = ni >= 0 ? ni : 0;
  return body.map((l) => { const f = parseLine(l); return { name: (f[nameIdx] || "").trim(), email: ei >= 0 ? (f[ei] || "").trim() : undefined, phone: pi >= 0 ? (f[pi] || "").trim() : undefined, teamName: ti >= 0 ? (f[ti] || "").trim() || undefined : undefined }; }).filter((r) => r.name).slice(0, 500);
}
