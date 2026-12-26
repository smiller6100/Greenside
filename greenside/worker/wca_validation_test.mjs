// WCA — a wrong course / nine association must not give a golfer GPS guidance.
// Owner ruling: "review" (not rejected) is not proof of geographic accuracy. Guidance is shown only from a map that a
// person verified or that the scorecard POSITIVELY validates (src/lib/holeAssoc.ts assocProof); everything short of
// that is withheld ("Hole map awaiting verification. Scoring is unaffected."), scoring is untouched, and ONE Mapping
// Center task per course + layout is raised that closes only on positive validation or verification.
// Real data only: every OpenStreetMap fixture in worker/fixtures/osm (28 files, 26 with a map) and the four
// OFFICIAL Legend Clubs cards (corpus_p12). No course is named in the engine; the names here are fixtures.
//   A. the measurement: own-card pairings shown / withheld, wrong pairings shown (target and result: zero)
//   B. the three proofs, and what does not count as one
//   C. through the worker: a wrong nine that the earlier engine called "ok" and banked
//   D. the Mapping Center task: one per course + layout, closes on positive validation, closes on verification
//   E. stored stamps made under the earlier engine are judged again
// Run: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//      npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
//      node worker/wca_validation_test.mjs          (WCA_ASSOC=<bundle of an earlier engine> shows the counts before)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const ENG = await import(join(ROOT, process.env.WCA_ASSOC || "assoc_bundle.mjs"));
const { assocReport, cardFromRecord, selectedTeeRows, guidanceWithheld, validationCurrent, geoSigOf, ASSOC_ENGINE } = ENG;
const shownBy = (r) => !guidanceWithheld(r, false);
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("WCA: positive validation before any GPS guidance");

