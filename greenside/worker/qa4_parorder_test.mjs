// QA4 — PAR ORDER ALONE MUST NOT ESTABLISH PHYSICAL COURSE IDENTITY.
// Independent verification of engine 9 showed that its "par-tags" proof validated any scorecard whose par order equals
// the map's par tags: with ANOTHER course's real holes re-ordered to the map's par order, most pairings were shown.
// Owner ruling: par order alone must not establish identity. Engine 10 (src/lib/holeAssoc.ts assocProof):
//   - par agreement is a NECESSARY condition of every proof and is sufficient for none;
//   - positive validation rests on the card's printed yardages being the playing distances MEASURED on this map;
//   - a card that prints no usable yardage is shown only when the identity of the ground is established independently
//     (name + place + one whole course, with every par tag agreeing; or an administrator's own choice);
//   - everything else is withheld ("review"), scoring untouched, ONE Mapping Center task per course and layout.
// Real data only: every OpenStreetMap fixture (worker/fixtures/osm) and the four OFFICIAL Legend Clubs cards.
//   A. the adversarial corpus, before and after: wrong pairings shown (target and result: zero in every set)
//   B. own-card pairings shown / withheld, and which legitimate pairings became withheld
//   C. identity evidence through the worker: own courses, every wrong name-and-place pairing, a geocoded coordinate
//   D. a pars-only card that nothing identifies: withheld, one Mapping Center task, shown once a person verifies
//   E. club displays: a rejected map is never drawn; an unvalidated one only when it is clearly this course's ground
// Run: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//      npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
//      npx esbuild worker/displayCourse.ts --bundle --format=esm --outfile=displaycourse_bundle.mjs --log-level=error
//      node worker/qa4_parorder_test.mjs     (QA4_ASSOC=<bundle of an earlier engine> prints the same table BEFORE)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const BEFORE = !!process.env.QA4_ASSOC;
const ENG = await import(process.env.QA4_ASSOC ? resolve(process.env.QA4_ASSOC) : join(ROOT, "assoc_bundle.mjs"));
const { assocReport, cardFromRecord, selectedTeeRows, guidanceWithheld, measureHole, ASSOC_ENGINE } = ENG;
const DISP = await import(join(ROOT, "displaycourse_bundle.mjs"));
const shownBy = (r) => !guidanceWithheld(r, false);
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log(`QA4: par order alone must not establish course identity (engine ${ASSOC_ENGINE}${BEFORE ? ", BEFORE: measurement only" : ""})`);

let CUR = null; const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }); return new Response("unavailable", { status: 503 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 1; const base = "http://127.0.0.1:8787";
const call = async (p, body, admin = false) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.${100 + Math.floor(ip / 250) % 150}.${ip++ % 250 + 1}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } j._status = r.status; return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const until = async (fn, ms = 8000) => { for (let t = Date.now(); Date.now() - t < ms;) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 40)); } return null; };
const tasks = async (id, status = "active") => ((await call(`/api/admin/courses/mapcenter?status=${status}&id=${id}&limit=100`, null, true)).courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks.map((t) => ({ ...t, layout: x.layout ?? null })))));

// ---- the corpus: every fixture's map as the worker builds it, and the four official cards
const centre = (osm) => { const p = []; for (const e of osm.elements || []) { if (e.type === "node" && e.lat != null) p.push([e.lat, e.lon]); else if (e.geometry) for (const g of e.geometry) p.push([g.lat, g.lon]); } return p.length ? { lat: p.reduce((a, x) => a + x[0], 0) / p.length, lng: p.reduce((a, x) => a + x[1], 0) / p.length } : null; };
const MAPS = [];
for (const f of readdirSync(join(ROOT, "worker/fixtures/osm")).filter((x) => x.endsWith(".json")).sort()) { const osm = J("worker/fixtures/osm/" + f), at = centre(osm); if (!at) continue;
  CUR = osm; const m = await call(`/api/holemap?lat=${at.lat}&lng=${at.lng}&holes=18&course=${encodeURIComponent("Fixture " + f)}&hv=1`);
  MAPS.push({ slug: f.replace(".json", ""), osm, at, map: m }); }
