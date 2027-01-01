// P12R3 — individual account-based platform administration (worker/adminAuth.ts + the one gate in worker/index.ts).
//   A. default configuration (no new env): inert. The shared key works and is audited exactly as before; the new
//      routes do not exist; a session token is not a credential.
//   B. ADMIN_ACCOUNTS=on: a bootstrap owner signs in with the normal account sign-in, gets a short-lived session, and
//      an audited write carries the account id. Ordinary golfers and unrelated Course Management staff are refused on
//      a sample of every route family. Forged / tampered tokens are refused.
//   C. grant / revoke: a granted data-admin can work on course data but not owner routes; a revoked administrator's
//      EXISTING session is refused on the next request, and stays refused after the role is granted back.
//   D. removing an account from PLATFORM_OWNERS refuses that owner's existing session.
//   E. the shared key as recovery access: works, audited as recovery-key; ADMIN_KEY_MODE=off refuses it everywhere.
//   F. an expired session is refused (real clock, short ADMIN_SESSION_TTL_S, polled).
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p12r3_adminauth_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
console.log("P12R3 account-based platform administration");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const until = async (fn, ms = 15000, step = 100) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, step)); } };
const DO = (c) => ({ className: c, useSQLite: true });
const B = "http://x";
const PERSIST = mkdtempSync(join(tmpdir(), "p12r3adm-"));
const mk = (extra = {}) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...extra }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const restart = async (extra) => { await mf.dispose(); mf = mk(extra); await mf.ready; };
// cred: { key } | { session } | { acct } | { sessionHdr } (token in x-admin-session), combinable
const call = async (p, { body, method, key, session, sessionHdr, acct } = {}) => {
  const h = { "content-type": "application/json" };
  if (key) h["x-admin-key"] = key; if (session) h["x-admin-key"] = session; if (sessionHdr) h["x-admin-session"] = sessionHdr;
  if (acct) { h["x-account-id"] = acct.id; h["x-account-secret"] = acct.secret; }
  const r = await mf.dispatchFetch(B + p, { method: method || (body ? "POST" : "GET"), headers: h, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, j, t };
};
const signup = async (username, name) => { const d = await (await mf.dispatchFetch(B + "/api/account/signup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password: "secret123", name }) })).json(); return { id: d.accountId, secret: d.secret, username }; };
const OWN = await signup("r3owner", "Olive Owner"), DATA = await signup("r3data", "Dana Data"), GOLF = await signup("r3golfer", "Gil Golfer"), STAFF = await signup("r3staff", "Stan Staff"), OWN2 = await signup("r3owner2", "Otto Owner");
ok(OWN.id && DATA.id && GOLF.id && STAFF.id && OWN2.id, "setup: five accounts exist");
const org = await call("/api/org/create", { body: { name: "Unrelated Golf Club" }, acct: STAFF });
ok(org.j && org.j.ok && org.j.role === "owner", `setup: an unrelated Course Management organization, owned by the staff account (${org.status})`);
const catalogDO = async () => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return ns.get(ns.idFromName("global")); };
const cardOf = () => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: [4, 5, 3, 4, 4, 3, 5, 4, 4][i % 9], si: i + 1, yards: 300 + i * 10 }));
const C1 = await (await (await catalogDO()).fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "Admin Auth Links", where: "Testville, WI", holes: cardOf(), source: "provider", coordSrc: "provider", lat: 43.01, lng: -89.01 }) })).json();
ok(C1 && C1.id, "setup: one catalog course");
const activity = async (cred) => ((await call("/api/admin/courses/activity", cred)).j || {}).activity || [];
const fpOfK = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("K")))].slice(0, 4).map((x) => x.toString(16).padStart(2, "0")).join("");