let CUR = null; const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, process.env.WCA_BUNDLE || "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: CUR ? CUR.elements : [] }), { headers: { "content-type": "application/json" } }); return new Response("unavailable", { status: 503 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready; let ip = 1; const base = "http://127.0.0.1:8787";
const call = async (p, body, admin = false) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.${100 + Math.floor(ip / 250)}.${ip++ % 250 + 1}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } j._status = r.status; return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const stored = async (id) => (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent("cid:" + id)}&adopt=0`)).json();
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
const noBoxes = (hs) => hs.map((h) => { const c = { ...h }; delete c.tees; return c; });
const part = (t, [lo, hi], sc = 1) => t.holes.slice(lo, hi).map((h, i) => ({ num: i + 1, par: h.par, si: h.si, yards: Math.round(h.yards * sc) }));
const geoOf = (slug, seg) => GEOS.find((g) => g.slug === slug && g.seg[0] === seg[0] && g.seg[1] === seg[1]);
ok(MAPS.length === 28 && MAPS.filter((m) => m.map.available).length === 26 && GEOS.length === 61 && CARDED.every((s) => geoOf(s, [0, 18]).holes.every((h) => (h.tees || []).length > 0 && h.q && Number.isFinite(h.par))), `setup: ${MAPS.length} fixtures, ${GEOS.length} complete mapped 18s and nines; the four carded courses have a tee box and a par tag on every hole`);
ok(ASSOC_ENGINE === 11, `the engine revision is 11 (${ASSOC_ENGINE}): stored stamps made under the earlier rules are judged again`);

// ------------------------------------------------------------------------------------------ A. the measurement
console.log("A. the whole fixture corpus: what is shown");
const T = {}; const WRONG_SHOWN = [], OWN_HELD = [];
{ const bump = (k, shown) => { T[k] = T[k] || { n: 0, shown: 0 }; T[k].n++; if (shown) T[k].shown++; };
  for (const c of CARDS) for (const g of GEOS) for (const cs of SEGS) { if (cs[1] - cs[0] !== g.holes.length) continue; const own = c.slug === g.slug && cs[0] === g.seg[0];
    for (const boxes of [true, false]) { const hs = boxes ? g.holes : noBoxes(g.holes);
      const run = (kind, rows, label) => { const r = assocReport(hs, rows), shown = shownBy(r); bump(`${own ? "own" : "wrong"} ${kind} ${g.holes.length} ${boxes ? "boxes" : "lines"}`, shown);
        if (!own && shown) WRONG_SHOWN.push(`${label} on ${g.slug}[${g.seg}] ${boxes ? "" : "(lines) "}${r.status}`); if (own && !shown && kind !== "scaled") OWN_HELD.push(`${kind} ${label}${boxes ? "" : " (lines)"}`); };
      const full = c.tees.map((t) => ({ name: t.name, holes: part(t, cs) }));
      run("multi", cardFromRecord(full[0].holes, full), `${c.slug}[${cs}]/all`);
      for (const t of c.tees) { run("catalog1", cardFromRecord(part(t, cs), [{ name: t.name, holes: part(t, cs) }]), `${c.slug}[${cs}]/${t.name}`); run("selected", selectedTeeRows(part(t, cs)), `${c.slug}[${cs}]/${t.name}`);
        for (const sc of [0.9, 0.8, 0.7, 0.6, 0.5]) run("scaled", selectedTeeRows(part(t, cs, sc)), `${c.slug}[${cs}]/${t.name}x${sc}`); } } }
  for (const k of Object.keys(T).sort()) console.log(`   ${k.padEnd(28)} shown ${String(T[k].shown).padStart(4)} of ${T[k].n}`);
  const sum = (re) => Object.entries(T).filter(([k]) => re.test(k)).reduce((a, [, v]) => ({ n: a.n + v.n, shown: a.shown + v.shown }), { n: 0, shown: 0 });
  const wr = sum(/^wrong (multi|catalog1|selected) /), ws = sum(/^wrong scaled /);
  // (measured at 92690e7, engine 8, with this same harness: 194 of the 11,716 real wrong pairings were shown, 4 of them
  //  as "ok" and so banked for everyone, and 352 of the 27,270 scaled ones; WCA_ASSOC=<that bundle> prints it)
  ok(wr.n === 11716 && wr.shown === 0, `no wrong pairing of a real scorecard is shown with guidance: ${wr.shown} of ${wr.n} (multi-tee, catalog one-tee and selected-tee cards; 18s and nines; with and without tee boxes) ${WRONG_SHOWN.slice(0, 3).join(" · ")}`);
  ok(ws.n === 27270 && ws.shown === 0, `nor of a tee scaled to 50-90% (a forward tee that is not on any card): ${ws.shown} of ${ws.n}`);
  const g = (k) => `${T[k].shown}/${T[k].n}`;
  // QA4 (engine 10): the proofs now hold against other courses' holes re-ordered to the map's par order (see
  // worker/qa4_parorder_test.mjs). The fixtures as mapped (tee boxes): every own official card is still shown. With the
  // tee boxes REMOVED, Brandybrook's two nines are not (no printed tee is the centreline itself on 6 of 9 holes).
  ok(g("own multi 18 boxes") === "4/4" && g("own multi 18 lines") === "4/4" && g("own multi 9 boxes") === "8/8" && g("own multi 9 lines") === "6/8", `a course's own OFFICIAL multi-tee card is shown on every 18 and every nine as mapped, and on every 18 with centrelines only; nines on centrelines only: 6 of 8 (${g("own multi 18 boxes")}, ${g("own multi 9 boxes")}, ${g("own multi 18 lines")}, ${g("own multi 9 lines")})`);
  // one tee alone (all a golfer's device sends for a course the catalog has no official card for). Engine 8: 27/27, 45/54,
  // 27/27, 44/54. Engine 9 (par tags counted as proof): 24/27, 44/54, 24/27, 41/54. Engine 10 (par order proves nothing):
  ok(g("own selected 18 boxes") === "8/27" && g("own selected 9 boxes") === "6/54" && g("own selected 18 lines") === "7/27" && g("own selected 9 lines") === "6/54", `own ONE-tee cards shown: eighteen ${g("own selected 18 boxes")} (lines ${g("own selected 18 lines")}), nines ${g("own selected 9 boxes")} (lines ${g("own selected 9 lines")})`);
  const heldSel = OWN_HELD.filter((x) => x.startsWith("selected") && !/lines/.test(x));
  console.log(`   own selected-tee cards withheld (tee boxes mapped): ${heldSel.map((x) => x.replace("selected legend_", "")).join(", ")}`);
  ok(heldSel.length === 67 && heldSel.filter((x) => /Black/.test(x)).map((x) => x.replace("selected legend_", "")).join(" ") === "brandybrook[0,9]/Black brandybrook[9,18]/Black",
    `stated cost: ${heldSel.length} of the 81 own ONE-tee pairings are withheld (13 under engine 9). One tee's yardages validate a map only where they ARE its measured distances: every back tee does on eighteen holes and on six of the eight nines; a forward or middle tee mostly cannot, and par agreement no longer stands in for it`);
}

