// Optional cross-device profile. Account = { id, secret, name } kept in localStorage; the id+secret
// authenticate every call. Rounds sync both ways. Entry stays account-free — nothing here runs unless
// the golfer chooses to create or link an account.

import { learnArchived } from "./archive";
import { mergeRecords, revisionOf, authorityTier, recordId, isolateForAccount, guestRoundsOnly, unassociatedGuestCasual, isFinalized } from "./history";
import { applyRemoteCourses, setCoursePusher } from "./courses";
import { applyRemoteBag, setBagPusher, notifyBagChange } from "./bag";
import { forgetShots, setShotAuth, shotsChanged, syncShots } from "./shotStore"; // P16-B1
import { clearStaffGrants } from "./compContext"; // CTX9

// B3/B5 — cross-device golfer preferences (favorite/recent courses, default formats, handicap mode, recent
// partners, My Bag). Reuses the account auth + UserProfile store; a convenience blob the golfer owns.
export function pushPrefs(prefs: { courses?: any[]; formats?: any; hcpMode?: string; recentPlayers?: any[]; bag?: any[] }): void {
  const ctx = opCtx(); if (!ctx) return;
  fetch("/api/account/prefs", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify(prefs) }).catch(() => {});
}
// Courses + bag are pushed via the shared prefs endpoint; register the pushers so those files stay
// account-free and there is ONE preference-sync path (no parallel system).
setCoursePusher((courses) => pushPrefs({ courses }));
setBagPusher((bag) => pushPrefs({ bag }));

export type Account = { id: string; secret: string; name: string; username?: string };

// A-02 — session GENERATION guard. A monotonic counter bumped on EVERY login or logout (even relogin to
// the same account). An async sync captures the generation at start and discards its result if it changed
// mid-flight — stronger than an account-id check, which can't tell a relogin apart.
function sessionGen(): number { try { return parseInt(localStorage.getItem("gs:sessionGen") || "0", 10) || 0; } catch { return 0; } }
function bumpSessionGen() { try { localStorage.setItem("gs:sessionGen", String(sessionGen() + 1)); } catch { /* */ } }

export function getAccount(): Account | null {
  try { const a = JSON.parse(localStorage.getItem("gs:account") || "null"); return a && a.id && a.secret ? a : null; } catch { return null; }
}
// setAccount marks a session BOUNDARY (login/switch) and bumps the generation. A plain profile-field update
// that is NOT a session change (e.g. a synced display-name) uses writeAccount, which does not bump.
// P12R3 — erase every test-course pass on this device (kept here, not imported: sandboxPass imports this module), and
// stop Home offering to resume a test round to whoever uses the device next.
function sbxWipe() {
  try {
    const codes = new Set<string>();
    for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key && key.startsWith("gs:sbx:")) { codes.add(key.slice(key.lastIndexOf(":") + 1).toUpperCase()); localStorage.removeItem(key); } }
    const last = (localStorage.getItem("gs:lastRound") || "").toUpperCase();
    if (last && codes.has(last)) { localStorage.removeItem("gs:lastRound"); localStorage.removeItem("gs:lastRoundName"); }
    // ...and the cached copy of each test round's state (it is rebuilt from the server when a tester opens the round again)
    if (codes.size) for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key && key.startsWith("gs:rstate:") && codes.has((key.split(":")[2] || "").toUpperCase())) localStorage.removeItem(key); }
  } catch { /* */ }
}
function writeAccount(a: Account) { try { localStorage.setItem("gs:account", JSON.stringify(a)); } catch { /* */ } }
// Note: guest courses are NOT auto-migrated on sign-in (that could fold a shared device's guest favorites
// into whoever signs in). Migration is EXPLICIT — the golfer confirms it (see guestCourseCandidates /
// confirmGuestCourseMigration, surfaced as a one-tap prompt in the course picker).
// CUP3 — "gs-account": an open screen (the Ryder Cup screen) rebinds to the new identity at once.
const notifyAccount = () => { try { window.dispatchEvent(new Event("gs-account")); } catch { /* */ } };
export function setAccount(a: Account) { sbxWipe(); /* P12R3: test-course credentials never cross a sign-in / switch */ writeAccount(a); bumpSessionGen(); notifyBagChange(); /* effective bag is account-scoped */ shotsChanged(); notifyAccount(); }
// A-02 — logout isolation WITHOUT data loss. The signed-out device must show no previous-account history,
// but account-owned rounds that may not yet be durably synced must NOT be silently discarded. So on logout
// we STASH this account's owned rounds into a per-account quarantine (gs:acctstash:<id>) — hidden while
// signed out, restored and re-merged when the same account signs back in — and keep only untagged guest
// play in the visible list. The handicap seed is likewise stashed per account, not just deleted.
function stashKey(id: string) { return "gs:acctstash:" + id; }
function seedStashKey(id: string) { return "gs:seedstash:" + id; }
// Durable per-account SEED-DELETION tombstone. Mirrors the round tombstone: an explicit seed removal that
// the server has not yet confirmed is recorded here (with the `basis` = enteredAt of the seed we deleted),
// so a failed/offline delete (1) never lets the server value resurrect on the next syncDown and (2) is
// re-sent until the server clears it. A server seed NEWER than `basis` (re-entered on another device after
// our delete) reconciles the tombstone away, so a legitimate re-entry still wins.
function seedTombKey(id: string) { return "gs:seedtomb:" + id; }
// Per-account MUTATION GENERATION — a monotonic local counter bumped on EVERY local seed mutation (save or
// remove). Used instead of a wall clock for snapshot-freshness decisions: it is immune to same-millisecond
// collisions and backwards clock changes. A snapshot is stale for an intent iff the intent's gen is greater
// than the generation captured before the snapshot was requested.
function seedGenKey(id: string) { return "gs:seedmutgen:" + id; }
function seedMutGen(id: string): number { try { const n = parseInt(localStorage.getItem(seedGenKey(id)) || "0", 10); return Number.isFinite(n) ? n : 0; } catch { return 0; } }
function bumpSeedMutGen(id: string): number { const n = seedMutGen(id) + 1; try { localStorage.setItem(seedGenKey(id), String(n)); } catch { /* */ } return n; }
type SeedTomb = { at: number; basis: number; rev: number | null; op: string; gen: number };
function loadSeedTomb(id: string): SeedTomb | null { try { return JSON.parse(localStorage.getItem(seedTombKey(id)) || "null"); } catch { return null; } }
function genOp(): string { try { const c: any = (globalThis as any).crypto; if (c && c.randomUUID) return c.randomUUID(); } catch { /* */ } return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2); }
// Persist the deletion intent and CONFIRM it landed (read it back). Returns false if storage failed, so the
// caller can refuse to clear local data on an unpersisted intent. `gen` is the mutation generation of this
// deletion (set by the caller after bumping), used for snapshot-freshness decisions in syncDown.
function setSeedTomb(id: string, basis: number, rev: number | null, op: string, gen: number): boolean {
  try {
    localStorage.setItem(seedTombKey(id), JSON.stringify({ at: Date.now(), basis: basis || 0, rev: (typeof rev === "number" ? rev : null), op, gen }));
    const back = loadSeedTomb(id);
    return !!back && back.op === op;
  } catch { return false; }
}
function clearSeedTomb(id: string) { try { localStorage.removeItem(seedTombKey(id)); } catch { /* */ } }
// Clear the tombstone ONLY if it still names the SAME operation we acted on (unique op id) — so a stale/
// delayed acknowledgment can't clear a newer pending deletion intent recorded since. Revision equality alone
// isn't unique (a reused value could collide), and a null rev must never wildcard-match another intent.
function clearSeedTombIfOp(id: string, op: string) { const t = loadSeedTomb(id); if (t && t.op === op) clearSeedTomb(id); }
export function clearAccount() {
  const a = getAccount();
  try {
    const all = loadLocalRounds();
    if (a) {
      const owned = all.filter((r) => r && r.acct === a.id);
      if (owned.length) {
        let prior: any[] = [];
        try { prior = JSON.parse(localStorage.getItem(stashKey(a.id)) || "[]"); } catch { prior = []; }
        // B-06 — stash ALL owned rounds (cap 2000, matching durable retention) so no unsynced record is
        // dropped. Merge by identity so repeated logouts never duplicate or lose a correction.
        localStorage.setItem(stashKey(a.id), JSON.stringify(mergeRecords(prior, owned, 2000)));
      }
      try { const seed = localStorage.getItem("gs:hcpSeed"); if (seed) localStorage.setItem(seedStashKey(a.id), seed); } catch { /* */ }
      // B-01 — stash this account's cups too; the signed-out device shows only guest cups.
      try {
        const cups = loadLocalCups(); const ownedCups = cups.filter((c) => c && c.acct === a.id);
        if (ownedCups.length) { let pc: any[] = []; try { pc = JSON.parse(localStorage.getItem(cupStashKey(a.id)) || "[]"); } catch { pc = []; } localStorage.setItem(cupStashKey(a.id), JSON.stringify(mergeCups(pc, ownedCups))); }
        saveLocalCups(guestCupsOnly(cups));
      } catch { /* */ }
    }
    saveLocalRounds(guestRoundsOnly(all));                    // visible list = untagged guest play only
  } catch { /* */ }
  try { localStorage.removeItem("gs:hcpSeed"); } catch { /* */ } // the seed is account data — don't leak it
  if (a) forgetShots(a.id); // P16-B1: tracked shots go with their golfer
  if (a) clearStaffGrants(a.id); // CTX9: club staff grants never outlive the session (Course Management re-issues them)
  sbxWipe(); // P12R3: test-course passes are erased with the session
  try { localStorage.removeItem("gs:golfday"); } catch { /* */ } // P14: what is ahead of them (golfFeed.ts) goes with the account
  try { localStorage.removeItem("gs:platform-role"); } catch { /* */ } // P12R3 (review): the display-only role cache is the account's
  try { localStorage.removeItem("gs:account"); } catch { /* */ }
  bumpSessionGen();
  shotsChanged();
  notifyBagChange(); // sign-out changes the effective bag (account bag -> guest) — refresh mounted hole views
  notifyAccount();   // CUP3
}

