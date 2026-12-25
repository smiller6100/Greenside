// GAP 1(c) — numbering inference, and the last wrong nine-vs-nine pairs.
//
// What is real and what is not, stated once:
//  * Sections A, B and E use the four Legend Clubs maps (real OpenStreetMap, worker/fixtures/osm) with their OFFICIAL
//    cards (worker/fixtures/corpus_p12). The OSM hole numbers are the ground truth: they are REMOVED before the engine
//    runs and used only to check the answer.
//  * Section C is SYNTHETIC geometry (generated here) that sets the margin exactly.
//  * Section D uses the real Eichenried map (three nines, each numbered 1-9, no labels). NO official card was reachable
//    for it: the cards there are SYNTHETIC, built from the mapped lengths of one candidate loop. They prove the
//    mechanism (the card chooses, on a margin, or it does not); they say nothing about which loop is really which nine.
//  * Royal Nairobi (16 holes, none numbered) has no card at all: it stays unnumbered, as before.
//
// The rule under test (src/lib/holeAssoc.ts, inferNumbering / pickLoopByCard): a numbering is accepted only when it is
// the cheapest, the next different numbering costs at least NUM_MARGIN (0.30) more, and it is within NUM_FIT_MAX (8%)
// of the card's yardages per hole. Otherwise nothing is numbered and the measured margin goes to the Mapping Center.
//
// Run: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//      npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
//      node worker/gap1_numbering_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ENG from "../assoc_bundle.mjs";
const { inferNumbering, pickLoopByCard, measureHole, assocReport, cardFromRecord, geoMeters, NUM_MARGIN, NUM_FIT_MAX, NUM_MAX_GAPS, TEE_UNFOLLOWED, teeFits, ASSOC_ENGINE } = ENG;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("GAP1 numbering inference (decisive margin) + wrong nine-vs-nine pairs");
ok(NUM_MARGIN === 0.3 && NUM_FIT_MAX === 0.08 && NUM_MAX_GAPS === 3 && TEE_UNFOLLOWED === 0.3 && ASSOC_ENGINE === 10, "the constants under test: margin 0.30, fit 8% per hole, at most 3 unmapped holes, unfollowed at 30%; engine revision 10");

const CARDED = [{ slug: "legend_merrill_hills", lat: 42.9834, lng: -88.2921 }, { slug: "legend_brandybrook", lat: 43.0066, lng: -88.3513 }, { slug: "legend_bristlecone", lat: 43.1141, lng: -88.3225 }, { slug: "legend_bergamont", lat: 42.9181, lng: -89.4094 }];
let CUR = null; const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, process.env.GAP1_BUNDLE || "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }); return new Response("unavailable", { status: 503 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 1; const base = "http://127.0.0.1:8787";
const get = async (p, h = {}) => { const r = await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...h } }); let j = {}; try { j = await r.json(); } catch { /* */ } j._status = r.status; return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const holemap = (osm, { lat, lng, holes, name, cid }) => { CUR = osm; return get(`/api/holemap?lat=${lat}&lng=${lng}&holes=${holes}&course=${encodeURIComponent(name)}${cid ? `&cid=${cid}` : ""}&hv=1`); };
const LEG = [];
for (const c of CARDED) { const osm = J(`worker/fixtures/osm/${c.slug}.json`), card = J(`worker/fixtures/corpus_p12/p12_${c.slug}_card.json`);
  const m = await holemap(osm, { lat: c.lat, lng: c.lng, holes: 18, name: "Fixture " + c.slug });
  const tees = card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
  const rows = cardFromRecord(tees[0].holes, tees);
  LEG.push({ ...c, short: c.slug.replace("legend_", ""), osm, tees, rows, card: rows.map((r) => ({ num: r.num, par: r.par, yards: r.yardsMax ?? r.yards })), holes: (m.holes || []).slice().sort((a, b) => a.ref - b.ref) }); }
