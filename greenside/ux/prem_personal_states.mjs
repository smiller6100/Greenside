// PREMIUM (personal area) — the seeded golfer and every screen / state of History, Statistics, My Bag, handicap,
// Account and Settings, Friends, sign-in / create account / link a device, and Add a past round that the premium
// audit (ux/premium_audit.mjs) walks. Kept beside the audit so the area has ONE list of states: the full audit and
// the area gate (ux/prem_personal_app_test.mjs) both read it.
//
// The golfer is deliberately awkward: a 41-character name, a 20-character username, 32 rounds (long course names,
// three-digit scores, nine-hole and partial rounds, an unresolved entry, league / outing / tournament rounds), a
// 14-club bag with long brand and model names, tracked shots, a starting index, and friends in every state
// (request received, request sent, accepted and sharing, blocked, playing partner).
import { seedRounds, PARS as S9PARS } from "./stats9_seed.mjs";

export const OWNER = "PREM-PERSONAL";
// The Smart Caddie on a mapped hole: a 400-yard hole running north with water at 205 to 235, the golfer 155 out, and an
// observed wind. Both audits (this one and a2f_a11y.mjs) open it the same way on a round made with CADDIE_ROUND.
const LAT = 43.178, LNG = -88.145, YD = 111320 * 1.0936133, up = (n) => LAT + n / YD, side = (e) => LNG + e / (YD * Math.cos((LAT * Math.PI) / 180));
const box = (n, e, h, w) => [[up(n - h), side(e - w)], [up(n + h), side(e - w)], [up(n + h), side(e + w)], [up(n - h), side(e + w)]];
const MAP = { available: true, counts: { holes: 1 }, holes: [{ ref: 1, par: 4, tee: [up(0), LNG], greenC: [up(400), LNG], green: box(400, 0, 14, 12), line: [[up(0), LNG], [up(400), LNG]], fairways: [box(200, 0, 160, 18)], rough: [], tees: [box(0, 0, 6, 6)], hazards: [{ kind: "bunker", poly: box(250, 40, 8, 8) }, { kind: "water", poly: box(220, 0, 15, 40) }], teeToGreenYds: 400 }] };
export const CADDIE_ROUND = (name) => ({ name: "Saturday", courseName: "Practice GC", lat: LAT, lng: LNG, customCard: { reason: "test scorecard" }, players: [{ id: "p1", name, hcp: 10 }], course: Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 400, si: i + 1 })) });
export const openCaddie = (sheet) => async (p) => {
  const c = p.context(); await c.grantPermissions(["geolocation"]); await c.setGeolocation({ latitude: up(245), longitude: LNG, accuracy: 4 });
  const json = (b) => (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
  await p.route(/\/api\/holemap/, json(MAP)); await p.route(/\/api\/weather/, json({ ok: true, kind: "observed", tempF: 70, windMph: 12, windDir: 0, gustMph: null, station: "Waukesha County Airport", miles: 6, at: Date.now() - 22 * 60000 }));
  await p.reload({ waitUntil: "load" }); await p.locator("nav.tabs button", { hasText: "Hole" }).click(); await p.locator(".glmap-gearbtn").click(); await p.locator(".glmap-menu button", { hasText: "Show my distance" }).click();
  await p.locator('[data-testid="caddie-plays"]').waitFor(); if (await p.locator(".glmap-menu").count()) await p.locator(".glmap-gearbtn").click();
  if (sheet) { await p.locator('[data-testid="caddie-block"]').click(); await p.locator('[data-testid="caddie-sheet"]').waitFor(); await p.waitForTimeout(500); }
};
const DAY = 86400000;

export async function seedPersonal({ post, get, put, signup, HOLES, PAR, now }) {
  const RICH = await signup("max_featherstone_20", "Maximilian Featherstonehaugh-Cholmondeley");
  const WOLF = await signup("bartholomew_wolfe_19", "Bartholomew Wolfeschlegelsteinhausen");
  const PAL = await signup("priya_raman", "Priya Raman");
  const SENT = await signup("oluwaseun_adebayo", "Oluwaseun Adebayo-Williams");
  const BLK = await signup("blockedgolfer", "Dana Whitlock");
  const acct = (a) => ({ id: a.accountId, secret: a.secret, name: a.name, username: a.username });
  const meName = "Maximilian Featherstonehaugh-Cholmondeley";
  const mk = (code, course, daysAgo, scores, extra = {}) => ({ code, me: "p1", courseName: course, name: course, customCard: { reason: "test scorecard" }, players: [{ id: "p1", name: meName, hcp: 24 }], course: HOLES.slice(0, scores.length), scores: { p1: Object.fromEntries(scores.map((v, i) => [i + 1, v])) }, source: "casual", env: "prod", endedAt: now - daysAgo * DAY, savedAt: now - daysAgo * DAY, ...extra });
  const COURSES = ["The Royal and Ancient Golf Club of St Andrews (Old Course)", "Pinecrest Golf Club", "Blackwolf Run (Meadow Valleys)", "TPC Sawgrass (THE PLAYERS Stadium Course)", "Erin Hills", "Whistling Straits (Straits)", "The Legends At Merrill Hills", "Wanaki Golf Course"];
  const rounds = seedRounds().map((r) => ({ ...r, players: [{ id: "p1", name: meName }] }));
  // Three-digit rounds (118 and 127), then a long tail so the list paginates ("Show more").
  rounds.push(mk("PPHI118", COURSES[0], 2, PAR.map((v, i) => v + 2 + (i % 3 === 0 ? 2 : 0) + (i === 17 ? 2 : 0)), { teeName: "Championship" }));
  rounds.push(mk("PPHI127", COURSES[3], 5, PAR.map((v, i) => v + 3 + (i % 9 === 0 ? 1 : 0)), { teeName: "Blue" }));
  rounds.push(mk("PPLG1", "Pinecrest Golf Club", 7, PAR.slice(0, 9).map((v, i) => v + (i % 2) + 1), { source: "league", league: { code: "PPLG", name: "Wednesday Evening Twilight League" }, name: "Wednesday Evening Twilight League · Week 14" }));
  rounds.push(mk("PPOUT1", "Blackwolf Run (Meadow Valleys)", 11, PAR.map((v, i) => v + (i % 2)), { source: "outing", outing: true, name: "Annual Member-Guest Invitational Scramble" }));
  rounds.push(mk("PPTOUR1", "Whistling Straits (Straits)", 14, PAR.map((v, i) => v + 1 + (i % 4 === 0 ? 1 : 0)), { source: "tournament", tournament: { code: "PPT1", name: "Club Championship (Net Division, Round 2)" }, name: "Club Championship (Net Division, Round 2)" }));
  for (let k = 0; k < 20; k++) rounds.push(mk("PPOLD" + k, COURSES[k % COURSES.length], 70 + k * 9, PAR.map((v, i) => v + ((i + k) % 3 === 0 ? 2 : 1) - (i === k % 18 ? 1 : 0))));
  // An unfinished round (resume) and the same course twice on one day.
  rounds.push({ ...mk("PPLIVE", "Pinecrest Golf Club", 0, [5, 6, 4, 4, 5]), endedAt: undefined, savedAt: now - 5400000, course: HOLES });
  const bag = [["Driver", "driver", "TaylorMade", "Stealth 2 Plus Carbonwood", 10.5, 245, 268], ["3 wood", "wood", "Callaway", "Paradym Ai Smoke Triple Diamond", 15, 220, 238], ["5 wood", "wood", "Callaway", "Paradym", 18, 205, 220], ["4 hybrid", "hybrid", "Ping", "G430", 22, 190, 202], ["5 iron", "iron", "Mizuno", "JPX923 Hot Metal Pro", 24, 178, 188], ["6 iron", "iron", "Mizuno", "JPX923 Hot Metal Pro", 27, 167, 176], ["7 iron", "iron", "Mizuno", "JPX923 Hot Metal Pro", 30, 156, 164], ["8 iron", "iron", "Mizuno", "JPX923", 34, 145, 152], ["9 iron", "iron", "Mizuno", "JPX923", 39, 133, 139], ["Pitching wedge", "wedge", "Mizuno", "JPX923", 44, 121, 126], ["Gap wedge (the old rusty one from Dad)", "wedge", "Titleist", "Vokey Design SM9 Tour Chrome", 50, 108, 111], ["Sand wedge", "wedge", "Titleist", "Vokey SM9", 54, 92, 94], ["Lob wedge", "wedge", "Titleist", "Vokey SM9", 58, 74, 75], ["Putter", "putter", "Scotty Cameron", "Special Select Newport 2", null, null, null]]
    .map(([name, type, brand, model, loft, carry, total], i) => ({ id: "ppc" + i, name, type, brand, model, loft, carry, total, order: i, updatedAt: now - DAY }));
  const shots = { 1: [{ club: "Driver", dist: 251 }, { club: "7 iron", dist: 158 }], 2: [{ club: "Driver", dist: 238 }, { club: "3 wood", dist: 224 }, { club: "Gap wedge (the old rusty one from Dad)", dist: 104 }], 3: [{ club: "5 iron", dist: 176 }], 4: [{ club: "Driver", dist: 262 }, { club: "9 iron", dist: 131 }] };
  // Friends: WOLF has asked Max; Max has asked SENT; PAL is an accepted friend who shares rounds and statistics;
  // BLK is blocked; ALEX-like partner is a plain playing partner.
  const palRounds = [mk("PALR1", COURSES[0], 4, PAR.map((v, i) => v + (i % 5 === 0 ? 1 : 0))), mk("PALR2", "Pinecrest Golf Club", 18, PAR.map((v, i) => v + (i % 2))), mk("PALR3", "Erin Hills", 40, PAR.slice(0, 9).map((v) => v + 1))].map((r) => ({ ...r, players: [{ id: "p1", name: "Priya Raman" }] }));
  for (const r of palRounds) await put("/api/account/round", PAL, r);
  await put("/api/friends/privacy", PAL, { rounds: true, stats: true });
  await post("/api/friends/request", PAL, { username: "max_featherstone_20" });
  await post("/api/friends/respond", RICH, { id: PAL.accountId, accept: true });
  await post("/api/friends/request", WOLF, { username: "max_featherstone_20" });
  await post("/api/friends/request", RICH, { username: "oluwaseun_adebayo" });
  await post("/api/friends/block", RICH, { id: BLK.accountId, on: true, name: "Dana Whitlock" });
  await post("/api/account/friends", RICH, { add: { id: SENT.accountId, name: "Oluwaseun Adebayo-Williams" } });
  await put("/api/account/hcp", RICH, { index: 24.6 });
  // Planned rounds: one Max is organizing (a friend and a plain name asked), one Priya asked Max to; a league invitation;
  // and a round on a mapped hole for the caddie.
  const day = (n) => { const d = new Date(now + n * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const mine = await post("/api/play", RICH, { holes: 18, title: "Annual Autumn Farewell Fourball", note: "Meet on the putting green twenty minutes before.", date: day(5), time: "08:30", people: [{ friend: PAL.accountId }, { name: "Bartholomew Wolfeschlegelsteinhausen" }] });
  const theirs = await post("/api/play", PAL, { holes: 9, date: day(3), time: "16:10", people: [{ friend: RICH.accountId }] });
  const lg = await post("/api/league/create", PAL, { name: "Wednesday Evening Twilight League", creatorName: "Priya Raman" });
  const inv = await post("/api/invite", PAL, { to: `#/leagues/${lg.code}`, key: "P".repeat(20) });
  const cad = await post("/api/round", RICH, CADDIE_ROUND(meName));
  const links = { PPMINE: mine.plan?.id, PPTHEIRS: theirs.plan?.id, PPINVITE: inv.token, PPCADDIE: cad.code };
  for (const [k, v] of Object.entries(links)) if (!v) throw new Error("seedPersonal: " + k + " was not created");
  const fr = await get("/api/friends", RICH);
  const seed = { friends: (fr.friends || []).length, incoming: (fr.incoming || []).length, outgoing: (fr.outgoing || []).length, blocked: (fr.blocked || []).length, rounds: rounds.length, bag: bag.length };
  return { identity: { acct: acct(RICH), rounds, bag, shots: { PPHI118: shots }, hcpSeed: { index: 24.6, enteredAt: now - 3 * DAY, synced: true }, round: [cad.code, cad.adminToken] }, seed, links, S9PARS };
}

// Every state. `who`: "rich" (the golfer above), "out" (signed out), "new" (a brand-new account, nothing yet).
// `net`: a network condition applied before the screen is opened: "offline" (every /api call fails), "slow" (every
// /api call is held, so the loading state is what is audited), "err500" (every /api call answers 500).
export function personalRoutes(add) {
  const o = { owner: OWNER, strict: true };
  const click = (sel) => async (p) => { await p.locator(sel).first().click(); };
  // ---- sign-in / create account / link a device ----
  add("pp_signin", "Sign-in", "out", "#/profile", { ...o });
  add("pp_signin_error", "Sign-in", "out", "#/profile", { ...o, expect4xx: true, act: async (p) => { await p.getByPlaceholder("username").fill("max_featherstone_20"); await p.getByPlaceholder("password").fill("wrong-password"); await p.locator("button.primary", { hasText: "Sign in" }).click(); await p.locator("p.err").waitFor(); } });
  add("pp_signup", "Sign-in", "out", "#/profile", { ...o, act: async (p) => { await p.locator(".pf-seg button", { hasText: "Create account" }).click(); await p.getByPlaceholder("username").fill("max_featherstone_20"); await p.getByPlaceholder("at least 6 characters").fill("secret123"); await p.getByPlaceholder("e.g. Sam").fill("Maximilian Featherstonehaugh-Cholmondeley"); await p.locator(".pf-uhint.taken").waitFor(); } });
  add("pp_signup_free", "Sign-in", "out", "#/profile", { ...o, act: async (p) => { await p.locator(".pf-seg button", { hasText: "Create account" }).click(); await p.getByPlaceholder("username").fill("brand_new_golfer_77"); await p.locator(".pf-uhint.free").waitFor(); } });
  add("pp_link_code", "Sign-in", "out", "#/profile", { ...o, expect4xx: true, act: async (p) => { await p.getByRole("button", { name: /Link with a code instead/ }).click(); await p.getByPlaceholder("6-character code").fill("ZZZZZZ"); await p.locator("button.pf-codebtn", { hasText: "Link" }).click(); await p.locator("p.err").waitFor(); } });
  add("pp_signin_offline", "Sign-in", "out", "#/profile", { ...o, net: "offline", act: async (p) => { await p.getByPlaceholder("username").fill("max_featherstone_20"); await p.getByPlaceholder("password").fill("secret123"); await p.locator("button.primary", { hasText: "Sign in" }).click(); await p.locator("p.err").waitFor(); } });
  // ---- account and settings ----
  add("pp_account", "Account & settings", "rich", "#/profile", { ...o, ready: ".acct-list" });
  for (const [k, lbl] of [["personal", "Personal information"], ["handicap", "Handicap"], ["prefs", "Golf preferences"], ["appearance", "Appearance"], ["security", "Security & devices"], ["privacy", "Privacy & data"]])
    add("pp_account_" + k, "Account & settings", "rich", "#/profile", { ...o, preReady: ".acct-list", act: async (p) => { await p.locator(".acct-list .pf-link", { hasText: lbl }).click(); } });
  add("pp_handicap_edit", "Handicap", "rich", "#/profile", { ...o, preReady: ".acct-list", act: async (p) => { await p.locator(".acct-list .pf-link", { hasText: "Handicap" }).click(); await p.getByRole("button", { name: "Update index" }).click(); await p.getByPlaceholder("e.g. 12.4").fill("99"); await p.locator("button.pf-codebtn", { hasText: "Save" }).click(); } });
  add("pp_handicap_remove", "Handicap", "rich", "#/profile", { ...o, preReady: ".acct-list", act: async (p) => { await p.locator(".acct-list .pf-link", { hasText: "Handicap" }).click(); await p.locator("button.pf-codebtn", { hasText: "Remove" }).click(); } });
  add("pp_link_device", "Account & settings", "rich", "#/profile", { ...o, preReady: ".acct-list", act: async (p) => { await p.locator(".acct-list .pf-link", { hasText: "Security" }).click(); await p.getByRole("button", { name: /Get a link code/ }).click(); await p.locator(".pf-linkcode").waitFor(); } });
  add("pp_delete_ask", "Account & settings", "rich", "#/profile", { ...o, preReady: ".acct-list", ready: '[data-testid="m9-ask-confirm"]', act: async (p) => { await p.locator(".acct-list .pf-link", { hasText: "Privacy" }).click(); await p.locator('[data-testid="acct-delete-ask"]').click(); } });
  add("pp_account_new", "Account & settings", "new", "#/profile", { ...o, ready: ".acct-list" });
  add("pp_account_offline", "Account & settings", "rich", "#/profile", { ...o, net: "offline", preReady: ".acct-list", act: async (p) => { await p.locator(".acct-list .pf-link", { hasText: "Privacy" }).click(); await p.locator('[data-testid="acct-export"]').click(); await p.locator('[data-testid="acct-data-msg"]').waitFor(); } });
  // ---- history ----
  add("pp_history", "History", "rich", "#/history", { ...o, ready: ".hist-card" });
  add("pp_history_filter", "History", "rich", "#/history", { ...o, preReady: ".hist-card", act: click(".hist-chip:has-text('League')") });
  add("pp_history_review", "History", "rich", "#/history", { ...o, preReady: ".hist-card", ready: ".scard, .rs-card, .panel table", act: async (p) => { await p.locator(".hist-card", { hasText: "St Andrews" }).first().locator(".hist-open").click(); } });
  add("pp_history_review_partial", "History", "rich", "#/history", { ...o, preReady: ".hist-card", act: async (p) => { await p.locator(".hist-card", { hasText: "in progress" }).first().locator(".hist-open").click().catch(async () => { await p.locator(".hist-card").first().locator(".hist-open").click(); }); } });
  add("pp_history_edit", "History", "rich", "#/history", { ...o, expect4xx: true, preReady: ".hist-card", ready: '[data-testid="hist-edit"]', act: async (p) => { await p.locator(".hist-card", { hasText: "St Andrews" }).first().locator('.hist-act[title="Edit round"]').click(); await p.locator('[data-testid="hist-fix"]:not([aria-busy])').waitFor(); } });
  add("pp_history_delete_ask", "History", "rich", "#/history", { ...o, preReady: ".hist-card", ready: '[data-testid="m9-ask-confirm"]', act: async (p) => { await p.locator(".hist-card", { hasText: "St Andrews" }).first().locator(".hist-act").last().click(); } });
  add("pp_history_deleted", "History", "rich", "#/history", { ...o, preReady: ".hist-card", ready: ".hist-trash-row", act: async (p) => { await p.locator(".hist-card", { hasText: "St Andrews" }).first().locator(".hist-act").last().click(); await p.locator('[data-testid="m9-ask-confirm"] .dangerbtn').click(); await p.locator('[data-testid="hist-undo"]').waitFor(); await p.locator(".hist-trash-h").click(); await p.locator(".hist-trash-row").scrollIntoViewIfNeeded(); } });
  add("pp_history_deleted_note", "History", "rich", "#/history", { ...o, preReady: ".hist-card", ready: '[data-testid="hist-undo"]', act: async (p) => { await p.locator(".hist-card", { hasText: "St Andrews" }).first().locator(".hist-act").last().click(); await p.locator('[data-testid="m9-ask-confirm"] .dangerbtn').click(); } });
  add("pp_history_restored", "History", "rich", "#/history", { ...o, preReady: ".hist-card", ready: ".hist-note", act: async (p) => { await p.locator(".hist-card", { hasText: "St Andrews" }).first().locator(".hist-act").last().click(); await p.locator('[data-testid="m9-ask-confirm"] .dangerbtn').click(); await p.locator('[data-testid="hist-undo"]').click(); await p.locator(".hist-note", { hasText: "restored" }).waitFor(); } });
  add("pp_history_more", "History", "rich", "#/history", { ...o, preReady: ".hist-card", act: async (p) => { await p.locator(".hist-more").click(); await p.locator(".hist-card").nth(25).scrollIntoViewIfNeeded(); } });
  add("pp_history_empty", "History", "new", "#/history", { ...o });
  add("pp_history_out", "History", "out", "#/history", { ...o });
  add("pp_history_offline", "History", "rich", "#/history", { ...o, net: "offline", ready: ".hist-card" });
  add("pp_history_edit_offline", "History", "rich", "#/history", { ...o, net: "offline", preReady: ".hist-card", ready: '[data-testid="hist-fix-na"]', act: async (p) => { await p.locator(".hist-card", { hasText: "St Andrews" }).first().locator('.hist-act[title="Edit round"]').click(); } });
  add("pp_history_loading", "History", "new", "#/history", { ...o, net: "slow", ready: ".dash-head" });
  // ---- statistics ----
  add("pp_stats", "Statistics", "rich", "#/stats", { ...o, ready: ".st-tiles" });
  add("pp_stats_range", "Statistics", "rich", "#/stats", { ...o, preReady: ".st-tiles", act: async (p) => { await p.locator(".st-fsel select").nth(0).selectOption({ index: 1 }); } });
  add("pp_stats_format", "Statistics", "rich", "#/stats", { ...o, preReady: ".st-tiles", act: async (p) => { await p.locator(".st-fsel select").nth(1).selectOption({ index: 1 }); } });
  add("pp_stats_course", "Statistics", "rich", "#/stats", { ...o, preReady: ".st-tiles", act: async (p) => { const s = p.locator(".st-fsel select").nth(2); const v = await s.locator("option", { hasText: "St Andrews" }).first().getAttribute("value"); await s.selectOption(v); } });
  add("pp_stats_nomatch", "Statistics", "rich", "#/stats", { ...o, preReady: ".st-tiles", ready: ".st-nomatch", act: async (p) => { const s = p.locator(".st-fsel select").nth(2); const v = await s.locator("option", { hasText: "Legends" }).first().getAttribute("value"); await s.selectOption(v); await p.locator(".st-fsel select").nth(0).selectOption({ index: 1 }); } });
  add("pp_stats_info", "Statistics", "rich", "#/stats", { ...o, preReady: ".st-tiles", ready: ".s9-sheet", act: click(".s9-info-btn") });
  add("pp_stats_excluded", "Statistics", "rich", "#/stats", { ...o, preReady: ".st-tiles", act: async (p) => { await p.locator(".s9-excl-btn").click(); await p.locator(".s9-excl-list").scrollIntoViewIfNeeded(); } });
  add("pp_stats_index_edit", "Statistics", "rich", "#/stats", { ...o, preReady: ".st-tiles", act: async (p) => { await p.locator(".st-seed-btn").click(); await p.locator(".st-seed-in").fill("99"); await p.locator(".st-seed-save").click(); } });
  add("pp_stats_empty", "Statistics", "new", "#/stats", { ...o });
  add("pp_stats_out", "Statistics", "out", "#/stats", { ...o });
  add("pp_stats_offline", "Statistics", "rich", "#/stats", { ...o, net: "offline", ready: ".st-tiles" });
  // ---- my bag ----
  add("pp_bag", "My Bag", "rich", "#/bag", { ...o, ready: ".bagrow-edit" });
  add("pp_bag_edit", "My Bag", "rich", "#/bag", { ...o, preReady: ".bagrow-edit", ready: ".bagsheet", act: async (p) => { await p.locator(".bagrow-edit").nth(10).click(); } });
  add("pp_bag_edit_errors", "My Bag", "rich", "#/bag", { ...o, preReady: ".bagrow-edit", ready: ".bagsheet", act: async (p) => { await p.locator(".bagrow-edit").nth(10).click(); await p.locator(".bagsheet input").first().fill(""); await p.locator(".bagsheet input[inputmode=numeric]").first().fill("abc"); await p.locator(".bagf-save").click(); } });
  add("pp_bag_remove_ask", "My Bag", "rich", "#/bag", { ...o, preReady: ".bagrow-edit", ready: ".bagsheet-remove-yes", act: async (p) => { await p.locator(".bagrow-edit").nth(10).click(); await p.locator(".bagf-remove").click(); } });
  add("pp_bag_add", "My Bag", "rich", "#/bag", { ...o, preReady: ".bagrow-edit", ready: ".bagsheet", act: click(".mybag-add") });
  add("pp_bag_meters", "My Bag", "rich", "#/bag", { ...o, preReady: ".bagrow-edit", act: async (p) => { await p.getByRole("button", { name: "m", exact: true }).click(); } });
  add("pp_bag_empty", "My Bag", "new", "#/bag", { ...o });
  add("pp_bag_out", "My Bag", "out", "#/bag", { ...o });
  add("pp_bag_starter", "My Bag", "out", "#/bag", { ...o, ready: ".bagrow-edit", act: click(".mybag-starter") });
  // ---- planned rounds and invitations ----
  const t = (id) => `[data-testid="${id}"]`;
  add("pp_play_new", "Invite to play", "rich", "#/play/new", { ...o, ready: t("pl-form") });
  add("pp_play_new_out", "Invite to play", "out", "#/play/new", { ...o });
  add("pp_play_list", "Invite to play", "rich", "#/friends/schedule", { ...o, ready: t("schedule") });
  add("pp_play_mine", "Invite to play", "rich", "#/play/PPMINE", { ...o, ready: t("pl-invite") });
  add("pp_play_theirs", "Invite to play", "rich", "#/play/PPTHEIRS", { ...o, ready: t("pl-plan") });
  add("pp_play_guest", "Invite to play", "out", "#/play/PPTHEIRS", { ...o, ready: t("pl-plan") });
  add("pp_play_invite_sheet", "Invite to play", "rich", "#/play/PPMINE", { ...o, preReady: t("pl-invite"), ready: t("iv-code"), act: click(t("pl-invite")) });
  add("pp_play_suggest", "Invite to play", "rich", "#/play/PPTHEIRS", { ...o, preReady: t("pl-suggest"), ready: "[role=dialog]", act: click(t("pl-suggest")) });
  add("pp_play_offline", "Invite to play", "rich", "#/play/PPMINE", { ...o, net: "offline" });
  add("pp_invite_landing", "Invite to play", "out", "#/i/PPINVITE", { ...o, ready: t("invite-landing") });
  // ---- simulator ----
  add("pp_sim", "Simulator round", "rich", "#/import/sim", { ...o, ready: t("sim-manual") });
  add("pp_sim_manual", "Simulator round", "rich", "#/import/sim", { ...o, preReady: t("sim-manual"), ready: t("sim-review"), act: click(t("sim-manual")) });
  // ---- Smart Caddie ----
  add("pp_caddie", "Smart Caddie", "rich", "#/r/PPCADDIE", { ...o, ready: t("caddie-club"), act: openCaddie(false) });
  add("pp_caddie_why", "Smart Caddie", "rich", "#/r/PPCADDIE", { ...o, ready: t("caddie-sheet"), act: openCaddie(true) });
  // ---- friends ----
  add("pp_friends", "Friends", "rich", "#/friends", { ...o, ready: '[data-testid="fr-incoming"]' });
  add("pp_friends_view", "Friends", "rich", "#/friends", { ...o, preReady: '[data-testid="fr-friends"] .fc', ready: '[data-testid="fr-view-stats"]', act: click('[data-testid="fr-friends"] button.fc-who') });
  add("pp_friends_remove_ask", "Friends", "rich", "#/friends", { ...o, preReady: '[data-testid="fr-friends"] .fc', ready: '[data-testid="m9-ask-confirm"]', act: async (p) => { await p.locator('[data-testid="fr-friends"] button.fc-who').click(); await p.locator('[data-testid="fr-view-stats"]').waitFor(); await p.locator('[data-testid="fr-remove"]').click(); } });
  add("pp_friends_add_error", "Friends", "rich", "#/friends", { ...o, preReady: '[data-testid="fr-incoming"]', ready: '[data-testid="fr-none"]', act: async (p) => { await p.locator('[data-testid="fr-search"]').fill("@nobody_by_this_name"); } });
  add("pp_friends_settings", "Friends", "rich", "#/friends", { ...o, preReady: '[data-testid="fr-incoming"]', ready: '[data-testid="fr-privacy"]', act: click('[data-testid="fr-gear"]') });
  add("pp_bell", "Friends", "rich", "#/", { ...o, preReady: '[data-testid="bell-count"]', ready: '[data-notice="request"]', act: click('[data-testid="bell"]') });
  add("pp_friends_empty", "Friends", "new", "#/friends", { ...o });
  add("pp_friends_out", "Friends", "out", "#/friends", { ...o });
  add("pp_friends_offline", "Friends", "rich", "#/friends", { ...o, net: "offline", ready: '[data-testid="fr-load-failed"]' });
  add("pp_friends_err500", "Friends", "rich", "#/friends", { ...o, net: "err500", ready: '[data-testid="fr-load-failed"]' });
  add("pp_history_err500", "History", "rich", "#/history", { ...o, net: "err500", ready: ".hist-card" });
  add("pp_stats_err500", "Statistics", "rich", "#/stats", { ...o, net: "err500", ready: ".st-tiles" });
  add("pp_friends_loading", "Friends", "rich", "#/friends", { ...o, net: "slow", ready: '[data-testid="fr-friends"][aria-busy]' });
  // ---- add a past round ----
  add("pp_import", "Add a past round", "rich", "#/import", { ...o });
  add("pp_import_manual", "Add a past round", "rich", "#/import", { ...o, ready: ".imp-review", act: click(".imp-opt:has-text('Enter it by hand')") });
  add("pp_import_manual_9", "Add a past round", "rich", "#/import", { ...o, ready: ".imp-review", act: async (p) => { await p.locator(".imp-holes button", { hasText: "Front 9" }).click(); await p.locator(".imp-opt", { hasText: "Enter it by hand" }).click(); } });
  add("pp_import_out", "Add a past round", "out", "#/import", { ...o });
}
