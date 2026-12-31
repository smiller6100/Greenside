// P12 round 3 — authoritative shared-map integrity and verified-map conflict handling.
// Every check sends the request an attacker, a stale client or a failing catalog would really produce, against the real
// worker (Miniflare) fed REAL OpenStreetMap fixtures (worker/fixtures/osm) and, where a scorecard is needed, the
// official Legend Clubs cards (worker/fixtures/corpus_p12). Marquette's cards are par (+ two yardages) only: those
// sections prove course CHOICE and banking rules, not a verified scorecard.
//   A. contradictory identity: the request names course X but carries course Y's id (and X's coordinate)
//   B. forged hole counts (9 / 27 / 0 / 18) cannot change what is built or banked for a catalog course
//   C. catalog failures (5xx, thrown, timeout, malformed, half-formed) fail closed: no identity, no card, nothing banked
//   D. wrong layout: no identity, a private "unchecked" map, nothing banked
//   E. unknown is not passed: no usable authoritative card / "review" -> served for the response, never banked;
//      and no alternate path (direct save, forged request fields) banks it either
//   F. validation is bound to the scorecard revision + geometry signature: a stale stamp is never honoured
//   G. two courses with similar yardages in one provider answer: each catalog course only ever banks its own ground
//   H. an earlier name-keyed map: a read does not migrate it; adoption is explicit, validated and audited
//   I. a VERIFIED map with one hole the scorecard contradicts: that hole is flagged and held, the others are shown, the
//      geometry and audit trail are untouched; an administrator's reasoned resolution restores it; a later scorecard
//      or geometry change re-opens it
//   J. mapIssues: the one description of what is wrong with a map (pure)
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//        npx esbuild worker/sharedMap.ts --bundle --format=esm --outfile=sharedmap_bundle.mjs --log-level=error
//        npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
import { seedCourse } from "./_seed.mjs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ENG from "../assoc_bundle.mjs";
import * as SM from "../sharedmap_bundle.mjs";
const { cardFromRecord, assocReport, mapIssues, cardRevOf, geoSigOf } = ENG;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 shared-map integrity + verified-map conflicts (real OSM fixtures)");

// ---------------------------------------------------------------- fixtures
const MQ = J("worker/fixtures/osm/marquette_gc.json");
const holeWays = MQ.elements.filter((e) => e.tags.golf === "hole");
const south = holeWays.filter((w) => w.geometry[0].lat < 46.5312), north = holeWays.filter((w) => w.geometry[0].lat >= 46.5312);
const parOf = (ws) => { const o = {}; for (const w of ws) o[Number(w.tags.ref)] = Number(w.tags.par); return o; };
const cardOf = (pars, extra = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: i + 1, ...(extra[i + 1] ? { yards: extra[i + 1] } : {}) }));
const GW_CARD = cardOf(parOf(south), { 7: 347, 13: 514 }), HT_CARD = cardOf(parOf(north));
const CLUB = { lat: 46.5336581, lng: -87.4238937 }, IN_HERITAGE = { lat: 46.5365, lng: -87.4262 };
const legend = (slug, lat, lng) => {
  const card = J(`worker/fixtures/corpus_p12/p12_${slug}_card.json`), osm = J(`worker/fixtures/osm/${slug}.json`);
  const tees = card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
  return { slug, lat, lng, osm, tees, holes: tees.find((t) => t.name === "Blue").holes, rows: cardFromRecord(tees.find((t) => t.name === "Blue").holes, tees) };
};
const BRI = legend("legend_bristlecone", 43.1141, -88.3225), BER = legend("legend_bergamont", 42.9181, -89.4094);
const isBristle = (m) => { const h = (m?.holes || []).find((x) => x.ref === 1); const p = h?.tee || h?.line?.[0]; return !!p && Math.abs(p[1] - BRI.lng) < 0.05 && Math.abs(p[0] - BRI.lat) < 0.05; };
const isBergamont = (m) => { const h = (m?.holes || []).find((x) => x.ref === 1); const p = h?.tee || h?.line?.[0]; return !!p && Math.abs(p[1] - BER.lng) < 0.05; };
const tee7 = (m) => (m?.holes || []).find((h) => h.ref === 7)?.tee?.[0];
const isGreywalls = (m) => tee7(m) != null && tee7(m) < 46.5312, isHeritageMap = (m) => tee7(m) != null && tee7(m) >= 46.5312;

// The provider stub answers like the real one: only what is mapped around the queried point. PAIR = both Legend
// courses in one answer (section G: two real courses, real cards, served as if they were neighbours).
let PAIR = false, osmCalls = 0;
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.env.P12R3_BUNDLE || join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) {
      osmCalls++;
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      const els = near(la, ln, CLUB) ? MQ.elements : near(la, ln, BRI) ? (PAIR ? [...BRI.osm.elements, ...BER.osm.elements] : BRI.osm.elements) : near(la, ln, BER) ? BER.osm.elements : [];
      return new Response(JSON.stringify({ elements: els }), { headers: { "content-type": "application/json" } });
    }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const call = async (p, { body, admin, method } = {}) => { const r = await mf.dispatchFetch(base + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const until = async (f, ms = 6000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 50)); } };
const saved = (key) => cat(`getmap?key=${encodeURIComponent(key)}`);
const prov = async (name, where, at, holes, tees) => ({ ...(await cat("upsert", { name, where, lat: at.lat, lng: at.lng, holes, ...(tees ? { tees } : {}), source: "provider", coordSrc: "provider" })), name, lat: at.lat, lng: at.lng });
const hm = (c, q = {}) => call(`/api/holemap?lat=${q.lat ?? c.lat}&lng=${q.lng ?? c.lng}&holes=${q.holes ?? 18}${q.cid === null ? "" : `&cid=${q.cid ?? c.id}`}${q.layout ? `&layout=${encodeURIComponent(q.layout)}` : ""}&course=${encodeURIComponent(q.course ?? c.name)}${q.hv === 0 ? "" : "&hv=1"}`); // hv=1: this test reads as the current app does (it enforces holds itself); the older-client answer is asserted in p12r3_integrity_test (section I)
const audit = async (id) => (await cat(`adminactivity?key=${encodeURIComponent("cid:" + id)}`)).activity || [];
const clear = (id) => cat("savemap", { coordkey: `cid:${id}`, name: "osm", map: { available: false, holes: [] }, force: true }); // test seeding only (no HTTP route forwards `force`)
const sigOf = (m) => geoSigOf(m?.holes || []);

