// P13 (workstream G) — personal golf and Course Management are two places, whoever is signed in. RUNNING APP (real SPA,
// real Worker under miniflare). The owner's report: an account that owns a club opened Tournaments from the golfer menu
// and got the club's controls. Followed here by taps, for tournaments, leagues and Ryder Cup: the golfer menu, a club
// event opened as a golfer, the same event run from Course Management, refresh, Back (the app's and the browser's), a
// link on a device that holds no staff access, a person without the role, creating a club event, and the desktop menu.
// Run from greenside/ after building the SPA and the Worker:   node ux/p13_nav_app_test.mjs
import { startApp, chromium, until, T, text, noHScroll } from "./gap4_harness.mjs";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const PORT = Number(process.env.PORT) || await freePort(), OUT = process.env.OUT || "";
const A = await startApp(PORT), { base, api } = A;
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10], PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const COURSE = { id: "lake1", name: "Lakeside Golf Club", where: "Lakeside, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131, customCard: { reason: "test scorecard" } };
const OWN = await A.signup("olive_owner", "Olive Owner"), GOLF = await A.signup("gail_golfer", "Gail Golfer"), OUTSIDER = await A.signup("oscar_other", "Oscar Other"), MGR = await A.signup("sam_staff", "Sam Staff");
const ORG = (await api("/api/org/create", OWN, { name: "Lakeside GC" })).orgId;
{ const inv = await api(`/api/org/${ORG}/invite`, OWN, { role: "manager" }); await api(`/api/org/${ORG}/accept`, MGR, { code: inv.code }); }
const TC = (await api(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Club Medal", startsAt: Date.now() + 3 * 86400000, course: COURSE, format: "gross", groupSize: 2 } })).code;
await api(`/api/org/${ORG}/tournament/${TC}/admin`, OWN, { action: "publish" });
const LG = (await api(`/api/org/${ORG}/league`, OWN, { name: "Tuesday Nine" })).code;
const CU = (await api(`/api/org/${ORG}/cup`, OWN, { cfg: { name: "Member Guest", course: { name: COURSE.name, holes: PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: 380 })) } } })).code;
ok(TC && LG && CU, "set-up: a club tournament, league and Ryder Cup exist " + [TC, LG, CU]);
ok((await api(`/api/tournament/${TC}/register`, GOLF, { name: GOLF.name, hcpIndex: 12 })).ok, "set-up: a golfer entered the club tournament");
const lj = await api(`/api/league/${LG}/join`, GOLF, { name: "Gail", hcp: 12 }); ok(lj.memberId, "set-up: the same golfer joined the club league");

// ---- the server's part
{
  const G = { "x-gs-ctx": "golfer" };
  const staff = await api(`/api/tournament/${TC}`, OWN), pers = await api(`/api/tournament/${TC}`, OWN, null, "GET", G), visitor = await api(`/api/tournament/${TC}`, OUTSIDER);
  ok(staff.role === "owner" && staff.canManage && Array.isArray(staff.roster), "server: with no context (older builds) the owner is answered as before");
  ok(!pers.role && !pers.canManage && !pers.canBoard && !pers.roster && !pers.audit && pers.staffOf === true, "server: opened as a golfer, the owner's answer carries no role, roster or audit " + JSON.stringify([pers.role, !!pers.roster]));
  const drop = (o) => Object.keys(o).filter((k) => !["staffOf", "live", "status"].includes(k)).sort().join();
  ok(drop(pers) === drop(visitor), "server: it is the visitor's answer, field for field");
  ok(!(await api(`/api/tournament/${TC}`, OUTSIDER, null, "GET", { "x-gs-ctx": "mgmt" })).role, "server: claiming the management context gives an outsider nothing");
  const d = await api(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: "Draft Medal", startsAt: Date.now() + 9 * 86400000, course: COURSE, format: "gross", groupSize: 2 } });
  const asGolfer = await api(`/api/tournament/${d.code}`, OWN, null, "GET", G); ok(asGolfer.status !== 500 && !asGolfer.role, "server: an unpublished event keeps its own gate and gives no role as a golfer (" + asGolfer.status + ")");
}