ok(LEG.every((g) => g.holes.length === 18 && g.holes.map((h) => h.ref).join() === Array.from({ length: 18 }, (_, i) => i + 1).join()), "setup: the worker's parser gives each course its 18 numbered holes (the ground truth)");
// the engine's input with the numbers REMOVED (keep: numbers left on the map)
const inp = (hs, keep = []) => hs.map((h) => { const m = measureHole(h); return { tee: h.tee, green: h.greenC, len: m.lineYds ?? m.straightYds, par: Number.isFinite(h.par) ? h.par : null, ref: keep.includes(h.ref) ? h.ref : null }; });
const right = (r, hs) => (r.bestRefs || []).filter((x, i) => x === hs[i].ref).length;
const line = (label, r, hs) => console.log(`   ${label}: ${r.decisive ? "ACCEPTED" : "withheld"} · margin ${r.margin ?? "-"} (needed ${r.need ?? NUM_MARGIN}) · ${r.meanFit != null ? (r.meanFit * 100).toFixed(1) + "% off the card per hole" : "no fit"}${r.bestRefs ? ` · cheapest numbering is the true one on ${right(r, hs)} of ${hs.length}` : ""}${r.why ? ` · ${r.why}` : ""}`);

// ------------------------------------------------------------------------------------------ A. own card, numbers removed
console.log("A. OFFICIAL card on its own course, every hole number removed");
{ const R = LEG.map((g) => { const r = inferNumbering(inp(g.holes), g.card); line(g.short, r, g.holes); return r; });
  ok(R.every((r, i) => right(r, LEG[i].holes) === 18 && r.complete), "on all four courses the cheapest numbering IS the true one, 18 of 18, and the search ran to the end");
  ok(R.map((r) => r.margin).join() === "0.257,0.535,0.65,0.522", `measured margins: Merrill Hills 0.257, Brandybrook 0.535, Bristlecone 0.65, Bergamont 0.522 (${R.map((r) => r.margin).join()})`);
  ok(R.map((r) => r.decisive).join() === "false,true,true,true", "three are accepted; Merrill Hills is WITHHELD although its cheapest numbering is right: 0.257 is under the 0.30 margin, and the rule is not bent to pass it");
  ok(R[0].refs.every((x) => x === null) && /margin 0\.26, needed 0\.30/.test(R[0].why), `a withheld result numbers nothing and says why (${R[0].why})`);
  ok(R.slice(1).every((r, i) => r.refs.join() === LEG[i + 1].holes.map((h) => h.ref).join()), "an accepted result returns exactly the true numbers");
  ok(R.every((r) => r.meanFit <= 0.03), `the right course is within 3% of its card per hole (${R.map((r) => r.meanFit).join(", ")})`);
  // nine by nine, holes not mapped, numbers already there
  let nineOk = 0, nineHeld = []; for (const g of LEG) for (const [lo, hi, nm] of [[0, 9, "front"], [9, 18, "back"]]) { const hs = g.holes.filter((h) => h.ref > lo && h.ref <= hi); const r = inferNumbering(inp(hs), g.card.slice(lo, hi)); if (r.decisive && right(r, hs) === 9) nineOk++; else nineHeld.push(`${g.short} ${nm} (margin ${r.margin}, true ${right(r, hs)}/9)`); }
  console.log(`   own nines: ${nineOk} of 8 accepted and right; withheld: ${nineHeld.join("; ") || "none"}`);
  ok(nineOk === 7 && nineHeld.length === 1 && /^merrill_hills back \(margin 0\.257, true 9\/9\)$/.test(nineHeld[0]), "seven of eight own nines are accepted and right; the eighth (Merrill Hills back, margin 0.257) is withheld");
  const pins = LEG.map((g) => inferNumbering(inp(g.holes, [1, 10]), g.card));
  ok(pins.every((r, i) => right(r, LEG[i].holes) === 18) && pins.map((r) => r.decisive).join() === "false,true,true,true" && pins[1].margin >= 0.535, `numbers already on the map are kept and never lower the margin (holes 1 and 10 numbered: ${pins.map((r) => r.margin).join(", ")})`);
  const drop = LEG.map((g) => { const hs = g.holes.filter((h) => h.ref !== 7 && h.ref !== 13); const r = inferNumbering(inp(hs), g.card); line(`${g.short}, holes 7 and 13 not mapped`, r, hs); return { r, hs }; });
  ok(drop.every((d) => !d.r.decisive || right(d.r, d.hs) === 16) && drop.filter((d) => d.r.decisive).length === 2, "with two holes not mapped: two courses are still accepted (16 of 16 right), two are withheld (margin too small, or the search too large to finish) — never a wrong acceptance");
  ok(inferNumbering(inp(LEG[2].holes.filter((h) => h.ref > 4)), LEG[2].card).why === "4 of the card's 18 holes are not mapped: too few to fix the order", "more than three unmapped holes: not attempted");
}

