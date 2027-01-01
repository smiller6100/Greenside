// Course Management's menu as a person uses it: the side menu on a wide screen, the drawer on a phone, then the switch inside the place.
const AT = { Overview: ["overview"], "Live Course": ["live"], Clubhouse: ["live", "screens"], Outings: ["events", "Outings"], Tournaments: ["events", "Tournaments"], Leagues: ["events", "Leagues"], "Ryder Cup": ["events", "Ryder Cup"],
  Course: ["course"], Reports: ["reports"], Intelligence: ["reports"], Staff: ["management", "Staff"], Settings: ["management", "Settings"] };
/** Opens a section by its name and waits until its title is there. */
export async function openCm(pg, name) {
  const [place, tab] = AT[name], menu = `.cm-nav button[data-place="${place}"]:visible`;
  // the page before may still be leaving (a tournament has this menu too): whichever is there is used, and one that went away meanwhile is looked for again
  const hamb = pg.locator(".cm-hamb:visible"), end = Date.now() + 20000;
  while (!(await pg.locator(menu).count())) { if (Date.now() > end) throw new Error(`Course Management shows no way to ${name}`); if (await hamb.count()) { await hamb.first().click({ timeout: 2000 }).catch(() => {}); await pg.locator(menu).first().waitFor({ timeout: 3000 }).catch(() => {}); } else await pg.waitForTimeout(50); }
  await pg.locator(menu).first().click(); await pg.locator(".cm-nav:visible").first().waitFor({ state: await pg.locator(".cm-side:visible, .cm-rail:visible").count() ? "visible" : "hidden", timeout: 8000 }).catch(() => {});
  const title = { Clubhouse: "Clubhouse screens", Course: "Course Setup", Reports: "Intelligence" }[name] || name;
  if (tab === "screens") { await pg.locator('[data-testid="lc-screens"]').click(); }
  else if (tab) { const t = pg.locator(".cc-switch button", { hasText: tab }); if (await t.first().waitFor({ timeout: 8000 }).then(() => true, () => false)) await t.first().click(); }
  await pg.locator(".cm-top h1", { hasText: title }).waitFor({ timeout: 8000 }); await pg.waitForTimeout(300);
}
/** The places the menu offers this person, in order. */
export async function cmPlaces(pg) {
  const shut = !(await pg.locator(".cm-nav:visible").count()); if (shut) { await pg.locator(".cm-hamb:visible").click(); await pg.locator(".cm-nav button:visible").first().waitFor(); }
  const l = await pg.locator(".cm-nav:visible button").evaluateAll((b) => b.map((x) => x.dataset.place)); if (shut) { await pg.keyboard.press("Escape"); await pg.waitForTimeout(250); } return l;
}