// One sample route per admin route family: [label, path, body|undefined, needsOwner]
const FAMILIES = [
  ["course database (read)", "/api/admin/courses/list", undefined, false],
  ["dashboard (read)", "/api/admin/courses/dashboard", undefined, false],
  ["activity / audit trail (read)", "/api/admin/courses/activity", undefined, false],
  ["scorecard audit (read)", "/api/admin/courses/audit", undefined, false],
  ["duplicates (read)", "/api/admin/courses/duplicates", undefined, false],
  ["suggestions (read)", "/api/admin/courses/suggestions", undefined, false],
  ["archive (write)", "/api/admin/courses/archive", { id: "nope", reason: "authorization sample" }, false],
  ["map edit (write)", "/api/admin/courses/mapedit", { id: "nope", create: true, baseVersion: 0, reason: "authorization sample", edits: [] }, false],
  ["scorecard correction (write)", "/api/admin/courses/correct", { id: "nope" }, false],
  ["merge (write)", "/api/admin/courses/merge", { survivor: "a", absorbed: "b", preview: true, reason: "authorization sample" }, false],
  ["rename (write)", "/api/admin/courses/rename", { id: "nope", name: "x" }, false],
  ["verify (write)", "/api/admin/courses/verify", { id: "nope", verified: false }, false],
  ["OSM import (read)", "/api/admin/osm-import", undefined, false],
  ["coverage (read)", "/api/admin/coverage?limit=1", undefined, false],
  ["usage stats (read)", "/api/admin/stats", undefined, false],
  ["usage reset (write)", "/api/admin/stats/reset", {}, true],
  ["account password reset (write)", "/api/admin/account-reset", { username: "nobody_here", newPassword: "x" }, true],
  ["test organization (write)", "/api/admin/test-org", {}, true],
  ["storage release (read)", "/api/admin/store-status", undefined, true],
  ["commissioner recovery (write)", "/api/admin/commish-recover", { code: "!!" }, true],
  ["administrators (read)", "/api/admin/administrators", undefined, true],
  ["administrators (write)", "/api/admin/administrators", { action: "grant", accountId: "someaccount1", role: "owner", reason: "authorization sample" }, true],
  ["admin session (read)", "/api/admin/session", undefined, false],
  ["unknown admin route", "/api/admin/does-not-exist", undefined, true],
];
const OTHER_KEY_ROUTES = [["clubhouse board", "/api/clubhouse?lat=43.01&lng=-89.01", undefined], ["course mapper save", "/api/coursemap", { lat: "x" }]];
const refusedEverywhere = async (who, cred, want) => {
  const bad = [];
  for (const [label, p, body] of [...FAMILIES, ...OTHER_KEY_ROUTES]) { const r = await call(p, { body, ...cred }); if (!want.includes(r.status)) bad.push(`${label}=${r.status}`); }
  ok(bad.length === 0, `${who} is refused on every admin route family (${FAMILIES.length + OTHER_KEY_ROUTES.length} sampled)${bad.length ? ": NOT refused -> " + bad.join(", ") : ""}`);
};

// ---- A. default configuration: inert, exactly as before -------------------------------------------------------
await restart({ PLATFORM_OWNERS: OWN.id }); // owners listed (as for the test club) but account administration NOT switched on
{
  const chk = await call("/api/admin/check", { method: "POST", key: "K" }), bad = await call("/api/admin/check", { method: "POST", key: "nope" });
  ok(chk.status === 200 && chk.j.ok === true && chk.j.configured === true && Object.keys(chk.j).sort().join() === "configured,ok", `A: /api/admin/check answers as before for the key (${JSON.stringify(chk.j)})`);
  ok(bad.status === 200 && bad.j.ok === false && bad.j.configured === true, "A: /api/admin/check refuses a wrong key as before");
  const none = await call("/api/admin/courses/list"), wrong = await call("/api/admin/courses/list", { key: "wrong" }), golfer = await call("/api/admin/courses/list", { acct: GOLF }), owner = await call("/api/admin/courses/list", { acct: OWN });
  ok(none.status === 401 && wrong.status === 401 && golfer.status === 401 && owner.status === 401 && none.j.error === "unauthorized", `A: no key / wrong key / account headers alone are 401 as before (${none.status}, ${wrong.status}, ${golfer.status}, ${owner.status})`);
  const s = await call("/api/admin/session", { method: "POST", acct: OWN });
  ok(s.status === 404 && !(s.j && s.j.token), `A: no admin session can be obtained while account administration is off (${s.status})`);
  const adm = await call("/api/admin/administrators", { key: "K" });
  ok(adm.status === 404, `A: the administrators route does not exist while off (${adm.status})`);
  const acc = await call("/api/admin/access", { acct: OWN });
  ok(acc.j && acc.j.accounts === false && acc.j.key === true && acc.j.role === null, `A: /api/admin/access reports key-only (${JSON.stringify(acc.j)})`);
  const ar = await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "default-mode archive" }, key: "K" });
  const row = (await activity({ key: "K" })).find((x) => x.reason === "default-mode archive");
  ok(ar.j && ar.j.ok && row && row.by === `admin-key:${fpOfK}`, `A: a key write is audited with the key fingerprint as before (${row && row.by})`);
  await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "default-mode restore", restore: true }, key: "K" });
  const rn = await call("/api/admin/courses/rename", { body: { id: C1.id, name: "Admin Auth Links", where: "Testville, WI" }, key: "K" });
  ok(rn.j && rn.j.ok && !(await activity({ key: "K" })).some((x) => x.op === "admin-action"), "A: the default key mode adds no new audit rows (rename behaves as before)");
}

