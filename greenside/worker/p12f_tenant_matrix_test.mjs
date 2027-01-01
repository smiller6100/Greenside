// P12 final (workstream H) — CROSS-TENANT ACCESS MATRIX over every organization-scoped route.
//
//   1. ENUMERATION. Every `/api/org/...` route pattern is read out of the Worker's source (worker/index.ts and the
//      route modules). Each pattern must have an entry in COVER below, and each alternation inside a pattern (the
//      action lists) must be covered action by action. A route added later without a matrix entry FAILS this test.
//   2. REFUSAL. Two clubs exist: Alpha (the victim, with an outing, a tournament, a club league, a club Ryder Cup, a
//      display key, staff and a named golfer) and Bravo. Bravo's OWNER (full rights in Bravo) sends every request
//      at Alpha. Each must be refused with the exact status listed, must not answer ok:true, and must not contain
//      any of Alpha's private strings.
//   3. SWAPPED RESOURCE. For event routes, Bravo's owner also asks through Bravo's own id for Alpha's event code:
//      membership of the club in the URL must not open another club's event.
//   4. CONTROL. Alpha's owner sends the same request and gets a different answer that is not a route-level
//      "Not found", a 401 or a membership refusal, so every row is a real route reached with the right method (a typo in the matrix cannot pass as a "refusal").
//   5. NO SIDE EFFECT. After the whole matrix Alpha's members, name, events, display state and invite count are
//      unchanged, and no Bravo account is a member of Alpha.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p12f_tenant_matrix_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
console.log("P12 final — cross-tenant access matrix (every organization-scoped route)");
let pass = 0, fail = 0;
// With the caller's OWN club id and another club's event code, every route answers 403 (not this club's event)
// except the outing detail read, which looks the code up in the caller's club and answers 404 (no such event there).
const SWAP_404 = new Set(["outing-detail"]);
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const B0 = "http://x";
const PERSIST = mkdtempSync(join(tmpdir(), "p12ftenant-"));
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
const send = async (method, p, a, body, h = {}) => {
  const r = await mf.dispatchFetch(B0 + p, { method, headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ }
  try { r.webSocket?.accept(); r.webSocket?.close(); } catch { /* */ }
  return { status: r.status, j, t };
};
const acct = async (n) => { const d = (await send("POST", "/api/account/create", null, { name: n })).j; return { id: d.accountId, secret: d.secret, name: n }; };

// ---------------------------------------------------------------- 1. enumerate the route patterns from the source
const SRC = ["worker/lastRole.ts", "worker/index.ts", "worker/facilityRoutes.ts", "worker/tournamentRoutes.ts", "worker/tourShareRoutes.ts", "worker/spectRoutes.ts", "worker/tourT6Routes.ts", "worker/tourLive.ts", "worker/registration.ts", "worker/repeatOuting.ts", "worker/storeRelease.ts", "worker/compDelete.ts", "worker/courseAccess.ts"];
const found = new Map(); // pattern source -> [files]
for (const f of SRC) {
  let txt = ""; try { txt = readFileSync(process.cwd() + "/" + f, "utf8"); } catch { continue; }
  const START = "/^\\/api\\/org";
  for (let i = txt.indexOf(START); i >= 0; i = txt.indexOf(START, i + 1)) {
    let j = i + 1, cls = false;
    for (; j < txt.length; j++) { const ch = txt[j]; if (ch === "\\") { j++; continue; } if (ch === "[") cls = true; else if (ch === "]") cls = false; else if (ch === "/" && !cls) break; else if (ch === "\n") break; }
    const pat = txt.slice(i + 1, j); (found.get(pat) || found.set(pat, []).get(pat)).push(f);
  }
  for (const m of txt.matchAll(/path === "(\/api\/org\/[^"]+)"/g)) { const pat = "=" + m[1]; (found.get(pat) || found.set(pat, []).get(pat)).push(f); }
}
// Every worker source file that mentions /api/org must be in SRC (a new route module cannot hide from the matrix).
{
  const { readdirSync } = await import("node:fs");
  const mention = readdirSync(process.cwd() + "/worker").filter((f) => f.endsWith(".ts") && !f.startsWith("_") && /\\\/api\\\/org|"\/api\/org\//.test(readFileSync(process.cwd() + "/worker/" + f, "utf8"))).map((f) => "worker/" + f).sort();
  ok(mention.every((f) => SRC.includes(f)), `enumeration: every worker file with an /api/org route pattern is scanned (unscanned: ${mention.filter((f) => !SRC.includes(f)).join(", ") || "none"})`);
}
const ORG = "([A-Za-z0-9_-]+)", ORGN = "[A-Za-z0-9_-]+", CODE = "([A-Za-z0-9]+)", TC = "([A-Za-z0-9]{3,12})";
const E = (s) => s.replace(/\//g, "\\/");
const OM_ACTIONS = ["get", "branding", "invite", "accept", "revoke", "setrole", "transfer-initiate", "transfer-accept", "transfer-apply", "reset", "ranger", "pace-settings"];
const SCORING_OPS = null; // read from the source pattern below (the list is long and grows)
// pattern source -> the matrix row ids that cover it ("" = not a tenant route, with the reason)
const COVER = {
  [`^${E("/api/org/")}([A-Za-z0-9_-]{1,64})${E("/")}(league|cup|outing|tournament)${E("/")}${TC}${E("/delete")}$`]: ["delete-outing", "delete-tournament", "delete-league", "delete-cup"], // P15
  [`^${E("/api/org/")}${ORG}${E("/")}(outing|tournament|league|cup)$`]: ["outing-create", "tournament-create", "league-create", "cup-create"], // the entitlement pre-check on the same create routes
  [`^${E("/api/org/")}${ORG}${E("/")}(league|cup|competitions)(${E("/")}|$)`]: ["league-create", "cup-create", "league-console", "cup-console", "competitions"], // response scrub + module prefix
  [`^${E("/api/org/")}${ORGN}${E("/")}(league|cup|competitions)(${E("/")}|$)`]: ["league-create", "cup-create", "league-console", "cup-console", "competitions"],
  [`^${E("/api/org/")}${ORGN}${E("/")}(league|cup)$`]: ["league-create", "cup-create"],
  [`^${E("/api/org/")}${ORGN}${E("/")}(league|cup)${E("/")}${TC}${E("/console")}$`]: ["league-console", "cup-console"],
  [`^${E("/api/org/")}${ORG}${E("/outing/")}${CODE}${E("/registration")}$`]: ["registration-get", "registration-post"],
  [`^${E("/api/org/")}${ORG}${E("/outing/")}${CODE}${E("/registrations")}(${E("/")}(export|import))?$`]: ["registrations", "registrations-export", "registrations-import"],
  [`^${E("/api/org/")}${ORG}${E("/reset")}$`]: ["om-reset"],
  [`^${E("/api/org/")}${ORG}${E("/outing")}$`]: ["outing-create"],
  [`^${E("/api/org/")}${ORG}${E("/board")}$`]: ["board"],
  [`^${E("/api/org/")}${ORG}${E("/tv")}$`]: ["tv-member", "tv-foreign-key", "tv-anon"],
  [`^${E("/api/org/")}${ORG}${E("/tv-key")}$`]: ["tv-key-rotate", "tv-key-disable"],
  [`^${E("/api/org/")}${ORG}${E("/pace-share-info")}$`]: ["pace-share-info-public"],
  [`^${E("/api/org/")}${ORG}${E("/pace-links")}$`]: ["pace-links"],
  [`^${E("/api/org/")}${ORG}${E("/reports")}$`]: ["reports"],
  [`^${E("/api/org/")}${ORG}${E("/intel")}$`]: ["intel"],
  [`^${E("/api/org/")}([A-Za-z0-9_-]{1,64})${E("/course-data")}(?:${E("/")}([A-Za-z0-9_-]{1,64}))?(?:${E("/")}(correct|carddraft|scan|today))?$`]: ["course-data", "course-data-one", "course-data-correct", "course-data-draft", "course-data-scan", "course-data-today"],
  [`^${E("/api/org/")}${ORG}${E("/outing/")}${CODE}$`]: ["outing-view"],
  [`^${E("/api/org/")}${ORG}${E("/outing/")}${CODE}${E("/detail")}$`]: ["outing-detail"],
  [`^${E("/api/org/")}${ORG}${E("/outing/")}${CODE}${E("/schedule")}$`]: ["outing-schedule"],
  [`^${E("/api/org/")}${ORG}${E("/outing/")}${CODE}${E("/repeat")}$`]: ["outing-repeat"],
  [`^${E("/api/org/")}${ORG}${E("/")}(${OM_ACTIONS.join("|")})$`]: OM_ACTIONS.map((a) => "om-" + a),
  [`^${E("/api/org/")}${ORG}${E("/tournament")}$`]: ["tournament-create"],
  [`^${E("/api/org/")}${ORG}${E("/tournament/")}${TC}${E("/admin")}$`]: ["tournament-admin"],
  [`^${E("/api/org/")}${ORG}${E("/tournament/")}${TC}${E("/share")}$`]: ["tournament-share"],
  [`^${E("/api/org/")}${ORG}${E("/tv-tour")}$`]: ["tv-tour-member", "tv-tour-foreign-key"],
  [`^${E("/api/org/")}${ORG}${E("/tv-live")}$`]: ["tv-live-foreign-key"],
  [`^${E("/api/org/")}${ORG}${E("/display-live")}$`]: ["display-live-foreign-key"],
  [`^${E("/api/org/")}${ORG}${E("/tv-brand")}$`]: ["tv-brand-member", "tv-brand-foreign-key"],
  [`^${E("/api/org/")}${ORG}${E("/watch-extras")}$`]: ["watch-extras-foreign-key"],
  [`^${E("/api/org/")}${ORG}${E("/event-brand/")}${TC}$`]: ["event-brand-get", "event-brand-post"],
  // Routes added by the other final workstreams (course displays: B; the test club's simulation: D).
  [`^${E("/api/org/")}${ORG}${E("/display")}$`]: ["display-member", "display-foreign-key", "display-anon"],
  [`^${E("/api/org/")}${ORG}${E("/course-map")}$`]: ["course-map-member", "course-map-foreign-key", "course-map-anon"],
  [`^${E("/api/org/")}${ORG}${E("/display-course")}$`]: ["display-course-set", "display-course-clear"],
  [`^${E("/api/org/")}${ORG}${E("/sim")}$`]: ["sim-start", "sim-stop"],
  // Not tenant routes: they name no club, or only the platform owner's own test club (covered by p12r3_sandbox).
  "=/api/org/create": "",
  "=/api/org/test-club": "",
  "=/api/org/test-club/activity": "",
  "=/api/org/test-club/course-reset": "",
};
const scoringPat = [...found.keys()].find((p) => p.includes(E("/scoring")));
ok(!!scoringPat, "enumeration: the outing scoring route pattern is present in the source");
const scoringOps = scoringPat ? (scoringPat.match(/scoring\(\\\/\(([a-z|-]+)\)\)\?\$$/) || [])[1]?.split("|") || [] : [];
ok(scoringOps.length >= 20 && scoringOps.includes("assign") && scoringOps.includes("claim-cards"), `enumeration: the scoring action list was read from the source (${scoringOps.length} actions)`);
if (scoringPat) COVER[scoringPat] = ["scoring-get", ...scoringOps.map((o) => "scoring-" + o)];
for (const [pat, files] of found) ok(Object.prototype.hasOwnProperty.call(COVER, pat), `enumeration: route pattern has a matrix entry: ${pat}  (${[...new Set(files)].join(", ")})`);
for (const pat of Object.keys(COVER)) ok(found.has(pat), `enumeration: matrix entry still matches a route in the source: ${pat}`);
ok(found.size >= 28, `enumeration: ${found.size} organization route patterns found in the source`);

// ---------------------------------------------------------------- fixtures: two clubs
const A = await acct("Alpha Owner"), Bo = await acct("Bravo Owner"), AM = await acct("Alpha Manager");
const ALPHA = (await send("POST", "/api/org/create", A, { name: "Alpha Private Club" })).j.orgId;
const BRAVO = (await send("POST", "/api/org/create", Bo, { name: "Bravo Golf Club" })).j.orgId;
ok(ALPHA && BRAVO && ALPHA !== BRAVO, "setup: two separate clubs");
{ const inv = (await send("POST", `/api/org/${ALPHA}/invite`, A, { role: "manager" })).j; const ac = (await send("POST", `/api/org/${ALPHA}/accept`, AM, { code: inv.code })).j; ok(ac && ac.ok, "setup: Alpha has a manager"); }
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: SI[i] }));
const CARD = { customCard: { reason: "club card" }, id: "alpha1", name: "Alpha Private Club", where: "Alphaville, WI", lat: 43.1, lng: -88.1, teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
const CUPCOURSE = { name: "Alpha Private Club", where: "Alphaville, WI", lat: 43.1, lng: -88.1, holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })) };
const mkOuting = (org, a, name, player) => send("POST", `/api/org/${org}/outing`, a, { name, customCard: { reason: "test scorecard" }, courseName: name, lat: 43.1, lng: -88.1, course, groupCount: 1, players: [{ id: "p1", name: player, hcp: 7, group: "1" }] });
const AO = (await mkOuting(ALPHA, A, "Alpha Secret Outing", "Zelda Alphaplayer")).j?.code;
const BOUT = (await mkOuting(BRAVO, Bo, "Bravo Open Day", "Bob Bravoplayer")).j?.code;
const AT = (await send("POST", `/api/org/${ALPHA}/tournament`, A, { cfg: { name: "Alpha Secret Medal", startsAt: Date.now() + 86400000, course: CARD }, lat: 43.1, lng: -88.1 })).j?.code;
const AL = (await send("POST", `/api/org/${ALPHA}/league`, A, { name: "Alpha Secret League" })).j?.code;
const AC = (await send("POST", `/api/org/${ALPHA}/cup`, A, { cfg: { name: "Alpha Secret Cup", course: CUPCOURSE } })).j?.code;
ok(AO && BOUT && AT && AL && AC, `setup: Alpha owns an outing, a tournament, a league and a Ryder Cup; Bravo owns an outing (${[AO, AT, AL, AC, BOUT].map((x) => (x ? "ok" : "MISSING")).join(" ")})`);
const AKEY = (await send("POST", `/api/org/${ALPHA}/tv-key`, A, {})).j?.key, BKEY = (await send("POST", `/api/org/${BRAVO}/tv-key`, Bo, {})).j?.key;
ok(AKEY && BKEY && AKEY !== BKEY, "setup: each club has its own display key");
const SECRETS = ["Alpha Private Club", "Alpha Secret", "Zelda Alphaplayer", "Alpha Manager", AM.id, A.id, AKEY, AO, AT, AL, AC];
const snapshot = async () => { const v = (await send("GET", `/api/org/${ALPHA}/get`, A)).j || {}; return JSON.stringify({ name: v.org?.name, members: v.members, events: (v.events || []).map((e) => [e.type, e.code, e.name]), tv: v.tvDisplay?.enabled, invites: (v.invites || []).length, pace: v.pace || null, branding: v.org?.branding || v.branding || null }); };
const before = await snapshot();
ok(before.includes(AM.id) && before.includes(AO), "setup: Alpha's own owner reads its members and events");