// ------------------------------------------------------------------------------------------ B. the proofs
console.log("B. what counts as positive evidence");
{ const bg = CARDS.find((c) => c.slug === "legend_bergamont"), g18 = geoOf("legend_bergamont", [0, 18]).holes;
  const full = assocReport(g18, cardFromRecord(bg.tees[0].holes, bg.tees));
  ok(full.status === "ok" && full.validated === true && full.proof.kind === "tee-positions" && full.proof.hit >= 2 * full.proof.of && full.proof.of === 18, `the official card on its own course: its printed tees are the playing distances of the mapped tee positions, at least two a hole (${full.proof.kind}: ${full.proof.hit} matches on ${full.proof.of} holes)`);
  // lengths that follow a tee at one scale, no tee position hit: centrelines only, a second tee, no par tags at all
  const mhc = CARDS.find((c) => c.slug === "legend_merrill_hills"), mh18 = geoOf("legend_merrill_hills", [0, 18]).holes;
  const mid = assocReport(noBoxes(mh18).map((h) => ({ ...h, par: undefined, q: undefined })), selectedTeeRows(mhc.tees[1].holes));
  ok(mid.validated === true && mid.proof.kind === "tee-sequence" && mid.proof.hit >= 16, `a second tee against centrelines alone, no par tags: the mapped lengths follow its yardages hole after hole (${mid.proof.kind} ${mid.proof.hit}/${mid.proof.of})`);
  const back = assocReport(noBoxes(g18), selectedTeeRows(bg.tees[0].holes));
  ok(back.validated === true && back.proof.kind === "tee-line", `the back tee against centrelines alone: it IS the centreline (${back.proof.kind} ${back.proof.hit}/${back.proof.of})`);
  // QA4 — PAR ORDER ALONE ESTABLISHES NOTHING. A far-forward tee has no yardage that is the distance of anything mapped;
  // every par tag agreeing with its card used to show it (engine 9, "par-tags"). It is withheld now.
  const fwd = bg.tees[bg.tees.length - 1], g9 = geoOf("legend_bergamont", [9, 18]).holes;
  const ff = assocReport(g9, selectedTeeRows(part(fwd, [9, 18])));
  ok(ff.selTee.farForward && g9.every((h, i) => h.par === part(fwd, [9, 18])[i].par) && ff.validated === false && ff.proof == null && guidanceWithheld(ff, false), `the far-forward ${fwd.name} tee on its own back nine, every par tag equal to its card: withheld (${ff.status}); it was shown on "par-tags" before`);
  const parsOnly = assocReport(g18, cardFromRecord(bg.tees[0].holes.map((h) => ({ num: h.num, par: h.par, si: h.si })), null));
  ok(parsOnly.status === "review" && parsOnly.validated === false && parsOnly.proof == null && /prints no yardages, and par alone cannot tell this course from another/.test(parsOnly.issues.join(" | ")), `the official PARS with no yardage, on the course's own map, all 18 par tags equal: not validated (${parsOnly.status})`);
  // ... unless the IDENTITY of the ground is established some other way (the caller's part: name + place + one whole
  // course, or an administrator's choice). Par is then one factor of three, and still necessary:
  const idOk = assocReport(g18, cardFromRecord(bg.tees[0].holes.map((h) => ({ num: h.num, par: h.par, si: h.si })), null), { identity: true });
  ok(idOk.status === "ok" && idOk.validated === true && idOk.proof.kind === "identity", `with identity evidence the same card is validated (${idOk.proof && idOk.proof.kind})`);
  const noStamp = assocReport(g18.map((h) => { const c = { ...h }; delete c.q; return c; }), cardFromRecord(bg.tees[0].holes.map((h) => ({ num: h.num, par: h.par })), null), { identity: true });
  ok(noStamp.validated === true && noStamp.proof.kind === "identity", "identity evidence (name + place + one whole course) stands without the map source's own par tags (P13): par was never what identified the ground");
  const onePar = assocReport(g18.map((h) => (h.ref === 4 ? { ...h, par: h.par === 4 ? 5 : 4 } : h)), cardFromRecord(bg.tees[0].holes.map((h) => ({ num: h.num, par: h.par })), null), { identity: true });
  ok(onePar.validated === true, "one disagreeing par is a question about the scorecard, not about which course this is (P13)");
  const manyPar = assocReport(g18.map((h) => (h.ref <= 5 ? { ...h, par: h.par === 4 ? 5 : 4 } : h)), cardFromRecord(bg.tees[0].holes.map((h) => ({ num: h.num, par: h.par })), null), { identity: true });
  ok(manyPar.validated === false, "five disagreeing pars with no yardage to settle it: identity evidence is not enough");
  // P13: par is NOT a condition of the yardage proofs: the official card on its own map, with five par tags changed. The measured lengths are the evidence
  const fivePar = assocReport(g18.map((h) => (h.ref <= 5 ? { ...h, par: h.par === 4 ? 5 : 4 } : h)), cardFromRecord(bg.tees[0].holes, bg.tees));
  ok(fivePar.validated === true && fivePar.proof && fivePar.proof.kind !== "identity", `the right yardages on a map whose par tags contradict the card on 5 holes: the course map is still shown, on the yardages (${fivePar.status}, ${fivePar.proof?.kind})`);
  // the seven far-forward family-tee nines of the corpus
  let f9 = 0, f9shown = 0;
  for (const c of CARDS) for (const seg of [[0, 9], [9, 18]]) for (const t of c.tees) { const r = assocReport(geoOf(c.slug, seg).holes, selectedTeeRows(part(t, seg))); if (r.selTee.farForward && !r.selTee.follows) { f9++; if (shownBy(r)) f9shown++; } }
  ok(f9 === 7 && f9shown === 0, `of the 7 genuine far-forward family-tee nines, ${f9shown} are shown (5 under engine 9, on par tags): withheld until a person verifies the map`);
  // no card at all, numbers taken from the card
  ok(guidanceWithheld(assocReport(g18, cardFromRecord(bg.tees[0].holes, bg.tees), { numberedFromCard: true }), false), "a map numbered from the card is not validated by that card: withheld");
  ok(ENG.adminTied({ loopBy: "assigned" }) && ENG.adminTied({ tiedBy: "admin-osm" }) && !ENG.adminTied({ loopBy: "name" }) && !ENG.adminTied({ loopBy: "assigned", numbering: { by: "card" } }), "an administrator's own nine-to-loop assignment, or choice of the OpenStreetMap course, ties a course to its holes; a name match or card-chosen numbers do not");
}

