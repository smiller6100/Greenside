// Workstream G — registration QR codes, the in-app scanner and event branding in the RUNNING app (built SPA + real
// worker in miniflare, Chromium). Every browser context blocks production.
//   1. QR download and share (Ryder Cup invite sheet, 390 and 1280): the PNG and the SVG the commissioner downloads
//      decode to the Cup's invitation link; the SVG holds no script; with a share sheet available, the shared file is
//      that same PNG; without one the Share button is not offered.
//   2. In-app scanner, opened from Home > Join. The camera is Chromium's fake camera playing a video of a QR code:
//      a) a GS2 invitation is decoded and opens that Cup; the camera is released
//      b) a code for another site is refused with a clear message and nothing is opened; a pasted GS2 link then works
//      c) camera permission refused: the sheet says so and manual entry still works
//      d) a camera that fails to start: said plainly; a typed code goes to the existing Join step
//   3. Event branding on an outing round: the organizer sets a title banner, a sponsor logo and a hole sponsor through
//      the sheet; an SVG "logo" is refused on screen; a golfer on another device sees the title and banner on the
//      leaderboard and the hole sponsor on that hole only, and its box overlaps no scoring control, no hole
//      information and not the tab bar (390 and 1280, light and dark).
// Run: npx vite build && npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error && node ux/wsg_brand_app_test.mjs
import { startApp, chromium, jsQR, PNG, shotDir, until, overlaps, qrVideo, decodePng } from "./wsg_harness.mjs";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { freePort } from "./free_port.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Workstream G: registration QR, scanner, event branding (running app)");
const SHOT = process.env.SHOTS !== "0", SHOTS = shotDir(), TMP = mkdtempSync(join(tmpdir(), "wsg-"));
const app = await startApp(await freePort(process.env.WSG_PORT)); const { base, api } = app;
const shot = async (pg, name) => { if (SHOT) await pg.screenshot({ path: join(SHOTS, name) }).catch(() => {}); };

const dana = await app.signup("danacomm", "Dana"), jane = await app.signup("janejoins", "Jane Whitfield");
const cup = await api("/api/cup/create", dana, { name: "Fall Classic", teams: { A: { name: "Eagles", color: "#15392a" }, B: { name: "Hawks", color: "#9a2b2b" } } });
ok(!!cup.code && !!cup.adminToken, "setup: a Ryder Cup with its commissioner");
let browser = await chromium.launch();

