/// <reference types="@cloudflare/workers-types" />
// FACSEC8 — facility staff authority for CLUB competitions (Leagues, Ryder Cups) run from Course Management.
//
// Package 7 (COURSE-COMP) handed staff the event's SHARED organizer credential and, on revoke/demote, "rotated" it
// best effort. That is replaced here by an account-based authority model:
//
//   1. A staff member acts as THEMSELVES. Opening the console (or creating the event) re-verifies their live role at
//      the Organization DO and issues a per-staff, account-bound STAFF GRANT for that one event ("fsg_…"). Only its
//      SHA-256 is stored in the event DO, with the account, the member's revocation generation and an expiry.
//   2. Every use of a grant (every League HTTP admin request, every Cup socket message) re-verifies the account's
//      CURRENT role at the Organization DO (server-authoritative; no cache). The decision is the same pure
//      facilityStaffDecision used by the console + the generation must still match. If the Org DO cannot answer
//      (error/timeout) the use is REFUSED (fail closed: "auth-unavailable").
//   3. Losing event management (revoke, or demotion below manageEvents) bumps the member's generation in the Org DO
//      in the SAME atomic write as the membership change, so every outstanding grant of that account is dead for
//      every club event at that instant — no per-event step is needed for that.
//   4. Clean-up that IS per event (deleting the dead grants, closing the revoked account's open Cup sockets) is a
//      durable intent stored in the Org DO with the membership change and delivered with retries (inline once, then
//      the Org DO alarm with backoff). Its status is reported honestly: "complete" only once every affected event
//      acknowledged; otherwise "pending" with the events that remain.
//   5. The event's legacy shared credential (meta.adminSecret / Cup "adminToken") grants NOTHING on a club event and
//      is never returned again. A client still holding one (pre-FACSEC8 SPA) gets "staff-reauth": reopen the event
//      from Course Management. Private (golfer-owned) events are untouched: their commissioner model is unchanged.
//
// No new DO classes, no migrations: plain storage keys ("staffGrants", "staffAudit", "fs8Retired" in the event DOs;
// "staffGen", "staffRev:<acct>:<gen>" in the Org DO) and one alarm handler on the existing Organization class.
import { can, type OrgRole } from "./org.ts";
import { facilityStaffDecision, type CompOwner } from "./facilityAuth.ts";

export const GRANT_PREFIX = "fsg_";
export const GRANT_TTL_MS = 24 * 3600 * 1000; // a day of play; every use is re-verified regardless
const MAX_GRANTS = 80;
const ORG_TIMEOUT_MS = 4000;
const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export type StaffGrant = { acct: string; ref: string; role: string; gen: number; at: number; exp: number; bind?: 1 };
export type StaffActor = { acct: string; ref: string; role: string };
export type StaffCheck = { ok: true; actor: StaffActor } | { ok: false; reason: "staff-reauth" | "staff-account" | "auth-unavailable" | "revoked" | "forbidden" | "env" | "other-facility" | "private-event" };
// CTX9 — WHO is presenting a grant. A grant is bound to the account it was issued to; presenting it is not enough.
//   acct: the presenter's VERIFIED account id ("" = verified to be signed out / none), or null = unknown (a legacy
//   Cup socket that never proved an account). A known presenter must BE the grant's account. An unknown presenter is
//   accepted only for a legacy grant (issued to a pre-CTX9 SPA, expires within 24 h); a CTX9 grant (bind) needs proof.
export type GrantPresenter = { acct: string | null };

export const isGrantToken = (t: unknown): t is string => typeof t === "string" && t.startsWith(GRANT_PREFIX) && t.length >= 24 && t.length <= 64;

export function mintGrantToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return GRANT_PREFIX + [...b].map((x) => B32[x % 32]).join("");
}
export async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
// A stable, account-specific reference for audit records that does not reveal the account id.
export async function staffRef(acct: string): Promise<string> { return "s:" + (await sha256hex("gs2-staff:" + acct)).slice(0, 12); }