// ------------------------------------------------------------------------------------------ C. through the worker
console.log("C. a wrong nine through the worker");
const strip9 = (osm) => ({ ...osm, elements: osm.elements.filter((e) => !(e.tags && e.tags.golf === "hole" && !(Number(e.tags.ref) >= 1 && Number(e.tags.ref) <= 9))) });
const TR = MAPS.find((m) => m.slug === "same_name_timber_ridge_minocqua_wi"), MH = CARDS.find((c) => c.slug === "legend_merrill_hills");
const mhFront = MH.tees.map((t) => ({ name: t.name, holes: part(t, [0, 9]) }));
{ // the pure verdict first: Merrill Hills' official front nine (every tee) against Timber Ridge's front nine
  const r = assocReport(geoOf(TR.slug, [0, 9]).holes, cardFromRecord(mhFront[0].holes, mhFront));
  ok(r.status === "review" && r.validated === false && r.proof == null && /nothing mapped positively ties this scorecard to these holes/.test(r.issues.join(" | ")), `Merrill Hills' official front nine on Timber Ridge's front nine (engine 8: "ok", banked for everyone): ${r.status}, not validated`); }
const WRONG = await up({ name: "WCA Wrong Nine", where: "Fixture, WI", holes: mhFront[0].holes, tees: mhFront, defaultTee: mhFront[0].name, source: "provider", coordSrc: "provider", lat: TR.at.lat, lng: TR.at.lng });
const hm = (c, osm, at, extra = "") => { CUR = osm; return call(`/api/holemap?lat=${at.lat}&lng=${at.lng}&holes=9&course=${encodeURIComponent(c.name || "x")}&cid=${c.id}${extra}`); };
WRONG.name = "WCA Wrong Nine";
{ const m = await hm(WRONG, strip9(TR.osm), TR.at, "&hv=1");
  ok(m.available && m.holes.length === 9 && m.cid === WRONG.id && m.guidance === "withheld" && m.guidanceWhy === "unvalidated" && m.assoc.status === "review" && m.assoc.validated === false && !m.guidanceEngine, `the app is told: guidance withheld, unvalidated (${m.guidance}/${m.guidanceWhy}, assoc ${m.assoc?.status})`);
  ok(m.validation && m.validation.banked === false && m.validation.validated === false && (await stored(WRONG.id)).found !== true, "nothing is banked as that course's shared map");
  const old = await hm(WRONG, strip9(TR.osm), TR.at);
  ok(old.available && old.serverHeld === "all" && old.holes.length === 9 && old.holes.every((h) => h.held === true && h.tee == null && h.greenC == null && (h.line || []).length === 0), "a client that does not apply holds itself receives no geometry at all: nothing to measure a distance from");
  CUR = strip9(TR.osm); const own = await call("/api/holemap", { lat: TR.at.lat, lng: TR.at.lng, holes: 9, course: "WCA Wrong Nine", courseId: WRONG.id, card: mhFront[2].holes, hv: 1 });
  ok(own.guidance === "withheld" && own.guidanceWhy === "unvalidated" && own.assoc.private !== true, "the hole view's own request (it carries the round's card) gets the same answer: the catalog's card judges, not the golfer's");
  // a planted bank (an earlier build validated and saved it) does not make it shown
  await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: `cid:${WRONG.id}`, name: "osm", map: { available: true, holes: m.holes, osmName: m.osmName || null }, force: true }) });
  const again = await hm(WRONG, strip9(TR.osm), TR.at, "&hv=1");
  ok((await stored(WRONG.id)).found === true && again.guidance === "withheld" && again.guidanceWhy === "unvalidated", "with that map already banked under the course (as the earlier engine left it), it is still withheld");
  // no scorecard at all
  CUR = strip9(TR.osm); const bare = await call(`/api/holemap?lat=${TR.at.lat + 0.02}&lng=${TR.at.lng}&holes=9&course=${encodeURIComponent("Fixture bare")}&hv=1`);
  CUR = strip9(TR.osm); const bareOld = await call(`/api/holemap?lat=${TR.at.lat + 0.02}&lng=${TR.at.lng}&holes=9&course=${encodeURIComponent("Fixture bare")}`);
  ok(bare.available && bare.geoState === "unchecked" && bare.guidance === "withheld" && bare.guidanceWhy === "unvalidated" && bareOld.serverHeld === "all", "a map no scorecard was compared with is unvalidated too: withheld");
  // the right course is not caught by this
  const MHM = MAPS.find((x) => x.slug === "legend_merrill_hills");
  const RIGHT = await up({ name: "WCA Right Nine", where: "Fixture, WI", holes: mhFront[0].holes, tees: mhFront, defaultTee: mhFront[0].name, source: "provider", coordSrc: "provider", lat: MHM.at.lat, lng: MHM.at.lng });
  const good = await hm({ ...RIGHT, name: "WCA Right Nine" }, strip9(MHM.osm), MHM.at);
  ok(good.available && !good.guidance && good.assoc.status === "ok" && good.assoc.validated === true && good.assoc.proof === "tee-positions" && good.guidanceEngine === ASSOC_ENGINE && good.holes.every((h) => !h.held && h.greenC), `the same card on its own nine: validated (${good.assoc?.proof}), shown to every client, stamped with the engine that allowed it`);
  const bankedGood = await until(async () => ((await stored(RIGHT.id)).found === true ? true : null));
  ok(bankedGood === true && (await tasks(RIGHT.id)).every((t) => t.code !== "map-unvalidated"), "and banked; no awaiting-verification task for it");
}