const CARDED = ["legend_merrill_hills", "legend_brandybrook", "legend_bristlecone", "legend_bergamont"];
const CARDS = CARDED.map((slug) => { const card = J(`worker/fixtures/corpus_p12/p12_${slug}_card.json`); return { slug, tees: card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) })) }; });
const SEGS = [[0, 18], [0, 9], [9, 18]];
const GEOS = []; // every complete 18 and nine, numbered as mapped (a back nine renumbered 1-9)
for (const m of MAPS) { const hs = (m.map.holes || []).filter((h) => h.ref != null); for (const seg of SEGS) { const s = hs.filter((h) => h.ref > seg[0] && h.ref <= seg[1]); if (s.length === seg[1] - seg[0] && new Set(s.map((h) => h.ref)).size === s.length) GEOS.push({ slug: m.slug, seg, holes: s.map((h) => ({ ...h, ref: h.ref - seg[0] })).sort((a, b) => a.ref - b.ref) }); } }
const TAGGED = GEOS.filter((g) => g.holes.every((h) => Number.isFinite(h.par) && h.q)); // the par order of the map is known on every hole
const noBoxes = (hs) => hs.map((h) => { const c = { ...h }; delete c.tees; return c; });
ok(MAPS.length === 28 && GEOS.length === 61 && TAGGED.length === 53, `setup: ${MAPS.length} fixtures, ${GEOS.length} complete mapped 18s and nines, ${TAGGED.length} of them with a par tag on every hole`);
if (!BEFORE) ok(ASSOC_ENGINE === 12, `the engine revision is 12 (${ASSOC_ENGINE}): verdicts stored under engine 10 are judged again`);

// ------------------------------------------------------------------------------------------ A. the adversarial corpus
// For every mapped 18 / nine with a full par order, and every official card of ANOTHER course: that course's real holes
// (par, stroke index and every tee's yardage, kept together) re-ordered so that the card's pars equal the map's par tags
// hole for hole. Five orders per pairing (the card's own order first-fit, and four seeded shuffles). Sets:
//   other-course          drawn from the other course's eighteen holes
//   same-facility         the OTHER nine of the SAME course, re-ordered the same way (nine-hole maps)
//   kinds                 multi (the whole official card), catalog1 (one tee as a catalog card), selected (one tee as a
//                         golfer's device sends it), scaled (that tee at 50-90%: a forward tee on no card), parsOnly
//   with the tee boxes as mapped ("boxes") and with centrelines only ("lines")
// YARD-OPTIMISED is a stress bound, not a real card: an oracle that also sorts the other course's holes, within each
// par, to match the mapped LENGTHS as closely as they can be matched. It is reported and pinned, not required to be zero.
console.log("A. another course's real holes, re-ordered to the map's par order");
const T = {}; const bump = (k, r) => { const t = (T[k] = T[k] || { n: 0, shown: 0, kinds: {} }); t.n++; if (shownBy(r)) { t.shown++; const kd = r.proof ? r.proof.kind : "unproven"; t.kinds[kd] = (t.kinds[kd] || 0) + 1; } };
const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const shuffle = (a, r) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
const reorder = (pars, srcPars, order) => { const used = new Set(), out = []; for (const p of pars) { const i = order.find((k) => !used.has(k) && srcPars[k] === p); if (i == null) return null; used.add(i); out.push(i); } return out; };
const lenOf = (h) => measureHole(h).lineYds;
const optimise = (g, srcPars, srcY) => { const pars = g.holes.map((h) => h.par); const out = new Array(pars.length).fill(null);
  for (const p of [...new Set(pars)]) { const mi = pars.map((x, i) => (x === p ? i : -1)).filter((i) => i >= 0).sort((a, b) => lenOf(g.holes[a]) - lenOf(g.holes[b])); const si = srcPars.map((x, i) => (x === p ? i : -1)).filter((i) => i >= 0).sort((a, b) => srcY[a] - srcY[b]); if (si.length < mi.length) return null;
    let bw = 0, bc = Infinity; for (let w = 0; w + mi.length <= si.length; w++) { let c = 0; mi.forEach((m, k) => (c += Math.abs(lenOf(g.holes[m]) - srcY[si[w + k]]))); if (c < bc) { bc = c; bw = w; } } mi.forEach((m, k) => (out[m] = si[bw + k])); } return out; };
