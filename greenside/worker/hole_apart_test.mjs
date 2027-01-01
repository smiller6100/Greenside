// OWNER FINDING 2027-01-01 — a course drawn in Course Data Admin had no hole map in Everyday Golf.
// Cause: the provider's scorecard has the yardages of two pairs of holes exchanged (2/3 and 5/6; the pars are right).
// The whole card then proved nothing about the map, and unless the record said where its coordinate came from nothing
// else did either, so all eighteen holes were withheld. Now the conflicting holes are set apart and the others are
// judged by themselves, on the same yardage proof (src/lib/holeAssoc.ts assocReport); and a course named word for word
// whose coordinate has no recorded source is shown when every hole of its card agrees with the map.
// Real data only: the reported course's catalog record and OpenStreetMap geometry, four official cards and their maps.
//   A. the rule by itself: the reported course; each official card with rows exchanged; a map with numbers exchanged
//   B. wrong courses stay withheld, with and without exchanged rows
//   C. through the worker: whatever is known of the coordinate, with OpenStreetMap down, and while a draft is open
// Run after bundling worker/index.ts and src/lib/holeAssoc.ts (see run_all_tests.sh):  node worker/hole_apart_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs"; import { join, resolve } from "node:path";
const ROOT = process.cwd(), J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const ENG = await import(process.env.ASSOC ? resolve(process.env.ASSOC) : join(ROOT, "assoc_bundle.mjs")), { assocReport, cardFromRecord, holesToHold } = ENG; // ASSOC / WORKER: an earlier build, to show what this test caught
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let CUR = null, DOWN = false; const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, script: readFileSync(process.env.WORKER || join(ROOT, "worker_bundle.mjs"), "utf8"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => (!DOWN && /overpass/.test(new URL(req.url).hostname) ? new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }) : new Response("unavailable", { status: 503 })),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 1;
const call = async (p, body, admin = false) => { const r = await mf.dispatchFetch("http://127.0.0.1:8787" + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250 + 1}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } j._status = r.status; return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"), CAT = ns.get(ns.idFromName("global"));
const cat = async (p, b) => (await CAT.fetch("https://do/" + p, b ? { method: "POST", body: JSON.stringify(b) } : undefined)).json();

// ---- data
const REC = J("worker/fixtures/par9/catalog/c_2c27eec4.json"), OSM = J("worker/fixtures/osm/wanaki.json");
const exchange = (tees, pairs, which) => tees.map((t, k) => { if (!which(k)) return t; const h = t.holes.map((x) => ({ ...x })); for (const [a, b] of pairs) { const y = h[a - 1].yards; h[a - 1].yards = h[b - 1].yards; h[b - 1].yards = y; } return { ...t, holes: h }; });
const rowsOf = (tees) => cardFromRecord(tees[0].holes, tees);
const AT = { legend_merrill_hills: [42.9834, -88.2921], legend_brandybrook: [43.0066, -88.3513], legend_bristlecone: [43.1141, -88.3225], legend_bergamont: [42.9181, -89.4094] };
const OWN = [];
for (const slug of Object.keys(AT)) { const c = J(`worker/fixtures/corpus_p12/p12_${slug}_card.json`); CUR = J(`worker/fixtures/osm/${slug}.json`);
  const m = await call(`/api/holemap?lat=${AT[slug][0]}&lng=${AT[slug][1]}&holes=18&course=${encodeURIComponent("Fixture " + slug)}&hv=1`);
  OWN.push({ slug, holes: m.holes, tees: c.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: c.card?.par?.[i] ?? c.rows[t.parRow][i], si: c.rows[t.siRow][i], yards: y })) })) }); }

console.log("A. conflicting holes are kept back, the others are shown");
CUR = OSM; const wm = await call(`/api/holemap?lat=${REC.lat}&lng=${REC.lng}&holes=18&course=${encodeURIComponent("Fixture wanaki")}&hv=1`);
{ const r = assocReport(wm.holes, rowsOf(REC.tees));
  const f = ENG.cardSelfFaults?.(rowsOf(REC.tees)); ok(eq(f, [2, 3, 5, 6]), `the card itself shows which rows are exchanged (${f})`);
  ok(r.status === "review" && r.validated === true && r.proof?.kind === "tee-positions" && r.proof.of === 14, `reported course: the other 14 holes prove the map without its name or place (${r.status} ${JSON.stringify(r.proof)})`);
  ok(eq(holesToHold(r), [2]), `only hole 2 is kept back (${holesToHold(r)})`); }
