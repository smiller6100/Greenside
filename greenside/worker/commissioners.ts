// [COMMISH] Commissioner roles for Ryder Cups and leagues (owner requirements O5-02, O5-03, O5-04).
//
// One small, pure module (no storage, no network) that every event type uses to answer "who runs this event?".
// The Durable Objects stay the gate: they load the event's commissioner list, call these functions, and persist.
//
// Model
//   • A commissioner is a GS2 ACCOUNT (never a device secret). Each event keeps `commissioners`: one entry per
//     account, with a public random `cid`, a display name, a role, when and by whom it was granted.
//   • Roles: "lead" (exactly one — the creator, until they hand it over) and "co" (co-commissioners).
//       lead → edit settings, appoint, remove a co-commissioner, hand over the lead
//       co   → edit settings, appoint, step down
//     Nobody can remove the lead, and the lead can't step down; the lead role moves only by an explicit
//     hand-over (`transferLead`) or the documented site-operator recovery (`recoverLead`). So an event can
//     never be left without a commissioner.
//   • Legacy events (created before accounts governed, `commissioners` empty) keep their shared admin secret
//     ONLY until the current holder signs in and claims it (`seedFromLegacy`): that account becomes the sole
//     (lead) commissioner and from then on the secret grants nothing.
//   • What a role does NOT grant: being a commissioner is never golfer, captain, group-scorer or course-staff
//     authority. In particular it never lets anyone edit another golfer's individual statistics during play;
//     the event types keep that rule where they check stats.
//
// Layering (COURSE-COMP, course-managed competitions): a facility-owned event can add its own roles without
// touching this logic — add a capability list to ROLE_CAPS (e.g. ROLE_CAPS.facility_staff) and register a
// resolver with addRoleResolver((ev, acct) => ev.facility && <staff check> ? "facility_staff" : null).
// isCommissioner()/can() then consult it after the account roles below.

export type CommishRole = "lead" | "co";
export const COMMISH_ROLES: readonly CommishRole[] = ["lead", "co"];
export type Capability = "settings" | "appoint" | "remove" | "transfer" | "stepDown";
export const ROLE_CAPS: Record<string, readonly Capability[]> = {
  lead: ["settings", "appoint", "remove", "transfer"],
  co: ["settings", "appoint", "stepDown"],
};
export const ROLE_LABEL: Record<string, string> = { lead: "Lead commissioner", co: "Commissioner" };
export const COMMISH_MAX = 8;
export const COMMISH_INVITE_TTL = 72 * 3600000;

export type Commissioner = { cid: string; acct: string; name: string; role: CommishRole; since: number; by: string };
export type CommishEvent = { commissioners?: Commissioner[] | null; facility?: unknown };
export type RoleAuditEntry = { ts: number; op: string; by: string; byName: string; cid?: string; name?: string; detail?: string };
export type CommishInvite = { token: string; createdAt: number; by: string };

type Resolver = (ev: CommishEvent, acct: string) => string | null;
const resolvers: Resolver[] = [];
/** COURSE-COMP hook: an extra role source (e.g. facility staff). Return a ROLE_CAPS key or null. */
export function addRoleResolver(r: Resolver): void { resolvers.push(r); }

export const ACCT_ID_RE = /^[A-Za-z0-9_]{1,19}$/;
const rnd = (n = 10) => { const b = crypto.getRandomValues(new Uint8Array(n)); let o = ""; for (const x of b) o += (x % 36).toString(36); return o; };
export const mintCommishToken = (): string => crypto.randomUUID();
const cleanName = (s: unknown) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 40) || "Commissioner";

