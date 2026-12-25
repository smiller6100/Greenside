// P12 §2 — the owner's report: at Marquette Golf Club — Greywalls the scorecard looked right but the hole maps were
// another course's (hole 7: card par 4, 347 yds, SI 5 -> map ~129 yds; hole 13: card par 5, 514 yds, SI 4 -> map ~316).
// Reproduced with REAL OpenStreetMap data (worker/fixtures/osm/marquette_gc.json, (c) OpenStreetMap contributors, ODbL):
// the facility has TWO 18-hole courses; OSM names their boundaries "Marquette Golf Club" (Heritage) and "Marquette Golf
// Club Greywalls"; the catalog coordinate is the shared clubhouse, inside the Heritage boundary.
// Covers: the measurement + association engine (pure), course choice at the facility (with and without the card), a
// wrongly saved map not being reused, guidance withheld when no reliable geometry exists, verified maps never replaced,
// swapped / shifted / reversed numbering detection, and Brandybrook (official card) staying valid.
// The Greywalls card here is NOT an official fixture: the club's site is not reachable from this environment. It uses
// the two rows the owner read off the official card (7 and 13) and par for the rest (taken from the Greywalls OSM tags,
// which agree with the owner's two rows). It is regression evidence for course CHOICE, not a verified scorecard.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { measureHole, holeFit, assocReport, cardFromRecord, guidanceWithheld } from "../assoc_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P12 course measurement + hole association (real Marquette GC OSM data)");

// ------------------------------------------------------------------ 1. pure engine
{
  const straight = { ref: 1, line: [[43, -88], [43.003, -88]], tee: [43, -88], greenC: [43.003, -88] };
  const m = measureHole(straight);
  ok(Math.abs(m.straightYds - 365) <= 2 && m.lineYds === m.straightYds && m.bearing === 0, `geodesic tee->green: 0.003 deg of latitude = 365 yds north (${m.straightYds}, ${m.bearing})`);
  const dog = measureHole({ ref: 2, line: [[43, -88], [43.002, -88], [43.002, -87.997]], tee: [43, -88], greenC: [43.002, -87.997] });
  ok(dog.lineYds > dog.straightYds + 80 && dog.bend > 0.2, `dogleg: centerline ${dog.lineYds} is longer than straight ${dog.straightYds}`);
  ok(holeFit({ num: 2, par: 4, yardsMin: 440, yardsMax: 510 }, dog).verdict === "fits", "a dogleg par 4 is judged on its centerline, not the straight line");
  const tees = measureHole({ ref: 3, line: [[43, -88], [43.0015, -88]], tee: [43, -88], greenC: [43.0015, -88], tees: [[[43.0001, -88], [43.0001, -87.9999], [43.0002, -88]], [[43.0004, -88], [43.0004, -87.9999], [43.0005, -88]]] });
  ok(tees.teeYds.length === 2 && tees.teeYds[0] < tees.teeYds[1], `every mapped tee box is measured (${tees.teeYds.join(", ")})`);
  ok(holeFit({ num: 7, par: 4, yards: 347 }, measureHole({ ref: 7, line: [[43, -88], [43.00108, -88]] })).verdict === "fails", "a 131-yard hole cannot be a 347-yard par 4");
  ok(holeFit({ num: 7, par: 4, yardsMin: 300, yardsMax: 420 }, measureHole({ ref: 7, line: [[43, -88], [43.0027, -88]] })).verdict === "fits", "a forward-tee-length line fits the card's tee range (no simplistic single-distance threshold)");
  ok(holeFit({ num: 1, par: 4 }, measureHole({ ref: 1, line: [[43, -88], [43.003, -88]], par: 5 })).verdict === "fits", "an OSM par tag that disagrees never fails a hole on its own");
  ok(holeFit({ num: 1 }, straight).verdict === "unknown" && holeFit({ num: 1, par: 4 }, measureHole({ ref: 1 })).verdict === "unknown", "no card data / no geometry is 'unknown', never 'fits'");
  const rows = cardFromRecord([{ num: 1, par: 4, yards: 400 }], [{ name: "Red", holes: [{ num: 1, par: 4, yards: 320 }] }, { name: "Black", holes: [{ num: 1, par: 4, yards: 431 }] }]);
  ok(rows[0].yardsMin === 320 && rows[0].yardsMax === 431 && rows[0].par === 4, "the card range spans every tee");
  ok(assocReport([], rows).status === "unknown" && assocReport([straight], []).status === "unknown", "nothing to compare is 'unknown'");
}

