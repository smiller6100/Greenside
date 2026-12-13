// Optional cross-device profile. Account = { id, secret, name } kept in localStorage; the id+secret
// authenticate every call. Rounds sync both ways. Entry stays account-free — nothing here runs unless
// the golfer chooses to create or link an account.

import { mergeRecords, revisionOf, authorityTier, recordId, isolateForAccount, guestRoundsOnly, unassociatedGuestCasual } from "./history";

export type Account = { id: string; secret: string; name: string; username?: string };

// A-02 — session GENERATION guard. A monotonic counter bumped on EVERY login or logout (even relogin to
// the same account). An async sync captures the generation at start and discards its result if it changed
// mid-flight — stronger than an account-id check, which can't tell a relogin apart.
function sessionGen(): number { try { return parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0; } catch { return 0; } }
function bumpSessionGen() { try { localStorage.setItem("gs:sessionGen", String(sessionGen() + 1)); } catch { /* */ } }

export function getAccount(): Account | null {
  try { const a = JSON.parse(localStorage.getItem("gs:account") || "null"); return a && a.id && a.secret ? a : null; } catch { return null; }
}
export function setAccount(a: Account) { try { localStorage.setItem("gs:account", JSON.stringify(a)); bumpSessionGen(); } catch { /* */ } }
// A-02 — logout isolation WITHOUT data loss. The signed-out device must show no previous-account history,
// but account-owned rounds that may not yet be durably synced must NOT be silently discarded. So on logout
// we STASH this account's owned rounds into a per-account quarantine (gs:acctstash:<id>) — hidden while
// signed out, restored and re-merged when the same account signs back in — and keep only untagged guest
// play in the visible list. The handicap seed is likewise stashed per account, not just deleted.
function stashKey(id: string) { return "gs:acctstash:" + id; }
function seedStashKey(id: string) { return "gs:seedstash:" + id; }
export function clearAccount() {
  const a = getAccount();
  try {
    const all = loadLocalRounds();
    if (a) {
      const owned = all.filter((r) => r && r.acct === a.id);
      if (owned.length) {
        let prior: any[] = [];
        try { prior = JSON.parse(localStorage.getItem(stashKey(a.id)) || "[]"); } catch { prior = []; }
        // Merge by identity so re-stashing on repeated logouts never duplicates or loses a correction.
        localStorage.setItem(stashKey(a.id), JSON.stringify(mergeRecords(prior, owned, 400)));
      }
      try { const seed = localStorage.getItem("gs:hcpSeed"); if (seed) localStorage.setItem(seedStashKey(a.id), seed); } catch { /* */ }
    }
    saveLocalRounds(guestRoundsOnly(all));                    // visible list = untagged guest play only
  } catch { /* */ }
  try { localStorage.removeItem("gs:hcpSeed"); } catch { /* */ } // the seed is account data — don't leak it
  try { localStorage.removeItem("gs:account"); } catch { /* */ }
  bumpSessionGen();
}

// Package A — the entered handicap SEED (the golfer's current GHIN/index as a starting reference), kept
// DISTINCT from the evolving GSS estimate. Stored locally and synced to the account so it follows devices.
export type HcpSeed = { index: number; enteredAt: number; source: string; synced?: boolean };
export function getHcpSeed(): HcpSeed | null {
  try { return JSON.parse(localStorage.getItem("gs:hcpSeed") || "null"); } catch { return null; }
}
// A-07 — STRICT numeric validation (null/empty/non-finite is rejected, never coerced to 0) and HONEST sync
// status: the returned seed is flagged synced:true only after the server confirms persistence. Stored
// locally first (so the entry isn't lost offline) with synced:false, upgraded to synced:true on ack.
export async function setHcpSeed(index: number): Promise<HcpSeed | null> {
  if (index == null || typeof index !== "number" || !isFinite(index) || index < -10 || index > 54) return null;
  const seed: HcpSeed = { index: Math.round(index * 10) / 10, enteredAt: Date.now(), source: "entered", synced: false };
  try { localStorage.setItem("gs:hcpSeed", JSON.stringify(seed)); } catch { /* */ }
  if (getAccount()) {
    try {
      const r = await fetch("/api/account/hcp", { method: "PUT", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ index: seed.index }) });
      if (r.ok) { let ok = true; try { const d = await r.json(); ok = d && d.ok !== false; } catch { /* body optional */ } if (ok) { seed.synced = true; try { localStorage.setItem("gs:hcpSeed", JSON.stringify(seed)); } catch { /* */ } } }
    } catch { /* stays synced:false — a later syncDown or re-entry reconciles */ }
  }
  return seed;
}
// Count of untagged guest CASUAL rounds this device could associate with the current account (for the
// explicit migration prompt). 0 when signed out.
export function unassociatedGuestCount(): number {
  return getAccount() ? unassociatedGuestCasual(loadLocalRounds()).length : 0;
}
// A-05 — the untagged guest casual rounds this device could migrate, returned for an explicit SELECTION UI
// (so a shared device never assigns one golfer's guest rounds to another's account wholesale).
export function migrationCandidates(): any[] {
  return getAccount() ? unassociatedGuestCasual(loadLocalRounds()) : [];
}
// A-05 — pending migration state: rounds whose association was begun but not yet durably confirmed by the
// server. Recoverable across interruption/switch/logout so the golfer can safely retry.
function pendKey(id: string) { return "gs:migpend:" + id; }
function loadPending(id: string): string[] { try { return JSON.parse(localStorage.getItem(pendKey(id)) || "[]"); } catch { return []; } }
function savePending(id: string, codes: string[]) { try { localStorage.setItem(pendKey(id), JSON.stringify(Array.from(new Set(codes)))); } catch { /* */ } }
export function pendingMigrationCount(): number { const a = getAccount(); return a ? loadPending(a.id).length : 0; }

