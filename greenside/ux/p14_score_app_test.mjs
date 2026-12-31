// Package 14 F + G — the score bar on the hole map and the marks of a score against par, in the RUNNING app (built SPA +
// real worker in miniflare, Chromium; production blocked).
//   F. Everyday, outing, league, tournament, scramble (team ball) and Ryder Cup (four-ball, foursomes): strokes, fairway
//      and putts in one line at 375, 390, 430 and 844x390 (two lines at 320 and 360), every control 44px, nothing
//      overlapping; no instruction text; the handicap stroke green; the suggested par dashed and never saved until it is
//      tapped, the recorded score a solid tile. The heights of the bar are printed.
//   G. Eagle or better two green circles, birdie one, par nothing, bogey one red square, double bogey or worse two. Read
//      from the computed style and geometry of every rendered cell (and, for the doubles, from the pixels), against par,
//      and compared with the key under the card, in: a live round, a team ball, History, a friend's round, a simulator
//      round, a past round being typed in, a tournament card, a league card, a Ryder Cup match.
// Run: npx vite build && (worker bundle) && node ux/p14_score_app_test.mjs   (P14_ONLY=F|G for one half; P14_DIST=<another
// build> prints that build's bar heights, for a before/after comparison)
import { startApp, chromium, until, noHScroll } from "./gap4_harness.mjs";
import { PNG } from "./wsg_harness.mjs";
import { evidenceDir } from "./evidence_dir.mjs"; import { freePort } from "./free_port.mjs"; import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P14 score bar and scorecard marks (running app)");
const SHOT = process.env.SHOTS !== "0", DIR = evidenceDir(process.cwd(), "p14", "score"), ONLY = process.env.P14_ONLY || "", DIST = process.env.P14_DIST || null;
const app = await startApp(await freePort(process.env.P14_PORT), { dist: DIST }), { base, api } = app, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (pg, n, opt = {}) => { if (SHOT) await pg.screenshot({ path: join(DIR, `${n}.png`), animations: "disabled", ...opt }); };