// ------------------------------------------------------------------------------------------ B. wrong cards
console.log("B. a card that is not these holes' card");
{ let n = 0; const acc = []; const why = {};
  for (const a of LEG) for (const g of LEG) { if (a === g) continue; n++; const r = inferNumbering(inp(g.holes), a.card); if (r.decisive) acc.push(`${a.short} on ${g.short}`); const k = /cut short/.test(r.why) ? "search cut short" : /fits the card/.test(r.why) ? "no numbering can fit" : /closest any numbering/.test(r.why) ? "fit over 8%" : "other"; why[k] = (why[k] || 0) + 1; }
  console.log(`   another course's OFFICIAL card (${n} pairs): accepted ${acc.length}; reasons withheld: ${JSON.stringify(why)}`);
  ok(n === 12 && acc.length === 0, `no wrong course's card numbers a course (${acc.join(", ") || "0 of 12"})`);
  let m = 0; const acc9 = []; const rows = [];
  for (const g of LEG) for (const [lo, hi, nm] of [[0, 9, "front"], [9, 18, "back"]]) { m++; const other = g.holes.filter((h) => !(h.ref > lo && h.ref <= hi)); const r = inferNumbering(inp(other), g.card.slice(lo, hi)); if (r.decisive) acc9.push(`${g.short} ${nm}`); rows.push(`${g.short} ${nm} card on the other nine: margin ${r.margin ?? "-"}, fit ${r.meanFit ?? "-"}`); }
  console.log("   the SAME course's other nine:\n     " + rows.join("\n     "));
  ok(m === 8 && acc9.length === 0, `a nine's card never numbers the other nine of the same course (${acc9.join(", ") || "0 of 8"})`);
  const bg = LEG[3], r = inferNumbering(inp(bg.holes.filter((h) => h.ref > 9)), bg.card.slice(0, 9));
  ok(!r.decisive && r.meanFit === 0.077 && r.margin === 0.033, `the margin is what stops the closest case: Bergamont's front card fits its back nine to 7.7% (inside the 8% limit) but another numbering is only 0.033 away (${r.margin})`);
}

