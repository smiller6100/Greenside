// Review batch 1 — a scorecard may not validate what it chose, and what a ONE-tee card proves on nine holes.
// Real data only: the four Legend Clubs maps (OpenStreetMap fixtures) with their OFFICIAL cards (corpus_p12). The OSM
// hole numbers are the ground truth; where a section says "numbers removed" they are removed before the engine runs.
//   A. numbering inference: another course's one-tee nine-hole card never numbers a nine (it did, twice in 576), because
//      a numbering must also be a routing in its own right; the right card is still accepted
//   B. the same through the worker: nothing numbered, nothing banked, nothing served from a bank during an outage;
//      and the golfer's-own-card path
//   C. a map numbered from a card is never "ok" by that card
//   D. one-tee nine-hole cards of another course are never "ok" (10 of 378 were); own tees are not rejected by the new rule
//   E. a far-forward one-tee card on nine holes is withheld (no evidence); on eighteen it is still judged on par
// Run: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//      npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
//      node worker/rv1_mapping_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const ENG = await import(join(ROOT, process.env.RV1_ASSOC || "assoc_bundle.mjs"));
const { inferNumbering, measureHole, assocReport, cardFromRecord, selectedTeeRows, guidanceWithheld, holesToHold, ASSOC_ENGINE } = ENG;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Review 1: card-chosen numbering and one-tee nine-hole cards");

const CARDED = [{ slug: "legend_merrill_hills", lat: 42.9834, lng: -88.2921 }, { slug: "legend_brandybrook", lat: 43.0066, lng: -88.3513 }, { slug: "legend_bristlecone", lat: 43.1141, lng: -88.3225 }, { slug: "legend_bergamont", lat: 42.9181, lng: -89.4094 }];
let CUR = null, UP = true; const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, process.env.RV1_BUNDLE || "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) return UP ? new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }) : new Response("down", { status: 504 }); return new Response("unavailable", { status: 503 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 1; const base = "http://127.0.0.1:8787";
const call = async (p, body) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.${100 + Math.floor(ip / 250)}.${ip++ % 250 + 1}` }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } j._status = r.status; return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const stored = async (id) => (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent("cid:" + id)}`)).json();
const holemap = (osm, { lat, lng, holes, name, cid }) => { CUR = osm; return call(`/api/holemap?lat=${lat}&lng=${lng}&holes=${holes}&course=${encodeURIComponent(name)}${cid ? `&cid=${cid}` : ""}&hv=1`); };
const LEG = [];
for (const c of CARDED) { const osm = J(`worker/fixtures/osm/${c.slug}.json`), card = J(`worker/fixtures/corpus_p12/p12_${c.slug}_card.json`);
  const m = await holemap(osm, { lat: c.lat, lng: c.lng, holes: 18, name: "Fixture " + c.slug });
  const tees = card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
  LEG.push({ ...c, short: c.slug.replace("legend_", ""), osm, tees, holes: (m.holes || []).slice().sort((a, b) => a.ref - b.ref) }); }
const G = (s) => LEG.find((x) => x.short === s);
ok(LEG.every((g) => g.holes.length === 18 && g.holes.every((h, i) => h.ref === i + 1 && (h.tees || []).length > 0)), "setup: four courses, 18 numbered holes each, a tee box mapped on every hole");
ok(ASSOC_ENGINE === 10, "the engine revision is 10: stored validation stamps made under the earlier rules are judged again");
const inp = (hs) => hs.map((h) => { const m = measureHole(h); return { tee: h.tee, green: h.greenC, len: m.lineYds ?? m.straightYds, par: Number.isFinite(h.par) ? h.par : null, ref: null }; });
const NINES = [[0, 9], [9, 18]];
const nineOf = (g, [lo, hi]) => g.holes.filter((h) => h.ref > lo && h.ref <= hi);
const nineCard = (t, [lo, hi], sc = 1) => t.holes.slice(lo, hi).map((h, i) => ({ num: i + 1, par: h.par, si: h.si, yards: Math.round(h.yards * sc) }));
const renum = (hs, lo) => hs.map((h) => ({ ...h, ref: h.ref - lo }));
const noBoxes = (hs) => hs.map((h) => { const c = { ...h }; delete c.tees; return c; });