// ---------------------------------------------------------------- A. contradictory identity
{ const GW = await prov("Marquette Gc — Greywalls", "Marquette, MI", CLUB, GW_CARD), HT = await prov("Marquette Golf Club", "Marquette, MI", CLUB, HT_CARD);
  // Greywalls' id, but the request NAMES the other course at this facility (its exact OpenStreetMap name) and stands
  // inside it. Before round 3 the request's name went into geometry selection for the map banked under Greywalls' id.
  const r = (await hm({ ...GW, name: "x" }, { cid: GW.id, course: "Marquette Golf Club", ...IN_HERITAGE })).j;
  const s = await until(async () => { const x = await saved(`cid:${GW.id}`); return x.found ? x : null; });
  ok(r.available && isGreywalls(r) && r.cid === GW.id && r.scope !== "marquettegolfclub", `A: Greywalls' id with Heritage's name and coordinate is answered with Greywalls (hole 7 tee lat ${tee7(r)}, scope ${r.scope})`);
  ok(s && isGreywalls(s.map) && !(await saved(`cid:${HT.id}`)).found, "A: and Greywalls' own holes are what is banked under Greywalls' id; nothing lands under the named course");
  const k = `${IN_HERITAGE.lat.toFixed(4)},${IN_HERITAGE.lng.toFixed(4)}`;
  ok(!(await saved(`${k}|marquettegolfclub`)).found && !(await saved(k)).found, "A: nothing is written under the request's own name or coordinate keys");
  const r2 = (await hm(HT, { cid: HT.id, course: "Marquette Gc — Greywalls" })).j;
  const s2 = await saved(`cid:${HT.id}`);
  ok(r2.available && isHeritageMap(r2) && (!s2.found || isHeritageMap(s2.map)) && isGreywalls((await saved(`cid:${GW.id}`)).map), `A: the reverse claim (Heritage's id, Greywalls' name) is answered with Heritage and cannot disturb Greywalls' map (banked ${s2.found})`);
  // the same through POST with a card the client made up, and through round creation
  const lied = GW_CARD.map((h) => ({ num: h.num, par: 3, yards: 120 }));
  await clear(GW.id);
  const p = (await call("/api/holemap", { body: { ...IN_HERITAGE, holes: 18, course: "Marquette Golf Club", courseId: GW.id, card: lied } })).j;
  ok(p.available && isGreywalls(p) && isGreywalls((await saved(`cid:${GW.id}`)).map) && p.validation && p.validation.status === "ok" && !p.assoc?.private, `A: POST with another name and an invented card: the catalog's card judges and Greywalls is banked (${p.assoc?.status})`);
  await clear(GW.id);
  await call("/api/round", { body: { name: "r", courseName: "Marquette Golf Club", courseId: GW.id, ...IN_HERITAGE, course: HT_CARD, players: [{ id: "p1", name: "A", hcp: 10 }] } });
  const s3 = await until(async () => { const x = await saved(`cid:${GW.id}`); return x.found && x.map.available ? x : null; });
  ok(s3 && isGreywalls(s3.map), "A: a round carrying Greywalls' id but another course's name, card and coordinate still warms Greywalls' own map");

  // ---------------------------------------------------------------- B. forged hole counts
  const sigs = [];
  for (const n of [9, 27, 0, 18, 999]) { await clear(GW.id); const x = (await hm(GW, { holes: n })).j; const sv = await saved(`cid:${GW.id}`); sigs.push(`${x.holes?.length}/${sigOf(x)}/${sv.found && sv.map.available ? sigOf(sv.map) : "none"}`); }
  ok(new Set(sigs).size === 1 && sigs[0].startsWith("18/") && !sigs[0].endsWith("none"), `B: holes=9, 27, 0, 18, 999 all build and bank the same 18 holes for an 18-hole catalog course (${[...new Set(sigs)].join(" | ")})`);
  const ident = await cat(`courseident?cid=${GW.id}&lat=${CLUB.lat}&lng=${CLUB.lng}`);
  ok(ident.ok && ident.holes === 18 && ident.name === "Marquette Gc — Greywalls" && typeof ident.cardRev === "string" && ident.cardState === "authoritative", `B: the identity answer carries the catalog's name, hole count and scorecard revision (${ident.holes}, ${ident.cardRev})`);
}

