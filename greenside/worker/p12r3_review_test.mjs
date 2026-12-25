// P12R3 (independent review) — map authority. Each check failed before its fix.
//   A. a round (no account needed) can no longer re-spell, re-label or re-source an authoritative catalog course
//   B. the live-build cache never serves one course the build made for another (non-Latin names, unidentified requests)
//   C. a card that says nothing about most holes is not "ok": the map is not validated and not saved
//   D. publishing a map for a nines selection is checked against that selection's own card (override rule applies)
//   E. an administrator's pin on a VERIFIED map needs evidence and leaves a revision; the suggestion queue likewise
//   (a map adopted automatically from an earlier key arriving unverified is asserted in p12r3_integrity_test, section H)
// Real OSM fixtures, stubbed provider, no network.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs && node worker/p12r3_review_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs"; import { join } from "node:path";
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const { assocReport, geoSigOf } = await import(join(ROOT, "assoc_bundle.mjs"));
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P12R3 review: map authority");
const KA = J("worker/fixtures/osm/kasumigaseki_jp.json"), BRIo = J("worker/fixtures/osm/legend_bristlecone.json"), BERo = J("worker/fixtures/osm/legend_bergamont.json");
const KAS = { lat: 35.9006, lng: 139.4064 }, BRI = { lat: 43.1141, lng: -88.3225 }, BER = { lat: 42.9181, lng: -89.4094 };
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
let osmCalls = 0;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, KAS) ? KA.elements : near(la, ln, BRI) ? BRIo.elements : near(la, ln, BER) ? BERo.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const call = async (p, { body, admin, method } = {}) => { const r = await mf.dispatchFetch(base + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const catS = async (path, body) => { const r = await CAT.fetch(`https://do/${path}`, { method: "POST", body: JSON.stringify(body) }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
const saved = (key) => cat(`getmap?key=${encodeURIComponent(key)}`);
// hv=1: read as the current app does (it applies holds itself). WCA: a map no scorecard positively validates arrives with
// no geometry for a caller that does not, and this file inspects the geometry that was chosen.
const q = (o0) => Object.entries({ ...o0, hv: 1 }).filter(([, v]) => v != null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
const loopOf = (m) => (m && m.loop ? m.loop.join("+") : "?");
const legend = (slug) => { const card = J(`worker/fixtures/corpus_p12/p12_${slug}_card.json`); const tees = card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) })); return { tees, holes: tees.find((t) => t.name === "Blue").holes }; };
const audit = async (key) => { const j = await cat(`adminactivity?key=${encodeURIComponent(key)}`); return j.activity || j.rows || j.audit || []; };
const pars18 = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const round = (b) => call("/api/round", { body: { name: "r", players: [{ id: "p1", name: "A", hcp: 10 }], ...b } });

// ------------------------------------------------------------------ A. a round never renames an authoritative course
console.log("A. round upserts and the authoritative record");
{ const L = legend("legend_bristlecone"); const P = { lat: 44.5, lng: -89.5 };
  const C = await cat("upsert", { name: "Pine Hollow Golf Club", where: "Stevens Point, WI", ...P, holes: L.holes, tees: L.tees, defaultTee: "Blue", source: "provider", coordSrc: "provider" });
  const before = await cat(`getraw?id=${C.id}`);
  // the same letters and digits, another spelling; another card too (all par 3s)
  const r = await round({ courseName: "PINE-HOLLOW golf club!!!", courseWhere: "Stevens Point, WI", ...P, course: L.holes.map((h) => ({ ...h, par: 3, yards: 100 })) });
  const r2 = await round({ courseName: "pine hollow GOLF CLUB", courseWhere: "Stevens Point, WI", courseId: C.id, ...P, course: L.holes.map((h) => ({ ...h, par: 3, yards: 100 })) });
  // the round's catalog write is in the background: wait for the round's own record of it (a candidate), then compare
  await until(async () => { const x = await cat(`getraw?id=${C.id}`); return (x.candidates || []).length >= 1 || x.name !== before.name ? x : null; }, 5000);
  const after = await cat(`getraw?id=${C.id}`);
  ok(r.status === 200 && r2.status === 200 && before.name === "Pine Hollow Golf Club" && after.name === before.name && after.where === before.where, `a round that spells the course differently does not rename it ("${after.name}")`);
  ok(JSON.stringify(after.holes) === JSON.stringify(before.holes) && JSON.stringify(after.tees) === JSON.stringify(before.tees) && after.source === before.source && after.default_tee === before.default_tee, "nor replace its scorecard, tees or provenance");
  const idn = await cat(`courseident?cid=${C.id}&lat=${P.lat}&lng=${P.lng}`);
  ok(idn.ok && idn.name === "Pine Hollow Golf Club" && idn.auth === true, "the identity golfers' maps are built from still carries the catalog's own name");
  // an authoritative source may still correct the spelling, and that is in the audit trail
  const fix = await cat("upsert", { name: "Pine Hollow Golf Club", where: "Stevens Point, WI", ...P, holes: L.holes, tees: L.tees, defaultTee: "Blue", source: "provider", coordSrc: "provider" });
  ok(fix.id === C.id, "(control) the provider's own upsert still resolves to the same record"); }
{ // names that differ only outside a-z0-9 are different courses, not one record a round can re-label
  const P = { lat: KAS.lat + 0.0009, lng: KAS.lng };
  const C = await cat("upsert", { name: "Kasumi Auth 西コース", where: "Kawagoe, Saitama", ...P, holes: pars18, source: "provider", coordSrc: "provider" });
  const r = await round({ courseName: "Kasumi Auth 東コース", courseWhere: "Kawagoe, Saitama", ...P, course: pars18 });
  const other = await until(async () => { const x = await cat(`courseident?name=${encodeURIComponent("Kasumi Auth 東コース")}&lat=${P.lat}&lng=${P.lng}`); return x && x.ok ? x : null; }, 4000);
  const after = await cat(`courseident?cid=${C.id}&lat=${P.lat}&lng=${P.lng}`);
  ok(r.status === 200 && after.name === "Kasumi Auth 西コース" && after.auth === true && (!other || other.cid !== C.id), `a round naming the EAST course does not rename the WEST course's record or resolve to it ("${after.name}")`);
  const W2 = await cat("upsert", { name: "Kasumigaseki CC 西コース", where: "Kawagoe, Saitama", ...KAS, holes: pars18 }), E2 = await cat("upsert", { name: "Kasumigaseki CC 東コース", where: "Kawagoe, Saitama", ...KAS, holes: pars18 });
  ok(W2.id && E2.id && W2.id !== E2.id, "two courses whose names differ only in non-Latin words are two catalog records"); }

// ------------------------------------------------------------------ B. the live-build cache
console.log("B. live-build cache");
{ const W = await cat("upsert", { name: "Kasumigaseki CC 西コース", where: "Kawagoe, Saitama", ...KAS, holes: pars18 }), E = await cat("upsert", { name: "Kasumigaseki CC 東コース", where: "Kawagoe, Saitama", ...KAS, holes: pars18 });
  const idW = await cat(`courseident?cid=${W.id}&lat=${KAS.lat}&lng=${KAS.lng}`), idE = await cat(`courseident?cid=${E.id}&lat=${KAS.lat}&lng=${KAS.lng}`);
  // the SAME coordinate for both (no offset): only the name's non-Latin word tells them apart
  const rw = (await call(`/api/holemap?${q({ ...KAS, holes: 18, cid: W.id, course: idW.name })}`)).j; const c1 = osmCalls;
  const re = (await call(`/api/holemap?${q({ ...KAS, holes: 18, cid: E.id, course: idE.name })}`)).j;
  ok(rw.available && re.available && rw.holes.length === 18 && re.holes.length === 18 && loopOf(rw) === "west" && loopOf(re) === "east" && geoSigOf(rw.holes) !== geoSigOf(re.holes), `at one coordinate the West course gets the west loop and the East course the east loop (${loopOf(rw)} / ${loopOf(re)})`);
  ok(osmCalls > c1, "the second course's map was built for it, not read from the first course's cache entry");
  // an unidentified request cannot plant the entry an identified course reads
  const P = { lat: KAS.lat + 0.0003, lng: KAS.lng };
  const C = await cat("upsert", { name: "Kasumi Links 西コース", where: "Kawagoe, Saitama", ...P, holes: pars18 }); const idC = await cat(`courseident?cid=${C.id}&lat=${P.lat}&lng=${P.lng}`);
  const a = (await call(`/api/holemap?${q({ ...P, holes: 18, course: "Kasumi Links 東コース", layout: "zz" })}`)).j;
  const v = (await call(`/api/holemap?${q({ ...P, holes: 18, cid: C.id, course: idC.name })}`)).j;
  ok(a.available && loopOf(a) === "east" && v.available && loopOf(v) === "west" && v.cid === C.id && geoSigOf(a.holes) !== geoSigOf(v.holes), `a request with no identity naming the other course first does not decide what the identified course is served (${loopOf(a)} then ${loopOf(v)})`); }

// ------------------------------------------------------------------ C. a card that judges few holes
console.log("C. partial scorecard");
{ const L = legend("legend_bristlecone");
  const sparse = L.holes.map((h, i) => (i < 6 ? { num: h.num, par: h.par, si: h.si } : { num: h.num, si: h.si }));
  const C = await cat("upsert", { name: "Sparse Card Golf Club", where: "Hartland, WI", ...BRI, holes: sparse, source: "provider", coordSrc: "provider" });
  const m = (await call(`/api/holemap?${q({ ...BRI, holes: 18, cid: C.id, course: "x" })}`)).j;
  ok(m.available && m.holes.length === 18 && m.assoc && m.assoc.status === "review" && m.assoc.measured === 6 && m.geoState !== "plausible" && m.geoState !== "verified", `18 mapped holes against a card that gives par for 6: not "ok" (assoc ${m.assoc && m.assoc.status}, ${m.geoState})`);
  ok(m.validation && m.validation.status !== "ok" && m.validation.banked === false && (await saved(`cid:${C.id}`)).found !== true, "it is not validated and not saved as the course's map");
  const rep = assocReport(m.holes, sparse.map((h) => ({ num: h.num, par: h.par ?? null })));
  ok(rep.status === "review" && rep.holes.filter((h) => h.verdict === "unknown").length === 12 && rep.issues.some((t) => /not checked against the scorecard/.test(t)), "the engine names the holes it could not judge");
  const one = assocReport(m.holes, L.holes.map((h, i) => (i === 17 ? { num: h.num } : { num: h.num, par: h.par, yardsMin: h.yards, yardsMax: h.yards })));
  ok(one.status === "ok", `(control) one unjudged hole of 18 against the full official card is still ok (${one.status})`);
  const wrong = (await call(`/api/holemap?${q({ ...BER, holes: 18, course: "zz unknown" })}`)).j;
  const direct = await cat("savemap", { coordkey: `cid:${C.id}`, name: "osm", map: wrong, by: "system" });
  ok(wrong.available && direct.ok !== true && !(await saved(`cid:${C.id}`)).found, "another course's ground is not accepted for it by the save gate either"); }

// ------------------------------------------------------------------ D. nines selection publish
console.log("D. publish for a nines selection");
{ const P = { lat: 40.1, lng: -75.2 };
  const rows = (nine) => Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i * 2 + (nine === "Front" ? 1 : 2), yards: 400, ...(nine ? { nine } : {}) }));
  const N = await cat("upsert", { name: "Review Nines Club", where: "Somewhere, PA", ...P, holes: [...rows("Front"), ...rows("Back")], source: "provider", coordSrc: "provider" });
  for (const nine of ["front", "back"]) await catS("looplink", { id: N.id, nine, loop: "loop-" + nine, label: nine, start: [P.lat, P.lng], reason: "review test", by: "admin-key:test" });
  const key = `cid:${N.id}/n:front+back`;
  // 18 holes of about 110 yards: none can be a 400-yard par 4
  const bad = Array.from({ length: 18 }, (_, i) => ({ ref: i + 1, tee: [P.lat + i * 0.002, P.lng], greenC: [P.lat + i * 0.002 + 0.0009, P.lng] }));
  const d = await catS("mapdraft", { coordkey: key, op: "save", holes: bad, baseVersion: 0, by: "admin-key:test" });
  const p = await catS("mappublish", { coordkey: key, baseVersion: 0, reason: "review test publish", by: "admin-key:test" });
  ok(d.j.ok && p.status === 409 && p.j.error === "assoc-override-required" && !(await saved(key)).found, `a map that cannot be the selection's card is NOT published without the override (${p.status} ${p.j.error})`);
  const p2 = await catS("mappublish", { coordkey: key, baseVersion: 0, reason: "review test publish", by: "admin-key:test", override: "temporary greens in use this season, measured on site" });
  const sv = await saved(key); const revs = ((await cat(`maprevs?key=${encodeURIComponent(key)}`)).revisions || []);
  ok(p2.j.ok === true && sv.found === true && revs.some((r) => r.override), `with a stated override it is published and the override is on the revision, as for a whole-course map (${p2.status} ${p2.j.error || "published"})`); }

