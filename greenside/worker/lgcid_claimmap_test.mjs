// LGCID — admin map assignment (claimmap) with provenance, explicit identity confirmation, verified-map protection and audit.
// DOs (miniflare; no network: every outbound request fails, so only saved maps are served).
//   * identically named layouts at one facility; renamed courses (key unchanged); long names / normalized-name
//     collisions; nine-hole combinations at a 27-hole facility; unidentified legacy maps; verified maps never
//     overwritten; legacy rows never modified; old clients unchanged; client-claimed ids validated.
// Run: node worker/cid_map_identity_routes_test.mjs  (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  outboundService: async () => new Response("blocked in tests", { status: 503 }),
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("LGCID claimmap (real worker + DOs)");
const base = "http://127.0.0.1:8787";
let ip = 20;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t, _status: r.status }; } };
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(ip++ % 200) + 1}`, ...h }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await J(r) }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const cat = ns.get(ns.idFromName("global"));
const doPost = async (p, b) => (await cat.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const doGet = async (q) => (await cat.fetch("https://do/getmap?" + q)).json();
const at = (o, northM, eastM = 0) => [o[0] + northM / 110540, o[1] + eastM / (111320 * Math.cos((o[0] * Math.PI) / 180))];
const mkMap = (n, o, extra = {}) => ({ available: true, holes: Array.from({ length: n }, (_, i) => ({ ref: i + 1, par: 4, line: [at(o, 600 * i), at(o, 600 * i + 340)], greenC: at(o, 600 * i + 340), tees: [], fairways: [], rough: [], hazards: [] })), counts: { found: n, courses: 1 }, ...extra });
const card = (n) => Array.from({ length: n }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const upsert = async (name, where, o, holes) => (await doPost("/upsert", { name, where, lat: o[0], lng: o[1], holes: holes || card(18), source: "admin" })).id;
const lk = (o) => `${o[0].toFixed(4)},${o[1].toFixed(4)}`;
const A = { "x-admin-key": "K" };
const cands = (id, layout) => api(`/api/admin/courses/mapcandidates?id=${id}${layout ? `&layout=${encodeURIComponent(layout)}` : ""}`, null, A);
const claim = (b) => api("/api/admin/courses/claimmap", b, A);

// ---- 1. two catalog courses at one facility; earlier maps refused automatically, with provenance ----
const C = [45.1001, -90.1002], K = lk(C);
const north = await upsert("Maple Creek North", "Maple, WI", C), south = await upsert("Maple Creek South", "Maple, WI", at(C, 400));
await doPost("/savemap", { coordkey: K, name: "Pat (hand-mapped)", map: mkMap(18, C) }); // unidentified coordinate map
await doPost("/savemap", { coordkey: K + "|maplecreek", name: "Maple Creek", map: mkMap(18, C) }); // a name that fits both
await doPost("/savemap", { coordkey: lk([46, -91]), name: "Far away", map: mkMap(18, [46, -91]) });
ok((await api(`/api/admin/courses/mapcandidates?id=${north}`)).status === 401, "candidates need the admin key");
let c = await cands(north);
const coordC = c.body.candidates?.find((x) => x.key === K), nameC = c.body.candidates?.find((x) => x.key === K + "|maplecreek");
ok(c.body.ok && c.body.key === "cid:" + north && !c.body.existing && c.body.layoutLabel === "whole course" && c.body.confirmText === "This map is Maple Creek North (whole course)", "candidates: target id key, no existing map, the confirmation sentence");
ok(coordC && coordC.keyedBy.kind === "coordinate" && coordC.distanceM === 0 && coordC.holes === 18 && coordC.verified === false && coordC.name === "Pat (hand-mapped)" && coordC.provenance === "crowd" && coordC.updated > 0 && !coordC.autoOk && /several courses|another course/.test(coordC.auto), `coordinate map: provenance + why automatic copy refused (${coordC?.auto})`);
ok(nameC && nameC.keyedBy.kind === "name" && nameC.keyedBy.name === "maplecreek" && !nameC.autoOk && /stored under another name \("maplecreek"\)/.test(nameC.auto), `name-keyed map listed with its name key and why it isn't copied (${nameC?.auto})`);
ok(!c.body.candidates.some((x) => x.key === lk([46, -91])), "maps at another facility are not offered");
ok(c.body.siblings.some((s) => s.name === "Maple Creek South"), "the other course at the facility is named");