// ---------------------------------------------------------------- C. catalog failures (fail closed)
{ const liveMap = (await hm({ lat: BRI.lat, lng: BRI.lng, name: "Somewhere Unknown" }, { cid: null })).j; // a real build of the Bristlecone fixture
  ok(liveMap.available && liveMap.holes.length === 18 && liveMap.geoState === "unchecked" && !liveMap.cid && !liveMap.validation, `C: (setup) a course the catalog does not know gets a live, unchecked map (${liveMap.geoState})`);
  const good = { ok: true, cid: "c_abcd1234", name: "Legend at Bristlecone", lat: BRI.lat, lng: BRI.lng, auth: true, sandbox: false, holes: 18, cardRev: "c18-x" };
  const mk = (handler) => { const calls = []; return { calls, cat: async (path, init) => { calls.push({ path, method: init?.method || "GET" }); return handler(path, init); } }; };
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  const bad = { "500": () => json({ ok: true, ...good }, 500), "404": () => json({ found: false }, 404), "throws": () => { throw new Error("do down"); }, "html": () => new Response("<html>error</html>", { status: 200 }), "array": () => json([good]), "string": () => json("ok"),
    "no cid": () => json({ ...good, cid: undefined }), "bad cid": () => json({ ...good, cid: "../etc" }), "no name": () => json({ ...good, name: undefined }), "ok:'true'": () => json({ ...good, ok: "true" }), "ok:false": () => json({ ...good, ok: false }) };
  const outs = [];
  for (const [label, h] of Object.entries(bad)) { const c = mk(h); const id = await SM.resolveIdent(c.cat, BRI.lat, BRI.lng, "c_client999", null, "Client Name"); outs.push(`${label}:${id === null ? "none" : "IDENT"}`); }
  ok(outs.every((x) => x.endsWith(":none")), `C: a failed or malformed identity answer is no identity; the client's id is never echoed (${outs.filter((x) => !x.endsWith(":none")).join(", ") || "all none"})`);
  const idOk = await SM.resolveIdent(mk(() => json(good)).cat, 1, 2, "c_client999", null, "Client Name");
  ok(idOk && idOk.cid === "c_abcd1234" && idOk.name === "Legend at Bristlecone" && idOk.holes === 18 && idOk.at[0] === BRI.lat && idOk.auth === true, "C: a well-formed answer yields the CATALOG's id, name, coordinate and hole count");
  ok((await SM.resolveIdent(mk(() => json({ ...good, auth: "yes", holes: "many", lat: 999 })).cat, 1, 2, "c_client999", null))?.auth === false, "C: half-formed fields are never read as authority (auth must be exactly true)");
  // INTEGRATION (sandbox security): an answer that does not say, as a boolean, whether it is the test course is no identity at all.
  for (const sb of [1, "false", null, undefined]) ok((await SM.resolveIdent(mk(() => json({ ...good, sandbox: sb })).cat, 1, 2, "c_client999", null)) === null, `C: a catalog answer whose sandbox flag is ${JSON.stringify(sb)} (not a boolean) is no identity`);
  const tH = Date.now();
  const hang = await Promise.race([SM.resolveIdent(mk(() => new Promise(() => {})).cat, 1, 2, "c_client999", null), new Promise((r) => setTimeout(() => r("still waiting"), 5000))]);
  const hangMs = Date.now() - tH;
  ok(hang === null && SM.IDENT_TIMEOUT_MS <= 2000 && hangMs >= SM.IDENT_TIMEOUT_MS - 50 && hangMs < SM.IDENT_TIMEOUT_MS + 700, `C: a catalog that never answers is no identity, given up on after ${SM.IDENT_TIMEOUT_MS} ms (took ${hangMs} ms)`);
  const tN = Date.now(); const hangName = await SM.resolveIdent(mk(() => new Promise(() => {})).cat, 1, 2, null, null, "Some Club");
  ok(hangName === null && Date.now() - tN < SM.IDENT_TIMEOUT_MS + 700, "C: the same bound applies to the by-name identity lookup");

  const ident = { cid: "c_abcd1234", layout: null, at: [BRI.lat, BRI.lng], auth: true, sandbox: false, name: "Legend at Bristlecone", holes: 18, cardRev: "c18-x" };
  const live = (seen) => async (lat, lng, want, name, card) => { seen.push({ lat, lng, want, name, card: !!card }); return json(JSON.parse(JSON.stringify(liveMap))); };
  const cases = { "getmap 500": (p) => (p.startsWith("getmap") ? json({ found: false, card: BRI.rows, cardState: "authoritative" }, 500) : json({ ok: true })),
    "getmap throws": (p) => { if (p.startsWith("getmap")) throw new Error("x"); return json({ ok: true }); },
    "getmap malformed": (p) => (p.startsWith("getmap") ? json(["found"]) : json({ ok: true })),
    "getmap found:'no'": (p) => (p.startsWith("getmap") ? json({ found: "no", card: BRI.rows, cardState: "authoritative" }) : json({ ok: true })),
    "card absent": (p) => (p.startsWith("getmap") ? json({ found: false, card: null, cardState: "absent" }) : json({ ok: true })),
    "card malformed": (p) => (p.startsWith("getmap") ? json({ found: false, card: [{ par: 4 }, "x", null], cardState: "authoritative" }) : json({ ok: true })) };
  const res = [];
  for (const [label, h] of Object.entries(cases)) { const c = mk(h), seen = []; const L = await SM.loadCourseMap({ cat: c.cat, live: live(seen) }, { lat: 1, lng: 2, wantHoles: 9, course: "Client Name", ident });
    const posted = c.calls.filter((x) => x.method === "POST").map((x) => x.path);
    const m = L.map; SM.stampAssoc(m, L.card, L.verified, { authCard: !!L.card, integ: L.integ });
    res.push({ label, good: m && m.available && L.source === "live" && L.banked === false && L.card === null && posted.length === 0 && m.geoState === "unchecked" && !m.validation && seen[0].lat === BRI.lat && seen[0].want === 18 && seen[0].name === "Legend at Bristlecone", posted }); }
  ok(res.every((x) => x.good), `C: with the catalog failing or giving no usable card, the golfer still gets a live map marked unchecked, built from the identity's own values, and NOTHING is written to the catalog (${res.filter((x) => !x.good).map((x) => x.label + " posted " + x.posted.join("+")).join("; ") || "all 6 cases"})`);
  { // the save itself failing or refusing: served, reported as not banked
    const c = mk((p) => (p.startsWith("getmap") ? json({ found: false, card: BRI.rows, cardState: "authoritative", cardRev: "c18-x" }) : p === "savemap" ? json({ ok: false, skipped: "not-validated" }) : json({ ok: true })));
    const L = await SM.loadCourseMap({ cat: c.cat, live: live([]) }, { lat: 1, lng: 2, wantHoles: 18, course: null, ident });
    ok(L.map.available && L.banked === false && c.calls.some((x) => x.path === "savemap"), "C: when the catalog refuses the save, the response is served and is not reported as banked");
    const c2 = mk((p) => (p.startsWith("getmap") ? json({ found: false, card: BRI.rows, cardState: "authoritative" }) : json({ ok: true })));
    const L3 = await SM.loadCourseMap({ cat: c2.cat, live: live([]) }, { lat: 1, lng: 2, wantHoles: 18, course: null, ident: { ...ident, at: null } });
    const L4 = await SM.loadCourseMap({ cat: c2.cat, live: live([]) }, { lat: 1, lng: 2, wantHoles: 18, course: null, ident: { ...ident, sandbox: true } });
    ok(!c2.calls.some((x) => x.method === "POST") && !L3.banked && !L4.banked, "C: a record with no catalog coordinate and the test course never reach the save at all");
  }
}

// ---------------------------------------------------------------- D. wrong layout
{ const C = await prov("Layout Test Club", "Hartland, WI", BRI, BRI.holes, BRI.tees);
  const r = (await hm(C, { layout: "n:red+blue" })).j;
  ok(r.available && !r.cid && r.geoState === "unchecked" && !r.validation && !(await saved(`cid:${C.id}`)).found && !(await saved(`cid:${C.id}/n:red+blue`)).found, `D: nines this course does not have: no identity, a private unchecked map, nothing banked (${r.geoState}, cid ${r.cid})`);
  const r2 = (await hm(C, { layout: "n:red+blue; DROP" })).j;
  ok(!r2.cid && !(await saved(`cid:${C.id}`)).found, "D: a malformed layout is no identity either");
  const three = (n, off) => Array.from({ length: 9 }, (_, i) => ({ num: off + i + 1, par: 4, si: i + 1, yards: 380, nine: n }));
  const T = await prov("Three Nines Test", "Hartland, WI", { lat: BRI.lat + 0.001, lng: BRI.lng }, [...three("Red", 0), ...three("White", 9), ...three("Blue", 18)]);
  const r3 = (await hm(T, {})).j, r4 = (await hm(T, { layout: "n:red+white" })).j;
  ok(!r3.cid && r4.cid === T.id && r4.layout === "n:red+white" && r4.geoState === "unchecked" && !(await saved(`cid:${T.id}/n:red+white`)).found && !(await saved(`cid:${T.id}`)).found, `D: a real nines selection is identified but, with no hole-by-hole validation yet, is served unchecked and not banked (${r4.geoState})`);
}

