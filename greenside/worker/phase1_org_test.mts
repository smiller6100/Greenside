// Phase 1 Organization integration tests — real Worker routes against the real Organization DO.
// Run: npx tsx worker/phase1_org_test.mts
// Covers: org creation, member lookup, invite/accept, the action-based role matrix enforced
// server-side, no-self-escalation, last-owner protection, two-step ownership transfer, cross-org
// isolation, the permanent test org (env=test) + reset guard, and the payment-ready plan seam.

import worker, { GolfRound, CourseCatalog, UserProfile, League, CupEvent, AccountCred, RateLimit, Organization } from "./index.ts";

let pass = 0, fail = 0;
const ok = (c: any, m: string) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };
const eq = (a: any, b: any, m: string) => ok(a === b, `${m} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

class FakeStorage {
  m = new Map<string, any>();
  async get(k: string) { const v = this.m.get(k); return v === undefined ? undefined : structuredClone(v); }
  async put(k: any, v?: any) { if (k && typeof k === "object") { for (const kk in k) this.m.set(kk, structuredClone(k[kk])); return; } this.m.set(k, structuredClone(v)); }
  async delete(k: string) { return this.m.delete(k); }
  async deleteAll() { this.m.clear(); }
  async list(o: any = {}) { const out = new Map(); for (const k of [...this.m.keys()].sort()) { if (!o.prefix || k.startsWith(o.prefix)) out.set(k, structuredClone(this.m.get(k))); } return out; }
  async setAlarm() {} async getAlarm() { return null; }
}
class FakeState { constructor(public storage: FakeStorage, public id: any) {} acceptWebSocket() {} getWebSockets() { return []; } }
function makeNamespace(DOClass: any, env: any) {
  const storages = new Map<string, FakeStorage>(); const locks = new Map<string, Promise<any>>();
  return {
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
  const env: any = { ADMIN_KEY: "ADMINKEY", AI: null, ASSETS: null };
  env.USER_PROFILE = makeNamespace(UserProfile, env); env.ACCOUNT_CRED = makeNamespace(AccountCred, env);
  env.COURSE_CATALOG = makeNamespace(CourseCatalog, env); env.GOLF_ROUND = makeNamespace(GolfRound, env);
  env.LEAGUE = makeNamespace(League, env); env.CUP_EVENT = makeNamespace(CupEvent, env);
  env.RATE_LIMIT = makeNamespace(RateLimit, env); env.ORG = makeNamespace(Organization, env);
  return env;
}
const ctx = { waitUntil() {}, passThroughOnException() {} };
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
  ok((await (await post(env, "/api/org/" + org + "/event-add", { type: "outing", code: "EVT1", name: "Spring Scramble" }, H(staff))).json()).ok, "manager can add events");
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
  eq((await post(env, "/api/org/" + orgA.orgId + "/event-add", { type: "outing", code: "X", name: "x" }, H(b))).status, 403, "non-member cannot manage another org");
}

// =============================================================== permanent test org + isolation/reset
{
  const env = makeEnv();
  const sam = await newAccount(env);
  const ensure: any = await (await post(env, "/api/admin/test-org", { ownerAccountId: sam.accountId }, { "x-admin-key": "ADMINKEY" })).json();
  ok(ensure.ok && ensure.orgId === "gss-test-club", "platform admin ensures the permanent test club");
  const get: any = await (await call(env, "/api/org/gss-test-club/get", { headers: H(sam) })).json();
  eq(get.org?.env, "test", "test club is classified test (immutable sandbox)");
  // An event created under a test org inherits env=test.
  await post(env, "/api/org/gss-test-club/event-add", { type: "outing", code: "T1", name: "Sandbox Outing" }, H(sam));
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

// =============================================================== existing Ryder Cup regression (unchanged)
{
  const env = makeEnv();
  // A quick smoke that the account+org additions didn't disturb a basic account flow.
  const u = await newAccount(env);
  eq((await call(env, "/api/account/me", { headers: H(u) })).status, 200, "account flow still works alongside orgs");
}

console.log(`\nPhase 1 org: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