// ---- 2. explicit identity confirmation ----
let r = await claim({ id: north, sourceKey: K });
ok(r.status === 400 && r.body.error === "confirm-required" && r.body.expected === "This map is Maple Creek North (whole course)", "no confirmation -> refused with the exact sentence to type");
r = await claim({ id: north, sourceKey: K, confirm: "This map is Maple Creek South (whole course)", by: "Sam" });
ok(r.body.error === "confirm-required", "confirming another course's name is refused");
r = await claim({ id: north, sourceKey: K, confirm: "This map is Maple Creek North (whole course)" });
ok(r.body.error === "by-required", "the admin must say who they are");
r = await claim({ id: north, sourceKey: lk([46, -91]), confirm: "This map is Maple Creek North (whole course)", by: "Sam" });
ok(r.body.error === "bad-source", "a map stored at another facility can't be picked");
r = await claim({ id: north, sourceKey: "cid:" + south, confirm: "This map is Maple Creek North (whole course)", by: "Sam" });
ok(r.body.error === "bad-source", "another course's id map can't be picked as a source");
r = await claim({ id: north, layout: "n:red+white", sourceKey: K, confirm: "x", by: "Sam" });
ok(r.body.error === "bad-layout", "a layout the course doesn't have is refused");
const before = await doGet(`key=${encodeURIComponent(K)}`);
r = await claim({ id: north, sourceKey: K, confirm: "This map is Maple Creek North (whole course)", by: "Sam Admin", note: "Pat mapped North in 2025" });
ok(r.body.ok && r.body.key === "cid:" + north, "with the sentence and a name the earlier map is assigned");
const after = await doGet(`key=${encodeURIComponent(K)}`);
ok(JSON.stringify(after.map) === JSON.stringify(before.map) && after.version === before.version, "the earlier entry is unchanged (copy only)");
const idm = await doGet(`key=${encodeURIComponent("cid:" + north)}`);
ok(idm.found && idm.map.cid === north && idm.map.holes.length === 18, "the id map is stamped for this course");
r = await claim({ id: south, sourceKey: K, confirm: "This map is Maple Creek South (whole course)", by: "Sam Admin" });
ok(r.body.ok === false && r.body.error === "assigned" && r.body.to === "cid:" + north, "the same earlier map can't then be assigned to the other course");

// ---- 3. never overwrite; verified protection ----
r = await claim({ id: north, sourceKey: K + "|maplecreek", confirm: "This map is Maple Creek North (whole course)", by: "Sam Admin" });
ok(r.body.ok === false && r.body.error === "exists" && /never overwrites/.test(r.body.message), "an existing id map is never overwritten (clear message)");
const V = [45.3001, -90.3002], KV = lk(V);
const vid = await upsert("Verified Pines", "Pines, WI", V);
await doPost("/savemap", { coordkey: "cid:" + vid, name: "Verified Pines", map: mkMap(18, V, { cid: vid }), verified: true });
await doPost("/savemap", { coordkey: KV, name: "Someone", map: mkMap(18, V) });
c = await cands(vid);
ok(c.body.existing?.verified === true && c.body.existing.holes === 18, "candidates show the layout's existing verified map");
r = await claim({ id: vid, sourceKey: KV, confirm: "This map is Verified Pines (whole course)", by: "Sam Admin" });
ok(r.body.ok === false && r.body.error === "verified-exists" && /verified map is never replaced/.test(r.body.message), `claiming over a verified id map is refused (${r.body.message})`);
ok((await doGet(`key=${encodeURIComponent("cid:" + vid)}`)).map.holes.length === 18 && (await doGet(`key=${encodeURIComponent("cid:" + vid)}`)).verified, "the verified map is untouched");

// ---- 4. composed nines ----
const F = [45.5001, -90.5002], KF = lk(F);
const nineHoles = ["Red", "White", "Blue"].flatMap((nine) => Array.from({ length: 9 }, (_, k) => ({ num: k + 1, par: 4, si: k + 1, yards: 360, nine })));
const fid = await upsert("Three Lakes", "Lakes, WI", F, nineHoles);
await doPost("/savemap", { coordkey: KF + "|threelakes", name: "Three Lakes", map: mkMap(18, F) });
c = await cands(fid);
ok(c.body.layouts.length === 7 && c.body.layouts.some((l) => l.layout === "n:red+white" && l.label === "Red + White nines"), "a 27-hole course offers the whole course plus each ordered nine pair");
c = await cands(fid, "n:red+white");
ok(c.body.key === "cid:" + fid + "/n:red+white" && /record which nines/.test(c.body.candidates.find((x) => x.key === KF + "|threelakes")?.auto || ""), "for a nine pair, an unstamped earlier map is refused automatically, with the reason");
r = await claim({ id: fid, layout: "n:red+white", sourceKey: KF + "|threelakes", confirm: "This map is Three Lakes (whole course)", by: "Sam" });
ok(r.body.error === "confirm-required" && r.body.expected === "This map is Three Lakes (Red + White nines)", "the confirmation names the nine pair");
r = await claim({ id: fid, layout: "n:red+white", sourceKey: KF + "|threelakes", confirm: "This map is Three Lakes (Red + White nines)", by: "Sam" });
ok(r.body.ok && (await doGet(`key=${encodeURIComponent("cid:" + fid + "/n:red+white")}`)).map.layout === "n:red+white", "assigned to Red + White only");
ok(!(await doGet(`key=${encodeURIComponent("cid:" + fid + "/n:red+blue")}`)).found, "Red + Blue is unaffected");

// ---- 5. audit ----
c = await cands(north);
const au = c.body.audit || [];
ok(au.some((a) => a.op === "claim" && a.by === "Sam Admin" && /This map is Maple Creek North \(whole course\)/.test(a.detail) && /Pat mapped North/.test(a.detail)), "the assignment is in the history with who, the confirmation and the note");
ok(au.some((a) => a.op === "claim.refused" && /exists/.test(a.detail)), "refusals are in the history too");
ok(c.body.candidates.find((x) => x.key === K)?.assignedTo.includes("cid:" + north), "the candidate now shows where it was assigned");
const vAudit = (await cands(vid)).body.audit || [];
ok(vAudit.some((a) => a.op === "claim.refused" && /verified-exists/.test(a.detail) && a.by === "Sam Admin"), "the refused claim over a verified map is audited");

await mf.dispose();
console.log(`LGCID claimmap: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