// ---------------------------------------------------------------- E. unknown is not passed
{ // (1) an authoritative record whose card cannot validate a whole-course map (two named nines)
  const nines = BRI.holes.map((h, i) => ({ ...h, nine: i < 9 ? "Front" : "Back" }));
  const N = await prov("Nines Card Club", "Hartland, WI", BRI, nines);
  const r = (await hm(N)).j;
  ok(r.available && r.cid === N.id && r.geoState === "unchecked" && !r.assoc && !(await saved(`cid:${N.id}`)).found, `E: authoritative record, no card that can validate the map: served unchecked, NOT banked (${r.geoState})`);
  // (2) one hole of the official card altered so that exactly one mapped hole fails: "review" is not "ok"
  const alt = (hs) => hs.map((h) => (h.num === 3 ? { ...h, par: 3, yards: 140 } : h));
  const R = await prov("Review Card Club", "Hartland, WI", BRI, alt(BRI.holes), BRI.tees.map((t) => ({ ...t, holes: alt(t.holes) })));
  const rr = (await hm(R)).j;
  ok(rr.available && rr.assoc?.status === "review" && JSON.stringify(rr.holdHoles) === "[3]" && (await saved(`cid:${R.id}`)).found && (await saved(`cid:${R.id}`)).verified !== true, `E: one failing hole on an otherwise proven map: that hole is held, the map is saved for everyone and is not called verified (P13) (${rr.assoc?.status}, hold ${JSON.stringify(rr.holdHoles)})`);
  // (3) a course record made from a golfer's own card (P13): its card is not official, but the yardages on it are
  // measured against the ground like any other: the right course is shown and saved, never called verified or official
  await call("/api/round", { body: { name: "t", courseName: "Typed By Golfer", lat: BRI.lat, lng: BRI.lng, course: BRI.holes, players: [{ id: "p1", name: "A", hcp: 10 }] } });
  const g0 = (await hm({ lat: BRI.lat, lng: BRI.lng, name: "Typed By Golfer" }, { cid: null })).j;
  ok(!g0.cid && g0.trusted !== true && !((await cat("list")).courses || []).some((c) => c.name === "Typed By Golfer"), `E: a course typed for a round is not on record for anybody, and its map is nobody's checked map (${g0.available} ${g0.guidance} ${g0.geoState})`);
  await seedCourse(mf, { name: "Typed By Golfer", where: "", lat: BRI.lat, lng: BRI.lng, holes: BRI.holes }); // one from before course authority
  const g = (await hm({ lat: BRI.lat, lng: BRI.lng, name: "Typed By Golfer" }, { cid: null })).j;
  ok(g.available && !g.guidance && g.trusted !== true && (await cat(`getraw?id=${g.cid}`)).authoritative === false, `E: a golfer-created record whose card fits the ground gets its map; nothing about it becomes official (${g.geoState})`);
  // (4) a client card on an unknown course never makes it "plausible"
  const pc = (await call("/api/holemap", { body: { lat: BRI.lat, lng: BRI.lng, holes: 18, course: "Never Heard Of It", card: BRI.holes.map((h) => ({ num: h.num, par: h.par, yards: h.yards })) } })).j;
  ok(pc.available && pc.geoState === "unchecked" && pc.assoc?.private === true && !pc.validation && !pc.holdHoles, `E: a card the client sent judges only that response: state stays unchecked, never plausible (${pc.geoState}, ${pc.assoc?.status})`);
  const wrong = (await call("/api/holemap", { body: { lat: BRI.lat, lng: BRI.lng, holes: 18, course: "Never Heard Of It", card: BRI.holes.map((h) => ({ num: h.num, par: 3, yards: 120 })) } })).j;
  ok(wrong.available && wrong.guidance === "withheld" && wrong.geoState === "conflicting", "E: ... but it still protects that client: a clear mismatch with their card withholds distances");
  // (5) alternate paths. The catalog itself refuses an unvalidated automatic save, whoever calls it.
  const bad = (hs) => hs.map((h) => ({ ...h, par: 3, yards: 120 })); const W = await prov("Wrong Card Club", "Hartland, WI", BRI, bad(BRI.holes), BRI.tees.map((t) => ({ ...t, holes: bad(t.holes) })));
  const d1 = await cat("savemap", { coordkey: `cid:${N.id}`, name: "osm", map: rr }), d2 = await cat("savemap", { coordkey: `cid:${W.id}`, name: "osm", map: rr }), d3 = await cat("savemap", { coordkey: `cid:${W.id}`, name: "osm", map: rr, admin: true }), d4 = await cat("savemap", { coordkey: `cid:${W.id}`, name: "osm", map: { ...rr, holes: [] } });
  ok(d1.ok === false && d1.skipped === "not-validated" && d1.cardState === "layout" && d2.ok === false && d2.status === "mismatch" && d3.ok === false && d4.ok === false && !(await saved(`cid:${W.id}`)).found && !(await saved(`cid:${N.id}`)).found, `E: the catalog's own gate refuses a save with no validating card, a save its card contradicts, an "admin" save with no named actor and an empty map (${d1.skipped}/${d1.cardState}, ${d2.status})`);
  const f = await call("/api/holemap", { body: { lat: BRI.lat, lng: BRI.lng, holes: 18, course: "Wrong Card Club", courseId: W.id, force: true, admin: true, by: "attacker", verified: true, provenance: "admin", card: BRI.holes } });
  const sh = await call("/api/savehole", { body: { lat: BRI.lat, lng: BRI.lng, holeNum: 3, par: 4, courseId: W.id, mapCourse: "Wrong Card Club", holes: 18, force: true, admin: true, by: "attacker", green: { lat: BRI.lat + 0.001, lng: BRI.lng, src: "tap" } } });
  ok(f.j.available && sh.j.pending === true && !(await saved(`cid:${W.id}`)).found, "E: request fields named force / admin / verified are not forwarded: still nothing banked, and a golfer pin is still only a suggestion");
  const cm = await call("/api/coursemap", { body: { lat: BRI.lat, lng: BRI.lng, course: "Review Card Club", courseId: R.id, holes: [] } });
  ok(cm.status === 401, "E: the Course Mapper save needs the platform key");
}