// ------------------------------------------------------------------------------------------ C. the margin, exactly
console.log("C. the margin on SYNTHETIC geometry");
{ const O = [43, -88], P = (e, nn) => [O[0] + nn / 111320, O[1] + e / (111320 * Math.cos(O[0] * Math.PI / 180))];
  // six holes in a row, each 300 m long, 50 m between a green and the next tee; holes 3 and 4 are the SAME length on the card
  const mk = (shift) => Array.from({ length: 6 }, (_, k) => { const x = k * 350 + (k === 3 ? shift : 0); return { tee: P(x, 0), green: P(x + 300, 0), len: 328, par: null, ref: null }; });
  const card = [1, 2, 3, 4, 5, 6].map((n) => ({ num: n, par: 4, yards: 328 }));
  const a = inferNumbering(mk(0), card);
  ok(a.decisive && a.refs.join() === "1,2,3,4,5,6" && a.best === 0.25, `equal lengths, a clear line of play: routing alone numbers them (five 50 m walks = ${a.best}; margin ${a.margin})`);
  // two identical holes side by side, both starting where hole 2 ends and both ending where hole 5 starts: nothing separates them
  // (120 m par 3s here: walking 120 m back from one twin's green to the other's tee is still a routing, see numRouting)
  const S3 = (x) => ({ tee: P(x, 0), green: P(x + 120, 0), len: 131, par: null, ref: null });
  const twin = [S3(0), S3(170), S3(340), S3(340), S3(510), S3(680)], cardT = card.map((c) => ({ ...c, yards: 131 }));
  const b = inferNumbering(twin, cardT);
  ok(!b.decisive && b.margin === 0 && b.refs.every((x) => x === null), `two mapped holes that are the same in every respect: margin 0, nothing numbered (${b.why})`);
  // yardage breaks the tie only when it is worth the margin: the twins' card yardages differ by d%
  const tie = (d) => { const hs = twin.map((h) => ({ ...h })); hs[3].len = Math.round(131 * (1 + d)); const cd = cardT.map((c) => ({ ...c })); cd[3].yards = Math.round(131 * (1 + d)); return inferNumbering(hs, cd); };
  const t10 = tie(0.10), t20 = tie(0.20);
  ok(!t10.decisive && t10.margin < NUM_MARGIN && t20.decisive && t20.margin >= NUM_MARGIN && t20.refs[2] === 3 && t20.refs[3] === 4, `the twins told apart by yardage: 10% apart is not enough (margin ${t10.margin}), 20% apart is (margin ${t20.margin}: each of the two holes would be about 20% off if swapped)`);
  const pinned = twin.map((h, i) => ({ ...h, ref: i === 3 ? 4 : null })); const pz = inferNumbering(pinned, cardT);
  ok(pz.decisive && pz.refs.join() === "1,2,3,4,5,6", "a number already on one twin settles it");
  // where play starts (clubhouse / mapped first tee): six equal holes round a ring can be numbered from any of them
  // (margin 0). A known start settles it only when the next candidate first tee is far enough away to be worth the margin.
  { const ring = (R) => Array.from({ length: 6 }, (_, k) => { const a0 = (k * 60) * Math.PI / 180, a1 = (k * 60 + 54) * Math.PI / 180; return { tee: P(R * Math.cos(a0), R * Math.sin(a0)), green: P(R * Math.cos(a1), R * Math.sin(a1)), len: 328, par: null, ref: null }; });
    const small = ring(350), big = ring(800); const n0 = inferNumbering(big, card), s1 = inferNumbering(small, card, { start: small[2].tee }), s2 = inferNumbering(big, card, { start: big[2].tee });
    ok(!n0.decisive && n0.margin === 0, "a ring of equal holes with no known start: margin 0, nothing numbered");
    ok(!s1.decisive && s1.margin === 0.175 && s1.bestRefs.join() === "5,6,1,2,3,4" && s1.refs.every((x) => x === null), `a start point 350 m from the next candidate first tee: the cheapest numbering starts there but the margin is ${s1.margin}, so it is withheld`);
    ok(s2.decisive && s2.margin === 0.4 && s2.refs.join() === "5,6,1,2,3,4", `a start point 800 m from the next candidate first tee: accepted on margin ${s2.margin}, hole 1 is the one that starts there`); }
  // ROUTING must agree by itself: the same two twins as 300 m holes are a 300 m walk back past the next tee (50 m away)
  { const B3 = (x) => ({ tee: P(x, 0), green: P(x + 300, 0), len: 328, par: null, ref: null }); const far = [B3(0), B3(350), B3(700), B3(700), B3(1050), B3(1400)];
    far[3].len = Math.round(328 * 1.2); const cd = card.map((c) => ({ ...c })); cd[3].yards = Math.round(328 * 1.2); const r = inferNumbering(far, cd);
    ok(!r.decisive && r.margin >= NUM_MARGIN && r.meanFit === 0 && r.routing.ok === false && r.routing.jumps === 1 && r.refs.every((x) => x === null) && /not how the holes connect on the ground/.test(r.why), `a numbering the card fits exactly and on a full margin (${r.margin}) is still withheld when it is not a routing: ${r.why}`); }
  ok(a.routing.ok === true && a.routing.jumps === 0 && a.routing.excess === 0 && a.routing.links === 5, "the clear line of play is a routing: five links, none passing a nearer tee");
  ok(inferNumbering(mk(0), card.map((c) => ({ ...c, yards: 250 }))).why === "the closest any numbering comes to the card's yardages is 31.2% per hole (limit 8%)", "a card 31% away from every hole is refused before any search");
}

