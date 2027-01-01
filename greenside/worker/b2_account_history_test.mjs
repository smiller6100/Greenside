// Package B B-2 / Fix F — signed-in cross-device History + convergence, exercised against the REAL account
// Durable Objects (UserProfile + AccountCred) in the local miniflare/DO environment (not deferred to a
// deployment). A round finished on "device 1" (signed in) is pushed to the account; "device 2" signing in
// with the same credentials sees it in History with the EXACT scores; a duplicate push is reconciled to a
// single record (duplicate-safe by roundId); and the finalized round is eligible for stats.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) { PASS++; } else { FAIL++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: "P", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t.slice(0, 200) }; } };
const ip = (n) => ({ "cf-connecting-ip": n });
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const put = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers });

async function run() {
  console.log("Package B B-2 / Fix F — signed-in cross-device History convergence (real account DOs)");

  // A casual round (so the account round-PUT resolver classifies it as a real prod casual round).
  const made = await J(await post("/api/round", { name: "Convergence", players: [{ id: "p1", name: "You", hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), formats: { net: true } }, ip("203.0.113.5")));
  const code = made.code;

  // Device 1 — sign up.
  const su = await J(await post("/api/account/signup", { username: "golfer_conv1", password: "pw123456", name: "You" }, ip("203.0.113.5")));
  ok(su.ok && su.accountId && su.secret, "F-1: device 1 signs up (account created)");
  const auth1 = { "x-account-id": su.accountId, "x-account-secret": su.secret };

  // Device 1 — push a FINISHED 18-hole round (each hole 5 = par+1), endedAt set (finalized casual).
  const scores = { p1: {} }; for (let h = 1; h <= 18; h++) scores.p1[h] = 5;
  const snap = { code, savedAt: Date.now(), me: "p1", name: "Convergence", course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), players: [{ id: "p1", name: "You", hcp: 10 }], scores, stats: {}, formats: { net: true }, endedAt: Date.now(), source: "casual", env: "prod" };
  const pr = await J(await put("/api/account/round", snap, auth1));
  ok(pr && pr.ok !== false, "F-2: device 1's finished round is accepted by the account (push confirmed)");

  // Device 2 — log in with the same credentials, then sync down (GET /me) and find the round with EXACT scores.
  const li = await J(await post("/api/account/login", { username: "golfer_conv1", password: "pw123456" }, ip("203.0.113.9")));
  ok(li.ok && li.accountId === su.accountId, "F-3: device 2 logs in with the same credentials");
  const auth2 = { "x-account-id": li.accountId, "x-account-secret": li.secret };
  const me2 = await J(await get("/api/account/me", auth2));
  const rounds2 = me2.rounds || me2.history || [];
  const r2 = rounds2.find((r) => r.code === code);
  ok(!!r2, "F-3: device 2 sees the round in History after sign-in (confirmed cross-device sync)");
  ok(r2 && [1, 9, 18].every((h) => (r2.scores?.p1 || {})[h] === 5), "F-3: device 2 sees the EXACT scores (not merely a populated cell)");
  ok(r2 && r2.endedAt > 0, "F-3: the round is finalized on the server (endedAt present → stats-eligible)");

  // Duplicate safety — device 2 pushes the SAME round (a newer savedAt); History must hold ONE record.
  const snap2 = { ...snap, savedAt: Date.now() + 1000, scores: { p1: { ...scores.p1, 1: 4 } } };   // a correction on hole 1
  const pr2 = await J(await put("/api/account/round", snap2, auth2));
  ok(pr2 && pr2.ok !== false, "F-4: a second push of the same round is accepted");
  const me3 = await J(await get("/api/account/me", auth1));
  const rounds3 = (me3.rounds || me3.history || []).filter((r) => r.code === code);
  ok(rounds3.length === 1, `F-4: the round is duplicate-safe — exactly ONE record for the roundId (${rounds3.length})`);
  ok(rounds3[0] && (rounds3[0].scores?.p1 || {})[1] === 4, "F-4: the newer correction converged (hole 1 = 4), no duplicate row");

  console.log(`Package B B-2 / Fix F account convergence: ${PASS} passed, ${FAIL} failed`);
  if (FAIL) process.exit(1);
}
run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
