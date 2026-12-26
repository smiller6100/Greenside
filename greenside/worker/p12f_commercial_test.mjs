// P12 final (workstream H) — commercial and administrative readiness (full worker).
//   A. entitlement decision, pure: a plan that does not grant a feature denies it; an override wins either way; the
//      shipped plan table grants everything.
//   B. default deployment: nothing is denied; every gated create route works.
//   C. a DENIED entitlement is enforced on the server: personal league creation (account), club creation (account),
//      and every club create route (organization). Existing events stay readable, other tenants are unaffected, a
//      non-member is not told the club's entitlement state, and clearing the override restores access. Audited.
//   D. administrator accounts cannot lock the owner out: the activation preflight, the lock-out state itself, the
//      emergency recovery with the shared key in recovery mode, and the last-owner guard.
//   E. read-only health / usage endpoint; request counting is off by default and counts when OPS_METRICS=on.
//   F. account data export.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild worker/entitlements.ts --bundle --format=esm --outfile=entitle_bundle.mjs && node worker/p12f_commercial_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
console.log("P12 final — commercial and administrative readiness");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const until = async (fn, ms = 15000, step = 100) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, step)); } };
const DO = (c) => ({ className: c, useSQLite: true });
const B = "http://x";
const PERSIST = mkdtempSync(join(tmpdir(), "p12fcom-"));
const mk = (extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
{ // E: a server nobody has used yet: no lookups, so no rate (not an invented 0%)
  const p = (await (await mf.dispatchFetch(B + "/api/admin/health", { headers: { "x-admin-key": "K" } })).json()).providerRequests;
  ok(p.today.total === 0 && p.today.unavailableRate === null && p.d30.unavailableRate === null, `E: with no provider lookups the unavailable rate is null, not an invented 0% (${JSON.stringify(p.today)})`); }
const restart = async (extra) => { await mf.dispose(); mf = mk(extra); await mf.ready; };
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const call = async (p, { body, method, key, session, acct } = {}) => {
  const h = { "content-type": "application/json", "cf-connecting-ip": fip() };
  if (key) h["x-admin-key"] = key; if (session) h["x-admin-session"] = session;
  if (acct) { h["x-account-id"] = acct.id; h["x-account-secret"] = acct.secret; }
  const r = await mf.dispatchFetch(B + p, { method: method || (body ? "POST" : "GET"), headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, j, t, headers: r.headers };
};
const signup = async (username, name) => { const d = (await call("/api/account/signup", { body: { username, password: "secret123", name } })).j; return { id: d.accountId, secret: d.secret, username }; };
const session = async (acct) => (await call("/api/admin/session", { method: "POST", acct })).j?.token || null;
const fpOfK = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("K")))].slice(0, 4).map((x) => x.toString(16).padStart(2, "0")).join("");

// ================================================================ A. the decision, pure
{
  const EN = await import(process.cwd() + "/entitle_bundle.mjs");
  const paid = { free: ["course.management"], league: "*" };
  ok(EN.decide("free", null, "league.personal", paid).granted === false && EN.decide("free", null, "league.personal", paid).source === "plan", "A: a plan that does not list a feature denies it");
  ok(EN.decide("free", null, "course.management", paid).granted === true, "A: the same plan grants the feature it lists");
  ok(EN.decide("league", null, "league.personal", paid).granted === true, "A: a plan granting everything grants it");
  ok(EN.decide("free", { granted: true }, "league.personal", paid).granted === true && EN.decide("free", { granted: true }, "league.personal", paid).source === "override", "A: a granting override beats a plan denial");
  ok(EN.decide("league", { granted: false }, "league.personal", paid).granted === false, "A: a denying override beats a plan grant");
  ok(EN.decide("no-such-plan", null, "league.personal", paid).granted === false, "A: an unknown plan is read as the free plan");
  ok(Object.keys(EN.FEATURES).every((f) => EN.decide("free", null, f).granted === true && EN.decide(undefined, null, f).granted === true), "A: the SHIPPED plan table grants every feature (nothing is sold today)");
  ok(EN.validSubject("acct:abc_123") && EN.validSubject("org:o_AbC-1") && !EN.validSubject("org:") && !EN.validSubject("user:abc") && !EN.validSubject("acct:a b"), "A: a subject is acct:<id> or org:<id>");
  const dn = await EN.entitlementCheck(async () => { throw new Error("store down"); }, "acct:abc", "league.personal");
  ok(dn.granted === true && dn.unavailable === true, "A: when the override store cannot be read the plan decides (granted today), flagged unavailable");
  const dn2 = await EN.entitlementCheck(async () => ({ ok: true, granted: false, source: "override" }), "acct:abc", "league.personal");
  ok(dn2.granted === false && dn2.source === "override", "A: a stored denial is returned as a denial");
}