// Explicit, confirmed guest-round migration. DURABLE: a round is tagged with the account ONLY after the
// server confirms it persisted; until then it stays a guest round locally and sits in a recoverable pending
// list for safe retry. `codes` selects which candidates to migrate (omit = all candidates). Never called
// automatically. Returns { confirmed, pending } so the UI can report an accurate result, not an optimistic one.
export async function associateGuestRounds(codes?: string[]): Promise<{ confirmed: number; pending: number }> {
  const a = getAccount(); if (!a) return { confirmed: 0, pending: 0 };
  const cands = unassociatedGuestCasual(loadLocalRounds());
  const want = codes && codes.length ? new Set(codes) : new Set(cands.map((r) => r.code));
  // Include any previously-pending rounds so an interrupted run resumes.
  const prevPending = new Set(loadPending(a.id));
  const targets = cands.filter((r) => want.has(r.code) || prevPending.has(r.code));
  if (!targets.length) { savePending(a.id, []); return { confirmed: 0, pending: 0 }; }
  savePending(a.id, targets.map((r) => r.code));                                   // record intent first (recoverable)
  let confirmed = 0;
  const stillPending: string[] = [];
  for (const r of targets) {
    const ok = await pushRoundConfirmed({ ...r, acct: a.id });                      // await durable persistence
    if (ok) {
      // Re-read each iteration — another tab/sync may have changed the list — and tag ONLY on confirmation.
      const cur = loadLocalRounds();
      saveLocalRounds(cur.map((x) => (x && x.code === r.code ? { ...x, acct: a.id } : x)));
      confirmed++;
    } else {
      stillPending.push(r.code);                                                   // preserve local; retry later
    }
  }
  savePending(a.id, stillPending);
  return { confirmed, pending: stillPending.length };
}
export function authHeaders(): Record<string, string> {
  const a = getAccount(); return a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {};
}

function loadLocalRounds(): any[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }
function saveLocalRounds(rs: any[]) { try { localStorage.setItem("gs:rounds", JSON.stringify(rs)); } catch { /* */ } }