// ---------------------------------------------------------------- F. validation bound to exact revisions
{ const C = await prov("Legend at Bristlecone", "Hartland, WI", BRI, BRI.holes, BRI.tees);
  const r1 = (await hm(C)).j; const s1 = await saved(`cid:${C.id}`); const raw1 = await cat(`getraw?id=${C.id}`);
  ok(r1.available && isBristle(r1) && r1.geoState === "plausible" && r1.validation?.status === "ok" && r1.validation.cardRev === raw1.cardRev && s1.found && s1.integrity?.validated === true && s1.integrity.stamp === "current" && s1.integrity.validatedAgainst.cardRev === raw1.cardRev && s1.integrity.geoSig === sigOf(s1.map),
    `F: official card + real geometry: banked, and the record says which scorecard revision and geometry it was validated against (${s1.integrity?.validatedAgainst?.cardRev}, ${s1.integrity?.geoSig})`);
  ok((await audit(C.id)).some((a) => a.op === "bank-validated"), "F: the bank is in the audit trail");
  const calls0 = osmCalls; const again = (await hm(C)).j;
  ok(again.validation?.stamp === "current" && osmCalls === calls0, "F: a current validation is honoured: the saved map is served with no provider call");
  // (a) a scorecard change that still fits (stroke indexes): the revision moves, and (P13) the saved map is
  //     judged against the new card in the same step, so the stamp is never left behind.
  const si = (hs) => hs.map((h) => ({ ...h, si: 19 - h.si }));
  const c1 = await call("/api/admin/courses/correct", { admin: true, body: { id: C.id, baseVersion: raw1.version, reason: "stroke index corrected", evidence: "club scorecard 2026 (test)", replace: { holes: si(BRI.holes), tees: BRI.tees.map((t) => ({ ...t, holes: si(t.holes) })), defaultTee: "Blue" } } });
  const raw2 = await cat(`getraw?id=${C.id}`); const s2 = await saved(`cid:${C.id}`);
  ok(c1.j.ok && raw2.cardRev !== raw1.cardRev && s2.integrity.stamp === "current" && s2.integrity.validatedAgainst.cardRev === raw2.cardRev && s2.integrity.cardRev === raw2.cardRev && s2.integrity.validated === true && s2.version === s1.version, `F: a scorecard change judges the saved map again at once: validated for ${s2.integrity?.validatedAgainst?.cardRev}, card is ${raw2.cardRev}`);
  const r2 = (await hm(C)).j; const s2b = await until(async () => { const x = await saved(`cid:${C.id}`); return x.integrity?.stamp === "current" ? x : null; });
  ok(r2.validation?.cardRev === raw2.cardRev && r2.validation.stamp === "current" && r2.geoState === "plausible" && s2b && s2b.integrity.validatedAgainst.cardRev === raw2.cardRev && s2b.version === s2.version, "F: the response is validated against the NEW revision, without touching the geometry (same map version)");
  // (b) a scorecard change the geometry cannot be (another course's official card): the saved map is no longer
  //     served as validated, whatever its old stamp said.
  const c2 = await call("/api/admin/courses/correct", { admin: true, body: { id: C.id, baseVersion: raw2.version, reason: "wrong card applied (test)", evidence: "Bergamont_2025.pdf (test)", replace: { holes: BER.holes, tees: BER.tees, defaultTee: "Blue" } } });
  const s3 = await saved(`cid:${C.id}`); const r3 = (await hm(C)).j;
  ok(c2.j.ok && s3.integrity.cardRev === s3.integrity.validatedAgainst?.cardRev && s3.integrity.validated === false && s3.integrity.status === "mismatch" && r3.available && r3.guidance === "withheld" && r3.geoState === "conflicting" && r3.validation?.status === "mismatch",
    `F: a stale map validated against the older revision is NOT served as validated once the scorecard contradicts it (${s3.integrity?.status}, guidance ${r3.guidance})`);
  { const old = (await hm(C, { hv: 0 })).j; ok(old.available && old.guidance === "withheld" && old.holes.length === r3.holes.length && old.holes.every((h) => h.held === true && h.greenC == null && h.line.length === 0) && r3.holes.some((h) => Array.isArray(h.greenC)), "D: (review) when the whole map's guidance is withheld, an older client is sent no hole geometry at all"); }
  // (b2) a scorecard that changes by any other way (a provider refresh) leaves an old stamp behind: it is stale, and the
  //      map is judged again before it is served as validated
  { const P = await prov("Legend at Bristlecone Refresh", "Delafield, WI", { ...BRI, lat: BRI.lat + 0.0003 }, BRI.holes, BRI.tees); await hm(P); const p0 = await saved(`cid:${P.id}`); const raw = await cat(`getraw?id=${P.id}`);
    const up = await cat("upsert", { id: P.id, name: "Legend at Bristlecone Refresh", where: "Delafield, WI", holes: si(BRI.holes), tees: BRI.tees.map((t) => ({ ...t, holes: si(t.holes) })), defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: raw.lat, lng: raw.lng });
    const now = await cat(`getraw?id=${P.id}`), p1 = await saved(`cid:${P.id}`);
    ok(p0.integrity?.stamp === "current" && up.id === P.id && now.cardRev !== raw.cardRev && p1.integrity.stamp === "stale" && p1.integrity.validatedAgainst.cardRev === raw.cardRev && p1.integrity.cardRev === now.cardRev, `F: a scorecard refreshed by the provider leaves the stored validation stale, and says so (${p1.integrity?.stamp}, made for ${p1.integrity?.validatedAgainst?.cardRev}, card is now ${now.cardRev})`); }
  // (c) the geometry signature binds too: an administrator's edit moves it and the stamp follows the new geometry
  const raw3 = await cat(`getraw?id=${C.id}`);
  await call("/api/admin/courses/correct", { admin: true, body: { id: C.id, baseVersion: raw3.version, reason: "official card restored", evidence: "Bristlecone_2026.pdf (test)", replace: { holes: BRI.holes, tees: BRI.tees, defaultTee: "Blue" } } });
  const back = (await hm(C)).j;
  ok(back.geoState === "plausible" && back.validation.cardRev === raw1.cardRev, "F: restoring the official card restores the validation (same content, same revision)");
  const mv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { admin: true })).j; const h1 = mv.saved.map.holes.find((h) => h.ref === 1);
  const ed = await call("/api/admin/courses/mapedit", { admin: true, body: { id: C.id, baseVersion: mv.saved.version, reason: "tee nudged", edits: [{ ref: 1, tee: [h1.tee[0] + 0.00005, h1.tee[1]] }] } });
  const s4 = await saved(`cid:${C.id}`);
  ok(ed.j.ok && s4.integrity.geoSig !== s1.integrity.geoSig && s4.integrity.stamp === "current" && s4.integrity.validatedAgainst.geoSig === s4.integrity.geoSig, "F: a geometry edit changes the signature and is stamped for the new geometry");
  ok(cardRevOf(BRI.holes, BRI.tees) === raw1.cardRev && cardRevOf(BRI.holes.map((h) => (h.num === 9 ? { ...h, par: h.par + 1 } : h)), BRI.tees) !== raw1.cardRev && cardRevOf(BRI.holes, BRI.tees.map((t, i) => (i ? t : { ...t, holes: t.holes.map((h) => (h.num === 2 ? { ...h, yards: h.yards + 1 } : h)) }))) !== raw1.cardRev, "F: the revision is the card's content: one par or one yard on one tee changes it");
}

// ---------------------------------------------------------------- G. similar courses in one provider answer
{ PAIR = true;
  const A = await prov("Twin Course Alpha", "Hartland, WI", { lat: BRI.lat + 0.0004, lng: BRI.lng }, BRI.holes, BRI.tees);
  const B = await prov("Twin Course Beta", "Hartland, WI", { lat: BRI.lat - 0.0004, lng: BRI.lng }, BER.holes, BER.tees);
  const a = (await hm(A)).j, b = (await hm(B)).j; const sa = await saved(`cid:${A.id}`), sb = await saved(`cid:${B.id}`);
  ok(a.available && isBristle(a) && a.validation?.status === "ok" && sa.found && isBristle(sa.map), `G: the course with Bristlecone's official card banks Bristlecone's ground (${a.validation?.status})`);
  ok(!(sb.found && isBristle(sb.map)) && !(isBristle(b) && b.guidance !== "withheld" && b.geoState !== "conflicting"), `G: the course with Bergamont's official card never banks Bristlecone's ground, and is never shown it as its own (banked ${sb.found ? (isBergamont(sb.map) ? "Bergamont" : "other") : "nothing"}, served ${isBergamont(b) ? "Bergamont" : isBristle(b) ? "Bristlecone withheld" : "none"})`);
  ok(assocReport(sa.map.holes, BER.rows).status === "mismatch", "G: (control) Bergamont's card on the banked Bristlecone ground is a mismatch, so the wrong pairing could not have passed");
  PAIR = false;
}