// ================================================================ fixtures
const OWN = await signup("h_owner", "Olive Owner"), OWN2 = await signup("h_owner2", "Otto Owner"), OWN3 = await signup("h_owner3", "Uma Owner"), DATA = await signup("h_data", "Dana Data");
const G = await signup("h_golfer", "Gil Golfer"), H = await signup("h_other", "Hana Other"), CA = await signup("h_cluba", "Cleo Clubowner"), CB = await signup("h_clubb", "Bo Clubowner"), X = await signup("h_newclub", "Nia Newclub");
ok([OWN, OWN2, OWN3, DATA, G, H, CA, CB, X].every((a) => a.id && a.secret), "setup: accounts exist");
const ALPHA = (await call("/api/org/create", { body: { name: "Alpha Club" }, acct: CA })).j?.orgId, BRAVO = (await call("/api/org/create", { body: { name: "Bravo Club" }, acct: CB })).j?.orgId;
ok(ALPHA && BRAVO, "B: with nothing denied, two accounts each create a club");
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] }));
const CARD = { customCard: { reason: "club card" }, id: "alpha1", name: "Alpha Club", where: "Alphaville, WI", lat: 43.1, lng: -88.1, teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const CUPCOURSE = { name: "Alpha Club", where: "Alphaville, WI", lat: 43.1, lng: -88.1, holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })) };
const CREATES = [
  ["outing", { name: "Member Day", customCard: { reason: "test scorecard" }, courseName: "Alpha Club", lat: 43.1, lng: -88.1, course, players: [{ id: "p1", name: "Pat Player", hcp: 9, group: "1" }] }],
  ["tournament", { cfg: { name: "Club Medal", startsAt: Date.now() + 86400000, course: CARD }, lat: 43.1, lng: -88.1 }],
  ["league", { name: "Tuesday League" }],
  ["cup", { cfg: { name: "Club Cup", course: CUPCOURSE } }],
];
const events = async (org, a) => ((await call(`/api/org/${org}/get`, { acct: a })).j?.events || []).length;
const comps = async (org, a) => { const d = (await call(`/api/org/${org}/competitions`, { acct: a })).j || {}; return (d.leagues || []).length + (d.cups || []).length + (d.competitions || []).length; };

// ================================================================ B. default: everything is granted
const made = {};
for (const [kind, body] of CREATES) { const r = await call(`/api/org/${ALPHA}/${kind}`, { body, acct: CA }); made[kind] = r.j?.code; ok(r.status === 200 && r.j && r.j.ok && r.j.code, `B: with nothing denied the club creates a ${kind} (${r.status} ${r.t.slice(0, 80)})`); }
{ const r = await call("/api/league/create", { body: { name: "Friends League" }, acct: G }); ok(r.status === 200 && r.j.ok && r.j.code, `B: with nothing denied a golfer creates a personal league (${r.status})`); }
{
  const l = await call("/api/admin/entitlements", { key: "K" });
  ok(l.status === 200 && l.j.ok && l.j.defaultGrantsEverything === true && l.j.overrides.length === 0 && l.j.features["league.personal"] && l.j.features["course.management"], "B: the entitlement list shows two features, a plan table that grants everything, and no overrides");
  ok((await call("/api/admin/entitlements", {})).status === 401, "B: the entitlement list needs the platform credential (401 without)");
  ok((await call("/api/admin/entitlements", { acct: CA })).status === 401, "B: a club owner's account sign-in is not a platform credential for entitlements");
}