// ------------------------------------------------------------------------------------------ A. inference
console.log("A. numbering inference with another course's ONE-tee card (numbers removed)");
{ let n = 0; const acc = []; const near = [];
  for (const a of LEG) for (const g of LEG) { if (a === g) continue; for (const t of a.tees) for (const an of NINES) for (const gn of NINES) { n++; const r = inferNumbering(inp(nineOf(g, gn)), nineCard(t, an));
    if (r.decisive) acc.push(`${a.short}/${t.name}[${an[0]}] on ${g.short}[${gn[0]}]`);
    if (r.routing && r.margin != null && r.margin >= 0.3 && r.meanFit <= 0.08) near.push(`${a.short}/${t.name}[${an[0]}] on ${g.short}[${gn[0]}]: margin ${r.margin}, fit ${r.meanFit}, ${r.routing.jumps} jumps, ${r.routing.excess} m`); } }
  console.log(`   ${n} wrong one-tee nine pairs; passed the margin and the fit: ${near.join(" · ") || "none"}`);
  ok(n === 324 && acc.length === 0, `no other course's one-tee nine-hole card numbers a nine (${acc.join(", ") || "0 of " + n})`);
  ok(near.length === 2, `two of them pass both the 0.30 margin and the 8% fit: only the routing test stops them (${near.length})`);
  const r = inferNumbering(inp(nineOf(G("merrill_hills"), [0, 9])), nineCard(G("bristlecone").tees.find((t) => t.name === "Blue"), [0, 9]));
  ok(!r.decisive && r.margin === 0.378 && r.meanFit === 0.063 && r.refs.every((x) => x === null), `Bristlecone's Blue front nine on Merrill Hills' front nine: margin ${r.margin} and fit ${r.meanFit} would pass, and nothing is numbered`);
  ok(r.routing.ok === false && r.routing.jumps === 1 && r.routing.excess === 74 && /not how the holes connect on the ground \(1 of 8 walks pass a much nearer tee; 74 m further than the nearest tee per hole, limit 60 m\)/.test(r.why), `because that numbering is not a routing (${r.why})`);
  const r2 = inferNumbering(inp(nineOf(G("brandybrook"), [0, 9])), nineCard(G("bergamont").tees.find((t) => t.name === "Blue"), [9, 18]));
  ok(!r2.decisive && r2.margin === 0.335 && r2.routing.jumps === 3 && r2.routing.excess === 166, `Bergamont's Blue back nine on Brandybrook's front nine: withheld (${r2.routing.jumps} jumps, ${r2.routing.excess} m)`);
  // the right card is still accepted, and its routing is measured
  let own = 0, ownOk = 0, worst = 0; for (const g of LEG) for (const gn of NINES) { own++; const hs = nineOf(g, gn); const r3 = inferNumbering(inp(hs), nineCard(g.tees[0], gn)); if (r3.decisive && r3.refs.every((x, i) => x === hs[i].ref - gn[0])) ownOk++; if (r3.routing && r3.routing.excess > worst) worst = r3.routing.excess; if (r3.routing && !r3.routing.ok) console.log("   own routing not ok:", g.short, gn[0], JSON.stringify(r3.routing)); }
  ok(own === 8 && ownOk === 7 && worst === 43, `a nine's own back-tee card still numbers it: ${ownOk} of ${own} accepted and right (the eighth is under the margin), true routings are at most ${worst} m per hole over the nearest tee`);
}