const br = await chromium.launch();
const open = async (acc, w, h, o = {}) => { const c = await A.newCtx(br, w, h, { acc, ...o }); const p = await c.newPage(); p.errs = []; p.on("pageerror", (e) => p.errs.push(String(e))); await p.goto(`${base}/#/`, { waitUntil: "domcontentloaded" }); return { c, p }; };
const hash = (p) => p.evaluate(() => location.hash);
const at = (p, re) => until(async () => re.test(await hash(p)));
const shot = (p, n) => (OUT ? p.screenshot({ path: `${OUT}/${n}.png` }) : null);
const menu = async (p, id) => { const it = p.locator(`[data-nav="${id}"]`); if (!(await it.first().isVisible().catch(() => false))) await p.locator("button[aria-label*='menu' i]").first().click(); await it.first().waitFor({ state: "visible" }); await it.first().click(); };
const CMWORDS = /Course management|Club tournaments|New tournament|Lakeside GC/i;
const manage = {
  tournament: (p) => p.locator(".tn-tabs button", { hasText: "Manage" }), league: (p) => p.getByRole("button", { name: /Set up season|Add members/ }), cup: (p) => p.locator("button[aria-label='Setup']"),
};
const K = [["tournament", "tournaments", "#/tournaments", TC, "#/t/", "Club Medal", ".tn-event"], ["league", "leagues", "#/leagues", LG, "#/leagues/", "Tuesday Nine", ".lgx-tabs"], ["cup", "cup", "#/cup", CU, "#/cup/", "Member Guest", ".cupx"]];
const SEC = { tournament: "tournaments", league: "leagues", cup: "cups" };