// ---- the course, and one card that has every result on it: eagle (par 4 and par 5), birdie, par, bogey, double, worse, 10+
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], LAT = 43.17, LNG = -88.145;
const MINE = [2, 3, 2, 4, 5, 5, 8, 10, 3, 4, 1, 4, 5, 6, 7, 3, 12, 3], OTHER = [4, 6, 3, 6, 4, 4, 5, 2, 5, 3, 3, 7, 4, 11, 5, 2, 5, 4];
const course = PARS.map((par, i) => ({ num: i + 1, par, yards: { 3: 160, 4: 390, 5: 525 }[par] + i, si: [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10][i] }));
const off = (p, n, e) => [p[0] + n / 121700, p[1] + e / 88800];
const holemap = { available: true, trusted: true, counts: { holes: 18 }, holes: course.map((h, i) => { const tee = [LAT + (i % 6) * 0.009, LNG + Math.floor(i / 6) * 0.014], g = off(tee, h.yards - 8, 0); return { ref: h.num, par: h.par, tee, greenC: g, green: [off(g, -14, 0), off(g, 0, 11), off(g, 14, 0), off(g, 0, -11)], line: [tee, g], fairways: [], rough: [], tees: [], hazards: [], teeToGreenYds: h.yards - 8 }; }) };
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const send = async (path, msgs) => { const w = new WebSocket(base.replace("http", "ws") + path); await new Promise((r, j) => { w.onopen = r; w.onerror = j; }); for (const m of msgs) w.send(JSON.stringify(m)); await sleep(500); w.close(); };
const scores = (pid, a) => a.map((v, i) => (v == null ? null : { type: "score", playerId: pid, hole: i + 1, strokes: v })).filter(Boolean);
const SAM = await app.signup("sam_marks", "Sam Miller"), ALEX = await app.signup("alex_marks", "Alex Reed");
const round = (b) => api("/api/round", null, { courseName: "Compass Golf Club", customCard: { reason: "test scorecard" }, lat: LAT, lng: LNG, teeName: "White", course, formats: { net: true }, handicapMode: "full", players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 22 }], ...b });
const grp = [{ id: "p1", name: "Sam Miller", hcp: 10, group: "1" }, { id: "p2", name: "Alex Reed", hcp: 22, group: "1" }];
const ROUNDS = { everyday: await round({ name: "Saturday" }), outing: await round({ name: "Member Outing", outing: true, teamMode: "individual", players: grp }), league: await round({ name: "League night", roundType: "league" }), scramble: await round({ name: "Scramble", outing: true, teamMode: "scramble", players: grp }), card: await round({ name: "Card" }), team: await round({ name: "Team card", outing: true, teamMode: "scramble", players: grp }) };
await send(`/api/round/${ROUNDS.card.code}/connect`, [...scores("p1", MINE), ...scores("p2", OTHER)]);
await send(`/api/round/${ROUNDS.team.code}/connect`, [{ type: "identify", pid: "p1", token: ROUNDS.team.adminToken }, ...MINE.map((v, i) => ({ type: "teamScore", group: "1", hole: i + 1, strokes: v }))]);
const org = (await api("/api/org/create", SAM, { name: "Compass Club" })).orgId;
const TC = { customCard: { reason: "test scorecard" }, id: "cmp1", name: "Compass Golf Club", where: "Test", teeName: "White", layout: "18", holeNums: course.map((h) => h.num), pars: PARS, si: course.map((h) => h.si), yards: course.map((h) => h.yards), rating: 72, slope: 125, lat: LAT, lng: LNG };
const T = (await api(`/api/org/${org}/tournament`, SAM, { cfg: { name: "Compass Open", startsAt: Date.now() + 36e5, tz: "America/Chicago", course: TC, format: "both", groupSize: 2, checkin: "off" } })).code, tadm = (b) => api(`/api/org/${org}/tournament/${T}/admin`, SAM, b);
await tadm({ action: "publish" }); for (const [a, n, i] of [[SAM, "Sam Miller", 10], [ALEX, "Alex Reed", 14]]) await api(`/api/tournament/${T}/register`, a, { name: n, hcpIndex: i });
await tadm({ action: "drawGroups", order: "handicap" }); ok((await tadm({ action: "start" })).ok, "setup: a tournament"); const TP = await api(`/api/tournament/${T}/play`, SAM, {});
const cup = async (format) => { const c = await api("/api/cup/create", SAM, { name: "Compass Cup", method: "full", teams: { A: { name: "USA", color: "#15392a" }, B: { name: "Europe", color: "#1e5fa8" } }, course: { customCard: { reason: "test scorecard" }, name: "Compass Golf Club", where: "", lat: LAT, lng: LNG, teeName: "White", holes: course } });
  const W = (m) => send(`/api/cup/${c.code}`, m.map((x) => ({ ...x, token: c.adminToken }))), st = () => api(`/api/cup/${c.code}`);
  await W([{ type: "meta", statsOn: true, statEntryMode: "personal" }, { type: "rosterAdd", reqId: "s", players: [{ name: "Sam Miller", acctId: SAM.id, hcp: 10, team: "A" }, { name: "Alex Reed", hcp: 14, team: "A" }, { name: "Bo Larsen", hcp: 4, team: "B" }, { name: "Cy Moreau", hcp: 8, team: "B" }] }, { type: "sessionAdd", name: "Saturday", format }]);
  let s = await st(); const id = (n) => s.roster.find((p) => p.name === n).id; await W([{ type: "matchAdd", sessionId: s.sessions[0].id, sideA: [id("Sam Miller"), id("Alex Reed")], sideB: [id("Bo Larsen"), id("Cy Moreau")] }]); s = await st();
  return { code: c.code, W, st, mt: s.matches[0].id, slots: format === "fourball" ? [id("Sam Miller"), id("Alex Reed"), id("Bo Larsen"), id("Cy Moreau")] : ["A", "B"] }; };
const CUPS = { fourball: await cup("fourball"), foursomes: await cup("foursomes") }; const CARDCUP = await cup("fourball");

const browser = await chromium.launch();
const errs = [];
const device = async (w, h, { mode = "coastal", acc = SAM, storage = {}, raw = null } = {}) => {
  const ctx = await app.newCtx(browser, w, h, { acc, mode, storage });
  await ctx.route(/\/api\/holemap/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(holemap) })); await ctx.route(/\/api\/geocode/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ lat: LAT, lng: LNG }) })); await ctx.route(/\/api\/weather/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"ok":false}' }));
  const pg = await ctx.newPage(); pg.on("pageerror", (e) => errs.push(String(e).slice(0, 160))); return pg; };
const seat = (r, me = "p1") => ({ [`gs:me:${r.code}`]: me, [`gs:claimed:${r.code}`]: "1", ...(r.adminToken ? { [`gs:creator:${r.code}`]: "1", [`gs:admin:${r.code}`]: r.adminToken } : {}) });
const stop = async (pg) => pg.context().close();