// ================================================================ C. a denied entitlement is enforced on the server
const setEnt = (b, cred = { key: "K" }) => call("/api/admin/entitlements", { body: b, ...cred });
// ---- validation
ok((await setEnt({ action: "set", subject: "user:abc", feature: "league.personal", granted: false, reason: "test" })).status === 400, "C: a malformed subject is refused (400)");
ok((await setEnt({ action: "set", subject: "acct:" + G.id, feature: "everything", granted: false, reason: "test" })).status === 400, "C: an unknown feature is refused (400)");
ok((await setEnt({ action: "set", subject: "acct:" + G.id, feature: "league.personal", granted: false })).j?.error === "reason-required", "C: a reason is required");
ok((await setEnt({ action: "set", subject: "acct:" + G.id, feature: "league.personal", reason: "no granted value" })).j?.error === "granted-required", "C: granted must be true or false");
ok((await setEnt({ action: "set", subject: "org:gss-test-club", feature: "course.management", granted: false, reason: "must not work" })).j?.error === "sandbox-subject", "C: the test club cannot be suspended from here");
ok((await setEnt({ action: "set", subject: "acct:" + G.id, feature: "league.personal", granted: false, reason: "no credential" }, {})).status === 401, "C: setting an override without the platform credential is refused (401)");
ok((await call("/api/admin/entitlements", { key: "K" })).j.overrides.length === 0, "C: none of the refused requests stored anything");