// ------------------------------------------------------------------------------------------ D. unlabelled adjacent nines
console.log("D. unlabelled adjacent nines (real OpenStreetMap: Eichenried; SYNTHETIC cards — no official card was reachable)");
const EI = J("worker/fixtures/osm/eichenried_de.json");
{ const W = EI.elements.filter((e) => e.type === "way" && e.tags && e.tags.golf === "hole").map((w) => ({ id: w.id, num: parseInt(w.tags.ref), line: w.geometry.map((p) => [p.lat, p.lon]) }));
  const yds = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += geoMeters(l[i - 1], l[i]) * 1.0936133; return Math.round(s); };
  const its = W.map((w) => ({ num: w.num, tee: w.line[0], green: w.line[w.line.length - 1], len: yds(w.line), par: null }));
  // follow one loop greedily from each hole 1 (nearest next tee): three candidate loops
  const loops = its.map((x, i) => i).filter((i) => its[i].num === 1).map((s) => { const c = [s]; for (let v = 2; v <= 9; v++) { const last = its[c[c.length - 1]]; const nx = its.map((x, i) => i).filter((i) => its[i].num === v).sort((a, b) => geoMeters(last.green, its[a].tee) - geoMeters(last.green, its[b].tee))[0]; c.push(nx); } return c; });
  ok(W.length === 27 && loops.length === 3, "27 hole ways, three holes of every number 1-9, none labelled");
  const cardOf = (c) => c.map((i, k) => ({ num: k + 1, par: null, yards: its[i].len }));
  const res = loops.map((c) => pickLoopByCard(its, cardOf(c)));
  res.forEach((r, k) => console.log(`   SYNTHETIC card of candidate loop ${k + 1} (${loops[k].map((i) => its[i].len).join(" ")}): ${r.decisive ? "ACCEPTED" : "withheld"} · margin ${r.margin} (needed ${r.need}) · picks ${r.pick.join() === loops[k].join() ? "that loop" : "OTHER holes"}`));
  // MEASURED RESULT, not the hoped one: even a card that is exactly one candidate loop's yardages does not reach the margin
  // here. The cheapest choice is that loop each time, but another choice of holes is only 0.13-0.25 away (two of the
  // candidate loops run through the same last three holes, and several holes of equal number are of similar length).
  ok(res.every((r, k) => r.pick.join() === loops[k].join()), "each card's cheapest choice is the loop it was built from");
  ok(res.map((r) => r.margin).join() === "0.246,0.151,0.133" && res.every((r) => !r.decisive && r.refs.every((x) => x === null)), `but none reaches the 0.30 margin (${res.map((r) => r.margin).join(", ")}): Eichenried stays WITHHELD even with a card — it needs a person (loop assignment in the workspace) or labels in OpenStreetMap`);
  // the mechanism does accept when the evidence is there: SYNTHETIC, two nines side by side whose holes 5 start where either hole 4 ends
  { const O = [48, 11], P = (e, nn) => [O[0] + nn / 111320, O[1] + e / (111320 * Math.cos(O[0] * Math.PI / 180))];
    const nine = (y0, lens) => lens.map((L, k) => { const x = k * 420; const yy = k === 3 || k === 4 ? 0 : y0; return { num: k + 1, tee: P(x, k === 4 ? 0 : yy), green: P(x + L, k === 3 ? 0 : yy), len: Math.round(L * 1.0936133), par: null }; });
    const A = nine(300, [300, 150, 380, 430, 480, 160, 350, 400, 310]), B = nine(-300, [340, 420, 170, 260, 140, 390, 470, 180, 360]); const all = [...A, ...B];
    const rA = pickLoopByCard(all, A.map((h) => ({ num: h.num, par: null, yards: h.len }))), rB = pickLoopByCard(all, B.map((h) => ({ num: h.num, par: null, yards: h.len }))), rN = pickLoopByCard(all, A.map((h) => ({ num: h.num, par: null, yards: null })));
    ok(!rN.decisive && rN.margin < NUM_MARGIN, `SYNTHETIC crossing nines, no yardages: routing cannot separate them (margin ${rN.margin})`);
    ok(rA.decisive && rA.pick.join() === "0,1,2,3,4,5,6,7,8" && rB.decisive && rB.pick.join() === "9,10,11,12,13,14,15,16,17" && rA.margin >= NUM_MARGIN && rB.margin >= NUM_MARGIN, `SYNTHETIC crossing nines, each nine's card: its own nine is chosen whole, on margins ${rA.margin} and ${rB.margin}`); }
  // a card that fits no loop, and a card that cannot tell two loops apart
  const flat = pickLoopByCard(its, Array.from({ length: 9 }, (_, k) => ({ num: k + 1, par: null, yards: 600 })));
  ok(!flat.decisive && flat.pick.length === 0, `a card no mapped hole can be: nothing chosen (${flat.why})`);
  const noYards = pickLoopByCard(its, Array.from({ length: 9 }, (_, k) => ({ num: k + 1, par: null, yards: null })));
  console.log(`   a card with NO yardages (routing alone): margin ${noYards.margin} (needed ${noYards.need}) -> ${noYards.decisive ? "ACCEPTED" : "withheld"}`);
  ok(!noYards.decisive && noYards.margin < NUM_MARGIN, "with no yardages only routing is left, and routing is what could not separate these loops: withheld, as before");
}