// ------------------------------------------------------------------------------------------ B. worker
console.log("B. through the worker");
const strip9 = (osm) => ({ ...osm, elements: osm.elements.filter((e) => !(e.tags && e.tags.golf === "hole" && Number(e.tags.ref) > 9)).map((e) => { if (!(e.tags && e.tags.golf === "hole")) return e; const t = { ...e.tags }; delete t.ref; delete t.name; return { ...e, tags: t }; }) });
{ const mh = G("merrill_hills"), blue = nineCard(G("bristlecone").tees.find((t) => t.name === "Blue"), [0, 9]);
  const rec = await up({ name: "RV1 Wrong Nine", where: "Fixture, WI", holes: blue, tees: [{ name: "Blue", holes: blue }], defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: mh.lat, lng: mh.lng });
  const m = await holemap(strip9(mh.osm), { lat: mh.lat, lng: mh.lng, holes: 9, name: "RV1 Wrong Nine", cid: rec.id });
  ok(m.available && m.holes.length === 9 && m.holes.every((h) => h.ref == null), `another course's nine-hole card in the catalog, Merrill Hills' front nine with its numbers removed: no hole is numbered (${(m.holes || []).map((h) => h.ref ?? "-").join()})`);
  ok(m.numbering && m.numbering.by === "withheld" && m.numbering.margin === 0.378 && /not how the holes connect on the ground/.test(m.numbering.why || ""), `the answer says why (${JSON.stringify(m.numbering)})`);
  ok(m.assoc && m.assoc.status === "unknown" && m.geoState === "incomplete" && m.validation && m.validation.banked === false, `it is incomplete and not validated (${m.assoc?.status}, ${m.geoState}, banked ${m.validation?.banked})`);
  await new Promise((r) => setTimeout(r, 300));
  ok((await stored(rec.id)).found !== true, "nothing is stored as that course's shared map");
  UP = false; const again = await holemap(strip9(mh.osm), { lat: mh.lat, lng: mh.lng, holes: 9, name: "RV1 Wrong Nine", cid: rec.id }); UP = true;
  ok(again.available === true && again.holes.every((h) => h.ref == null) && again.validation.banked === false && again.validation.stamp == null, `with the provider down the answer is the same unnumbered holes (rebuilt from the kept provider answer), not a banked map: stamp ${again.validation?.stamp}`);
  // the golfer's own card for a course the catalog does not know
  CUR = strip9(mh.osm); const p = await call("/api/holemap", { lat: mh.lat + 0.0004, lng: mh.lng, holes: 9, course: "RV1 Private Nine", card: blue, hv: 1 });
  ok(p.available && p.holes.every((h) => h.ref == null) && p.numbering && p.numbering.by === "withheld", `a golfer's own wrong card numbers nothing either (${(p.holes || []).map((h) => h.ref ?? "-").join()}, ${p.numbering?.by})`);
}

// ------------------------------------------------------------------------------------------ C. numbered from the card
console.log("C. a map numbered from a card is not validated by that card");
{ const g = G("bristlecone"), rows = cardFromRecord(g.tees[0].holes, g.tees);
  const plain = assocReport(g.holes, rows), self = assocReport(g.holes, rows, { numberedFromCard: true });
  ok(plain.status === "ok" && plain.validated === true && self.status === "review" && self.validated === false && guidanceWithheld(self, false) && self.issues.includes("the hole numbers were taken from this scorecard: its fit cannot also confirm them"), `the same holes and card: "${plain.status}" when the numbers are the map's own, "${self.status}" (never banked, and since WCA no distances shown) when the card chose them`);
  const wrong = assocReport(G("merrill_hills").holes, rows, { numberedFromCard: true });
  ok(wrong.status === "mismatch", "a mismatch stays a mismatch");
}