// ---------------------------------------------------------------- H. earlier name-keyed maps
{ const at = { lat: BRI.lat + 0.0011, lng: BRI.lng + 0.0011 }; const k = `${at.lat.toFixed(4)},${at.lng.toFixed(4)}`;
  const briGeo = (await saved(`cid:${(await cat(`courseident?name=${encodeURIComponent("Twin Course Alpha")}&lat=${BRI.lat + 0.0004}&lng=${BRI.lng}`)).cid}`)).map;
  const berGeo = (await hm({ lat: BER.lat, lng: BER.lng, name: "Unknown Bergamont" }, { cid: null })).j;
  ok(isBristle(briGeo) && isBergamont(berGeo), "H: (setup) real Bristlecone and Bergamont geometry in hand");
  // (1) an earlier VERIFIED name-keyed map whose geometry cannot be this course's authoritative card
  const L1 = await prov("Legacy Links", "Hartland, WI", at, BRI.holes, BRI.tees);
  await cat("savemap", { coordkey: `${k}|legacylinks`, name: "Legacy Links", map: { available: true, holes: berGeo.holes, counts: berGeo.counts }, verified: true });
  const before = await saved(`${k}|legacylinks`);
  const g = await cat(`getmap?key=${encodeURIComponent("cid:" + L1.id)}&legacy=${k}&namekey=${encodeURIComponent(k + "|legacylinks")}&course=${encodeURIComponent("Legacy Links")}&holes=18`);
  ok(g.found && g.unadopted === true && g.migrated === false && g.integrity?.validated === false && g.integrity.status === "mismatch" && !(await saved(`cid:${L1.id}`)).found, `H: reading by id finds the earlier map but does NOT copy it into the id key (unadopted ${g.unadopted}, ${g.integrity?.status})`);
  const ad = await cat("adoptmap", { key: `cid:${L1.id}`, legacy: k, nameKey: `${k}|legacylinks`, wantHoles: 18 });
  ok(ad.ok === false && /not validated/.test(ad.reason || "") && !(await saved(`cid:${L1.id}`)).found, `H: an explicit adoption of geometry that does not fit the authoritative card is refused (${ad.reason})`);
  const r = (await hm(L1)).j; const after = await saved(`${k}|legacylinks`); const sv = await saved(`cid:${L1.id}`);
  ok(r.available && r.trusted !== true && r.geoState !== "verified" && !(isBergamont(r) && r.guidance !== "withheld") && (!sv.found || isBristle(sv.map)) && JSON.stringify(after.map) === JSON.stringify(before.map) && after.version === before.version && after.verified === true,
    `H: the golfer is never shown the contradicted earlier map as verified or as guidance; it is not migrated and the earlier row is untouched (${r.geoState}, guidance ${r.guidance || "shown"})`);
  // (2) an earlier map that DOES fit: still no write on a read; the worker adopts it explicitly, validated and audited
  const at2 = { lat: BRI.lat - 0.0012, lng: BRI.lng - 0.0012 }; const k2 = `${at2.lat.toFixed(4)},${at2.lng.toFixed(4)}`;
  const L2 = await prov("Heritage Fit Club", "Hartland, WI", at2, BRI.holes, BRI.tees);
  await cat("savemap", { coordkey: `${k2}|heritagefitclub`, name: "Heritage Fit Club", map: { available: true, holes: briGeo.holes, counts: briGeo.counts }, verified: true });
  const leg2 = await saved(`${k2}|heritagefitclub`);
  const g2 = await cat(`getmap?key=${encodeURIComponent("cid:" + L2.id)}&legacy=${k2}&namekey=${encodeURIComponent(k2 + "|heritagefitclub")}&course=x&holes=18`);
  ok(g2.found && g2.unadopted === true && g2.integrity.validated === true && !(await saved(`cid:${L2.id}`)).found, "H: an earlier map that fits is also only OFFERED by a read (nothing written)");
  const calls0 = osmCalls; const r2 = (await hm(L2)).j; const sv2 = await saved(`cid:${L2.id}`); const au = await audit(L2.id);
  ok(r2.available && r2.geoState === "plausible" && sv2.found && !sv2.unadopted && sigOf(sv2.map) === sigOf(briGeo) && sv2.integrity.stamp === "current" && au.some((a) => a.op === "adopt-validated") && osmCalls === calls0,
    `H: through the validated path it becomes the course's map: adopted, stamped and audited, with no provider call (${au.map((a) => a.op).join(",")})`);
  // (review) the earlier row was marked verified under its name/coordinate key: the automatic adoption does not carry
  // that flag to the course. Only an administrator's own assignment keeps an earlier verification.
  ok(leg2.verified === true && sv2.verified !== true && r2.trusted !== true && r2.geoState !== "verified", `H: a map adopted automatically arrives UNVERIFIED although the earlier row was verified (${sv2.verified}, ${r2.geoState})`);
  // (3) a non-authoritative course: the earlier map is served for the response, unchecked, and never copied
  const at3 = { lat: BRI.lat + 0.0023, lng: BRI.lng - 0.0021 }; const k3 = `${at3.lat.toFixed(4)},${at3.lng.toFixed(4)}`;
  const L3 = { ...(await cat("upsert", { name: "Golfer Made Club", where: "Hartland, WI", lat: at3.lat, lng: at3.lng, holes: BRI.holes, source: "scan-user" })), name: "Golfer Made Club", ...at3 };
  await cat("savemap", { coordkey: `${k3}|golfermadeclub`, name: "Golfer Made Club", map: { available: true, holes: briGeo.holes, counts: briGeo.counts }, verified: true });
  const r3 = (await hm(L3)).j;
  ok(r3.available && !r3.guidance && r3.trusted !== true && (await saved(`cid:${L3.id}`)).verified !== true, `H: an earlier map whose holes fit the card on record is used for a course with no official card too, and never as verified (P13; ${r3.geoState})`);
}