// Package A — the entered handicap SEED (the golfer's current GHIN/index as a starting reference), kept
// DISTINCT from the evolving GSS estimate. Stored locally and synced to the account so it follows devices.
export type HcpSeed = { index: number; enteredAt: number; source: string; synced?: boolean; rev?: number };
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
  const ctx = opCtx();
  // Re-entering a seed cancels any pending deletion — drop the tombstone so sync won't suppress the new value.
  // Bump the mutation generation so any in-flight syncDown treats its snapshot as stale for this change.
  if (ctx) { clearSeedTomb(ctx.id); bumpSeedMutGen(ctx.id); }
  if (ctx) {
    try {
      const r = await fetch("/api/account/hcp", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ index: seed.index }) });
      // B-01/B-05 — apply the confirmation ONLY if the session is unchanged, and adopt the SERVER's seed +
      // date (not a locally-invented ack date). An older response can't overwrite a newer pending local seed.
      if (ctxValid(ctx) && r.ok) {
        const d = await r.json().catch(() => null);
        if (d && d.ok !== false) {
          const cur = getHcpSeed();
          const confirmed: HcpSeed = d.hcpSeed ? { ...d.hcpSeed, synced: true } : { ...seed, synced: true };
          if (!cur || cur.synced === false || (cur.enteredAt || 0) <= (confirmed.enteredAt || 0)) {
            try { localStorage.setItem("gs:hcpSeed", JSON.stringify(confirmed)); } catch { /* */ }
            return confirmed;
          }
        }
      }
    } catch { /* stays synced:false — a later syncDown or re-entry reconciles */ }
  }
  return getHcpSeed() || seed;
}