// ---- personal league (account subject)
{
  const s = await setEnt({ action: "set", subject: "acct:" + G.id, feature: "league.personal", granted: false, reason: "league subscription lapsed (test)" });
  ok(s.status === 200 && s.j.ok && s.j.granted === false, "C: the owner denies one account's personal-league entitlement");
  const r = await call("/api/league/create", { body: { name: "Denied League" }, acct: G });
  ok(r.status === 403 && r.j.ok === false && r.j.error === "not-entitled" && r.j.feature === "league.personal" && !r.j.code && !r.j.adminSecret, `C: the denied account's league creation is refused by the server: 403 not-entitled, no code, no admin secret (${r.status} ${r.t.slice(0, 90)})`);
  const o = await call("/api/league/create", { body: { name: "Other League" }, acct: H });
  ok(o.status === 200 && o.j.ok && o.j.code, "C: another account is unaffected");
  ok((await call("/api/org/create", { body: { name: "Gil's Club" }, acct: G })).j?.ok === true, "C: the denial is per feature: the same account can still create a club");
  ok((await call("/api/league/create", { body: { name: "No Account" } })).status === 401, "C: without a sign-in the answer is still 401 (the gate does not replace authentication)");
  const c = await setEnt({ action: "clear", subject: "acct:" + G.id, feature: "league.personal", reason: "restored (test)" });
  ok(c.status === 200 && c.j.cleared === true, "C: the owner clears the override");
  const r2 = await call("/api/league/create", { body: { name: "Restored League" }, acct: G });
  ok(r2.status === 200 && r2.j.ok && r2.j.code, "C: after clearing, the account creates a league again");
  ok((await setEnt({ action: "clear", subject: "acct:" + G.id, feature: "league.personal", reason: "again" })).status === 404, "C: clearing an override that does not exist is 404");
}
// ---- club creation (account subject)
{
  await setEnt({ action: "set", subject: "acct:" + X.id, feature: "course.management", granted: false, reason: "not onboarded (test)" });
  const r = await call("/api/org/create", { body: { name: "Denied Club" }, acct: X });
  ok(r.status === 403 && r.j.error === "not-entitled" && r.j.feature === "course.management" && !r.j.orgId, `C: a denied account cannot create a club (${r.status})`);
  ok(((await call("/api/account/me", { acct: X })).j?.orgs || []).length === 0, "C: no club was attached to the denied account");
  await setEnt({ action: "clear", subject: "acct:" + X.id, feature: "course.management", reason: "onboarded (test)" });
  ok((await call("/api/org/create", { body: { name: "Now Allowed Club" }, acct: X })).j?.ok === true, "C: after clearing, the account creates its club");
}
// ---- every club create route (organization subject)
{
  const ev0 = await events(ALPHA, CA), cp0 = await comps(ALPHA, CA);
  ok(ev0 >= 2 && cp0 >= 2, `C: before the denial Alpha lists its events and competitions (${ev0} events, ${cp0} competitions)`);
  await setEnt({ action: "set", subject: "org:" + ALPHA, feature: "course.management", granted: false, reason: "Course Management subscription lapsed (test)" });
  for (const [kind, body] of CREATES) {
    const r = await call(`/api/org/${ALPHA}/${kind}`, { body, acct: CA });
    ok(r.status === 403 && r.j && r.j.ok === false && r.j.error === "not-entitled" && r.j.feature === "course.management" && !r.j.code, `C: the denied club's ${kind} creation is refused by the server (${r.status} ${r.t.slice(0, 80)})`);
  }
  ok((await events(ALPHA, CA)) === ev0 && (await comps(ALPHA, CA)) === cp0, "C: nothing was created in the denied club");
  // existing things keep working: a lapsed entitlement never strands golfers
  const v = await call(`/api/org/${ALPHA}/outing/${made.outing}`, { acct: CA });
  ok(v.status === 200 && v.j.ok && JSON.stringify(v.j).includes("Member Day"), "C: the denied club's EXISTING outing is still readable by its staff");
  ok((await call(`/api/org/${ALPHA}/board`, { acct: CA })).status === 200, "C: the denied club's board still opens");
  const rd = await call(`/api/round/${made.outing}`, {});
  ok(rd.status === 200 && rd.j && Array.isArray(rd.j.players), "C: the existing outing's scoring object still answers");
  // tenant isolation of the entitlement state itself
  const nm = await call(`/api/org/${ALPHA}/outing`, { body: CREATES[0][1], acct: CB });
  ok(nm.status === 403 && nm.j.error !== "not-entitled", `C: a non-member is refused as a non-member and is NOT told the club's entitlement state (${nm.j?.error})`);
  const an = await call(`/api/org/${ALPHA}/outing`, { body: CREATES[0][1] });
  ok(an.status === 401 && !an.t.includes("not-entitled"), "C: without a sign-in the answer is 401, not the entitlement state");
  for (const [kind, body] of CREATES) { const r = await call(`/api/org/${BRAVO}/${kind}`, { body, acct: CB }); ok(r.status === 200 && r.j.ok && r.j.code, `C: another club is unaffected (${kind}: ${r.status})`); }
  await setEnt({ action: "clear", subject: "org:" + ALPHA, feature: "course.management", reason: "renewed (test)" });
  const r = await call(`/api/org/${ALPHA}/outing`, { body: CREATES[0][1], acct: CA });
  ok(r.status === 200 && r.j.ok && r.j.code && (await events(ALPHA, CA)) === ev0 + 1, "C: after clearing, the club creates an outing again");
}
// ---- audit
{
  const l = (await call("/api/admin/entitlements", { key: "K" })).j;
  const sets = l.audit.filter((x) => x.op === "entitlement-set"), clears = l.audit.filter((x) => x.op === "entitlement-clear");
  ok(sets.length === 3 && clears.length === 3 && l.overrides.length === 0, `C: three sets and three clears are in the audit trail and no override remains (${sets.length}/${clears.length}/${l.overrides.length})`);
  ok(l.audit.every((x) => x.by === `admin-key:${fpOfK}` && x.reason && x.subject && x.feature), "C: every audit row names the acting credential, the subject, the feature and the reason");
  ok(sets.some((x) => x.subject === "org:" + ALPHA && x.granted === false && /lapsed/.test(x.reason)), "C: the club denial is recorded with its reason");
}