// ------------------------------------------------------------------ 2. the real facility
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole");
const south = holeWays.filter((w) => w.geometry[0].lat < 46.5312), north = holeWays.filter((w) => w.geometry[0].lat >= 46.5312);
ok(holeWays.length === 36 && south.length === 18 && north.length === 18, `fixture: two 18-hole courses mapped (${south.length} + ${north.length})`);
const parOf = (ws) => { const o = {}; for (const w of ws) o[Number(w.tags.ref)] = Number(w.tags.par); return o; };
const GW_PAR = parOf(south), HT_PAR = parOf(north);
ok(GW_PAR[7] === 4 && GW_PAR[13] === 5 && south.find((w) => w.tags.ref === "7").tags.handicap === "5" && south.find((w) => w.tags.ref === "13").tags.handicap === "4",
  "the southern 18 carries the owner's Greywalls rows (7: par 4 SI 5; 13: par 5 SI 4)");
ok(HT_PAR[7] === 3 && HT_PAR[13] === 4, "the northern 18 (Heritage) has hole 7 as a par 3 and 13 as a par 4 — what the owner was shown");
const cardOf = (pars, extra = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: i + 1, ...(extra[i + 1] ? { yards: extra[i + 1] } : {}) }));
const GW_CARD = cardOf(GW_PAR, { 7: 347, 13: 514 }), HT_CARD = cardOf(HT_PAR);
const CLUB = { lat: 46.5336581, lng: -87.4238937 }; // the production catalog coordinate for "Marquette Gc — Greywalls"