// A-02/A-04 — deleted-round tombstones, scoped PER ACCOUNT and keyed by canonical recordId (not a bare
// code). A tombstone for account A can never suppress a round under account B, and the guest bucket is
// separate again. Legacy global `gs:deleted` (bare codes) is still honoured on read as a fallback so an
// older delete isn't forgotten, but new tombstones are written to the scoped, identity-keyed store.
function tombKey(): string { const a = getAccount(); return a ? "gs:deleted:" + a.id : "gs:deleted:guest"; }
function loadTombstones(): string[] {
  let scoped: string[] = []; let legacy: string[] = [];
  try { scoped = JSON.parse(localStorage.getItem(tombKey()) || "[]"); } catch { /* */ }
  try { legacy = JSON.parse(localStorage.getItem("gs:deleted") || "[]"); } catch { /* */ }
  return Array.from(new Set([...(scoped || []), ...(legacy || [])]));
}
function addTombstone(idOrCode: string) {
  try { const k = tombKey(); const t = JSON.parse(localStorage.getItem(k) || "[]"); if (!t.includes(idOrCode)) { t.push(idOrCode); localStorage.setItem(k, JSON.stringify(t.slice(-400))); } } catch { /* */ }
}
// A tombstone matches a record by its canonical recordId OR its bare code (covers legacy code-only entries).
function isTombstoned(r: any, tomb: string[]): boolean {
  const set = new Set(tomb);
  return set.has(recordId(r)) || (r && r.code != null && set.has(String(r.code)));
}
export function deleteRound(code: string) {
  const all = loadLocalRounds();
  const target = all.find((r) => r && r.code === code);
  addTombstone(target ? recordId(target) : code);
  if (target) addTombstone(String(code));  // also tombstone the bare code for cross-store safety
  saveLocalRounds(all.filter((r) => r && r.code !== code));
  if (getAccount()) fetch("/api/account/round", { method: "DELETE", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => {});
}

// Package A — revision-safe, identity-keyed merge (recordId + authoritative revision; an older snapshot
// never overwrites a newer corrected record). Replaces the old code-only/savedAt merge; backward
// compatible (legacy casual snapshots resolve to a stable casual recordId).
export function mergeRounds(local: any[], cloud: any[]): any[] {
  return mergeRecords(local || [], cloud || [], 2000);   // A-08 — generous retention; never truncate a real history
}
// Legacy by-code merge kept for any caller that still needs it (unused by sync now).
export function mergeRoundsByCode(local: any[], cloud: any[]): any[] {
  const map: Record<string, any> = {};
  for (const r of [...(cloud || []), ...(local || [])]) {
    if (!r || !r.code) continue;
    const cur = map[r.code];
    const newer = !cur || (r.savedAt || 0) > (cur.savedAt || 0) || ((r.savedAt || 0) === (cur.savedAt || 0) && (r.endedAt || 0) >= (cur.endedAt || 0));
    if (newer) map[r.code] = r;
  }
  return Object.values(map).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).slice(0, 60);
}

export function pushRound(snap: any) {
  if (!getAccount() || !snap || !snap.code) return;
  fetch("/api/account/round", { method: "PUT", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(snap) }).catch(() => {});
}
// A-05/A-07 — push and AWAIT durable confirmation. Returns true only when the server acknowledges the write
// (HTTP ok and, when present, a truthy {ok}). Callers that must not claim success until data is persisted
// use this instead of the fire-and-forget pushRound.
export async function pushRoundConfirmed(snap: any): Promise<boolean> {
  if (!getAccount() || !snap || !snap.code) return false;
  try {
    const r = await fetch("/api/account/round", { method: "PUT", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(snap) });
    if (!r.ok) return false;
    try { const d = await r.json(); return d && d.ok !== false; } catch { return true; } // ok status, body optional
  } catch { return false; }
}

// Ryder Cup membership. Mirrors the device's gs:cups list to the account so cups follow the login
// across devices. Each entry: { code, name, ts }.
function loadLocalCups(): any[] { try { return JSON.parse(localStorage.getItem("gs:cups") || "[]"); } catch { return []; } }
function saveLocalCups(cs: any[]) { try { localStorage.setItem("gs:cups", JSON.stringify(cs.slice(0, 60))); } catch { /* */ } }

export function addAccountCup(code: string, name: string) {
  if (!getAccount() || !code) return;
  fetch("/api/account/cup", { method: "PUT", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ code, name }) }).catch(() => {});
}
export function removeAccountCup(code: string) {
  if (!getAccount() || !code) return;
  fetch("/api/account/cup", { method: "DELETE", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => {});
}

// Merge cloud cups into the local list (newest ts per code wins), write back, and push up any the
// cloud is missing. Returns the merged list so callers can refresh their view.
function mergeCups(local: any[], cloud: any[]): any[] {
  const map: Record<string, any> = {};
  for (const c of [...(cloud || []), ...(local || [])]) {
    if (!c || !c.code) continue;
    const cur = map[c.code];
    if (!cur || (c.ts || 0) >= (cur.ts || 0)) map[c.code] = { code: String(c.code), name: c.name || cur?.name || "Ryder Cup", ts: c.ts || cur?.ts || Date.now() };
  }
  return Object.values(map).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60);
}