// ================================================================ D. administrator accounts: no lock-out
// ---- D1. preflight in the DEFAULT configuration (accounts off): readable with the key, before anything is switched
{
  const r = await call("/api/admin/readiness", { key: "K" });
  ok(r.status === 200 && r.j.ok && r.j.readOnly === true && r.j.accounts === false && r.j.keyMode === "primary" && r.j.readWith === "key", `D1: the preflight answers in the default configuration (${r.status})`);
  ok(r.j.checks.find((c) => c.id === "owners-listed").pass === false && r.j.safe.enableAccounts === false && r.j.safe.keyRecovery === false && r.j.safe.keyOff === false, "D1: with no PLATFORM_OWNERS it says no switch is safe yet");
  ok((await call("/api/admin/readiness", {})).status === 401 && (await call("/api/admin/readiness", { acct: OWN })).status === 401, "D1: the preflight needs the platform credential");
}
await restart({ PLATFORM_OWNERS: "not_a_real_account_id" });
{
  const r = (await call("/api/admin/readiness", { key: "K" })).j;
  ok(r.bootstrapOwners.length === 1 && r.bootstrapOwners[0].exists === false && r.checks.find((c) => c.id === "owners-exist").pass === false && r.safe.enableAccounts === false, "D1: a PLATFORM_OWNERS id that is not a GS2 account is caught before switching (not safe to enable)");
}
await restart({ PLATFORM_OWNERS: OWN.id });
{
  const r = (await call("/api/admin/readiness", { key: "K" })).j;
  ok(r.bootstrapOwners[0].exists === true && r.safe.enableAccounts === true && r.safe.keyRecovery === false && r.safe.keyOff === false && r.ownersAbleToSignIn === 1, "D1: with a real owner listed, enabling accounts is safe; changing the key mode is not yet");
  ok((await call("/api/admin/session", { method: "POST", acct: OWN })).status === 404, "D1: account administration is still off (the preflight changed nothing)");
}
// ---- D2. accounts on, key = recovery: the recommended resting state
await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "recovery" });
const sOwn = await session(OWN);
ok(!!sOwn, "D2: the bootstrap owner signs in to administration with the account");
{
  const k = (await call("/api/admin/readiness", { key: "K" })).j;
  ok(k.readWith === "recovery" && k.safe.keyRecovery === true && k.safe.keyOff === false && k.checks.find((c) => c.id === "owner-session-proven").pass === false, "D2: read with the shared password, the preflight refuses to call 'key off' safe (account sign-in not proven)");
  const a = (await call("/api/admin/readiness", { session: sOwn })).j;
  ok(a.readWith === "account" && a.safe.keyOff === true && a.checks.find((c) => c.id === "owner-session-proven").pass === true, "D2: read with the owner's own admin session, 'key off' is reported safe");
  ok(a.checks.find((c) => c.id === "second-owner").pass === false, "D2: it still recommends a second owner");
  const g = await call("/api/admin/administrators", { body: { action: "grant", username: "h_data", role: "data-admin", reason: "course data help" }, session: sOwn });
  ok(g.j && g.j.ok, "D2: the owner adds a data administrator");
  const sData = await session(DATA);
  ok((await call("/api/admin/readiness", { session: sData })).status === 403, "D2: a data administrator cannot read the activation preflight (owner only)");
  ok((await call("/api/admin/entitlements", { session: sData })).status === 403 && (await setEnt({ action: "set", subject: "acct:" + G.id, feature: "league.personal", granted: false, reason: "not allowed" }, { session: sData })).status === 403, "D2: a data administrator cannot read or change entitlements (owner only)");
  ok((await call("/api/admin/health", { session: sData })).status === 200, "D2: a data administrator can read the health endpoint");
  const e = await setEnt({ action: "set", subject: "acct:" + H.id, feature: "league.personal", granted: true, reason: "named actor check" }, { session: sOwn });
  const row = (await call("/api/admin/entitlements", { session: sOwn })).j.audit.find((x) => x.reason === "named actor check");
  ok(e.j.ok && row && row.by === "acct:" + OWN.id, `D2: an entitlement change made with an account session is audited under that account (${row && row.by})`);
  await setEnt({ action: "clear", subject: "acct:" + H.id, feature: "league.personal", reason: "tidy" }, { session: sOwn });
}
// ---- D3. THE LOCK-OUT: the owner id is removed from PLATFORM_OWNERS by mistake and the key is off
await restart({ PLATFORM_OWNERS: "", ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "off" });
{
  ok((await call("/api/admin/courses/list", { key: "K" })).status === 401, "D3: locked out — the shared password is refused (key off)");
  ok((await call("/api/admin/session", { method: "POST", acct: OWN })).status === 403, "D3: locked out — the former owner cannot sign in to administration");
  ok((await call("/api/admin/courses/list", { session: sOwn })).status === 401, "D3: locked out — the former owner's earlier session is refused");
  ok((await call("/api/admin/readiness", { key: "K" })).status === 401, "D3: locked out — even the preflight is closed");
  const acc = (await call("/api/admin/access", {})).j;
  ok(acc.accounts === true && acc.key === false, "D3: the public access probe reports accounts on, key not accepted");
}
// ---- D4. EMERGENCY RECOVERY: one dashboard variable (ADMIN_KEY_MODE=recovery) restores owner access
await restart({ PLATFORM_OWNERS: "", ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "recovery" });
{
  const s = (await call("/api/admin/session", { key: "K" })).j;
  ok(s && s.ok && s.kind === "recovery" && s.role === "owner", "D4: with accounts on and the key in recovery mode, the shared password opens administration with owner rights");
  ok((await call("/api/admin/courses/list", { key: "K" })).status === 200, "D4: course data is reachable again with the recovery key");
  const r = (await call("/api/admin/readiness", { key: "K" })).j;
  ok(r.ownersAbleToSignIn === 0 && r.safe.keyOff === false && r.safe.keyRecovery === false, "D4: the preflight shows that no owner account can sign in (so the key must not be switched off)");
  const g = await call("/api/admin/administrators", { body: { action: "grant", username: "h_owner2", role: "owner", reason: "emergency recovery: restore an owner" }, key: "K" });
  ok(g.status === 200 && g.j.ok && g.j.role === "owner", `D4: the recovery key grants the owner role to an account (${g.status} ${g.t.slice(0, 80)})`);
  const list = (await call("/api/admin/administrators", { key: "K" })).j;
  const row = list.audit.find((x) => x.op === "admin-grant" && x.account === OWN2.id);
  ok(row && row.by === `recovery-key:${fpOfK}` && /emergency recovery/.test(row.reason), `D4: that grant is audited as made with the recovery key (${row && row.by})`);
}
const sOwn2 = await session(OWN2);
{
  ok(!!sOwn2 && (await call("/api/admin/session", { session: sOwn2 })).j.role === "owner", "D4: the restored owner signs in with the account and holds the owner role");
  const r = (await call("/api/admin/readiness", { session: sOwn2 })).j;
  ok(r.ownersAbleToSignIn === 1 && r.storedOwners === 1 && r.safe.keyOff === true, "D4: read with the restored owner's session, the preflight reports one owner able to sign in");
}
// ---- D5. LAST-OWNER GUARD: with the key off, the only owner cannot be removed or demoted
await restart({ PLATFORM_OWNERS: "", ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "off" });
{
  const s2 = await session(OWN2);
  ok(!!s2, "D5: key off, the stored owner still signs in");
  const rv = await call("/api/admin/administrators", { body: { action: "revoke", accountId: OWN2.id, reason: "removing myself by mistake" }, session: s2 });
  ok(rv.status === 409 && rv.j.error === "last-owner", `D5: revoking the only owner while the key is off is refused (409 last-owner; got ${rv.status} ${rv.j?.error})`);
  const dm = await call("/api/admin/administrators", { body: { action: "grant", accountId: OWN2.id, role: "data-admin", reason: "demoting myself by mistake" }, session: s2 });
  ok(dm.status === 409 && dm.j.error === "last-owner", `D5: demoting the only owner while the key is off is refused (got ${dm.status} ${dm.j?.error})`);
  ok((await call("/api/admin/session", { session: s2 })).j?.role === "owner", "D5: the owner still holds the role and the same session still works");
  ok((await call("/api/admin/administrators", { body: { action: "revoke", accountId: DATA.id, reason: "no longer helping" }, session: s2 })).j?.ok === true, "D5: the guard does not stop removing a data administrator");
  ok((await call("/api/admin/administrators", { body: { action: "grant", username: "h_owner3", role: "owner", reason: "second owner" }, session: s2 })).j?.ok === true, "D5: the owner adds a second owner");
  const rv2 = await call("/api/admin/administrators", { body: { action: "revoke", accountId: OWN2.id, reason: "handing over" }, session: s2 });
  ok(rv2.status === 200 && rv2.j.revoked === true, "D5: with a second owner in place, the first can be removed");
  const s3 = await session(OWN3);
  ok(!!s3 && (await call("/api/admin/session", { session: s2 })).status === 401, "D5: the second owner signs in; the removed owner's session is refused");
  const rv3 = await call("/api/admin/administrators", { body: { action: "revoke", accountId: OWN3.id, reason: "last one again" }, session: s3 });
  ok(rv3.status === 409 && rv3.j.error === "last-owner", "D5: the remaining owner is now the last and is protected in turn");
}
// with the key accepted (recovery), removing the last owner is allowed, because the key can grant one again
await restart({ PLATFORM_OWNERS: "", ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "recovery" });
{
  const s3 = await session(OWN3);
  const rv = await call("/api/admin/administrators", { body: { action: "revoke", accountId: OWN3.id, reason: "recoverable removal" }, session: s3 });
  ok(rv.status === 200 && rv.j.revoked === true, "D5: with the key in recovery mode the last owner can be removed (recoverable)");
  ok((await call("/api/admin/administrators", { body: { action: "grant", username: "h_owner3", role: "owner", reason: "granted back with the key" }, key: "K" })).j?.ok === true && !!(await session(OWN3)), "D5: and the recovery key grants an owner back, who signs in again");
}
// a bootstrap owner listed in PLATFORM_OWNERS means a stored owner is never 'the last'
await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "off" });
{
  const s = await session(OWN);
  const rv = await call("/api/admin/administrators", { body: { action: "revoke", accountId: OWN3.id, reason: "bootstrap owner remains" }, session: s });
  ok(rv.status === 200 && rv.j.revoked === true, "D5: with a bootstrap owner listed, a stored owner can be removed while the key is off");
}