let overpassCalls = 0, mode = "ok";
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { overpassCalls++; if (mode === "down") return new Response("down", { status: 504 }); return new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response("unavailable", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const get = async (p) => { const r = await mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": `198.51.100.${ip++ % 250}` } }); let j = {}; try { j = await r.json(); } catch { /* */ } return j; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const hm = (c, name) => get(`/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent(name)}${c ? `&cid=${c}` : ""}`);
const yd = (map, n) => { const h = (map.holes || []).find((x) => x.ref === n); return h ? measureHole(h).lineYds : null; };

const GW = await up({ name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GW_CARD, source: "provider", coordSrc: "provider", ...CLUB });
const HT = await up({ name: "Marquette Gc — Heritage", where: "Marquette, MI", holes: HT_CARD, source: "provider", coordSrc: "provider", ...CLUB });
ok(GW.id && HT.id && GW.id !== HT.id, "two catalog courses at one facility coordinate");

// 2a. BEFORE (reproduced on the engine): Heritage's holes against the Greywalls card
{
  const heritageAsStored = north.map((w) => ({ ref: Number(w.tags.ref), par: Number(w.tags.par), line: w.geometry.map((p) => [p.lat, p.lon]) }));
  const rep = assocReport(heritageAsStored, GW_CARD);
  const h7 = rep.holes.find((h) => h.num === 7), h13 = rep.holes.find((h) => h.num === 13);
  ok(h7.lineYds >= 120 && h7.lineYds <= 140 && h7.verdict === "fails", `BEFORE: hole 7 measured ${h7.lineYds} yds against a par 4 / 347 (the owner saw ~129)`);
  ok(h13.lineYds >= 305 && h13.lineYds <= 330 && h13.verdict === "fails", `BEFORE: hole 13 measured ${h13.lineYds} yds against a par 5 / 514 (the owner saw ~316)`);
  ok(rep.status === "mismatch" && guidanceWithheld(rep, false) && !guidanceWithheld(rep, true), `the engine calls it a mismatch (${rep.fails} holes fail) and withholds guidance unless an admin verified the map`);
}

// 2b. AFTER: the Greywalls course gets the Greywalls holes
const gw = await hm(GW.id, "Marquette Gc — Greywalls");
ok(gw.available && gw.osmName === "Marquette Golf Club Greywalls", `Greywalls resolves to OSM's Greywalls boundary (${gw.osmName})`);
ok(gw.holes.length === 18 && new Set(gw.holes.map((h) => h.ref)).size === 18, "18 mapped holes, one per hole number");
ok(yd(gw, 7) > 300 && yd(gw, 13) > 480, `AFTER: hole 7 measures ${yd(gw, 7)} yds and hole 13 ${yd(gw, 13)} yds (card: 347 and 514 from the owner's tee)`);
ok(gw.assoc && gw.assoc.status !== "mismatch" && !gw.guidance, `the association check passes (${gw.assoc?.status}, ${gw.assoc?.fails} failing) and guidance is not withheld`);
ok(gw.holes.every((h) => h.tee[0] < 46.5312), "every mapped hole is one of the southern (Greywalls) holes");
// (hv=1: a client that applies holds itself is sent the geometry of a withheld map, so the choice of boundary can be checked)
const ht = await get(`/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Gc — Heritage")}&cid=${HT.id}&hv=1`);
ok(ht.available && ht.osmName === "Marquette Golf Club" && ht.holes.every((h) => h.tee[0] >= 46.5312) && ht.assoc.status !== "mismatch", `Heritage still resolves to the northern 18 (${ht.osmName})`);
// QA4 — par order alone establishes nothing. Greywalls' card here prints two yardages; what shows its map is identity
// evidence (the OpenStreetMap boundary carries the course's own name, it is the only one that does, it is one whole
// course at the catalog's place, and every par tag agrees). Heritage's card prints no yardage and its boundary carries
// only the FACILITY's name: nothing but par ties it to the ground, so its guidance waits for a person.
ok(gw.assoc.proof === "identity" && gw.assoc.validated === true, `Greywalls is shown on identity evidence, not on par order (${gw.assoc?.proof})`);
ok(ht.guidance === "withheld" && ht.guidanceWhy === "unvalidated" && ht.assoc.validated === false && /prints no yardages, and par alone cannot tell this course from another/.test(ht.assoc.issues.join(" | ")), `Heritage (pars only, boundary named for the facility): withheld until verified (${ht.guidance}/${ht.guidanceWhy})`);
// without a catalog id (a typed course name): the graded name match alone picks the right 18
{
  const A = await get(`/api/holemap?lat=${CLUB.lat + 0.0001}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Golf Club Greywalls 2")}`);
  ok(A.available && A.osmName === "Marquette Golf Club Greywalls", `name only (no card): an exact-name boundary beats the subset-name boundary under the clubhouse (${A.osmName})`);
}

// 2c. a wrongly SAVED automatic map (what production holds today) is not reused
{
  const key = `cid:${GW.id}`;
  const wrong = { available: true, holes: ht.holes, osmName: "Marquette Golf Club" };
  const sv = await (await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: key, name: "osm", map: wrong, force: true }) })).json();
  const chk = await (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent(key)}`)).json();
  ok(sv && chk.found && chk.map.holes.find((h) => h.ref === 7).tee[0] >= 46.5312, "setup: the Greywalls key holds Heritage's holes (the production state)");
  const again = await hm(GW.id, "Marquette Gc — Greywalls");
  ok(again.available && yd(again, 7) > 300 && again.holes.every((h) => h.tee[0] < 46.5312) && !again.guidance, "the bad saved map is not served: the golfer gets Greywalls' holes");
  const after = await (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent(key)}`)).json();
  ok(after.found && after.map.holes.find((h) => h.ref === 7).tee[0] < 46.5312, "and the saved map is replaced by the validated one");

  // provider down + bad saved map: scoring keeps working, guidance is withheld (never another hole's map)
  await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: key, name: "osm", map: wrong, force: true }) });
  mode = "down";
  // (a coordinate 20 m away: the edge cache holds the good answer for the exact clubhouse point)
  const down = await get(`/api/holemap?lat=${CLUB.lat + 0.0002}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Gc — Greywalls")}&cid=${GW.id}`);
  mode = "ok";
  // (P12R: a catalog course's map is fetched at the CATALOG's coordinate, so the request's own lat/lng no longer picks
  //  the lookup point; a validated answer still held at the edge for that point may be served instead.)
  const h7 = down.available && Array.isArray(down.holes) ? down.holes.find((h) => h.ref === 7) : null;
  ok(!down.available || down.guidance === "withheld" || (h7 && h7.tee[0] < 46.5312), `provider down and only a bad saved map: the bad map is never shown (${!down.available ? down.reason || "unavailable" : down.guidance || "validated copy"})`);

  // a hand-drawn (crowd) map that does not fit is not silently replaced, but its guidance is withheld
  await CAT.fetch("https://do/savemap", { method: "POST", body: JSON.stringify({ coordkey: key, name: "Marquette Gc — Greywalls", map: wrong, force: true }) });
  const crowd = await hm(GW.id, "Marquette Gc — Greywalls");
  ok(crowd.available && crowd.guidance === "withheld" && crowd.assoc.status === "mismatch", "a hand-drawn map that cannot be this card: kept, guidance withheld, flagged for review");
}