// ------------------------------------------------------------------------------------------ E. through the worker
console.log("E. through the worker (catalog card, live map, Mapping Center)");
const strip = (osm) => ({ ...osm, elements: osm.elements.map((e) => { if (!(e.tags && e.tags.golf === "hole")) return e; const t = { ...e.tags }; delete t.ref; delete t.name; return { ...e, tags: t }; }) });
const adm = async (p) => (await mf.dispatchFetch(base + p, { headers: { "x-admin-key": "K" } })).json();
const official = (g, name, d = 0) => { const tt = g.tees.map((t) => ({ name: t.name, holes: t.holes })); return up({ name, where: "Fixture, WI", holes: tt[0].holes, tees: tt, defaultTee: tt[0].name, source: "provider", coordSrc: "provider", lat: g.lat + d, lng: g.lng }); };
{ const g = LEG[2]; const rec = await official(g, "GAP1 Numbered By Card");
  const bare = await holemap(strip(g.osm), { lat: g.lat, lng: g.lng, holes: 18, name: "GAP1 No Card Here" });
  ok(bare.available && bare.holes.length === 18 && bare.holes.every((h) => h.ref == null) && !bare.numbering, "with no card the holes stay unnumbered (nothing to number from, nothing recorded)");
  const m = await holemap(strip(g.osm), { lat: g.lat, lng: g.lng, holes: 18, name: "GAP1 Numbered By Card", cid: rec.id });
  const truth = new Map(g.holes.map((h) => [h.tee.join(), h.ref]));
  ok(m.available && m.holes.length === 18 && m.holes.every((h) => truth.get(h.tee.join()) === h.ref), `Bristlecone with its numbers removed and its OFFICIAL card in the catalog: all 18 holes get their true numbers (${(m.holes || []).map((h) => h.ref).join()})`);
  ok(m.numbering && m.numbering.by === "card" && m.numbering.margin === 0.65 && m.numbering.need === 0.3 && m.numbering.holes === 18, `the answer says how it was numbered and on what margin (${JSON.stringify(m.numbering)})`);
  // REVIEW 1 — the numbers were chosen to fit this card, so the fit to this card cannot also validate them: it is
  // "review", it is not banked for everyone, and a person is asked to confirm it.
  // WCA — and a map that is not positively validated gives golfers no distances: the numbered holes are in the answer
  // (the mapping workspace draws them), its guidance is withheld as "unvalidated".
  ok(m.assoc && m.assoc.status === "review" && m.assoc.validated === false && m.guidance === "withheld" && m.guidanceWhy === "unvalidated" && m.assoc.issues.includes("the hole numbers were taken from this scorecard: its fit cannot also confirm them"), `the same card cannot also validate it, and no distances are shown from it (${m.assoc?.status}, guidance ${m.guidance}/${m.guidanceWhy}: ${(m.assoc?.issues || []).join(" | ")})`);
  await new Promise((r) => setTimeout(r, 300));
  const savedN = await (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent("cid:" + rec.id)}`)).json();
  ok(m.validation && m.validation.banked === false && savedN.found !== true, `and it is NOT banked as the course's shared map (banked ${m.validation?.banked}, stored ${savedN.found})`);
  { let t1 = []; const lst = async () => { const l = await adm(`/api/admin/courses/mapcenter?status=active&id=${rec.id}&limit=50`); return (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((hh) => hh.tasks))); };
    for (let t = Date.now(); Date.now() - t < 8000;) { t1 = await lst(); if (t1.some((x) => x.code === "hole-unnumbered")) break; await new Promise((r) => setTimeout(r, 40)); }
    const tk = t1.find((x) => x.code === "hole-unnumbered");
    ok(!!tk && /18 mapped holes have no hole number in the source: the numbers shown were taken from the scorecard \(margin 0\.65, needed 0\.3\) and stay unconfirmed until a person verifies the map/.test(tk.detail || ""), `a Mapping Center task asks a person to confirm the numbers (${tk ? tk.detail : "no task: " + t1.map((x) => x.code).join()})`); }
  // Merrill Hills: the cheapest numbering is right but the margin is 0.257 -> withheld, and the task says so
  const h = LEG[0]; const rec2 = await official(h, "GAP1 Not Decisive");
  const w = await holemap(strip(h.osm), { lat: h.lat, lng: h.lng, holes: 18, name: "GAP1 Not Decisive", cid: rec2.id });
  ok(w.available && w.holes.every((x) => x.ref == null) && w.numbering && w.numbering.by === "withheld" && w.numbering.margin === 0.257, `Merrill Hills (margin 0.257): nothing is numbered (${JSON.stringify(w.numbering)})`);
  console.log(`   Merrill Hills through the worker: geoState ${w.geoState}, guidance ${w.guidance ?? "-"}, assoc ${w.assoc?.status}, issues ${(w.assoc?.issues || []).join(" | ").slice(0, 200)}`);
  ok(w.geoState === "incomplete" && w.assoc && w.assoc.status === "unknown" && w.assoc.issues[0] === "18 mapped holes have no hole number", `it is reported as incomplete and not validated: no hole of it can be shown as a numbered hole (${w.geoState}, ${w.assoc?.status})`);
  const tasks = async () => { const l = await adm(`/api/admin/courses/mapcenter?status=active&id=${rec2.id}&limit=50`); return (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((hh) => hh.tasks))); };
  let all = []; for (let t = Date.now(); Date.now() - t < 8000;) { all = await tasks(); if (all.some((t2) => t2.code === "hole-unnumbered")) break; await new Promise((r) => setTimeout(r, 40)); }
  const task = all.find((t2) => t2.code === "hole-unnumbered");
  ok(!!task && /18 mapped holes have no hole number; the scorecard did not settle the numbering \(margin 0\.257, needed 0\.3\): another numbering fits nearly as well/.test(task.detail || ""), `the Mapping Center task carries the measured margin (${task ? task.detail : "no task: " + all.map((t2) => t2.code).join()})`);
}
{ // the Eichenried nines through the parser, SYNTHETIC nine-hole card in the catalog
  const W = EI.elements.filter((e) => e.type === "way" && e.tags && e.tags.golf === "hole"); const c0 = EI.elements.find((e) => e.tags && e.tags.leisure === "golf_course" && /Eichenried/.test(e.tags.name || "") && !/Open 9/.test(e.tags.name));
  const g0 = c0.geometry || []; const at = [g0.reduce((s, p) => s + p.lat, 0) / g0.length, g0.reduce((s, p) => s + p.lon, 0) / g0.length];
  const before = await holemap(EI, { lat: at[0], lng: at[1], holes: 9, name: "Golfclub München Eichenried" });
  ok(before.ambiguous && before.ambiguous.why === "loops cannot be told apart" && before.guidance === "withheld", "Eichenried with no card: still ambiguous and withheld (unchanged)");
  const yds = (w) => { let s = 0; for (let i = 1; i < w.geometry.length; i++) s += geoMeters([w.geometry[i - 1].lat, w.geometry[i - 1].lon], [w.geometry[i].lat, w.geometry[i].lon]) * 1.0936133; return Math.round(s); };
  // the loop whose every step routing found clear (ways whose green-to-next-tee walk is under 100 m all the way round)
  const first = W.filter((w) => w.tags.ref === "1"); const chain = (s) => { const c = [s]; for (let v = 2; v <= 9; v++) { const l = c[c.length - 1], e = l.geometry[l.geometry.length - 1]; c.push(W.filter((w) => w.tags.ref === String(v)).sort((a, b) => geoMeters([e.lat, e.lon], [a.geometry[0].lat, a.geometry[0].lon]) - geoMeters([e.lat, e.lon], [b.geometry[0].lat, b.geometry[0].lon]))[0]); } return c; };
  const loop = chain(first[0]); const holes9 = loop.map((w, k) => ({ num: k + 1, par: yds(w) < 250 ? 3 : yds(w) < 470 ? 4 : 5, si: k + 1, yards: yds(w) }));
  const rec = await up({ name: "GAP1 SYNTHETIC Nine", where: "Eichenried, DE", holes: holes9, tees: [{ name: "Yellow", holes: holes9 }], defaultTee: "Yellow", source: "provider", coordSrc: "provider", lat: at[0], lng: at[1] });
  const m = await holemap(EI, { lat: at[0], lng: at[1], holes: 9, name: "GAP1 SYNTHETIC Nine", cid: rec.id });
  const ids = new Set(loop.map((w) => w.geometry[0].lat + "," + w.geometry[0].lon));
  console.log(`   Eichenried with a SYNTHETIC nine-hole card: guidance ${m.guidance} · ${m.available ? `${m.holes.length} holes ${m.holes.map((h) => h.ref).join()}` : "unavailable"} · ambiguous ${m.ambiguous ? m.ambiguous.why : "no"} · numbering ${JSON.stringify(m.numbering || null)} · assoc ${m.assoc?.status}`);
  void ids;
  ok(m.available && m.ambiguous && m.ambiguous.why === "loops cannot be told apart" && m.guidance === "withheld", "with a SYNTHETIC card that is one loop's yardages, Eichenried is STILL ambiguous and withheld: the card did not reach the margin");
  ok(m.numbering && m.numbering.by === "withheld" && m.numbering.how === "loop" && m.numbering.margin === 0.246 && m.numbering.need === 0.3, `and the answer records the measured margin (${JSON.stringify(m.numbering)})`);
  ok(m.assoc && m.assoc.status === "ok", `the first-of-each-number holes do FIT that card (${m.assoc?.status}) — which is exactly why the fit alone is not allowed to release them: before this change this case was served with guidance`);
}
{ // Royal Nairobi: 16 holes, none numbered, no card anywhere
  const rn = J("worker/fixtures/osm/royal_nairobi_ke.json"); const m = await holemap(rn, { lat: -1.3090, lng: 36.8020, holes: 18, name: "Royal Nairobi Golf Club" });
  console.log(`   Royal Nairobi, no card: ${m.available ? `${m.holes.length} holes, ${m.holes.filter((h) => h.ref == null).length} unnumbered` : "unavailable " + (m.detail || m.reason)}`);
  ok(m.available && m.holes.length === 16 && m.holes.every((h) => h.ref == null) && !m.numbering, "Royal Nairobi (no card exists): 16 holes, all still unnumbered — unchanged, nothing invented");
}