// ======================================= F. the score bar =======================================
const openHole = async (kind, w, h, mode) => {
  if (CUPS[kind]) { const pg = await device(w, h, { mode }); await pg.goto(`${base}/#/cup/${CUPS[kind].code}`); await pg.locator(".cuph-next").first().click(); await waitBar(pg, kind); await settle(pg); return pg; }
  const r = kind === "tournament" ? { code: T } : ROUNDS[kind], st = kind === "tournament" ? { ...seat(r, TP.pid), [`gs:sk:${T}:${TP.pid}`]: TP.sk } : seat(r);
  const pg = await device(w, h, { mode, storage: st }); await pg.goto(`${base}/#/r/${r.code}`); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await waitBar(pg, kind); await settle(pg); return pg; };
const waitBar = (pg, kind) => pg.locator(".glmap-dock").waitFor({ timeout: 20000 }).catch(async (e) => { await shot(pg, `failed_${kind}`); console.log(`  no bar: ${kind}`, (await pg.evaluate(() => document.body.innerText)).replace(/\s+/g, " ").slice(0, 300)); throw e; });
const settle = async (pg) => { await pg.waitForFunction(() => !document.querySelector(".glmap-framing"), null, { timeout: 25000 }).catch(() => {}); await sleep(250); };
const toHole = async (pg, n) => { for (let i = 0; i < 20; i++) { const cur = Number(await pg.locator(".gm-hn b").innerText()); if (cur === n) return; await pg.locator(`.glmap-top button[aria-label="${cur < n ? "next" : "previous"} hole"]`).click(); await sleep(60); } };
const bar = (pg) => pg.evaluate(() => {
  const q = (s) => document.querySelector(s), R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, d = q(".glmap-dock"), map = R(q(".glmap")), D = R(d), out = [];
  const ctl = [...d.querySelectorAll(".gdk-row button, .gdk-row .gdk-num, .gdk-row .gdk-pn")], hit = (a, b) => a.l < b.r - .5 && b.l < a.r - .5 && a.t < b.b - .5 && b.t < a.b - .5, name = (e) => e.getAttribute("aria-label") || e.textContent;
  ctl.forEach((e, i) => { const r = R(e); if (e.matches("button") && (r.w < 43.9 || r.h < 43.9)) out.push(`${name(e)} is ${Math.round(r.w)}x${Math.round(r.h)}`); if (r.l < D.l - .5 || r.r > D.r + .5 || r.t < D.t - .5 || r.b > D.b + .5) out.push(`${name(e)} leaves the bar`);
    ctl.slice(i + 1).forEach((f) => { if (hit(r, R(f))) out.push(`${name(e)} over ${name(f)}`); }); [...d.querySelectorAll(".gdk-lbl")].forEach((l) => { const c = l.getBoundingClientRect(); if (c.width > 1 && hit(r, R(l))) out.push(`${name(e)} over the word ${l.textContent}`); }); });
  for (const s of [".glmap-top", ".glmap-panel", ".glmap-tot", ".glmap-attrib"]) { const e = q(s); if (e && hit(D, R(e))) out.push(`the bar covers ${s}`); }
  if (D.l < 0 || D.r > innerWidth + .5 || D.b > innerHeight + .5) out.push("the bar leaves the screen");
  return { bad: out, h: Math.round(D.h * 10) / 10, w: Math.round(D.w), map: Math.round(map.h), lines: new Set([...d.querySelectorAll(".gdk-score, .gdk-fir, .gdk-putts")].map((e) => Math.round(e.getBoundingClientRect().top))).size, order: [...d.querySelectorAll(".gdk-score, .gdk-fir, .gdk-putts")].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left).map((e) => e.className).join(","),
    text: [...d.querySelectorAll(":scope > *:not(.gdk-row)")].map((e) => e.textContent).join(" "), stats: !!q(".gdk-putts"), hpop: q(".gm-hpop")?.getAttribute("aria-label") || "" }; });