// ---------------------------------------------------------------- I. verified map, one contradicted hole
{ const C = await prov("Verified Conflict Club", "Hartland, WI", { lat: BRI.lat, lng: BRI.lng + 0.0015 }, BRI.holes, BRI.tees);
  await hm(C); let mv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { admin: true })).j;
  const vr = await call("/api/admin/courses/mapedit", { admin: true, body: { id: C.id, baseVersion: mv.saved.version, verify: true, reason: "checked hole by hole", evidence: "aerial imagery 2026 + club yardage book (test)" } });
  const v0 = (await hm(C)).j; const s0 = await saved(`cid:${C.id}`); const a0 = await audit(C.id);
  ok(vr.j.ok && v0.trusted === true && v0.geoState === "verified" && !v0.holdHoles && !v0.conflict && s0.verified === true, "I: (setup) verified through the audited admin path; the official card agrees: no hole held");
  // The authoritative scorecard is corrected and now contradicts the verified geometry on hole 3 only.
  const K = 3, alt = (hs, y) => hs.map((h) => (h.num === K ? { ...h, par: 3, yards: y } : h));
  const correct = async (y, why) => { const raw = await cat(`getraw?id=${C.id}`); return call("/api/admin/courses/correct", { admin: true, body: { id: C.id, baseVersion: raw.version, reason: why, evidence: "official scorecard (test)", replace: { holes: alt(BRI.holes, y), tees: BRI.tees.map((t) => ({ ...t, holes: alt(t.holes, y) })), defaultTee: "Blue" } } }); };
  ok((await correct(140, "hole 3 re-rated")).j.ok, "I: (setup) scorecard correction applied");
  const v1 = (await hm(C)).j; const s1 = await saved(`cid:${C.id}`); const raw1 = await cat(`getraw?id=${C.id}`);
  ok(v1.available && v1.trusted === true && v1.geoState === "verified" && v1.guidance !== "withheld" && JSON.stringify(v1.conflict) === `[${K}]` && JSON.stringify(v1.holdHoles) === `[${K}]` && v1.holes.length === 18,
    `I: the contradicted hole is flagged AND its guidance withheld; the other 17 holes are untouched (conflict ${JSON.stringify(v1.conflict)}, hold ${JSON.stringify(v1.holdHoles)}, guidance ${v1.guidance || "shown"})`);
  // (review) the hold is enforced by the SERVER for a client that does not say it enforces holds itself (an app
  // build from before the holds existed keeps running on phones): it is sent no geometry for the held hole.
  { const old = (await hm(C, { hv: 0 })).j; const hk = old.holes.find((h) => h.ref === K), other = old.holes.find((h) => h.ref === K + 1), full = v1.holes.find((h) => h.ref === K);
    ok(old.available && old.holes.length === 18 && JSON.stringify(old.holdHoles) === `[${K}]` && hk.held === true && hk.greenC == null && hk.tee == null && hk.line.length === 0 && hk.hazards.length === 0 && hk.fairways.length === 0 && JSON.stringify(old.serverHeld) === `[${K}]`,
      `I: an older client is sent hole ${K} with no tee, green, line or hazards, so it has nothing to measure to (${JSON.stringify(Object.keys(hk))})`);
    ok(Array.isArray(other.greenC) && other.line.length >= 2 && !other.held && JSON.stringify(other) === JSON.stringify(v1.holes.find((h) => h.ref === K + 1)), "I: the other 17 holes reach it unchanged");
    ok(Array.isArray(full.greenC) && full.line.length >= 2 && !full.held && !v1.serverHeld, "I: the current app (which declares that it enforces holds) still receives the held hole's geometry, to draw the hole without distances");
    const oldPost = (await call("/api/holemap", { body: { lat: C.lat, lng: C.lng, holes: 18, courseId: C.id, course: C.name } })).j, newPost = (await call("/api/holemap", { body: { lat: C.lat, lng: C.lng, holes: 18, courseId: C.id, course: C.name, hv: 1 } })).j;
    ok(oldPost.holes.find((h) => h.ref === K).held === true && oldPost.holes.find((h) => h.ref === K).greenC == null && Array.isArray(newPost.holes.find((h) => h.ref === K).greenC), "I: the same on the POST form of the request");
    ok(JSON.stringify((await saved(`cid:${C.id}`)).map) === JSON.stringify(s1.map), "I: and the stored map is untouched by what one client is sent"); }
  ok(JSON.stringify(s1.map) === JSON.stringify(s0.map) && s1.version === s0.version && s1.verified === true && (await audit(C.id)).length >= a0.length && (await audit(C.id)).some((a) => a.op === "admin-verify"), "I: the verified geometry, its version, its verified state and its audit history are untouched");
  ok(raw1.holes.find((h) => h.num === K).par === 3 && raw1.holes.find((h) => h.num === K).si === BRI.holes[K - 1].si, "I: the official par and stroke index stay exactly as the administrator set them");
  mv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { admin: true })).j;
  ok(JSON.stringify(mv.integrity?.conflict) === `[${K}]` && JSON.stringify(mv.integrity.hold) === `[${K}]` && mv.issues.some((i) => i.code === "verified-conflict" && i.hole === K && i.severity === "block") && mv.cardRev === raw1.cardRev, `I: the admin view lists the conflict with the revision pair to review (${mv.integrity?.cardRev}, ${mv.integrity?.geoSig})`);
  // resolution: admin only, reasoned, evidenced, bound to what was reviewed
  const body = { id: C.id, holes: [K], reason: "hole 3 plays from the forward par-3 tee this season; map checked", evidence: "superintendent email 2026-12-20 (test)", cardRev: mv.integrity.cardRev, geoSig: mv.integrity.geoSig };
  const e401 = await call("/api/admin/courses/mapresolve", { body }), eNone = await call("/api/admin/courses/mapresolve", { admin: true, body: { ...body, holes: [] } }),
    eStale = await call("/api/admin/courses/mapresolve", { admin: true, body: { ...body, cardRev: s0.integrity.cardRev } }), eNoRev = await call("/api/admin/courses/mapresolve", { admin: true, body: { ...body, cardRev: undefined, geoSig: undefined } }), eHole = await call("/api/admin/courses/mapresolve", { admin: true, body: { ...body, holes: [K, 9] } });
  ok(e401.status === 401 && eNone.j.ok !== true && eStale.status === 409 && eStale.j.error === "stale-review" && eNoRev.j.error === "stale-review" && eHole.j.error === "not-in-conflict" && JSON.stringify((await hm(C)).j.holdHoles) === `[${K}]`,
    `I: a resolution needs the platform key, the CURRENT revision pair and a hole that is in conflict; refusals change nothing (${e401.status}, ${eNone.j.error}, ${eStale.j.error}, ${eHole.j.error})`);
  const okr = await call("/api/admin/courses/mapresolve", { admin: true, body }); const v2 = (await hm(C)).j; const s2 = await saved(`cid:${C.id}`); const a2 = await audit(C.id);
  ok(okr.j.ok && !v2.holdHoles && JSON.stringify(v2.conflict) === `[${K}]` && JSON.stringify(v2.resolvedHoles) === `[${K}]` && v2.trusted === true, `I: the administrator's resolution restores guidance on that hole; the conflict stays visible as resolved (hold ${JSON.stringify(v2.holdHoles)}, resolved ${JSON.stringify(v2.resolvedHoles)})`);
  ok(a2.some((a) => a.op === "conflict-resolve" && /forward par-3 tee/.test(a.reason) && /superintendent/.test(a.evidence) && /^admin-key:/.test(a.by)) && a2.some((a) => a.op === "conflict-resolve.refused") && JSON.stringify(s2.map) === JSON.stringify(s0.map) && s2.version === s0.version && (await cat(`getraw?id=${C.id}`)).cardRev === raw1.cardRev,
    "I: the resolution (and each refusal) is audited with who, why and evidence; geometry and scorecard are unchanged by it");
  // a later scorecard change re-opens it
  ok((await correct(145, "hole 3 yardage updated")).j.ok, "I: (setup) a later scorecard change");
  const v3 = (await hm(C)).j; const s3 = await saved(`cid:${C.id}`);
  ok(JSON.stringify(v3.holdHoles) === `[${K}]` && !v3.resolvedHoles && s3.integrity.resolved.length === 0 && JSON.stringify(s3.map) === JSON.stringify(s0.map), `I: the resolution lapses when the scorecard changes: the hole is held again until it is reviewed again (hold ${JSON.stringify(v3.holdHoles)})`);
  // resolve again for the new revision, then a geometry change re-opens it too
  mv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { admin: true })).j;
  const again = await call("/api/admin/courses/mapresolve", { admin: true, body: { ...body, cardRev: mv.integrity.cardRev, geoSig: mv.integrity.geoSig } });
  ok(again.j.ok && !(await hm(C)).j.holdHoles, "I: reviewed again for the new revision: restored");
  const h9 = mv.saved.map.holes.find((h) => h.ref === 9);
  const ed = await call("/api/admin/courses/mapedit", { admin: true, body: { id: C.id, baseVersion: mv.saved.version, reason: "hole 9 tee corrected", evidence: "aerial imagery 2026 (test)", edits: [{ ref: 9, tee: [h9.tee[0] + 0.00006, h9.tee[1]] }] } });
  const v4 = (await hm(C)).j;
  ok(ed.j.ok && ed.j.verified === true && JSON.stringify(v4.holdHoles) === `[${K}]` && v4.trusted === true, `I: the resolution lapses when the geometry changes too (hold ${JSON.stringify(v4.holdHoles)})`);
  // revoke, and what cannot be resolved
  mv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { admin: true })).j;
  await call("/api/admin/courses/mapresolve", { admin: true, body: { ...body, cardRev: mv.integrity.cardRev, geoSig: mv.integrity.geoSig } });
  const rv = await call("/api/admin/courses/mapresolve", { admin: true, body: { id: C.id, holes: [K], revoke: true, reason: "resolved in error" } });
  ok(rv.j.ok && rv.j.revoked === 1 && JSON.stringify((await hm(C)).j.holdHoles) === `[${K}]` && (await audit(C.id)).some((a) => a.op === "conflict-reopen"), "I: an administrator can withdraw a resolution (audited); the hole is held again");
  const U = await prov("Unverified Review Club", "Hartland, WI", { lat: BRI.lat, lng: BRI.lng - 0.0016 }, BRI.holes, BRI.tees);
  await hm(U); const su = await saved(`cid:${U.id}`);
  const nu = await call("/api/admin/courses/mapresolve", { admin: true, body: { id: U.id, holes: [K], reason: "trying", evidence: "nothing at all", cardRev: su.integrity.cardRev, geoSig: su.integrity.geoSig } });
  ok(su.found && nu.j.ok === false && nu.j.error === "not-verified", "I: only a VERIFIED map's conflict can be resolved this way");
  // the geometry QA sweep never changes geometry, verification or resolutions
  const q = await call("/api/admin/courses/geoqa", { admin: true, body: { limit: 25 } }); const s5 = await saved(`cid:${C.id}`);
  ok(q.j.ok && s5.verified === true && s5.version === (await saved(`cid:${C.id}`)).version && JSON.stringify(s5.integrity.hold) === `[${K}]`, "I: the geometry QA sweep renews diagnostics only");
}