// ---- B. account administration on ---------------------------------------------------------------------------
await restart({ PLATFORM_OWNERS: `${OWN.id}, ${OWN2.id}`, ADMIN_ACCOUNTS: "on" });
// a token minted while the feature was off cannot exist; mint the owner's now
const so = await call("/api/admin/session", { method: "POST", acct: OWN });
ok(so.status === 200 && so.j.ok && typeof so.j.token === "string" && so.j.role === "owner" && so.j.account === OWN.id, `B: a bootstrap owner exchanges the account sign-in for an admin session (${so.status}, role ${so.j && so.j.role})`);
const ttl = so.j.exp - Date.now();
ok(ttl > 29 * 60000 && ttl <= 30 * 60000 + 1000, `B: the session is short-lived: 30 minutes by default (${Math.round(ttl / 60000)} min)`);
const OT = so.j.token;
{
  const wrongSecret = await call("/api/admin/session", { method: "POST", acct: { id: OWN.id, secret: "not-the-secret" } });
  ok(wrongSecret.status === 401 && !wrongSecret.j.token, `B: the owner's account id without the account secret gets no session (${wrongSecret.status})`);
  for (const [who, a] of [["an ordinary golfer", GOLF], ["unrelated Course Management staff", STAFF]]) {
    const r = await call("/api/admin/session", { method: "POST", acct: a });
    ok(r.status === 403 && !r.j.token, `B: ${who} cannot obtain an admin session (${r.status})`);
    await refusedEverywhere(`B: ${who} (signed-in account, no admin credential)`, { acct: a }, [403]);
  }
  await refusedEverywhere("B: an anonymous caller", {}, [401]);
  const who = await call("/api/admin/session", { session: OT });
  ok(who.status === 200 && who.j.account === OWN.id && who.j.role === "owner" && who.j.kind === "account", `B: the session identifies its account (${JSON.stringify(who.j)})`);
  const viaHdr = await call("/api/admin/courses/list", { sessionHdr: OT });
  const viaKeyHdr = await call("/api/admin/courses/list", { session: OT });
  ok(viaHdr.status === 200 && viaHdr.j.ok && viaKeyHdr.status === 200 && viaKeyHdr.j.courses.length === 1, "B: the owner's session reads the course database (x-admin-session or x-admin-key header)");
  // audited writes carry the account id
  const ar = await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "owner session archive" }, session: OT });
  let act = await activity({ session: OT });
  const row = act.find((x) => x.reason === "owner session archive");
  ok(ar.j && ar.j.ok && row && row.by === `acct:${OWN.id}` && row.courseId === C1.id, `B: the owner's archive is audited with the acting account id (${row && row.by})`);
  await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "owner session restore", restore: true }, session: OT });
  const rn = await call("/api/admin/courses/rename", { body: { id: C1.id, name: "Admin Auth Links GC", where: "Testville, WI" }, session: OT });
  const rnRow = await until(async () => (await activity({ session: OT })).find((x) => x.op === "admin-action" && x.courseId === C1.id));
  ok(rn.j && rn.j.ok && rnRow && rnRow.by === `acct:${OWN.id}`, `B: a write with no audit row of its own (rename) is recorded with the acting account id (${rnRow && rnRow.by})`);
  const n0 = (await activity({ session: OT })).filter((x) => x.op === "admin-action").length;
  await call("/api/admin/osm-import?action=cancel", { session: OT }); // a query-driven write sent as GET, as the workspace does
  await call("/api/admin/osm-import", { session: OT }); await call("/api/admin/courses/list", { session: OT }); // plain reads
  const n1 = await until(async () => { const n = (await activity({ session: OT })).filter((x) => x.op === "admin-action").length; return n > n0 ? n : 0; });
  ok(n1 === n0 + 1, `B: an import cancel is recorded even though it is sent as GET; plain reads are not (${n0} -> ${n1})`);
  const hist = ((await call(`/api/admin/courses/activity?id=${C1.id}`, { session: OT })).j || {}).activity || [];
  ok(hist.length >= 3 && hist.every((x) => x.by === `acct:${OWN.id}` || x.by === `admin-key:${fpOfK}`), `B: the course's history shows old key rows and new account rows together (${[...new Set(hist.map((x) => x.by))].join(" | ")})`);
  // forged / tampered tokens
  const [pre, sig] = [OT.slice(0, OT.lastIndexOf(".")), OT.slice(OT.lastIndexOf(".") + 1)];
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const payload = JSON.parse(Buffer.from(pre.slice(5), "base64url").toString());
  ok(payload.a === OWN.id && payload.role === undefined && payload.r === undefined, "B: the token names the account and carries no role claim");
  const forged = {
    "signature replaced": `${pre}.${Buffer.from("x".repeat(32)).toString("base64url")}`,
    "payload re-pointed at another account, original signature": `gsa1.${b64u({ ...payload, a: GOLF.id })}.${sig}`,
    "expiry extended, original signature": `gsa1.${b64u({ ...payload, exp: payload.exp + 86400000 })}.${sig}`,
    "signed with the shared key instead of the server secret": await (async () => { const body = b64u({ a: GOLF.id, exp: Date.now() + 600000, e: 0 }); const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("K"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return `gsa1.${body}.${Buffer.from(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(body))).toString("base64url")}`; })(),
    "no signature": `${pre}.`,
    "prefix only": "gsa1.",
    "one flipped signature character": `${pre}.${sig.slice(0, -2)}${sig.slice(-2, -1) === "A" ? "B" : "A"}${sig.slice(-1)}`,
  };
  for (const [what, tok] of Object.entries(forged)) {
    const r = await call("/api/admin/courses/list", { session: tok }), w = await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "forged" }, sessionHdr: tok });
    ok(r.status === 401 && w.status === 401, `B: forged token refused: ${what} (${r.status}, ${w.status})`);
  }
  ok(!(await activity({ session: OT })).some((x) => x.reason === "forged"), "B: no forged request wrote anything");
  ok((await call("/api/admin/courses/list", { session: OT })).status === 200, "B: the genuine token still works after the forgeries (control)");
}

