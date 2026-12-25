import { useState, useEffect, useRef } from "react";
import { ChevronLeft, User, Link2, LogOut, Lock, Check, ShieldCheck, ChevronRight, Flag, SlidersHorizontal, ShieldCheck as ShieldIcon, Database, Palette, Users } from "lucide-react";
import { getAccount, clearAccount, claimAccount, mintLinkCode, setAccountName, syncDown, signup, login, setCredentials, usernameAvailable, migrationCandidates, associateGuestRounds, peekReturnTo, takeReturnTo } from "../lib/account";
import { fmtIndex } from "../lib/golf";
import { friendList } from "../lib/friendsApi"; // GAP-4e
import { undeliveredCount } from "../lib/heldScores";
import { askConfirm } from "../components/ui/ask9";
import AccountData from "../components/AccountData"; // GAP-4g
import { useHandicap } from "../lib/handicap";
import { APP_VERSION, buildId } from "../lib/appVersion"; // [CLEAN8]
import { getDistUnit, setDistUnit, getAppearance, setAppearance, type Appearance } from "../lib/prefs";
import { fmtPlayedDate } from "../lib/history";

type Section = "" | "personal" | "handicap" | "prefs" | "appearance" | "security" | "data";

// Account screen. Signed out: sign in or create an account with a username + password (so everything
// follows you to any device). Signed in: manage your name, friends, and link codes — and, for an
// older passwordless account, a one-time prompt to add a username + password.
export default function Profile() {
  const [acc, setAcc] = useState(getAccount());
  const [name, setName] = useState(acc?.name || "");
  const [enterCode, setEnterCode] = useState("");
  const [linkCode, setLinkCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [section, setSection] = useState<Section>("");
  // GAP-4e — friend requests waiting: a discreet count on the existing Friends entry (read when Settings opens; no push).
  const [frReq, setFrReq] = useState(0);
  useEffect(() => { if (!acc) { setFrReq(0); return; } let live = true; friendList().then((r) => { if (live) setFrReq(r.ok ? r.incoming.length : 0); }); return () => { live = false; }; }, [acc?.id]);
  // Handicap destination — reads the ONE authoritative shared service (same estimate as Stats / everyday
  // golf) and the account-synced entered seed. No independent recompute, no raw-storage seed writes.
  const { hcp, ready: hcpReady, status: hcpStatus, seed, saveSeed: saveSeedGuarded, removeSeed } = useHandicap("prod");
  const [seedInput, setSeedInput] = useState("");
  const [editingSeed, setEditingSeed] = useState(false);
  const [seedErr, setSeedErr] = useState("");
  const [seedBusy, setSeedBusy] = useState(false);
  const [confirmRemoveSeed, setConfirmRemoveSeed] = useState(false);
  const doRemoveSeed = async () => {
    setSeedBusy(true); setSeedErr("");
    const result = await removeSeed();
    setSeedBusy(false);
    if (result === "failed") {
      // The deletion intent couldn't be persisted — the seed is NOT removed. Keep the editor open and say so.
      setSeedErr("Couldn't remove your starting index — please try again.");
      return;
    }
    if (result === "superseded") {
      // A newer starting index was set on another device; it was kept, so nothing was removed here.
      setConfirmRemoveSeed(false); setEditingSeed(false);
      setSeedErr("A newer starting index was set on another device, so it was kept.");
      return;
    }
    setConfirmRemoveSeed(false); setEditingSeed(false);
    if (result === "pending") setSeedErr("Removed on this device — will sync when back online.");
  };
  // Golf preferences destination: the distance unit used for My Bag (gs:bagunit) via the shared prefs store.
  const [unit, setUnit] = useState<"yd" | "m">(() => getDistUnit());
  const [appr, setAppr] = useState<Appearance>(() => getAppearance());
  const saveAppr = (a: Appearance) => setAppr(setAppearance(a));
  // Accessible appearance picker (role=radiogroup + aria-checked). Device-level, so it works for guests too.
  const apprPicker = (
    <div className="pf-appr" role="radiogroup" aria-label="Appearance">
      {(([["coastal", "Normal", "Coastal · light, best in sun", "coastal"], ["apex", "Dark", "Apex · easy on the eyes", "apex"], ["system", "Match system", "Follows this device", "system"], ["lowpower", "Low power", "Apex on true black, no effects", "low"]]) as [Appearance, string, string, string][]).map(([key, label, desc, sw]) => (
        <button key={key} role="radio" aria-checked={appr === key} className={appr === key ? "on" : ""} onClick={() => saveAppr(key)}>
          <span className={`pf-appr-sw ${sw}`} aria-hidden="true" /><b>{label}</b><em>{desc}</em>{appr === key && <Check size={15} className="pf-appr-ck" />}
        </button>
      ))}
    </div>
  );

  // Signed-out auth form
  const [authMode, setAuthMode] = useState<"in" | "create">("in");
  const [showLink, setShowLink] = useState(false);
  const [u, setU] = useState(""); const [pw, setPw] = useState(""); const [dispName, setDispName] = useState("");
  const [authErr, setAuthErr] = useState("");
  // PREMIUM — a refused link code was reported above the Sign in button, two fields away from the code it was about.
  const [codeErr, setCodeErr] = useState("");
  const [uState, setUState] = useState<"" | "checking" | "free" | "taken" | "bad">("");

  // Secure-your-account (migration) form, shown when signed in without a username
  const [secU, setSecU] = useState(""); const [secPw, setSecPw] = useState(""); const [secErr, setSecErr] = useState("");
  // Explicit guest-round migration prompt — per-round SELECTION (A-05): the golfer chooses which device
  // rounds to add, so a shared device never assigns one person's rounds to another's account.
  const [migCands, setMigCands] = useState<any[]>([]); const [migSel, setMigSel] = useState<Record<string, boolean>>({}); const [migMsg, setMigMsg] = useState("");
  const refreshMig = () => {
    if (!getAccount()) { setMigCands([]); setMigSel({}); return; }
    const c = migrationCandidates(); setMigCands(c);
    setMigSel(Object.fromEntries(c.map((r) => [r.code, true])));  // default: all selected, golfer can deselect
  };
  useEffect(() => { refreshMig(); }, [acc]);
  const migCount = migCands.length;
  const selCount = migCands.filter((r) => migSel[r.code]).length;

  useEffect(() => { if (getAccount()) syncDown().then((d) => { if (d) { setName(d.name || ""); setAcc(getAccount()); } }); }, []);

  // Live username availability while creating an account.
  const uTimer = useRef<any>(null);
  useEffect(() => {
    if (authMode !== "create") { setUState(""); return; }
    const v = u.trim();
    if (!v) { setUState(""); return; }
    if (!/^[A-Za-z0-9_]{3,20}$/.test(v)) { setUState("bad"); return; }
    setUState("checking");
    clearTimeout(uTimer.current);
    uTimer.current = setTimeout(async () => { const r = await usernameAvailable(v); setUState(r.limited ? "" : !r.valid ? "bad" : r.available ? "free" : "taken"); }, 350);
    return () => clearTimeout(uTimer.current);
  }, [u, authMode]);

  const goHome = () => { location.hash = ""; };

  // P10-A: after signing in, return to the screen that asked for an account (a league or Ryder Cup), unless there is
  // local data to move into the account first: then stay here and offer "Continue" once the golfer has decided.
  const afterAuth = () => { if (peekReturnTo() && !migrationCandidates().length) { const t = takeReturnTo(); if (t) location.hash = t; } };
  const doSignup = async () => {
    setBusy(true); setAuthErr("");
    const r = await signup(u.trim(), pw, dispName.trim());
    setBusy(false);
    if (r.ok) { const a = getAccount(); setAcc(a); setName(a?.name || ""); await syncDown(); afterAuth(); }
    else setAuthErr(r.error || "Couldn't create that account.");
  };
  const doLogin = async () => {
    setBusy(true); setAuthErr("");
    const r = await login(u.trim(), pw);
    setBusy(false);
    if (r.ok) { setAcc(getAccount()); setName(getAccount()?.name || ""); await syncDown(); afterAuth(); }
    else setAuthErr(r.error || "Wrong username or password.");
  };
  const doSecure = async () => {
    setBusy(true); setSecErr("");
    const r = await setCredentials(secU.trim(), secPw);
    setBusy(false);
    if (r.ok) { setAcc(getAccount()); setMsg("Account secured"); setTimeout(() => setMsg(""), 1400); }
    else setSecErr(r.error || "Couldn't set that username.");
  };
  const doClaim = async () => { setBusy(true); setAuthErr(""); setCodeErr(""); const ok = await claimAccount(enterCode.trim()); setBusy(false); if (ok) { setAcc(getAccount()); const d = await syncDown(); if (d) setName(d.name || ""); afterAuth(); } else setCodeErr("That code didn't work — it may have expired."); };
  const doLink = async () => { setLinkCode(""); const c = await mintLinkCode(); if (c) setLinkCode(c); };
  const saveName = async () => { await setAccountName(name.trim()); setAcc(getAccount()); setMsg("Saved"); setTimeout(() => setMsg(""), 1200); };
  const signOut = async () => {
    // Scores entered here and not sent yet stay on this phone for this account; say so before the account goes.
    const n = acc ? await undeliveredCount(acc.id).catch(() => -1) : 0;
    if (n < 0 && !(await askConfirm("This phone's storage can't be read right now, so unsent scores can't be checked. Any that exist stay on this phone and are sent only when you sign in here again.", { title: "Sign out anyway?", confirmLabel: "Sign out" }))) return;
    if (n > 0 && !(await askConfirm(`${n} ${n === 1 ? "change" : "changes"} you made on this phone ${n === 1 ? "has" : "have"} not been sent yet. ${n === 1 ? "It stays" : "They stay"} on this phone and will be sent only when you sign in here again.`, { title: "Sign out with unsent changes?", confirmLabel: "Sign out" }))) return;
    clearAccount(); setAcc(null); setLinkCode(""); setU(""); setPw(""); setDispName(""); setMigCands([]); setMigSel({}); setSection(""); };
  // Seed save goes through the shared validated+synced path — strict validation (empty/blank/non-finite
  // never becomes 0), honest status (never reports Saved without persistence), supports plus handicaps.
  const saveSeed = async () => {
    setSeedBusy(true); setSeedErr("");
    const res = await saveSeedGuarded(seedInput);   // account-guarded: a late save can't update another account
    setSeedBusy(false);
    if (res.ok) { setEditingSeed(false); setSeedInput(""); if (getAccount() && !res.synced) setSeedErr("Saved on this device — will sync when back online."); }
    else setSeedErr(res.error);
  };
  const saveUnit = (val: "yd" | "m") => setUnit(setDistUnit(val));
  // Estimated index from the shared service — null when too few eligible rounds; never NaN/fabricated.
  const estIndex = (hcp && typeof hcp.index === "number" && isFinite(hcp.index) && (hcp.used ?? hcp.n ?? 0) > 0) ? hcp.index : null;
  // Explicit guest-round migration (Package A / A-05): only offered, never automatic; only the selected
  // rounds move, and a round is counted "added" ONLY after the server confirms it persisted. Anything not
  // confirmed stays a local round and can be retried. "Not now" preserves all local rounds and dismisses.
  const doMigrate = async () => {
    const codes = migCands.filter((r) => migSel[r.code]).map((r) => r.code);
    if (!codes.length) return;
    setBusy(true);
    const { confirmed, pending } = await associateGuestRounds(codes);
    setBusy(false);
    refreshMig();
    const msg = confirmed > 0 ? `Added ${confirmed} round${confirmed === 1 ? "" : "s"} to your account.` : "";
    const warn = pending > 0 ? `${msg ? " " : ""}${pending} couldn't be saved yet — kept on this device to retry.` : "";
    setMigMsg((msg + warn).trim() || "Nothing to add.");
    setTimeout(() => setMigMsg(""), 3500);
  };
  const uHint = uState === "bad" ? "3–20 letters, numbers or _" : uState === "taken" ? "Taken" : uState === "free" ? "Available" : uState === "checking" ? "Checking…" : "";

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head">
        <button className="backbtn" aria-label="Back" onClick={() => (acc && section ? setSection("") : goHome())}><ChevronLeft size={20} /></button>
        <h2>{!acc ? "Sign in" : section === "personal" ? "Personal info" : section === "handicap" ? "Handicap" : section === "prefs" ? "Golf preferences" : section === "appearance" ? "Appearance" : section === "security" ? "Security & devices" : section === "data" ? "Privacy & data" : "Account"}</h2><span />
      </header>

      <div className="panel pf-panel">
        {!acc ? (
          <>
            <div className="pf-hero"><User size={28} /><p>Sign in so your rounds, stats, leagues and Ryder Cups follow you to any device.</p></div>

            <div className="pf-seg">
              <button className={authMode === "in" ? "on" : ""} onClick={() => { setAuthMode("in"); setAuthErr(""); }}>Sign in</button>
              <button className={authMode === "create" ? "on" : ""} onClick={() => { setAuthMode("create"); setAuthErr(""); }}>Create account</button>
            </div>

            <div className="field"><span>Username</span>
              <input className="dash-pw" style={{ margin: 0 }} value={u} autoCapitalize="none" autoCorrect="off" spellCheck={false}
                onChange={(e) => setU(e.target.value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 20))} placeholder="username" />
              {authMode === "create" && uHint && <p className={`pf-uhint ${uState}`}>{uState === "free" ? <Check size={12} /> : null}{uHint}</p>}
            </div>
            <div className="field"><span>Password</span>
              <input className="dash-pw" style={{ margin: 0 }} type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={authMode === "create" ? "at least 6 characters" : "password"}
                onKeyDown={(e) => { if (e.key === "Enter" && authMode === "in") doLogin(); }} />
            </div>
            {authMode === "create" && (
              <div className="field"><span>Display name <em className="opt">shown to friends</em></span>
                <input className="dash-pw" style={{ margin: 0 }} value={dispName} maxLength={40} onChange={(e) => setDispName(e.target.value)} placeholder="e.g. Sam" />
              </div>
            )}

            {authErr && <p className="err" role="alert">{authErr}</p>}
            {authMode === "in"
              ? <button className="primary" disabled={busy || !u.trim() || !pw} onClick={doLogin}>{busy ? "Signing in…" : "Sign in"}</button>
              : <button className="primary" disabled={busy || uState === "taken" || uState === "bad" || !u.trim() || pw.length < 6} onClick={doSignup}>{busy ? "Creating…" : "Create account"}</button>}

            <div className="qr-or"><span>or link a device</span></div>
            {showLink ? (
              <div className="field"><span>Have a link code from another device?</span>
                <div className="pf-coderow">
                  <input className="dash-pw" style={{ margin: 0 }} value={enterCode} onChange={(e) => setEnterCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="6-character code" maxLength={6} />
                  <button className="primary pf-codebtn" disabled={busy || enterCode.length < 4} onClick={doClaim}>Link</button>
                </div>
                {codeErr && <p className="err pf-err-left" role="alert">{codeErr}</p>}
              </div>
            ) : (
              <button className="linkbtn pa-tap" onClick={() => setShowLink(true)}><Link2 size={14} /> Link with a code instead</button>
            )}

            {/* Appearance is a device setting — available to guests without an account (P1 #6). */}
            <div className="field" style={{ marginTop: 18 }}><span>Appearance</span>
              {apprPicker}
              <p className="hint" style={{ margin: "8px 0 0" }}>Saved on this device.</p>
            </div>
          </>
        ) : section === "" ? (
          <>
            {/* Compact account LANDING — identity header + focused destinations (no stacked settings, no
                redundant My Bag/History/Stats; Friends is its own main-menu page). */}
            <div className="acct-hd">
              <div className="acct-av">{(name || acc.username || "G").slice(0, 1).toUpperCase()}</div>
              <div className="acct-id"><div className="acct-nm">{name || "Golfer"}</div><div className="acct-un">{acc.username ? "@" + acc.username : "No username yet"}</div></div>
            </div>
            {!acc.username && <button className="acct-alert" onClick={() => setSection("security")}><Lock size={15} /> Secure your account to sign in anywhere<ChevronRight size={16} /></button>}
            {migCount > 0 && <button className="acct-alert" onClick={() => setSection("data")}><Database size={15} /> {migCount} device round{migCount === 1 ? "" : "s"} to add to your account<ChevronRight size={16} /></button>}
            <div className="acct-list">
              <button className="pf-link" onClick={() => setSection("personal")}><User size={18} /><span>Personal information</span><ChevronRight size={16} /></button>
              <button className="pf-link" onClick={() => setSection("handicap")}><Flag size={18} /><span>Handicap</span><ChevronRight size={16} /></button>
              <button className="pf-link" data-testid="pf-friends" onClick={() => { location.hash = "#/friends"; }}><Users size={18} /><span>Friends</span>{frReq > 0 && <em className="pf-count" data-testid="pf-friend-requests" aria-label={`${frReq} friend request${frReq === 1 ? "" : "s"} waiting`}>{frReq > 9 ? "9+" : frReq}</em>}<ChevronRight size={16} /></button>{/* [INTEL-NAV] moved from the main menu */}
              <button className="pf-link" onClick={() => setSection("prefs")}><SlidersHorizontal size={18} /><span>Golf preferences</span><ChevronRight size={16} /></button>
              <button className="pf-link" onClick={() => setSection("appearance")}><Palette size={18} /><span>Appearance</span><ChevronRight size={16} /></button>
              <button className="pf-link" onClick={() => setSection("security")}><ShieldIcon size={18} /><span>Security &amp; devices</span><ChevronRight size={16} /></button>
              <button className="pf-link" onClick={() => setSection("data")}><Database size={18} /><span>Privacy &amp; data</span>{/* [CLEAN8] no second count: the alert above already says how many device rounds to add */}<ChevronRight size={16} /></button>
            </div>
            <button className="linkbtn pa-tap" style={{ marginTop: 14 }} onClick={signOut}><LogOut size={14} /> Sign out of this device</button>
          </>
        ) : (
          <>
            {!section && peekReturnTo() && (
              <button className="acctreq-btn pf-continue" data-testid="signin-continue" onClick={() => { const t = takeReturnTo(); if (t) location.hash = t; }}>Continue where you left off</button>
            )}
            {section === "personal" && (<>
              <div className="field"><span>Golf display name</span>
                <div className="pf-coderow"><input className="dash-pw" style={{ margin: 0 }} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sam" /><button className="primary pf-codebtn" onClick={saveName}>Save</button></div>
                <p className="hint" style={{ margin: "6px 0 0" }}>Shown on scorecards, leaderboards and events{acc.username ? <> — your login stays <b>@{acc.username}</b></> : ""}. Changing it won’t affect your login, history, handicap or friends.</p>
                {msg && <p className="hint" style={{ margin: "4px 0 0" }}>{msg}</p>}
              </div>
              <div className="field"><span>Username (login)</span><div className="pf-signedin"><ShieldCheck size={16} /> {acc.username ? "@" + acc.username : "No username yet — add one under Security & devices."}</div></div>
            </>)}

            {section === "handicap" && (<>
              <div className="field"><span>Estimated handicap index</span>
                {/* PREMIUM — the index is the figure this screen exists for; it was 14 px text in a greyed field. */}
                <div className="pf-est" data-testid="pf-est">{estIndex != null && hcpReady && hcpStatus !== "unavailable" ? <b>{fmtIndex(estIndex)}</b> : <span>{hcpStatus === "unavailable" ? "Unavailable — retrying" : !hcpReady ? "Calculating…" : "Not enough rounds yet"}</span>}</div>
                <p className="hint" style={{ margin: "6px 0 0" }}>Estimated from your finished rounds that have full par. Plays unofficially — not a certified WHS index.</p>
              </div>
              <div className="field"><span>Starting index <em className="opt">optional</em></span>
                <div className="pf-signedin" style={{ marginBottom: 8 }}>
                  {seed ? <><ShieldCheck size={16} /> Entered <b>{fmtIndex(seed.index)}</b> <em className="opt">golfer-reported{seed.synced === false ? " · not yet synced" : ""}</em></> : <>No starting index set</>}
                </div>
                {editingSeed ? (
                  <div className="pf-coderow">
                    <input className="dash-pw" style={{ margin: 0 }} inputMode="decimal" value={seedInput} onChange={(e) => { setSeedInput(e.target.value.replace(/[^0-9.+\-]/g, "").slice(0, 5)); setSeedErr(""); }} placeholder="e.g. 12.4" autoFocus />
                    <button className="primary pf-codebtn" disabled={seedBusy} onClick={saveSeed}>Save</button>
                    <button className="pf-codebtn" onClick={() => { setEditingSeed(false); setSeedErr(""); }}>Cancel</button>
                  </div>
                ) : confirmRemoveSeed ? (
                  <div className="pf-coderow">
                    <span className="hint" style={{ flex: 1, margin: 0 }}>Remove your starting index?</span>
                    <button className="primary pf-codebtn" disabled={seedBusy} onClick={doRemoveSeed}>Remove</button>
                    <button className="pf-codebtn" onClick={() => setConfirmRemoveSeed(false)}>Keep</button>
                  </div>
                ) : (
                  <div className="pf-coderow">
                    <button className="primary pf-codebtn" onClick={() => { setSeedInput(seed ? String(seed.index) : ""); setSeedErr(""); setEditingSeed(true); }}>{seed ? "Update index" : "Enter your index"}</button>
                    {seed && <button className="pf-codebtn" onClick={() => { setSeedErr(""); setConfirmRemoveSeed(true); }}>Remove</button>}
                  </div>
                )}
                <p className="hint" style={{ margin: "6px 0 0" }}>Seeds net scoring until you’ve logged enough rounds. Supports plus handicaps (e.g. +2.1).</p>
                {seedErr && <p className="hint pf-seed-err" role="alert" style={{ margin: "4px 0 0" }}>{seedErr}</p>}
              </div>
            </>)}

            {section === "prefs" && (
              <div className="field"><span>Distance units</span>
                <div className="pf-seg"><button className={unit === "yd" ? "on" : ""} onClick={() => saveUnit("yd")}>Yards</button><button className={unit === "m" ? "on" : ""} onClick={() => saveUnit("m")}>Meters</button></div>
                <p className="hint" style={{ margin: "6px 0 0" }}>Used for your My Bag club distances.</p>
              </div>
            )}

            {section === "appearance" && (
              <div className="field"><span>Appearance</span>
                {apprPicker}
                <p className="hint" style={{ margin: "8px 0 0" }}>Low power changes appearance only — never GPS or scoring.</p>
              </div>
            )}

            {section === "security" && (<>
              {acc.username
                ? <div className="field"><span>Sign-in</span><div className="pf-signedin"><ShieldCheck size={16} /> Signed in as <b>@{acc.username}</b></div></div>
                : <div className="field"><span>Secure your account</span>
                    <p className="hint" style={{ margin: "0 0 8px" }}>Add a username and password so you can sign in on any device.</p>
                    <input className="dash-pw" style={{ margin: "0 0 8px" }} value={secU} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setSecU(e.target.value.replace(/[^A-Za-z0-9_]/g, "").slice(0, 20))} placeholder="username" />
                    <input className="dash-pw" style={{ margin: "0 0 8px" }} type="password" value={secPw} onChange={(e) => setSecPw(e.target.value)} placeholder="password (6+ characters)" />
                    {secErr && <p className="err" style={{ margin: "0 0 8px" }}>{secErr}</p>}
                    <button className="primary" disabled={busy || !secU.trim() || secPw.length < 6} onClick={doSecure}>{busy ? "Saving…" : "Save username & password"}</button>
                  </div>}
              <div className="field"><span>Add this account to another device</span>
                {linkCode ? <div className="pf-linkcode"><b>{linkCode}</b><span>Enter this on your other device under Sign in → link. Expires in 10 minutes.</span></div>
                  : <button className="addp" onClick={doLink}><Link2 size={15} /> Get a link code</button>}
                {acc.username && <p className="hint" style={{ margin: "6px 0 0" }}>Or just sign in there with <b>@{acc.username}</b> and your password.</p>}
              </div>
              <button className="linkbtn pa-tap" style={{ marginTop: 8 }} onClick={signOut}><LogOut size={14} /> Sign out of this device</button>
            </>)}

            {section === "data" && (<>
              {migCount > 0
                ? <div className="field"><span>Device rounds</span>
                    <p className="hint" style={{ margin: "0 0 8px" }}>Rounds played on this device before signing in — choose which to add to your account.</p>
                    <ul className="pf-mig-list">{migCands.map((r) => (<li key={r.code}><label className="pf-mig-row"><input type="checkbox" checked={!!migSel[r.code]} onChange={(e) => setMigSel((s) => ({ ...s, [r.code]: e.target.checked }))} /><span className="pf-mig-name">{r.courseName || r.name || "Round"}</span><span className="pf-mig-date">{fmtPlayedDate(r, "short")}</span></label></li>))}</ul>
                    <div className="pf-mig-acts"><button className="primary" disabled={busy || selCount === 0} onClick={doMigrate}>Add {selCount} selected</button><button className="linkbtn pa-tap" onClick={() => { setMigCands([]); setMigSel({}); }}>Not now</button></div>
                    {migMsg && <p className="hint" style={{ margin: "6px 0 0" }}>{migMsg}</p>}
                  </div>
                : <div className="field"><span>Device rounds</span><div className="pf-signedin"><Check size={16} /> No unassociated device rounds.</div></div>}
              <AccountData />{/* GAP-4g */}
              <div className="field"><span>Privacy</span>
                <p className="hint" style={{ margin: "0 0 8px" }}>Your rounds and data stay private to your account.</p>
                {/* PREMIUM — was a 17 px word inside a sentence ("lives on the Friends page"); now the row itself. */}
                <button className="pf-link" data-testid="pf-privacy-friends" onClick={() => { location.hash = "#/friends"; }}><Users size={18} /><span>Friend code and what friends see</span><ChevronRight size={16} /></button>
              </div>
            </>)}
          </>
        )}
      </div>

      {/* Account is for managing the account — navigation to My Bag / History / Stats lives in the main menu,
          not here (those links were redundant). */}
      {/* [CLEAN8] version info only here (Settings › About), on the landing — not on every subpage, not in the drawer */}
      {(!acc || section === "") && <div className="pf-build pf-about" aria-label="About GS2">GS2 · Green Side Strokes {APP_VERSION} · build {buildId()}</div>}
    </div></div>
  );
}