// Pull the cloud profile and merge for display. Package A rules: (1) ISOLATE — drop any local round owned
// by a different account before merging, so a previous account's history never leaks under this one;
// (2) NO AUTO-ASSOCIATION — push up only rounds already associated with THIS account; untagged guest rounds
// are never auto-uploaded (that is an explicit, confirmed choice via associateGuestRounds);
// (3) STALE-RESPONSE GUARD — if the account changed while the request was in flight, discard the response.
export async function syncDown(): Promise<{ name: string; friends: any[] } | null> {
  const a = getAccount(); if (!a) return null;
  const myId = a.id;
  const gen = sessionGen();                                                     // A-02 capture generation
  // A-02 — restore any rounds/seed stashed on a prior logout of THIS account BEFORE merging, so nothing
  // unsynced is lost and nothing from another account leaks in (the stash is per-account).
  try {
    const stash = JSON.parse(localStorage.getItem(stashKey(myId)) || "[]");
    if (stash && stash.length) {
      saveLocalRounds(mergeRecords(loadLocalRounds(), stash.map((x: any) => ({ ...x, acct: myId })), 2000));
      localStorage.removeItem(stashKey(myId));
    }
    if (!localStorage.getItem("gs:hcpSeed")) { const ss = localStorage.getItem(seedStashKey(myId)); if (ss) localStorage.setItem("gs:hcpSeed", ss); }
    localStorage.removeItem(seedStashKey(myId));
  } catch { /* */ }
  try {
    const r = await fetch("/api/account/me", { headers: authHeaders() });
    if (!r.ok) return null;
    const d = await r.json();
    // A-02 — discard if the session changed mid-flight (switch OR relogin), not just a different id.
    if (sessionGen() !== gen || getAccount()?.id !== myId) return null;
    const tomb = loadTombstones();
    const localIso = isolateForAccount(loadLocalRounds(), myId);               // drop other-account rounds
    const cloud = (d.rounds || []).map((x: any) => ({ ...x, acct: myId }));    // cloud rounds belong to this account
    // A-08 — retain generously (2000) so a long history is never silently truncated by the merge cap.
    const merged = mergeRecords(localIso, cloud, 2000).filter((rr: any) => !isTombstoned(rr, tomb));
    saveLocalRounds(merged);
    // A-04 — compare by canonical recordId (not bare code) and respect authority: push this account's round
    // only when the cloud lacks it or ours is a strictly higher authority/revision.
    const cloudById: Record<string, any> = Object.fromEntries((d.rounds || []).map((x: any) => [recordId({ ...x, acct: myId }), x]));
    const cloudCodes = new Set((d.rounds || []).map((x: any) => String(x.code)));
    for (const rr of merged) {
      if (rr.acct !== myId) continue;
      const c = cloudById[recordId(rr)];
      const higher = !c || authorityTier(rr) > authorityTier({ ...c, acct: myId }) ||
        (authorityTier(rr) === authorityTier({ ...c, acct: myId }) && revisionOf(rr) > revisionOf(c));
      if (higher) pushRound(rr);
    }
    // Re-send deletes for any tombstoned round the cloud still has (code-addressed, as the API expects).
    for (const t of tomb) { const code = String(t).split(":").pop() || t; if (cloudCodes.has(String(code)) || cloudCodes.has(t)) fetch("/api/account/round", { method: "DELETE", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ code: cloudCodes.has(t) ? t : code }) }).catch(() => {}); }
    // A-02 — cups: pull the cloud list and merge for display; DO NOT auto-associate this device's local cups
    // with the account (membership is joined explicitly via addAccountCup, mirroring the no-auto rule for rounds).
    const mergedCups = mergeCups(loadLocalCups(), d.cups || []);
    saveLocalCups(mergedCups);
    // Sync the account's handicap seed to this device (account data; server value is authoritative + synced).
    try { if (d.hcpSeed) localStorage.setItem("gs:hcpSeed", JSON.stringify({ ...d.hcpSeed, synced: true })); else if (!getHcpSeed()?.synced) localStorage.removeItem("gs:hcpSeed"); } catch { /* */ }
    if (d.name && d.name !== a.name) setAccount({ ...a, name: d.name });
    return { name: d.name || a.name, friends: d.friends || [] };
  } catch { return null; }
}