// ---- C. grant / revoke -----------------------------------------------------------------------------------------
{
  ok((await call("/api/admin/session", { method: "POST", acct: DATA })).status === 403, "C: before the grant, the future data-admin has no access");
  const noOwner = await call("/api/admin/administrators", { body: { action: "grant", username: "r3data", role: "data-admin", reason: "" }, acct: DATA });
  ok(noOwner.status === 401 || noOwner.status === 403, `C: nobody but an owner can grant (${noOwner.status})`);
  const badRole = await call("/api/admin/administrators", { body: { action: "grant", username: "r3data", role: "superuser", reason: "testing roles" }, session: OT });
  ok(badRole.status === 400 && badRole.j.error === "bad-role", `C: only the defined roles can be granted (${badRole.status})`);
  const noUser = await call("/api/admin/administrators", { body: { action: "grant", username: "nobody_here", role: "data-admin", reason: "testing" }, session: OT });
  ok(noUser.status === 404, `C: a grant to an unknown username is refused (${noUser.status})`);
  const g = await call("/api/admin/administrators", { body: { action: "grant", username: "r3data", role: "data-admin", reason: "course data contractor" }, session: OT });
  ok(g.status === 200 && g.j.ok && g.j.account === DATA.id && g.j.role === "data-admin", `C: the owner grants data-admin by username (${g.status})`);
  const sd = await call("/api/admin/session", { method: "POST", acct: DATA });
  ok(sd.status === 200 && sd.j.role === "data-admin", `C: the granted account signs in as data-admin (${sd.status})`);
  const DT = sd.j.token;
  const bad = [];
  for (const [label, p, body, needsOwner] of FAMILIES) { const r = await call(p, { body, session: DT }); if (needsOwner ? r.status !== 403 : (r.status === 401 || r.status === 403)) bad.push(`${label}=${r.status}`); }
  ok(bad.length === 0, `C: a data-admin reaches every course-data family and is refused (403) on every owner-only family${bad.length ? ": WRONG -> " + bad.join(", ") : ""}`);
  const w = await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "data-admin archive" }, session: DT });
  const row = (await activity({ session: DT })).find((x) => x.reason === "data-admin archive");
  ok(w.j && w.j.ok && row && row.by === `acct:${DATA.id}`, `C: the data-admin's write is audited with ITS account id (${row && row.by})`);
  await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "data-admin restore", restore: true }, session: DT });
  const selfGrant = await call("/api/admin/administrators", { body: { action: "grant", accountId: DATA.id, role: "owner", reason: "promote myself" }, session: DT });
  ok(selfGrant.status === 403, `C: a data-admin cannot promote itself (${selfGrant.status})`);
  const lst = await call("/api/admin/administrators", { session: OT });
  const me = lst.j.admins.find((a) => a.account === OWN.id), da = lst.j.admins.find((a) => a.account === DATA.id);
  ok(me && me.bootstrap && me.role === "owner" && da && da.active && da.role === "data-admin" && da.label === "r3data" && da.grantedBy === `acct:${OWN.id}`, "C: the administrators list shows the bootstrap owner and the grant (who granted it)");
  ok(lst.j.audit.some((a) => a.op === "admin-grant" && a.account === DATA.id && a.by === `acct:${OWN.id}` && a.reason === "course data contractor"), "C: the grant is in the audit list with actor and reason");
  // revoke: the EXISTING session dies on the next request
  ok((await call("/api/admin/courses/list", { session: DT })).status === 200, "C: the data-admin's session works immediately before the revoke (control)");
  const rvNo = await call("/api/admin/administrators", { body: { action: "revoke", accountId: DATA.id, reason: "" }, session: DT });
  ok(rvNo.status === 401 || rvNo.status === 403, `C: a data administrator cannot revoke anyone (${rvNo.status})`);
  const rv = await call("/api/admin/administrators", { body: { action: "revoke", accountId: DATA.id, reason: "contract ended" }, session: OT });
  ok(rv.status === 200 && rv.j.revoked === true, `C: the owner revokes the role (${rv.status})`);
  const after = await call("/api/admin/courses/list", { session: DT }), afterW = await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "after revoke" }, session: DT });
  ok(after.status === 401 && afterW.status === 401, `C: the revoked administrator's existing session is refused on the very next request (${after.status}, ${afterW.status})`);
  ok((await call("/api/admin/session", { method: "POST", acct: DATA })).status === 403, "C: and it cannot sign in again");
  ok(!(await activity({ session: OT })).some((x) => x.reason === "after revoke"), "C: the refused write changed nothing");
  const lst2 = await call("/api/admin/administrators", { session: OT });
  ok(lst2.j.audit.some((a) => a.op === "admin-revoke" && a.account === DATA.id && a.by === `acct:${OWN.id}` && a.reason === "contract ended") && lst2.j.admins.find((a) => a.account === DATA.id).active === false, "C: the revoke is audited and the list shows the account as revoked");
  // granted back: the pre-revocation token stays dead, a new sign-in works
  await call("/api/admin/administrators", { body: { action: "grant", accountId: DATA.id, role: "data-admin", reason: "contract renewed" }, session: OT });
  const old = await call("/api/admin/courses/list", { session: DT }), fresh = await call("/api/admin/session", { method: "POST", acct: DATA });
  ok(old.status === 401 && fresh.status === 200, `C: after a re-grant the pre-revocation token stays refused; a new sign-in works (${old.status}, ${fresh.status})`);
  const boot = await call("/api/admin/administrators", { body: { action: "revoke", accountId: OWN2.id, reason: "try to remove a bootstrap owner" }, session: OT });
  ok(boot.status === 409 && boot.j.error === "bootstrap-owner", `C: a bootstrap owner is changed in configuration, not by a revoke (${boot.status})`);
  // the shared key (primary mode, accounts on) still works and can manage administrators
  ok((await call("/api/admin/courses/list", { key: "K" })).status === 200 && (await call("/api/admin/administrators", { key: "K" })).status === 200, "C: with account administration on, the shared key still works until its mode is changed");
}