// what the eye sees of the number: dashed or solid, filled or not
const num = (pg) => pg.evaluate(() => { const e = document.querySelector(".gdk-num"), c = getComputedStyle(e, e.matches("button") ? "::before" : null), rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number), bg = rgb(c.backgroundColor); return { tag: e.tagName, label: e.getAttribute("aria-label"), txt: e.querySelector("b").textContent, dashed: c.borderTopStyle === "dashed" && parseFloat(c.borderTopWidth) >= 1, filled: (bg[3] ?? 1) === 1 && Math.min(...bg.slice(0, 3)) > 240, weight: Number(getComputedStyle(e.querySelector("b")).fontWeight) }; });
const lum = (c) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); }, contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const isGreen = ([r, g, b]) => g > r + 25 && g > b + 15, isRed = ([r, g, b]) => r > g + 60 && r > b + 60;
const SIZES = [[375, 667], [390, 844], [430, 932], [844, 390], [320, 568], [360, 740], [667, 375]];
const saved = async (kind, hole) => { if (CUPS[kind]) { const m = (await CUPS[kind].st()).matches[0]; return m.scores?.[CUPS[kind].slots[0]]?.[hole - 1] ?? null; } const s = await api(`/api/round/${kind === "tournament" ? T : ROUNDS[kind].code}`, SAM); return kind === "scramble" ? s.teamScores?.["1"]?.[hole] ?? null : s.scores?.[kind === "tournament" ? TP.pid : "p1"]?.[hole] ?? null; };
if (!ONLY || ONLY === "F") {
  const table = {};
  for (const kind of ["everyday", "outing", "league", "tournament", "scramble", "fourball", "foursomes"]) {
    const dark = kind === "outing" || kind === "fourball", pg = await openHole(kind, 390, 844, dark ? "apex" : "coastal"); table[kind] = {};
    if (DIST) { for (const [w, h] of SIZES) { await pg.setViewportSize({ width: w, height: h }); await sleep(450); const b = await bar(pg); table[kind][`${w}x${h}`] = `${b.h}/${b.map}`; if (kind === "everyday") await shot(pg, `before_${kind}_${w}x${h}`); } await stop(pg); continue; }
    await toHole(pg, 5);
    const team = kind === "scramble" || kind === "foursomes", b0 = await bar(pg);
    ok(b0.stats === !team, `${kind}: ${team ? "a team ball has strokes only" : "strokes, fairway and putts are all in the bar"}`);
    for (const [w, h] of SIZES) { await pg.setViewportSize({ width: w, height: h }); await sleep(450); const b = await bar(pg); table[kind][`${w}x${h}`] = `${b.h}/${b.map}`;
      const one = w >= 370; ok(b.bad.length === 0, `${kind} ${w}x${h}: 44px controls, no overlap (${b.bad.slice(0, 4).join("; ")})`);
      ok(b.lines === (one || team ? 1 : 2) && b.h <= (one || team ? 62 : 108), `${kind} ${w}x${h}: ${one || team ? "one line" : "two lines"} (${b.lines}, ${b.h}px)`); if (one && !team) ok(b.order === "gdk-score,gdk-fir,gdk-putts", `${kind} ${w}x${h}: strokes, fairway, putts (${b.order})`);
      ok(b.text === "" && await noHScroll(pg), `${kind} ${w}x${h}: no instructions under the controls (${b.text})`);
      if (["everyday", "fourball", "scramble"].includes(kind)) await shot(pg, `bar_${kind}_${w}x${h}`); }
    await pg.setViewportSize({ width: 390, height: 844 }); await sleep(350);
    if (!team) { const c = await pg.evaluate(() => { const e = document.querySelector(".gm-hpop"), s = getComputedStyle(e), n = (x) => x.match(/[\d.]+/g).map(Number); return { bg: n(s.backgroundColor), fg: n(s.color), label: e.getAttribute("aria-label"), dots: [...document.querySelectorAll(".gmt-pop")].map((x) => n(getComputedStyle(x).color)) }; });
      ok(isGreen(c.bg) && contrast(c.bg, c.fg) >= 7 && contrast(c.bg, [12, 20, 34]) >= 4.5 && c.dots.every(isGreen), `${kind}: the handicap stroke is green and clear on the map (${c.bg} / ${c.fg})`); ok(/^You get 1 stroke here$/.test(c.label), `${kind}: and is announced (${c.label})`); }
    // a suggestion is not a score: it looks different, says so, and nothing is saved by looking at holes
    const g = await num(pg); ok(g.tag === "BUTTON" && g.label === "record par 4" && g.txt === "4" && g.dashed && !g.filled && g.weight <= 500, `${kind}: the suggested par is a dashed outline (${JSON.stringify(g)})`);
    await toHole(pg, 6); await toHole(pg, 5); await sleep(300); ok(await saved(kind, 5) == null && await saved(kind, 6) == null, `${kind}: looking at a hole records nothing`);
    await pg.locator(".gdk-num").click(); ok(await until(async () => (await saved(kind, 5)) === 4), `${kind}: a tap records par`); const r1 = await num(pg); ok(r1.tag === "SPAN" && /^score 4/.test(r1.label) && !r1.dashed && r1.filled && r1.weight >= 700, `${kind}: a recorded score is a solid tile (${JSON.stringify(r1)})`);
    await pg.locator('.glmap-dock [aria-label="score up"]').click(); ok(await until(async () => (await saved(kind, 5)) === 5), `${kind}: + changes it`);
    if (!team) { await pg.locator('.glmap-dock [aria-label="putts plus"]').click(); await pg.locator('.glmap-dock [aria-label="putts plus"]').click(); await pg.locator('.glmap-dock [aria-label="fairway hit"]').click(); ok(await until(async () => (await pg.locator(".gdk-pn").innerText()) === "2" && await pg.locator('.glmap-dock [aria-label="fairway hit"]').getAttribute("aria-pressed") === "true"), `${kind}: putts and fairway from the same bar`);
      const y = async () => (await pg.locator(".gdk-row").boundingBox()).y, y0 = await y(); for (let i = 0; i < 12 && !(await pg.locator(".gdk-cap").count()); i++) { await pg.locator('.glmap-dock [aria-label="putts plus"]').click({ force: true }); await sleep(150); } ok(/putts/i.test(await pg.locator(".gdk-cap").innerText({ timeout: 2000 }).catch(() => "")) && Math.abs(await y() - y0) < 1, `${kind}: a refused change says why above the controls, which stay where they are`); }
    await sleep(6200); await shot(pg, `recorded_${kind}_390`); ok((await bar(pg)).bad.length === 0, `${kind}: still clear with everything recorded`);
    for (const [w, h] of [[375, 667], [320, 568], [844, 390]]) { await pg.setViewportSize({ width: w, height: h }); await sleep(400); const b = await bar(pg); ok(b.bad.length === 0 && b.lines === (w === 320 && !team ? 2 : 1), `${kind} ${w}x${h}, recorded: no overlap (${b.lines} ${b.bad.slice(0, 3).join("; ")})`); }
    await stop(pg);
  }
  console.log("  bar height / map height in px"); console.table(table);
}

