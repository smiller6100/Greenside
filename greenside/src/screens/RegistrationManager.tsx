import { useState, useEffect, useCallback, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Users, Search, Plus, Upload, Download, Check, X, Trash2, Pencil, Link2, RotateCw, Power, ChevronLeft, ChevronRight, ArrowUpCircle, UserCheck } from "lucide-react";
import { authHeaders } from "../lib/account";

// Stage A.2c — staff registration management panel. Rendered inside the outing detail; bound to the
// deep-link orgId/code. Responsive for phone/tablet/desktop so a 144-golfer outing is manageable
// anywhere. All writes go through the authorized Worker endpoints; PII and actions are gated by role
// (the server is authoritative — the UI only hides controls the role can't use).

type Policy = "off" | "optional" | "required";
interface Cfg { enabled: boolean; mode: "individual" | "team" | "both"; teamSize: number; capacity: number | null; waitlist: boolean; deadline: number | null; collectEmail: Policy; collectPhone: Policy; counts?: { registered: number; waitlisted: number }; spotsRemaining: number | null; }
interface Golfer { id: string; name: string; email: string | null; phone: string | null; checkin: string; }
interface Reg { id: string; status: string; kind: string; teamName: string | null; golfers: Golfer[]; }
const PAGE = 25;

const api = (orgId: string, code: string, path = "") => `/api/org/${orgId}/outing/${code}/registrations${path}`;
async function jpost(url: string, body: any) { const r = await fetch(url, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(body) }); return { s: r.status, d: await r.json().catch(() => ({})) }; }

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
  const [showSettings, setShowSettings] = useState(false);
  const [showWalkin, setShowWalkin] = useState(false);
  const [importPreview, setImportPreview] = useState<any>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [editG, setEditG] = useState<{ regId: string; g: Golfer } | null>(null);
  const searchTimer = useRef<any>(null);

  const loadConfig = useCallback(async () => {
    const r = await fetch(api(orgId, code).replace("/registrations", "/registration"), { headers: authHeaders() });
    const d = await r.json(); if (d.ok) { setCfg(d.config); setCanManage(!!d.canManage); }
  }, [orgId, code]);

  const loadRoster = useCallback(async () => {
    const q = new URLSearchParams({ q: search, status: statusF, limit: String(PAGE), offset: String(pageN * PAGE) });
    const r = await fetch(api(orgId, code) + "?" + q.toString(), { headers: authHeaders() });
    const d = await r.json();
    if (d.ok) { setRoster(d.registrations || []); setTotal(d.total || 0); setCounts(d.counts || {}); setCanManage(!!d.canManage); setCanContact(!!d.canContact); setCanBoard(!!d.canBoard); }
  }, [orgId, code, search, statusF, pageN]);

  useEffect(() => { loadConfig(); }, [loadConfig]);
  useEffect(() => { loadRoster(); }, [loadRoster]);
  useEffect(() => { if (searchTimer.current) clearTimeout(searchTimer.current); searchTimer.current = setTimeout(() => { setPageN(0); loadRoster(); }, 300); return () => clearTimeout(searchTimer.current); }, [search]); // eslint-disable-line

  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(null), 2200); };
  const act = async (body: any, after?: () => void) => { setBusy(true); const { d } = await jpost(api(orgId, code), body); setBusy(false); if (!d.ok && (d.error || d.reason)) flash(labelErr(d.error || d.reason)); else { await loadRoster(); await loadConfig(); after?.(); } return d; };

  // ---- config / link ----
  const openReg = async () => { setBusy(true); const { d } = await jpost(api(orgId, code).replace("/registrations", "/registration"), { rotate: true, patch: cfg ? {} : { mode: "both", teamSize: 4, collectEmail: "optional" } }); setBusy(false); if (d.ok) { setCfg(d.config); setRegLink(d.regLinkId); flash("Registration is open — share the link below."); } else flash(labelErr(d.error)); };
  const rotate = async () => { setBusy(true); const { d } = await jpost(api(orgId, code).replace("/registrations", "/registration"), { rotate: true }); setBusy(false); if (d.ok) { setCfg(d.config); setRegLink(d.regLinkId); flash("New link generated — the old one no longer works."); } };
  const disable = async () => { setBusy(true); const { d } = await jpost(api(orgId, code).replace("/registrations", "/registration"), { disable: true }); setBusy(false); if (d.ok) { setCfg(d.config); setRegLink(null); flash("Registration closed."); } };
  const patchCfg = async (patch: any) => { const { d } = await jpost(api(orgId, code).replace("/registrations", "/registration"), { patch }); if (d.ok) setCfg(d.config); else flash(labelErr(d.detail || d.error)); };

  const signupUrl = regLink ? `${location.origin}${location.pathname}#/signup/${regLink}` : null;

  // ---- CSV import ----
  const onFile = async (file: File) => {
    const text = await file.text();
    const rows = parseCsv(text);
    if (!rows.length) { flash("No rows found in that file."); return; }
    const { d } = await jpost(api(orgId, code, "/import"), { rows });
    if (d.ok) setImportPreview({ rows, ...d }); else flash(labelErr(d.error));
  };
  const commitImport = async () => { setBusy(true); const { d } = await jpost(api(orgId, code, "/import"), { rows: importPreview.rows, commit: true, skip: importPreview.preview.map((p: any, i: number) => p.duplicate || !p.ok ? i : -1).filter((i: number) => i >= 0) }); setBusy(false); setImportPreview(null); if (d.ok) { flash(`Imported ${d.created} golfer${d.created === 1 ? "" : "s"}${d.waitlisted ? ` (${d.waitlisted} waitlisted)` : ""}.`); loadRoster(); } };
  const exportCsv = () => { window.open(api(orgId, code, "/export") + "?t=" + Date.now(), "_blank"); };
  // export is a POST; open via a form submit to carry auth? Simpler: fetch + download blob.
  const doExport = async () => { const r = await fetch(api(orgId, code, "/export"), { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: "{}" }); if (!r.ok) { flash("Export not permitted."); return; } const blob = await r.blob(); const u = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = u; a.download = `registrations-${code}.csv`; a.click(); URL.revokeObjectURL(u); };

  if (!cfg) return <div className="rm-wrap"><div className="rm-loading">Loading registration…</div></div>;

  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="rm-wrap">
      {msg && <div className="rm-toast">{msg}</div>}

      {/* ===== link + settings ===== */}
      {!cfg.enabled ? (
        <div className="rm-cta">
          <div className="rm-cta-ic"><Users size={26} /></div>
          <h3>Public registration</h3>
          <p>Open a no-login signup page golfers can use on their phone. You'll get a shareable link and QR code.</p>
          {canManage ? <button className="rm-primary" onClick={openReg} disabled={busy}>Open registration</button> : <p className="rm-muted">Ask an organizer to open registration.</p>}
        </div>
      ) : (
        <div className="rm-linkcard">
          <div className="rm-linkrow">
            <div className="rm-qr">{signupUrl ? <QRCodeSVG value={signupUrl} size={92} level="M" /> : <div className="rm-qr-ph"><Link2 size={22} /></div>}</div>
            <div className="rm-linkmeta">
              <div className="rm-badge-open"><span className="dot" /> Registration open</div>
              {signupUrl ? (
                <><div className="rm-link" title={signupUrl}>{signupUrl}</div>
                <button className="rm-ghost sm" onClick={() => { navigator.clipboard?.writeText(signupUrl); flash("Link copied."); }}><Link2 size={13} /> Copy link</button></>
              ) : <div className="rm-muted">Link hidden — generate a new one to display &amp; share it.</div>}
            </div>
          </div>
          {canManage && (
            <div className="rm-linkactions">
              <button className="rm-ghost sm" onClick={rotate} disabled={busy}><RotateCw size={13} /> New link</button>
              <button className="rm-ghost sm" onClick={() => setShowSettings((s) => !s)}><Pencil size={13} /> Settings</button>
              <button className="rm-ghost sm danger" onClick={disable} disabled={busy}><Power size={13} /> Close</button>
            </div>
          )}
          {showSettings && canManage && <SettingsPanel cfg={cfg} onPatch={patchCfg} />}
        </div>
      )}

      {/* ===== counts ===== */}
      <div className="rm-counts">
        <div className="rm-count"><b>{counts.registered}</b><span>Registered{cfg.capacity != null ? ` / ${cfg.capacity}` : ""}</span></div>
        <div className="rm-count"><b>{counts.checkedIn}</b><span>Checked in</span></div>
        <div className="rm-count"><b>{counts.waitlisted}</b><span>Waitlisted</span></div>
        <div className="rm-count"><b>{counts.cancelled}</b><span>Cancelled</span></div>
      </div>

      {/* ===== toolbar ===== */}
      <div className="rm-toolbar">
        <div className="rm-searchbox"><Search size={15} /><input placeholder="Search golfers or teams" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className="rm-select" value={statusF} onChange={(e) => { setStatusF(e.target.value); setPageN(0); }}>
          <option value="">All</option><option value="registered">Registered</option><option value="waitlisted">Waitlisted</option><option value="cancelled">Cancelled</option>
        </select>
        {canManage && <button className="rm-ghost" onClick={() => setShowWalkin(true)}><Plus size={14} /> Walk-in</button>}
        {canManage && <label className="rm-ghost rm-file"><Upload size={14} /> Import<input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} /></label>}
        {canManage && <button className="rm-ghost" onClick={doExport}><Download size={14} /> Export</button>}
      </div>

      {/* ===== roster ===== */}
      <div className="rm-list">
        {roster.length === 0 && <div className="rm-empty">{search || statusF ? "No matching registrations." : "No registrations yet."}</div>}
        {roster.map((r) => (
          <div className={"rm-reg rm-reg-" + r.status} key={r.id}>
            <div className="rm-reghead">
              <div className="rm-regname">{r.kind === "team" ? (r.teamName || "Team") : r.golfers[0]?.name}
                <span className={"rm-kind " + r.kind}>{r.kind === "team" ? `Team · ${r.golfers.length}` : "Individual"}</span>
                <span className={"rm-st rm-st-" + r.status}>{r.status}</span>
              </div>
              {canManage && (
                <div className="rm-regactions">
                  {r.status === "waitlisted" && <button className="rm-ic" title="Promote" onClick={async () => { const d = await act({ action: "promote", regId: r.id }); if (d && d.error === "fifo" && confirm("An earlier waitlisted entry is ahead. Promote this one anyway (override order)?")) act({ action: "promote", regId: r.id, override: true }); }}><ArrowUpCircle size={16} /></button>}
                  {r.status !== "cancelled" && <button className="rm-ic" title="Cancel" onClick={() => act({ action: "cancel", regId: r.id })}><X size={16} /></button>}
                  <button className={"rm-ic danger" + (confirmId === r.id ? " on" : "")} title="Delete" onClick={() => { if (confirmId === r.id) { act({ action: "delete", regId: r.id }); setConfirmId(null); } else { setConfirmId(r.id); setTimeout(() => setConfirmId((c) => c === r.id ? null : c), 3000); } }}><Trash2 size={16} />{confirmId === r.id && <span className="rm-confirm">Confirm</span>}</button>
                </div>
              )}
            </div>
            <div className="rm-golfers">
              {r.golfers.map((g) => (
                <div className="rm-golfer" key={g.id}>
                  {canBoard && r.status === "registered" && <button className={"rm-check" + (g.checkin === "checkedin" ? " on" : "")} title={g.checkin === "checkedin" ? "Checked in" : "Check in"} onClick={() => act({ action: "checkin", golferId: g.id, checkedIn: g.checkin !== "checkedin" })}><UserCheck size={15} /></button>}
                  <div className="rm-gname">{g.name}{canContact && (g.email || g.phone) && <em>{[g.email, g.phone].filter(Boolean).join(" · ")}</em>}</div>
                  {canManage && <button className="rm-ic sm" title="Edit" onClick={() => setEditG({ regId: r.id, g })}><Pencil size={13} /></button>}
                  {canManage && r.kind === "team" && r.golfers.length > 1 && <button className="rm-ic sm" title="Remove golfer" onClick={() => act({ action: "removeGolfer", golferId: g.id })}><X size={13} /></button>}
                </div>
              ))}
              {canManage && r.kind === "team" && r.golfers.length < cfg.teamSize && r.status !== "cancelled" && <button className="rm-addg" onClick={() => setEditG({ regId: r.id, g: { id: "", name: "", email: "", phone: "", checkin: "none" } })}><Plus size={13} /> Add golfer</button>}
            </div>
          </div>
        ))}
      </div>

      {pages > 1 && (
        <div className="rm-pager">
          <button className="rm-ghost sm" disabled={pageN === 0} onClick={() => setPageN((p) => Math.max(0, p - 1))}><ChevronLeft size={15} /></button>
          <span>Page {pageN + 1} of {pages} · {total}</span>
          <button className="rm-ghost sm" disabled={pageN + 1 >= pages} onClick={() => setPageN((p) => p + 1)}><ChevronRight size={15} /></button>
        </div>
      )}

      {canManage && cfg.enabled && <button className="rm-purge" onClick={async () => { if (confirm("Remove all stored email/phone for this outing? Names and history stay.")) { await act({ action: "purgeContact" }); flash("Contact data purged."); } }}>Purge contact data</button>}

      {showWalkin && <WalkinModal cfg={cfg} onClose={() => setShowWalkin(false)} onSave={async (body) => { const d = await act(body); if (d.ok) { setShowWalkin(false); flash(d.status === "waitlisted" ? "Added to the waitlist (event is full)." : "Walk-in added."); } }} />}
      {editG && <GolferModal entry={editG} onClose={() => setEditG(null)} onSave={async (body) => { const d = await act(body); if (d.ok || d.changed) { setEditG(null); } else if (d.error) flash(labelErr(d.error)); }} />}
      {importPreview && <ImportModal data={importPreview} onClose={() => setImportPreview(null)} onCommit={commitImport} busy={busy} />}
    </div>
  );
}