// ---- D. removing a bootstrap owner from PLATFORM_OWNERS ---------------------------------------------------------
const s2 = await call("/api/admin/session", { method: "POST", acct: OWN2 });
ok(s2.status === 200 && (await call("/api/admin/courses/list", { session: s2.j.token })).status === 200, "D: the second bootstrap owner signs in and works (control)");
await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "recovery" });
ok((await call("/api/admin/courses/list", { session: s2.j.token })).status === 401 && (await call("/api/admin/session", { method: "POST", acct: OWN2 })).status === 403, "D: removed from PLATFORM_OWNERS, that owner's existing session is refused and it cannot sign in");
ok((await call("/api/admin/courses/list", { session: OT })).status === 200, "D: the remaining owner's session survives the restart (the signing secret is stored, not per-process)");

// ---- E. the shared key as recovery access ------------------------------------------------------------------------
{
  const acc = await call("/api/admin/access", { acct: OWN });
  ok(acc.j.accounts === true && acc.j.key === true && acc.j.role === "owner", `E: /api/admin/access reports accounts + key, and the owner's role (${JSON.stringify(acc.j)})`);
  ok((await call("/api/admin/access", { acct: GOLF })).j.role === null && (await call("/api/admin/access", { acct: STAFF })).j.role === null, "E: /api/admin/access reports no role for a golfer or unrelated staff");
  const ar = await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "recovery archive" }, key: "K" });
  const row = (await activity({ key: "K" })).find((x) => x.reason === "recovery archive");
  ok(ar.j && ar.j.ok && row && row.by === `recovery-key:${fpOfK}`, `E: the recovery key works and its write is audited as recovery-key (${row && row.by})`);
  await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "recovery restore", restore: true }, key: "K" });
  const rn = await call("/api/admin/courses/rename", { body: { id: C1.id, name: "Admin Auth Links", where: "Testville, WI" }, key: "K" });
  const rr = await until(async () => (await activity({ key: "K" })).find((x) => x.op === "admin-action" && String(x.by).startsWith("recovery-key:")));
  ok(rn.j && rn.j.ok && rr, "E: a recovery-key write with no audit row of its own is recorded as recovery-key too");
  ok((await call("/api/admin/session", { key: "K" })).j.kind === "recovery", "E: the gate reports the key as recovery access");
  ok((await call("/api/admin/courses/list", { key: "wrong" })).status === 401, "E: a wrong key is still refused");
}
await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on", ADMIN_KEY_MODE: "off" });
{
  await refusedEverywhere("E: ADMIN_KEY_MODE=off, the correct shared key", { key: "K" }, [401]);
  const chk = await call("/api/admin/check", { method: "POST", key: "K" });
  ok(chk.j.ok === false, "E: /api/admin/check no longer accepts the key");
  ok((await call("/api/admin/access", {})).j.key === false, "E: /api/admin/access reports the key as disabled");
  const w = await call("/api/admin/courses/archive", { body: { id: C1.id, reason: "key off" }, key: "K" });
  ok(w.status === 401 && !(await activity({ session: OT })).some((x) => x.reason === "key off"), "E: a write with the disabled key changes nothing");
  ok((await call("/api/admin/courses/list", { session: OT })).status === 200 && (await call("/api/admin/check", { method: "POST", session: OT })).j.ok === true, "E: account sessions are unaffected by disabling the key");
}
// key off and accounts off: nothing opens
await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_KEY_MODE: "off" });
ok((await call("/api/admin/courses/list", { key: "K" })).status === 401 && (await call("/api/admin/courses/list", { session: OT })).status === 401, "E: with the key off and account administration off, neither credential opens anything (a session token is inert without ADMIN_ACCOUNTS)");