/** Constant-time secret compare (length leak only). */
export function sameSecret(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string" || !a || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const listOf = (ev: CommishEvent | null | undefined): Commissioner[] => (Array.isArray(ev?.commissioners) ? ev!.commissioners! : []);
/** Accounts govern once at least one commissioner account exists; before that the event is in legacy mode. */
export const accountsGovern = (ev: CommishEvent | null | undefined): boolean => listOf(ev).length > 0;
export const leadOf = (ev: CommishEvent | null | undefined): Commissioner | null => listOf(ev).find((c) => c.role === "lead") || null;
export const entryOf = (ev: CommishEvent | null | undefined, acct: string): Commissioner | null => (acct ? listOf(ev).find((c) => c.acct === acct) || null : null);

export function roleOf(ev: CommishEvent | null | undefined, acct: string): string | null {
  const e = entryOf(ev, acct); if (e) return e.role;
  if (!ev || !acct) return null;
  for (const r of resolvers) { const x = r(ev, acct); if (x && ROLE_CAPS[x]) return x; }
  return null;
}
export const isCommissioner = (ev: CommishEvent | null | undefined, acct: string): boolean => !!roleOf(ev, acct);
export function can(ev: CommishEvent | null | undefined, acct: string, cap: Capability): boolean {
  const r = roleOf(ev, acct); return !!r && (ROLE_CAPS[r] || []).includes(cap);
}

/** Which account owns this commissioner credential (and is still a commissioner)? "" when none. */
export function tokenOwner(ev: CommishEvent | null | undefined, tokens: Record<string, string> | null | undefined, token: unknown): string {
  if (!token || !tokens) return "";
  let hit = "";
  for (const acct of Object.keys(tokens)) if (sameSecret(token, tokens[acct])) hit = acct;
  return hit && entryOf(ev, hit) ? hit : "";
}

export type Outcome = { ok: true; list: Commissioner[]; entry?: Commissioner; audit: RoleAuditEntry } | { ok: false; error: string; message: string };
const refuse = (error: string, message: string): Outcome => ({ ok: false, error, message });
const MSG = {
  notCommish: "Only a commissioner can do that.",
  leadOnly: "Only the lead commissioner can do that.",
  already: "They're already a commissioner.",
  full: `An event can have up to ${COMMISH_MAX} commissioners.`,
  last: "An event always needs a commissioner. Hand over the lead to another commissioner first.",
  lead: "The lead commissioner can't be removed. The lead can hand over the role first.",
  missing: "That person isn't a commissioner.",
};

/** Seed for a new event (creator) or the legacy migration (the current admin-secret holder signs in). */
export function seedLead(acct: string, name: string, now: number, how: "create" | "migrate"): Outcome {
  const entry: Commissioner = { cid: rnd(), acct, name: cleanName(name), role: "lead", since: now, by: how === "create" ? "creator" : "legacy-admin" };
  return { ok: true, list: [entry], entry, audit: { ts: now, op: how === "create" ? "commish.create" : "commish.migrate", by: entry.cid, byName: entry.name, cid: entry.cid, name: entry.name } };
}

export function appoint(ev: CommishEvent, actorAcct: string, target: { acct: string; name: string }, now: number, via = "appoint"): Outcome {
  const actor = entryOf(ev, actorAcct);
  if (!actor || !can(ev, actorAcct, "appoint")) return refuse("not-commissioner", MSG.notCommish);
  if (!ACCT_ID_RE.test(target.acct)) return refuse("bad-account", "That golfer needs a GS2 account to be a commissioner.");
  const list = listOf(ev);
  if (list.some((c) => c.acct === target.acct)) return refuse("already", MSG.already);
  if (list.length >= COMMISH_MAX) return refuse("full", MSG.full);
  const entry: Commissioner = { cid: rnd(), acct: target.acct, name: cleanName(target.name), role: "co", since: now, by: actor.cid };
  return { ok: true, list: [...list, entry], entry, audit: { ts: now, op: via === "invite" ? "commish.accept" : "commish.appoint", by: actor.cid, byName: actor.name, cid: entry.cid, name: entry.name } };
}

export function remove(ev: CommishEvent, actorAcct: string, cid: string, now: number): Outcome {
  const actor = entryOf(ev, actorAcct); const list = listOf(ev);
  const t = list.find((c) => c.cid === cid);
  if (!actor) return refuse("not-commissioner", MSG.notCommish);
  if (!t) return refuse("missing", MSG.missing);
  if (t.acct === actorAcct) return leave(ev, actorAcct, now);
  if (!can(ev, actorAcct, "remove")) return refuse("lead-only", MSG.leadOnly);
  if (t.role === "lead") return refuse("lead", MSG.lead);
  if (list.length <= 1) return refuse("last-commissioner", MSG.last);
  return { ok: true, list: list.filter((c) => c.cid !== cid), entry: t, audit: { ts: now, op: "commish.remove", by: actor.cid, byName: actor.name, cid: t.cid, name: t.name } };
}

export function leave(ev: CommishEvent, actorAcct: string, now: number): Outcome {
  const actor = entryOf(ev, actorAcct); const list = listOf(ev);
  if (!actor) return refuse("not-commissioner", MSG.notCommish);
  if (list.length <= 1) return refuse("last-commissioner", MSG.last);
  if (actor.role === "lead") return refuse("lead-transfer-first", MSG.last);
  return { ok: true, list: list.filter((c) => c.cid !== actor.cid), entry: actor, audit: { ts: now, op: "commish.leave", by: actor.cid, byName: actor.name, cid: actor.cid, name: actor.name } };
}

export function transferLead(ev: CommishEvent, actorAcct: string, cid: string, now: number): Outcome {
  const actor = entryOf(ev, actorAcct); const list = listOf(ev);
  if (!actor) return refuse("not-commissioner", MSG.notCommish);
  if (!can(ev, actorAcct, "transfer")) return refuse("lead-only", MSG.leadOnly);
  const t = list.find((c) => c.cid === cid);
  if (!t) return refuse("missing", MSG.missing);
  if (t.cid === actor.cid) return refuse("already", "You're already the lead commissioner.");
  const next = list.map((c) => (c.cid === t.cid ? { ...c, role: "lead" as const } : c.role === "lead" ? { ...c, role: "co" as const } : c));
  return { ok: true, list: next, entry: t, audit: { ts: now, op: "commish.transfer", by: actor.cid, byName: actor.name, cid: t.cid, name: t.name } };
}

/** Documented recovery (site operator, ADMIN_KEY, reason required): make `acct` the lead. Existing entries are kept;
 *  the previous lead becomes a co-commissioner. Used only when the lead's account is lost. */
export function recoverLead(ev: CommishEvent, acct: string, name: string, now: number, reason: string): Outcome {
  if (!ACCT_ID_RE.test(acct)) return refuse("bad-account", "Not a GS2 account id.");
  if (!String(reason || "").trim()) return refuse("reason-required", "A recovery needs a reason.");
  const list = listOf(ev).map((c) => (c.role === "lead" ? { ...c, role: "co" as const } : c));
  let entry = list.find((c) => c.acct === acct);
  let next: Commissioner[];
  if (entry) { next = list.map((c) => (c.acct === acct ? { ...c, role: "lead" as const } : c)); entry = { ...entry, role: "lead" }; }
  else { entry = { cid: rnd(), acct, name: cleanName(name), role: "lead", since: now, by: "site-recovery" }; next = [...list, entry]; }
  return { ok: true, list: next, entry, audit: { ts: now, op: "commish.recover", by: "site", byName: "GS2 support", cid: entry.cid, name: entry.name, detail: String(reason).trim().slice(0, 140) } };
}

// ---- co-commissioner invite (one link at a time, single use, 72 h, accepted only by a signed-in account) ----
export const newCommishInvite = (byCid: string, now: number): CommishInvite => ({ token: mintCommishToken().replace(/-/g, ""), createdAt: now, by: byCid });
export function inviteCheck(inv: CommishInvite | null | undefined, given: unknown, now: number, ttl = COMMISH_INVITE_TTL): "ok" | "bad" | "expired" {
  if (!inv || !sameSecret(given, inv.token)) return "bad";
  return now - (inv.createdAt || 0) > ttl ? "expired" : "ok";
}

/** Public projection (Cup broadcast). Account ids are already public in a Cup's roster ("acct_<id>"). */
export const publicList = (ev: CommishEvent) => listOf(ev).map(({ cid, acct, name, role, since }) => ({ cid, acct, name, role, since }));
export const pushAudit = <T>(arr: T[] | undefined, e: T, cap = 100): T[] => [...(arr || []), e].slice(-cap);
