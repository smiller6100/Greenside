// P13 (workstream L) — the Course Management dashboard in the RUNNING APP (real SPA, real Worker under miniflare):
// a club with three groups of an outing on the course (two share their location), an everyday round a golfer shared with
// the club, and events of all four formats; a brand-new club; a member with the viewer role; the board unreachable at
// first and later; the test club. What is happening now, what is coming up, what needs a person, and the six places of the menu (P18), each once.
// Run from greenside/ after building the SPA and the Worker:   node ux/p13_cmdash_app_test.mjs
import wspkg from "/opt/npm-tools/node_modules/ws/index.js";
import { startApp, chromium, until, T, text, noHScroll } from "./gap4_harness.mjs";
import { freePort } from "./free_port.mjs";
import { openCm, cmPlaces } from "./cm_open.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const PORT = Number(process.env.PORT) || await freePort(), OUT = process.env.OUT || "";
const A = await startApp(PORT), { base, api } = A;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], AT = { lat: 43.07, lng: -89.4 }, H = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 })), CARD = { reason: "test scorecard" };
const COURSE = { id: "lake1", name: "Lakeside Golf Club", where: "Lakeside, WI", teeName: "Blue", layout: "18", holeNums: H.map((h) => h.num), pars: PARS, si: H.map((h) => h.si), yards: PARS.map(() => 380), rating: 72.3, slope: 131, customCard: CARD };
const OWN = await A.signup("olive_owner", "Olive Owner"), VIEW = await A.signup("vera_viewer", "Vera Viewer"), HAL = await A.signup("hal_golfer", "Hal Hunt"); await A.makeOwner(OWN);
const ORG = (await api("/api/org/create", OWN, { name: "Lakeside Golf & Country Club" })).orgId, NEW = (await api("/api/org/create", OWN, { name: "Meadows Club" })).orgId;
{ const inv = await api(`/api/org/${ORG}/invite`, OWN, { role: "viewer" }); await api(`/api/org/${ORG}/accept`, VIEW, { code: inv.code }); }
const RAY = await A.signup("ray_ranger", "Ray Ranger"); { const inv = await api(`/api/org/${ORG}/invite`, OWN, { role: "ranger" }); await api(`/api/org/${ORG}/accept`, RAY, { code: inv.code }); }
await api(`/api/org/${ORG}/pace-settings`, OWN, { acceptShared: true, targetMin18: 255 });
// The club lies where it is midday now: what went out 90 minutes ago is then "today" at the club whatever the clock here says (in Chicago it is not, from midnight to half past one).
const off = new Date().getUTCHours() - 12, CLUB_TZ = `Etc/GMT${off < 0 ? "" : "+"}${off}`;
const outing = async (name, at) => { const r = await api(`/api/org/${ORG}/outing`, OWN, { name, courseName: COURSE.name, customCard: CARD, ...AT, course: H, players: [] }); await api(`/api/org/${ORG}/outing/${r.code}/schedule`, OWN, { startsAt: at, tz: CLUB_TZ }); return r.code; };
const D = 86400000, EV = await outing("Charity Scramble", Date.now() - 90 * 60000); await outing("Spring Member Day", Date.now() + 12 * D);
const TC = (await api(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Club Medal", startsAt: Date.now() + 3 * D, course: COURSE, format: "gross" } })).code; await api(`/api/org/${ORG}/tournament/${TC}/admin`, OWN, { action: "publish" });
const LG = (await api(`/api/org/${ORG}/league`, OWN, { name: "Tuesday Nine" })).code;
const CU = (await api(`/api/org/${ORG}/cup`, OWN, { cfg: { name: "Member Guest", course: { name: COURSE.name, customCard: CARD, ...AT, holes: H } } })).code;
const socks = [], timers = [];
const golfer = async (code, id, name, group, thru, share) => {
  const ws = new wspkg(`${base.replace("http", "ws")}/api/round/${code}/connect`); socks.push(ws); const inbox = []; ws.on("message", (d) => { try { inbox.push(JSON.parse(d.toString())); } catch {} }); await new Promise((r, j) => { ws.on("open", r); ws.on("error", j); });
  const got = (f) => until(async () => inbox.find(f) || null, 6000), send = (m) => ws.send(JSON.stringify(m));
  send({ type: "addPlayer", id, name, hcp: 10, group }); const s = await got((m) => m.type === "session" && m.pid === id); send({ type: "identify", pid: id, sk: s?.sk, rid: 1 }); await got((m) => m.type === "identified");
  for (let h = 1; h <= thru; h++) { send({ type: "op", op: { opId: `${id}-${h}`, kind: "score", player: id, hole: h, value: PARS[h - 1], seq: h, basis: 0 } }); await got((m) => m.type === "opAck" && m.opId === `${id}-${h}`); }
  if (share) { send({ type: "shareStart", id, op: "s1" }); const gen = (await got((m) => m.type === "shareAck"))?.gen; const ping = () => { try { send({ type: "pos", id, lat: AT.lat + 0.001, lng: AT.lng + 0.001, acc: 6, hole: thru + 1, gen, age: 1000 }); } catch {} }; ping(); timers.push(setInterval(ping, 8000)); }
};
await golfer(EV, "p1", "Ann Archer", "1", 6, true); await golfer(EV, "p2", "Bo Lee", "2", 5, true); await golfer(EV, "p3", "Cy Dunn", "3", 4, false);
const ER = await api("/api/round", null, { name: "Hal and Kim", courseName: COURSE.name, customCard: CARD, ...AT, course: H, players: [{ id: "h1", name: "Hal Hunt", hcp: 5 }, { id: "h2", name: "Kim Kerr", hcp: 6 }] });
await golfer(ER.code, "h3", "Lou Park", "1", 3, true); // plays and shares location in their own round: the club is shown pace, never where they are
const shared = await api(`/api/round/${ER.code}/pace-share`, HAL, { orgId: ORG, token: ER.adminToken });
ok(EV && TC && LG && CU && shared.ok, "set-up: a club with a field, an everyday round shared with it, and all four formats " + JSON.stringify([EV, TC, LG, CU, shared.error]));
const intel = (await api(`/api/org/${ORG}/board`, OWN)).intel; console.log("  board says:", JSON.stringify(intel.counts));

const br = await chromium.launch();
// The field went out 90 minutes ago and that is "today" on these phones: just after midnight they are a few time zones east.
const ZONE = new Date().getUTCHours() < 2 ? { timezoneId: "Etc/GMT-6" } : {};
const open = async (acc, w, h, { org = ORG, before = null, ...o } = {}) => { const c = await A.newCtx(br, w, h, { extra: ZONE, acc, storage: { [`gs:cm:lastOrg:${acc.id}`]: org }, ...o }); if (before) await before(c); const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e))); await p.goto(`${base}/#/org`, { waitUntil: "domcontentloaded" }); await p.waitForSelector(".cmd"); return { c, p }; };
const shot = (p, n, full = true) => (OUT ? p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full }) : null);
const num = async (p, id) => (await p.locator(T("cmd-" + id) + " .cmd-v").innerText()).replace(/\s+/g, " ").trim();
const settled = (p) => until(async () => (await p.locator(".cmd .wait, .cmd .cmd-wait, .cmd .cc-skel").count()) === 0);
const hash = (p) => p.evaluate(() => location.hash);
try {
  console.log("a club with golfers out (owner, phone)");
  {
    const { c, p } = await open(OWN, 390, 844); await settled(p); await until(async () => (await num(p, "groups")) === String(intel.counts.groups));
    ok(intel.counts.groups >= 3 && (await num(p, "groups")) === String(intel.counts.groups) && (await num(p, "golfers")) === String(intel.counts.golfers), `groups and golfers are the board's own figures (${await num(p, "groups")} / ${await num(p, "golfers")})`);
    ok((await num(p, "sharing")) === "2" && /of 3 event groups/.test(await p.locator(T("cmd-sharing")).innerText()), `sharing says how many of the groups it can know about (${(await p.locator(T("cmd-sharing")).innerText()).replace(/\s+/g, " ")})`);
    ok(/^\d+h \d\dm$/.test(await num(p, "pace")) && /per 18/.test(await p.locator(T("cmd-pace")).innerText()), `average pace is a round time (${await num(p, "pace")})`);
    ok(/Outing 3 groups/.test((await p.locator(".cmd-run").innerText()).replace(/\s+/g, " ")) && /Everyday golf 1 group/.test((await p.locator(".cmd-run").innerText()).replace(/\s+/g, " ")), "the formats out now are named, Everyday Golf with them: " + (await p.locator(".cmd-run").innerText()).replace(/\s+/g, " "));
    const t = await text(p); ok(!/Get started|Create an outing|Create your first outing|Set club branding|during an outing/i.test(t), "no Get started section and no outing-first wording");
    ok((await cmPlaces(p)).join() === "overview,live,events,course,reports,management" && await p.locator(".cmd-card").count() === 0, "six places, in the menu and nowhere else: " + await cmPlaces(p));
    const up = (await p.locator(T("cmd-coming")).innerText()).replace(/\s+/g, " "); ok(up.indexOf("Charity Scramble") < up.indexOf("Club Medal") && up.indexOf("Club Medal") < up.indexOf("Spring Member Day") && /Outing · Today/.test(up) && /Tournament · /.test(up), "coming up holds every format in date order: " + up);
    const todo = (await p.locator(T("cmd-todo")).innerText()).replace(/\s+/g, " "); ok(/Tuesday Nine Set up the first season/.test(todo) && /Member Guest Add golfers to the roster/.test(todo), "what needs a person: " + todo);
    const small = await p.evaluate(() => [...document.querySelectorAll(".cmd button, .cm-botnav button, .cm-top button")].filter((e) => e.offsetParent).map((e) => [e.innerText || e.ariaLabel, e.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5 || r.width < 43.5).map(([n, r]) => `${n} ${r.width}x${r.height}`)); ok(small.length === 0, "every control is at least 44px: " + small.join(", "));
    ok(await noHScroll(p), "no sideways scroll"); await shot(p, "dash_390_light");
    const tabs = await p.locator(".cm-botnav button").allInnerTexts(); ok(tabs.map((x) => x.trim()).join() === "Overview,Live Course,Events,Intelligence", "the bottom bar names each place once: " + tabs);
    // every section opens from the menu, by address; the browser's Back returns to the dashboard
    for (const [id, title] of [["outings", "Outings"], ["tournaments", "Tournaments"], ["leagues", "Leagues"], ["cups", "Ryder Cup"], ["live", "Live Course"], ["staff", "Staff"], ["settings", "Settings"], ["reports", "Intelligence"], ["course", "Course Setup"]]) {
      await openCm(p, id === "reports" ? "Reports" : id === "course" ? "Course" : title); await until(async () => (await p.locator(".cm-top h1").innerText()) === title); ok((await hash(p)) === "#/org/" + id && (await p.locator(".cm-top h1").innerText()) === title, `${title}: the menu opens it (${await hash(p)})`);
      if (["outings", "tournaments", "leagues", "cups"].includes(id)) ok((await p.locator(".cc-switch button").allInnerTexts()).map((x) => x.replace(/\s*\d+$/, "").trim()).join() === "Outings,Tournaments,Leagues,Ryder Cup", `${title}: the four formats sit side by side`);
      if (id === "outings") { const lap = () => p.evaluate(() => { const b = [...document.querySelectorAll(".cc-switch button")].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); }); return b.some((x, i) => i && x.left < b[i - 1].right + 2); }); ok(!(await lap()), "their names do not run into each other (390)"); await p.setViewportSize({ width: 320, height: 700 }); await until(async () => !(await lap())); ok(!(await lap()) && await noHScroll(p), "nor at 320"); await p.setViewportSize({ width: 390, height: 844 }); }
      if (id === "cups") { await p.reload(); await p.waitForSelector(".cc-switch"); ok((await p.locator(".cm-top h1").innerText()) === "Ryder Cup", "a refresh stays on the section"); }
      await p.evaluate(() => { location.hash = "#/org"; }); await p.waitForSelector(".cmd"); }
    await openCm(p, "Live Course"); await until(async () => (await hash(p)) === "#/org/live"); await p.goBack(); await p.waitForSelector(".cmd");
    ok((await hash(p)) === "#/org", "Back returned to the dashboard");
    await p.locator(".cm-botnav button", { hasText: "Events" }).click(); await p.waitForSelector(".cc-switch"); await p.locator(".cc-switch button", { hasText: "Outings" }).click(); await until(async () => /Charity Scramble/.test(await text(p))); await shot(p, "events_390_light", false);
    // what is coming up opens the event itself, in Course Management
    await p.goto(`${base}/#/org`); await settled(p); await p.locator(T("cmd-coming") + " .ev-row", { hasText: "Club Medal" }).click(); await until(async () => /\?cm=/.test(await hash(p))); ok((await hash(p)) === `#/t/${TC}?cm=${ORG}`, "an upcoming tournament opens to be run");
    await p.goto(`${base}/#/org`); await settled(p); await p.locator(T("cmd-todo") + " .ev-row", { hasText: "Tuesday Nine" }).click(); await until(async () => /\?cm=/.test(await hash(p))); ok((await hash(p)) === `#/leagues/${LG}?cm=${ORG}`, "a league that needs setting up opens to be set up");
    // what Get started used to hold is in its own place
    await p.goto(`${base}/#/org/settings`); await until(async () => /Branding/i.test(await text(p))); ok(/Branding/i.test(await text(p)), "branding is in Settings"); await p.goto(`${base}/#/org/staff`); await until(async () => /Invite/i.test(await text(p))); ok(/Invite/i.test(await text(p)), "inviting staff is in Staff");
    ok(p.errs.length === 0, "no page errors " + (p.errs[0] || "")); await c.close();
  }
  console.log("a new club, a viewer, and the board unreachable");
  {
    const { c, p } = await open(OWN, 390, 844, { org: NEW }); await settled(p); await until(async () => (await num(p, "groups")) === "0");
    ok((await num(p, "groups")) === "0" && (await num(p, "golfers")) === "0" && (await num(p, "sharing")) === "0" && /^—/.test(await num(p, "pace")), "a new club: real zeros, and no invented pace"); ok(/Nothing scheduled/.test(await text(p)) && (await p.locator(T("cmd-todo")).count()) === 0, "nothing scheduled, nothing to do"); ok(await p.locator(T("cmd-new")).count() === 1, "one way to start: New event"); await p.locator(T("cmd-new")).click(); await p.waitForSelector(".cc-switch"); ok((await hash(p)) === "#/org/outings", "New event opens Events"); await p.goto(`${base}/#/org`); await settled(p); await shot(p, "dash_new_390_light"); await c.close();
    const v = await open(VIEW, 390, 844); await settled(v.p); ok((await cmPlaces(v.p)).join() === "overview,live,events,reports" && await v.p.locator(T("cmd-todo")).count() === 0 && await v.p.locator(T("cmd-new")).count() === 0, "a viewer has no Course Setup and no Management, and is not asked to set events up (" + await cmPlaces(v.p) + ")"); await v.p.locator(T("cmd-coming") + " .ev-row", { hasText: "Club Medal" }).waitFor(); await v.c.close();
    const r = await open(RAY, 390, 844); await settled(r.p); ok((await cmPlaces(r.p)).join() === "overview,live,events,reports" && await r.p.locator(T("cmd-new")).count() === 0, "a ranger has the course and the events, not the club"); await openCm(r.p, "Live Course"); await r.p.waitForSelector(".lc");
    await r.p.getByRole("button", { name: "Groups and pace" }).click(); await r.p.locator(".lc-list [data-group]").first().waitFor(); ok(await r.p.locator(".lc-list [data-group]").count() >= 3 && await r.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "with every group and its pace on their phone"); await r.c.close();
    let down = true; const u = await open(OWN, 390, 844, { before: (x) => x.route(/\/api\/org\/[^/]+\/board/, (r) => (down ? r.abort() : r.continue())) }); await until(async () => /not available right now/.test(await text(u.p)));
    ok(/^—/.test(await num(u.p, "groups")) && /^—/.test(await num(u.p, "golfers")) && /^—/.test(await num(u.p, "sharing")), "the board cannot be read: not available, never 0 (" + (await num(u.p, "groups")) + ")"); await shot(u.p, "dash_down_390_light");
    down = false; await u.p.getByRole("button", { name: "Try again" }).click(); await until(async () => /^\d+$/.test(await num(u.p, "groups"))); ok(/^\d+$/.test(await num(u.p, "groups")) && !/not available right now/.test(await text(u.p)), "Try again brings the figures back");
    down = true; await u.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await until(async () => /Not updating/.test(await text(u.p))); ok(/Not updating\. Last read/.test(await text(u.p)) && /^\d+$/.test(await num(u.p, "groups")), "later figures that stop updating say when they were read"); await u.c.close();
    const w = await open(OWN, 390, 844, { before: (x) => x.route(/\/competitions$/, (r) => r.abort()) }); await until(async () => /could not be loaded/.test(await text(w.p))); ok(/Charity Scramble/.test(await text(w.p)), "leagues and Cups that cannot be read are said to be missing; what is known stays"); await openCm(w.p, "Leagues"); ok(!/Leagues\s*0/.test(await w.p.locator(".cc-switch").innerText()), "and are not counted as 0"); await w.c.close();
  }
  console.log("sizes and appearances");
  for (const [w, h, mode] of [[320, 700, "coastal"], [390, 844, "apex"], [768, 1024, "coastal"], [1280, 860, "coastal"], [1280, 860, "apex"]]) {
    const { c, p } = await open(OWN, w, h, { mode }); await settled(p); await until(async () => (await num(p, "groups")) === String(intel.counts.groups));
    ok(await noHScroll(p), `${w} ${mode}: no sideways scroll`);
    const cut = await p.evaluate(() => [...document.querySelectorAll(".cmd .cmd-v, .cmd .lab, .cmd .h")].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.textContent)); const out = await p.evaluate(() => [...document.querySelectorAll(".cmd-num")].flatMap((b) => { const br = b.getBoundingClientRect(), pad = parseFloat(getComputedStyle(b).paddingRight) - 1; return [...b.querySelectorAll("span")].filter((e) => { const g = document.createRange(); g.selectNodeContents(e); return !e.closest(".sr-only") && g.getBoundingClientRect().right > br.right - pad; }).map((e) => e.textContent); })); cut.push(...out); ok(cut.length === 0, `${w} ${mode}: no figure or label is cut: ${cut.join(" | ")}`);
    if (w === 1280) ok(!(await p.locator(".cm-botnav").isVisible()) && await p.locator(".cm-side").isVisible(), "desktop has the side menu and no bottom bar");
    await shot(p, `dash_${w}_${mode === "apex" ? "dark" : "light"}`); ok(p.errs.length === 0, `${w} ${mode}: no page errors ${p.errs[0] || ""}`); await c.close();
  }
  console.log("the test club");
  {
    await api("/api/org/test-club", OWN, {}); const TEST = "gss-test-club"; await api(`/api/org/${TEST}/sim`, OWN, { action: "start", groups: 4, speed: 60 });
    const { c, p } = await open(OWN, 390, 844, { org: TEST }); await settled(p); await until(async () => (await p.locator(T("cm-testclub")).count()) === 1);
    ok((await p.locator(T("cm-testclub")).innerText()) === "Test Club" && (await text(p)).split("Test Club").length === 2, "one short Test Club mark"); ok(!/owner-only pilot|near-course|Not open to other courses|Sandbox \(test\)/i.test(await text(p)), "the long warning is gone");
    await until(async () => /Simulation · not real golfers/.test(await text(p))); ok(/Simulation · not real golfers/.test(await text(p)), "simulated groups are still labelled"); await shot(p, "dash_testclub_390_light");
    await p.goto(`${base}/#/org/live`); await until(async () => (await p.locator(".cm-top h1").innerText()) === "Live Course"); ok(await p.locator(T("cm-testclub")).count() === 1, "the mark stays on every section"); await p.goto(`${base}/#/org/settings`); await p.locator(T("cm-sandbox")).waitFor(); ok(/never count|never see it/i.test(await p.locator(T("cm-sandbox")).innerText()), "what the test club is, and its tools, are in Settings"); await c.close();
    const s = await open(OWN, 320, 700, { org: TEST, mode: "apex" }); await settled(s.p); ok(await noHScroll(s.p), "320 dark: no sideways scroll with the mark"); await shot(s.p, "dash_testclub_320_dark", false); await s.c.close();
    const r = await open(OWN, 390, 844); ok(await r.p.locator(T("cm-testclub")).count() === 0, "a real club carries no mark"); await r.c.close();
  }
} catch (e) { FAIL++; console.log("  FAIL: exception", e && e.stack ? e.stack.split("\n").slice(0, 5).join(" ") : e); if (OUT) for (const c of br.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: `${OUT}/FAIL.png` }).catch(() => {}); }
timers.forEach(clearInterval); socks.forEach((s) => s.close()); await br.close(); await A.stop();
console.log(`P13 Course Management dashboard: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