export type RemoveSeedResult = "removed" | "superseded" | "pending" | "failed";
// Explicit, DURABLE starting-index REMOVAL. Records a deletion tombstone (unique op id + the authoritative
// revision) and asks the server to clear the seed via compare-and-delete. Ordering and honesty guarantees:
//  - the intent is persisted (and read back) BEFORE any local data is cleared; if it can't be persisted we do
//    NOT clear local and report "failed" (the seed stays, the caller surfaces an error);
//  - the account/session is re-validated after the async response is parsed and immediately before any local
//    mutation, so a stale 409 can't overwrite a newer local seed or another account's data;
//  - the tombstone is dropped only by the SAME operation (op id), so a stale ack can't clear a newer intent;
//  - an unconfirmed delete returns "pending" — never reported as synchronized; syncDown retries it.
// Guests have no server seed, so their local removal is authoritative with no tombstone.
export async function removeHcpSeed(): Promise<RemoveSeedResult> {
  const ctx = opCtx();
  const cur = getHcpSeed();
  const basis = cur && isFinite(cur.enteredAt as any) ? (cur.enteredAt as number) : Date.now();
  const rev = cur && typeof cur.rev === "number" ? cur.rev : null;   // the authoritative revision we intend to delete
  if (!ctx) { try { localStorage.removeItem("gs:hcpSeed"); const a = getAccount(); if (a) localStorage.removeItem(seedStashKey(a.id)); } catch { /* */ } return "removed"; }
  const op = genOp();
  const gen = bumpSeedMutGen(ctx.id);   // this deletion's mutation generation (immune to clock issues)
  // Persist the deletion INTENT first and confirm it landed; if it didn't, keep local data and fail honestly.
  if (!setSeedTomb(ctx.id, basis, rev, op, gen)) return "failed";
  try { localStorage.removeItem("gs:hcpSeed"); localStorage.removeItem(seedStashKey(ctx.id)); } catch { /* */ }
  try {
    const q = rev != null ? ("?rev=" + rev) : "";   // compare-and-delete: server deletes only this revision
    const r = await fetch("/api/account/hcp" + q, { method: "DELETE", headers: headersFor(ctx) });
    if (!ctxValid(ctx)) return "pending";            // account switched mid-flight; leave the tombstone for its sync
    if (r.ok) { clearSeedTombIfOp(ctx.id, op); return "removed"; }    // confirmed delete of the intended revision
    if (r.status === 409) {
      // A NEWER seed replaced the one we deleted (set on another device). Adopt it and drop THIS operation's
      // tombstone — the delayed deletion must NOT wipe the newer value. This is NOT a confirmed removal: a
      // handicap remains, so it reports "superseded", never "removed".
      const body: any = await r.json().catch(() => null);
      if (!ctxValid(ctx)) return "pending";          // re-validate AFTER parsing, BEFORE mutating local state
      if (loadSeedTomb(ctx.id)?.op !== op) return "pending";   // a newer deletion intent superseded ours — don't touch it
      if (!body || !body.hcpSeed) return "pending";  // unparseable/empty conflict body -> keep the tombstone, retry later
      try { localStorage.setItem("gs:hcpSeed", JSON.stringify({ ...body.hcpSeed, synced: true })); }
      catch { return "pending"; }                    // failed reconciliation write -> keep the tombstone, don't clear intent
      clearSeedTombIfOp(ctx.id, op);
      return "superseded";                           // a newer seed stands; the removal did NOT take effect
    }
    return "pending";                                // transient failure: keep the tombstone; syncDown retries
  } catch { return "pending"; }                      // offline: tombstone persists and reconciles on next sync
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
  const ctx = opCtx(); if (!ctx) return { confirmed: 0, pending: 0 };            // B-01 capture immutable context
  const a = { id: ctx.id };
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
    // B-01 — before and after each push, require the SAME account+session. A mid-migration switch stops the
    // run immediately; the rest stay pending for a safe retry under the correct account. Never tag under a
    // different account.
    if (!ctxValid(ctx)) { stillPending.push(r.code); continue; }
    const ok = await pushRoundConfirmed({ ...r, acct: a.id }, ctx);               // fixed-context durable push
    if (ok && ctxValid(ctx)) {
      const cur = loadLocalRounds();                                              // re-read; tag ONLY on confirmation
      saveLocalRounds(cur.map((x) => (x && x.code === r.code ? { ...x, acct: a.id } : x)));
      confirmed++;
    } else {
      stillPending.push(r.code);                                                  // preserve local; retry later
    }
  }
  savePending(a.id, stillPending);
  return { confirmed, pending: stillPending.length };
}
export function authHeaders(): Record<string, string> {
  const a = getAccount(); return a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {};
}

// B-01 — an immutable per-operation context: the account id + secret + session generation captured at the
// START of an async account operation. Every network call in that operation authenticates with THESE
// captured credentials (never the live current account), and nothing is applied locally unless the context
// is still valid when the response returns. This prevents a mid-flight account switch (or relogin) from
// sending a later record under the wrong account or applying a stale response to a different session.
type OpCtx = { id: string; secret: string; gen: number };
function opCtx(): OpCtx | null { const a = getAccount(); return a ? { id: a.id, secret: a.secret, gen: sessionGen() } : null; }
function headersFor(ctx: OpCtx): Record<string, string> { return { "x-account-id": ctx.id, "x-account-secret": ctx.secret }; }
// Still the same account AND the same session that started the operation.
function ctxValid(ctx: OpCtx | null): boolean { return !!ctx && sessionGen() === ctx.gen && getAccount()?.id === ctx.id; }
setShotAuth({ ctx: opCtx, headers: headersFor, valid: ctxValid }); // P16-B1: tracked shots use the same session guard

// B-01 — stale same-account sync guard. Each syncDown takes the next sequence number; a response only
// applies if no LATER syncDown has since started, so an older in-flight response can't clobber newer data.
let syncSeq = 0; let lastAppliedSync = 0;

function loadLocalRounds(): any[] { try { return JSON.parse(localStorage.getItem("gs:rounds") || "[]"); } catch { return []; } }
function saveLocalRounds(rs: any[]) { try { localStorage.setItem("gs:rounds", JSON.stringify(rs)); } catch { /* */ } }
// B-06 — a write that REPORTS success/failure instead of swallowing it, so a quota/serialization failure is
// never mistaken for durable preservation (callers keep a recovery stash until a write is confirmed).
function saveLocalRoundsSafe(rs: any[]): boolean { try { localStorage.setItem("gs:rounds", JSON.stringify(rs)); return true; } catch { return false; } }