// ======================================= G. the marks =======================================
const WANT = (s, p) => (s == null || p == null ? "none" : s - p <= -2 ? "2 circle green" : s - p === -1 ? "1 circle green" : s === p ? "none" : s - p === 1 ? "1 square red" : "2 square red");
// every score cell of the cards inside `root`: what is drawn, worked out from computed style and boxes, never from a class
const readMarks = (pg, root) => pg.evaluate((root) => {
  const n = (x) => x.match(/[\d.]+/g).map(Number), hue = ([r, g, b]) => (g > r + 25 && g > b + 15 ? "green" : r > g + 60 && r > b + 60 ? "red" : `rgb ${r},${g},${b}`);
  const sig = (e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(), w = parseFloat(s.borderTopWidth), field = e.matches("input"); if (s.boxShadow !== "none" || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0)) return "a shadow or outline is drawn too";
    const lines = s.borderTopStyle === "double" && w >= 4 ? 2 : s.borderTopStyle === "solid" && w >= 1 ? 1 : 0; if (!lines) return "none"; if (field && hue(n(s.borderTopColor)).startsWith("rgb")) return "none"; const rad = /%/.test(s.borderTopLeftRadius) ? parseFloat(s.borderTopLeftRadius) / 100 : parseFloat(s.borderTopLeftRadius) / Math.min(r.width, r.height);
    return `${lines} ${rad >= .49 && Math.abs(r.width - r.height) < 1.5 ? "circle" : rad < .35 ? "square" : "odd shape"} ${hue(n(s.borderTopColor))}`; };
  const cards = [...document.querySelectorAll(root + " .scard")].filter((c) => c.querySelector(".scard-parrow") && c.getBoundingClientRect().width), cells = [], bad = [], rows = new Set(); let key = null;
  for (const c of cards) { for (const t of c.querySelectorAll(".scard-nine:not(.scard-totals) table")) { const pars = [...t.querySelectorAll(".scard-parrow td:not(.scard-tot):not(.scard-pad)")].map((x) => Number(x.textContent) || null), box = t.closest(".scard-nine").getBoundingClientRect();
      for (const tr of t.querySelectorAll("tr.scard-prow")) { [...tr.querySelectorAll("td.scard-cell:not(.scard-tot)")].forEach((td, i) => { const e = td.querySelector("input, .scard-v"), v = Number(e.value ?? e.textContent) || null, r = e.getBoundingClientRect(), d = td.getBoundingClientRect(), s = sig(e); if (i === 0) rows.add(Math.round(d.height)); cells.push({ v, par: pars[i], s, me: tr.classList.contains("me") });
          if (s !== "none") { if (r.left < d.left - .3 || r.right > d.right + .3 || r.top < d.top - .3 || r.bottom > d.bottom + .3 || r.right > box.right || r.bottom > box.bottom) bad.push(`${v}: ${Math.round(r.width)}x${Math.round(r.height)} leaves its cell ${Math.round(d.width)}x${Math.round(d.height)}`);
            if (r.width < 18) bad.push(`${v}: only ${r.width}px`); if (!e.matches("input")) { const g = document.createRange(); g.selectNodeContents(e); const x = g.getBoundingClientRect(), bw = parseFloat(getComputedStyle(e).borderTopWidth); if (x.width > r.width - 2 * bw + 1.6) bad.push(`${v}: digits ${x.width.toFixed(1)} in ${(r.width - 2 * bw).toFixed(1)}`); } } }); } }
    const k = c.querySelector(".scard-legend"); if (k) key = Object.fromEntries([...k.querySelectorAll(".scl")].filter((x) => x.querySelector(".sc-mark")).map((x) => [x.textContent.trim(), sig(x.querySelector(".sc-mark"))])); }
  return { cards: cards.length, cells, bad, rows: [...rows], key }; }, root);