// ---------------------------------------------------------------- 2. the matrix
// id, method, path (o = club id in the URL, c = { o: outing, t: tournament, l: league, k: cup } codes), body, headers,
// expect = the exact refusal status for the OUTSIDER (default 403), swap = also try Bravo's id with Alpha's code.
const WS = (key) => ({ Upgrade: "websocket", "Sec-WebSocket-Protocol": `gs2-spect.1, k.${key}, s.${"ab".repeat(10)}` });
const ROWS = [
  { id: "outing-create", m: "POST", p: (o) => `/api/org/${o}/outing`, body: { name: "Injected", courseName: "Injected", customCard: { reason: "x" }, course, lat: 43.1, lng: -88.1, players: [] } },
  { id: "tournament-create", m: "POST", p: (o) => `/api/org/${o}/tournament`, body: { cfg: { name: "Injected", startsAt: Date.now() + 86400000, course: CARD }, lat: 43.1, lng: -88.1 } },
  { id: "league-create", m: "POST", p: (o) => `/api/org/${o}/league`, body: { name: "Injected League" } },
  { id: "cup-create", m: "POST", p: (o) => `/api/org/${o}/cup`, body: { cfg: { name: "Injected Cup", course: CUPCOURSE } } },
  { id: "league-console", m: "POST", p: (o, c) => `/api/org/${o}/league/${c.l}/console`, swap: true },
  { id: "cup-console", m: "POST", p: (o, c) => `/api/org/${o}/cup/${c.k}/console`, swap: true },
  // P15: deleting an event. The outsider sends the CONFIRMED request, so a hole here would empty Alpha.
  ...[["outing", "o"], ["tournament", "t"], ["league", "l"], ["cup", "k"]].map(([kind, k]) => ({ id: "delete-" + kind, m: "POST", p: (o, c) => `/api/org/${o}/${kind}/${c[k]}/delete`, body: { confirm: true }, swap: true, ownerSkip: "would delete Alpha's event; the owner path is covered by p15_delete_test" })),
  { id: "competitions", m: "GET", p: (o) => `/api/org/${o}/competitions` },
  { id: "registration-get", m: "GET", p: (o, c) => `/api/org/${o}/outing/${c.o}/registration`, swap: true },
  { id: "registration-post", m: "POST", p: (o, c) => `/api/org/${o}/outing/${c.o}/registration`, body: { action: "open" }, swap: true },
  { id: "registrations", m: "GET", p: (o, c) => `/api/org/${o}/outing/${c.o}/registrations`, swap: true },
  { id: "registrations-export", m: "GET", p: (o, c) => `/api/org/${o}/outing/${c.o}/registrations/export`, swap: true },
  { id: "registrations-import", m: "POST", p: (o, c) => `/api/org/${o}/outing/${c.o}/registrations/import`, body: { rows: [{ name: "Injected Golfer" }] }, swap: true },
  { id: "scoring-get", m: "GET", p: (o, c) => `/api/org/${o}/outing/${c.o}/scoring`, swap: true },
  ...scoringOps.map((op) => ({ id: "scoring-" + op, m: "POST", p: (o, c) => `/api/org/${o}/outing/${c.o}/scoring/${op}`, body: { pid: "p1", group: "1", name: "Injected" }, swap: true, ownerMayMatch: false })),
  { id: "board", m: "GET", p: (o) => `/api/org/${o}/board` },
  { id: "tv-member", m: "GET", p: (o) => `/api/org/${o}/tv` },
  { id: "tv-foreign-key", m: "GET", p: (o) => `/api/org/${o}/tv`, h: { "x-tv-key": BKEY }, anon: true, ownerH: { "x-tv-key": AKEY } },
  { id: "tv-anon", m: "GET", p: (o) => `/api/org/${o}/tv`, anon: true, expect: 401, ownerH: { "x-tv-key": AKEY } },
  { id: "tv-key-rotate", m: "POST", p: (o) => `/api/org/${o}/tv-key`, body: {}, ownerSkip: "rotating Alpha's key would change the fixture; the owner path is exercised in setup" },
  { id: "tv-key-disable", m: "POST", p: (o) => `/api/org/${o}/tv-key`, body: { action: "disable" }, ownerSkip: "disabling Alpha's display would change the fixture" },
  { id: "pace-links", m: "POST", p: (o) => `/api/org/${o}/pace-links`, body: { action: "remove", code: "S0123456789" } },
  { id: "reports", m: "GET", p: (o) => `/api/org/${o}/reports` },
  { id: "intel", m: "GET", p: (o) => `/api/org/${o}/intel` },
  // A club's own course: everything a club with a linked course can do is in course_access_test; here, that another club's people never get in.
  { id: "course-data", m: "GET", p: (o) => `/api/org/${o}/course-data` },
  ...[["one", "GET", ""], ["correct", "POST", "/correct"], ["draft", "POST", "/carddraft"], ["scan", "POST", "/scan"], ["today", "POST", "/today"]].map(([id, m, end]) => ({ id: "course-data-" + id, m, p: (o) => `/api/org/${o}/course-data/c_other${end}`, body: m === "POST" ? { holes: [{ num: 1, par: 5 }] } : undefined, ownerSkip: "no course is linked to Alpha, so its own owner is refused as well; the owner path is in course_access_test" })),
  { id: "outing-view", m: "GET", p: (o, c) => `/api/org/${o}/outing/${c.o}`, swap: true },
  { id: "outing-detail", m: "GET", p: (o, c) => `/api/org/${o}/outing/${c.o}/detail`, swap: true },
  { id: "outing-schedule", m: "POST", p: (o, c) => `/api/org/${o}/outing/${c.o}/schedule`, body: { startsAt: Date.now() + 3600000, tz: "America/Chicago" }, swap: true },
  { id: "outing-repeat", m: "POST", p: (o, c) => `/api/org/${o}/outing/${c.o}/repeat`, body: { at: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10) + "T09:00", tz: "America/Chicago" }, swap: true },
  { id: "om-get", m: "GET", p: (o) => `/api/org/${o}/get` },
  { id: "om-branding", m: "POST", p: (o) => `/api/org/${o}/branding`, body: { name: "Taken Over", branding: { color: "#000000" } } },
  { id: "om-invite", m: "POST", p: (o) => `/api/org/${o}/invite`, body: { role: "admin" }, ownerSkip: "would add an invite to the fixture; the owner path is exercised in setup" },
  { id: "om-accept", m: "POST", p: (o) => `/api/org/${o}/accept`, body: { code: "WRONGCODE" }, expect: 200, okFalse: true, ownerSkip: "accepting needs an invite code; the member path is exercised in setup" },
  { id: "om-revoke", m: "POST", p: (o) => `/api/org/${o}/revoke`, body: { accountId: AM.id }, ownerSkip: "would remove Alpha's manager" },
  { id: "om-setrole", m: "POST", p: (o) => `/api/org/${o}/setrole`, body: { accountId: Bo.id, newRole: "admin" }, ownerSkip: "would change Alpha's staff" },
  { id: "om-transfer-initiate", m: "POST", p: (o) => `/api/org/${o}/transfer-initiate`, body: { toAccountId: Bo.id }, ownerSkip: "would start an ownership transfer" },
  { id: "om-transfer-accept", m: "POST", p: (o) => `/api/org/${o}/transfer-accept`, body: {}, expect: 200, okFalse: true, ownerSkip: "no transfer is pending" },
  { id: "om-transfer-apply", m: "POST", p: (o) => `/api/org/${o}/transfer-apply`, body: {}, ownerSkip: "no transfer is pending" },
  { id: "om-reset", m: "POST", p: (o) => `/api/org/${o}/reset`, body: {} },
  { id: "om-ranger", m: "POST", p: (o) => `/api/org/${o}/ranger`, body: { action: "contact", code: "X", note: "Injected" } },
  { id: "om-pace-settings", m: "POST", p: (o) => `/api/org/${o}/pace-settings`, body: { acceptShared: true, targetMin18: 100 }, ownerSkip: "would change Alpha's pace settings" },
  { id: "tournament-admin", m: "POST", p: (o, c) => `/api/org/${o}/tournament/${c.t}/admin`, body: { action: "rename", name: "Taken Over" }, swap: true },
  { id: "tournament-share", m: "POST", p: (o, c) => `/api/org/${o}/tournament/${c.t}/share`, body: { action: "create" }, swap: true, ownerSkip: "would mint a spectator link on the fixture" },
  { id: "tv-tour-member", m: "GET", p: (o) => `/api/org/${o}/tv-tour` },
  { id: "tv-tour-foreign-key", m: "GET", p: (o) => `/api/org/${o}/tv-tour`, h: { "x-tv-key": BKEY }, anon: true, ownerH: { "x-tv-key": AKEY } },
  { id: "display-member", m: "GET", p: (o) => `/api/org/${o}/display` },
  { id: "display-foreign-key", m: "GET", p: (o) => `/api/org/${o}/display`, h: { "x-tv-key": BKEY }, anon: true, ownerH: { "x-tv-key": AKEY } },
  { id: "display-anon", m: "GET", p: (o) => `/api/org/${o}/display`, anon: true, expect: 401, ownerH: { "x-tv-key": AKEY } },
  { id: "course-map-member", m: "GET", p: (o) => `/api/org/${o}/course-map` },
  { id: "course-map-foreign-key", m: "GET", p: (o) => `/api/org/${o}/course-map`, h: { "x-tv-key": BKEY }, anon: true, ownerH: { "x-tv-key": AKEY } },
  { id: "course-map-anon", m: "GET", p: (o) => `/api/org/${o}/course-map`, anon: true, expect: 401, ownerH: { "x-tv-key": AKEY } },
  // an id the catalog does not hold: the outsider is refused for not being a member (403), the owner for the id (422)
  { id: "display-course-set", m: "POST", p: (o) => `/api/org/${o}/display-course`, body: { courseId: "c_0000000000" } },
  { id: "display-course-clear", m: "POST", p: (o) => `/api/org/${o}/display-course`, body: { action: "clear" } },
  { id: "sim-start", m: "POST", p: (o) => `/api/org/${o}/sim`, body: { action: "start", groups: 4, speed: 60 }, ownerSkip: "simulated activity exists for the test club only: an ordinary club's own owner is refused the same way (asserted below)" },
  { id: "sim-stop", m: "POST", p: (o) => `/api/org/${o}/sim`, body: { action: "stop" }, ownerSkip: "as sim-start" },
  { id: "tv-brand-member", m: "GET", p: (o) => `/api/org/${o}/tv-brand` },
  { id: "tv-brand-foreign-key", m: "GET", p: (o) => `/api/org/${o}/tv-brand`, h: { "x-tv-key": BKEY }, anon: true, ownerH: { "x-tv-key": AKEY } },
  { id: "watch-extras-foreign-key", m: "GET", p: (o) => `/api/org/${o}/watch-extras`, h: { "x-watch-key": BKEY }, anon: true, ownerSkip: "a spectator link's own extras are covered by display_gap3_test" },
  { id: "event-brand-get", m: "GET", p: (o, c) => `/api/org/${o}/event-brand/${c.o}`, swap: true },
  { id: "event-brand-post", m: "POST", p: (o, c) => `/api/org/${o}/event-brand/${c.o}`, body: { title: "Injected banner", banner: null }, swap: true, ownerSkip: "would change the fixture's branding; the owner path is covered by display_gap3_test" },
  { id: "display-live-foreign-key", m: "GET", p: (o) => `/api/org/${o}/display-live`, h: WS(BKEY), anon: true, ownerSkip: "the display's own push socket is covered by display_gap3_test" },
  { id: "tv-live-foreign-key", m: "GET", p: (o) => `/api/org/${o}/tv-live`, h: WS(BKEY), anon: true, ownerSkip: "the display's own socket is covered by cup9_tv_test" },
];
// every matrix id named in COVER has a row, and every row is named by a pattern
{
  const ids = new Set(ROWS.map((r) => r.id)); const named = new Set(Object.values(COVER).flat().filter(Boolean));
  named.delete("pace-share-info-public");
  for (const id of named) ok(ids.has(id), `matrix: a row exists for ${id}`);
  for (const id of ids) ok(named.has(id), `matrix: row ${id} belongs to an enumerated route pattern`);
}
const codes = { o: AO, t: AT, l: AL, k: AC };
const leak = (t) => SECRETS.filter((s) => s && String(t).includes(s));
const statuses = {}, outsider = {};
for (const r of ROWS) {
  const want = r.expect || 403;
  // (a) Bravo's owner (or, for key routes, nobody signed in holding Bravo's key) at Alpha
  const o = await send(r.m, r.p(ALPHA, codes), r.anon ? null : Bo, r.body, r.h || {});
  statuses[r.id] = o.status;
  ok(o.status === want, `${r.id}: another club's ${r.anon ? "display key / no sign-in" : "owner"} is refused with ${want} (got ${o.status} ${o.t.slice(0, 80)})`);
  ok(r.okFalse ? !!o.j && o.j.ok === false : !(o.j && o.j.ok === true), `${r.id}: the refusal ${r.okFalse ? "answers ok:false" : "does not answer ok:true"}`);
  ok(leak(o.t).length === 0, `${r.id}: the refusal carries none of Alpha's private data (${leak(o.t).join(", ")})`);
  // (b) nobody signed in at all
  if (!r.anon) { const n = await send(r.m, r.p(ALPHA, codes), null, r.body); ok(n.status === 401 && leak(n.t).length === 0, `${r.id}: without a sign-in the answer is 401 (got ${n.status})`); }
  // (c) Bravo's own id in the URL, Alpha's event code
  if (r.swap) { const s = await send(r.m, r.p(BRAVO, codes), Bo, r.body); const sw = SWAP_404.has(r.id) ? 404 : 403; ok(s.status === sw && !(s.j && s.j.ok === true) && leak(s.t).length === 0, `${r.id}: Bravo's own club id does not open Alpha's event: ${sw} (${s.status} ${s.t.slice(0, 60)})`); }
  outsider[r.id] = o;
}
// The one deliberately public club route: it says only whether the club accepts shared pace, and its display name.
{
  const p = await send("GET", `/api/org/${ALPHA}/pace-share-info`, Bo);
  ok(p.j && Object.keys(p.j).sort().join(",") === "club,ok,open", `pace-share-info (public by design): only { ok, open, club } is returned (${Object.keys(p.j || {}).join(",")})`);
  ok(leak(p.t).filter((s) => s !== "Alpha Private Club").length === 0, "pace-share-info: nothing beyond the club's display name");
}