// A-02/A-04/B-04 — deleted-round tombstones, scoped PER ACCOUNT and keyed by canonical recordId. A tombstone
// for account A can never suppress account B's round, and the guest bucket is separate. The LEGACY global
// `gs:deleted` list (bare codes, pre-Package-A) is quarantined: because we can't know which account deleted
// those, we apply them ONLY to untagged guest rounds — never to an account-owned round (which would risk
// hiding another account's legitimate history).
function tombKey(): string { const a = getAccount(); return a ? "gs:deleted:" + a.id : "gs:deleted:guest"; }
function loadScopedTombstones(): string[] { try { return JSON.parse(localStorage.getItem(tombKey()) || "[]"); } catch { return []; } }
function loadLegacyTombstones(): string[] { try { return JSON.parse(localStorage.getItem("gs:deleted") || "[]"); } catch { return []; } }
function addTombstone(idOrCode: string) {
  try { const k = tombKey(); const t = JSON.parse(localStorage.getItem(k) || "[]"); if (!t.includes(idOrCode)) { t.push(idOrCode); localStorage.setItem(k, JSON.stringify(t.slice(-400))); } } catch { /* */ }
}
// C-3 — remember the savedAt at which each code was deleted, so a sync delete-REPLAY carries the same basis
// and the server ignores it if the record was restored to a newer version after this device's delete.
function basisKey(): string { const a = getAccount(); return a ? "gs:tombbasis:" + a.id : "gs:tombbasis:guest"; }
function recordDeleteBasis(code: string, savedAt: any) { try { const k = basisKey(); const m = JSON.parse(localStorage.getItem(k) || "{}"); m[code] = savedAt ?? null; localStorage.setItem(k, JSON.stringify(m)); } catch { /* */ } }
function getDeleteBasis(code: string): any { try { return JSON.parse(localStorage.getItem(basisKey()) || "{}")[code] ?? null; } catch { return null; } }
// recordId is `env:code:participant`; the CODE is the MIDDLE segment. (A bare legacy entry is the code itself.)
function codeOfTomb(t: string): string { const parts = String(t).split(":"); return parts.length >= 3 ? parts[1] : String(t); }
// A scoped tombstone matches by canonical recordId or by bare code; a legacy (quarantined) tombstone matches
// a GUEST (untagged) round only.
function isTombstoned(r: any, scoped: Set<string>, legacy: Set<string>): boolean {
  if (scoped.has(recordId(r)) || (r && r.code != null && scoped.has(String(r.code)))) return true;
  if (r && !r.acct && r.code != null && legacy.has(String(r.code))) return true;   // legacy applies to guest rounds only
  return false;
}
// P12 §5 — RECOVERABLE deletion. A deleted round is kept for 30 days in a per-account "recently deleted" list (on
// this device, and in its server tombstone so any device can restore it). It is out of History, Stats and the
// handicap estimate the moment it is deleted; Restore is an explicit action (the server refuses every ordinary
// upload of a deleted round, so a stale device or an offline replay can never bring it back).
export const TRASH_MS = 30 * 86400000;
function trashKey(): string { const a = getAccount(); return a ? "gs:trash:" + a.id : "gs:trash:guest"; }
function loadTrash(): { code: string; ts: number; rec: any; gen?: number | null }[] { try { const t = JSON.parse(localStorage.getItem(trashKey()) || "[]"); return Array.isArray(t) ? t : []; } catch { return []; } }
function saveTrash(t: { code: string; ts: number; rec: any; gen?: number | null }[]) { try { localStorage.setItem(trashKey(), JSON.stringify(t.filter((x) => x && x.rec && Date.now() - (Number(x.ts) || 0) < TRASH_MS).sort((a, b) => b.ts - a.ts).slice(0, 60))); } catch { /* */ } }
export function listDeletedRounds(): { code: string; ts: number; rec: any }[] {
  const live = new Set(loadLocalRounds().map((r) => r && String(r.code)));
  return loadTrash().filter((x) => x && x.rec && Date.now() - (Number(x.ts) || 0) < TRASH_MS && !live.has(String(x.code))).sort((a, b) => b.ts - a.ts);
}
// Send a pending restore. Confirmed: the marker is cleared. Refused as stale or expired (the round was deleted again
// since, or its 30 days ran out): the deletion stands — the local copy goes, and the next sync refreshes the list.
function pushRestore(rec: any, ctx: OpCtx) {
  const code = String(rec.code);
  fetch("/api/account/round", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify(rec) })
    .then(async (r) => { if (!ctxValid(ctx)) return; const d: any = await r.json().catch(() => null);
      if (r.ok && d && d.ok !== false) { clearRestoreFlag(code); return; }
      if (d && (d.error === "stale-restore" || d.error === "restore-expired")) { saveLocalRounds(loadLocalRounds().filter((x) => !(x && x.code === code && x.restore))); addTombstone(code); try { window.dispatchEvent(new Event("gs:rounds")); } catch { /* */ } } })
    .catch(() => { /* offline: retried on the next sync */ });
}
function clearRestoreFlag(code: string) { const all = loadLocalRounds(); let ch = false; for (const r of all) if (r && r.code === code && r.restore) { delete r.restore; ch = true; } if (ch) saveLocalRounds(all); }
// Restore = the explicit, deliberate undo of a delete. The record returns to this device at once; the `restore`
// marker rides with it until the server confirms (so an offline restore completes on the next sync), then is removed.
export async function restoreRound(code: string): Promise<boolean> {
  const ctx = opCtx();
  const item = loadTrash().find((x) => x && x.code === code); if (!item || !item.rec) return false;
  // P12R §6 — the restore names the server's deletion generation it undoes (see UserProfile): a later deletion wins.
  const rec = { ...item.rec, hidden: undefined, savedAt: Math.max(Date.now(), (Number(item.rec.savedAt) || 0) + 1), ...(ctx ? { acct: ctx.id, restore: true, ...(item.gen != null ? { restoreGen: item.gen } : {}) } : {}) };
  delete rec.hidden;
  try { const k = tombKey(); const t: string[] = JSON.parse(localStorage.getItem(k) || "[]"); localStorage.setItem(k, JSON.stringify(t.filter((x) => codeOfTomb(x) !== code && x !== code))); } catch { /* */ }
  try { const k = basisKey(); const m = JSON.parse(localStorage.getItem(k) || "{}"); delete m[code]; localStorage.setItem(k, JSON.stringify(m)); } catch { /* */ }
  const all = loadLocalRounds().filter((r) => r && r.code !== code); all.unshift(rec);
  if (!saveLocalRoundsSafe(all)) return false;
  saveTrash(loadTrash().filter((x) => x.code !== code));
  if (ctx) pushRestore(rec, ctx);
  return true;
}
// P12 §5 — correct the date a round was played (the round's own scores are untouched). Returns false when the
// round is not on this device.
export function setRoundPlayedDate(code: string, ts: number): boolean {
  const all = loadLocalRounds(); const i = all.findIndex((r) => r && r.code === code); if (i < 0 || !Number.isFinite(ts) || ts <= 0) return false;
  all[i] = { ...all[i], playedAt: ts, savedAt: Math.max(Date.now(), (Number(all[i].savedAt) || 0) + 1) };
  if (!saveLocalRoundsSafe(all)) return false;
  pushRound(all[i]);
  return true;
}
// P12E — correcting the course / tee of an everyday round played live in GS2. The round's own card is the one source
// of truth (every player and every device reads it), so the correction is made THERE by the server
// (POST /api/round/:code/card-correction: the coordinator token on the device that started the round, or the signed-in
// account that started it on any device). The server validates the card, keeps the card as played, audits the change
// and refuses competition rounds. On success this device's history record takes the corrected card at once (stats and
// the handicap estimate are derived from it) and is pushed to the account so the golfer's other devices follow.
export type CardBrief = { courseName: string; courseId: string | null; teeName: string; par: number; yards: number; rating: number | null; slope: number | null };
export type CardInfo = { ok: boolean; status: number; error?: string; reason?: string; current?: CardBrief; asPlayed?: CardBrief | null; corrected?: boolean; tees?: { name: string; total: number; par: number; rating: number | null; slope: number | null }[]; audit?: any[];
  teeCats?: Record<string, { value: string; label: string }[]>; players?: { id: string; name: string; tee: string; category: string | null; own: boolean }[];
  newer?: { tee: string; changes: { hole: number; field: "par" | "si" | "yards"; from: number; to: number }[] } | null }; // P13: the course's scorecard was corrected after this round