// =============== 1. QR download + share ===============
let INVITE = "";
for (const [w, h, shareStub] of [[390, 844, false], [1280, 900, true]]) {
  const tag = `${w}`;
  const ctx = await app.newCtx(browser, w, h, { acc: dana, storage: { [`gs:cup:${cup.code}:token`]: cup.adminToken } });
  if (shareStub) await ctx.addInitScript(() => {
    window.__shares = [];
    navigator.canShare = (d) => !!(d && d.files && d.files.length === 1 && d.files[0].type === "image/png");
    navigator.share = async (d) => { const f = d.files && d.files[0]; let b64 = null;
      if (f) { const buf = new Uint8Array(await f.arrayBuffer()); let s = ""; for (const x of buf) s += String.fromCharCode(x); b64 = btoa(s); }
      window.__shares.push({ title: d.title, url: d.url, fileName: f ? f.name : null, fileType: f ? f.type : null, b64 }); };
  });
  const pg = await ctx.newPage();
  await pg.goto(`${base}/#/cup/${cup.code}`, { waitUntil: "load" });
  await pg.waitForSelector(".cup-conn", { state: "detached", timeout: 8000 }).catch(() => {}); await pg.waitForTimeout(600);
  await pg.locator('button[aria-label="Setup"]').click(); await pg.waitForTimeout(250);
  if (!(await pg.locator(".cup-invite").count())) await pg.locator(".cuc-head", { hasText: "Players & teams" }).first().click();
  await pg.locator(".cup-invite").click();
  await pg.waitForSelector(".ci-qrbox svg", { timeout: 8000 });
  const href = decodeURIComponent((await pg.locator(".ci-sms").getAttribute("href")) || ""); const link = (href.match(/https?:\/\/\S+/) || [""])[0];
  if (!INVITE) INVITE = link;
  ok(new RegExp(`^${base.replace(/[.]/g, "\\.")}/#/cup/${cup.code}\\?invite=[A-Za-z0-9]{24,}$`).test(link), `${tag}: the sheet's invitation link is this Cup's (${link.slice(0, 60)})`);
  const acts = pg.locator('.ci-sheet [data-testid="qr-share"]');
  ok((await acts.count()) === 1 && await acts.locator('[data-testid="qr-png"]').isVisible() && await acts.locator('[data-testid="qr-svg"]').isVisible(), `${tag}: PNG and SVG download buttons sit under the QR code`);
  // the sheet has stopped: while it slides a 44 px button now and then reads 43.99997 (224 of 11,000 positions; none at rest)
  await pg.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
  const boxes = await acts.locator(".qrs-btn").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, t: e.textContent }; }));
  ok(boxes.length === (shareStub ? 3 : 2) && boxes.every((b) => b.w >= 44 && b.h >= 44), `${tag}: every QR action is at least 44 x 44 (${JSON.stringify(boxes.map((b) => [Math.round(b.w), Math.round(b.h)]))})`);
  ok((await acts.locator('[data-testid="qr-share-btn"]').count()) === (shareStub ? 1 : 0), shareStub ? `${tag}: with a share sheet on the device, Share is offered` : `${tag}: with no share sheet on the device, Share is not offered`);
  // PNG
  const [dl] = await Promise.all([pg.waitForEvent("download"), acts.locator('[data-testid="qr-png"]').click()]);
  const pngPath = join(TMP, `qr-${tag}.png`); await dl.saveAs(pngPath);
  const d1 = decodePng(readFileSync(pngPath));
  ok(dl.suggestedFilename() === "join-fall-classic-qr.png", `${tag}: the PNG is named for the event (${dl.suggestedFilename()})`);
  ok(d1.text === link && d1.width === 1024 && d1.height === 1120, `${tag}: the downloaded PNG (${d1.width} x ${d1.height}) decodes to the invitation link`);
  ok((await acts.locator(".qrs-note").textContent()) === "PNG saved", `${tag}: the screen confirms the download`);
  // SVG
  const [dl2] = await Promise.all([pg.waitForEvent("download"), acts.locator('[data-testid="qr-svg"]').click()]);
  const svgPath = join(TMP, `qr-${tag}.svg`); await dl2.saveAs(svgPath); const svg = readFileSync(svgPath, "utf8");
  ok(dl2.suggestedFilename() === "join-fall-classic-qr.svg" && svg.startsWith("<?xml") && /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1024"/.test(svg), `${tag}: the SVG is a standalone document named for the event`);
  ok(!/<script|javascript:|<foreignObject|<image|<a\b|href=|\son[a-z]+\s*=|<iframe|<use/i.test(svg), `${tag}: the SVG holds no script, link, embedded image or event handler`);
  ok(/>Join Fall Classic<\/text>/.test(svg), `${tag}: the SVG carries the event name as its caption`);
  { const p2 = await ctx.newPage(); await p2.setViewportSize({ width: 600, height: 700 });
    await p2.setContent(`<body style="margin:0;background:#fff"><img id="i" style="width:512px" src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}"></body>`);
    await p2.waitForFunction(() => document.getElementById("i").complete && document.getElementById("i").naturalWidth > 0);
    const d2 = decodePng(await p2.locator("#i").screenshot());
    ok(d2.text === link, `${tag}: the downloaded SVG, rendered, decodes to the invitation link`); await p2.close(); }
  if (shareStub) {
    await acts.locator('[data-testid="qr-share-btn"]').click();
    const sh = await until(async () => { const s = await pg.evaluate(() => window.__shares); return s.length ? s : null; });
    const one = sh && sh[0];
    ok(sh && sh.length === 1 && one.url === link && one.title === "Join Fall Classic" && one.fileName === "join-fall-classic-qr.png" && one.fileType === "image/png", `${tag}: Share hands the phone's share sheet the link and a PNG file (${one && one.fileName})`);
    ok(!!one && !!one.b64 && decodePng(Buffer.from(one.b64, "base64")).text === link, `${tag}: the shared PNG decodes to the invitation link`);
  }
  await shot(pg, `wsg_qr_actions_${tag}.png`);
  ok(ctx._net.attempts().length === 0, `${tag}: nothing tried to reach production`);
  await ctx.close();
}
await browser.close();

