import { useEffect, useState, useCallback } from "react";

// Stage A.2b — public, NO-LOGIN registration + self-management.
//   #/signup/<regLinkId>  → sign up for an outing, then manage the resulting registration.
// The management secret and idempotency key are generated on the CLIENT and PERSISTED to
// localStorage BEFORE the first submit, so a lost response is recoverable (resubmitting reuses the
// same key → the server returns the same registration) and the registrant can manage their record
// later without any login. The server stores only hashes; the secret never leaves this device except
// as a hash input on the wire.

type Policy = "off" | "optional" | "required";
interface PublicConfig {
  enabled: boolean; mode: "individual" | "team" | "both"; teamSize: number;
  collectEmail: Policy; collectPhone: Policy; deadline: number | null;
  waitlist: boolean; capacity: number | null; spotsRemaining: number | null;
  courseName?: string | null; outingName?: string | null;
}
interface EventInfo { orgId: string; code: string; env: string; name: string; config: PublicConfig }
type Stored = { orgId: string; code: string; regId: string; mgmtSecret: string; idemKey: string; status?: string };

const rndHex = (n: number) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join(""); };
const lsKey = (link: string) => "gs:reg:" + link.slice(0, 64);

// Professional inline icons (no emoji, per house style).
const IconCheck = () => (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>);
const IconClock = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>);
const IconUsers = () => (<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="9" cy="8" r="3.2" /><path d="M22 19v-1a4 4 0 0 0-3-3.8" /><path d="M16 4.2A4 4 0 0 1 16 12" /></svg>);