let tried = 0, shown = 0, exact = 0;
for (const o of OWN) { const pars = o.tees[0].holes.map((h) => h.par), cand = []; for (let i = 1; i < 18; i++) if (Math.abs(pars[i - 1] - pars[i]) >= 1 && Math.min(pars[i - 1], pars[i]) === 3) cand.push([i, i + 1]);
  for (let a = 0; a < cand.length; a++) for (const pairs of [[cand[a]], ...cand.slice(a + 1).filter((b) => b[0] > cand[a][1]).map((b) => [cand[a], b])]) { const r = assocReport(o.holes, rowsOf(exchange(o.tees, pairs, () => true))), bad = pairs.flat(); tried++;
    if (r.validated) { shown++; const held = holesToHold(r); if (held.length && held.every((n) => bad.includes(n))) exact++; } } }
ok(tried === 144 && shown >= 128 /* 33 before; the rest follow no printed tee closely enough to be sure */ && exact === shown, `official cards with one or two pairs of rows exchanged: ${shown} of ${tried} maps still shown, ${exact} of them holding back only exchanged holes`);
for (const o of OWN) { const r = assocReport(o.holes.map((h) => ({ ...h, ref: h.ref === 4 ? 9 : h.ref === 9 ? 4 : h.ref })), rowsOf(o.tees)), h = holesToHold(r), clean = assocReport(o.holes, rowsOf(o.tees));
  ok(clean.status === "ok" && !holesToHold(clean).length, `${o.slug}: its own card and map still agree on every hole`);
  ok(!r.validated || !r.fails || h.length > 0, `${o.slug}: two mapped numbers exchanged: a hole that cannot be its row is never shown (${r.status}, held ${h})`); }
for (const o of OWN) { const rows = rowsOf(o.tees), nameless = assocReport(o.holes.map((h) => (h.ref === 7 ? { ...h, ref: null } : h)), rows), extra = assocReport([...o.holes, { ...o.holes[2], ref: null }], rows), twice = assocReport(o.holes.map((h) => (h.ref === 7 ? { ...h, ref: 6 } : h)), rows);
  ok(nameless.validated === true && !holesToHold(nameless).length && nameless.holes.find((h) => h.num === 7).ref == null, `${o.slug}: one mapped hole has no number: the other 17 are shown, that one has no map`);
  ok(extra.validated === true && !holesToHold(extra).length, `${o.slug}: a practice hole without a number takes nothing away`);
  ok(twice.validated === true && holesToHold(twice).includes(6), `${o.slug}: a number mapped twice: that hole is kept back (${holesToHold(twice)})`);
  ok(assocReport(o.holes.map((h) => (h.ref > 12 ? { ...h, ref: null } : h)), rows).validated !== true, `${o.slug}: a third of the holes without a number: the map waits for a person`); }
{ const o = OWN[0], many = o.tees.map((t) => ({ ...t, holes: t.holes.map((h) => (h.num % 3 === 0 ? { ...h, yards: Math.round(h.par === 3 ? h.yards * 2.4 : h.yards * 0.4) } : h)) })); ok(assocReport(o.holes, rowsOf(many)).validated !== true, "a third of the card in conflict: the map stays withheld"); }

console.log("B. another course's card never shows this map");
let n = 0, wrong = 0; for (const a of [...OWN, { slug: "wanaki", holes: wm.holes, tees: REC.tees }]) for (const b of [...OWN, { slug: "wanaki", tees: REC.tees }]) { if (a.slug === b.slug) continue;
  for (const pairs of [[], [[2, 3]], [[5, 6], [11, 12]]]) for (const id of [false, "named"]) for (const hs of [a.holes, a.holes.map((h) => (h.ref === 7 ? { ...h, ref: null } : h))]) { n++; const r = assocReport(hs, rowsOf(exchange(b.tees, pairs, () => true)), { identity: id }); if (r.validated) { wrong++; console.log("   shown:", a.slug, "<-", b.slug, JSON.stringify(pairs), id); } } }
ok(n === 240 && wrong === 0, `${n} other-course cards, rows exchanged or not, even under the right name: ${wrong} shown`);