// 2d. numbering errors on otherwise correct geometry
{
  const good = gw.holes.map((h) => ({ ...h }));
  const yardCard = GW_CARD.map((c) => ({ ...c, yards: yd(gw, c.num) })); // a card whose yardages are the mapped lengths
  ok(assocReport(good, yardCard).status === "ok", "correct numbering against a full yardage card: ok");
  const swap = good.map((h) => ({ ...h, ref: h.ref === 7 ? 15 : h.ref === 15 ? 7 : h.ref })); // a 489-yd par 4 <-> a 240-yd par 3
  const rs = assocReport(swap, yardCard);
  ok(rs.status === "mismatch" && rs.suggestion && rs.suggestion.kind === "swap" && /7↔15/.test(rs.suggestion.detail), `swapped holes are detected with the swap named (${rs.suggestion?.detail})`);
  const shift = good.map((h) => ({ ...h, ref: (h.ref % 18) + 1 }));
  const rsh = assocReport(shift, yardCard);
  ok(rsh.status === "mismatch" && rsh.suggestion && rsh.suggestion.kind === "shift", `shifted numbering is detected (${rsh.suggestion?.detail})`);
  const rev = good.map((h) => ({ ...h, ref: 19 - h.ref }));
  const rrv = assocReport(rev, yardCard);
  ok(rrv.status === "mismatch" && rrv.suggestion && (rrv.suggestion.kind === "reverse" || rrv.suggestion.kind === "permutation"), `reversed numbering is detected (${rrv.suggestion?.kind})`);
  const dup = good.map((h) => ({ ...h, ref: h.ref === 4 ? 3 : h.ref }));
  const rd = assocReport(dup, yardCard);
  ok(rd.status !== "ok" && rd.issues.some((x) => /duplicate/.test(x)) && rd.issues.some((x) => /no mapped hole for card hole 4/.test(x)), "duplicate and missing hole numbers are reported (one-to-one is enforced)");
  ok(assocReport(good.slice(0, 4), yardCard).status !== "ok", "a 4-hole map of an 18-hole card is never 'ok'");
  // par-only evidence is weaker: the same correct map validates with lower confidence, and a suggestion is never
  // offered from par alone when nothing fails
  const parOnly = assocReport(good, GW_CARD.map((c) => ({ num: c.num, par: c.par })));
  ok(parOnly.status !== "mismatch" && !parOnly.suggestion && parOnly.confidence < assocReport(good, yardCard).confidence, "par-only cards validate with lower confidence and never trigger a renumbering");
}

// ------------------------------------------------------------------ 3. Brandybrook (official card) stays valid
{
  const OFF = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/corpus/legend_brandybrook_2026.json"), "utf8"));
  const tees = OFF.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: OFF.rows[t.par].holes[i], si: OFF.rows[t.si].holes[i], yards: y })) }));
  const BBOSM = readFileSync(join(ROOT, "worker/fixtures/osm_brandybrook_api.json"), "utf8");
  const mf2 = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
    outboundService: async (req) => { const u = new URL(req.url); if (u.hostname === "api.openstreetmap.org") return new Response(BBOSM, { headers: { "content-type": "application/json" } }); return new Response("<html>busy</html>", { status: 200, headers: { "content-type": "text/html" } }); },
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  await mf2.ready;
  const ns2 = await mf2.getDurableObjectNamespace("COURSE_CATALOG"); const C2 = ns2.get(ns2.idFromName("global"));
  const bb = await (await C2.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: OFF.course, where: OFF.where, holes: tees.find((t) => t.name === "Blue").holes, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 43.0068, lng: -88.3547 }) })).json();
  const r = await mf2.dispatchFetch(`${base}/api/holemap?lat=43.0068&lng=-88.3547&holes=18&course=${encodeURIComponent(OFF.course)}&cid=${bb.id}`); const m = await r.json();
  const rep = assocReport(m.holes || [], cardFromRecord(tees[0].holes, tees));
  ok(m.available && m.holes.length === 18 && m.assoc && m.assoc.status === "ok" && !m.guidance, `Brandybrook's 18 mapped holes validate against the OFFICIAL card over all tees (${m.assoc?.status}, confidence ${m.assoc?.confidence})`);
  ok(rep.fails === 0 && rep.holes.every((h) => h.verdict !== "fails"), "no Brandybrook hole fails (holes 8 and 13 carry wrong OSM par tags; the card stays the authority)");
  await mf2.dispose();
}

await mf.dispose();
console.log(`P12 measurement + association: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