// ---- F. expiry ------------------------------------------------------------------------------------------------
await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on", ADMIN_SESSION_TTL_S: "2" });
{
  const s = await call("/api/admin/session", { method: "POST", acct: OWN });
  const first = await call("/api/admin/courses/list", { session: s.j.token });
  ok(s.status === 200 && first.status === 200 && s.j.exp - Date.now() <= 2000, "F: a 2-second session works while fresh");
  const t0 = Date.now();
  const dead = await until(async () => (await call("/api/admin/courses/list", { session: s.j.token })).status === 401, 10000, 150);
  ok(dead && Date.now() - t0 >= 500, `F: the same token is refused once it expires (after ${Date.now() - t0} ms)`);
  ok(Date.now() >= s.j.exp, "F: and not before its stated expiry");
  const renewed = await call("/api/admin/session", { method: "POST", acct: OWN });
  ok(renewed.status === 200 && renewed.j.token !== s.j.token && (await call("/api/admin/courses/list", { session: renewed.j.token })).status === 200, "F: a still-authorized account renews by signing in again");
  ok((await call("/api/admin/courses/list", { session: OT })).status === 200, "F: (control) the earlier 30-minute token is still inside its own lifetime");
}

// ---- G. (independent review) sign-out, attribution, role split, bootstrap owners ------------------------------
await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on" });
{
  const tok = async (a) => (await call("/api/admin/session", { method: "POST", acct: a })).j;
  // a data-admin on record
  const og = await tok(OWN);
  const dt = await tok(DATA);
  ok(!!og.token && og.role === "owner" && !!dt.token && dt.role === "data-admin", `G: (setup) an owner session and a data-admin session (${og.role}, ${dt.role})`);
  // G1 server-side sign-out: the token presented, and every earlier token of that account, stop working at once
  const o1 = await tok(OWN), o2 = await tok(OWN);
  const noCred = await call("/api/admin/session/end", { method: "POST" });
  const end = await call("/api/admin/session/end", { method: "POST", session: o2.token });
  const a1 = await call("/api/admin/courses/list", { session: o1.token }), a2 = await call("/api/admin/courses/list", { session: o2.token }), a0 = await call("/api/admin/courses/list", { session: og.token });
  ok(noCred.status === 401 && end.status === 200 && end.j.ended === true && a1.status === 401 && a2.status === 401 && a0.status === 401, `G: signing out ends that account's admin sessions on the server: the token used and its earlier tokens are refused (${a2.status}/${a1.status}/${a0.status})`);
  ok((await call("/api/admin/courses/list", { session: dt.token })).status === 200, "G: another administrator's session is unaffected");
  const o3 = await tok(OWN);
  ok(o3.token && (await call("/api/admin/courses/list", { session: o3.token })).status === 200 && (await call("/api/admin/session/end", { method: "POST", session: o2.token })).status === 401, "G: the account signs in again for a new session; the ended token cannot end anything");
  // G2 with accounts on, the shared key's holder cannot write an audit row attributed to a named administrator
  const cat = await catalogDO(); const post = async (p, b) => (await cat.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
  const O = [43.01, -89.01]; const mk18 = (o) => ({ available: true, holes: Array.from({ length: 18 }, (_, i) => ({ ref: i + 1, par: 4, line: [[o[0] + (600 * i) / 110540, o[1]], [o[0] + (600 * i + 340) / 110540, o[1]]], greenC: [o[0] + (600 * i + 340) / 110540, o[1]], tees: [], fairways: [], rough: [], hazards: [] })), counts: { found: 18, courses: 1 } });
  const LK = `${O[0].toFixed(4)},${O[1].toFixed(4)}`; await post("/savemap", { coordkey: LK, name: "earlier map", map: mk18(O) });
  const spoof = `acct:${OWN.id}`;
  const cl = await call("/api/admin/courses/claimmap", { key: "K", body: { id: C1.id, sourceKey: LK, confirm: "This map is Admin Auth Links (whole course)", by: spoof, note: "review G2" } });
  const act = await activity({ session: o3.token }); const rows = act.filter((x) => x.op === "claim" && x.courseId === C1.id && /review G2/.test(x.reason || ""));
  ok(cl.status === 200 && cl.j && cl.j.ok === true && rows.length >= 1, `G: (setup) the key holder assigned an earlier map (${cl.status} ${cl.j && (cl.j.error || "ok")}, ${rows.length} audit rows)`);
  ok(rows.length >= 1 && rows.every((x) => x.by !== spoof && !String(x.by || "").includes(OWN.id)) && rows.some((x) => x.by === `admin-key:${fpOfK}`), `G: the audit rows are attributed to the shared key (admin-key:${fpOfK}), not to the administrator the request named (${[...new Set(rows.map((x) => x.by))].join(", ")})`);
  // G2b the same rule on the golfer-pin review route (accept and dismiss are audited with the decider)
  { const g1 = mk18(O).holes[0].greenC, g2 = mk18(O).holes[1].greenC;
    const s1 = await post("/suggesthole", { coordkey: `cid:${C1.id}`, holeNum: 1, hole: { greenC: [g1[0] + 0.0002, g1[1]], par: 4 }, hasGreen: true, by: "guest", src: "ip:g2b-1" });
    const s2 = await post("/suggesthole", { coordkey: `cid:${C1.id}`, holeNum: 2, hole: { greenC: [g2[0] + 0.0002, g2[1]], par: 4 }, hasGreen: true, by: "guest", src: "ip:g2b-2" });
    const dz = await call("/api/admin/courses/suggestion", { key: "K", body: { id: s1.id, action: "dismiss", reason: "review G2b dismiss", by: spoof } });
    const ac = await call("/api/admin/courses/suggestion", { key: "K", body: { id: s2.id, action: "accept", reason: "review G2b accept", by: spoof } });
    const rows2 = (await activity({ session: o3.token })).filter((x) => /^suggestion-(accept|dismiss)$/.test(x.op) && /review G2b/.test(x.reason || ""));
    ok(s1.filed && s2.filed && dz.status === 200 && dz.j.ok && ac.status === 200 && ac.j.ok && rows2.length === 2, `G: (setup) the key holder decided two golfer pins (${dz.status}/${ac.status} ${ac.j && (ac.j.error || "ok")}, ${rows2.length} audit rows)`);
    ok(rows2.length === 2 && rows2.every((x) => x.by === `admin-key:${fpOfK}`) && !JSON.stringify(rows2).includes(OWN.id), `G: both decisions are attributed to the shared key, not to the administrator the request named (${[...new Set(rows2.map((x) => x.by))].join(", ")})`);
    const rv = (await call(`/api/admin/courses/maprevs?id=${C1.id}`, { session: o3.token })).j.revisions || []; const rr = rv.find((x) => x.op === "suggestion-accept");
    ok(rr && rr.by === `admin-key:${fpOfK}`, `G: and so is the map revision the accept wrote (${rr && rr.by})`);
    // an administrator signed in by account is recorded as that account, whatever the request names
    const s3 = await post("/suggesthole", { coordkey: `cid:${C1.id}`, holeNum: 3, hole: { greenC: [mk18(O).holes[2].greenC[0] + 0.0002, O[1]], par: 4 }, hasGreen: true, by: "guest", src: "ip:g2b-3" });
    const d3 = await call("/api/admin/courses/suggestion", { session: dt.token, body: { id: s3.id, action: "dismiss", reason: "review G2b by account", by: `acct:${OWN.id}` } });
    const row3 = (await activity({ session: o3.token })).find((x) => x.op === "suggestion-dismiss" && /by account/.test(x.reason || ""));
    ok(d3.status === 200 && row3 && row3.by === `acct:${DATA.id}`, `G: a data-admin's decision is recorded as that account (${row3 && row3.by})`); }
  // G3 a data-admin is not handed the list of administrators through the Mapping Center
  const mcD = await call("/api/admin/courses/mapcenter", { session: dt.token }), mcO = await call("/api/admin/courses/mapcenter", { session: o3.token });
  ok(mcD.status === 200 && Array.isArray(mcD.j.admins) && mcD.j.admins.every((x) => x.actor === mcD.j.me) && !mcD.t.includes(OWN.id), `G: the Mapping Center gives a data-admin only itself to assign to (${JSON.stringify(mcD.j.admins)})`);
  ok(mcO.status === 200 && mcO.j.admins.some((x) => x.actor === `acct:${DATA.id}`) && mcO.j.admins.some((x) => x.actor === `acct:${OWN.id}`), "G: an owner still sees every administrator a task can be assigned to");
  // G3b an assignee is a real administrator: not free text, and a data-admin assigns only to itself
  { const cat2 = await catalogDO(); const rp = await (await cat2.fetch("https://do/mc", { method: "POST", body: JSON.stringify({ op: "report", report: { cid: C1.id, layout: null, src: "system", basis: { map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs: [1] }, issues: [{ code: "green-missing", hole: 4, severity: "review", detail: "no green drawn" }] } }) })).json();
    const tid = (((await call("/api/admin/courses/mapcenter", { session: o3.token })).j.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks))).find((t) => t.code === "green-missing") || {}).id;
    const asg = (cred, assignee) => call("/api/admin/courses/mapcenter/task", { ...cred, body: { id: tid, action: "assign", ...(assignee ? { assignee } : {}) } });
    const free = await asg({ session: o3.token }, "acct:a_nobody_at_all"), text = await asg({ session: o3.token }, "the intern"), dOther = await asg({ session: dt.token }, `acct:${OWN.id}`);
    const good = await asg({ session: o3.token }, `acct:${DATA.id}`), self = await asg({ session: dt.token });
    ok(rp.ok && !!tid && free.status === 400 && free.j.error === "unknown-assignee" && text.status === 400 && dOther.status === 400, `G: a task cannot be assigned to an identity that is not an administrator on record, and a data-admin cannot assign to someone else (${free.status}/${text.status}/${dOther.status})`);
    ok(good.status === 200 && good.j.task.assignee === `acct:${DATA.id}` && self.status === 200 && self.j.task.assignee === `acct:${DATA.id}`, "G: an owner assigns to an administrator on record; a data-admin takes a task itself"); }
  // G4 the live clubhouse board (rounds, players, scores) is owner-only
  const chD = await call("/api/clubhouse?lat=43.01&lng=-89.01", { session: dt.token }), chO = await call("/api/clubhouse?lat=43.01&lng=-89.01", { session: o3.token }), chN = await call("/api/clubhouse?lat=43.01&lng=-89.01");
  ok(chD.status === 403 && chO.status === 200 && chN.status === 401, `G: /api/clubhouse refuses a data-admin, serves an owner, and refuses no credential (${chD.status}/${chO.status}/${chN.status})`);
  // G5 a bootstrap owner removed from PLATFORM_OWNERS and added back: the old token does not come back to life
  const second = await signup("r3owner3", "Ona Owner");
  await restart({ PLATFORM_OWNERS: `${OWN.id},${second.id}`, ADMIN_ACCOUNTS: "on" });
  const st = await tok(second); const live = await call("/api/admin/courses/list", { session: st.token });
  await restart({ PLATFORM_OWNERS: OWN.id, ADMIN_ACCOUNTS: "on" });
  const gone = await call("/api/admin/courses/list", { session: st.token }); const keep = await call("/api/admin/courses/list", { session: o3.token });
  await restart({ PLATFORM_OWNERS: `${OWN.id},${second.id}`, ADMIN_ACCOUNTS: "on" });
  const back = await call("/api/admin/courses/list", { session: st.token }); const fresh = await tok(second);
  ok(live.status === 200 && gone.status === 401 && back.status === 401 && fresh.token && (await call("/api/admin/courses/list", { session: fresh.token })).status === 200, `G: a token issued before a bootstrap owner was removed stays dead after the owner is listed again; a new sign-in works (${live.status}/${gone.status}/${back.status})`);
  ok(keep.status === 200 && (await call("/api/admin/courses/list", { session: o3.token })).status === 200, "G: an owner who stayed on the list keeps their session through both changes");
}

await mf.dispose();
try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`p12r3_adminauth: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