try {
  for (const [who, acc] of [["owner", OWN], ["manager", MGR]]) {
    console.log(`the golfer menu, signed in as the club's ${who}`);
    const { c, p } = await open(acc, 390, 844);
    for (const [kind, nav, home] of K) {
      await menu(p, nav); await at(p, new RegExp("^" + home + "$"));
      ok((await hash(p)) === home, `${who}: ${kind}: the menu opens the golfer's own page (${await hash(p)})`);
      await p.waitForLoadState("networkidle").catch(() => {});
      const t = (await text(p)); ok(!CMWORDS.test(t), `${who}: ${kind}: nothing of the club or its controls is there: ${(t.match(CMWORDS) || [""])[0]}`);
      ok(await p.locator("a[href*='#/org'], .ctx9-chip, .ctx9-cmlink").count() === 0, `${who}: ${kind}: no way into Course Management from a golfer page`);
      if (who === "owner") await shot(p, `personal_${kind}_390`);
      await p.locator("button.backbtn").first().click(); await until(async () => /^#?\/?$/.test(await hash(p)));
    }
    await menu(p, "course-mgmt"); await p.waitForSelector(".cm-hero"); ok(true, `${who}: Course Management keeps its own entry in the menu`);
    ok(p.errs.length === 0, `${who}: no page errors ${p.errs[0] || ""}`); await c.close();
  }

  console.log("a club event, opened as a golfer and run from Course Management (owner, phone)");
  {
    const { c, p } = await open(OWN, 390, 844);
    for (const [kind, , home, code, path, name, ready] of K) {
      // the plain address is the golfer page
      if (kind !== "league") {
        await p.goto(`${base}/${path}${code}`); await p.waitForSelector(ready); await until(async () => (await text(p)).includes(name));
        ok(await manage[kind](p).count() === 0 && await p.locator(".ctx9-chip").count() === 0, `${kind}: the event's own link opens its golfer page, with no organizer controls`);
        await shot(p, `golferpage_${kind}_390`);
        await p.locator("button.backbtn").first().click(); await until(async () => !(await hash(p)).includes(code));
        ok(!/^#\/org/.test(await hash(p)), `${kind}: Back from it stays in personal golf (${await hash(p)})`);
      }
      // run from Course Management
      await p.goto(`${base}/#/org/${SEC[kind]}`); await p.locator(".cc-row", { hasText: name }).first().click();
      await at(p, /\?cm=/); ok((await hash(p)) === `${path}${code}?cm=${ORG}`, `${kind}: Course Management opens it at its own address (${await hash(p)})`);
      await p.waitForSelector(".ctx9-chip"); await manage[kind](p).first().waitFor({ state: "visible" });
      ok(true, `${kind}: with the organizer controls, and the screen says Course Management`);
      ok(await noHScroll(p), `${kind}: no sideways scroll`); await shot(p, `managed_${kind}_390`);
      await p.reload(); await p.waitForSelector(".ctx9-chip"); await manage[kind](p).first().waitFor({ state: "visible" });
      ok(true, `${kind}: a refresh keeps it in Course Management`);
      await p.locator("button.backbtn").first().click(); await at(p, new RegExp(`^#/org/${SEC[kind]}$`)); await p.waitForSelector(".cm-main");
      ok((await hash(p)) === `#/org/${SEC[kind]}` && await until(async () => (await p.locator(".cm-top h1").innerText()) === (kind === "tournament" ? "Tournaments" : kind === "league" ? "Leagues" : "Ryder Cup")), `${kind}: Back returns to its section there (${await hash(p)})`);
      await p.goBack(); await p.waitForSelector(".ctx9-chip"); ok(true, `${kind}: the browser's Back reopens it in Course Management`);
      // the address of the golfer page right after managing it: a golfer page again, in the same tab
      if (kind !== "league") { await p.evaluate((h) => { location.hash = h; }, path + code); await until(async () => (await p.locator(".ctx9-chip").count()) === 0); await until(async () => (await text(p)).includes(name));
        ok(await manage[kind](p).count() === 0, `${kind}: managing it first does not leak controls into the golfer page`); }
      // ...and the golfer menu's own page does not list it
      await p.goto(`${base}/${home}`); await p.waitForLoadState("networkidle").catch(() => {});
      ok(!(await text(p)).includes(name), `${kind}: an event the owner only runs is not in their own ${kind} list`);
    }
    ok(p.errs.length === 0, `no page errors ${p.errs[0] || ""}`); await c.close();
  }

  console.log("a link into Course Management on another device, and without the role");
  for (const [kind, , , code, path, name, ready] of K) {
    const { c, p } = await open(OWN, 390, 844); await p.goto(`${base}/${path}${code}?cm=${ORG}`);
    await p.waitForSelector(".ctx9-chip"); await manage[kind](p).first().waitFor({ state: "visible" }); ok(true, `${kind}: the owner on a device with nothing stored is let straight in (the server re-checks the role)`); await c.close();
    const o = await open(OUTSIDER, 390, 844); await o.p.goto(`${base}/${path}${code}?cm=${ORG}`);
    if (kind === "tournament") { await at(o.p, new RegExp(`^${path}${code}$`)); await o.p.waitForSelector(ready); ok(await manage[kind](o.p).count() === 0 && (await hash(o.p)) === path + code, "tournament: somebody else gets the golfer page, at its golfer address"); }
    else { await o.p.waitForSelector(T("cm-reopen-refused")); await o.p.getByRole("button", { name: "Open the golfer page" }).waitFor(); ok(await manage[kind](o.p).count() === 0, `${kind}: somebody else is refused, with a way to the golfer page`); if (kind === "league") await shot(o.p, "refused_390");
      await o.p.getByRole("button", { name: "Open the golfer page" }).click(); await until(async () => !(await hash(o.p)).includes("cm=")); ok(!(await hash(o.p)).includes("cm=") && await o.p.locator(".ctx9-chip").count() === 0, `${kind}: which is not Course Management`); }
    await o.c.close();
  }

  console.log("a golfer entered in the club's events");
  {
    const { c, p } = await open(GOLF, 390, 844, { storage: { "gs:leagues": JSON.stringify([{ code: LG, name: "Tuesday Nine", memberId: lj.memberId, memberToken: lj.memberToken, acct: GOLF.id }]) } });
    await menu(p, "tournaments"); await p.getByLabel("Tournament code").fill(TC); await p.getByRole("button", { name: "Open", exact: true }).click();
    await p.waitForSelector(".tn-event"); await until(async () => /You're in|entered|Withdraw/i.test(await text(p)));
    ok(await manage.tournament(p).count() === 0 && (await hash(p)) === "#/t/" + TC, "the tournament opens on its golfer page"); await shot(p, "entered_tournament_390");
    await p.locator("button.backbtn").first().click(); await at(p, /^#\/tournaments$/); await p.locator(".tn-li", { hasText: "Club Medal" }).click(); await p.waitForSelector(".tn-event"); ok((await hash(p)) === "#/t/" + TC, "it is in My tournaments and opens there again");
    await p.goto(`${base}/#/leagues`); await p.locator(".lg-item", { hasText: "Tuesday Nine" }).click(); await p.waitForSelector(".lgx-tabs");
    ok((await hash(p)) === "#/leagues/" + LG && await manage.league(p).count() === 0 && await p.locator(".ctx9-chip").count() === 0, "the league opens from My leagues as a golfer");
    await p.goto(`${base}/#/cup/${CU}`); await p.waitForSelector(".cupx"); ok(await manage.cup(p).count() === 0 && await p.locator(".ctx9-chip").count() === 0, "the Cup opens as a golfer");
    ok(p.errs.length === 0, `no page errors ${p.errs[0] || ""}`); await c.close();
  }

  console.log("staff who also play see both, apart");
  {
    ok((await api(`/api/tournament/${TC}/register`, MGR, { name: MGR.name, hcpIndex: 9 })).ok, "the manager enters the tournament");
    const { c, p } = await open(MGR, 390, 844); await p.goto(`${base}/#/t/${TC}`); await p.waitForSelector(".tn-event"); await until(async () => /Withdraw|You're in|entered/i.test(await text(p)));
    ok(await manage.tournament(p).count() === 0, "their entry is on the golfer page, without controls");
    await p.locator("button.backbtn").first().click(); await at(p, /^#\/tournaments$/); await p.locator(".tn-li", { hasText: "Club Medal" }).waitFor(); ok(true, "and in My tournaments");
    await p.goto(`${base}/#/org/tournaments`); await p.locator(".cc-row", { hasText: "Club Medal" }).first().click(); await manage.tournament(p).first().waitFor(); ok(/You also play/.test(await text(p)), "run from Course Management the same event says they also play"); await c.close();
  }

  console.log("creating a club event, and the desktop menu (1280)");
  {
    const { c, p } = await open(OWN, 1280, 860);
    const rail = () => p.locator("aside").first().getAttribute("aria-label");
    for (const [kind, , home, code, path, , ready] of K) {
      await p.goto(`${base}/${home}`); await p.waitForSelector(".dk-rail"); ok((await rail()) === "GS2 menu", `${kind}: personal golf has the golfer menu beside it`);
      await p.goto(`${base}/${path}${code}?cm=${ORG}`); await p.waitForSelector(".ctx9-chip"); await until(async () => /Lakeside GC/.test(await p.locator("aside").first().innerText()));
      ok((await rail()) === "Course management menu" && await p.locator(".dk-shell > aside").count() === 1, `${kind}: a club event being run has Course Management's menu beside it, and only that`);
      ok((await p.locator("aside button[aria-current='page']").innerText()).trim().startsWith({ tournament: "Tournaments", league: "Leagues", cup: "Ryder Cup" }[kind]), `${kind}: its section is marked there`);
      ok(await p.locator("aside", { hasText: "Everyday" }).count() === 0, `${kind}: no golfer menu entries in it`); await shot(p, `managed_${kind}_1280`);
    }
    await p.goto(`${base}/#/org/tournaments`); await p.getByRole("link", { name: /New tournament/ }).first().click(); await at(p, /^#\/tournaments\/new\//); await p.waitForSelector(".dk-rail");
    ok((await rail()) === "Course management menu", "creating a club tournament keeps Course Management's menu"); await shot(p, "create_tournament_1280");
    await p.locator("button.backbtn").first().click(); await at(p, /^#\/org\/tournaments$/); ok((await hash(p)) === "#/org/tournaments", "Back from creating it returns to Course Management (" + (await hash(p)) + ")");
    await p.goto(`${base}/#/org/cups`); await p.getByRole("link", { name: /New Ryder Cup/ }).click(); await p.waitForSelector("h2:has-text('New club Ryder Cup')"); ok((await rail()) === "Course management menu", "creating a club Ryder Cup too");
    await p.getByPlaceholder(/Fall Classic/).fill("Juniors v Seniors"); await p.getByRole("button", { name: /Create/ }).last().click(); await at(p, /^#\/cup\/[A-Z0-9]+\?cm=/); await p.waitForSelector(".ctx9-chip"); ok((await hash(p)).endsWith("?cm=" + ORG), "the new Cup opens in Course Management");
    await p.locator("button.backbtn").first().click(); await at(p, /^#\/org\/cups$/); ok((await hash(p)) === "#/org/cups", "and Back lists it there"); await p.locator(".cc-row", { hasText: "Juniors v Seniors" }).waitFor();
    await p.goto(`${base}/#/org/leagues`); await p.getByRole("button", { name: "New league" }).click(); await p.getByPlaceholder(/Tuesday Men/).fill("Winter League"); await p.getByRole("button", { name: "Create and set up" }).click(); await at(p, /^#\/leagues\/[A-Z0-9]+\?cm=/); await p.waitForSelector(".ctx9-chip"); ok((await hash(p)).endsWith("?cm=" + ORG), "the new league opens in Course Management");
    await p.locator("aside button", { hasText: "Live Course" }).click(); await at(p, /^#\/org\/live$/); await p.waitForSelector(".cm-side"); ok((await p.locator(".cm-top h1").innerText()) === "Live Course", "the menu beside a club event moves around Course Management");
    await p.locator(".cm-backgolf").click(); await until(async () => /^#?\/?$/.test(await hash(p))); await p.waitForSelector(".dk-rail"); ok((await rail()) === "GS2 menu", "Back to GS2 Golf returns to the golfer menu");
    ok(p.errs.length === 0, `no page errors ${p.errs[0] || ""}`); await c.close();
  }
} catch (e) { FAIL++; console.log("  FAIL: exception", e && e.stack ? e.stack.split("\n").slice(0, 5).join(" ") : e); if (OUT) for (const c of br.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: `${OUT}/FAIL.png` }).catch(() => {}); }
await br.close(); await A.stop();
console.log(`P13 navigation: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