const roundToken = (code: string): string => { try { return localStorage.getItem(`gs:admin:${code}`) || ""; } catch { return ""; } };
export async function roundCardInfo(code: string): Promise<CardInfo> {
  try {
    const tk = roundToken(code);
    const r = await fetch(`/api/round/${code}/card-correction`, { headers: { ...authHeaders(), ...(tk ? { "x-round-token": tk } : {}) } });
    const d: any = await r.json().catch(() => ({}));
    return { ...d, ok: r.ok && d.ok === true, status: r.status };
  } catch { return { ok: false, status: 0, error: "offline" }; }
}
export async function correctRoundCard(code: string, change: { tee?: string; card?: any; revert?: boolean; refresh?: boolean; reason?: string; player?: string; category?: string | null }): Promise<CardInfo & { unchanged?: boolean }> {
  let d: any = {}; let status = 0;
  try {
    const r = await fetch(`/api/round/${code}/card-correction`, { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ ...change, token: roundToken(code) }) });
    status = r.status; d = await r.json().catch(() => ({}));
    if (!r.ok || d.ok !== true) return { ...d, ok: false, status };
  } catch { return { ok: false, status: 0, error: "offline" }; }
  if (d.card && Array.isArray(d.card.course)) {
    const all = loadLocalRounds(); const i = all.findIndex((r) => r && r.code === code);
    if (i >= 0) {
      const k = d.card; const next: any = { ...all[i], course: k.course, courseName: k.courseName || all[i].courseName, teeName: k.teeName || "", rating: k.rating ?? null, slope: k.slope ?? null, courseId: k.courseId ?? null,
        savedAt: Math.max(Date.now(), (Number(all[i].savedAt) || 0) + 1) };
      if (d.cardFix) next.cardFix = d.cardFix; else delete next.cardFix;
      if (k.playerCards) next.playerCards = k.playerCards; else delete next.playerCards; // tee categories: each golfer's own card
      if (k.teeCategory) next.teeCategory = k.teeCategory; else delete next.teeCategory;
      // each golfer's tee / category label follows their card, as it does on the round itself (worker/cardCorrect.ts)
      if (Array.isArray(next.players)) next.players = next.players.map((p: any) => { const { tee: _t, cat: _c, ...q } = p || {}, pc = next.playerCards?.[q.id]; return pc ? { ...q, ...(pc.tee !== next.teeName ? { tee: pc.tee } : {}), ...(pc.category ? { cat: pc.category } : {}) } : q; });
      // The composed name leads with the course ("Course · date · type"): keep the rest, replace the course.
      if (typeof next.name === "string" && all[i].courseName && next.name.startsWith(all[i].courseName)) next.name = next.courseName + next.name.slice(String(all[i].courseName).length);
      all[i] = next;
      if (saveLocalRoundsSafe(all)) pushRound(next);
      try { window.dispatchEvent(new Event("gs:rounds")); } catch { /* */ }
    }
  }
  return { ...d, ok: true, status };
}
export function deleteRound(code: string) {
  const ctx = opCtx();
  const all = loadLocalRounds();
  const target = all.find((r) => r && r.code === code);
  if (target) saveTrash([{ code, ts: Date.now(), rec: target }, ...loadTrash().filter((x) => x && x.code !== code)]);
  try { if (localStorage.getItem("gs:lastRound") === code) { localStorage.removeItem("gs:lastRound"); localStorage.removeItem("gs:lastRoundName"); } } catch { /* */ }
  addTombstone(target ? recordId(target) : code);
  if (target) addTombstone(String(code));  // also tombstone the bare code for cross-store safety
  saveLocalRounds(all.filter((r) => r && r.code !== code));
  // C-3 — send the savedAt being deleted as `basis` so the server ignores this delete if the record was
  // restored/re-saved to a newer version after this device's view (a stale-delete guard). Remembered so the
  // sync delete-replay carries the same basis.
  const basis = target ? (target.savedAt ?? null) : null;
  recordDeleteBasis(code, basis);
  if (ctx) fetch("/api/account/round", { method: "DELETE", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code, basis }) })
    .then((r) => r.json()).then((d: any) => { if (d && d.gen != null && ctxValid(ctx)) saveTrash(loadTrash().map((x) => (x && x.code === code ? { ...x, gen: d.gen, ts: Number(d.ts) || x.ts } : x))); }).catch(() => {});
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
// STATS9 — End round uploads the finished record immediately (keepalive: it survives the navigation that follows), so
// another device sees the round as finished without waiting for this device's next sync.
export function pushRoundNow(snap: any) {
  if (!getAccount() || !snap || !snap.code) return;
  try { fetch("/api/account/round", { method: "PUT", keepalive: true, headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(snap) }).catch(() => {}); } catch { /* */ }
}
// A-05/A-07/B-01 — push and AWAIT durable confirmation, under a fixed operation context. Authenticates with
// the CAPTURED credentials (never the live account) and confirms the context is still valid when the
// response lands, so a mid-flight account switch can never persist a record under the wrong account or be
// mistaken for success. Returns true only when the server acknowledges AND the context still holds.
export async function pushRoundConfirmed(snap: any, ctx: OpCtx | null = opCtx()): Promise<boolean> {
  if (!ctx || !snap || !snap.code) return false;
  try {
    const r = await fetch("/api/account/round", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify(snap) });
    if (!ctxValid(ctx)) return false;           // account/session changed mid-flight — do not treat as success
    if (!r.ok) return false;
    const d: { ok?: unknown } | null = await r.json();
    return d?.ok === true;                      // only the account store's own {ok:true} is a confirmation; a body that can't be read is not (the push is retried)
  } catch { return false; }
}