console.log("C. what golfers get");
const fix = exchange(REC.tees, [[2, 3], [5, 6]], (k) => REC.tees[k].name !== "Red"), body = (id, name, tees) => ({ lat: REC.lat, lng: REC.lng, holes: 18, card: tees.find((t) => t.name === "Gold").holes, course: name, courseId: id, layout: null, hv: 1 });
const add = (name, tees, coordSrc, where) => cat("upsert", { name, where, holes: tees.find((t) => t.name === "Gold").holes, tees, defaultTee: "Gold", source: "provider", coordSrc, lat: REC.lat, lng: REC.lng });
CUR = OSM; const A = await add("Wanaki Golf Course", REC.tees, "geocode", "Town A");
const first = await call("/api/holemap", body(A.id, "Wanaki Golf Course", REC.tees));
ok(first.available && first.guidance !== "withheld" && first.holes.length === 18 && eq(first.holdHoles, [2]), `no recorded source for the coordinate: the map is served, hole 2 kept back (${first.guidance || "shown"}, held ${JSON.stringify(first.holdHoles)})`);
const tk = async () => (await call(`/api/admin/courses/mapcenter?status=active&id=${A.id}&limit=50`, null, true)).courses?.flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks.map((t) => `${t.hole ?? h.hole}`)))) || [];
let t = []; for (let i = 0; i < 60 && t.length < 3; i++) { t = await tk(); if (t.length < 3) await new Promise((r) => setTimeout(r, 50)); }
ok(eq([...new Set(t)].sort(), ["2", "3", "6"]), `Needs Review names the holes in question and nothing else (${t})`);
DOWN = true; const off = await call("/api/holemap", body(A.id, "Wanaki Golf Course", REC.tees));
ok(off.available && off.guidance !== "withheld" && off.holes.length === 18, "OpenStreetMap down: the stored map is served");
const g = await cat(`getmap?key=${encodeURIComponent("cid:" + A.id)}`); ok(g.found === true && g.verified === false && g.integrity?.validated === true && eq(g.integrity.hold, [2]), `it is stored, not verified by a person, and says which hole waits (${JSON.stringify(g.integrity?.hold)})`);
// an administrator's draft is open: golfers keep the published map and never see the draft
const dh = first.holes.map((h) => ({ ...h, ...(h.ref === 4 ? { tee: [h.tee[0] + 0.0009, h.tee[1]] } : {}) })); const sv = await cat("mapdraft", { coordkey: "cid:" + A.id, op: "save", baseVersion: g.version, holes: dh, by: "admin" });
const during = await call("/api/holemap", body(A.id, "Wanaki Golf Course", REC.tees));
ok(sv.ok === true && during.guidance !== "withheld" && eq(during.holes.map((h) => h.tee), off.holes.map((h) => h.tee)), `a draft is open (${sv.ok ? "saved" : sv.error}): golfers keep the published map, without the draft's change`);
DOWN = false; const B = await add("Wanaki Golf Course", fix, "provider", "Town B"); const good = await call("/api/holemap", body(B.id, "Wanaki Golf Course", fix));
ok(good.guidance !== "withheld" && !(good.holdHoles || []).length && good.assoc.status === "ok", "with the two pairs put right on the card every hole is shown");
// name and card, no recorded place, nothing measured ties them (no tee boxes, one short tee): shown only when every hole agrees
const gold = (k) => [{ name: "Gold", holes: fix.find((x) => x.name === "Gold").holes.map((h) => ({ ...h, yards: Math.round(h.yards * k(h.num)) })) }]; const C = await add("Wanaki Golf Course", gold((i) => 0.86 + (i % 4) * 0.045), "geocode", "Town C");
CUR = { ...OSM, elements: OSM.elements.filter((e) => e.tags?.golf !== "tee") }; const nm = await call("/api/holemap", body(C.id, "Wanaki Golf Course", gold((i) => 0.86 + (i % 4) * 0.045)));
ok(nm.guidance !== "withheld" && nm.assoc.proof === "identity", `named word for word, every par and length agreeing: shown (${nm.guidance || "shown"}, ${nm.assoc?.proof})`);
const D = await add("Prairie Hollow Golf Course", gold((i) => 0.86 + (i % 4) * 0.045), "geocode", "Town D"); const other = await call("/api/holemap", body(D.id, "Prairie Hollow Golf Course", gold((i) => 0.86 + (i % 4) * 0.045)));
ok(other.guidance === "withheld", `the same under a name the ground does not carry: withheld (${other.guidance})`);
await mf.dispose(); console.log(`hole by hole: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