const KEY = { "Eagle+": "2 circle green", Birdie: "1 circle green", Bogey: "1 square red", "Double+": "2 square red" };
const five = async (pg, tag, root = "body", { all = true } = {}) => { await pg.locator(root + " .scard").first().waitFor({ timeout: 15000 }); await until(async () => (await readMarks(pg, root)).cells.some((c) => c.v)); const m = await readMarks(pg, root), wrong = m.cells.filter((c) => c.s !== WANT(c.v, c.par)).map((c) => `${c.v} on a par ${c.par}: ${c.s}`);
  ok(wrong.length === 0 && m.cells.some((c) => c.v), `${tag}: every score carries the mark of its result (${wrong.slice(0, 4).join("; ")})`); const seen = new Set(m.cells.map((c) => (c.v == null || c.par == null ? "-" : Math.max(-2, Math.min(2, c.v - c.par))))); if (all) ok([-2, -1, 0, 1, 2].every((x) => seen.has(x)), `${tag}: all five results are on this card (${[...seen]})`);
  ok(JSON.stringify(m.key) === JSON.stringify(KEY), `${tag}: the key shows the same marks (${JSON.stringify(m.key)})`); ok(m.bad.length === 0, `${tag}: no mark is cut or leaves its cell (${m.bad.slice(0, 4).join("; ")})`); ok(m.rows.length === 1, `${tag}: a mark never changes the row height (${m.rows})`); return m; };
// the doubles, in the pixels a golfer sees: walking in from the left edge crosses two lines with the card between them
const lines = async (pg, sel, hue) => { const e = pg.locator(sel).first(); await e.scrollIntoViewIfNeeded(); const b = await e.boundingBox(), k = await pg.evaluate(() => devicePixelRatio), p = PNG.sync.read(await pg.screenshot({ clip: { x: b.x, y: b.y + b.height / 2 - .5, width: 7, height: 1 }, scale: "device" })); let n = 0, on = false;
  for (let x = 0; x < p.width; x++) { const o = x * 4, c = [p.data[o], p.data[o + 1], p.data[o + 2]], is = hue === "green" ? c[1] > c[0] + 40 && c[1] > c[2] + 8 : c[0] > c[1] + 60; if (is && !on) n++; on = is; } return { n, k }; };