// ------------------------------------------------------------------------------------------ D. one-tee nines
console.log("D. ONE-tee nine-hole cards (hole numbers as mapped)");
const build = { catalog: (th, name) => cardFromRecord(th, [{ name, holes: th }]), selected: (th) => selectedTeeRows(th) };
{ for (const how of ["catalog", "selected"]) for (const boxes of [true, false]) { let n = 0; const okd = [], shown = [], guided = [];
    for (const a of LEG) for (const g of LEG) for (const an of NINES) for (const gn of NINES) { if (a === g && an[0] === gn[0]) continue; for (const t of a.tees) { n++; const hs = renum(nineOf(g, gn), gn[0]); const r = assocReport(boxes ? hs : noBoxes(hs), build[how](nineCard(t, an), t.name)); if (r.status === "ok") okd.push(`${a.short}[${an[0]}]/${t.name} on ${g.short}[${gn[0]}]`); if (r.status !== "mismatch") shown.push(1); if (!guidanceWithheld(r, false)) guided.push(1); } }
    console.log(`   ${how}, ${boxes ? "tee boxes" : "centrelines only"}: ${n} wrong nine pairs, "ok" ${okd.length}, not rejected ${shown.length}, given guidance ${guided.length}`);
    ok(guided.length === 0, `${how} / ${boxes ? "tee boxes" : "centrelines"}: WCA: none of the 378 gives a golfer distances (${guided.length})`);
    ok(n === 378 && okd.length === 0, `${how} / ${boxes ? "tee boxes" : "centrelines"}: no other nine's one-tee card is "ok" (${okd.slice(0, 4).join(", ") || "0 of 378"})`);
    ok(shown.length <= 10, `${how} / ${boxes ? "tee boxes" : "centrelines"}: at most 10 of 378 are not rejected outright ("review": never banked, never shown): ${shown.length}`); }
  const bg = G("bergamont").tees.find((t) => t.name === "Blue"), hs = renum(nineOf(G("bristlecone"), [9, 18]), 9);
  const r = assocReport(hs, build.catalog(nineCard(bg, [9, 18]), "Blue"));
  ok(r.status === "mismatch" && r.selTee.miss === 5 && r.selTee.match === 3 && r.issues.includes("the scorecard's yardage lies among the mapped tee positions and is the playing distance of none of them on 5 of 9 holes"), `Bergamont's Blue back nine on Bristlecone's back nine (it was "ok" and banked): ${r.status}: ${r.issues.join(" | ")}`);
  // own tees: the contradiction rule never fires, and a tee that is mapped is still "ok"
  let own = 0, contra = 0, maxMiss9 = 0, maxMiss18 = 0, backOk = 0;
  for (const g of LEG) for (const seg of [[0, 9], [9, 18], [0, 18]]) for (const t of g.tees) for (const how of ["catalog", "selected"]) { own++; const hs2 = renum(nineOf(g, seg), seg[0]); const r2 = assocReport(hs2, build[how](nineCard(t, seg), t.name));
    if (r2.issues.some((s) => /is the playing distance of none of them/.test(s))) contra++; if (seg[1] - seg[0] === 9) maxMiss9 = Math.max(maxMiss9, r2.selTee.miss); else maxMiss18 = Math.max(maxMiss18, r2.selTee.miss);
    if (t === g.tees[0] && seg[1] - seg[0] === 9 && r2.status === "ok") backOk++; }
  ok(own === 162 && contra === 0 && maxMiss9 === 2 && maxMiss18 === 3, `on its own course no tee is contradicted by the mapped tee positions (${contra} of ${own}; most holes missed: ${maxMiss9} of 9, ${maxMiss18} of 18; the rule needs 4 of 9, 8 of 18)`);
  // QA4 (engine 10) — a one-tee nine is "ok" only when that tee IS the mapped centreline on 6 of 9 holes (measured against
  // other courses' holes re-ordered to the map's par order: none reaches 6). Brandybrook's back tee is on 5 and 4 of 9.
  ok(backOk === 12, `a nine's own back tee is "ok" on 6 of the 8 nines, by either route (${backOk} of 16). QA4, stated cost: Brandybrook's two nines are not (its Black tee is within 8 yds of the mapped centreline on 5 and 4 of 9 holes, short of the proof; they are "review", withheld until verified)`);
  let m18 = 0, n18 = 0; for (const g of LEG) for (const t of g.tees) { n18++; if (assocReport(g.holes, selectedTeeRows(t.holes)).status === "mismatch") m18++; }
  ok(n18 === 27 && m18 === 0, `no own tee is rejected on its own eighteen (${m18} of ${n18})`);
}