// ------------------------------------------------------------------------------------------ D. the Mapping Center task
console.log("D. the Mapping Center task");
{ const t1 = await until(async () => { const t = await tasks(WRONG.id); return t.some((x) => x.code === "map-unvalidated") ? t : null; }) || [];
  const mine = t1.filter((x) => x.code === "map-unvalidated");
  ok(mine.length === 1 && mine[0].severity === "block" && !mine[0].hole && /golfers are shown no distances from this map: nothing mapped positively ties this scorecard to these holes/.test(mine[0].detail || ""), `one task for the course and layout, blocking, saying why (${mine.length}: ${mine[0] ? mine[0].detail : t1.map((x) => x.code).join()})`);
  ok(!t1.some((x) => x.code === "course-mismatch"), "it is not called a mismatch: the map was not rejected, it is unproven");
  const id0 = mine[0] && mine[0].id;
  for (let i = 0; i < 3; i++) await hm(WRONG, strip9(TR.osm), TR.at, "&hv=1");
  await new Promise((r) => setTimeout(r, 400));
  const t2 = (await tasks(WRONG.id)).filter((x) => x.code === "map-unvalidated");
  ok(t2.length === 1 && t2[0].id === id0, "more golfers meeting it do not add tasks: the same task");
  // (1) it does NOT close because the problem changes shape, and it closes when a person verifies the map
  const mv = await call(`/api/admin/courses/mapview?id=${WRONG.id}`, null, true);
  const vr = await call("/api/admin/courses/mapedit", { id: WRONG.id, baseVersion: mv.saved.version, verify: true, reason: "checked hole by hole against the course", evidence: "aerial imagery 2026 + the club's yardage book (test)" }, true);
  const ver = await hm(WRONG, strip9(TR.osm), TR.at);
  ok(vr.ok === true && ver.available && ver.trusted === true && !ver.guidance && ver.geoState === "verified" && ver.holes.every((h) => !h.held), `an administrator verifies the map (reason and evidence recorded): golfers are shown distances (${vr.error || ver.geoState})`);
  const done = await until(async () => { const t = (await tasks(WRONG.id, "resolved")).find((x) => x.id === id0); return t || null; });
  ok(!!done && /verified by a person/.test(done.resolution || "") && (await tasks(WRONG.id)).every((x) => x.code !== "map-unvalidated"), `the task closes by itself: ${done && done.resolution}`);
}
{ // (2) closes on POSITIVE validation: the catalog held the wrong scorecard for the ground; correcting it validates the map
  let pick = null; // another Legend course's one-tee nine that is "review" (not rejected) on a carded course's front nine
  for (const B of CARDS) for (const c of CARDS) { if (c === B || pick) continue; for (const seg of [[0, 9], [9, 18]]) for (const t of c.tees) { const r = assocReport(geoOf(B.slug, [0, 9]).holes, cardFromRecord(part(t, seg), [{ name: t.name, holes: part(t, seg) }])); if (!pick && r.status === "review") pick = { c, seg, t, B }; } }
  ok(!!pick, `a wrong one-tee nine that the engine does not reject outright exists among the carded courses (${pick ? `${pick.c.slug}[${pick.seg[0]}]/${pick.t.name} on ${pick.B.slug}'s front nine` : "none"})`);
  const BR = pick ? pick.B : CARDS[0], BRM = MAPS.find((x) => x.slug === BR.slug);
  if (pick) { const wrongCard = part(pick.t, pick.seg);
    const C = await up({ name: "WCA Corrected Nine", where: "Fixture, WI", holes: wrongCard, tees: [{ name: pick.t.name, holes: wrongCard }], defaultTee: pick.t.name, source: "provider", coordSrc: "provider", lat: BRM.at.lat, lng: BRM.at.lng }); C.name = "WCA Corrected Nine";
    const m = await hm(C, strip9(BRM.osm), BRM.at, "&hv=1");
    const t = await until(async () => (await tasks(C.id)).find((x) => x.code === "map-unvalidated") || null);
    ok(m.guidance === "withheld" && m.guidanceWhy === "unvalidated" && !!t, `the wrong scorecard on record: withheld, task raised (${m.guidance}/${m.guidanceWhy})`);
    const ownTees = BR.tees.map((x) => ({ name: x.name, holes: part(x, [0, 9]) }));
    const raw = await (await CAT.fetch(`https://do/getraw?id=${C.id}`)).json();
    const fix = await call("/api/admin/courses/correct", { id: C.id, baseVersion: raw.version || 1, reason: "the record held another course's card", evidence: "official scorecard PDF (corpus_p12 fixture)", replace: { holes: ownTees[0].holes, tees: ownTees, defaultTee: ownTees[0].name } }, true);
    const after = await hm(C, strip9(BRM.osm), BRM.at);
    ok(fix.ok === true && after.available && !after.guidance && after.assoc.status === "ok" && after.assoc.validated === true && after.holes.every((h) => !h.held), `the scorecard is corrected to the course's own official card: the map is positively validated and shown (${fix.error || after.assoc?.status})`);
    const done = t ? await until(async () => (await tasks(C.id, "resolved")).find((x) => x.id === t.id) || null) : null;
    ok(!!done && /positively validated against the scorecard/.test(done.resolution || "") && done.resolvedBy === "system", `and the task closes by itself, on that evidence: ${done && done.resolution}`); }
}

// ------------------------------------------------------------------------------------------ E. earlier stamps
console.log("E. stamps made by the earlier engine");
{ const hs = geoOf(TR.slug, [0, 9]).holes, sig = geoSigOf(hs);
  ok(validationCurrent({ cardRev: "c9-x", geoSig: sig, engine: ASSOC_ENGINE, status: "ok" }, "c9-x", sig) === true && validationCurrent({ cardRev: "c9-x", geoSig: sig, engine: 8, status: "ok" }, "c9-x", sig) === false, "a stored \"ok\" stamped by engine 8 is not honoured: the map is judged again under the current rules before it is served as validated");
}

await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