// Simulated course activity is the test club's alone: Alpha's own owner cannot start it for Alpha, and nothing simulated
// reaches Alpha's display.
{
  const own = await send("POST", `/api/org/${ALPHA}/sim`, A, { action: "start", groups: 4, speed: 60 });
  ok(own.status === 403 && own.j && own.j.error === "test-club-only", `sim: an ordinary club's own owner is refused (${own.status} ${own.t.slice(0, 60)})`);
  const d = await send("GET", `/api/org/${ALPHA}/display`, null, null, { "x-tv-key": AKEY });
  ok(d.status === 200 && d.j && d.j.simulated === undefined && Array.isArray(d.j.markers) && d.j.markers.length === 0 && !/Simulated/.test(d.t), `sim: Alpha's display carries nothing simulated (${d.status})`);
}

// ---------------------------------------------------------------- 5. nothing changed in Alpha
const after = await snapshot();
ok(after === before, "after the whole matrix Alpha's name, members, events, display state, invites and pace settings are unchanged");
ok(!after.includes(Bo.id), "Bravo's owner is not a member of Alpha");
{ const tv = await send("GET", `/api/org/${ALPHA}/tv`, null, null, { "x-tv-key": AKEY }); ok(tv.status === 200, `Alpha's own display key still works after the refused rotate / disable attempts (${tv.status})`); }
{ const st = (await send("GET", `/api/round/${AT}`, null)).j; ok(st && String(st.name || st.tourName || JSON.stringify(st)).includes("Alpha Secret Medal") && !JSON.stringify(st).includes("Taken Over"), "Alpha's tournament was not renamed"); }
{ const b = (await send("GET", `/api/org/${BRAVO}/get`, Bo)).j; ok(b && b.ok && (b.events || []).every((e) => e.code === BOUT), "Bravo's own event list holds only Bravo's outing (no injected event landed anywhere)"); }

// ---------------------------------------------------------------- 4. control (run last: the owner's requests do change Alpha)
// Alpha's own owner sends the same request. The answer must differ from the outsider's and must not be the Worker's
// route-level "Not found" or a 401, so each row is a real route reached with the right method.
for (const r of ROWS) {
  if (r.ownerSkip) continue;
  const o = outsider[r.id];
  const w = await send(r.m, r.p(ALPHA, codes), r.ownerH ? null : A, r.body, r.ownerH || {});
  ok(w.t !== "Not found" && w.status !== 401 && w.status !== 405 && (w.status !== o.status || w.t !== o.t) && !/not-a-member|"forbidden"/.test(w.t), `${r.id}: control — Alpha's own owner is answered differently (${w.status} ${w.t.slice(0, 60)})`);
}

console.log("  refusal statuses:", JSON.stringify(Object.fromEntries(Object.entries(statuses).filter(([, v]) => v !== 403))));
await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