const kindsRun = (set, hs, tees) => { // tees: [{ name, holes }] already re-ordered and numbered 1..n
  bump(`${set} multi`, assocReport(hs, cardFromRecord(tees[0].holes, tees)));
  for (const t of tees) { bump(`${set} catalog1`, assocReport(hs, cardFromRecord(t.holes, [{ name: t.name, holes: t.holes }]))); bump(`${set} selected`, assocReport(hs, selectedTeeRows(t.holes)));
    for (const sc of [0.9, 0.8, 0.7, 0.6, 0.5]) bump(`${set} scaled`, assocReport(hs, selectedTeeRows(t.holes.map((h) => ({ ...h, yards: Math.round(h.yards * sc) }))))); }
  bump(`${set} parsOnly`, assocReport(hs, cardFromRecord(tees[0].holes.map((h) => ({ num: h.num, par: h.par, si: h.si })), null))); };
for (const g of TAGGED) { const pars = g.holes.map((h) => h.par);
  for (const c of CARDS) { const same = c.slug === g.slug; const pools = [];
    if (!same) pools.push({ set: "other-course", idx: [...Array(18).keys()] }); else if (g.holes.length === 9) pools.push({ set: "same-facility", idx: g.seg[0] === 0 ? [9, 10, 11, 12, 13, 14, 15, 16, 17] : [0, 1, 2, 3, 4, 5, 6, 7, 8] });
    for (const P of pools) { const srcPars = P.idx.map((i) => c.tees[0].holes[i].par); const orders = [P.idx.map((_, k) => k)]; for (const s of [11, 23, 37, 51]) orders.push(shuffle(P.idx.map((_, k) => k), rng(s + g.holes.length)));
      for (const boxes of [true, false]) { const hs = boxes ? g.holes : noBoxes(g.holes); const sfx = ` ${g.holes.length} ${boxes ? "boxes" : "lines"}`; const seen = new Set();
        for (const o of orders) { const pick = reorder(pars, srcPars, o); if (!pick || seen.has(pick.join())) continue; seen.add(pick.join());
          kindsRun(`${P.set} reordered${sfx}`, hs, c.tees.map((t) => ({ name: t.name, holes: pick.map((k, i) => ({ ...t.holes[P.idx[k]], num: i + 1 })) }))); }
        const op = optimise(g, srcPars, P.idx.map((i) => c.tees[0].holes[i].yards));
        if (op) kindsRun(`${P.set} YARD-OPTIMISED${sfx}`, hs, c.tees.map((t) => ({ name: t.name, holes: op.map((k, i) => ({ ...t.holes[P.idx[k]], num: i + 1 })) }))); } } } }