export default function PublicSignup() {
  const link = decodeURIComponent((location.hash.match(/#\/signup\/(.+)$/) || [])[1] || "").trim();
  const [loading, setLoading] = useState(true);
  const [event, setEvent] = useState<EventInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stored, setStored] = useState<Stored | null>(null);
  const [view, setView] = useState<"form" | "done" | "manage">("form");

  // form state
  const [teamName, setTeamName] = useState("");
  const [golfers, setGolfers] = useState<{ name: string; email: string; phone: string }[]>([{ name: "", email: "", phone: "" }]);
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [managed, setManaged] = useState<any>(null);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const raw = localStorage.getItem(lsKey(link));
        const prev: Stored | null = raw ? JSON.parse(raw) : null;
        if (prev) setStored(prev);
        const r = await fetch("/api/reg/resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ regLinkId: link }) });
        const d = await r.json();
        if (dead) return;
        if (!d.ok) { setErr(d.error === "not-open" ? "Registration for this outing isn't open." : "This signup link is invalid."); setLoading(false); return; }
        setEvent(d.event);
        if (prev?.regId) setView("done");
        setLoading(false);
      } catch { if (!dead) { setErr("Couldn't load this signup page."); setLoading(false); } }
    })();
    return () => { dead = true; };
  }, [link]);

  const cfg = event?.config;
  const maxGolfers = cfg ? (cfg.mode === "individual" ? 1 : cfg.teamSize) : 1;

  const submit = useCallback(async () => {
    if (!event || !cfg) return;
    setFormErr(null);
    const clean = golfers.map((g) => ({ name: g.name.trim(), email: g.email.trim() || undefined, phone: g.phone.trim() || undefined })).filter((g) => g.name);
    if (!clean.length) { setFormErr("Enter at least one name."); return; }
    // Generate + PERSIST the client-held recovery material BEFORE submitting (idempotent on retry).
    const existing = localStorage.getItem(lsKey(link));
    const held: Stored = existing ? JSON.parse(existing) : { orgId: event.orgId, code: event.code, regId: "", mgmtSecret: rndHex(24), idemKey: rndHex(16) };
    localStorage.setItem(lsKey(link), JSON.stringify(held));
    setSubmitting(true);
    try {
      const r = await fetch("/api/reg/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ regLinkId: link, idemKey: held.idemKey, mgmtSecret: held.mgmtSecret, teamName: teamName.trim() || null, golfers: clean }) });
      const d = await r.json();
      if (!d.ok) {
        const msg = d.error === "deadline" ? "Registration has closed for this outing."
          : d.error === "not-open" ? "Registration isn't open."
          : d.error === "capacity" ? "This outing is full."
          : d.reason || "Please check your entries and try again.";
        setFormErr(msg); setSubmitting(false); return;
      }
      const next: Stored = { ...held, regId: d.regId, status: d.status };
      localStorage.setItem(lsKey(link), JSON.stringify(next));
      setStored(next); setView("done");
    } catch { setFormErr("Network error — your details were saved; try again."); }
    setSubmitting(false);
  }, [event, cfg, golfers, teamName, link]);

  const openManage = useCallback(async () => {
    if (!stored) return;
    const r = await fetch("/api/reg/manage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: stored.orgId, code: stored.code, regId: stored.regId, mgmtSecret: stored.mgmtSecret, action: "view" }) });
    const d = await r.json();
    if (d.ok) { setManaged(d.registration); setView("manage"); }
  }, [stored]);

  const cancelReg = useCallback(async () => {
    if (!stored) return;
    await fetch("/api/reg/manage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId: stored.orgId, code: stored.code, regId: stored.regId, mgmtSecret: stored.mgmtSecret, action: "cancel" }) });
    await openManage();
  }, [stored, openManage]);

  if (loading) return <div className="ps-wrap"><div className="ps-card"><div className="ps-muted">Loading…</div></div></div>;
  if (err) return <div className="ps-wrap"><div className="ps-card"><h1 className="ps-title">Registration</h1><p className="ps-muted">{err}</p></div></div>;
  if (!event || !cfg) return null;

  const spots = cfg.spotsRemaining;
  const full = spots != null && spots <= 0 && !cfg.waitlist;

  return (
    <div className="ps-wrap">
      <div className="ps-card">
        <div className="ps-head">
          <div className="ps-badge">{event.env === "test" ? "SANDBOX" : "REGISTRATION"}</div>
          <h1 className="ps-title">{event.name}</h1>
          {cfg.courseName && <div className="ps-sub">{cfg.courseName}</div>}
          <div className="ps-meta">
            {cfg.deadline && <span className="ps-chip"><IconClock /> Closes {new Date(cfg.deadline).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>}
            {spots != null && <span className="ps-chip"><IconUsers /> {spots > 0 ? `${spots} spot${spots === 1 ? "" : "s"} left` : (cfg.waitlist ? "Waitlist open" : "Full")}</span>}
          </div>
        </div>

        {view === "form" && (
          <form className="ps-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {cfg.mode !== "individual" && (
              <label className="ps-field"><span>Team name <em>(optional)</em></span>
                <input value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={60} placeholder="e.g. The Sandbaggers" /></label>
            )}
            {golfers.map((g, i) => (
              <div className="ps-golfer" key={i}>
                <div className="ps-golfer-head"><span>{cfg.mode === "individual" ? "Your details" : `Golfer ${i + 1}`}</span>
                  {golfers.length > 1 && <button type="button" className="ps-link" onClick={() => setGolfers(golfers.filter((_, j) => j !== i))}>Remove</button>}</div>
                <label className="ps-field"><span>Name</span>
                  <input value={g.name} maxLength={60} required onChange={(e) => setGolfers(golfers.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} placeholder="Full name" /></label>
                {cfg.collectEmail !== "off" && (
                  <label className="ps-field"><span>Email {cfg.collectEmail === "optional" && <em>(optional)</em>}</span>
                    <input type="email" value={g.email} maxLength={120} required={cfg.collectEmail === "required"} onChange={(e) => setGolfers(golfers.map((x, j) => j === i ? { ...x, email: e.target.value } : x))} placeholder="name@email.com" /></label>
                )}
                {cfg.collectPhone !== "off" && (
                  <label className="ps-field"><span>Phone {cfg.collectPhone === "optional" && <em>(optional)</em>}</span>
                    <input type="tel" value={g.phone} maxLength={24} required={cfg.collectPhone === "required"} onChange={(e) => setGolfers(golfers.map((x, j) => j === i ? { ...x, phone: e.target.value } : x))} placeholder="(555) 555-1212" /></label>
                )}
              </div>
            ))}
            {cfg.mode !== "individual" && golfers.length < maxGolfers && (
              <button type="button" className="ps-add" onClick={() => setGolfers([...golfers, { name: "", email: "", phone: "" }])}>+ Add another golfer</button>
            )}
            {formErr && <div className="ps-err">{formErr}</div>}
            <button type="submit" className="ps-submit" disabled={submitting || full}>
              {full ? "Outing is full" : submitting ? "Submitting…" : (spots != null && spots <= 0 && cfg.waitlist ? "Join the waitlist" : "Register")}
            </button>
            <p className="ps-fine">No account needed. We'll keep your registration on this device so you can manage it later.</p>
          </form>
        )}

        {view === "done" && stored && (
          <div className="ps-done">
            <div className="ps-check"><IconCheck /></div>
            <h2 className="ps-donetitle">{stored.status === "waitlisted" ? "You're on the waitlist" : "You're registered"}</h2>
            <p className="ps-muted">{stored.status === "waitlisted" ? "We'll move you up if a spot opens." : "Your spot is confirmed for this outing."}</p>
            <button className="ps-secondary" onClick={openManage}>Manage my registration</button>
          </div>
        )}

        {view === "manage" && managed && (
          <div className="ps-manage">
            <div className={"ps-status ps-status-" + managed.status}>{managed.status}</div>
            {managed.teamName && <div className="ps-teamname">{managed.teamName}</div>}
            <ul className="ps-roster">
              {managed.golfers.map((g: any) => (<li key={g.id}><span>{g.name}</span>{g.email && <em>{g.email}</em>}</li>))}
            </ul>
            {managed.status !== "cancelled" && <button className="ps-danger" onClick={cancelReg}>Cancel registration</button>}
            <button className="ps-link ps-back" onClick={() => setView("done")}>Back</button>
          </div>
        )}
      </div>
    </div>
  );
}