// ---------------------------------------------------------------- J. mapIssues (pure)
{ const codes = (x) => mapIssues(x).map((i) => `${i.code}${i.hole != null ? "#" + i.hole : ""}:${i.severity}`);
  const line = (i, yds) => { const la = 44.0 + i * 0.006; return [[la, -90], [la + (yds * 0.9144) / 111195, -90]]; };
  const card = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, yards: 400 }));
  const holes = card.map((h, i) => { const l = line(i, 398); return { ref: h.num, line: l, tee: l[0], greenC: l[1] }; });
  const map = (hs, extra = {}) => ({ available: true, holes: hs, ...extra });
  ok(codes({ map: map(holes), card, cardState: "authoritative" }).length === 0, "J: a complete map that fits an authoritative card has no issues");
  ok(codes({ map: { available: false, reason: "provider-unavailable" }, card, cardState: "authoritative" }).join() === "provider-outage:info" && codes({ map: { available: false, reason: "no-geometry" }, card, cardState: "authoritative" }).join() === "map-missing:review" && codes({ map: null, cardState: "absent" }).join() === "card-absent:review,map-missing:review", "J: a provider outage is told apart from genuinely absent geometry and from no map at all");
  const c1 = codes({ map: map(holes.filter((h) => h.ref !== 6).map((h) => (h.ref === 5 ? { ...h, line: line(4, 120), greenC: line(4, 120)[1] } : h.ref === 9 ? { ...h, ref: 8 } : h))), card, cardState: "authoritative" });
  ok(c1.includes("hole-missing#6:review") && c1.includes("hole-missing#9:review") && c1.includes("hole-fails-card#5:block") && c1.includes("duplicate-number#8:block"), `J: missing hole, failing hole and duplicate number are each named per hole (${c1.join(" ")})`);
  const c2 = codes({ map: map(holes.map((h) => (h.ref === 3 ? { ref: 3, line: [], tee: null, greenC: null } : h))), card, cardState: "authoritative" });
  ok(c2.includes("green-missing#3:review") && c2.includes("tee-missing#3:review"), "J: a hole with no tee or green is reported");
  const bad5 = holes.map((h) => (h.ref === 5 ? { ...h, line: line(4, 120), greenC: line(4, 120)[1] } : h));
  const cv = codes({ map: map(bad5), card, cardState: "authoritative", verified: true }), cr = codes({ map: map(bad5), card, cardState: "authoritative", verified: true, resolved: [5] });
  ok(cv.includes("verified-conflict#5:block") && !cv.includes("course-mismatch:block") && cr.includes("verified-conflict-resolved#5:info") && !cr.some((c) => c.startsWith("verified-conflict#")), `J: a contradicted hole of a verified map blocks that hole until resolved (${cv.join(" ")})`);
  ok(codes({ map: map(holes, { ambiguous: { dup: [1, 2], suffixed: 0 } }), card, cardState: "authoritative" }).includes("ambiguous-build:block") && codes({ map: map(holes), cardState: "not-authoritative", banked: false }).join() === "card-not-authoritative:info,unbanked:info,map-unvalidated:review" /* WCA: no card validates it */ && codes({ map: map(holes), cardState: "layout" }).join() === "layout-unvalidated:info,map-unvalidated:review" && !codes({ map: map(holes), card, cardState: "authoritative" }).some((c) => c.startsWith("map-unvalidated")) && !codes({ map: map(holes), cardState: "absent" }).some((c) => c.startsWith("map-unvalidated")) && codes({ map: map(holes), card: card.map((c) => ({ ...c, par: null })), cardState: "authoritative" }).includes("card-incomplete:review") && codes({ map: map(holes), card, cardState: "authoritative", stamp: "stale" }).includes("validation-stale:info"),
    "J: ambiguous builds, non-authoritative / absent / incomplete scorecards, nines selections, stale validations and unbanked maps each have their own code");
  ok(geoSigOf(holes) === geoSigOf([...holes].reverse()) && geoSigOf(holes) !== geoSigOf(holes.map((h) => (h.ref === 2 ? { ...h, ref: 3 } : h))) && geoSigOf(holes) !== geoSigOf(holes.map((h) => (h.ref === 2 ? { ...h, greenC: [h.greenC[0] + 0.00002, h.greenC[1]] } : h))), "J: the geometry signature ignores storage order and changes with a number or a 2 m move");
}

await mf.dispose();
console.log(`P12R3 shared-map integrity: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
