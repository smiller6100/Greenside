/// <reference types="@cloudflare/workers-types" />

// Organization authorization + test-data isolation FOUNDATIONS (Phase 0). Pure logic only — no
// Durable Object, no routes, no UI (those are Phase 1, separately authorized). This defines the
// role/permission model the Org DO will enforce and the environment classification that keeps
// sandbox data from contaminating real data.
//
// Authorization is ACTION-based: an explicit action→roles table, not a numeric role-rank comparison.
// Adding a capability therefore can't silently widen some other role's powers (ChatGPT §5).

export type OrgRole = "owner" | "admin" | "manager" | "proshop" | "starter" | "ranger" | "superintendent" | "viewer";

export type OrgAction =
  | "view"               // see dashboards / boards; registration counts, names and status (NO contact PII)
  | "runBoard"           // the club's screens: display link, course on the displays, shared rounds, the test simulation
  | "checkIn"            // tick a golfer in at the desk or the first tee
  | "runField"           // the course while it is played: where groups are, a group contacted or seen
  | "manageEvents"       // create/edit outings, leagues, tournaments; configure/cancel/promote/correct/delete registrations
  | "viewContact"        // see registrant contact PII (email/phone) and export registration data (A.2)
  | "editBranding"
  | "editCourse"         // the shared scorecard of a course GS2 gave this club access to
  | "setCourse"          // that course as it is today: pins, closures, carts, conditions, the crew's tasks (worker/courseToday.ts)
  | "manageStaff"        // invite / revoke staff (not owners)
  | "transferOwnership";

// Explicit capability table: each action lists exactly the roles that hold it. Owner is listed
// where it applies rather than via an implicit "owner can do anything", so no power leaks in by
// default. Enforced server-side AT THE RESOURCE; the client only hides controls.
const PERMISSIONS: Record<OrgAction, ReadonlyArray<OrgRole>> = {
  view:              ["owner", "admin", "manager", "proshop", "starter", "ranger", "superintendent", "viewer"],
  runBoard:          ["owner", "admin", "manager", "proshop"],
  checkIn:           ["owner", "admin", "manager", "proshop", "starter"],
  runField:          ["owner", "admin", "manager", "proshop", "starter", "ranger"],
  manageEvents:      ["owner", "admin", "manager"],
  // Contact PII + registration export (A.2). Intentionally the SAME role set as manageEvents, per the
  // A.2 design review ("manageEvents for contact access and export"). It is listed as its OWN action
  // (not folded into manageEvents) so a reader/reviewer sees contact access is least-privilege: an
  // ordinary `view` role — notably proshop and viewer — never sees email/phone or can export. Kept as a
  // distinct entry so it can be narrowed later without touching event-management powers.
  viewContact:       ["owner", "admin", "manager"],
  editBranding:      ["owner", "admin"],
  // The shared scorecard of a course GS2 gave this club access to (worker/courseAccess.ts). The role alone opens no course.
  editCourse:        ["owner", "admin"],
  setCourse:         ["owner", "admin", "manager", "proshop", "superintendent"],
  manageStaff:       ["owner", "admin"],
  transferOwnership: ["owner"],
};

export function can(role: OrgRole | null | undefined, action: OrgAction): boolean {
  if (!role) return false;
  return PERMISSIONS[action].includes(role);
}

// Membership the Org DO is authoritative for. UserProfile keeps only a convenience copy, which must
// NEVER authorize — every management request reads the role from the Org DO, with no cached role
// assertion that could let revoked staff retain access (ChatGPT §5, lines 58–60).
export type OrgMembership = { accountId: string; role: OrgRole };

// ---- Guards (invariants the Org DO must hold, as pure checks) ----------------------------------

// Only an owner may grant or remove the owner role; an admin can manage non-owner staff but cannot
// escalate itself or anyone to owner (ChatGPT line 99). Returns whether `actorRole` may set a target
// from `targetCurrentRole` to `targetNewRole`.
export function canChangeRole(actorRole: OrgRole, targetCurrentRole: OrgRole, targetNewRole: OrgRole): boolean {
  if (targetNewRole === "owner" || targetCurrentRole === "owner") return actorRole === "owner";
  return can(actorRole, "manageStaff");
}

// An org must always keep ≥1 owner: the last owner can never be removed or demoted.
export function wouldRemoveLastOwner(members: OrgMembership[], targetAccountId: string): boolean {
  const owners = members.filter((m) => m.role === "owner");
  return owners.length === 1 && owners[0].accountId === targetAccountId;
}

// Ownership transfer is a two-step, owner-initiated, target-accepted swap (never one-click, never
// zero-owner). Validates the final apply step.
export function canApplyOwnershipTransfer(actorRole: OrgRole, targetAccepted: boolean): boolean {
  return actorRole === "owner" && targetAccepted === true;
}

// ---- Environment classification + isolation ----------------------------------------------------
// Every org / competition / session / round record carries an explicit environment tag so the
// permanent sandbox ("GSS Test Golf Club") can exercise real production logic without its data ever
// mixing into real stats, handicaps, public leaderboards, clubhouse boards, analytics or AutoMapper
// datasets. Isolation is enforced SERVER-SIDE, not by UI filtering.
export type EnvClass = "test" | "prod";
export function normEnv(v: unknown): EnvClass { return v === "test" ? "test" : "prod"; }
export function isTest(rec: { env?: unknown } | null | undefined): boolean { return !!rec && normEnv(rec.env) === "test"; }

// Any read/aggregation feeding real surfaces must drop sandbox records. Server-side filter.
export function excludeTest<T extends { env?: unknown }>(records: T[]): T[] {
  return records.filter((r) => normEnv(r.env) === "prod");
}

// A destructive test-reset must only ever touch test-classified resources — guard before any delete.
export function assertTestResource(rec: { env?: unknown } | null | undefined): boolean {
  return isTest(rec);
}

// Prevent a test competition from being silently converted into a real one (which would leak sandbox
// scores into real stats). Reclassification across environments is refused via this path.
export function canReclassify(from: EnvClass, to: EnvClass): boolean {
  return from === to;
}