// ================================================================ E. health / usage (read-only)
await restart({});
{
  ok((await call("/api/admin/health", {})).status === 401 && (await call("/api/admin/health", { acct: CA })).status === 401, "E: the health endpoint needs the platform credential");
  ok((await call("/api/admin/health", { key: "K", method: "POST", body: {} })).status !== 200, "E: it is GET only");
  const h = (await call("/api/admin/health", { key: "K" })).j;
  ok(h && h.ok && h.readOnly === true && typeof h.build === "string" && h.build.length > 0, "E: it answers with the build identifier");
  ok(Number.isInteger(h.counts.courses) && Number.isInteger(h.counts.holeMaps) && h.counts.platformAdministrators === 0 && h.counts.entitlementOverrides === 0 && h.counts.auditRows >= 6, `E: counts are reported (courses ${h.counts.courses}, admins ${h.counts.platformAdministrators}, overrides ${h.counts.entitlementOverrides}, audit rows ${h.counts.auditRows})`);
  ok(["mappingTasksOpen", "pinSuggestionsOpen", "cardConflictsOpen", "mapDrafts", "liveRoundsRegistered"].every((k) => Number.isInteger(h.queues[k])), `E: every queue size is a number (${JSON.stringify(h.queues)})`);
  // (P13: a round started at a course whose card has no recorded source looks its map up too; the network is off here, so it failed)
  { const t = h.providerRequests.today; ok(t.total === t.ok + t.none + t.unavailable && t.unavailableRate === (t.ok + t.none + t.unavailable ? t.unavailable / (t.ok + t.none + t.unavailable) : null), `E: the unavailable rate is worked out from the lookups that were made (${JSON.stringify(t)})`); }
  ok(h.requests.enabled === false && h.config.opsMetrics === false, "E: request / error counting is OFF by default");
  ok(h.config.adminAccounts === false && h.config.adminKeyMode === "primary" && h.config.storeJournal === false && h.config.courseManagement === "ga" && h.config.rateLimiter === true, "E: the switches in force are reported (accounts off, key primary, journal off)");
  ok(h.storage.catalogDatabaseBytes === null || h.storage.catalogDatabaseBytes > 0, "E: catalog storage size is a real figure or null");
  const rounds0 = h.usage.roundsStarted.today;
  const mkR = await call("/api/round", { body: { courseName: "Health Check Links", customCard: { reason: "test" }, players: [{ id: "a", name: "Ann" }], course: course.slice(0, 9) } });
  ok(mkR.status === 200 && mkR.j && mkR.j.code, `E: a round is started (${mkR.status} ${mkR.t.slice(0, 80)})`);
  const h2 = await until(async () => { const x = (await call("/api/admin/health", { key: "K" })).j; return x.usage.roundsStarted.today === rounds0 + 1 ? x : null; });
  ok(!!h2, "E: the rounds-started count rises by exactly one");
  ok(h2 && h2.counts.auditRows === h.counts.auditRows, "E: reading health writes no audit row (read-only)");
  const st = (await call("/api/admin/stats", { key: "K" })).j;
  ok(st && st.totals && st.totals.req === undefined && st.totals.req_api === undefined, "E: with counting off, no request counter was ever written");
}
await restart({ OPS_METRICS: "on" });
{
  for (let i = 0; i < 12; i++) await call("/api/version", {});
  for (let i = 0; i < 3; i++) await call("/api/admin/courses/list", {}); // 401s: requests, not errors
  await call("/api/admin/health", { key: "K" }); // forces the isolate's totals out
  const h = await until(async () => { const x = (await call("/api/admin/health", { key: "K" })).j; return x.requests.enabled && x.requests.today.total >= 16 ? x : null; });
  ok(!!h, "E: with OPS_METRICS=on the request count reaches the 16 requests made");
  ok(h && h.requests.lowerBound === true && h.requests.today.api >= 16 && h.requests.today.status5xx === 0 && h.requests.today.exceptions === 0 && h.requests.today.errorRate === 0, `E: 401s and 200s are not counted as errors (error rate ${h && h.requests.today.errorRate})`);
  ok(h && h.config.opsMetrics === true, "E: the switch is reported as on");
  const v = await call("/api/version", {});
  ok(v.status === 200 && typeof v.j.version === "string", "E: responses pass through the counter unchanged");
  // a live scoring socket is handed through the counter untouched
  const code = (await call("/api/round", { body: { courseName: "Counter Links", customCard: { reason: "test" }, players: [{ id: "a", name: "Ann" }], course: course.slice(0, 9) } })).j?.code;
  const res = await mf.dispatchFetch(`${B}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const msgs = [];
  if (ws) { ws.accept(); ws.addEventListener("message", (ev) => { try { msgs.push(JSON.parse(ev.data)); } catch { /* */ } }); }
  const first = ws ? await until(async () => msgs.find((m) => m.type === "state") || null, 5000, 20) : null;
  ok(res.status === 101 && !!first && Array.isArray(first.state?.players) && first.state.players[0]?.name === "Ann", `E: with counting on, a round's live socket still upgrades and delivers the round state (${res.status})`);
  try { ws && ws.close(); } catch { /* */ }
}

// ================================================================ F. account data export
await restart({});
{
  ok((await call("/api/account/export", {})).status === 401, "F: export needs the account's own sign-in (401 without)");
  ok((await call("/api/account/export", { acct: { id: G.id, secret: "wrong-secret" } })).status === 401, "F: a wrong secret is refused");
  const e = await call("/api/account/export", { acct: G });
  ok(e.status === 200 && e.j.format === "gs2-account-export-1" && e.j.accountId === G.id && !Number.isNaN(Date.parse(e.j.exportedAt)), "F: the export is a dated document for this account");
  ok(e.j.data.name === "Gil Golfer" && e.j.data.username === "h_golfer" && Array.isArray(e.j.data.rounds) && Array.isArray(e.j.data.friends) && Array.isArray(e.j.data.orgs) && e.j.data.orgs.some((o) => o.name === "Gil's Club"), "F: it holds the account's name, username, rounds, friends and club memberships");
  ok(!e.t.includes(G.secret) && !/"secret"|pwHash|pwSalt/.test(e.t), "F: it never contains the account secret or password material");
  ok(/attachment/.test(e.headers.get("content-disposition") || "") && e.headers.get("cache-control") === "no-store", "F: it is served as a download and never cached");
  const o = await call("/api/account/export", { acct: H });
  ok(o.j.accountId === H.id && o.j.data.name === "Hana Other" && !o.t.includes("Gil Golfer") && !o.t.includes(G.id), "F: another account's export holds only its own data");
}

await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