// Ryder Cup membership. Mirrors the device's gs:cups list to the account so cups follow the login
// across devices. Each entry: { code, name, ts }.
function loadLocalCups(): any[] { try { return JSON.parse(localStorage.getItem("gs:cups") || "[]"); } catch { return []; } }
function saveLocalCups(cs: any[]) { try { localStorage.setItem("gs:cups", JSON.stringify(cs.slice(0, 60))); } catch { /* */ } }
// B-01 — cup account-scoping, symmetric to rounds. An account-owned cup carries `acct`; an untagged cup is
// guest participation. Isolation keeps THIS account's cups + guest cups and drops any other account's; the
// guest cups are preserved separately so legitimate guest participation survives a sign-out.
function cupStashKey(id: string) { return "gs:cupstash:" + id; }
function guestCupsOnly(cs: any[]): any[] { return (cs || []).filter((c) => c && !c.acct); }
function isolateCupsForAccount(cs: any[], id: string): any[] { return (cs || []).filter((c) => c && (!c.acct || c.acct === id)); }

export function addAccountCup(code: string, name: string) {
  const ctx = opCtx(); if (!ctx || !code) return;                               // B-01 fixed-context write
  fetch("/api/account/cup", { method: "PUT", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code, name }) })
    .then((r) => { if (r.status === 410) saveLocalCups(loadLocalCups().filter((c: any) => String(c.code).toUpperCase() !== code.toUpperCase())); }).catch(() => {}); // P15-E: the Cup was deleted
}
export function removeAccountCup(code: string) {
  const ctx = opCtx(); if (!ctx || !code) return;
  fetch("/api/account/cup", { method: "DELETE", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => {});
}

// Merge cloud cups into the local list (newest ts per code wins), write back, and push up any the
// cloud is missing. Returns the merged list so callers can refresh their view.
function mergeCups(local: any[], cloud: any[]): any[] {
  const map: Record<string, any> = {};
  for (const c of [...(cloud || []), ...(local || [])]) {
    if (!c || !c.code) continue;
    const cur = map[c.code];
    if (!cur || (c.ts || 0) >= (cur.ts || 0)) map[c.code] = { code: String(c.code), name: c.name || cur?.name || "Ryder Cup", ts: c.ts || cur?.ts || Date.now(), acct: c.acct ?? cur?.acct };
  }
  return Object.values(map).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 60);
}