// =============== 2. In-app scanner ===============
const scanBrowser = async (text, { allow = true } = {}) => {
  const file = join(TMP, `cam-${Math.random().toString(36).slice(2)}.y4m`); writeFileSync(file, qrVideo(text));
  return chromium.launch({ args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${file}`, ...(allow ? ["--use-fake-ui-for-media-stream"] : [])] });
};
const openScanner = async (pg) => {
  await pg.goto(`${base}/#/`, { waitUntil: "load" }); await pg.waitForTimeout(900);
  const joinTab = pg.locator("button", { hasText: /^Join/ }).first();
  await joinTab.click(); await pg.waitForTimeout(250);
  await pg.locator('[data-testid="home-scan"]').click();
  await pg.waitForSelector('[data-testid="qr-scanner"]', { timeout: 6000 });
};
// a) a GS2 invitation
{ const b = await scanBrowser(INVITE);
  const ctx = await app.newCtx(b, 390, 844, { acc: jane, extra: { permissions: ["camera"] } });
  const pg = await ctx.newPage(); await openScanner(pg);
  const scanBtn = await pg.evaluate(() => { const r = document.querySelector('[data-testid="home-scan"]')?.getBoundingClientRect(); return r ? r.height : 0; });
  ok(scanBtn >= 44 || scanBtn === 0, "scan a): the Scan button on the Join panel is a 44px target");
  ok((await pg.locator('[data-testid="qr-scanner"] button[aria-label="Close"]').count()) === 1, 'scan a): the scanner sheet has a visible X named "Close"');
  const went = await until(async () => /#\/cup\//.test(pg.url()) ? pg.url() : null, 12000);
  ok(!!went && went.startsWith(`${base}/#/cup/${cup.code}`), `scan a): the camera read the invitation and the app opened that Cup (${String(went).slice(0, 60)})`);
  await pg.waitForFunction(() => /Fall Classic/.test(document.body.innerText), null, { timeout: 8000 }).catch(() => {});
  ok(/Fall Classic/.test(await pg.locator("body").innerText()), "scan a): the Cup's own screen is showing, by name");
  ok((await pg.locator('[data-testid="qr-scanner"]').count()) === 0, "scan a): the scanner sheet closed");
  const liveTracks = await pg.evaluate(() => [...document.querySelectorAll("video")].filter((v) => v.srcObject && v.srcObject.getTracks().some((t) => t.readyState === "live")).length);
  ok(liveTracks === 0, "scan a): the camera was released");
  ok((await pg.evaluate((c) => localStorage.getItem("gs:cup:" + c + ":invite"), cup.code)) === INVITE.split("invite=")[1], "scan a): the scanned invitation was handed to the Cup's join step");
  await shot(pg, "wsg_scan_opened_cup_390.png");
  await ctx.close(); await b.close(); }
// b) another site's code is refused; manual entry
{ const EVIL = `https://gs2-login.example.com/#/cup/${cup.code}?invite=${INVITE.split("invite=")[1]}`;
  const b = await scanBrowser(EVIL);
  for (const [w, h] of [[390, 844], [1280, 900]]) {
    const ctx = await app.newCtx(b, w, h, { acc: jane, extra: { permissions: ["camera"] } });
    const pg = await ctx.newPage(); const navs = []; pg.on("framenavigated", (f) => { if (f === pg.mainFrame()) navs.push(f.url()); });
    await openScanner(pg);
    const refusal = pg.locator('[data-testid="qrx-refusal"]');
    await until(async () => (await refusal.textContent()) ? true : null, 12000);
    ok((await refusal.textContent()) === "That is not a GS2 link, so it was not opened. Scan the code your organizer shared from GS2, or enter the join code.", `scan b ${w}): a QR code for another site is refused in words (${(await refusal.textContent() || "").slice(0, 40)})`);
    ok(await refusal.isVisible() && (await pg.locator('[data-testid="qrx-view"]').getAttribute("data-cam")) === "live", `scan b ${w}): the refusal is on screen and the camera keeps scanning`);
    ok(pg.url() === `${base}/#/` && navs.every((u) => u.startsWith(base)) && ctx.pages().length === 1, `scan b ${w}): nothing was opened: same screen, no other site, no new tab`);
    const vid = await pg.locator(".qrx-video").boundingBox(); const view = await pg.locator('[data-testid="qrx-view"]').boundingBox();
    ok(vid && view && vid.width >= view.width - 1 && vid.height > 120, `scan b ${w}): the camera preview fills its frame (${vid && Math.round(vid.width)} x ${vid && Math.round(vid.height)})`);
    const px = PNG.sync.read(await pg.locator('[data-testid="qrx-view"]').screenshot()); let dark = 0, light = 0;
    for (let i = 0; i < px.data.length; i += 4 * 97) { const l = px.data[i] + px.data[i + 1] + px.data[i + 2]; if (l < 200) dark++; else if (l > 500) light++; }
    ok(dark > 20 && light > 20, `scan b ${w}): the preview shows the camera picture (the code's dark and light modules are drawn: ${dark}/${light})`);
    await shot(pg, `wsg_scan_refused_${w}.png`);
    // manual entry
    const man = pg.locator('[data-testid="qrx-manual"]'), go = pg.locator('[data-testid="qrx-go"]'), merr = pg.locator('[data-testid="qrx-manual-err"]');
    const gb = await go.boundingBox(); ok(gb.width >= 44 && gb.height >= 44, `scan b ${w}): the manual Open button is a 44px target`);
    await man.fill(EVIL); await go.click();
    ok((await merr.textContent()) === "That is not a GS2 link, so it was not opened. Scan the code your organizer shared from GS2, or enter the join code." && pg.url() === `${base}/#/`, `scan b ${w}): the same link pasted by hand is refused too`);
    await man.fill("javascript:alert(1)"); await go.click();
    ok(/not a GS2 link/.test(await merr.textContent()) && pg.url() === `${base}/#/`, `scan b ${w}): a script address is refused`);
    await man.fill(`${base}/#/admin`); await go.click();
    ok((await merr.textContent()) === "That GS2 link cannot be opened by scanning. Ask your organizer for the invitation or registration code." && pg.url() === `${base}/#/`, `scan b ${w}): a GS2 administration address is not opened from the scanner`);
    await man.fill(INVITE); await go.click();
    const went = await until(async () => /#\/cup\//.test(pg.url()) ? pg.url() : null, 8000);
    ok(!!went && went.startsWith(`${base}/#/cup/${cup.code}`), `scan b ${w}): the real invitation pasted by hand opens the Cup`);
    ok(ctx._net.attempts().length === 0, `scan b ${w}): nothing tried to reach production`);
    await ctx.close();
  }
  await b.close(); }
// c) permission refused. Headless Chromium cannot show (or refuse) a real permission prompt, so the browser's refusal
//    is reproduced exactly as it reports one: getUserMedia rejects with NotAllowedError.
{ const b = await scanBrowser(INVITE);
  const ctx = await app.newCtx(b, 390, 844, { acc: jane });
  await ctx.addInitScript(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError")); });
  const pg = await ctx.newPage(); await openScanner(pg);
  const state = pg.locator('[data-testid="qrx-camstate"]');
  await state.waitFor({ timeout: 8000 }).catch(() => {});
  ok((await pg.locator('[data-testid="qrx-view"]').getAttribute("data-cam")) === "denied", "scan c): with camera permission refused the scanner knows it was refused");
  ok((await state.innerText()).trim() === "Camera access is off for GS2. Allow the camera in your browser or phone settings to scan, or enter the code below.", "scan c): it says so, and what to do");
  ok(await pg.locator('[data-testid="qrx-manual"]').isVisible(), "scan c): manual entry is still offered");
  await shot(pg, "wsg_scan_denied_390.png");
  await pg.locator('[data-testid="qrx-manual"]').fill(INVITE); await pg.locator('[data-testid="qrx-go"]').click();
  const went = await until(async () => /#\/cup\//.test(pg.url()) ? pg.url() : null, 8000);
  ok(!!went && went.startsWith(`${base}/#/cup/${cup.code}`), "scan c): the pasted invitation opens the Cup without a camera");
  await ctx.close(); await b.close(); }
// d) a camera that really fails to start (this browser has no way to grant it): nothing is stubbed here
{ const b = await scanBrowser(INVITE, { allow: false });
  const ctx = await app.newCtx(b, 390, 844, { acc: jane });
  const pg = await ctx.newPage(); await openScanner(pg);
  const state = pg.locator('[data-testid="qrx-camstate"]');
  await state.waitFor({ timeout: 8000 }).catch(() => {});
  ok((await pg.locator('[data-testid="qrx-view"]').getAttribute("data-cam")) === "error" && (await state.innerText()).trim() === "The camera could not be started. Enter the code or paste the link below.", "scan d): a camera that fails to start is reported plainly");
  await pg.locator('[data-testid="qrx-manual"]').fill(cup.code);
  await pg.locator('[data-testid="qrx-manual"]').press("Enter");
  const went = await until(async () => /#\/join\//.test(pg.url()) ? pg.url() : null, 8000);
  ok(went === `${base}/#/join/${cup.code}`, `scan d): a bare code typed by hand goes to the existing Join step (${went})`);
  await ctx.close(); await b.close(); }

// =============== 3. Event branding on an outing round ===============
browser = await chromium.launch();
const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const logoPng = (r, g, b2) => { const W = 120, H = 60; const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2; const raw = Buffer.alloc(H * (1 + W * 3)); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * (1 + W * 3) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b2; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]); };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const rd = await api("/api/round", null, { name: "Charity Scramble", courseName: "Brand GC", customCard: { reason: "test scorecard" }, outing: true, teamMode: "individual", players: [{ id: "p1", name: "Sam Miller", hcp: 10, group: "1" }, { id: "p2", name: "Alex Reed", hcp: 14, group: "1" }], course: holes, formats: { net: true } });
ok(!!rd.code && !!rd.adminToken, "setup: an outing round");
const brand = async () => api(`/api/round/${rd.code}/sponsors`);
{ // the organizer, on a phone
  const ctx = await app.newCtx(browser, 390, 844, { storage: { [`gs:admin:${rd.code}`]: rd.adminToken, [`gs:me:${rd.code}`]: "p1", [`gs:claimed:${rd.code}`]: "1", [`gs:creator:${rd.code}`]: "1" } });
  const pg = await ctx.newPage(); await pg.goto(`${base}/#/r/${rd.code}`, { waitUntil: "load" }); await pg.waitForSelector("nav.tabs", { timeout: 8000 });
  await pg.locator('button[aria-label="Leave round"]').click();
  await pg.locator(".sharebig", { hasText: "Event branding and sponsors" }).click();
  const sheet = pg.locator('[data-testid="sponsor-sheet"]'); await sheet.waitFor();
  ok((await sheet.locator('button[aria-label="Close"]').count()) === 1, 'branding: the sheet has a visible X named "Close"');
  await sheet.locator('[data-testid="spm-title"]').fill("Members Charity Classic"); await sheet.locator('[data-testid="spm-banner-name"]').focus();
  ok(!!(await until(async () => (await brand()).title === "Members Charity Classic")), "branding: the event title typed by the organizer is stored");
  await sheet.locator('[data-testid="spm-banner-name"]').fill("Acme Motors"); await sheet.locator('[data-testid="spm-title"]').focus();
  ok(!!(await until(async () => (await brand()).banner?.name === "Acme Motors")), "branding: the leaderboard sponsor's name is stored");
  // an SVG "logo" is refused on screen and nothing changes
  const fc1 = pg.waitForEvent("filechooser"); await sheet.locator("button", { hasText: "Add logo" }).click();
  await (await fc1).setFiles({ name: "logo.svg", mimeType: "image/svg+xml", buffer: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>`) });
  const err = sheet.locator('[data-testid="spm-err"]');
  await until(async () => (await err.textContent()) ? true : null);
  ok((await err.textContent()) === "That file can't be used as a logo. Choose a PNG, JPEG or WebP image." && await err.isVisible(), "branding: an SVG chosen as the logo is refused with a clear message");
  ok(!(await brand()).banner?.img, "branding: and no logo was stored");
  // a real PNG logo
  const fc2 = pg.waitForEvent("filechooser"); await sheet.locator("button", { hasText: "Add logo" }).click();
  await (await fc2).setFiles({ name: "acme.png", mimeType: "image/png", buffer: logoPng(200, 30, 40) });
  const stored = await until(async () => { const b = await brand(); return b.banner?.img ? b : null; });
  ok(!!stored && /^data:image\/png;base64,/.test(stored.banner.img) && stored.banner.name === "Acme Motors" && (await err.textContent()) === "", "branding: a PNG logo is stored and the error clears");
  ok(await sheet.locator(".spm-prev").isVisible(), "branding: the stored logo is previewed in the sheet");
  // a hole sponsor on hole 2
  await sheet.locator("select").selectOption("2");
  const fc3 = pg.waitForEvent("filechooser"); await sheet.locator(".spm-row button", { hasText: /^\s*Logo/ }).click();
  await (await fc3).setFiles({ name: "bank.png", mimeType: "image/png", buffer: logoPng(20, 90, 200) });
  await sheet.locator("button", { hasText: "Logo added" }).waitFor({ timeout: 5000 });
  await sheet.locator('[data-testid="spm-hole-name"]').fill("Birdie Bank");
  await sheet.locator("button.primary", { hasText: "Add to hole 2" }).click();
  const withHole = await until(async () => { const b = await brand(); return b.holes && b.holes["2"] ? b : null; });
  ok(!!withHole && withHole.holes["2"].name === "Birdie Bank" && /^data:image\/png;base64,/.test(withHole.holes["2"].img) && Object.keys(withHole.holes).length === 1, "branding: the hole 2 sponsor (name and logo) is stored, for hole 2 only");
  const rm = await sheet.locator(".spm-item button").boundingBox();
  ok(rm && rm.width >= 44 && rm.height >= 44, "branding: the remove control for a hole sponsor is a 44px target");
  await shot(pg, "wsg_branding_sheet_390.png");
  await ctx.close(); }
// a golfer on other devices (phone, desktop, dark)
for (const [w, h, mode] of [[390, 844, "coastal"], [1280, 900, "coastal"], [390, 844, "apex"]]) {
  const tag = `${w}${mode === "apex" ? " dark" : ""}`;
  // (this device also holds the round's host token, as the phone that started the round does, so its scores are accepted)
  const ctx = await app.newCtx(browser, w, h, { mode, storage: { [`gs:admin:${rd.code}`]: rd.adminToken, [`gs:creator:${rd.code}`]: "1", [`gs:me:${rd.code}`]: "p2", [`gs:claimed:${rd.code}`]: "1" } });
  const pg = await ctx.newPage(); await pg.goto(`${base}/#/r/${rd.code}`, { waitUntil: "load" }); await pg.waitForSelector("nav.tabs", { timeout: 8000 });
  await pg.locator("nav.tabs button", { hasText: "Scorecard" }).click();
  const title = pg.locator('[data-testid="event-title"]'), banner = pg.locator('[data-testid="sponsor-banner"]');
  await title.waitFor({ timeout: 8000 }).catch(() => {});
  ok((await title.innerText().catch(() => "")) === "Members Charity Classic" && await title.isVisible(), `golfer ${tag}: the event title banner heads the Scorecard`);
  ok((await banner.innerText().catch(() => "")).trim() === "Acme Motors" && (await banner.locator("img").evaluate((i) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().height > 20).catch(() => false)), `golfer ${tag}: the sponsor banner shows the name and the logo actually drawn`);
  const tb = await title.boundingBox(), bb = await banner.boundingBox(), vw = pg.viewportSize().width;
  ok(tb && bb && !overlaps(tb, bb) && tb.x >= 0 && tb.x + tb.width <= vw && bb.x + bb.width <= vw, `golfer ${tag}: title and banner do not overlap and stay inside the screen`);
  const boardRows = await pg.locator(".body").first().evaluate((m, sel) => [...m.querySelectorAll("button, .lbrow, .lb-row, .grp-card")].filter((e) => !e.closest(sel)).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }).filter((r) => r.width && r.height), '[data-testid="event-title"], [data-testid="sponsor-banner"]');
  ok(boardRows.length > 0 && boardRows.every((r) => !overlaps(r, tb) && !overlaps(r, bb)), `golfer ${tag}: the branding covers none of the leaderboard's ${boardRows.length} controls`);
  await shot(pg, `wsg_branding_board_${w}${mode === "apex" ? "_dark" : ""}.png`);
  await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.locator(".holehead").waitFor({ timeout: 8000 });
  const sp = pg.locator('[data-testid="sponsor-hole"]');
  ok((await pg.locator(".hnum").innerText()) === "Hole 1" && (await sp.count()) === 0, `golfer ${tag}: hole 1 has no sponsor, so no sponsor strip is shown`);
  await pg.locator('button[aria-label="Next hole"]').click();
  await sp.waitFor({ timeout: 5000 }).catch(() => {});
  ok((await pg.locator(".hnum").innerText()) === "Hole 2" && (await sp.innerText().catch(() => "")).replace(/\s+/g, " ").trim() === "Hole 2 sponsored by Birdie Bank", `golfer ${tag}: hole 2 shows its sponsor in words`);
  ok(await sp.locator("img").evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false), `golfer ${tag}: the hole sponsor's logo is drawn`);
  // geometry: at the top of the hole (scoring in view) and with the sponsor scrolled into view
  for (const where of ["top", "sponsor"]) {
    // "sponsor": the golfer scrolls the strip to the middle of the screen. (scrollIntoViewIfNeeded does not move a strip
    // that is inside the viewport but still behind the fixed tab bar, which is where the one-column desktop hole leaves it.)
    if (where === "sponsor") await sp.evaluate((e) => e.scrollIntoView({ block: "center" })); else await pg.evaluate(() => window.scrollTo(0, 0));
    await pg.waitForTimeout(150);
    const g = await pg.evaluate(() => { const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
      const all = (s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; }).map(box);
      return { sp: box(document.querySelector('[data-testid="sponsor-hole"]')), vh: innerHeight, vw: innerWidth,
        info: all(".holehead, .hnum, .hmeta, .prog"), score: all(".scorepad, .sp-step, .sp-num, .sp-q, .statstrip, .pbtn, .s9-fwpick, .pinfo, .statstoggle"),
        gps: all(".hmap, .hm-dist, .gps, .yd, .dist, canvas"), seg: all(".seg-btn"), dock: all("nav.tabs, nav.tabs button, .seg-btn") }; });
    ok(g.info.length >= 3 && g.info.every((b) => !overlaps(b, g.sp)), `golfer ${tag} (${where}): the sponsor strip overlaps none of the hole information (${g.info.length} boxes)`);
    ok(g.score.length >= 10 && g.score.every((b) => !overlaps(b, g.sp)), `golfer ${tag} (${where}): it overlaps no scoring control (${g.score.length} boxes)`);
    ok(g.gps.every((b) => !overlaps(b, g.sp)), `golfer ${tag} (${where}): it overlaps no map or distance element (${g.gps.length} boxes)`);
    // At the top of the page the strip is ordinary content below the scoring cards (it may still be below the fold,
    // behind the fixed tab bar); scrolled to, it must be clear of the tab bar as well as of the switch.
    if (where === "top") ok(g.seg.length === 0, `golfer ${tag} (top): the hole has no tabs of its own for it to be under (${g.seg.length} boxes)`);
    else ok(g.dock.length >= 3 && g.dock.every((b) => !overlaps(b, g.sp)), `golfer ${tag} (sponsor): scrolled to, it is not under the navigation (${g.dock.length} boxes)`);
    if (where === "sponsor") ok(g.sp.y >= 0 && g.sp.y + g.sp.height <= g.vh && g.sp.x >= 0 && g.sp.x + g.sp.width <= g.vw && g.sp.height <= 72, `golfer ${tag}: scrolled to, the whole strip is on screen and stays one compact row (${Math.round(g.sp.height)}px)`);
  }
  await shot(pg, `wsg_branding_hole_${w}${mode === "apex" ? "_dark" : ""}.png`);
  // scoring still works with the sponsor present
  await pg.evaluate(() => window.scrollTo(0, 0));
  await pg.locator(".pcard.self .sp-q").first().click();
  const scored = await until(async () => { const s = await api(`/api/round/${rd.code}`); return s.scores && s.scores.p2 && s.scores.p2["2"] != null ? s.scores.p2["2"] : null; });
  ok(scored != null, `golfer ${tag}: a score entered on the sponsored hole reaches the round (${scored})`);
  ok(ctx._net.attempts().length === 0, `golfer ${tag}: nothing tried to reach production`);
  await ctx.close();
}
await browser.close(); await app.stop();
console.log(`\nWorkstream G brand app: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