const sum = (re) => Object.entries(T).filter(([k]) => re.test(k)).reduce((a, [, v]) => ({ n: a.n + v.n, shown: a.shown + v.shown }), { n: 0, shown: 0 });
{ const rows = [["other-course reordered", /^other-course reordered /], ["same-facility reordered", /^same-facility reordered /]];
  console.log("   wrong pairings SHOWN with guidance, by set (kind x holes x geometry):");
  for (const k of Object.keys(T).filter((x) => / reordered /.test(x)).sort()) console.log(`     ${k.padEnd(46)} ${String(T[k].shown).padStart(6)} of ${String(T[k].n).padStart(6)}  ${T[k].shown ? JSON.stringify(T[k].kinds) : ""}`);
  for (const [nm, re] of rows) for (const kind of ["multi", "catalog1", "selected", "scaled", "parsOnly"]) { const v = sum(new RegExp(re.source + ".*" + kind + "$")); if (!BEFORE) ok(v.n > 0 && v.shown === 0, `${nm}, ${kind}: no wrong pairing is shown (${v.shown} of ${v.n})`); }
  const all = sum(/ reordered /), oth = sum(/^other-course reordered /), fac = sum(/^same-facility reordered /), opt = sum(/YARD-OPTIMISED/);
  console.log(`   TOTAL re-ordered wrong pairings shown: ${all.shown} of ${all.n} (other course ${oth.shown} of ${oth.n}; same facility, other nine ${fac.shown} of ${fac.n})`);
  console.log(`   stress bound, yardage-optimised oracle: ${opt.shown} of ${opt.n}`);
  // BEFORE (engine 9, development 537c86c; QA4_ASSOC=<that engine's bundle> prints it with this same harness):
  //   re-ordered wrong pairings shown 51,235 of 76,250 (other course 49,514 of 73,840; same facility 1,721 of 2,410);
  //     other course: multi 569/1,500, catalog1 3,008/10,120, selected 4,704/10,120, scaled 39,733/50,600, parsOnly 1,500/1,500
  //     same facility: multi 38/50, catalog1 140/330, selected 188/330, scaled 1,305/1,650, parsOnly 50/50
  //   by proof: par-tags 50,651, tee-sequence 293, tee-positions 291. Yardage-optimised oracle: 12,093 of 15,250.
  if (!BEFORE) { ok(all.n === 76250 && all.shown === 0, `every adversarial set: ${all.shown} of ${all.n} wrong pairings shown (51,235 under engine 9)`);
    ok(oth.n === 73840 && fac.n === 2410, `the sets are the measured ones: other course ${oth.n}, same facility ${fac.n}`);
    ok(opt.n === 15250 && opt.shown <= 14, `stress bound (an oracle that also sorts the other course's holes to the mapped lengths, which no real card does): ${opt.shown} of ${opt.n} (12,093 under engine 9); all on nine holes, by "tee-line"`);
    ok(Object.entries(T).filter(([k]) => /YARD-OPTIMISED 18 /.test(k)).every(([, v]) => v.shown === 0), "and none of those on eighteen holes"); } }

