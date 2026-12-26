// Package 13 (Workstreams A, B, F) — the owner's REAL course records through the real worker, with the real
// OpenStreetMap data of each place, exactly as a golfer's phone asks. Why it exists: every earlier map suite stored its
// scorecards as "official" (provider / admin). The production records carry no provenance at all, and for those the
// worker served no distances and saved nothing: 16 of these 17 courses had no hole map although the map was right.
//   A. all 17 real records, cold: which are shown, which are not and why; what is shown is saved for the next golfer
//   B. warm: the next golfer gets the saved map without a provider request
//   C. a wrong par on the golfer's card (a Ryder Cup's old course copy) never costs the map; the par stays as printed
//   D. an administrator's edit, with nothing typed: reaches the next golfer, is not overwritten by any automatic build,
//      is described in the history by itself; the workspace publish and restore the same way
//   E. the protection that must not be lost: another course's scorecard on this ground still shows no distances
//   F. one course is listed once
import mfpkg from "../node_modules/miniflare/dist/src/index.js";
import { readFileSync, readdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const { Miniflare } = mfpkg; const J = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL: " + m); } };
const OSM = JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/p13/real_osm.json.gz", import.meta.url))).toString());
const elementsOf = (id) => (OSM[id] || []).map(({ g, ...e }) => (g ? { ...e, geometry: g.map(([lat, lon]) => ({ lat, lon })) } : e));
let CUR = [], asked = 0; const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: "worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) { asked++; return new Response(JSON.stringify({ elements: CUR }), { headers: { "content-type": "application/json" } }); } return new Response("unavailable", { status: 503 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 1;
const call = async (p, body, admin) => { const r = await mf.dispatchFetch("http://127.0.0.1:8787" + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(ip++ % 250) + 1}`, ...(admin ? { "x-admin-key": "K" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const adm = (p, body) => call(p, body, true);
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (p, body) => (await CAT.fetch("https://do/" + p, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const DIR = new URL("./fixtures/par9/catalog/", import.meta.url);
const RECS = readdirSync(DIR).map((f) => ({ file: f.replace(".json", ""), ...JSON.parse(readFileSync(new URL(f, DIR), "utf8")) }));
const golfer = (r, card) => call("/api/holemap", { lat: r.lat, lng: r.lng, holes: 18, course: r.name, courseId: r.cid, hv: 1, card: (card || (r.tees?.[Math.min(2, (r.tees?.length || 1) - 1)]?.holes || r.holes)).map((h) => ({ num: h.num, par: h.par, yards: h.yards })) }).then((x) => x.j);
const saved = (r) => cat(`getmap?key=${encodeURIComponent("cid:" + r.cid)}&adopt=0`);
const shown = (m) => !!m.available && m.guidance !== "withheld" && m.holes.filter((h) => Array.isArray(h.greenC) && !(m.holdHoles || []).includes(Number(h.ref))).length >= 15;

console.log("A. the 17 real records, as they are stored (no provenance), cold");
// What is honestly not mapped (looked at one by one on 2026-12-26): nothing drawn in OpenStreetMap (Blue Mound,
// Broadmoor), a stored location that is not the course (Sand Valley, Ironwood), another club's holes (Pewaukee).
const NOT = { "Pewaukee Golf Club": "withheld", "Sand Valley": "none", "Blue Mound": "none", "Ironwood": "withheld", "Broadmoor": "none" };
const R = {};
for (const r of RECS) {
  CUR = elementsOf(r.file); const { file, id, ...rest } = r; const u = await cat("upsert", { ...rest, coordSrc: null }); r.cid = u.id; R[r.file] = r;
  const raw = await cat(`getraw?id=${r.cid}`); const m = await golfer(r); const s = await saved(r); r.m = m;
  const not = Object.entries(NOT).find(([k]) => r.name.startsWith(k));
  if (not) ok(not[1] === "none" ? m.available === false : m.available && m.guidance === "withheld" && !s.found, `A: ${r.name}: no distances (${m.available ? m.guidanceWhy : m.reason})`);
  else ok(raw.authoritative === false && shown(m) && s.found && s.verified !== true && m.trusted !== true, `A: ${r.name}: the map is shown and saved, and not called verified (${m.available ? m.guidance || "shown" : m.reason}, saved ${!!s.found})`);
}
ok(RECS.length === 17 && RECS.filter((r) => shown(r.m)).length === 12, `A: 12 of the 17 real courses have a hole map (${RECS.filter((r) => shown(r.m)).length}); before Package 13 it was 1`);
const WL = RECS.find((r) => /^Western Lakes/.test(r.name)), MH = RECS.find((r) => /Merrill Hills/.test(r.name));

console.log("B. the next golfer");
{ CUR = []; const n = asked; const m = await golfer(WL); ok(shown(m) && asked === n && m.holes.length === 18, `B: the saved map is served with no provider request (${asked - n})`); }

console.log("C. a wrong par never costs the map");
{ // the pars the owner saw at Merrill Hills came from a Ryder Cup's own copy of the course made before the card was fixed
  const wrong = (MH.tees?.[0]?.holes || MH.holes).map((h) => ({ ...h, par: { 8: 3, 9: 5, 16: 5 }[h.num] ?? h.par }));
  const m = await golfer(MH, wrong); ok(shown(m) && !(m.holdHoles || []).some((h) => [8, 9, 16].includes(h)), `C: holes 8, 9 and 16 keep their distances with the wrong pars on the card (${m.guidance || "shown"}, held ${JSON.stringify(m.holdHoles || [])})`);
  const raw = await cat(`getraw?id=${MH.cid}`); ok([8, 9, 16].every((n) => raw.holes.find((h) => h.num === n).par === MH.holes.find((h) => h.num === n).par), "C: and the catalog's scorecard is not changed by anybody's round");
  // the same three wrong pars in the CATALOG record itself: the scorecard is what needs attention, not the map
  const bad = (hs) => hs.map((h) => ({ ...h, par: { 8: 3, 9: 5, 16: 5 }[h.num] ?? h.par })); CUR = elementsOf(MH.file);
  const X = { ...MH, name: "Merrill Hills Wrong Pars", holes: bad(MH.holes), tees: MH.tees.map((t) => ({ ...t, holes: bad(t.holes) })), lat: MH.lat + 0.0004 }; const { cid: _c, m: _m, file: _f, id: _i, ...rx } = X;
  X.cid = (await cat("upsert", { ...rx, coordSrc: null })).id; const mx = await golfer(X); const v = (await adm(`/api/admin/courses/mapview?id=${X.cid}`)).j;
  ok(shown(mx), `C: with those pars in the record the map is still shown (${mx.guidance || "shown"})`);
  ok([8, 9, 16].every((n) => v.issues.some((i) => i.code === "card-par-doubt" && i.hole === n)), `C: the administrator is told which scorecard rows contradict themselves (${v.issues.filter((i) => i.code === "card-par-doubt").map((i) => `${i.hole}: ${i.detail}`).join("; ")})`);
  ok((await cat(`getraw?id=${X.cid}`)).holes.find((h) => h.num === 9).par === 5, "C: nobody's par is rewritten by a guess"); }

console.log("D. an administrator's edit");
{ CUR = elementsOf(WL.file); const v = (await adm(`/api/admin/courses/mapview?id=${WL.cid}`)).j; const h5 = v.saved.map.holes.find((h) => h.ref === 5); const g = [h5.greenC[0] + 0.0002, h5.greenC[1] + 0.0001];
  const near = (a, b) => Math.abs(a[0] - b[0]) < 2e-6 && Math.abs(a[1] - b[1]) < 2e-6; const green5 = (m) => m.holes.find((h) => h.ref === 5).greenC;
  const e = (await adm("/api/admin/courses/mapedit", { id: WL.cid, baseVersion: v.saved.version, edits: [{ ref: 5, greenC: g }] })).j; ok(e.ok && e.version === v.saved.version + 1, `D: the edit is saved with nothing typed (${e.error || "saved"})`);
  let m = await golfer(WL); ok(shown(m) && near(green5(m), g), "D: the very next golfer gets the edited green");
  for (let i = 0; i < 3; i++) m = await golfer({ ...WL, lat: WL.lat, lng: WL.lng }); await adm("/api/admin/courses/geoqa", { after: "", limit: 10 }); await cat("savemap", { coordkey: `cid:${WL.cid}`, name: "osm", map: { ...v.saved.map }, by: "system" });
  m = await golfer(WL); ok(shown(m) && near(green5(m), g), "D: later golfers, the geometry check and an automatic OpenStreetMap build do not undo it");
  const act = (await adm(`/api/admin/courses/activity?id=${WL.cid}`)).j.activity.find((a) => a.op === "admin-edit"); ok(act && /hole 5/i.test(act.reason) && /^admin-key:/.test(act.by) && act.at > 0, `D: the history says by itself who changed what and when ("${act?.reason}")`);
  // the workspace: draft, publish in one action, restore in one action
  const v2 = (await adm(`/api/admin/courses/mapview?id=${WL.cid}`)).j, base = v2.saved.version; const g2 = [g[0] + 0.0002, g[1]];
  const draft = v2.saved.map.holes.map((h) => ({ ref: h.ref, o: h.ref, par: h.par ?? null, tee: h.tee, greenC: h.ref === 5 ? g2 : h.greenC, line: h.line, green: h.green && h.green.length >= 3 ? h.green : null, tees: h.tees || [], fairways: h.fairways || [], hazards: h.hazards || [], marks: h.marks || [], teePts: h.teePts || {} }));
  const d = (await adm("/api/admin/courses/mapdraft", { id: WL.cid, op: "save", baseVersion: base, holes: draft })).j; m = await golfer(WL); ok(d.ok && near(green5(m), g), `D: a draft is private (${d.error || "saved"})`);
  const p = (await adm("/api/admin/courses/mappublish", { id: WL.cid, baseVersion: base })).j; m = await golfer(WL); ok(p.ok && near(green5(m), g2) && shown(m), `D: Publish, with nothing typed, reaches the next golfer (${p.error || "published"})`);
  const rv = (await adm(`/api/admin/courses/maprevs?id=${WL.cid}`)).j.revisions.find((x) => x.version === base); const rs = (await adm("/api/admin/courses/maprestore", { id: WL.cid, baseVersion: p.version, rev: rv?.id })).j; m = await golfer(WL); ok(rs.ok && near(green5(m), g), `D: Restore brings the earlier version back to golfers (${rs.error || "restored"})`);
  // a scorecard correction afterwards does not cost the administrator's map
  const raw = await cat(`getraw?id=${WL.cid}`); const c = (await adm("/api/admin/courses/correct", { id: WL.cid, baseVersion: raw.version, holes: [{ num: 5, par: raw.holes[4].par === 4 ? 5 : 4, tees: raw.tees.map((t) => t.name) }] })).j; m = await golfer(WL); ok(c.ok && shown(m) && near(green5(m), g), `D: after a scorecard correction the administrator's map is still what golfers get (${c.error || "corrected"})`); }

console.log("E. what must stay protected");
{ CUR = elementsOf(WL.file); const { cid: _c, m: _m, file: _f, id: _i, ...rest } = MH; const X = { ...rest, name: "Another Club", where: "Pewaukee, WI", lat: WL.lat + 0.0003, lng: WL.lng }; X.cid = (await cat("upsert", { ...X, coordSrc: null })).id;
  const m = await golfer(X); ok(m.available && m.guidance === "withheld" && !(await saved(X)).found, `E: another club's scorecard at Western Lakes: no distances, nothing saved (${m.guidanceWhy})`); }

console.log("F. one course, listed once");
{ const l = (await call("/api/courses/search?q=western%20lakes")).j.courses || []; ok(l.length === 1 && l[0].name === "Western Lakes" && l[0].id === WL.cid, `F: Western Lakes is one entry with its name written once (${l.map((x) => x.name).join(" | ")})`); }
await mf.dispose();
console.log(`P13 real catalog: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