// ---- live membership (authoritative; fail closed) ----
export type LiveMember = { ok: true; role: OrgRole | null; env: string; gen: number } | { ok: false };
export async function liveMember(env: any, facilityId: string, acct: string): Promise<LiveMember> {
  if (!env?.ORG || !/^[A-Za-z0-9_-]{1,64}$/.test(facilityId) || !acct) return { ok: false };
  try {
    const call = env.ORG.get(env.ORG.idFromName(facilityId)).fetch(`https://do/meta?accountId=${encodeURIComponent(acct)}`);
    const timeout = new Promise<null>((res) => setTimeout(() => res(null), ORG_TIMEOUT_MS));
    const r: any = await Promise.race([call, timeout]);
    if (!r || !r.ok) return { ok: false };
    const m: any = await r.json();
    if (!m || m.ok !== true) return { ok: false };
    return { ok: true, role: (m.role || null) as OrgRole | null, env: String(m.env || "prod"), gen: Number(m.gen) || 0 };
  } catch { return { ok: false }; }
}

// The full decision for one use: owner marker + live role (manageEvents) + env + (for a grant) generation.
export async function verifyStaff(env: any, owner: CompOwner, eventEnv: string, acct: string, grantGen: number | null): Promise<StaffCheck> {
  if (owner.kind !== "facility") return { ok: false, reason: "private-event" };
  const m = await liveMember(env, owner.facilityId, acct);
  if (!m.ok) return { ok: false, reason: "auth-unavailable" };
  const d = facilityStaffDecision(owner, owner.facilityId, eventEnv, { role: m.role, env: m.env }, "manageEvents");
  if (!d.ok) return { ok: false, reason: d.error === "not-a-member" ? "revoked" : d.error === "env" ? "env" : "forbidden" };
  if (grantGen != null && grantGen !== m.gen) return { ok: false, reason: "revoked" }; // lost management since issue
  return { ok: true, actor: { acct, ref: await staffRef(acct), role: String(m.role) } };
}

// ---- grants in an event DO's storage ----
async function grants(storage: DurableObjectStorage): Promise<Record<string, StaffGrant>> { return (await storage.get<Record<string, StaffGrant>>("staffGrants")) || {}; }

export async function issueGrant(storage: DurableObjectStorage, acct: string, role: string, gen: number, now = Date.now(), bind = false): Promise<string> {
  const g = await grants(storage);
  for (const [h, v] of Object.entries(g)) if (!v || v.exp <= now || v.gen < gen && v.acct === acct) delete g[h];
  const keys = Object.keys(g);
  if (keys.length >= MAX_GRANTS) { keys.sort((a, b) => g[a].at - g[b].at).slice(0, keys.length - MAX_GRANTS + 1).forEach((k) => delete g[k]); }
  const tok = mintGrantToken();
  g[await sha256hex(tok)] = { acct, ref: await staffRef(acct), role, gen, at: now, exp: now + GRANT_TTL_MS, ...(bind ? { bind: 1 as const } : {}) }; // CTX9 bind
  await storage.put("staffGrants", g);
  return tok;
}

// Resolve + live-verify a presented grant. Returns null when the token is not a grant at all (caller decides).
// A grant that is unknown/expired or whose holder lost management is deleted on the spot (self-healing even if the
// Org DO's clean-up delivery never arrives).
export async function useGrant(storage: DurableObjectStorage, env: any, owner: CompOwner, eventEnv: string, token: unknown, presenter?: GrantPresenter): Promise<StaffCheck | null> {
  if (!isGrantToken(token)) return null;
  const h = await sha256hex(token);
  const g = await grants(storage);
  const gr = g[h];
  if (!gr || gr.exp <= Date.now()) { if (gr) { delete g[h]; await storage.put("staffGrants", g); } return { ok: false, reason: "staff-reauth" }; }
  // CTX9 — actor binding: another account (or a signed-out device) holding this grant gets nothing. The grant is kept:
  // it is still its own account's valid grant (that account may be signed in on another device).
  if (!presenterMatches(gr, presenter)) return { ok: false, reason: "staff-account" };
  const v = await verifyStaff(env, owner, eventEnv, gr.acct, gr.gen);
  if (!v.ok && v.reason !== "auth-unavailable") {
    const g2 = await grants(storage); if (g2[h]) { delete g2[h]; await storage.put("staffGrants", g2); }
  }
  return v;
}