// ------------------------------------------------------------------------------------------ B. own cards
console.log("B. a course's own card on its own map");
const O = {}; const HELD = [];
{ const part = (t, [lo, hi]) => t.holes.slice(lo, hi).map((h, i) => ({ ...h, num: i + 1 }));
  const b2 = (k, r) => { const t = (O[k] = O[k] || { n: 0, shown: 0, kinds: {} }); t.n++; if (shownBy(r)) { t.shown++; const kd = r.proof ? r.proof.kind : "unproven"; t.kinds[kd] = (t.kinds[kd] || 0) + 1; } };
  for (const c of CARDS) for (const g of GEOS) { if (g.slug !== c.slug) continue; for (const boxes of [true, false]) { const hs = boxes ? g.holes : noBoxes(g.holes); const set = `${g.holes.length} ${boxes ? "boxes" : "lines"}`; const tees = c.tees.map((t) => ({ name: t.name, holes: part(t, g.seg) }));
    const rm = assocReport(hs, cardFromRecord(tees[0].holes, tees)); b2(`multi ${set}`, rm); if (!shownBy(rm)) HELD.push(`multi ${c.slug.replace("legend_", "")}[${g.seg}] ${boxes ? "boxes" : "lines"}`);
    for (const t of tees) { const r2 = assocReport(hs, selectedTeeRows(t.holes)); b2(`one-tee ${set}`, r2); b2(`catalog one-tee ${set}`, assocReport(hs, cardFromRecord(t.holes, [t])));
      const far = r2.selTee && r2.selTee.farForward && !r2.selTee.follows; if (far) b2(`far-forward ${set}`, r2); if (r2.status === "mismatch" && !far) HELD.push(`REJECTED ${c.slug}[${g.seg}]/${t.name}`); }
    b2(`pars-only ${set}`, assocReport(hs, cardFromRecord(tees[0].holes.map((h) => ({ num: h.num, par: h.par, si: h.si })), null))); } }
  for (const k of Object.keys(O).sort()) console.log(`     ${k.padEnd(28)} shown ${String(O[k].shown).padStart(3)} of ${String(O[k].n).padStart(3)}  ${JSON.stringify(O[k].kinds)}`);
  const g = (k) => `${O[k].shown}/${O[k].n}`;
  if (!BEFORE) {
    // engine 9, same harness: multi 4/4 8/8 4/4 8/8; one-tee (18 boxes, 9 boxes, 18 lines, 9 lines) 24/27 44/54 24/27 41/54;
    // far-forward 3/4 (18), 5/7 (9); pars-only 3/4 (18), 6/8 (9), every one of those on the "par-tags" proof
    ok(g("multi 18 boxes") === "4/4" && g("multi 9 boxes") === "8/8" && g("multi 18 lines") === "4/4", `the OFFICIAL multi-tee card is shown on every own eighteen and nine as mapped, and on every eighteen with centrelines only (${g("multi 18 boxes")}, ${g("multi 9 boxes")}, ${g("multi 18 lines")})`);
    ok(g("multi 9 lines") === "6/8" && HELD.filter((x) => /^multi/.test(x)).join("; ") === "multi brandybrook[0,9] lines; multi brandybrook[9,18] lines", `withheld, legitimate: the official card on a nine whose tee boxes are NOT mapped, where no printed tee is the centreline itself on 6 of 9 holes (${g("multi 9 lines")}: ${HELD.filter((x) => /^multi/.test(x)).join("; ")})`);
    ok(g("one-tee 18 boxes") === "8/27" && g("one-tee 18 lines") === "7/27" && g("one-tee 9 boxes") === "6/54" && g("one-tee 9 lines") === "6/54", `ONE tee alone: eighteen ${g("one-tee 18 boxes")} (lines ${g("one-tee 18 lines")}), nines ${g("one-tee 9 boxes")} (lines ${g("one-tee 9 lines")}); 24/27, 24/27, 44/54, 41/54 under engine 9`);
    ok(g("catalog one-tee 18 boxes") === g("one-tee 18 boxes") && g("catalog one-tee 9 boxes") === g("one-tee 9 boxes"), "the same tee as a catalog card or as a golfer's selected tee: the same answer");
    ok(O["far-forward 18 boxes"].shown === 0 && O["far-forward 9 boxes"].shown === 0 && O["far-forward 9 boxes"].n === 7, `far-forward (family) tees: none shown on its own course (eighteen 0 of ${O["far-forward 18 boxes"].n}, nines 0 of ${O["far-forward 9 boxes"].n}); 5 of the 7 nines were shown on par tags before`);
    ok(O["pars-only 18 boxes"].shown === 0 && O["pars-only 9 boxes"].shown === 0, `the official PARS with no yardage: not shown by the card itself (0 of ${O["pars-only 18 boxes"].n}, 0 of ${O["pars-only 9 boxes"].n}); see C for what identity evidence adds`);
    ok(!HELD.some((x) => /^REJECTED/.test(x) && !/Orange|Teal|Green/.test(x)), `no own tee that is not far forward is REJECTED: what is not validated is "review" (${HELD.filter((x) => /^REJECTED/.test(x)).join(", ") || "none"})`); } }
