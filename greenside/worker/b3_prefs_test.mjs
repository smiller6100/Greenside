// Package B B-3 — cross-device golfer preferences (favorite/recent courses, default format, handicap mode,
// recent partners), against the REAL account DOs (UserProfile + AccountCred). Verifies the server contract:
// prefs round-trip, validation/caps, and ACCOUNT ISOLATION (one golfer's prefs never return for another).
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
  console.log("Package B B-3 — cross-device preferences (real account DOs)");

  const a = await J(await post("/api/account/signup", { username: "prefs_a", password: "pw123456", name: "Ann" }, ip("203.0.113.5")));
  const b = await J(await post("/api/account/signup", { username: "prefs_b", password: "pw123456", name: "Bo" }, ip("203.0.113.6")));
  ok(a.ok && b.ok, "B3: two accounts created");
  const authA = { "x-account-id": a.accountId, "x-account-secret": a.secret };
  const authB = { "x-account-id": b.accountId, "x-account-secret": b.secret };

  // Ann pushes prefs: a favorite + a recent course, a default format and handicap mode, a recent partner.
  const prefsA = {
    courses: [
      { id: "c1", name: "Blossom GC", where: "Verona, WI", lat: 43.0, lng: -89.5, fav: true, played: 500 },
      { id: "c2", name: "Harbor Links", where: "Port Washington, NY", played: 300 },
    ],
    formats: { net: true, gross: false, stableford: true },
    hcpMode: "course",
    recentPlayers: [{ name: "Dana", hcp: 8 }, { name: "Sam", hcp: 12 }],
  };
  const putRes = await J(await put("/api/account/prefs", prefsA, authA));
  ok(putRes.ok, "B3: PUT /api/account/prefs stores the golfer's preferences");

  // Ann on another device: /me returns the prefs.
  const meA = await J(await get("/api/account/me", authA));
  ok(meA.prefs && Array.isArray(meA.prefs.courses) && meA.prefs.courses.length === 2, "B3: /me returns the stored courses (cross-device)");
  ok(meA.prefs.courses.find((c) => c.name === "Blossom GC")?.fav === true, "B3: the favorite flag is preserved across devices");
  ok(meA.prefs.formats?.stableford === true && meA.prefs.hcpMode === "course", "B3: default formats + handicap mode follow the golfer");
  ok(Array.isArray(meA.prefs.recentPlayers) && meA.prefs.recentPlayers.length === 2, "B3: recent partners follow the golfer");

  // ACCOUNT ISOLATION — Bo's /me never returns Ann's prefs.
  const meB = await J(await get("/api/account/me", authB));
  ok(!meB.prefs || !(meB.prefs.courses || []).some((c) => c.name === "Blossom GC"), "B3: another account does NOT receive the first golfer's courses (no leak)");

  // Favorite removal synchronizes: Ann re-pushes with Blossom un-favorited and Harbor removed.
  await put("/api/account/prefs", { courses: [{ id: "c1", name: "Blossom GC", where: "Verona, WI", fav: false, played: 500 }] }, authA);
  const meA2 = await J(await get("/api/account/me", authA));
  ok(meA2.prefs.courses.length === 1 && meA2.prefs.courses[0].fav === false, "B3: favorite removal + list changes synchronize (client sends the merged list)");

  // VALIDATION — malformed course entries are dropped; a nameless/idless course never persists.
  await put("/api/account/prefs", { courses: [{ id: "", name: "" }, { id: "ok", name: "Pebble", fav: true }, { nonsense: 1 }] }, authB);
  const meB2 = await J(await get("/api/account/me", authB));
  ok(meB2.prefs.courses.length === 1 && meB2.prefs.courses[0].name === "Pebble", "B3: malformed course entries are rejected server-side (never fabricated)");

  // Unauthorized push is refused.
  const unauth = await put("/api/account/prefs", { courses: [] }, { "x-account-id": a.accountId, "x-account-secret": "wrong" });
  ok(unauth.status === 401, "B3: a prefs push with a bad secret is refused (401)");

  console.log(`Package B B-3 preferences: ${PASS} passed, ${FAIL} failed`);
  await mf.dispose();
  process.exit(FAIL ? 1 : 0);
}
run();