function labelErr(e: string): string {
  const m: Record<string, string> = { capacity: "The event is full — raise capacity to add more.", team_full: "That team is already full.", last_golfer: "Cancel the registration instead of removing its last golfer.", fifo: "An earlier waitlisted entry is ahead.", forbidden: "You don't have permission for that.", ownership: "That outing isn't available.", not_team: "Only team entries can have golfers added." };
  return m[e] || "Couldn't complete that action.";
}

function SettingsPanel({ cfg, onPatch }: { cfg: Cfg; onPatch: (p: any) => void }) {
  return (
    <div className="rm-settings">
      <label>Entries<select value={cfg.mode} onChange={(e) => onPatch({ mode: e.target.value })}><option value="both">Individuals &amp; teams</option><option value="individual">Individuals only</option><option value="team">Teams only</option></select></label>
      {cfg.mode !== "individual" && <label>Team size<input type="number" min={2} max={8} value={cfg.teamSize} onChange={(e) => onPatch({ teamSize: Math.max(2, Math.min(8, Number(e.target.value) || 4)) })} /></label>}
      <label>Capacity<input type="number" min={0} placeholder="Unlimited" value={cfg.capacity ?? ""} onChange={(e) => onPatch({ capacity: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0) })} /></label>
      <label className="rm-chk"><input type="checkbox" checked={cfg.waitlist} onChange={(e) => onPatch({ waitlist: e.target.checked })} /> Accept waitlist when full</label>
      <label>Email<select value={cfg.collectEmail} onChange={(e) => onPatch({ collectEmail: e.target.value })}><option value="optional">Optional</option><option value="required">Required</option><option value="off">Don't collect</option></select></label>
      <label>Phone<select value={cfg.collectPhone} onChange={(e) => onPatch({ collectPhone: e.target.value })}><option value="off">Don't collect</option><option value="optional">Optional</option><option value="required">Required</option></select></label>
    </div>
  );
}

