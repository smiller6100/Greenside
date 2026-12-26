// P13 (Workstreams A, B) — what happens to things made BEFORE a correction.
//   A. a round played on a wrong scorecard: once an administrator corrects the course, the golfer who started the round is
//      told what differs and can put the corrected card on their own round with one request. Never by itself; the strokes
//      are untouched; the card as played is kept and can be restored; nobody else can do it; the card comes from the
//      catalog, never from the request; competition rounds are not touched; an unproven record offers nothing
//   B. maps drawn while the live editor could shift a point: the holes changed then are listed once for a person to look
//      at. No map is changed. A hole leaves the list when it is edited again or marked as looked at, and stays off it
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
console.log("P13 corrected scorecards and earlier edits");
const DO = (c) => ({ className: c, useSQLite: true });
// the editor's fault window is a fixed pair of dates; the test moves it so that "now" is inside it, then after it
const wrap = `import * as W from "./app.mjs"; export * from "./app.mjs"; const h = W.default; export default { async fetch(r, e, c) { return h.fetch(r, e, c); } };
export class CourseCatalog extends W.CourseCatalog { async fetch(r) { const u = new URL(r.url); if (u.pathname === "/__window") { W.CourseCatalog.EDITOR_FAULT = JSON.parse(u.searchParams.get("w")); return Response.json({ ok: true }); } return super.fetch(r); } }`;
const mf = new Miniflare({ modules: [{ type: "ESModule", path: "entry.mjs", contents: wrap }, { type: "ESModule", path: "app.mjs", contents: readFileSync("worker_bundle.mjs", "utf8") }], compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 1; const base = "http://localhost";
const call = async (p, body, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(ip++ % 250) + 1}`, ...h }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
const adm = (p, body) => call(p, body, { "x-admin-key": "K" }); const as = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const acct = async (n) => { const d = await call("/api/account/create", { name: n }); return { id: d.accountId, secret: d.secret }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (p, body) => (await CAT.fetch("https://do/" + p, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const REC = JSON.parse(readFileSync("worker/fixtures/par9/catalog/c_d33c5b93.json", "utf8"));
const WRONG = { 8: 3, 9: 5, 16: 5 }, bad = (hs) => hs.map((h) => ({ ...h, par: WRONG[h.num] ?? h.par })); const { id: _i, version: _v, provenance: _p, ...rest } = REC;
const mk = async (name) => { const u = await cat("upsert", { ...rest, name, holes: bad(REC.holes), tees: REC.tees.map((t) => ({ ...t, holes: bad(t.holes) })), coordSrc: null }); return { id: u.id, name, raw: await cat(`getraw?id=${u.id}`) }; };
const card = (raw, tee) => raw.tees.find((t) => t.name === tee).holes.map((h) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards }));
const ALL = REC.tees.map((t) => t.name);
const A = await acct("Ann"), B = await acct("Bo");
const round = (c, extra = {}) => call("/api/round", { name: "Sat", courseName: c.name, courseId: c.id, course: card(c.raw, "White"), tees: c.raw.tees.filter((t) => ["White", "Blue"].includes(t.name)).map((t) => ({ name: t.name, total: 6000, holes: card(c.raw, t.name) })), teeName: "White", defaultTee: "White", customCard: { reason: "played from this card" }, players: [{ id: "p1", name: "Ann", hcp: 9 }, { id: "p2", name: "Bo", hcp: 18 }], ...extra }, as(A));

console.log("A. a round played before the correction");
{ const C = await mk("Corrected Hills"); const R = await round(C); const url = `/api/round/${R.code}/card-correction`; const st = async () => call(`/api/round/${R.code}`);
  await call(url, { player: "p2", tee: "Blue" }, as(A)); const s0 = await st();
  ok(!!R.code && s0.course.find((h) => h.num === 9).par === 5, "A: (setup) the round was played on the wrong card: hole 9 par 5");
  ok((await call(url, null, as(A))).newer === null, "A: an unproven course record that says the same offers nothing");
  const fix = await adm("/api/admin/courses/correct", { id: C.id, baseVersion: C.raw.version, holes: [{ num: 8, par: 4, tees: ALL }, { num: 9, par: 3, tees: ALL }, { num: 16, par: 3, tees: ALL }, { num: 1, yards: [{ tee: "White", yards: 380 }] }] });
  const s1 = await st(); ok(fix.ok && JSON.stringify(s1.course) === JSON.stringify(s0.course), "A: the correction changes the course and not the round");
  const v = await call(url, null, as(A)); const pars = (v.newer?.changes || []).filter((c) => c.field === "par").map((c) => [c.hole, c.from, c.to]);
  ok(JSON.stringify(pars) === "[[8,3,4],[9,5,3],[16,5,3]]" && v.newer.changes.some((c) => c.hole === 1 && c.field === "yards" && c.to === 380) && v.newer.changes.length === 4 && v.newer.tee === "White", `A: the golfer who started it is told exactly what differs (${JSON.stringify(pars)})`);
  ok((await call(url, null, as(B))).s === 403 && (await call(url, { refresh: true }, as(B))).s === 403 && (await call(url, { refresh: true })).s === 403 && JSON.stringify((await st()).course) === JSON.stringify(s0.course), "A: nobody else sees or applies it");
  const forged = await call(url, { refresh: true, card: { courseName: "Forged", course: s0.course.map((h) => ({ ...h, par: 6 })), teeName: "White", courseId: C.id } }, as(A)); const s2 = await st();
  ok(forged.ok && forged.kind === "refresh" && [[8, 4], [9, 3], [16, 3]].every(([n, p]) => s2.course.find((h) => h.num === n).par === p) && s2.course[0].yards === 380 && !s2.course.some((h) => h.par === 6) && s2.courseName === C.name, "A: one request puts the corrected card on the round; the card comes from the catalog, whatever the request says");
  ok(JSON.stringify(s2.scores) === JSON.stringify(s0.scores) && s2.teeName === "White" && s2.playerCards?.p2?.tee === "Blue" && s2.playerCards.p2.holes.find((h) => h.num === 9).par === 3, "A: scores and tees stay; the golfer on the Blue tee stays on it, corrected too");
  const v2 = await call(url, null, as(A)); ok(v2.newer === null && v2.corrected === true && v2.asPlayed.par === s0.course.reduce((s, h) => s + h.par, 0) && (v2.audit || []).at(-1)?.kind === "refresh", "A: nothing is offered twice; the card as played is kept and the change is on record");
  const back = await call(url, { revert: true }, as(A)); ok(back.ok && JSON.stringify((await st()).course) === JSON.stringify(s0.course), "A: and the golfer can put the card as played back");
  const O = await round(C, { outing: true, roundType: "outing", groupCount: 4, formats: ["net"] }); const p = await call(`/api/round/${O.code}/card-correction`, { refresh: true, token: O.adminToken }, as(A));
  ok(!!O.code && p.s === 409 && p.error === "protected", `A: a competition round is not changed this way (${p.s} ${p.error})`); }

console.log("C. verified means somebody compared it");
{ const C = await mk("Verified Hills"); const raw = () => cat(`getraw?id=${C.id}`), fix = async (b) => adm("/api/admin/courses/correct", { id: C.id, baseVersion: (await raw()).version, ...b }), par = (n, p) => ({ num: n, par: p, tees: ALL }), pars = Object.fromEntries(REC.holes.map((h) => [h.num, h.par])), good = [8, 9, 16].map((n) => par(n, pars[n]));
  const full = { holes: REC.holes, tees: REC.tees, defaultTee: REC.defaultTee };
  const no = await fix({ verify: true, replace: full }), junk = await fix({ verify: true, checked: "yes", holes: good }), chg = await fix({ verify: true, checked: "changes", holes: good }); ok([no, junk, chg].every((r) => r.s === 400 && r.error === "check-required") && !(await raw()).verified && (await raw()).version === C.raw.version, `C: a replacement or a correction cannot call itself verified; an unverified card needs the whole card compared (${no.error}, ${junk.error}, ${chg.error})`);
  const v = await fix({ verify: true, checked: "card", holes: good }); let r = await raw(); ok(v.ok && r.verified && r.checked.checked === "card" && r.checked.at > 0 && r.checked.by && r.checked.open.length === 0, "C: with the card compared it is verified, and the record says by whom and when");
  const y = (n, d = 1) => ({ num: n, yards: [{ tee: "White", yards: REC.tees.find((t) => t.name === "White").holes.find((h) => h.num === n).yards + d }] });
  for (const n of [1, 2, 3]) await fix({ holes: [y(n)] }); r = await raw(); ok(r.verified && r.checked.open.join() === "#1,#2,#3" && r.checked.checked === "card", `C: three corrected holes are listed; the other fifteen stay confirmed (${r.checked.open})`);
  const pub = await call(`/api/courses/${C.id}`); ok(pub.verified === true && !("vinfo" in pub) && !("checked" in pub), "C: golfers see the course as before, without who checked it");
  const four = await fix({ holes: [y(4)] }); r = await raw(); ok(four.ok && four.wasVerified && !four.verified && !r.verified && r.checked === null, "C: a fourth, one small save at a time, ends the verification: steps cannot add up to an unchecked card");
  await fix({ verify: true, checked: "card", holes: [] }); await fix({ holes: [y(5)] }); const c1 = await fix({ verify: true, checked: "changes", holes: [y(6)] }); r = await raw(); ok(c1.ok && r.verified && r.checked.open.length === 0, "C: confirming the corrected holes clears the list");
  const bulk = await fix({ holes: [1, 2, 3, 4, 5].map((n) => y(n, 9)) }); ok(bulk.ok && !bulk.verified, "C: a bulk edit is saved and is no longer called verified");
  await fix({ verify: true, checked: "card", holes: [] }); const un = await fix({ unit: "Metres" }); ok(un.ok && !un.verified && !(await raw()).verified, "C: changing the card's unit ends it too: every distance means something else"); await fix({ unit: "Yards" });
  await fix({ verify: true, checked: "card", holes: [] }); const rep = await fix({ replace: { ...full, holes: full.holes.map((h) => ({ ...h, par: h.num === 1 ? (h.par === 4 ? 5 : 4) : h.par })), tees: full.tees.map((t) => ({ ...t, holes: t.holes.map((h) => ({ ...h, par: h.num === 1 ? (h.par === 4 ? 5 : 4) : h.par })) })) } }); ok(rep.ok && !rep.verified, "C: so does another card put in its place"); const back = await fix({ revertTo: rep.version - 1 }); ok(back.ok && !(await raw()).verified, "C: and going back to an earlier card is not a comparison either");
  await fix({ verify: true, checked: "card", holes: [] }); const sw = async (b) => adm("/api/admin/courses/verify", { id: C.id, ...b }); await sw({ verified: false }); r = await raw(); ok(!r.verified && r.checked === null && r.corrections.at(-1).mode === "unverify", "C: removing the mark is one tap and is on record"); ok((await sw({ verified: true, baseVersion: r.version })).error === "check-required" && (await sw({ verified: true, checked: "card" })).ok !== true, "C: the older switch puts it back only through the same check"); ok((await sw({ verified: true, checked: "card", baseVersion: r.version })).ok && (await raw()).checked.checked === "card", "C: (which it accepts)"); }

console.log("B. maps drawn while the editor could shift a point");
{ const C = await mk("Edited Hills"); const win = (w) => CAT.fetch(`https://do/__window?w=${encodeURIComponent(JSON.stringify(w))}`); const at = [REC.lat, REC.lng];
  const hole = (n, d = 0) => ({ ref: n, par: 4, tee: [at[0] + n * 0.0004, at[1]], greenC: [at[0] + n * 0.0004 + 0.003 + d, at[1] + 0.0002], line: [[at[0] + n * 0.0004, at[1]], [at[0] + n * 0.0004 + 0.003 + d, at[1] + 0.0002]] });
  const now = Date.now(); await win([now + 36e5, now + 72e5]);
  await cat("savemap", { coordkey: `cid:${C.id}`, name: "osm", provenance: "admin", admin: true, by: "admin-key:t", force: true, map: { available: true, holes: Array.from({ length: 18 }, (_, i) => hole(i + 1)), counts: { holes: 18 } } });
  const list = async () => ((await adm("/api/admin/courses/mapcenter?status=active")).courses || []).flatMap((c) => c.layouts.flatMap((l) => l.holes.flatMap((h) => h.tasks))).filter((t) => t.code === "edit-check" && t.cid === C.id);
  const view = async () => adm(`/api/admin/courses/mapview?id=${C.id}`); const check = () => adm("/api/admin/courses/mapcenter/audit", { cursor: `c:${C.id.slice(0, -1)}`, limit: 5 });
  const edit = async (n, d) => { const v = await view(); return adm("/api/admin/courses/mapedit", { id: C.id, baseVersion: v.saved.version, edits: [{ ref: n, greenC: hole(n, d).greenC }], confirm: true, geoOverride: true }); };
  const e1 = await edit(2, 0.0002); ok(e1.ok && !(await list()).length, `B: an edit made outside the fault is not listed (${e1.error || "saved"})`);
  await win([Date.now() - 1, now + 72e5]); const e2 = await edit(5, 0.0002), e3 = await edit(7, 0.0002); const map0 = JSON.stringify((await view()).saved.map.holes);
  await win([now, Date.now() + 1]); await new Promise((r) => setTimeout(r, 5)); await win([now, Date.now()]); // the fault is over (the release that fixed it)
  await check(); const l1 = await list();
  ok(e2.ok && e3.ok && l1.some((t) => t.hole === 5) && l1.some((t) => t.hole === 7) && l1.every((t) => t.severity === "review" && /compare it with the satellite picture/.test(t.detail)) && !l1.some((t) => t.hole === 9), `B: the holes changed during the fault are listed, and only those (${l1.map((t) => t.hole)})`);
  ok(JSON.stringify((await view()).saved.map.holes) === map0, "B: no map is changed by the check");
  const e4 = await edit(5, 0.00025); await check(); const l2 = await list(); ok(e4.ok && !l2.some((t) => t.hole === 5) && l2.some((t) => t.hole === 7), `B: a hole that is edited again leaves the list (${l2.map((t) => t.hole)})`);
  const t7 = l2.find((t) => t.hole === 7); const done = t7 ? await adm("/api/admin/courses/mapcenter/task", { id: t7.id, action: "resolve" }) : {}; await check(); await check();
  ok(done.ok && !(await list()).some((t) => t.hole === 7), "B: a hole somebody looked at leaves the list with one tap and does not come back"); }
await mf.dispose(); console.log(`P13 corrected scorecards and earlier edits: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