// CTX9 — does the presenter own this grant? (see GrantPresenter)
// P10-G: a grant is honoured only for the account it was issued to. An unbound (legacy) grant presented without an
// account used to pass, so a staff token copied from an old app version worked on a signed-out device. Every grant
// is now issued bound, and an unbound grant is refused (staff simply reopen the console: grants last 24 h).
export function presenterMatches(gr: Pick<StaffGrant, "acct" | "bind">, presenter?: GrantPresenter): boolean {
  return !!presenter && !!presenter.acct && presenter.acct === gr.acct;
}

// Org DO clean-up delivery: drop every grant of `acct` issued before generation `gen`. Idempotent.
export async function dropGrants(storage: DurableObjectStorage, acct: string, gen: number): Promise<number> {
  const g = await grants(storage); let n = 0;
  for (const [h, v] of Object.entries(g)) if (v && v.acct === acct && v.gen < gen) { delete g[h]; n++; }
  if (n) await storage.put("staffGrants", g);
  return n;
}

// Actor-specific staff audit (not broadcast; read by authorized staff through the console). Capped.
export async function staffAudit(storage: DurableObjectStorage, e: { op: string; ref: string; role?: string; detail?: string }): Promise<void> {
  const a = (await storage.get<any[]>("staffAudit")) || [];
  a.push({ at: Date.now(), ...e });
  await storage.put("staffAudit", a.slice(-300));
}

export const STAFF_MSG: Record<string, string> = {
  "staff-reauth": "Your Course Management access to this event changed or expired. Reopen it from Course Management.",
  "staff-account": "This event's Course Management access belongs to a different account. Sign in as that staff member, or reopen it from Course Management.", // CTX9
  "auth-unavailable": "Couldn't confirm your club role right now, so nothing was changed. Try again in a moment.",
  revoked: "Your club access changed. Reopen this event from Course Management.",
  forbidden: "Your club role can view this event but not run it.",
  env: "Sandbox events stay in the test club.",
  "other-facility": "This event belongs to another club.",
  "private-event": "This is a golfer's private event.",
};
export const staffMsg = (r: string) => STAFF_MSG[r] || STAFF_MSG["staff-reauth"];
export const staffStatus = (r: string) => (r === "auth-unavailable" ? 503 : 403);

// ---- Org DO side: generation + durable clean-up intents ----
export type RevItem = { type: "league" | "cup"; code: string; done: boolean; tries: number; err?: string };
export type RevIntent = { acct: string; ref: string; gen: number; at: number; items: RevItem[]; tries: number; next: number };

// Does this membership change take event management away? (revoke, or demotion below manageEvents)
export function losesManagement(prior: OrgRole | null | undefined, next: OrgRole | null | undefined): boolean {
  return can(prior, "manageEvents") && !can(next, "manageEvents");
}
export const revBackoff = (tries: number, test: boolean) => (test ? 400 : Math.min(3600000, 15000 * 2 ** Math.min(tries, 8)));

// Deliver one intent's outstanding items. `deliver` returns true on an acknowledged delivery.
export async function runIntent(intent: RevIntent, deliver: (it: RevItem) => Promise<boolean>): Promise<RevIntent> {
  for (const it of intent.items) {
    if (it.done) continue;
    let okd = false;
    try { okd = await deliver(it); } catch (e: any) { it.err = String(e?.message || e).slice(0, 80); }
    it.tries++;
    if (okd) { it.done = true; delete it.err; } else if (!it.err) it.err = "no-ack";
  }
  intent.tries++;
  return intent;
}
export function intentStatus(intents: RevIntent[]): { status: "complete" | "pending"; pending: { type: string; code: string; tries: number }[] } {
  const pending = intents.flatMap((i) => i.items.filter((x) => !x.done).map((x) => ({ type: x.type, code: x.code, tries: x.tries })));
  return { status: pending.length ? "pending" : "complete", pending };
}