// ------------------------------------------------------------------ E. administrator pin on a verified map
console.log("E. administrator pin on a verified map");
{ const L = legend("legend_bristlecone"); const P = { lat: BRI.lat + 0.0002, lng: BRI.lng };
  const C = await cat("upsert", { name: "Legend at Bristlecone Review", where: "Hartland, WI", ...P, holes: L.holes, tees: L.tees, source: "provider", coordSrc: "provider" });
  await call(`/api/holemap?${q({ ...P, holes: 18, cid: C.id, course: "x" })}`);
  const sv = await until(async () => { const x = await saved(`cid:${C.id}`); return x.found ? x : null; }, 5000);
  const ver = await call("/api/admin/courses/mapedit", { admin: true, body: { id: C.id, baseVersion: sv && sv.version, verify: true, reason: "review verify", evidence: "walked the course with a rangefinder" } });
  const s1 = await saved(`cid:${C.id}`); const h3 = s1.map.holes.find((h) => h.ref === 3); const revs0 = (await cat(`maprevs?key=${encodeURIComponent("cid:" + C.id)}`)).revisions;
  const pinBody = (extra = {}) => ({ ...P, holeNum: 3, courseId: C.id, green: { lat: h3.greenC[0] + 0.0003, lng: h3.greenC[1], src: "tap" }, ...extra });
  const pin = await call("/api/savehole", { admin: true, body: pinBody() });
  const s2 = await saved(`cid:${C.id}`); const revs1 = (await cat(`maprevs?key=${encodeURIComponent("cid:" + C.id)}`)).revisions;
  ok(!!sv && ver.j.ok && s1.verified && pin.status === 400 && pin.j.error === "evidence-required" && geoSigOf(s2.map.holes) === geoSigOf(s1.map.holes) && s2.version === s1.version && revs1.length === revs0.length, `an administrator's pin on a verified map without evidence is refused and changes nothing (${pin.status} ${pin.j.error})`);
  const stale = await call("/api/savehole", { admin: true, body: pinBody({ evidence: "measured on site with a GPS unit", baseVersion: s1.version - 1 }) });
  ok(stale.status === 409 && stale.j.error === "stale-map", `a pin made against an older version of the map is refused (${stale.status} ${stale.j.error})`);
  const pin2 = await call("/api/savehole", { admin: true, body: pinBody({ evidence: "measured on site with a GPS unit" }) });
  const s3 = await saved(`cid:${C.id}`); const revs2 = (await cat(`maprevs?key=${encodeURIComponent("cid:" + C.id)}`)).revisions; const h3c = s3.map.holes.find((h) => h.ref === 3);
  ok(pin2.j.ok && Math.abs(h3c.greenC[0] - (h3.greenC[0] + 0.0003)) < 1e-6 && revs2.length > revs1.length && revs2.some((r) => r.op === "admin-pin") && s3.version > s1.version, `with evidence the pin is applied as a new revision (${revs2.map((r) => `v${r.version}:${r.op}`).join(", ")})`);
  const au = await audit(`cid:${C.id}`);
  ok(au.some((x) => /measured on site/.test(JSON.stringify(x))), "and the evidence is in the audit trail");
  const rb = await call("/api/admin/courses/maprestore", { admin: true, body: { id: C.id, rev: (revs2.find((r) => r.version === s1.version) || {}).id, baseVersion: s3.version, reason: "review test restore", evidence: "restoring the verified geometry" } });
  const s4 = await saved(`cid:${C.id}`);
  ok(rb.j.ok && geoSigOf(s4.map.holes) === geoSigOf(s1.map.holes), `so the earlier verified geometry can be restored (${rb.status} ${rb.j.error || "restored"})`);
  // the review queue is held to the same rule: a golfer's queued pin is accepted into a VERIFIED map only with the administrator's own evidence
  const h5 = s4.map.holes.find((h) => h.ref === 5); const gp = [h5.greenC[0] + 0.0002, h5.greenC[1]];
  const filed = await call("/api/savehole", { body: { ...P, holeNum: 5, par: h5.par, courseId: C.id, holes: 18, green: { lat: gp[0], lng: gp[1], src: "tap" } } });
  const sg = ((await call(`/api/admin/courses/suggestions?cid=${C.id}`, { admin: true })).j.suggestions || []).find((x) => x.hole === 5);
  // (review 3) which case this is, is asserted, not branched on: a pin filed NOW with no record of what the device saw is
  // bound by the server to the scorecard and geometry of that moment, so it is NOT stale and no re-review is involved.
  ok(!!sg && sg.stale === false && sg.staleWhy.length === 0 && sg.bound.cardRev === sg.now.cardRev && sg.bound.geoSig === sg.now.geoSig, `the queued pin is current, not stale: bound to the scorecard and geometry it was filed against (${JSON.stringify(sg && { stale: sg.stale, why: sg.staleWhy })})`);
  const stArgs = {};
  // ... and a second pin (hole 6) that IS stale: the device made it against an earlier scorecard revision
  const h6 = s4.map.holes.find((h) => h.ref === 6); const gp6 = [h6.greenC[0] + 0.0002, h6.greenC[1]];
  const filed6 = await call("/api/savehole", { body: { ...P, holeNum: 6, par: h6.par, courseId: C.id, holes: 18, green: { lat: gp6[0], lng: gp6[1], src: "tap" }, seen: { cardRev: "c18-earlier", geoSig: sg.now.geoSig } } });
  const revsA = (await cat(`maprevs?key=${encodeURIComponent("cid:" + C.id)}`)).revisions;
  const noEv = sg ? await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg.id, action: "accept", reason: "looks right", ...stArgs } }) : { j: {} };
  const shortEv = sg ? await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg.id, action: "accept", reason: "looks right", evidence: "ok", ...stArgs } }) : { j: {} };
  const s5 = await saved(`cid:${C.id}`); const stillOpen = ((await call(`/api/admin/courses/suggestions?cid=${C.id}`, { admin: true })).j.suggestions || []).some((x) => sg && x.id === sg.id);
  ok(filed.j.ok && filed.j.pending === true && !!sg && s4.verified && noEv.status === 400 && noEv.j.error === "evidence-required" && shortEv.status === 400 && geoSigOf(s5.map.holes) === geoSigOf(s4.map.holes) && s5.version === s4.version && stillOpen && (await cat(`maprevs?key=${encodeURIComponent("cid:" + C.id)}`)).revisions.length === revsA.length,
    `accepting a golfer's queued pin into a verified map without evidence is refused: map, version, history and the queue are unchanged (${noEv.status} ${noEv.j.error})`);
  const withEv = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg.id, action: "accept", reason: "green moved in the 2026 renovation", evidence: "club's renovation plan, sheet 4; checked on site", ...stArgs } });
  const s6 = await saved(`cid:${C.id}`); const rv6 = (await cat(`maprevs?key=${encodeURIComponent("cid:" + C.id)}`)).revisions.find((r) => r.op === "suggestion-accept");
  ok(withEv.j.ok && s6.version === s5.version + 1 && s6.verified === true && Math.abs(s6.map.holes.find((h) => h.ref === 5).greenC[0] - gp[0]) < 1e-6 && rv6 && /renovation plan, sheet 4/.test(rv6.evidence) && /golfer pin #/.test(rv6.evidence) && rv6.reason === "green moved in the 2026 renovation", `with evidence it is applied as a restorable revision that records the evidence (${rv6 && rv6.evidence})`);
  // (review 3) the STALE case on the same verified map, asserted as such: re-review AND evidence are both required
  { const sg6 = ((await call(`/api/admin/courses/suggestions?cid=${C.id}`, { admin: true })).j.suggestions || []).find((x) => x.hole === 6);
    ok(filed6.j.ok && !!sg6 && sg6.stale === true && sg6.staleWhy.includes("scorecard") && sg6.mapVerified === true, `a pin made against an earlier scorecard revision is listed as stale (${JSON.stringify(sg6 && sg6.staleWhy)})`);
    const ev = "club's renovation plan, sheet 5; checked on site", rr = { acceptStale: true, cardRev: sg6.now.cardRev, geoSig: sg6.now.geoSig }; const v0 = (await saved(`cid:${C.id}`)).version;
    const plain = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg6.id, action: "accept", reason: "looks right", evidence: ev } });
    const noEv6 = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg6.id, action: "accept", reason: "looks right", ...rr } });
    ok(plain.status === 409 && plain.j.error === "stale-suggestion" && noEv6.status === 400 && noEv6.j.error === "evidence-required" && (await saved(`cid:${C.id}`)).version === v0, `stale: evidence without the re-review is refused (${plain.status} ${plain.j.error}), and the re-review without evidence is refused (${noEv6.status} ${noEv6.j.error}); the map is unchanged`);
    const both = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg6.id, action: "accept", reason: "green rebuilt", evidence: ev, ...rr } }); const s7 = await saved(`cid:${C.id}`);
    ok(both.j.ok && s7.version === v0 + 1 && s7.verified === true && Math.abs(s7.map.holes.find((h) => h.ref === 6).greenC[0] - gp6[0]) < 1e-6, "stale: with the re-review against the current map and the evidence it is applied"); } }

await mf.dispose();
console.log(`P12R3 review (map authority): ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
