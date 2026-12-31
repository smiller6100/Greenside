// Phase 1 Organization integration tests — real Worker routes against the real Organization DO.
// Run: npx tsx worker/phase1_org_test.mts
// Covers: org creation, member lookup, invite/accept, the action-based role matrix enforced
// server-side, no-self-escalation, last-owner protection, two-step ownership transfer, cross-org
// isolation, the permanent test org (env=test) + reset guard, and the payment-ready plan seam.

import worker, { GolfRound, CourseCatalog, UserProfile, League, CupEvent, AccountCred, RateLimit, Organization } from "./index.ts";
import { DatabaseSync } from "node:sqlite";

let pass = 0, fail = 0;
const ok = (c: any, m: string) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };
const eq = (a: any, b: any, m: string) => ok(a === b, `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

// A.2f-F4 — the mock storage is now backed by REAL SQLite (node:sqlite) so SQLite-dependent behavior (the
// registration purge in a sandbox reset) executes for real instead of throwing on a KV-only fake. This
// mirrors the Durable Object SqlStorage API surface the code actually uses (sql.exec(...).toArray(),
// storage.transactionSync). The original behavioral assertions are unchanged; they now run on real SQL.
class FakeStorage {
  m = new Map<string, any>();
  _db: any = null;
  get sql() {
    if (!this._db) this._db = new DatabaseSync(":memory:");
    const db = this._db;
    return {
      exec(query: string, ...params: any[]) {
        const isSelect = /^\s*(SELECT|PRAGMA|WITH)/i.test(query);
        if (isSelect) { const rows = db.prepare(query).all(...params); return { toArray: () => rows }; }
        if (params.length) db.prepare(query).run(...params);
        else db.exec(query); // DDL / multi-statement / param-less mutation
        return { toArray: () => [] };
      },
    };
  }
  transactionSync<T>(fn: () => T): T {
    if (!this._db) this._db = new DatabaseSync(":memory:");
    const db = this._db;
    db.exec("BEGIN");
    try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { try { db.exec("ROLLBACK"); } catch { /* */ } throw e; }
  }
  async get(k: string) { const v = this.m.get(k); return v === undefined ? undefined : structuredClone(v); }
  async put(k: any, v?: any) { if (k && typeof k === "object") { for (const kk in k) this.m.set(kk, structuredClone(k[kk])); return; } this.m.set(k, structuredClone(v)); }
  async delete(k: string) { return this.m.delete(k); }
  async deleteAll() { this.m.clear(); }
  async list(o: any = {}) { const out = new Map(); for (const k of [...this.m.keys()].sort()) { if (!o.prefix || k.startsWith(o.prefix)) out.set(k, structuredClone(this.m.get(k))); } return out; }
  async setAlarm() {} async getAlarm() { return null; }
}
// blockConcurrencyWhile: the platform has it, and this stand-in already gives each object one request at a time (`locks` below).
class FakeState { constructor(public storage: FakeStorage, public id: any) {} async blockConcurrencyWhile<T>(f: () => Promise<T>): Promise<T> { return f(); } acceptWebSocket() {} getWebSockets() { return []; } }
function makeNamespace(DOClass: any, env: any) {
  const storages = new Map<string, FakeStorage>(); const locks = new Map<string, Promise<any>>();
  return {
    __storages: storages,
    idFromName(n: string) { const s = String(n); return { name: s, toString() { return s; } }; },
    get(id: any) {
      const key = id.toString(); if (!storages.has(key)) storages.set(key, new FakeStorage()); const storage = storages.get(key)!;
      return { fetch: (url: string, init?: any) => {
        const prev = locks.get(key) || Promise.resolve();
        const run = prev.then(async () => new DOClass(new FakeState(storage, id), env).fetch(new Request(url, init)));
        locks.set(key, run.catch(() => {})); return run;
      } };
    },
  };
}
function makeEnv() {
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null, COURSE_MGMT: "ga" };
  env.USER_PROFILE = makeNamespace(UserProfile, env); env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env); env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env); env.CUP_EVENT = makeNamespace(CupEvent, env);
  env.RATE_LIMIT = makeNamespace(RateLimit, env); env.ORG = makeNamespace(Organization, env);
  return env;
}
const pending: Promise<any>[] = [];
const ctx = { waitUntil(p: any) { pending.push(Promise.resolve(p).catch(() => {})); }, passThroughOnException() {} };
const drain = async () => { while (pending.length) { await Promise.allSettled(pending.splice(0)); } };
const call = (env: any, path: string, init?: any) => worker.fetch(new Request("https://gss.local" + path, init), env, ctx);
const post = (env: any, path: string, body: any, headers: any = {}) => call(env, path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const H = (a: any) => ({ "x-account-id": a.accountId, "x-account-secret": a.secret });
let n = 0;
const newAccount = async (env: any) => { const r: any = await (await post(env, "/api/account/signup", { username: "usr" + (n++), password: "hunter2" })).json(); if (!r.ok) throw new Error("signup failed: " + JSON.stringify(r)); return r; };

// =============================================================== create + view + member lookup
{
  const env = makeEnv();
  const owner = await newAccount(env);
  const cr: any = await (await post(env, "/api/org/create", { name: "Pinehurst Ops" }, H(owner))).json();
  ok(cr.ok && cr.orgId && cr.role === "owner", "org create → caller is owner");
  const get: any = await (await call(env, "/api/org/" + cr.orgId + "/get", { headers: H(owner) })).json();
  eq(get.org?.name, "Pinehurst Ops", "owner can view the org");
  eq(get.members?.[owner.accountId], "owner", "owner is recorded as owner");
  eq(get.org?.plan, "free", "payment-ready plan seam present (free), no payments wired");
  eq(get.org?.env, "prod", "real org is classified prod");
}

// =============================================================== invite / accept / role matrix
{
  const env = makeEnv();
  const owner = await newAccount(env); const staff = await newAccount(env);
  const cr: any = await (await post(env, "/api/org/create", { name: "Club" }, H(owner))).json();
  const org = cr.orgId;
  const inv: any = await (await post(env, "/api/org/" + org + "/invite", { role: "manager" }, H(owner))).json();
  ok(inv.ok && inv.code, "owner can mint a staff invite");
  const acc: any = await (await post(env, "/api/org/" + org + "/accept", { code: inv.code }, H(staff))).json();
  eq(acc.role, "manager", "invitee joins as manager");
  // Manager CAN add events, CANNOT edit branding or invite staff.
  ok((await (await post(env, "/api/org/" + org + "/outing", { name: "Spring Scramble" }, H(staff))).json()).ok, "manager can create events (manageEvents)");
  eq((await post(env, "/api/org/" + org + "/branding", { displayName: "x" }, H(staff))).status, 403, "manager cannot edit branding");
  eq((await post(env, "/api/org/" + org + "/invite", { role: "viewer" }, H(staff))).status, 403, "manager cannot invite staff");
  // A used invite code cannot be redeemed again.
  const other = await newAccount(env);
  ok(!(await (await post(env, "/api/org/" + org + "/accept", { code: inv.code }, H(other))).json()).ok, "used invite code is rejected");
}

// =============================================================== escalation + last-owner guards
{
  const env = makeEnv();
  const owner = await newAccount(env); const admin = await newAccount(env);
  const cr: any = await (await post(env, "/api/org/create", { name: "Guards" }, H(owner))).json(); const org = cr.orgId;
  const inv: any = await (await post(env, "/api/org/" + org + "/invite", { role: "admin" }, H(owner))).json();
  await post(env, "/api/org/" + org + "/accept", { code: inv.code }, H(admin));
  // Admin cannot invite an owner, cannot promote anyone to owner, cannot revoke the owner.
  eq((await post(env, "/api/org/" + org + "/invite", { role: "owner" }, H(admin))).status, 200, "invite endpoint returns 200 shell");
  ok(!(await (await post(env, "/api/org/" + org + "/invite", { role: "owner" }, H(admin))).json()).ok, "admin cannot mint an owner invite");
  eq((await post(env, "/api/org/" + org + "/setrole", { accountId: admin.accountId, newRole: "owner" }, H(admin))).status, 403, "admin cannot self-promote to owner");
  eq((await post(env, "/api/org/" + org + "/revoke", { accountId: owner.accountId }, H(admin))).status, 403, "admin cannot revoke the owner");
  // Owner cannot be removed while the last one.
  ok(!(await (await post(env, "/api/org/" + org + "/revoke", { accountId: owner.accountId }, H(owner))).json()).ok, "last owner cannot be removed");
}

// =============================================================== two-step ownership transfer
{
  const env = makeEnv();
  const owner = await newAccount(env); const heir = await newAccount(env);
  const cr: any = await (await post(env, "/api/org/create", { name: "Transfer" }, H(owner))).json(); const org = cr.orgId;
  const inv: any = await (await post(env, "/api/org/" + org + "/invite", { role: "admin" }, H(owner))).json();
  await post(env, "/api/org/" + org + "/accept", { code: inv.code }, H(heir));
  // Apply before acceptance must fail.
  await post(env, "/api/org/" + org + "/transfer-initiate", { toAccountId: heir.accountId }, H(owner));
  eq((await post(env, "/api/org/" + org + "/transfer-apply", {}, H(owner))).status, 403, "transfer cannot apply before target accepts");
  await post(env, "/api/org/" + org + "/transfer-accept", {}, H(heir));
  ok((await (await post(env, "/api/org/" + org + "/transfer-apply", {}, H(owner))).json()).ok, "owner applies the accepted transfer");
  const get: any = await (await call(env, "/api/org/" + org + "/get", { headers: H(heir) })).json();
  eq(get.members?.[heir.accountId], "owner", "heir is now owner");
  eq(get.members?.[owner.accountId], "admin", "former owner demoted to admin (never zero owners)");
}

// =============================================================== cross-org isolation
{
  const env = makeEnv();
  const a = await newAccount(env); const b = await newAccount(env);
  const orgA: any = await (await post(env, "/api/org/create", { name: "A" }, H(a))).json();
  await (await post(env, "/api/org/create", { name: "B" }, H(b))).json();
  // b is not a member of orgA → cannot view or manage it.
  eq((await call(env, "/api/org/" + orgA.orgId + "/get", { headers: H(b) })).status, 403, "non-member cannot view another org");
  eq((await post(env, "/api/org/" + orgA.orgId + "/outing", { name: "x" }, H(b))).status, 403, "non-member cannot manage another org");
}

// =============================================================== permanent test org + isolation/reset
{
  const env = makeEnv();
  const sam = await newAccount(env);
  const ensure: any = await (await post(env, "/api/admin/test-org", { ownerAccountId: sam.accountId }, { "x-admin-key": "ADMINKEY" })).json();
  ok(ensure.ok && ensure.orgId === "gss-test-club", "platform admin ensures the permanent test club");
  const get: any = await (await call(env, "/api/org/gss-test-club/get", { headers: H(sam) })).json();
  eq(get.org?.env, "test", "test club is classified test (immutable sandbox)");
  // An outing created under a test org inherits env=test in its index entry.
  await post(env, "/api/org/gss-test-club/outing", { name: "Sandbox Outing" }, H(sam));
  const get2: any = await (await call(env, "/api/org/gss-test-club/get", { headers: H(sam) })).json();
  eq(get2.events?.[0]?.env, "test", "test-org events inherit the test classification");
  // Reset is allowed on a TEST org…
  ok((await (await post(env, "/api/org/gss-test-club/reset", {}, H(sam))).json()).ok, "reset allowed on the test org");
  // …but refused on a real (prod) org.
  const real: any = await (await post(env, "/api/org/create", { name: "Real" }, H(sam))).json();
  eq((await post(env, "/api/org/" + real.orgId + "/reset", {}, H(sam))).status, 403, "reset refused on a prod org (server-enforced)");
  // Non-admin cannot ensure/own the test org via the admin route.
  eq((await post(env, "/api/admin/test-org", { ownerAccountId: sam.accountId }, {})).status, 401, "test-org ensure requires platform admin key");
}

// =============================================================== org-owned outings + board scoping
{
  const env = makeEnv();
  const a = await newAccount(env); const b = await newAccount(env);
  const orgA: any = await (await post(env, "/api/org/create", { name: "A Club" }, H(a))).json();
  const orgB: any = await (await post(env, "/api/org/create", { name: "B Club" }, H(b))).json();
  // Owner (manageEvents) can create an org outing; it's stamped + indexed.
  const out: any = await (await post(env, `/api/org/${orgA.orgId}/outing`, { name: "Member-Guest" }, H(a))).json();
  ok(out.ok && out.code && !out.adminToken, "org outing created WITHOUT distributing a coordinator token (org-owned management stays on the org layer)");
  const boardA: any = await (await call(env, `/api/org/${orgA.orgId}/board`, { headers: H(a) })).json();
  ok(boardA.ok && boardA.rounds.some((r: any) => r.code === out.code), "org board shows the org's own outing");
  // Cross-org isolation: B cannot see or open A's outing/board.
  eq((await call(env, `/api/org/${orgA.orgId}/board`, { headers: H(b) })).status, 403, "org A board is not visible to org B owner");
  eq((await call(env, `/api/org/${orgA.orgId}/outing/${out.code}`, { headers: H(b) })).status, 403, "org A outing is not viewable by org B owner");
  ok((await (await call(env, `/api/org/${orgA.orgId}/outing/${out.code}`, { headers: H(a) })).json()).ok, "org A owner can view its own outing");
  // B's board doesn't contain A's outing.
  const boardB: any = await (await call(env, `/api/org/${orgB.orgId}/board`, { headers: H(b) })).json();
  ok(boardB.ok && !boardB.rounds.some((r: any) => r.code === out.code), "org B board excludes org A's outing");
}

// =============================================================== manageEvents enforced at the resource
{
  const env = makeEnv();
  const owner = await newAccount(env); const viewer = await newAccount(env);
  const org: any = await (await post(env, "/api/org/create", { name: "Perm" }, H(owner))).json();
  const inv: any = await (await post(env, `/api/org/${org.orgId}/invite`, { role: "viewer" }, H(owner))).json();
  await post(env, `/api/org/${org.orgId}/accept`, { code: inv.code }, H(viewer));
  eq((await post(env, `/api/org/${org.orgId}/outing`, { name: "x" }, H(viewer))).status, 403, "viewer cannot create an org outing (enforced at the resource route)");
  // Revoke a manager and confirm the next privileged request is refused immediately.
  const mgr = await newAccount(env);
  const inv2: any = await (await post(env, `/api/org/${org.orgId}/invite`, { role: "manager" }, H(owner))).json();
  await post(env, `/api/org/${org.orgId}/accept`, { code: inv2.code }, H(mgr));
  ok((await (await post(env, `/api/org/${org.orgId}/outing`, { name: "ok" }, H(mgr))).json()).ok, "manager can create before revocation");
  await post(env, `/api/org/${org.orgId}/revoke`, { accountId: mgr.accountId }, H(owner));
  eq((await post(env, `/api/org/${org.orgId}/outing`, { name: "no" }, H(mgr))).status, 403, "revoked manager is refused on the very next request (no cached role)");
}

// =============================================================== test classification propagates to child resources
// (The near-course field board itself is backed by CourseCatalog's SQLite, which the in-memory harness
// doesn't model; its env filter + the skip-field-add-for-test path are verified on-runtime. Here we
// verify the enforceable property this harness CAN check: the env tag propagates to the actual outing
// state, which is what both isolation mechanisms key off.)
{
  const env = makeEnv();
  const sam = await newAccount(env);
  await post(env, "/api/admin/test-org", { ownerAccountId: sam.accountId }, { "x-admin-key": "ADMINKEY" });
  const testOut: any = await (await post(env, "/api/org/gss-test-club/outing", { name: "Sandbox" }, H(sam))).json();
  const tv: any = await (await call(env, `/api/org/gss-test-club/outing/${testOut.code}`, { headers: H(sam) })).json();
  eq(tv.state?.env, "test", "a test-org outing's state is stamped env=test (what the public-board filter and skip-index path key off)");
  // A real org's outing is stamped prod.
  const realOrg: any = await (await post(env, "/api/org/create", { name: "Real Club" }, H(sam))).json();
  const realOut: any = await (await post(env, `/api/org/${realOrg.orgId}/outing`, { name: "Real Outing" }, H(sam))).json();
  const rv: any = await (await call(env, `/api/org/${realOrg.orgId}/outing/${realOut.code}`, { headers: H(sam) })).json();
  eq(rv.state?.env, "prod", "a real org outing's state is stamped env=prod");
}

// =============================================================== legacy / independent outing still works
{
  const env = makeEnv();
  const r: any = await (await post(env, "/api/round", { name: "Buddies Trip" })).json();
  ok(r.code && r.adminToken, "independent /api/round still returns a code + per-outing organizer token (no org required)");
  const read = await call(env, `/api/round/${r.code}`);
  eq(read.status, 200, "an independent outing is readable by its code (public leaderboard)");
}

// =============================================================== multi-org account switches safely
{
  const env = makeEnv();
  const u = await newAccount(env);
  const o1: any = await (await post(env, "/api/org/create", { name: "One" }, H(u))).json();
  const o2: any = await (await post(env, "/api/org/create", { name: "Two" }, H(u))).json();
  const g1: any = await (await call(env, `/api/org/${o1.orgId}/get`, { headers: H(u) })).json();
  const g2: any = await (await call(env, `/api/org/${o2.orgId}/get`, { headers: H(u) })).json();
  eq(g1.org.name, "One", "member sees org One correctly"); eq(g2.org.name, "Two", "member sees org Two correctly");
  eq(g1.role, "owner", "role is per-org (One)"); eq(g2.role, "owner", "role is per-org (Two)");
}

// =============================================================== pilot mode restricts to the test club
{
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null, COURSE_MGMT: "pilot" };
  env.USER_PROFILE = makeNamespace(UserProfile, env); env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env); env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env); env.CUP_EVENT = makeNamespace(CupEvent, env);
  env.RATE_LIMIT = makeNamespace(RateLimit, env); env.ORG = makeNamespace(Organization, env);
  const owner = await newAccount(env);
  env.PLATFORM_OWNERS = owner.accountId; // this account is the platform owner
  // In pilot, an ordinary customer cannot create a production org…
  eq((await post(env, "/api/org/create", { name: "Nope" }, H(owner))).status, 403, "pilot mode blocks production org creation");
  // …but the platform owner can provision the test club, with no ADMIN_KEY, and operate it.
  const tc: any = await (await post(env, "/api/org/test-club", {}, H(owner))).json();
  ok(tc.ok && tc.orgId === "gss-test-club" && tc.created, "platform owner provisions the test club in pilot (account-authenticated, no ADMIN_KEY)");
  const g: any = await (await call(env, "/api/org/gss-test-club/get", { headers: H(owner) })).json();
  eq(g.org?.env, "test", "provisioned test club is env=test");
  // An invited test staffer gets their real permissions inside the pilot org.
  const staff = await newAccount(env);
  const inv: any = await (await post(env, "/api/org/gss-test-club/invite", { role: "manager" }, H(owner))).json();
  const acc: any = await (await post(env, "/api/org/gss-test-club/accept", { code: inv.code }, H(staff))).json();
  eq(acc.role, "manager", "invited pilot staff joins with real permissions");
  ok((await (await post(env, "/api/org/gss-test-club/outing", { name: "Sandbox" }, H(staff))).json()).ok, "pilot staff exercises real manageEvents permission");
  // A non-owner cannot provision/takeover the test club.
  eq((await post(env, "/api/org/test-club", {}, H(staff))).status, 403, "non-owner cannot provision the test club");
}

// =============================================================== owner-init is idempotent + owner-preserving
{
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null, COURSE_MGMT: "ga" };
  env.USER_PROFILE = makeNamespace(UserProfile, env); env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env); env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env); env.CUP_EVENT = makeNamespace(CupEvent, env);
  env.RATE_LIMIT = makeNamespace(RateLimit, env); env.ORG = makeNamespace(Organization, env);
  const owner1 = await newAccount(env); const owner2 = await newAccount(env);
  env.PLATFORM_OWNERS = `${owner1.accountId},${owner2.accountId}`;
  const first: any = await (await post(env, "/api/org/test-club", {}, H(owner1))).json();
  ok(first.created, "first provisioning creates the test club");
  const second: any = await (await post(env, "/api/org/test-club", {}, H(owner2))).json();
  ok(second.ok && !second.created, "re-provisioning by a different owner is idempotent (already exists)");
  const g: any = await (await call(env, "/api/org/gss-test-club/get", { headers: H(owner1) })).json();
  eq(g.members?.[owner1.accountId], "owner", "original owner is preserved");
  ok(!g.members?.[owner2.accountId], "re-provisioning did NOT silently add/replace the owner");
}

// =============================================================== reset clears references only, never prod resources
{
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null, COURSE_MGMT: "ga" };
  env.USER_PROFILE = makeNamespace(UserProfile, env); env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env); env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env); env.CUP_EVENT = makeNamespace(CupEvent, env);
  env.RATE_LIMIT = makeNamespace(RateLimit, env); env.ORG = makeNamespace(Organization, env);
  const owner = await newAccount(env); env.PLATFORM_OWNERS = owner.accountId;
  await post(env, "/api/org/test-club", {}, H(owner));
  // A real, independent prod round exists and must survive a sandbox reset untouched.
  const prod: any = await (await post(env, "/api/round", { name: "Real Round" })).json();
  // Inject a MALFORMED test-org index entry that references the prod round's code — directly into the
  // test org's storage (there is no public event-add route to abuse). Reset must still never touch it.
  const tstg: any = (env.ORG as any).__storages.get("gss-test-club");
  const evs: any[] = tstg.m.get("events") || [];
  tstg.m.set("events", [...evs, { type: "outing", code: prod.code, name: "malicious ref", env: "test", createdAt: Date.now() }]);
  // Reset the sandbox.
  ok((await (await post(env, "/api/org/gss-test-club/reset", {}, H(owner))).json()).ok, "sandbox reset succeeds");
  const g: any = await (await call(env, "/api/org/gss-test-club/get", { headers: H(owner) })).json();
  eq(g.events?.length, 0, "reset clears the test org's event index (references only)");
  const stillThere = await call(env, `/api/round/${prod.code}`);
  eq(stillThere.status, 200, "the referenced PROD round is untouched by reset (reset deletes no child resources)");
}

// =============================================================== revocation denies the next board poll (polling transport)
{
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null, COURSE_MGMT: "ga" };
  env.USER_PROFILE = makeNamespace(UserProfile, env); env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env); env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env); env.CUP_EVENT = makeNamespace(CupEvent, env);
  env.RATE_LIMIT = makeNamespace(RateLimit, env); env.ORG = makeNamespace(Organization, env);
  const owner = await newAccount(env); const staff = await newAccount(env);
  const org: any = await (await post(env, "/api/org/create", { name: "Board Co" }, H(owner))).json();
  const inv: any = await (await post(env, `/api/org/${org.orgId}/invite`, { role: "manager" }, H(owner))).json();
  await post(env, `/api/org/${org.orgId}/accept`, { code: inv.code }, H(staff));
  eq((await call(env, `/api/org/${org.orgId}/board`, { headers: H(staff) })).status, 200, "staff can poll the board before revocation");
  await post(env, `/api/org/${org.orgId}/revoke`, { accountId: staff.accountId }, H(owner));
  eq((await call(env, `/api/org/${org.orgId}/board`, { headers: H(staff) })).status, 403, "the very next board poll after revocation is denied (board is request/poll-based, re-authorized each call)");
}

// =============================================================== account history: sandbox isolation (finding 1)
{
  const env = makeEnv();
  const owner = await newAccount(env); env.PLATFORM_OWNERS = owner.accountId;
  await post(env, "/api/org/test-club", {}, H(owner));
  // A REAL account (the owner) plays a sandbox outing and a real independent round.
  const testOut: any = await (await post(env, "/api/org/gss-test-club/outing", { name: "Sandbox" }, H(owner))).json();
  const prod: any = await (await post(env, "/api/round", { name: "Real Round" })).json();
  // B-03 — a managed (outing) round can only attach to a personal account that holds a VERIFIED slot. Set up
  // registration and have staff claim a slot for the owner, so the sandbox round is a legitimate participation.
  await post(env, `/api/org/gss-test-club/outing/${testOut.code}/registration`, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off" } }, H(owner));
  await post(env, `/api/org/gss-test-club/outing/${testOut.code}/registrations`, { action: "create", kind: "team", teamName: "Aces", golfers: ["Ann Rivera", "Bo Kim", "Cy Patel", "Di Brooks"].map((n) => ({ name: n })), opId: "pa-sandbox-01" }, H(owner));
  const scj: any = await (await call(env, `/api/org/gss-test-club/outing/${testOut.code}/scoring`, { headers: H(owner) })).json();
  await post(env, `/api/org/gss-test-club/outing/${testOut.code}/scoring/claim-slot`, { golferId: scj.members[0].golferId, accountId: owner.accountId }, H(owner));
  // Save both to the real account. The server resolves env authoritatively — the client value is ignored.
  await call(env, "/api/account/round", { method: "PUT", headers: { ...H(owner), "content-type": "application/json" }, body: JSON.stringify({ code: testOut.code, endedAt: 1, env: "prod" /* client lies */ }) });
  await call(env, "/api/account/round", { method: "PUT", headers: { ...H(owner), "content-type": "application/json" }, body: JSON.stringify({ code: prod.code, endedAt: 2 }) });
  const me: any = await (await call(env, "/api/account/me", { headers: H(owner) })).json();
  ok(me.rounds?.some((r: any) => r.code === prod.code), "real round appears in production account history");
  ok(!me.rounds?.some((r: any) => r.code === testOut.code), "sandbox round is EXCLUDED from production history/stats (even though the client claimed env=prod)");
  ok(me.testRounds?.some((r: any) => r.code === testOut.code), "sandbox round is kept in a separate testRounds namespace");
}

// =============================================================== GolfRound coordinator fail-closed (findings 2/5)
{
  const env = makeEnv();
  const mkRound = async (code: string, body: any) => { const s = env.GOLF_ROUND.get(env.GOLF_ROUND.idFromName(code)); await s.fetch("https://do/init", { method: "POST", body: JSON.stringify(body) }); return s; };
  const ws = () => ({ sent: [] as any[], send() {}, serializeAttachment() {}, deserializeAttachment() { return null; } });
  const read = async (s: any) => await (await s.fetch("https://do/", { method: "GET" })).json();
  // Org-owned round with a coordinator token that NO client holds: coordinator action with no/old token fails closed.
  const sOrg = await mkRound("ORGRND", { code: "ORGRND", adminToken: "SECRET", orgId: "o1", players: [], formats: { net: true } });
  const orgObj = new GolfRound(new FakeState((env.GOLF_ROUND as any).__storages.get("ORGRND"), { toString: () => "ORGRND" }) as any, env);
  await orgObj.webSocketMessage(ws() as any, JSON.stringify({ type: "setRules", handicapMode: "gross" })); // no token
  eq((await read(sOrg)).handicapMode, undefined, "org-owned coordinator action WITHOUT the token is refused (fail closed)");
  // Independent round with NO admin token: legacy fail-open preserved (casual open editing still works).
  const sInd = await mkRound("INDRND", { code: "INDRND", players: [], formats: { net: true } }); // no adminToken, no orgId
  const indObj = new GolfRound(new FakeState((env.GOLF_ROUND as any).__storages.get("INDRND"), { toString: () => "INDRND" }) as any, env);
  await indObj.webSocketMessage(ws() as any, JSON.stringify({ type: "setRules", handicapMode: "gross" }));
  eq((await read(sInd)).handicapMode, "gross", "independent/casual round WITHOUT a stored token keeps legacy behavior (allowed)");
}

// =============================================================== event-index integrity at consumption (finding 6)
{
  const env = makeEnv();
  const owner = await newAccount(env);
  const org: any = await (await post(env, "/api/org/create", { name: "Idx Co" }, H(owner))).json();
  // Directly inject FALSE index entries: a nonexistent code, and a foreign prod round owned by nobody/other.
  const foreign: any = await (await post(env, "/api/round", { name: "Foreign" })).json(); // prod, orgId=null
  const stg: any = (env.ORG as any).__storages.get(org.orgId);
  stg.m.set("events", [
    { type: "outing", code: "NOPE99", name: "ghost", env: "prod", createdAt: Date.now() },
    { type: "outing", code: foreign.code, name: "not ours", env: "prod", createdAt: Date.now() },
  ]);
  const board: any = await (await call(env, `/api/org/${org.orgId}/board`, { headers: H(owner) })).json();
  eq(board.rounds.length, 0, "board drops a nonexistent ref AND a foreign round the org doesn't actually own (ownership is NOT inferred from the index)");
  eq((await call(env, `/api/org/${org.orgId}/outing/${foreign.code}`, { headers: H(owner) })).status, 403, "viewing a falsely-indexed foreign outing is refused (resource orgId check)");
}

// =============================================================== rate-limiter alarm reclaims idle buckets (finding 7)
{
  const stg = new FakeStorage();
  const rl = new RateLimit(new FakeState(stg, { toString: () => "bucket1" }) as any, {} as any);
  await rl.fetch(new Request("https://do/hit", { method: "POST", body: JSON.stringify({ windowMs: 50, max: 5 }) }));
  ok(stg.m.has("rl"), "a hit stores bounded bucket state");
  await new Promise((r) => setTimeout(r, 70)); // let the (accelerated 50ms) window elapse
  await (rl as any).alarm();
  ok(!stg.m.has("rl"), "the alarm reclaims the idle bucket once its window has elapsed (storage stays bounded)");
}

// =============================================================== feature flag defaults closed
{
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null }; // no COURSE_MGMT
  env.USER_PROFILE = makeNamespace(UserProfile, env); env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env); env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env); env.CUP_EVENT = makeNamespace(CupEvent, env);
  env.RATE_LIMIT = makeNamespace(RateLimit, env); env.ORG = makeNamespace(Organization, env);
  const u = await newAccount(env);
  eq((await post(env, "/api/org/create", { name: "x" }, H(u))).status, 503, "org routes are dark when COURSE_MGMT flag is off (controlled rollout)");
}

// =============================================================== existing Ryder Cup regression (unchanged)
{
  const env = makeEnv();
  // A quick smoke that the account+org additions didn't disturb a basic account flow.
  const u = await newAccount(env);
  eq((await call(env, "/api/account/me", { headers: H(u) })).status, 200, "account flow still works alongside orgs");
}

console.log(`\nPhase 1 org: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