if (BEFORE) { await mf.dispose(); console.log("(measurement only: the worker and display sections need the current engine)"); console.log(`${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0); }

// ------------------------------------------------------------------------------------------ C. identity evidence
// A catalog course whose card prints PARS ONLY (the map's own par tags, so par agrees on every hole), under the name of
// its OpenStreetMap boundary, at a coordinate the catalog did not derive from the name.
console.log("C. identity evidence (name + place + one whole course), pars-only cards, through the worker");
const NAMED = MAPS.filter((m) => m.map.available && m.map.osmName && (m.map.holes || []).length >= 9);
const parCard = (m) => m.map.holes.filter((h) => h.ref != null && Number.isFinite(h.par)).sort((a, b) => a.ref - b.ref).map((h) => ({ num: h.ref, par: h.par, si: h.ref }));
const hm = async (c, m, n, extra = "") => { CUR = m.osm; return call(`/api/holemap?lat=${m.at.lat}&lng=${m.at.lng}&holes=${n}&course=x&cid=${c.id}&hv=1${extra}`); };
{ let own = 0, ownShown = 0; const ownList = [], notList = [];
  for (const m of NAMED) { const card = parCard(m); if (card.length < 9 || card.length !== m.map.holes.length) { notList.push(`${m.slug}: no full par order`); continue; }
    const c = await up({ name: m.map.osmName, where: "QA4 own", holes: card, source: "provider", coordSrc: "provider", lat: m.at.lat, lng: m.at.lng });
    const r = await hm(c, m, card.length); own++;
    if (r.available && !r.guidance && r.assoc && r.assoc.proof === "identity" && r.assoc.validated === true) { ownShown++; ownList.push(m.slug); } else notList.push(`${m.slug}: ${r.available ? `${r.guidance || "shown"}/${r.guidanceWhy || r.assoc?.proof}${r.ambiguous ? " (several loops)" : r.idev && r.idev.single === false ? " (more than one course mapped here)" : ""}` : "no map"}`); }
  console.log(`   own course, own name, own place, pars only: shown on identity evidence ${ownShown} of ${own}`); console.log(`     not shown: ${notList.join("; ")}`);
  ok(own === 21 && ownShown === 15 && CARDED.every((s) => ownList.includes(s)) && ownList.includes("marquette_gc"), `a single, whole, uniquely named course at the catalog's place with every par tag equal to its card is shown without yardages: ${ownShown} of ${own} (${ownList.join(", ")})`);
  ok(notList.every((x) => /no full par order|several loops|more than one course mapped here/.test(x)), "the others have no complete par order on the map, or more than one course or loop is mapped on that ground: never shown on identity, withheld until verified");
  const full18 = NAMED.filter((m) => parCard(m).length === m.map.holes.length);
  // the same pars under a name the map does not carry (what every wrong-nine fixture is): no identity, withheld
  const MH = MAPS.find((m) => m.slug === "legend_merrill_hills");
  const other = await up({ name: "Somewhere Else Golf Club", where: "QA4 no name", holes: parCard(MH), source: "provider", coordSrc: "provider", lat: MH.at.lat, lng: MH.at.lng });
  const ro = await hm(other, MH, 18);
  ok(ro.available && ro.guidance === "withheld" && ro.guidanceWhy === "unvalidated" && ro.assoc.status === "review" && /prints no yardages, and par alone cannot tell this course from another/.test(ro.assoc.issues.join(" | ")), `every par agrees, the place is right, the NAME is not the map's: withheld (${ro.guidance}/${ro.guidanceWhy}): par order alone establishes nothing`);
  // a coordinate that was itself derived from the name cannot confirm the name
  const geo = await up({ name: MH.map.osmName, where: "QA4 geocoded", holes: parCard(MH), source: "provider", coordSrc: "geocode", lat: MH.at.lat + 0.0004, lng: MH.at.lng });
  const rg = await hm(geo, MH, 18);
  ok(rg.available && rg.guidance === "withheld" && rg.guidanceWhy === "unvalidated", `the right name, a coordinate the catalog got by GEOCODING the name: no identity evidence, withheld (${rg.guidance}/${rg.guidanceWhy})`);
  // a client cannot bring identity evidence of its own: the request's card is never judged with it
  CUR = MH.osm; const priv = await call("/api/holemap", { lat: MH.at.lat, lng: MH.at.lng, holes: 18, course: MH.map.osmName, card: parCard(MH), hv: 1 });
  ok(priv.available && priv.guidance === "withheld", `a request with no catalog identity that names the course and sends its pars: withheld (${priv.guidance}/${priv.guidanceWhy})`);
  // ------------------------------------------------------------------------------------------ D. the Mapping Center
  console.log("D. unresolved: one Mapping Center task, raised by itself, closed by a person's verification");
  const t1 = await until(async () => { const t = (await tasks(other.id)).filter((x) => x.code === "map-unvalidated"); return t.length ? t : null; }) || [];
  ok(t1.length === 1 && t1[0].severity === "block" && !t1[0].hole && /prints no yardages, and par alone cannot tell this course from another/.test(t1[0].detail || ""), `one blocking task for the course, raised by the golfer's own request, saying why (${t1.length}: ${t1[0] ? t1[0].detail : ""})`);
  for (let i = 0; i < 3; i++) await hm(other, MH, 18); await new Promise((r) => setTimeout(r, 300));
  const t2 = (await tasks(other.id)).filter((x) => x.code === "map-unvalidated");
  ok(t2.length === 1 && t2[0].id === t1[0]?.id, "more requests do not add tasks");
  const okC = full18.find((m) => m.slug === "legend_merrill_hills"); const mine = await up({ name: okC.map.osmName, where: "QA4 own", holes: parCard(okC), source: "provider", coordSrc: "provider", lat: okC.at.lat, lng: okC.at.lng });
  ok((await tasks(mine.id)).every((x) => x.code !== "map-unvalidated"), "the course shown on identity evidence has no such task");
  const mv = await call(`/api/admin/courses/mapview?id=${other.id}`, null, true);
  ok(mv.ok && (mv.issues || []).some((x) => x.code === "map-unvalidated") && !(mv.issues || []).some((x) => x.code === "course-mismatch"), "the administrator's view says the same: awaiting verification, not a mismatch");
  // (the withheld map is not banked; the administrator takes the OpenStreetMap course in the workspace, which is the
  //  person's decision that ties the ground to the course: shown from then on, task closed)
  const oc = (await call(`/api/admin/courses/osmcourses?id=${other.id}`, null, true)).courses || [];
  const pick = oc.find((x) => x.name === MH.map.osmName);
  const use = pick ? await call("/api/admin/courses/mapedit", { id: other.id, baseVersion: 0, useOsm: { osmId: pick.osmId, sig: pick.sig }, reason: "this is the course: checked against the club's own course guide (test)" }, true) : { ok: false };
  const after = await hm(other, MH, 18, "&_=2");
  ok(use.ok === true && after.available && !after.guidance && after.assoc.proof === "identity" && after.holes.every((h) => !h.held), `an administrator chooses the OpenStreetMap course for it (audited): golfers are shown distances (${use.error || after.guidance || after.assoc?.proof})`);
  const done = await until(async () => (await tasks(other.id, "resolved")).find((x) => x.id === t1[0]?.id) || null);
  ok(!!done && (await tasks(other.id)).every((x) => x.code !== "map-unvalidated"), `and the task closes by itself (${done && done.resolution})`);
  // the adversary: the SAME catalog record (name and pars of course A) placed at course B. Name, place and pars must all hold.
  // (run last: each of these raises its own Mapping Center task, and the catalog caps new tasks per hour)
  console.log("C2. another course's name and pars at this course's place");
  let wrong = 0, wrongShown = 0, sameName = 0; const leak = [];
  for (const A of full18) for (const B of full18) { if (A === B || parCard(A).length !== parCard(B).length) continue;
    const sn = A.map.osmName === B.map.osmName; if (sn) sameName++;
    const c = await up({ name: A.map.osmName, where: `QA4 ${A.slug} at ${B.slug}`, holes: parCard(A), source: "provider", coordSrc: "provider", lat: B.at.lat, lng: B.at.lng });
    const r = await hm(c, B, parCard(A).length); wrong++; if (r.available && !r.guidance) { wrongShown++; leak.push(`${A.slug} at ${B.slug}`); } }
  ok(wrong > 150 && wrongShown === 0, `another course's name and pars at this course's place: shown ${wrongShown} of ${wrong} (${leak.slice(0, 3).join(", ") || "none"})`);
  ok(sameName === 2, `including the two courses that SHARE a name (Timber Ridge Golf Club, Michigan and Wisconsin): each one's record at the other's place has the name and the place, and is still not shown, because its pars are not that ground's (${sameName} pairings)`);
}

// ------------------------------------------------------------------------------------------ E. club displays
console.log("E. what a club display may draw");
{ const { displayStateOf, displayDrawsUnvalidated, projectDisplayMap } = DISP; const MH = MAPS.find((m) => m.slug === "legend_merrill_hills");
  const served = (extra) => ({ available: true, holes: MH.map.holes, osmName: MH.map.osmName, ...extra }); const st = (s, name) => displayStateOf(s, projectDisplayMap(s, 18), name);
  ok(st(served({ assoc: { status: "ok", validated: true, fails: 0 } }), "Anything") === "mapped", "a validated map is drawn");
  ok(st(served({ guidance: "withheld", guidanceWhy: "mismatch", assoc: { status: "mismatch", fails: 6 } }), MH.map.osmName) === "checking", "a map the scorecard REJECTS is never drawn, whatever it is called");
  ok(st(served({ guidance: "withheld", guidanceWhy: "ambiguous", ambiguous: { dup: [1] } }), MH.map.osmName) === "checking", "nor one that blends several courses");
  ok(st(served({ guidance: "withheld", guidanceWhy: "unvalidated", assoc: { status: "review", validated: false, fails: 0 } }), MH.map.osmName) === "mapped", "an unvalidated map whose source names this very course, nothing measured against it: drawn (a drawing carries no distance)");
  ok(st(served({ guidance: "withheld", guidanceWhy: "unvalidated", assoc: { status: "review", validated: false, fails: 0 } }), "Somewhere Else Golf Club") === "checking", "an unvalidated map whose source names ANOTHER course: not drawn, the display says the map is being checked");
  ok(st(served({ guidance: "withheld", guidanceWhy: "unvalidated", assoc: { status: "review", validated: false, fails: 0 } }), MH.map.osmName + " North") === "checking", "nor where the source's name is only PART of the course's name (the other eighteen of the same club)");
  ok(st(served({ guidance: "withheld", guidanceWhy: "unvalidated", assoc: { status: "review", validated: false, fails: 1 } }), MH.map.osmName) === "checking", "nor where a mapped hole fails its scorecard row");
  ok(st({ ...served({ guidance: "withheld", guidanceWhy: "unvalidated" }), osmName: undefined }, MH.map.osmName) === "checking" && displayDrawsUnvalidated({ osmName: "" }, "") === false, "nor a map with no source name (drawn by hand, or holes with no named boundary)");
  ok(st(served({ guidance: "withheld", guidanceWhy: "unvalidated", numbering: { by: "card" } }), MH.map.osmName) === "checking", "nor one whose hole numbers were taken from the scorecard");
  // a map an administrator saved under this course's own record (no source name at all: drawn by a person)
  const adminMap = { available: true, holes: MH.map.holes, guidance: "withheld", guidanceWhy: "unvalidated", assoc: { status: "review", validated: false, fails: 0 } };
  ok(displayStateOf(adminMap, projectDisplayMap(adminMap, 18), "Any Golf Club", true) === "mapped" && displayStateOf(adminMap, projectDisplayMap(adminMap, 18), "Any Golf Club", false) === "checking", "an unvalidated map an administrator saved under this course's own record is drawn; the same geometry from an automatic source with no name is not");
  ok(displayStateOf({ ...adminMap, guidanceWhy: "mismatch", assoc: { status: "mismatch", fails: 5 } }, projectDisplayMap(adminMap, 18), "Any Golf Club", true) === "checking" && displayDrawsUnvalidated({ ...adminMap, assoc: { status: "review", fails: 2 } }, "Any Golf Club", true) === false, "and never when the scorecard rejects it or a mapped hole fails its row, whoever saved it");
}

await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