const doubles = async (pg, tag, root = "") => { for (const [cls, hue, name] of [["sc-eagle", "green", "eagle"], ["sc-dbl", "red", "double bogey"]]) for (const row of [".scard-prow.me", ".scard-prow:not(.me)"]) { const s = `${root} ${row} .scard-v.${cls}`; if (!(await pg.locator(s).count())) continue; const r = await lines(pg, s, hue); ok(r.n === 2, `${tag}: ${name} is visibly double${row.includes(":not") ? "" : " on your own row"} (${r.n} lines)`); } };
if ((!ONLY || ONLY === "G") && !DIST) {
  const T0 = Date.parse("2026-11-14T16:00:00Z"), by = (a) => Object.fromEntries(a.map((v, i) => [i + 1, v])), rec = (code, x) => ({ code, me: "p1", savedAt: T0, playedAt: T0, endedAt: T0, name: "Compass Golf Club", courseName: "Compass Golf Club", course, players: [{ id: "p1", name: "Sam Miller", hcp: 10 }, { id: "p2", name: "Alex Reed", hcp: 22 }], scores: { p1: by(MINE), p2: by(OTHER) }, formats: { net: true }, handicapMode: "full", acct: SAM.id, ...x });
  const played = [rec("P14HA", {}), rec("P14SIM", { name: "Cedar Mesa", courseName: "Cedar Mesa", course: [], players: [{ id: "p1", name: "Sam Miller" }], scores: {}, imported: true, handicapExcluded: true, eventId: "-", source: "casual", sim: { v: 1, holes: 18, course, scores: by(MINE), stats: {} }, savedAt: T0 + 1, playedAt: T0 + 864e5, endedAt: T0 + 864e5 })];
  for (const r of played) ok((await api("/api/account/round", SAM, r, "PUT")).ok, `setup: ${r.name} in History`);
  for (const mode of ["coastal", "apex"]) for (const [w, h] of [[390, 844], [320, 640], [430, 932]]) { const tag = `live round ${w} ${mode}`, pg = await device(w, h, { mode, storage: seat(ROUNDS.card) }); await pg.goto(`${base}/#/r/${ROUNDS.card.code}`); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click();
    await five(pg, tag); await doubles(pg, tag); ok(await noHScroll(pg), `${tag}: fits`); await pg.locator(".scard").first().scrollIntoViewIfNeeded(); await shot(pg, `marks_live_${w}_${mode}`, { fullPage: true }); await stop(pg); }
  { const pg = await device(390, 844, { storage: seat(ROUNDS.team) }); await pg.goto(`${base}/#/r/${ROUNDS.team.code}`); await pg.locator("nav.tabs button", { hasText: "Hole" }).click(); await pg.locator(".oc-nav button", { hasText: "Scorecard" }).click(); await five(pg, "team ball 390"); await doubles(pg, "team ball 390"); await stop(pg); }
  for (const [name, mode] of [["Compass Golf Club", "apex"], ["Cedar Mesa", "coastal"]]) { const tag = name === "Cedar Mesa" ? "simulator round 375" : "History 375 dark", pg = await device(375, 667, { mode }); await pg.goto(`${base}/#/history`); const c = pg.locator(".hist-card", { hasText: name }).first(); await c.waitFor(); await c.click(); await five(pg, tag); await doubles(pg, tag); await shot(pg, `marks_${name === "Cedar Mesa" ? "sim" : "history"}_375`, { fullPage: true }); await stop(pg); }
  { // a past round typed in: the field itself carries the mark, and an empty one carries none
    await app.seed({ name: "Pine Hollow Golf Course", where: "Testville, WI", lat: LAT, lng: LNG, holes: course, tees: [{ name: "White", total: 6800, holes: course }], defaultTee: "White" });
    await round({ name: "Seed", courseName: "Pine Hollow Golf Course", courseWhere: "Testville, WI", customCard: undefined, tees: [{ name: "White", total: 6800, holes: course }], defaultTee: "White", creatorAccount: SAM.id });
    ok(await until(async () => ((await api("/api/courses/search?q=pine", SAM)).courses || []).some((c) => /Pine Hollow/.test(c.name))), "setup: a course to pick");
    for (const [w, mode] of [[390, "coastal"], [320, "apex"]]) { const tag = `score fields ${w} ${mode}`, pg = await device(w, 844, { mode }); await pg.goto(`${base}/#/import`); await pg.getByText("Enter it by hand").first().click(); await pg.locator(".imp-course").first().click(); await pg.locator(".cp-sheet .ag-search input").fill("Pine Hollow"); await pg.locator(".ag-row", { hasText: "Pine Hollow" }).first().click(); await pg.locator(".cp-foot .ag-done").click();
      const f = pg.locator('.scard[data-editable="1"] .scard-cell input'); await pg.locator(".scard-parrow").first().waitFor(); const h0 = (await readMarks(pg, "body")).rows; for (let i = 0; i < 16; i++) await f.nth(i).fill(String(MINE[i])); await pg.locator("h1, h2, .imp-title").first().click({ force: true }).catch(() => {}); await pg.evaluate(() => document.activeElement.blur());
      const m = await five(pg, tag); ok(m.cells.filter((c) => c.v == null).length === 2 && JSON.stringify(m.rows) === JSON.stringify(h0), `${tag}: the two empty fields have none, and the rows kept their height (${h0} -> ${m.rows})`);
      const small = await f.evaluateAll((x) => x.filter((e) => { const r = e.getBoundingClientRect(); return r.width < 43.9 || r.height < 43.9; }).length); ok(small === 0, `${tag}: every field is still a 44px target`); await shot(pg, `marks_fields_${w}`, { fullPage: true }); await stop(pg); } }
  { // a friend's round
    await api("/api/friends/request", ALEX, { username: "sam_marks" }); await api("/api/friends/respond", SAM, { id: ALEX.id, accept: true }); await api("/api/friends/privacy", SAM, { rounds: true, cards: true }, "PUT");
    for (const w of [390, 320]) { const tag = `a friend's round ${w}`, pg = await device(w, 844, { acc: ALEX }); await pg.goto(`${base}/#/friends`); await pg.locator('[data-testid="friends"] button', { hasText: "Sam Miller" }).first().click(); await pg.locator('[data-testid="fr-view"] button', { hasText: "Compass Golf Club" }).first().click(); await five(pg, tag, '[data-testid="fr-view"]'); await doubles(pg, tag, '[data-testid="fr-view"]'); await shot(pg, `marks_friend_${w}`); await stop(pg); } }
  { // a tournament: the golfer's card on the board, and a whole group's card
    await send(`/api/round/${T}/connect`, [{ type: "identify", pid: TP.pid, sk: TP.sk, rid: 1 }, ...scores(TP.pid, MINE)]); const pg = await device(390, 844, { mode: "apex" }); await pg.goto(`${base}/#/t/${T}`); await pg.getByRole("tab", { name: /Leaderboard/ }).click(); await pg.locator("button.tn-lb-row", { hasText: "Sam Miller" }).click(); await five(pg, "tournament board card 390 dark", ".tn-lb-card"); await doubles(pg, "tournament board card 390 dark", ".tn-lb-card"); await shot(pg, "marks_tournament_390", { fullPage: true });
    await pg.getByRole("tab", { name: /Groups|Pairings|Tee/ }).first().click(); await pg.locator(".eg-tog").first().waitFor(); while (await pg.locator('.eg-tog[aria-expanded="false"]').count()) await pg.locator('.eg-tog[aria-expanded="false"]').first().click(); await pg.locator(".tn-grp-open").first().click(); await five(pg, "tournament group card 390 dark", ".tn-grp-card"); await stop(pg); }
  { // a league week
    const lg = await api("/api/league/create", SAM, { name: "Tuesday Night", creatorName: "Sam Miller", tz: Intl.DateTimeFormat().resolvedOptions().timeZone }), H = { "x-league-admin": lg.adminSecret || "", "x-league-client": "2" }, adm = (op, b) => api(`/api/league/${lg.code}/admin`, SAM, { op, ...b }, "POST", H);
    const sid = (await adm("season.save", { season: { name: "Season", start: day(-20), end: day(60), format: "net", points: [10, 8], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons?.[0]?.id;
    const ev = (await adm("event.save", { event: { seasonId: sid, date: day(0), holes: 18, name: "Week 1", course: { ...TC, id: null } } })).events?.[0], added = await adm("member.save", { member: { name: "Sam Miller", hcp: 10 } }), st = await api(`/api/league/${lg.code}/state`, SAM, null, "GET", H), mid = (st.members || [])[0]?.id;
    const sub = await api(`/api/league/${lg.code}/submit`, SAM, { reason: "Committee ruling (test)", roundCode: ROUNDS.card.code, eventId: ev?.id, ifRev: ev?.rev, localDate: day(0), override: ["date", "course", "assist", "assisted"], assign: { p1: "m:" + mid } }, "POST", H); ok(added.ok && mid && sub.ok, `setup: a card in the league (${mid} ${sub.error || ""} ${sub.message || ""})`);
    const pg = await device(390, 844, { storage: { "gs:leagues": JSON.stringify([{ code: lg.code, name: "Tuesday Night", adminSecret: lg.adminSecret, owner: true }]) } }); await pg.goto(`${base}/#/leagues/${lg.code}`); await pg.getByRole("tab", { name: "Schedule" }).click(); await pg.getByText("Week 1").first().click();
    const c = pg.getByRole("button", { name: /^Confirm .*card$/ }); await pg.locator(".lgx-board, .lgx-pendrow").first().waitFor().catch(async (e) => { await shot(pg, "failed_league"); throw e; }); if (await c.count()) await c.first().click(); await pg.locator(".lgx-tr.wk:not(.lgx-th)").first().click(); await five(pg, "league card 390", ".lgx-card-wrap"); await doubles(pg, "league card 390", ".lgx-card-wrap"); await shot(pg, "marks_league_390", { fullPage: true }); await stop(pg); }
  { // a Ryder Cup match, played in the app and read from its Scorecard tab
    await CARDCUP.W(CARDCUP.slots.flatMap((slot, k) => (k % 2 ? OTHER : MINE).map((value, hole) => ({ type: "score", matchId: CARDCUP.mt, slot, hole, value })))); const pg = await device(375, 667, { mode: "apex" }); await pg.goto(`${base}/#/cup/${CARDCUP.code}?match=${CARDCUP.mt}`); const done = pg.getByRole("button", { name: "Match scorecard" }), tab = pg.locator(".oc-nav button", { hasText: "Scorecard" }); await done.or(tab).first().waitFor({ timeout: 20000 }); await sleep(800); if (await done.count()) await done.click(); else await tab.click();
    await five(pg, "Ryder Cup match 375 dark"); await doubles(pg, "Ryder Cup match 375 dark"); await shot(pg, "marks_cup_375", { fullPage: true }); await stop(pg); }
}
ok(errs.length === 0, `no page errors (${errs.slice(0, 2).join(" | ")})`);
await browser.close(); await app.stop();
console.log(`P14 score bar and scorecard marks (app): ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
