// CTX9 — competition OWNERSHIP, ADMINISTRATIVE AUTHORITY and GOLFER PARTICIPATION are three different things.
//
// Before CTX9 a club league / Ryder Cup opened from Course Management stored the staff member's per-event grant in the
// SAME device lists the golfer screens render (gs:leagues, gs:cups), so a club event showed in "My leagues" / "My cups"
// of a staff member who was not playing in it, and the grant sat in a list any account signed in on the device read.
//
// The model now:
//   - Personal lists (gs:leagues, gs:cups, gs:tournaments — unchanged keys) hold only GOLFER PARTICIPATION and events the
//     golfer organizes PERSONALLY (private leagues / Cups / tournaments). Entries are account-scoped where an account
//     made them (`acct`), so another account on the same device never sees or presents them.
//   - Club STAFF AUTHORITY lives in a separate, account-scoped store: gs:staff9:<accountId> (new key). Only the account
//     it was issued to ever reads it; logout removes it (it is re-issued by Course Management after a live role check).
//   - The MANAGEMENT CONTEXT is explicit and comes from the ADDRESS (?cm=<club>, lib/navRoutes cmOrgOf). syncMgmt() mirrors
//     it per tab (sessionStorage gs:ctx9:mgmt:<kind>:<CODE> = the account that entered) so the Cup op queue can still send
//     what staff entered after they leave the Cup screen. Only inside it is a staff grant presented.
//     Opening the same event from a personal list leaves it (golfer view, no admin power), even for staff who also play.
//   - The server binds every grant to its account (worker/facsec8.ts presenterMatches), so even a stale copy presented
//     by another account, a signed-out device or another tab after a switch is refused there too.
//
// Dependency-free (reads gs:account directly) so the Cup op queue (lib/cupOpsCore) can use it.
export type StaffKind = "league" | "cup";
export type StaffRec = { grant: string; name: string; orgId?: string; at: number };
type StaffStore = { v: 1; league: Record<string, StaffRec>; cup: Record<string, StaffRec> };

const ls = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* */ } },
};
const ss = {
  get(k: string): string | null { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { sessionStorage.setItem(k, v); } catch { /* */ } },
  del(k: string) { try { sessionStorage.removeItem(k); } catch { /* */ } },
};
export const STAFF_KEY = (acct: string) => `gs:staff9:${acct}`;
const MGMT_KEY = (kind: StaffKind, code: string) => `gs:ctx9:mgmt:${kind}:${String(code || "").toUpperCase()}`;
export const isGrant = (t: unknown): t is string => typeof t === "string" && t.startsWith("fsg_");

/** The signed-in account id, or "" (signed out). */
export function currentAcct(): string {
  try { const a = JSON.parse(ls.get("gs:account") || "null"); return a && a.id && a.secret ? String(a.id) : ""; } catch { return ""; }
}
function load(acct: string): StaffStore {
  try { const s = JSON.parse(ls.get(STAFF_KEY(acct)) || "null"); if (s && s.v === 1) return { v: 1, league: s.league || {}, cup: s.cup || {} }; } catch { /* */ }
  return { v: 1, league: {}, cup: {} };
}
function save(acct: string, st: StaffStore) {
  if (!Object.keys(st.league).length && !Object.keys(st.cup).length) ls.del(STAFF_KEY(acct)); else ls.set(STAFF_KEY(acct), JSON.stringify(st));
}

/** This account's staff grant for one club event ("" when none, or when signed out). */
export function staffGrant(kind: StaffKind, code: string): string {
  const a = currentAcct(); if (!a) return "";
  return load(a)[kind][String(code).toUpperCase()]?.grant || "";
}
export function staffRec(kind: StaffKind, code: string): StaffRec | null {
  const a = currentAcct(); if (!a) return null;
  return load(a)[kind][String(code).toUpperCase()] || null;
}
/** Keep a grant Course Management just issued — for the signed-in account only (a grant needs an account). */
export function keepStaffGrant(kind: StaffKind, code: string, name: string, grant: string, orgId?: string, acct = currentAcct()): boolean {
  if (!acct || !isGrant(grant)) return false;
  const st = load(acct); const C = String(code).toUpperCase();
  st[kind][C] = { grant, name: name || st[kind][C]?.name || C, ...(orgId || st[kind][C]?.orgId ? { orgId: orgId || st[kind][C]?.orgId } : {}), at: Date.now() };
  const keys = Object.keys(st[kind]); // bounded: oldest first out
  if (keys.length > 60) keys.sort((x, y) => st[kind][x].at - st[kind][y].at).slice(0, keys.length - 60).forEach((k) => delete st[kind][k]);
  save(acct, st); return true;
}
export function dropStaffGrant(kind: StaffKind, code: string) {
  const a = currentAcct(); if (!a) return;
  const st = load(a); delete st[kind][String(code).toUpperCase()]; save(a, st);
}
/** Logout: an account's staff grants never outlive its session on this device. */
export function clearStaffGrants(acct: string) { if (acct) ls.del(STAFF_KEY(acct)); clearMgmtAll(); }

// ---- management context (per tab, bound to the account that entered it) ----
export function enterMgmt(kind: StaffKind, code: string) { const a = currentAcct(); if (a) ss.set(MGMT_KEY(kind, code), a); }
export function leaveMgmt(kind: StaffKind, code: string) { ss.del(MGMT_KEY(kind, code)); }
/** [P13-NAV] The address decides: called by a screen before it reads the event it is about to show. */
export function syncMgmt(kind: StaffKind, code: string, orgId: string) { if (orgId) enterMgmt(kind, code); else leaveMgmt(kind, code); }
export function inMgmt(kind: StaffKind, code: string): boolean { const a = currentAcct(); return !!a && ss.get(MGMT_KEY(kind, code)) === a; }
function clearMgmtAll() {
  try { const ks: string[] = []; for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k && k.startsWith("gs:ctx9:mgmt:")) ks.push(k); } ks.forEach((k) => sessionStorage.removeItem(k)); } catch { /* */ }
}
/** The grant to PRESENT for this event right now: only inside the management context, only the signed-in account's. */
export function mgmtGrant(kind: StaffKind, code: string): string { return inMgmt(kind, code) ? staffGrant(kind, code) : ""; }

// ---- the authorization + navigation matrix the screens follow (pure; unit-tested in worker/ctx9_test.mjs) ----
export type Ctx = "personal" | "management";
export type EventFacts = { club: boolean; participant: boolean; personalOrganizer: boolean; staffGrant: boolean };
/** Is this event listed in the golfer's personal list ("My leagues" / "My cups" / "My tournaments")? */
export function listedPersonally(f: EventFacts): boolean { return f.participant || (!f.club && f.personalOrganizer); }
/** Is this event listed in Course Management? (the server builds that list from the club's index; this mirrors it) */
export function listedInCm(f: EventFacts): boolean { return f.club; }
/** May this context administer the event? Personal context: only a golfer's OWN private event. Management: staff grant. */
export function adminIn(ctx: Ctx, f: EventFacts): boolean { return ctx === "management" ? f.club && f.staffGrant : !f.club && f.personalOrganizer; }