// ------------------------------------------------------------------------------------------ F. wrong nine-vs-nine pairs
console.log("F. wrong nine-vs-nine pairs on centrelines alone");
{ const linesOnly = (hs) => hs.map((h) => ({ ref: h.ref, line: h.line })); const own = [], wrong = [], miss = [];
  for (const a of LEG) for (const g of LEG) for (const [lo, hi] of [[0, 9], [9, 18], [0, 18]]) for (const mode of ["lines", "boxes"]) { const rows = a.rows.slice(lo, hi), hs0 = g.holes.filter((h) => h.ref > lo && h.ref <= hi), hs = mode === "lines" ? linesOnly(hs0) : hs0;
    const L = rows.map((c) => { const m = measureHole(hs.find((h) => h.ref === c.num)); return m.lineYds ?? m.straightYds; }); const tf = teeFits(L, rows); const mo = Math.min(...tf.map((t) => t.off / t.n)); const st = assocReport(hs, rows).status;
    if (a === g) { own.push(mo); if (st !== "ok") miss.push(`OWN ${a.short} ${lo}-${hi} ${mode}: ${st}`); } else { wrong.push(mo); if (st !== "mismatch") miss.push(`WRONG ${a.short}/${g.short} ${lo}-${hi} ${mode}: ${st}`); } }
  console.log(`   share of holes off the closest printed tee — own course: at most ${(Math.max(...own) * 100).toFixed(0)}% (${own.length} comparisons); another course or nine: at least ${(Math.min(...wrong) * 100).toFixed(0)}% (${wrong.length} comparisons); the rule is ${TEE_UNFOLLOWED * 100}%`);
  ok(own.length === 24 && wrong.length === 72 && Math.max(...own) <= 0.06 && Math.min(...wrong) >= 0.44, "measured gap: own cards 0-6% of holes off the closest tee, wrong cards 44% or more; the 30% rule sits between with room on both sides");
  // QA4 (engine 10) — the positive proofs were re-measured against other courses' holes re-ordered to the map's par
  // order (worker/qa4_parorder_test.mjs). Every wrong comparison is still a mismatch and every own one "ok", except
  // Brandybrook's two nines with their tee boxes REMOVED: no printed tee is the centreline itself on 6 of 9 holes there
  // (5 and 4), so they are "review" (withheld until verified, never rejected). With tee boxes they are "ok".
  ok(miss.join("; ") === "OWN brandybrook 0-9 lines: review; OWN brandybrook 9-18 lines: review", `every wrong comparison is a mismatch and every own one "ok" (94 of 96), nines and eighteens, centrelines alone and with tee boxes; the two exceptions are own nines on centrelines alone, "review" (${miss.join("; ")})`);
}

await mf.dispose();
console.log(`GAP1 numbering: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