// ------------------------------------------------------------------------------------------ E. far forward
console.log("E. a far-forward one-tee card");
{ const mh = renum(nineOf(G("merrill_hills"), [9, 18]), 9), orange = G("brandybrook").tees.find((t) => t.name === "Orange");
  const r = assocReport(mh, selectedTeeRows(nineCard(orange, [9, 18], 0.7)));
  ok(r.selTee.farForward === true && r.selTee.match === 0 && r.status === "mismatch" && guidanceWithheld(r, false) && r.issues.some((s) => /stands far forward of every mapped tee and 9 holes of par alone cannot tell this course from another/.test(s)), `Brandybrook's Orange back nine at 70% on Merrill Hills' back nine (it was "review", shown): ${r.status}, guidance withheld`);
  let n = 0, shown = 0; for (const boxes of [true, false]) for (const sc of [1, 0.9, 0.8, 0.7, 0.6, 0.5]) for (const a of LEG) for (const g of LEG) for (const an of NINES) for (const gn of NINES) { if (a === g && an[0] === gn[0]) continue; for (const t of a.tees) { const hs = renum(nineOf(g, gn), gn[0]); const r2 = assocReport(boxes ? hs : noBoxes(hs), selectedTeeRows(nineCard(t, an, sc))); if (r2.selTee && r2.selTee.farForward && !r2.selTee.follows) { n++; if (!guidanceWithheld(r2, false)) shown++; } } }
  ok(n > 500 && shown === 0, `no far-forward card of another nine is shown, real tees and tees scaled 0.5 to 0.9, with and without tee boxes (${shown} of ${n})`);
  // eighteen holes
  let o18 = 0, oShown = 0, w18 = 0, wShown = 0;
  for (const a of LEG) for (const g of LEG) for (const sc of [1, 0.6, 0.5]) for (const t of a.tees) { const r3 = assocReport(g.holes, selectedTeeRows(t.holes.map((h) => ({ ...h, yards: Math.round(h.yards * sc) })))); if (!(r3.selTee && r3.selTee.farForward && !r3.selTee.follows)) continue; if (a === g) { o18++; if (r3.status === "review" && !guidanceWithheld(r3, false) && holesToHold(r3).length === 0) oShown++; } else { w18++; if (!guidanceWithheld(r3, false)) wShown++; } }
  // QA4 (engine 10) — that was the par-tags proof, and par order alone establishes nothing: a tee whose yardages are the
  // distance of nothing mapped is not shown on its own course either (0 of 58), until a person verifies the map or the
  // catalog holds a card that prints a tee the map does carry. None is rejected: every one is "review".
  let oRej = 0; for (const g of LEG) for (const sc of [1, 0.6, 0.5]) for (const t of g.tees) { const r5 = assocReport(g.holes, selectedTeeRows(t.holes.map((h) => ({ ...h, yards: Math.round(h.yards * sc) })))); if (r5.selTee && r5.selTee.farForward && !r5.selTee.follows && r5.status === "mismatch") oRej++; }
  ok(o18 === 58 && oShown === 0 && oRej === 0, `on eighteen holes an own far-forward tee is no longer shown on the map's par tags (${oShown} of ${o18}; 43 before): withheld as "review", none rejected (${oRej})`);
  ok(w18 > 100 && wShown === 0, `and no other course's far-forward card is (${wShown} of ${w18})`);
  // the honest cost: a family tee on its OWN nine is withheld too; nine pars cannot tell it from the pairs above
  let f9 = 0, f9held = 0; for (const g of LEG) for (const gn of NINES) for (const t of g.tees) { const r4 = assocReport(renum(nineOf(g, gn), gn[0]), selectedTeeRows(nineCard(t, gn))); if (r4.selTee.farForward && !r4.selTee.follows) { f9++; if (guidanceWithheld(r4, false)) f9held++; } }
  ok(f9 === 7 && f9held === 7, `QA4: all ${f9} far-forward family-tee nines of the corpus are withheld on their own course too (${f9held}; 2 before): nine pars agreeing with the map's par tags is exactly what another course's card can do`);
}

await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