// Pull the cloud profile and merge for display. Package A rules: (1) ISOLATE — drop any local round owned
// by a different account before merging, so a previous account's history never leaks under this one;
// (2) NO AUTO-ASSOCIATION — push up only rounds already associated with THIS account; untagged guest rounds
// are never auto-uploaded (that is an explicit, confirmed choice via associateGuestRounds);
// (3) STALE-RESPONSE GUARD — if the account changed while the request was in flight, discard the response.
/** Pull to refresh: several parts of one screen may want the account again; they share one read. */
let rereading: ReturnType<typeof syncDown> | null = null;
export function rereadAccount(): ReturnType<typeof syncDown> { return (rereading ||= syncDown().finally(() => { rereading = null; })); }
export async function syncDown(): Promise<{ name: string; friends: any[]; prefs?: any } | null> {
  const ctx = opCtx(); if (!ctx) return null;
  const myId = ctx.id;
  const mySeq = ++syncSeq;                                                      // B-01 claim a sequence number
  // A-02/B-06 — restore any rounds/seed stashed on a prior logout of THIS account BEFORE merging. The stash
  // is removed ONLY after the restored data is confirmed written back (so an interrupted/failed restore
  // can't lose it), and a quota/write failure keeps the stash in place.
  try {
    const stash = JSON.parse(localStorage.getItem(stashKey(myId)) || "[]");
    if (stash && stash.length) {
      const restored = mergeRecords(loadLocalRounds(), stash.map((x: any) => ({ ...x, acct: myId })), 2000);
      if (saveLocalRoundsSafe(restored)) {                                      // only drop the stash on a confirmed write
        const after = loadLocalRounds();
        if (stash.every((s: any) => after.some((r: any) => recordId(r) === recordId({ ...s, acct: myId })))) localStorage.removeItem(stashKey(myId));
      }
    }
    // Don't restore a stashed seed while a deletion is pending for this account — that would undo the removal.
    const curSeed = getHcpSeed();
    if (!curSeed && !loadSeedTomb(myId)) { const ss = localStorage.getItem(seedStashKey(myId)); if (ss) localStorage.setItem("gs:hcpSeed", ss); }
    localStorage.removeItem(seedStashKey(myId));
  } catch { /* keep stash on any failure */ }
  // Freshness marker: the account's seed mutation generation BEFORE this snapshot is requested. Any local
  // seed mutation after this (a newer save/remove) bumps the generation, so its tombstone's gen exceeds this
  // captured value and a stale snapshot can't acknowledge it. Generation is monotonic — unaffected by
  // same-millisecond operations or a backwards wall-clock change.
  const genAtStart = seedMutGen(ctx.id);
  try {
    const r = await fetch("/api/account/me", { headers: headersFor(ctx) });
    if (!r.ok) return null;
    const d: any = await r.json();
    // B-01 — discard if the session changed mid-flight (switch/relogin) OR a LATER syncDown already applied.
    if (!ctxValid(ctx) || mySeq < lastAppliedSync) return null;
    lastAppliedSync = mySeq;
    const scopedList = loadScopedTombstones(); const legacy = new Set(loadLegacyTombstones());
    const cloudByCodeRec: Record<string, any> = Object.fromEntries((d.rounds || []).map((x: any) => [String(x.code), x]));
    // D-2 — RECONCILE tombstones FIRST (before filtering): a tombstoned code that reappears from the cloud
    // NEWER than the basis at which we deleted it was restored/re-authorized elsewhere, so drop that local
    // tombstone and keep the round. Reconciliation must precede the merge filter so the restored round is not
    // dropped. Legacy (quarantined) tombstones never drive a server delete of account history.
    const keptScoped: string[] = []; let tombChanged = false;
    for (const t of scopedList) {
      const code = codeOfTomb(t); const cloud = cloudByCodeRec[code]; const basis = getDeleteBasis(code);
      if (cloud && basis != null && (cloud.savedAt || 0) > basis) { tombChanged = true; continue; }  // restored — reconcile
      keptScoped.push(t);
    }
    if (tombChanged) { try { localStorage.setItem(tombKey(), JSON.stringify(keptScoped)); } catch { /* */ } }
    const scoped = new Set(keptScoped);
    // P12 §5 — a round deleted on ANOTHER device is removed here too (it used to linger: this device kept its copy
    // and re-offered it forever, while the server refused the upload). A round this device is explicitly restoring
    // is kept. The 30-day recoverable copies the server holds are added to this device's Recently deleted list.
    const serverTombs = new Set<string>((d.tombs || []).map((x: any) => String(x)));
    // P12R §6 — the server's list is the authority for what is restorable: its generation and its clock replace this
    // device's (so a deletion made again elsewhere updates the entry here), and an entry the server no longer keeps
    // for a round it still holds a tombstone for (expired) leaves this device's list too.
    { const srv = new Map<string, any>((Array.isArray(d.deleted) ? d.deleted : []).filter((x: any) => x && x.code && x.rec).map((x: any) => [String(x.code), x]));
      const mine = loadTrash().filter((x) => !(x && x.rec && x.rec.acct === myId && serverTombs.has(String(x.code)) && !srv.has(String(x.code))));
      const have = new Set(mine.map((x) => String(x.code)));
      saveTrash([...mine.map((x) => { const sv = srv.get(String(x.code)); return sv ? { ...x, gen: sv.gen ?? null, ts: Number(sv.ts) || x.ts } : x; }),
        ...[...srv.values()].filter((x: any) => !have.has(String(x.code))).map((x: any) => ({ code: String(x.code), ts: Number(x.ts) || Date.now(), gen: x.gen ?? null, rec: { ...x.rec, acct: myId } }))]); }
    const localIso = isolateForAccount(loadLocalRounds(), myId)                // drop other-account rounds
      .filter((rr: any) => !(rr && rr.acct === myId && !rr.restore && serverTombs.has(String(rr.code))));
    const cloud = (d.rounds || []).map((x: any) => ({ ...x, acct: myId }));    // cloud rounds belong to this account
    const merged = mergeRecords(localIso, cloud, 2000).filter((rr: any) => !isTombstoned(rr, scoped, legacy));
    saveLocalRoundsSafe(merged);
    // A-04 — compare by canonical recordId and respect authority; push only strictly-higher local records.
    const cloudById: Record<string, any> = Object.fromEntries((d.rounds || []).map((x: any) => [recordId({ ...x, acct: myId }), x]));
    const cloudCodes = new Set((d.rounds || []).map((x: any) => String(x.code)));
    for (const rr of merged) {
      if (rr.acct !== myId) continue;
      const c = cloudById[recordId(rr)];
      // P12 §5 — an explicit restore still waiting for the server: finished when the cloud holds the round again.
      if ((rr as any).restore) { if (cloudCodes.has(String(rr.code)) && !serverTombs.has(String(rr.code))) clearRestoreFlag(String(rr.code)); else Promise.resolve(pushRestore(rr, ctx)).then(() => {}).catch(() => {}); continue; }
      const sameTier = authorityTier(rr) === authorityTier({ ...c, acct: myId });
      const higher = !c || authorityTier(rr) > authorityTier({ ...c, acct: myId }) ||
        (sameTier && revisionOf(rr) > revisionOf(c)) ||
        // A FINALIZED local round always pushes over a non-finalized cloud copy at the same tier — so a round
        // finished offline reliably synchronizes its completed record on reconnect, even if an earlier
        // in-progress/empty snapshot was pushed first at a similar timestamp.
        (sameTier && isFinalized(rr) && !isFinalized({ ...c, acct: myId }));
      if (higher) pushRoundConfirmed(rr, ctx);                                 // B-01 fixed-context push
    }
    // B-04/D-2 — re-send deletes ONLY for the KEPT account-scoped tombstones (never legacy guest ones),
    // addressed by the CODE segment (parts[1]), carrying the delete basis so a restoration is not re-deleted.
    for (const t of keptScoped) { const code = codeOfTomb(t); if (cloudCodes.has(code)) fetch("/api/account/round", { method: "DELETE", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ code, basis: getDeleteBasis(code) }) }).catch(() => {}); }
    // A-02/B-01 — cups: isolate to THIS account (drop any other account's local cups; keep guest cups),
    // tag the cloud cups as account-owned, merge for display; DO NOT auto-associate this device's cups.
    const cupStash = (() => { try { return JSON.parse(localStorage.getItem(cupStashKey(myId)) || "[]"); } catch { return []; } })();
    const localCupsIso = isolateCupsForAccount(loadLocalCups(), myId);
    const cloudCups = (d.cups || []).map((c: any) => ({ ...c, acct: myId }));
    learnArchived("cup", cloudCups);
    saveLocalCups(mergeCups(mergeCups(localCupsIso, cupStash), cloudCups));
    try { localStorage.removeItem(cupStashKey(myId)); } catch { /* */ }
    // B-05/integrity — seed reconciliation. A pending DELETION tombstone is honored FIRST: the deleted seed is
    // never resurrected, and the delete is re-sent until the server clears it. A server seed NEWER than the
    // tombstone basis (re-entered on another device after our delete) legitimately reconciles the tombstone
    // away. With no tombstone, the server value wins only when it is not older than a pending local seed; a
    // pending local entry (synced:false) newer than the server's is preserved, never silently discarded.
    try {
      const tomb = loadSeedTomb(myId);
      if (tomb) {
        // "Newer than the tombstone" is judged by the authoritative revision when both have one, else by the
        // server-stamped enteredAt. A newer server seed (re-entered elsewhere) reconciles the deletion away.
        // The snapshot `d` may be stale; we never clear a tombstone that a newer operation (different op id)
        // has since replaced, and we re-validate the account after any await before mutating local state.
        const srvRev = d.hcpSeed && typeof d.hcpSeed.rev === "number" ? d.hcpSeed.rev : null;
        const newer = !!d.hcpSeed && ((srvRev != null && tomb.rev != null) ? srvRev > tomb.rev : (d.hcpSeed.enteredAt || 0) > (tomb.basis || 0));
        if (newer) {
          // PERSIST the replacement value BEFORE clearing the deletion intent; if the write throws, keep the
          // tombstone so the reconciliation is retried (never clear intent without a durable replacement).
          try { localStorage.setItem("gs:hcpSeed", JSON.stringify({ ...d.hcpSeed, synced: true })); if (loadSeedTomb(myId)?.op === tomb.op) clearSeedTomb(myId); }
          catch { /* keep the tombstone */ }
        } else if (!d.hcpSeed && (tomb.gen || 0) <= genAtStart) {
          // Null snapshot that is at least as FRESH as the deletion intent (by mutation generation) -> the
          // delete is genuinely honored. A stale null (snapshot requested before this newer intent) must NOT
          // acknowledge it; it falls through
          // to the re-send path below, which resolves against fresh server state.
          if (loadSeedTomb(myId)?.op === tomb.op) clearSeedTomb(myId);
          try { localStorage.removeItem("gs:hcpSeed"); } catch { /* */ }
        } else {
          try { localStorage.removeItem("gs:hcpSeed"); } catch { /* */ }       // suppress — deletion still stands
          // RE-SEND the compare-and-delete and handle the outcome explicitly (not fire-and-forget).
          const q = tomb.rev != null ? ("?rev=" + tomb.rev) : "";
          try {
            const rr = await fetch("/api/account/hcp" + q, { method: "DELETE", headers: headersFor(ctx) });
            if (ctxValid(ctx) && loadSeedTomb(myId)?.op === tomb.op) {
              if (rr.ok) clearSeedTomb(myId);                                   // confirmed
              else if (rr.status === 409) {                                     // a newer seed exists — adopt it
                const body: any = await rr.json().catch(() => null);
                // Only clear the intent if we successfully parsed AND wrote the newer seed; an unparseable
                // conflict body or a failed reconciliation write keeps the tombstone for the next retry.
                if (ctxValid(ctx) && loadSeedTomb(myId)?.op === tomb.op && body && body.hcpSeed) {
                  try { localStorage.setItem("gs:hcpSeed", JSON.stringify({ ...body.hcpSeed, synced: true })); clearSeedTomb(myId); }
                  catch { /* failed write -> keep the tombstone */ }
                }
              }
              // any other status: keep the tombstone and retry on the next sync
            }
          } catch { /* offline: keep the tombstone */ }
        }
      } else {
        const local = getHcpSeed();
        if (d.hcpSeed) {
          const serverNewer = !local || (local.synced !== false) || (d.hcpSeed.enteredAt || 0) >= (local.enteredAt || 0);
          if (serverNewer) localStorage.setItem("gs:hcpSeed", JSON.stringify({ ...d.hcpSeed, synced: true }));
        } else if (local && local.synced !== false) {
          localStorage.removeItem("gs:hcpSeed");                               // server cleared it; keep a pending local seed
        }
      }
    } catch { /* */ }
    if (d.name && d.name !== (getAccount()?.name)) { const cur = getAccount(); if (cur) writeAccount({ ...cur, name: d.name }); }  // not a session change — don't bump generation
    // B3 — apply cross-device preferences. Courses merge into this account's local bucket; the golfer's
    // default formats / handicap mode / recent partners fold into the local profile the entry form reads,
    // so a returning golfer's setup follows them across devices. Guests are unaffected.
    try {
      const prefs = d.prefs || null;
      if (prefs && typeof prefs === "object") {
        if (Array.isArray(prefs.courses)) applyRemoteCourses(prefs.courses);
        if (Array.isArray(prefs.bag)) applyRemoteBag(prefs.bag);
        // 1A — write synced prefs into THIS account's scoped profile (never the shared guest key), so a
        // returning golfer's defaults follow them without leaking to another account on a shared device.
        const pkey = `gs:profile:${myId}`;
        const prof = JSON.parse(localStorage.getItem(pkey) || "{}");
        if (prefs.formats && typeof prefs.formats === "object" && !prof.formats) prof.formats = prefs.formats;
        if (typeof prefs.hcpMode === "string" && !prof.hcpMode) prof.hcpMode = prefs.hcpMode;
        if (Array.isArray(prefs.recentPlayers) && !(Array.isArray(prof.recent) && prof.recent.length)) prof.recent = prefs.recentPlayers;
        localStorage.setItem(pkey, JSON.stringify(prof));
      }
    } catch { /* best-effort */ }
    void syncShots(); // P16-B1: their tracked shots, after the rounds they belong to
    return { name: d.name || getAccount()?.name || "", friends: d.friends || [], prefs: d.prefs || null };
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
export async function usernameAvailable(u: string): Promise<{ valid: boolean; available: boolean; limited?: boolean }> {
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

/** A one-time code for another device, or why there is none: never silence. */
export async function mintLinkCode(ms = 12000): Promise<{ code: string } | { error: string }> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch("/api/account/link", { method: "POST", headers: authHeaders(), signal: ctl.signal }), d: any = await r.json().catch(() => ({}));
    if (r.ok && d.ok && typeof d.code === "string" && d.code) return { code: d.code };
    return { error: r.status === 429 ? "Too many codes just now. Try again in a few minutes." : r.status === 401 ? "This device's sign-in is no longer valid. Sign out, then sign in again." : "A code couldn't be made just now. Try again." };
  } catch { return { error: typeof navigator !== "undefined" && navigator.onLine === false ? "You're offline. Connect, then try again." : "The code didn't arrive. Check your connection and try again." }; }
  finally { clearTimeout(t); }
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
  const ctx = opCtx(); if (!ctx) return;
  const cur = getAccount(); if (cur) writeAccount({ ...cur, name });            // a name edit is not a session change
  try { await fetch("/api/account/name", { method: "POST", headers: { ...headersFor(ctx), "content-type": "application/json" }, body: JSON.stringify({ name }) }); } catch { /* */ }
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

// The name shown for the signed-in golfer on golfing screens: the golf display name, falling back to the
// username and finally a safe generic — so a legacy account with no display name is never blank.
export function golfName(): string {
  const a = getAccount();
  return (a?.name || "").trim() || (a?.username || "").trim() || "You";
}

// P10-A — "sign in, then come back": features that need an account (leagues, Ryder Cups) send the golfer to the
// account screen and remember where they were. Only in-app hash routes are accepted (never an external URL).
const RETURN_KEY = "gs:p10:returnTo";
export function signInThenReturn(to?: string): void {
  try { const t = to ?? location.hash; if (t && t.startsWith("#/")) sessionStorage.setItem(RETURN_KEY, t); } catch { /* */ }
  location.hash = "#/profile";
}
export function peekReturnTo(): string | null {
  try { const t = sessionStorage.getItem(RETURN_KEY); return t && t.startsWith("#/") && !t.startsWith("#/profile") ? t : null; } catch { return null; }
}
export function takeReturnTo(): string | null { const t = peekReturnTo(); try { sessionStorage.removeItem(RETURN_KEY); } catch { /* */ } return t; }