export async function createAccount(name: string): Promise<Account | null> {
  try {
    const r = await fetch("/api/account/create", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
    const d = await r.json();
    if (!d.ok) return null;
    const acc = { id: d.accountId, secret: d.secret, name: d.name || name };
    setAccount(acc);
    // No auto-association: device guest rounds are associated only on explicit confirmation
    // (associateGuestRounds). Possession alone is not association.
    return acc;
  } catch { return null; }
}

// ---- Username + password ----
export async function usernameAvailable(u: string): Promise<{ valid: boolean; available: boolean }> {
  try { const r = await fetch("/api/account/username-available?u=" + encodeURIComponent(u)); return await r.json(); } catch { return { valid: false, available: false }; }
}

// Create a brand-new account from a unique username + password.
export async function signup(username: string, password: string, name: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch("/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password, name }) });
    const d = await r.json();
    if (!d.ok) return { ok: false, error: d.error || "Couldn't create that account." };
    setAccount({ id: d.accountId, secret: d.secret, name: d.name || name || "", username: d.username });
    // No auto-association on signup — device guest rounds migrate only on explicit confirmation.
    return { ok: true };
  } catch { return { ok: false, error: "Couldn't reach the server." }; }
}

// Sign in on any device with username + password; pulls the account's data down.
export async function login(username: string, password: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch("/api/account/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
    const d = await r.json();
    if (!d.ok) return { ok: false, error: d.error || "Wrong username or password." };
    setAccount({ id: d.accountId, secret: d.secret, name: "", username: d.username });
    await syncDown();
    return { ok: true };
  } catch { return { ok: false, error: "Couldn't reach the server." }; }
}

// Attach a username + password to the current (passwordless) account so it can sign in elsewhere.
export async function setCredentials(username: string, password: string): Promise<{ ok: boolean; error?: string }> {
  const a = getAccount(); if (!a) return { ok: false, error: "Not signed in." };
  try {
    const r = await fetch("/api/account/set-credentials", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
    const d = await r.json();
    if (!d.ok) return { ok: false, error: d.error || "Couldn't set that username." };
    setAccount({ ...a, username: d.username });
    return { ok: true };
  } catch { return { ok: false, error: "Couldn't reach the server." }; }
}

export async function claimAccount(code: string): Promise<boolean> {
  try {
    const r = await fetch("/api/account/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
    const d = await r.json();
    if (!d.ok || !d.accountId) return false;
    setAccount({ id: d.accountId, secret: d.secret, name: "" });
    await syncDown();
    return true;
  } catch { return false; }
}

export async function mintLinkCode(): Promise<string | null> {
  try { const r = await fetch("/api/account/link", { method: "POST", headers: authHeaders() }); const d = await r.json(); return d.ok ? d.code : null; } catch { return null; }
}

// Generate one-time recovery codes for this account (shown once; only hashes are stored server-side).
export async function generateRecoveryCodes(): Promise<{ ok: boolean; codes?: string[]; error?: string }> {
  try { const r = await fetch("/api/account/recovery/generate", { method: "POST", headers: authHeaders() }); return await r.json(); }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}

// Global sign-out: rotate the account secret so every OTHER device is signed out. This device keeps
// working because we store the freshly issued secret locally.
export async function rotateSecret(): Promise<{ ok: boolean; error?: string }> {
  const a = getAccount(); if (!a) return { ok: false, error: "Not signed in." };
  try {
    const r = await fetch("/api/account/rotate-secret", { method: "POST", headers: authHeaders() });
    const d = await r.json();
    if (!d.ok || !d.secret) return { ok: false, error: d.error || "Couldn't sign out other devices." };
    setAccount({ ...a, secret: d.secret });
    return { ok: true };
  } catch { return { ok: false, error: "Couldn't reach the server." }; }
}

export async function setAccountName(name: string) {
  const a = getAccount(); if (!a) return;
  setAccount({ ...a, name });
  try { await fetch("/api/account/name", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ name }) }); } catch { /* */ }
}

export async function addFriend(id: string, name: string): Promise<any[]> {
  try { const r = await fetch("/api/account/friends", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ add: { id, name } }) }); const d = await r.json(); return d.friends || []; } catch { return []; }
}
export async function removeFriend(id: string): Promise<any[]> {
  try { const r = await fetch("/api/account/friends", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ removeId: id }) }); const d = await r.json(); return d.friends || []; } catch { return []; }
}
export async function friendCard(id: string): Promise<{ name: string; rounds: any[] } | null> {
  try { const r = await fetch(`/api/account/card/${encodeURIComponent(id)}`, { headers: authHeaders() }); if (!r.ok) return null; const d = await r.json(); return d.ok ? { name: d.name, rounds: d.rounds || [] } : null; } catch { return null; }
}
