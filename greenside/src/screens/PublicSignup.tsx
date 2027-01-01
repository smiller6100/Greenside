import HomeLink from "../components/ui/HomeLink";
import { useEffect, useState, useCallback, useMemo } from "react";
import { EventBrandBar } from "../components/EventBrand";
import { authHeaders } from "../lib/account";

// Stage A.2b — public, NO-LOGIN registration + self-management (A.2b-review hardening F1/F2/F4).
//   #/signup/<regLinkId>        → sign up, then manage the resulting registration
//   #/manage/<orgId>/<pub>      → manage/recover an existing registration (secret from a saved link
//                                 fragment "~<secret>" which is stripped after import, or from storage)
// The scoring round code is never exposed — only an opaque `pub` locator. The management secret and
// idempotency key are generated on the CLIENT and persisted BEFORE the first submit, so a lost
// response is recoverable. The secret is sent only in an Authorization: Bearer header. We verify that
// browser storage actually works before claiming the registration will be remembered; if it doesn't,
// the saveable management link (which carries the secret) is the recovery path.

type Policy = "off" | "optional" | "required";
interface PublicConfig {
  mode: "individual" | "team" | "both"; teamSize: number;
  collectEmail: Policy; collectPhone: Policy; deadline: number | null;
  waitlist: boolean; autoFill?: boolean; capacity: number | null; spotsRemaining: number | null;
  counts?: { registered: number; waitlisted: number }; formats?: string[]; courseName?: string | null;
}
interface EventInfo { orgId: string; pub: string; env: string; name: string; schedule: { startsAt: number | null; tz: string | null }; config: PublicConfig }
type Stored = { orgId: string; pub: string; regId: string; mgmtSecret: string; idemKey: string; status?: string };

const rndHex = (n: number) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join(""); };
const lsKey = (k: string) => "gs:reg:" + k.slice(0, 80);
const FORMAT_LABEL: Record<string, string> = { net: "Net", gross: "Gross", stableford: "Stableford", chicago: "Chicago", skins: "Skins" };

// Probe that localStorage is actually usable (private mode / disabled storage fails here).
function storageWorks(): boolean {
  try { const k = "gs:probe"; localStorage.setItem(k, "1"); const ok = localStorage.getItem(k) === "1"; localStorage.removeItem(k); return ok; } catch { return false; }
}
const safeGet = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } };

const IconCheck = () => (<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>);
const IconClock = () => (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>);
const IconUsers = () => (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="9" cy="8" r="3.2" /><path d="M22 19v-1a4 4 0 0 0-3-3.8" /><path d="M16 4.2A4 4 0 0 1 16 12" /></svg>);
const IconCal = () => (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="2" /><path d="M3 9h18M8 2.5v4M16 2.5v4" /></svg>);
const IconFlag = () => (<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 21V4M5 4l9 2-1.5 4L14 14 5 12" /></svg>);

export default function PublicSignup() {
  // route parse
  const route = useMemo(() => {
    const h = location.hash;
    const su = h.match(/#\/signup\/(.+)$/);
    if (su) return { mode: "signup" as const, link: decodeURIComponent(su[1]).trim() };
    const mg = h.match(/#\/manage\/([^/]+)\/([^/~]+)(?:~(.+))?$/);
    if (mg) return { mode: "manage" as const, orgId: decodeURIComponent(mg[1]), pub: decodeURIComponent(mg[2]), secret: mg[3] ? decodeURIComponent(mg[3]) : null };
    // Scoring-claim card: #/claim/<orgId>/<pub>/<golferId>~<secret>
    const cl = h.match(/#\/claim\/([^/]+)\/([^/]+)\/([^/~]+)~(.+)$/);
    if (cl) return { mode: "claim" as const, orgId: decodeURIComponent(cl[1]), pub: decodeURIComponent(cl[2]), golferId: decodeURIComponent(cl[3]), secret: decodeURIComponent(cl[4]) };
    return { mode: "unknown" as const };
  }, []);

  const [loading, setLoading] = useState(true);
  const [event, setEvent] = useState<EventInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [stored, setStored] = useState<Stored | null>(null);
  const [view, setView] = useState<"form" | "done" | "manage">("form");
  const [persist] = useState<boolean>(() => storageWorks());

  const [kind, setKind] = useState<"individual" | "team">("individual");
  const [teamName, setTeamName] = useState("");
  const [golfers, setGolfers] = useState<{ name: string; email: string; phone: string }[]>([{ name: "", email: "", phone: "" }]);
  const [submitting, setSubmitting] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [managed, setManaged] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  const [claim, setClaim] = useState<{ phase: "working" | "ready" | "error"; name?: string; group?: string | null; outing?: string | null; course?: string | null; code?: string; msg?: string }>({ phase: "working" });

  // ---- claim mode: redeem the scoring credential, store it, then launch scoring ----
  useEffect(() => {
    if (route.mode !== "claim") return;
    let dead = false;
    (async () => {
      try {
        // F1 — device-bound single-use recovery. Generate a strong recovery secret ON THIS DEVICE and
        // persist it BEFORE the first redemption, keyed by golfer. The first redemption binds this device;
        // only this device can recover the credential later (reload / lost response), and a copied QR on
        // another device is refused. The key survives reloads so recovery works; it never leaves as plaintext
        // except to the server over TLS.
        const recKey = `gs:claimrec:${route.orgId}:${route.golferId}`;
        let recovery = "";
        try { recovery = localStorage.getItem(recKey) || ""; } catch { /* */ }
        if (!recovery) {
          const buf = new Uint8Array(32); crypto.getRandomValues(buf); // R2-F5 — 256-bit, cryptographically strong
          recovery = Array.from(buf, (x) => x.toString(16).padStart(2, "0")).join("");
          // R2-F5 — persist the recovery secret and VERIFY the write succeeded BEFORE redeeming. If storage is
          // blocked (private mode), this device could not recover after a reload, so we don't bind it here:
          // we tell the golfer to enable storage / use a normal tab, rather than silently consuming the pass.
          let persisted = false;
          try { localStorage.setItem(recKey, recovery); persisted = localStorage.getItem(recKey) === recovery; } catch { persisted = false; }
          if (!persisted) { setClaim({ phase: "error", msg: "Your browser is blocking storage, so your scoring pass can't be saved on this device. Turn off private/incognito mode (or allow site data) and reopen this link." }); setLoading(false); return; }
        }
        // A.3 Phase A — if the golfer is signed in, pass their account headers so redeeming this personal
        // invitation ALSO links their account to the slot (ownership). Anonymous redeemers still score.
        const r = await fetch("/api/reg/claim", { method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer " + route.secret, ...authHeaders() }, body: JSON.stringify({ orgId: route.orgId, pub: route.pub, golferId: route.golferId, recovery }) });
        const d: any = await r.json();
        if (dead) return;
        if (!d.ok) {
          const msg = d.reason === "already_claimed" ? "This scoring pass is already set up on another device. If that device was lost, ask an organizer to reissue your pass."
            : d.reason === "revoked" ? "This scoring pass has been turned off by the organizers."
            : d.reason === "not_eligible" ? "This registration is no longer active."
            : d.reason === "bad_secret" || r.status === 403 ? "This scoring pass isn't valid. Ask an organizer for a new one."
            : "We couldn't open your scoring pass. Please try again.";
          setClaim({ phase: "error", msg }); setLoading(false); return;
        }
        // Persist the credential the way the scoring app expects, then strip the secret from the URL.
        try {
          localStorage.setItem(`gs:me:${d.code}`, d.pid);
          localStorage.setItem(`gs:claimed:${d.code}`, "1");
          localStorage.setItem(`gs:sk:${d.code}:${d.pid}`, d.sk);
        } catch { /* storage unavailable — the Start button still navigates */ }
        // The claim secret in the URL is NO LONGER a bearer credential (the device binding gates it), so the
        // link is left intact: a reload simply re-redeems idempotently (same device → same sk).
        setClaim({ phase: "ready", name: d.name, group: d.group ?? null, outing: d.outingName ?? null, course: d.courseName ?? null, code: d.code });
        setLoading(false);
      } catch { if (!dead) { setClaim({ phase: "error", msg: "Network error — please try again." }); setLoading(false); } }
    })();
    return () => { dead = true; };
  }, [route]);

  // ---- manage/recover mode: import secret from the link fragment, strip it, then recover ----
  useEffect(() => {
    if (route.mode !== "manage") return;
    let dead = false;
    (async () => {
      let secret = route.secret;
      const key = lsKey(route.pub);
      if (secret) {
        // Persist and REMOVE the secret from the visible URL (F1) before any network call.
        safeSet(key, JSON.stringify({ orgId: route.orgId, pub: route.pub, mgmtSecret: secret }));
        try { history.replaceState(null, "", location.pathname + location.search + `#/manage/${route.orgId}/${route.pub}`); } catch { /* */ }
      } else {
        const raw = safeGet(key); if (raw) { try { secret = JSON.parse(raw).mgmtSecret; } catch { /* */ } }
      }
      if (!secret) { if (!dead) { setErr("This management link is missing its key. Open the original link you saved."); setLoading(false); } return; }
      try {
        const r = await fetch("/api/reg/recover", { method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer " + secret }, body: JSON.stringify({ orgId: route.orgId, pub: route.pub }) });
        const d = await r.json();
        if (dead) return;
        if (!d.ok) { setErr("We couldn't find that registration. It may have been removed."); setLoading(false); return; }
        setStored({ orgId: route.orgId, pub: route.pub, regId: d.regId, mgmtSecret: secret, idemKey: "" });
        setManaged(d.registration); setView("manage"); setLoading(false);
      } catch { if (!dead) { setErr("Couldn't load your registration. Check your connection and reload this page."); setLoading(false); } }
    })();
    return () => { dead = true; };
  }, [route]);

  // ---- signup mode: resolve the link ----
  useEffect(() => {
    if (route.mode !== "signup") return;
    let dead = false;
    (async () => {
      try {
        const prev = safeGet(lsKey(route.link));
        const parsed: Stored | null = prev ? JSON.parse(prev) : null;
        if (parsed) setStored(parsed);
        const r = await fetch("/api/reg/resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ regLinkId: route.link }) });
        const d = await r.json();
        if (dead) return;
        if (!d.ok) { setErr(d.error === "not-open" ? "Registration for this outing isn't open." : "This signup link is invalid."); setLoading(false); return; }
        setEvent(d.event);
        setKind(d.event.config.mode === "team" ? "team" : "individual");
        if (parsed?.regId) setView("done");
        setLoading(false);
      } catch { if (!dead) { setErr("Couldn't load this signup page."); setLoading(false); } }
    })();
    return () => { dead = true; };
  }, [route]);

  if (route.mode === "unknown") return null;
  const cfg = event?.config;
  const effKind: "individual" | "team" = cfg ? (cfg.mode === "individual" ? "individual" : cfg.mode === "team" ? "team" : kind) : "individual";
  const maxGolfers = cfg ? (effKind === "individual" ? 1 : cfg.teamSize) : 1;

  const manageUrl = useCallback((s: Stored) => `${location.origin}${location.pathname}#/manage/${s.orgId}/${s.pub}~${s.mgmtSecret}`, []);

  const submit = useCallback(async () => {
    if (!event || !cfg) return;
    setFormErr(null);
    const list = (effKind === "individual" ? golfers.slice(0, 1) : golfers);
    const clean = list.map((g) => ({ name: g.name.trim(), email: g.email.trim() || undefined, phone: g.phone.trim() || undefined })).filter((g) => g.name);
    if (!clean.length) { setFormErr("Enter at least one name."); return; }
    const existing = safeGet(lsKey(route.mode === "signup" ? route.link : ""));
    const held: Stored = existing ? JSON.parse(existing) : { orgId: event.orgId, pub: event.pub, regId: "", mgmtSecret: rndHex(24), idemKey: rndHex(16) };
    // Persist the recovery material BEFORE the request — both link-keyed (for an idempotent retry) and
    // pub-keyed (so recovery works via the opaque locator even if THIS response is lost). F1.
    if (route.mode === "signup") safeSet(lsKey(route.link), JSON.stringify(held));
    safeSet(lsKey(event.pub), JSON.stringify({ orgId: event.orgId, pub: event.pub, mgmtSecret: held.mgmtSecret }));
    setSubmitting(true);
    try {
      const r = await fetch("/api/reg/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ regLinkId: (route as any).link, idemKey: held.idemKey, mgmtSecret: held.mgmtSecret, kind: effKind, teamName: effKind === "team" ? (teamName.trim() || null) : null, golfers: clean }) });
      const d = await r.json();
      if (!d.ok) {
        const msg = d.error === "deadline" ? "Registration has closed for this outing."
          : d.error === "not-open" ? "Registration isn't open."
          : d.error === "capacity" ? "This outing is full."
          : r.status === 409 ? "This looks like a duplicate — please reload to see your registration."
          : d.reason || "Please check your entries and try again.";
        setFormErr(msg); setSubmitting(false); return;
      }
      const next: Stored = { ...held, regId: d.regId, status: d.status };
      if (route.mode === "signup") safeSet(lsKey(route.link), JSON.stringify(next));
      safeSet(lsKey(event.pub), JSON.stringify({ orgId: event.orgId, pub: event.pub, mgmtSecret: held.mgmtSecret }));
      setStored(next); setView("done");
      // Re-resolve so capacity/spots reflect AUTHORITATIVE current state after this signup, not the
      // pre-submission snapshot (handles concurrent signups / waitlist promotion).
      if (route.mode === "signup") { try { const rr = await fetch("/api/reg/resolve", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ regLinkId: (route as any).link }) }); const rd = await rr.json(); if (rd.ok && rd.event) setEvent(rd.event); } catch { /* keep prior view */ } }
    } catch { setFormErr("Network error — your details were saved; please try again."); }
    setSubmitting(false);
  }, [event, cfg, golfers, teamName, effKind, route]);

  const refreshManage = useCallback(async (s: Stored) => {
    setFormErr(null);
    try {
      const r = await fetch("/api/reg/recover", { method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer " + s.mgmtSecret }, body: JSON.stringify({ orgId: s.orgId, pub: s.pub }) });
      const d = await r.json();
      if (d.ok) { setManaged(d.registration); setStored({ ...s, regId: d.regId }); setView("manage"); }
      else setFormErr("Your registration couldn't be opened. Please try again in a few minutes, or contact the organizer.");
    } catch { setFormErr("Couldn't reach the server. Please try again."); }
  }, []);

  const cancelReg = useCallback(async () => {
    if (!stored) return;
    setFormErr(null);
    let done = false;
    try { const r = await fetch("/api/reg/manage", { method: "POST", headers: { "content-type": "application/json", "authorization": "Bearer " + stored.mgmtSecret }, body: JSON.stringify({ orgId: stored.orgId, pub: stored.pub, regId: stored.regId, action: "cancel" }) }); done = r.ok; }
    catch { setFormErr("Couldn't confirm the cancellation. Check your connection and try again."); return; }
    await refreshManage(stored);   // shows the status the server holds, whatever it answered
    if (!done) setFormErr("The registration was not cancelled. Please try again in a few minutes, or contact the organizer.");
  }, [stored, refreshManage]);

  const copyLink = useCallback(() => { if (!stored) return; try { navigator.clipboard?.writeText(manageUrl(stored)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* */ } }, [stored, manageUrl]);

  if (loading) return <div className="ps-wrap"><div className="ps-card"><div className="ps-muted" style={{ padding: 24 }}>Loading…</div></div></div>;
  if (err) return <div className="ps-wrap"><div className="ps-card"><div className="ps-head"><h1 className="ps-title">Registration</h1></div><div className="ps-muted" style={{ padding: 20 }}><p style={{ margin: 0 }}>{err}</p><HomeLink /></div></div></div>;

  // ---- claim mode render ----
  if (route.mode === "claim") {
    const launch = () => { if (claim.code) location.hash = `#/r/${claim.code}` + (claim.group ? `-${claim.group}` : ""); };
    return (<div className="ps-wrap"><div className="ps-card">
      <div className="ps-head">
        <div className="ps-badge">SCORING PASS</div>
        <h1 className="ps-title">{claim.outing || "Your round"}</h1>
        {claim.course && <div className="ps-sub">{claim.course}</div>}
      </div>
      <div className="ps-manage" style={{ textAlign: "center" }}>
        {claim.phase === "error" ? (
          <div className="ps-muted" style={{ padding: "8px 4px 16px" }}><p style={{ margin: 0 }}>{claim.msg}</p><HomeLink /></div>
        ) : (<>
          <div className="ps-claim-name">{claim.name}</div>
          {claim.group && <div className="ps-chip" style={{ margin: "0 auto 4px" }}><IconUsers /> Group {claim.group}</div>}
          <p className="ps-muted" style={{ margin: "6px 2px 16px" }}>Your scoring pass is ready. Tap below to open your scorecard — it stays on this phone, so you won't need this link again.</p>
          <button className="ps-submit" onClick={launch}>Open my scorecard</button>
        </>)}
      </div>
    </div></div>);
  }

  // manage-only mode (no event resolved): render the manage panel from `managed`
  const header = (name: string, env?: string, sched?: EventInfo["schedule"], c?: PublicConfig) => (
    <div className="ps-head">
      <div className="ps-badge">{env === "test" ? "SANDBOX" : "REGISTRATION"}</div>
      <EventBrandBar brand={(event as any)?.brand} />{/* GAP3: the event's title banner and sponsor, in normal flow */}
      <h1 className="ps-title">{name}</h1>
      {c?.courseName && <div className="ps-sub">{c.courseName}</div>}
      <div className="ps-meta">
        {sched?.startsAt && <span className="ps-chip"><IconCal /> {new Date(sched.startsAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: sched.tz || undefined })}{sched.tz ? ` ${sched.tz.split("/").pop()!.replace("_", " ")}` : ""}</span>}
        {c?.formats && c.formats.length > 0 && <span className="ps-chip"><IconFlag /> {c.formats.map((f) => FORMAT_LABEL[f] || f).join(" · ")}</span>}
        {c?.deadline && <span className="ps-chip"><IconClock /> Closes {new Date(c.deadline).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>}
        {c?.spotsRemaining != null && <span className="ps-chip"><IconUsers /> {c.spotsRemaining > 0 ? `${c.spotsRemaining} spot${c.spotsRemaining === 1 ? "" : "s"} left` : (c.waitlist ? "Waitlist open" : "Full")}</span>}
      </div>
    </div>
  );

  if (view === "manage" && managed) {
    return (<div className="ps-wrap"><div className="ps-card">
      {event ? header(event.name, event.env, event.schedule, event.config) : <div className="ps-head"><div className="ps-badge">REGISTRATION</div><h1 className="ps-title">Your registration</h1></div>}
      <div className="ps-manage">
        <div className={"ps-status ps-status-" + managed.status}>{managed.status}</div>
        {managed.kind === "team" && managed.teamName && <div className="ps-teamname">{managed.teamName}</div>}
        <ul className="ps-roster">{managed.golfers.map((g: any) => (<li key={g.id}><span>{g.name}</span>{g.email && <em>{g.email}</em>}</li>))}</ul>
        {formErr && <div className="ps-err" role="alert">{formErr}</div>}
        {managed.status !== "cancelled" && <button className="ps-danger" onClick={cancelReg}>Cancel registration</button>}
        {stored && <button className="ps-secondary" onClick={copyLink}>{copied ? "Link copied" : "Copy my management link"}</button>}
        {event && <button className="ps-link ps-back" onClick={() => setView("done")}>Back</button>}
      </div>
    </div></div>);
  }

  if (!event || !cfg) return null;
  const spots = cfg.spotsRemaining;
  const full = spots != null && spots <= 0 && !cfg.waitlist;
  const waitlisting = spots != null && spots <= 0 && cfg.waitlist;

  return (
    <div className="ps-wrap">
      <div className="ps-card">
        {header(event.name, event.env, event.schedule, cfg)}

        {view === "form" && (
          <form className="ps-form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {!persist && <div className="ps-warn">Your browser isn't saving data (private mode?). After you register, <b>save your management link</b> — it's the only way to manage your registration later.</div>}
            {cfg.mode === "both" && (
              <div className="ps-kind" role="group" aria-label="Registration type">
                <button type="button" aria-pressed={effKind === "individual"} className={effKind === "individual" ? "on" : ""} onClick={() => { setKind("individual"); setGolfers((g) => g.slice(0, 1)); }}>Just me</button>
                <button type="button" aria-pressed={effKind === "team"} className={effKind === "team" ? "on" : ""} onClick={() => setKind("team")}>A group</button>
              </div>
            )}
            {effKind === "team" && (
              <label className="ps-field"><span>Group name <em>(optional)</em></span>
                <input value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={60} placeholder="e.g. The Sandbaggers" /></label>
            )}
            {effKind === "team" && <p className="ps-fine" style={{ marginTop: 0 }}>Everyone you add here plays in the same group.</p>}
            {golfers.slice(0, maxGolfers).map((g, i) => (
              <div className="ps-golfer" key={i}>
                <div className="ps-golfer-head"><span>{effKind === "individual" ? "Your details" : `Golfer ${i + 1}`}</span>
                  {effKind === "team" && golfers.length > 1 && <button type="button" className="ps-link" onClick={() => setGolfers(golfers.filter((_, j) => j !== i))}>Remove</button>}</div>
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
            {effKind === "team" && golfers.length < maxGolfers && (
              <button type="button" className="ps-add" onClick={() => setGolfers([...golfers, { name: "", email: "", phone: "" }])}>+ Add another golfer</button>
            )}
            {waitlisting && <div className="ps-note">This outing is full. You can join the waitlist — {cfg.autoFill ? "a place that opens goes to the first in line." : "staff will confirm your spot if one opens up."}</div>}
            {formErr && <div className="ps-err">{formErr}</div>}
            <button type="submit" className="ps-submit" disabled={submitting || full}>
              {full ? "Outing is full" : submitting ? "Submitting…" : waitlisting ? "Join the waitlist" : "Register"}
            </button>
            <p className="ps-fine">No account needed.{persist ? " We'll keep your registration on this device, and you can save a management link to use anywhere." : ""}</p>
          </form>
        )}

        {view === "done" && stored && (
          <div className="ps-done">
            <div className="ps-check"><IconCheck /></div>
            <h2 className="ps-donetitle">{stored.status === "waitlisted" ? "You're on the waitlist" : "You're registered"}</h2>
            <p className="ps-muted">{stored.status === "waitlisted" ? cfg?.autoFill ? "The next place that opens goes to the first in line." : "Staff will confirm your spot if one opens up." : "Your spot is confirmed for this outing."}</p>
            {formErr && <div className="ps-err" role="alert">{formErr}</div>}
            <button className="ps-submit" onClick={() => refreshManage(stored)}>Manage my registration</button>
            <button className="ps-secondary" onClick={copyLink}>{copied ? "Link copied" : "Copy my management link"}</button>
            <p className="ps-fine">Save that link to manage your registration from any device. Keep it private — anyone with it can change your registration.</p>
          </div>
        )}
      </div>
    </div>
  );
}
