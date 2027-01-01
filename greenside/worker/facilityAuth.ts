/// <reference types="@cloudflare/workers-types" />
// COURSE-COMP — who OWNS a competition, and whether a course's staff may run it.
//
// Owner requirements O5-06..O5-11: a competition is either GOLFER-ORGANIZED (private: a league, tournament or Ryder
// Cup a golfer sets up for friends) or COURSE-ORGANIZED (run by a facility's staff from Course Management). Choosing
// a golf course for a private event NEVER gives that facility any rights over it: facility rights come only from an
// explicit, server-set owner marker `{ kind: "facility", facilityId }` written when staff create the event through
// the facility routes (worker/facilityRoutes.ts). Nothing here infers ownership from a course name, catalog id or
// coordinates.
//
// This module is deliberately small and pure (plus one read of the Org DO) so it composes with the commissioner
// check owned by another workstream:
//
//     authorized = isCommissioner(...)  OR  facilityStaffAuthorized(owner, facilityId, member, action)
//
// Existing records carry no marker. `ownerOf` defaults them to their CURRENT ownership: Leagues and Ryder Cups were
// always golfer-created (private), tournaments were always created by a club (`orgId`), so a missing marker never
// changes who can run an event.
import { can, type OrgAction, type OrgRole } from "./org.ts";

export type CompOwner = { kind: "golfer"; accountId?: string | null } | { kind: "facility"; facilityId: string };
export type CompKind = "league" | "cup" | "tournament";

const ORG_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// Normalize a stored/declared owner. Anything that isn't a well-formed facility marker is golfer-owned (private).
export function normOwner(raw: unknown): CompOwner {
  const o: any = raw && typeof raw === "object" ? raw : null;
  if (o && o.kind === "facility" && typeof o.facilityId === "string" && ORG_ID_RE.test(o.facilityId)) return { kind: "facility", facilityId: o.facilityId };
  const acct = o && o.kind === "golfer" && typeof o.accountId === "string" && o.accountId ? o.accountId.slice(0, 80) : null;
  return { kind: "golfer", accountId: acct };
}

// The owner of a stored record, with the migration default applied. Tournaments: a record with an `orgId` and no
// marker is the club's (that is how every tournament so far was created); one created by a golfer carries an
// explicit golfer marker and no orgId.
export function ownerOf(kind: CompKind, rec: { owner?: unknown; orgId?: unknown } | null | undefined): CompOwner {
  if (rec && rec.owner) return normOwner(rec.owner);
  if (kind === "tournament" && rec && typeof rec.orgId === "string" && ORG_ID_RE.test(rec.orgId)) return { kind: "facility", facilityId: rec.orgId };
  return { kind: "golfer", accountId: null };
}

export const facilityOwner = (facilityId: string): CompOwner => ({ kind: "facility", facilityId });
export const golferOwner = (accountId: string): CompOwner => ({ kind: "golfer", accountId });
export const isFacilityOwned = (o: CompOwner, facilityId?: string) => o.kind === "facility" && (facilityId == null || o.facilityId === facilityId);

// Only the facts a client may see (never the golfer's account id).
export function publicOwner(o: CompOwner): { kind: "golfer" | "facility"; facilityId?: string } {
  return o.kind === "facility" ? { kind: "facility", facilityId: o.facilityId } : { kind: "golfer" };
}

// The live staff membership of an account in a facility (authoritative, read from the Org DO on every call; no cache).
export type FacilityMember = { role: OrgRole | null; env: string; name?: string; /** the club's latest staff change that took course editing away (worker/courseAccess.ts) */ courseRev?: number };
export async function facilityMember(env: any, facilityId: string, accountId: string): Promise<FacilityMember | null> {
  if (!env?.ORG || !ORG_ID_RE.test(facilityId) || !accountId) return null;
  try {
    const m: any = await (await env.ORG.get(env.ORG.idFromName(facilityId)).fetch(`https://do/meta?accountId=${encodeURIComponent(accountId)}`)).json();
    if (!m || !m.ok) return null;
    return { role: (m.role || null) as OrgRole | null, env: String(m.env || "prod"), name: m.name ? String(m.name) : undefined, courseRev: Number(m.courseRev) || 0 };
  } catch { return null; }
}

// The decision, pure. A facility's staff may act on an event only when ALL hold:
//   - the event is facility-owned, by THIS facility (a private event is refused whatever course it is played on);
//   - the account holds a live role in that facility that grants `action`;
//   - the event's environment matches the facility's (GSS Test Golf Club data never crosses into real data).
export function facilityStaffDecision(owner: CompOwner, facilityId: string, eventEnv: string, member: FacilityMember | null, action: OrgAction): { ok: true } | { ok: false; error: string; status: number } {
  if (owner.kind !== "facility") return { ok: false, error: "private-event", status: 403 };
  if (owner.facilityId !== facilityId) return { ok: false, error: "other-facility", status: 403 };
  if (!member || !member.role) return { ok: false, error: "not-a-member", status: 403 };
  if (!can(member.role, action)) return { ok: false, error: "forbidden", status: 403 };
  if (String(member.env || "prod") !== String(eventEnv || "prod")) return { ok: false, error: "env", status: 403 };
  return { ok: true };
}

// Composition point with the commissioner check (owned elsewhere): either path authorizes.
export function organizerAuthorized(commissioner: boolean, facility: { ok: boolean } | null | undefined): boolean {
  return !!commissioner || !!(facility && facility.ok);
}

// A golfer-organized tournament's organizer: the creating account (co-organizers come from the commissioner module).
// The record stores a one-way KEY of the account id, never the id itself: the round state is readable by anyone
// holding the code (and is broadcast to scoring phones), so the organizer's account id must not travel with it.
export async function organizerKey(accountId: string | null | undefined): Promise<string> {
  if (!accountId) return "";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("gs2-organizer:" + accountId));
  return "k:" + [...new Uint8Array(d)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
}
export function golferOrganizer(owner: CompOwner, key: string | null | undefined): boolean {
  return owner.kind === "golfer" && !!owner.accountId && !!key && owner.accountId === key;
}