function WalkinModal({ cfg, onClose, onSave }: { cfg: Cfg; onClose: () => void; onSave: (b: any) => void }) {
  const [kind, setKind] = useState<"individual" | "team">(cfg.mode === "team" ? "team" : "individual");
  const [teamName, setTeamName] = useState("");
  const [golfers, setGolfers] = useState([{ name: "", email: "", phone: "" }]);
  const max = kind === "individual" ? 1 : cfg.teamSize;
  return (
    <div className="rm-modal-bg" onClick={onClose}><div className="rm-modal" onClick={(e) => e.stopPropagation()}>
      <div className="rm-modal-head"><h3>Add a walk-in</h3><button onClick={onClose}><X size={18} /></button></div>
      {cfg.mode === "both" && <div className="rm-kind2"><button className={kind === "individual" ? "on" : ""} onClick={() => { setKind("individual"); setGolfers((g) => g.slice(0, 1)); }}>Individual</button><button className={kind === "team" ? "on" : ""} onClick={() => setKind("team")}>Team</button></div>}
      {kind === "team" && <input className="rm-in" placeholder="Team name (optional)" value={teamName} onChange={(e) => setTeamName(e.target.value)} />}
      {golfers.slice(0, max).map((g, i) => (
        <div className="rm-wg" key={i}>
          <input className="rm-in" placeholder={`Name${kind === "team" ? " " + (i + 1) : ""}`} value={g.name} onChange={(e) => setGolfers(golfers.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
          {cfg.collectEmail !== "off" && <input className="rm-in" placeholder="Email" value={g.email} onChange={(e) => setGolfers(golfers.map((x, j) => j === i ? { ...x, email: e.target.value } : x))} />}
          {cfg.collectPhone !== "off" && <input className="rm-in" placeholder="Phone" value={g.phone} onChange={(e) => setGolfers(golfers.map((x, j) => j === i ? { ...x, phone: e.target.value } : x))} />}
        </div>
      ))}
      {kind === "team" && golfers.length < max && <button className="rm-ghost sm" onClick={() => setGolfers([...golfers, { name: "", email: "", phone: "" }])}><Plus size={13} /> Add golfer</button>}
      <button className="rm-primary" onClick={() => { const gs = (kind === "individual" ? golfers.slice(0, 1) : golfers).map((g) => ({ name: g.name.trim(), email: g.email.trim() || undefined, phone: g.phone.trim() || undefined })).filter((g) => g.name); if (gs.length) onSave({ action: "create", kind, teamName: teamName.trim() || null, golfers: gs }); }}>Add</button>
    </div></div>
  );
}

function GolferModal({ entry, onClose, onSave }: { entry: { regId: string; g: Golfer }; onClose: () => void; onSave: (b: any) => void }) {
  const isNew = !entry.g.id;
  const [name, setName] = useState(entry.g.name);
  const [email, setEmail] = useState(entry.g.email || "");
  const [phone, setPhone] = useState(entry.g.phone || "");
  return (
    <div className="rm-modal-bg" onClick={onClose}><div className="rm-modal" onClick={(e) => e.stopPropagation()}>
      <div className="rm-modal-head"><h3>{isNew ? "Add golfer" : "Edit golfer"}</h3><button onClick={onClose}><X size={18} /></button></div>
      <input className="rm-in" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <input className="rm-in" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input className="rm-in" placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <button className="rm-primary" onClick={() => { if (!name.trim()) return; if (isNew) onSave({ action: "addGolfer", regId: entry.regId, name: name.trim(), email: email.trim() || null, phone: phone.trim() || null }); else onSave({ action: "updateGolfer", golferId: entry.g.id, patch: { name: name.trim(), email: email.trim() || null, phone: phone.trim() || null } }); }}>Save</button>
    </div></div>
  );
}

function ImportModal({ data, onClose, onCommit, busy }: { data: any; onClose: () => void; onCommit: () => void; busy: boolean }) {
  const importable = data.preview.filter((p: any) => p.ok && !p.duplicate).length;
  return (
    <div className="rm-modal-bg" onClick={onClose}><div className="rm-modal rm-modal-wide" onClick={(e) => e.stopPropagation()}>
      <div className="rm-modal-head"><h3>Import preview</h3><button onClick={onClose}><X size={18} /></button></div>
      <p className="rm-muted">{importable} to import · {data.duplicates} duplicate{data.duplicates === 1 ? "" : "s"} skipped · {data.preview.length - data.valid} invalid</p>
      <div className="rm-preview">
        {data.preview.map((p: any) => (
          <div className={"rm-prow" + (!p.ok ? " bad" : p.duplicate ? " dup" : "")} key={p.row}>
            <span className="rm-pname">{p.name || <em>(no name)</em>}</span>
            <span className="rm-ptag">{!p.ok ? (p.error || "invalid") : p.duplicate ? `duplicate (${p.duplicateOf})` : <><Check size={13} /> ok</>}</span>
          </div>
        ))}
      </div>
      <button className="rm-primary" disabled={busy || importable === 0} onClick={onCommit}>{importable === 0 ? "Nothing to import" : `Import ${importable} golfer${importable === 1 ? "" : "s"}`}</button>
    </div></div>
  );
}

// Minimal CSV parser: header row maps name/email/phone/team columns (case-insensitive). Quoted fields
// with embedded commas/quotes supported.
function parseCsv(text: string): any[] {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").filter((l) => l.trim());
  if (!lines.length) return [];
  const parseLine = (line: string) => { const out: string[] = []; let cur = "", q = false; for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else { if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c; } } out.push(cur); return out; };
  const header = parseLine(lines[0]).map((h) => h.trim().toLowerCase());
  const col = (names: string[]) => { for (const n of names) { const i = header.indexOf(n); if (i >= 0) return i; } return -1; };
  const ni = col(["name", "golfer", "full name"]), ei = col(["email", "e-mail"]), pi = col(["phone", "mobile", "cell"]), ti = col(["team", "team name"]);
  // If there is no recognizable header, treat the first column as the name and include row 0.
  const hasHeader = ni >= 0 || ei >= 0 || pi >= 0 || ti >= 0;
  const body = hasHeader ? lines.slice(1) : lines;
  const nameIdx = ni >= 0 ? ni : 0;
  return body.map((l) => { const f = parseLine(l); return { name: (f[nameIdx] || "").trim(), email: ei >= 0 ? (f[ei] || "").trim() : undefined, phone: pi >= 0 ? (f[pi] || "").trim() : undefined, teamName: ti >= 0 ? (f[ti] || "").trim() || undefined : undefined }; }).filter((r) => r.name);
}
