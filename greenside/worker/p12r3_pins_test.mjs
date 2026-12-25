// P12 round 3 — golfer pin suggestions: plausibility, binding, abuse controls and the review queue.
// The real worker (Miniflare) with the real Bristlecone OpenStreetMap fixture and its official Legend Clubs scorecard.
//   P. the pure rules (worker/pinSuggest.ts): each refusal and each flag, and near-duplicate detection
//   A. plausibility through POST /api/savehole: impossible coordinates, far from the course, off the mapped course,
//      a tee-green distance that cannot be this scorecard hole; a plausible pin is filed; nothing changes the shared map
//   B. binding: course id + layout + scorecard revision + geometry signature; a scorecard change or a change to that
//      hole's geometry makes the suggestion stale; a stale suggestion is refused unless re-reviewed against the
//      CURRENT revisions; a device that pinned against an older map files a stale suggestion from the start
//   C. abuse controls: per-address and per-account rate limits (the pin stays private, nothing is filed), near-identical
//      pins merge into one row with a reporter count, one open suggestion per reporter per hole, per-hole / per-course
//      / per-reporter / global caps, bounded history; guests and accounts are both accepted, with different budgets
//   D. review: what the administrator is shown (existing geometry, scorecard row, deltas, workspace deep link), both
//      decisions need a reason and are audited, an accept writes a restorable revision; never automatic
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//        npx esbuild worker/pinSuggest.ts --bundle --format=esm --outfile=pinsuggest_bundle.mjs --log-level=error
//        npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ENG from "../assoc_bundle.mjs";
import * as PS from "../pinsuggest_bundle.mjs";
const { cardFromRecord, geoSigOf, geoMeters } = ENG;
const { pinPlausibility, samePin, validCoord, PIN_RULES, PIN_CAPS, PIN_RATES } = PS;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 golfer pin suggestions (plausibility, binding, abuse controls, review)");

const cardF = J("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), OSM = J("worker/fixtures/osm/legend_bristlecone.json");
const TEES = cardF.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardF.rows[t.parRow][i], si: cardF.rows[t.siRow][i], yards: y })) }));
const BLUE = TEES.find((t) => t.name === "Blue").holes, ROWS = cardFromRecord(BLUE, TEES);
const AT = { lat: 43.1141, lng: -88.3225 };
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const near = m && Math.abs(Number(m[1]) - AT.lat) < 0.06 && Math.abs(Number(m[2]) - AT.lng) < 0.08; return new Response(JSON.stringify({ elements: near ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250)}.${(ipn++ % 250) + 1}`;
const call = async (p, { body, admin, method, ip, acct } = {}) => { const r = await mf.dispatchFetch(base + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": ip || fip(), ...(admin ? { "x-admin-key": "K" } : {}), ...(acct ? { "x-account-id": acct.id, "x-account-secret": acct.secret } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 50)); } };
const mkAcct = async (n) => { const r = await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) }); const d = await r.json(); return { id: d.accountId, secret: d.secret }; };
const move = (p, north, east) => [p[0] + north / 110540, p[1] + east / (111320 * Math.cos((p[0] * Math.PI) / 180))];
const ll = (p) => ({ lat: p[0], lng: p[1], src: "tap" });

// ---------------------------------------------------------------- P. pure rules
{ const T = [43.0, -88.0], G = move(T, 350, 0); // a 350 m (383 yd) hole
  const mapHoles = Array.from({ length: 9 }, (_, i) => ({ ref: i + 1, tee: move(T, 0, i * 120), greenC: move(G, 0, i * 120) }));
  const card = { num: 1, par: 4, yardsMin: 330, yardsMax: 395 };
  const P = (q) => pinPlausibility({ courseAt: T, mapHoles, holeNum: 1, card, tee: null, green: null, ...q });
  ok(validCoord([43, -88]) && !validCoord([0, 0]) && !validCoord([91, 0]) && !validCoord([10, 181]) && !validCoord([NaN, 1]) && !validCoord(["43", "-88"]) && !validCoord(null), "P: a real position is finite, in range and not 0,0");
  ok(P({ green: [0, 0] }).reason === "bad-coordinate" && P({ tee: [95, 10] }).reason === "bad-coordinate" && P({}).reason === "bad-coordinate" && pinPlausibility({ tee: T, green: null, holeNum: 0 }).reason === "bad-coordinate", "P: impossible coordinates, no pin at all and an impossible hole number are refused");
  ok(P({ green: move(T, 5600, 0) }).reason === "far-from-course" && P({ green: move(T, 4000, 0) }).reason === "off-course", "P: over 5 km from the course coordinate is refused; within it but over 1.5 km from every mapped hole is refused");
  const few = P({ green: move(T, 2500, 0), mapHoles: mapHoles.slice(0, 3) });
  ok(few.ok && few.flags.includes("far-from-mapped"), "P: with only a few holes mapped the same pin is filed and flagged (the mapped ground does not yet outline the course)");
  ok(P({ tee: T, green: move(T, 10, 0) }).reason === "bad-separation" && P({ tee: T, green: move(T, 1100, 0), mapHoles: [] }).reason === "bad-separation", "P: tee and green 10 m or 1100 m apart are refused");
  ok(P({ tee: T, green: move(T, 100, 0) }).reason === "card-distance" && P({ tee: T, green: move(T, 560, 0) }).reason === "card-distance", "P: 109 yds or 612 yds tee to green cannot be a 330-395 yd scorecard hole");
  const short = P({ tee: T, green: move(T, 170, 0) }), fine = P({ tee: move(T, 5, 0), green: move(G, -8, 3) });
  ok(short.ok && short.flags.includes("card-distance-review") && Math.abs(short.m.sepYds - 186) <= 2 , `P: about 186 yds on that hole is filed but flagged against the scorecard (${short.flags})`);
  ok(fine.ok && !fine.flags.length && fine.m.teeMoveM === 5 && fine.m.greenMoveM >= 8 && fine.m.greenMoveM <= 9 && Math.abs(fine.m.mappedYds - 383) <= 3 && fine.m.cardMin === 330 && fine.m.cardMax === 395, `P: a pin beside the mapped ends is plausible with the deltas measured (${JSON.stringify(fine.m)})`);
  const oneEnd = P({ green: move(G, 200, 0) });
  ok(oneEnd.ok && oneEnd.flags.includes("moves-far") && oneEnd.flags.includes("card-distance-review") && oneEnd.m.sepOwn === false && Math.abs(oneEnd.m.greenMoveM - 200) <= 2, "P: one pinned end is measured with the mapped other end: flagged, never refused on the mapped end's account");
  ok(P({ tee: T, green: move(T, 100, 0), card: null }).ok && P({ tee: T, green: move(T, 100, 0), card: { num: 1, par: 4 } }).ok, "P: with no scorecard yardage nothing is inferred from par");
  ok(samePin({ tee: T, green: G }, { tee: move(T, 5, 0), green: move(G, 0, 6) }) && !samePin({ tee: T, green: G }, { tee: move(T, 12, 0), green: G }) && !samePin({ tee: T, green: null }, { tee: T, green: G }) && !samePin({ tee: null, green: null }, { tee: null, green: null }), "P: near-identical = the same ends pinned, each within 8 m");
}

// ---------------------------------------------------------------- setup: a catalog course with its banked map
const C = await cat("upsert", { name: "Pin Test Bristlecone", where: "Hartland, WI", lat: AT.lat, lng: AT.lng, holes: BLUE, tees: TEES, source: "provider", coordSrc: "provider" });
const KEY = `cid:${C.id}`;
const saved = () => cat(`getmap?key=${encodeURIComponent(KEY)}`);
await call("/api/holemap", { body: { lat: AT.lat, lng: AT.lng, holes: 18, courseId: C.id } });
const m0 = await until(async () => { const s = await saved(); return s.found ? s : null; });
ok(m0 && m0.map.holes.length === 18, `setup: the course's map is banked under its id (${m0?.map?.holes?.length} holes)`);
const H = (n, m = m0) => m.map.holes.find((h) => h.ref === n);
const pinBody = (n, ends, extra = {}) => ({ lat: AT.lat, lng: AT.lng, holeNum: n, par: BLUE[n - 1].par, courseName: "Pin Test Bristlecone", mapCourse: "Pin Test Bristlecone", holes: 18, courseId: C.id, ...(ends.tee ? { tee: ll(ends.tee) } : {}), ...(ends.green ? { green: ll(ends.green) } : {}), ...extra });
const queue = async (q = "") => (await call(`/api/admin/courses/suggestions${q}`, { admin: true })).j;
const openN = async () => (await queue()).total;
const range = (n) => { const r = ROWS.find((x) => x.num === n); const ys = [r.yardsMin, r.yardsMax, r.yards, ...(r.tees || [])].filter((v) => v > 0); return [Math.min(...ys), Math.max(...ys)]; };

// ---------------------------------------------------------------- A. plausibility through the route
{ const v0 = m0.version, sig0 = geoSigOf(m0.map.holes);
  const bad = [{ ...pinBody(1, {}), green: { lat: 0, lng: 0, src: "tap" } }, { ...pinBody(1, {}), green: { lat: 95, lng: -88, src: "tap" } }, { ...pinBody(1, {}), tee: { lat: 43.1, lng: 200, src: "tap" } }, { ...pinBody(1, {}), lat: 0, lng: 0, green: ll(H(1).greenC) }, { ...pinBody(1, {}), green: { lat: "x", lng: null } }];
  const rs = []; for (const b of bad) rs.push((await call("/api/savehole", { body: b })).j);
  ok(rs.every((r) => r.ok === false && (r.reason === "bad-coordinate" || r.reason === "bad-input")) && rs.slice(0, 4).every((r) => r.reason === "bad-coordinate"), `A: impossible coordinates are refused (${rs.map((r) => r.reason)})`);
  const far = (await call("/api/savehole", { body: pinBody(1, { green: move(H(1).greenC, 6500, 0) }) })).j;
  const off = (await call("/api/savehole", { body: pinBody(1, { green: move([AT.lat, AT.lng], 0, 3600) }) })).j;
  ok(far.reason === "far-from-course" && off.reason === "off-course" && off.measures.nearestMappedM > 1500, `A: a pin 6.5 km away is refused, and one inside 5 km but ${off.measures?.nearestMappedM} m from every mapped hole is refused too`);
  const unk = { lat: 45.1, lng: -89.1, holeNum: 1, par: 4, courseName: "Nowhere GC", mapCourse: "Nowhere GC", holes: 18 };
  const unkFar = (await call("/api/savehole", { body: { ...unk, green: { lat: 45.2, lng: -89.1, src: "tap" } } })).j, unkOk = (await call("/api/savehole", { body: { ...unk, green: { lat: 45.103, lng: -89.1, src: "tap" } } })).j;
  ok(unkFar.reason === "far-from-course" && unkOk.ok && unkOk.filed === true, "A: for a course the catalog does not know the pin must lie within 5 km of where the round is");
  // the longest hole of the card: both ends pinned 90 m apart cannot be that hole
  const long = ROWS.map((r) => r.num).sort((a, b) => range(b)[0] - range(a)[0])[0], [lo, hi] = range(long);
  const t = H(long).tee, cardBad = (await call("/api/savehole", { body: pinBody(long, { tee: t, green: move(t, Math.max(25, Math.floor(lo * 0.3 / 1.0936)), 0) }) })).j;
  ok(cardBad.ok === false && cardBad.reason === "card-distance" && cardBad.measures.cardMin === lo && cardBad.measures.cardMax === hi, `A: hole ${long} (${lo}-${hi} yds on the official card) pinned ${cardBad.measures?.sepYds} yds tee to green is refused`);
  ok((await openN()) === 1, "A: none of the refused pins reached the queue (only the plausible unknown-course pin did)");
  const good = (await call("/api/savehole", { body: pinBody(2, { tee: move(H(2).tee, 4, 3), green: move(H(2).greenC, -5, 2) }) })).j;
  const after = await saved();
  ok(good.ok && good.pending === true && good.filed === true && good.hole?.ref === 2 && Array.isArray(good.flags) && !good.flags.length && after.version === v0 && geoSigOf(after.map.holes) === sig0, "A: a plausible pin is filed and returned for the golfer's device; the shared map is byte-for-byte where it was");
  ok((await call("/api/admin/courses/suggestions")).status === 401, "A: the queue is for administrators only");
}

// ---------------------------------------------------------------- B. binding and staleness
const raw0 = await cat(`getraw?id=${C.id}`);
{ const q = await queue(`?cid=${C.id}`), sg = q.suggestions.find((x) => x.hole === 2);
  const ident = await cat(`courseident?cid=${C.id}&lat=${AT.lat}&lng=${AT.lng}`);
  ok(sg && sg.cid === C.id && sg.layout === null && sg.key === KEY && sg.bound.cardRev === ident.cardRev && sg.bound.geoSig === geoSigOf(m0.map.holes) && sg.stale === false && sg.mapChanged === false, `B: the suggestion records the course id, layout, scorecard revision (${sg?.bound?.cardRev}) and geometry signature (${sg?.bound?.geoSig}) it was made against`);
  // a different hole's geometry changes (an administrator's own pin on hole 9): hole 2's suggestion is not stale
  const adminPin = await call("/api/savehole", { admin: true, body: pinBody(9, { green: move(H(9).greenC, 3, 0) }, { reason: "test: hole 9 green nudged" }) });
  const sgB = (await queue(`?cid=${C.id}`)).suggestions.find((x) => x.hole === 2);
  ok(adminPin.j.ok && sgB.mapChanged === true && sgB.stale === false && sgB.now.geoSig !== sgB.bound.geoSig, "B: a change to ANOTHER hole is reported (mapChanged) but does not make this hole's pin stale");
  // this hole's geometry changes
  await call("/api/savehole", { admin: true, body: pinBody(2, { green: move(H(2).greenC, 6, 0) }, { reason: "test: hole 2 green nudged" }) });
  const sgC = (await queue(`?cid=${C.id}`)).suggestions.find((x) => x.hole === 2);
  ok(sgC.stale === true && JSON.stringify(sgC.staleWhy) === '["geometry"]', `B: a change to THIS hole's geometry makes the pin stale (${sgC.staleWhy})`);
  const blind = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sgC.id, action: "accept", reason: "looks right" } });
  const vBefore = (await saved()).version;
  ok(blind.status === 409 && blind.j.error === "stale-suggestion" && blind.j.now.geoSig === sgC.now.geoSig && (await saved()).version === vBefore, "B: a stale pin cannot be accepted blindly (409 stale-suggestion, map untouched)");
  const half = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sgC.id, action: "accept", reason: "looks right", acceptStale: true, cardRev: sgC.bound.cardRev, geoSig: sgC.bound.geoSig } });
  ok(half.status === 409 && half.j.error === "stale-suggestion", "B: confirming against the OLD revisions is refused too: the review must name the current scorecard revision and geometry");
  // the scorecard changes as well
  const alt = (hs) => hs.map((h) => (h.num === 2 ? { ...h, yards: h.yards + 9 } : h));
  const cor = await call("/api/admin/courses/correct", { admin: true, body: { id: C.id, baseVersion: raw0.version, reason: "hole 2 re-measured", evidence: "official scorecard (test)", replace: { holes: alt(BLUE), tees: TEES.map((t) => ({ ...t, holes: alt(t.holes) })), defaultTee: "Blue" } } });
  const sgD = (await queue(`?cid=${C.id}`)).suggestions.find((x) => x.hole === 2);
  ok(cor.j.ok && sgD.stale && sgD.staleWhy.includes("scorecard") && sgD.staleWhy.includes("geometry") && sgD.now.cardRev !== sgD.bound.cardRev, `B: a scorecard correction makes it stale as well (${sgD.staleWhy})`);
  const okd = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sgD.id, action: "accept", reason: "re-checked against imagery after the correction", acceptStale: true, cardRev: sgD.now.cardRev, geoSig: sgD.now.geoSig } });
  const aud = await cat(`adminactivity?key=${encodeURIComponent(KEY)}`);
  ok(okd.j.ok && okd.j.status === "accepted" && (await saved()).version > vBefore && aud.activity.filter((a) => a.op === "suggestion-accept.refused").length === 2 && aud.activity.some((a) => a.op === "suggestion-accept" && a.evidence.includes(`made against scorecard ${sgD.bound.cardRev} / geometry ${sgD.bound.geoSig}, re-reviewed against ${sgD.now.cardRev} / ${sgD.now.geoSig}`)), "B: re-reviewed against the current revisions it is accepted; the refusals and what it was made against are in the audit trail");
  // a device that pinned against an older map says so
  const cur = await saved();
  const stalePin = (await call("/api/savehole", { body: pinBody(5, { green: move(H(5, cur).greenC, 4, 0) }, { seen: { cardRev: sgD.bound.cardRev, geoSig: "g18-zzzzzz" } }) })).j;
  const freshPin = (await call("/api/savehole", { body: pinBody(6, { green: move(H(6, cur).greenC, 4, 0) }, { seen: { cardRev: sgD.now.cardRev, geoSig: geoSigOf(cur.map.holes) } }) })).j;
  const junk = (await call("/api/savehole", { body: pinBody(7, { green: move(H(7, cur).greenC, 4, 0) }, { seen: { cardRev: "<script>", geoSig: { $ne: 1 } } }) })).j;
  const q2 = (await queue(`?cid=${C.id}`)).suggestions; const s5 = q2.find((x) => x.hole === 5), s6 = q2.find((x) => x.hole === 6), s7 = q2.find((x) => x.hole === 7);
  ok(stalePin.filed && s5.stale && s5.staleWhy.includes("scorecard") && s5.staleWhy.includes("geometry") && freshPin.filed && s6.stale === false && junk.filed && s7.stale === false && s7.bound.geoSig === s6.bound.geoSig, "B: a pin made on a device holding an older scorecard / map is stale from the start; a current one is not; a malformed claim is ignored");
}

// ---------------------------------------------------------------- C. abuse controls
{ const cur = await saved(); const n0 = await openN();
  // near-identical pins from three golfers become one row with a count
  const g8 = H(8, cur).greenC; const r = [];
  for (const d of [[0, 0], [3, 2], [-2, 4]]) r.push((await call("/api/savehole", { body: pinBody(8, { green: move(g8, 10 + d[0], d[1]) }) })).j);
  const rowsFor = async (h) => (await queue(`?cid=${C.id}`)).suggestions.filter((x) => x.hole === h);
  let s8 = await rowsFor(8);
  ok(r[0].count === 1 && r[1].merged && r[1].count === 2 && r[2].count === 3 && r[2].id === r[0].id && s8.length === 1 && s8[0].count === 3 && (await openN()) === n0 + 1, "C: three golfers pinning the same spot (within 8 m) make ONE suggestion with a count of 3");
  const ipA = "203.0.113.7";
  const a1 = (await call("/api/savehole", { ip: ipA, body: pinBody(8, { green: move(g8, 10, 1) }) })).j, a2 = (await call("/api/savehole", { ip: ipA, body: pinBody(8, { green: move(g8, 11, 0) }) })).j;
  s8 = await rowsFor(8);
  ok(a1.count === 4 && a2.count === 4 && s8.length === 1 && s8[0].count === 4, "C: the same guest address repeating the pin is counted once");
  // one open suggestion per reporter per hole: a moved pin replaces the earlier one
  const ipB = "203.0.113.8";
  const b1 = (await call("/api/savehole", { ip: ipB, body: pinBody(10, { green: move(H(10, cur).greenC, 20, 0) }) })).j, b2 = (await call("/api/savehole", { ip: ipB, body: pinBody(10, { green: move(H(10, cur).greenC, -20, 0) }) })).j;
  const s10 = await rowsFor(10);
  ok(b1.filed && b2.replaced && b2.id === b1.id && s10.length === 1 && Math.abs(s10[0].green[0] - move(H(10, cur).greenC, -20, 0)[0]) < 1e-7, "C: a golfer who moves their pin replaces their own earlier suggestion (one row)");
  // per-address rate limit for guests: the pin stays private, nothing is filed
  const ipC = "203.0.113.9"; const out = [];
  for (let i = 0; i < PIN_RATES.guestIp[0].max + 2; i++) out.push((await call("/api/savehole", { ip: ipC, body: pinBody(11, { green: move(H(11, cur).greenC, 12, i * 0.1) }) })).j);
  const before = await openN();
  const lim = out.filter((x) => x.filed === false);
  ok(lim.length === 2 && lim.every((x) => x.ok === true && x.pending === false && x.reason === "rate-limited" && x.hole?.ref === 11) && out.slice(0, PIN_RATES.guestIp[0].max).every((x) => x.filed === true), `C: a guest address is limited to ${PIN_RATES.guestIp[0].max} pins per 10 minutes; beyond that the pin is returned for the device and NOT filed`);
  const again = (await call("/api/savehole", { ip: ipC, body: pinBody(12, { green: move(H(12, cur).greenC, 12, 0) }) })).j;
  ok(again.filed === false && (await openN()) === before, "C: while limited, nothing more reaches the queue from that address");
  // accounts: accepted, attributed, with their own (larger) budget on any address
  const A = await mkAcct("Pin Golfer"); const outA = [];
  for (let i = 0; i < PIN_RATES.account[0].max + 1; i++) outA.push((await call("/api/savehole", { acct: A, body: pinBody(13, { green: move(H(13, cur).greenC, 12, i * 0.1) }) })).j);
  const s13 = await rowsFor(13);
  ok(outA.slice(0, PIN_RATES.account[0].max).every((x) => x.filed === true) && outA[PIN_RATES.account[0].max].reason === "rate-limited" && s13.length === 1 && s13[0].by === `acct:${A.id}`, `C: a signed-in golfer is attributed to the account and limited per account (${PIN_RATES.account[0].max} per 10 minutes) whatever address they use`);
  const forged = (await call("/api/savehole", { body: { ...pinBody(14, { green: move(H(14, cur).greenC, 12, 0) }), by: "acct:someone-else" }, acct: { id: A.id, secret: "wrong" } })).j;
  const s14 = await rowsFor(14);
  ok(forged.filed && s14.length === 1 && s14[0].by === "guest", "C: a wrong account secret (or a forged `by`) files as a guest, never under an account");
  // per-hole cap: the 13th distinct pin for one hole is not filed, and no earlier pin is pushed out
  const g15 = H(15, cur).greenC; const first = (await call("/api/savehole", { body: pinBody(15, { green: move(g15, 30, 0) }) })).j; const many = [first];
  for (let i = 1; i < PIN_CAPS.HOLE_OPEN + 1; i++) many.push((await call("/api/savehole", { body: pinBody(15, { green: move(g15, 30, i * 12) }) })).j);
  const s15 = await rowsFor(15);
  ok(many.slice(0, PIN_CAPS.HOLE_OPEN).every((x) => x.filed) && many[PIN_CAPS.HOLE_OPEN].filed === false && many[PIN_CAPS.HOLE_OPEN].reason === "course-queue-full" && many[PIN_CAPS.HOLE_OPEN].hole?.ref === 15 && s15.length === PIN_CAPS.HOLE_OPEN && s15.some((x) => x.id === first.id), `C: at most ${PIN_CAPS.HOLE_OPEN} open pins per hole; a flood cannot push a waiting pin out`);
  // per-reporter, per-course and global caps (driven at the catalog, as the worker would after the rate limit)
  const file = (key, hole, src, dx = 0) => cat("suggesthole", { coordkey: key, holeNum: hole, hole: { ref: hole, tee: null, greenC: [10 + hole * 0.001, 20 + dx * 0.001] }, hasGreen: true, by: "guest", src, at: [10, 20] });
  const perSrc = []; for (let i = 0; i < PIN_CAPS.SRC_OPEN_GUEST + 1; i++) perSrc.push(await file(`10.0000,20.0000|capcourse${i % 3}`, 1 + (i % 30), "ip:onesource"));
  ok(perSrc.slice(0, PIN_CAPS.SRC_OPEN_GUEST).every((x) => x.filed) && perSrc[PIN_CAPS.SRC_OPEN_GUEST].filed === false && perSrc[PIN_CAPS.SRC_OPEN_GUEST].reason === "too-many-open", `C: one guest source may have ${PIN_CAPS.SRC_OPEN_GUEST} pins waiting across all courses`);
  const acctSrc = []; for (let i = 0; i < PIN_CAPS.SRC_OPEN_GUEST + 1; i++) acctSrc.push(await file(`10.0000,20.0000|capacct${i % 3}`, 1 + (i % 30), "acct:oneaccount"));
  ok(acctSrc.every((x) => x.filed), `C: an account has a larger waiting budget (${PIN_CAPS.SRC_OPEN_ACCOUNT})`);
  let n = 0, lastKey = null; const K1 = "10.0000,20.0000|keycap";
  for (let h = 1; h <= 36 && !lastKey; h++) for (let i = 0; i < PIN_CAPS.HOLE_OPEN; i++) { const x = await file(K1, h, `ip:k${n}`, i * 2); if (x.filed) n++; else { lastKey = x; break; } }
  ok(n === PIN_CAPS.KEY_OPEN && lastKey && lastKey.reason === "course-queue-full", `C: one course's queue holds at most ${PIN_CAPS.KEY_OPEN} open pins (filed ${n})`);
  let total = await openN(), g = 0, lastG = null;
  for (let k = 0; !lastG && k < 400; k++) for (let h = 1; h <= 12 && !lastG; h++) for (let i = 0; i < 10; i++) { const x = await file(`11.0000,21.0000|glob${k}`, h, `ip:g${g++}`, i * 2); if (x.filed) total++; else { lastG = x; break; } }
  ok(total === PIN_CAPS.GLOBAL_OPEN && lastG && lastG.reason === "queue-full" && (await openN()) === PIN_CAPS.GLOBAL_OPEN, `C: the whole queue holds at most ${PIN_CAPS.GLOBAL_OPEN} open pins (reached ${total}); the list reports the total and returns at most 200`);
  const page = await queue();
  ok(page.suggestions.length === 200 && page.total === PIN_CAPS.GLOBAL_OPEN, "C: the review list is paged (200 newest) with the true total");
  // bounded history: decided rows for one map are trimmed
  let dismissed = 0; for (const s of (await queue(`?key=${encodeURIComponent(K1)}`)).suggestions.slice(0, 5)) { const d = await call("/api/admin/courses/suggestion", { admin: true, body: { id: s.id, action: "dismiss", reason: "cap test" } }); if (d.j.ok) dismissed++; }
  ok(dismissed === 5 && (await openN()) === PIN_CAPS.GLOBAL_OPEN - 5, "C: dismissing frees room in the queue");
}

// ---------------------------------------------------------------- D. the review workflow
{ const cur = await saved(); const q = (await queue(`?cid=${C.id}`)).suggestions; const s10 = q.find((x) => x.hole === 10);
  const h10 = H(10, cur), [lo, hi] = [s10.card.yardsMin, s10.card.yardsMax];
  ok(s10.existing && s10.existing.ref === 10 && JSON.stringify(s10.existing.greenC) === JSON.stringify(h10.greenC) && Array.isArray(s10.existing.line) && s10.around.length === 2 && s10.around.map((h) => h.ref).sort().join() === "11,9", "D: each pin comes with the hole as mapped now and its neighbours (for the map beside it)");
  ok(s10.card.par === BLUE[9].par && lo > 0 && hi >= lo && s10.card.state === "authoritative" && s10.card.unit === "yd" && s10.measures.greenMoveM === 20 && s10.measures.mappedYds > 0 && s10.measures.sepYds > 0 && s10.measures.teeMoveM === null, `D: and with the scorecard row (par ${s10.card.par}, ${lo}-${hi} yds) and the deltas (green moves ${s10.measures.greenMoveM} m, ${s10.measures.mappedYds} -> ${s10.measures.sepYds} yds)`);
  const u = new URLSearchParams(s10.link.split("?")[1]);
  ok(s10.link.startsWith(`course/${C.id}/map?`) && u.get("hole") === "10" && u.get("issue") === "pin-suggestion" && /^Golfer pin for hole 10: green, \d+ yds tee to green \(card \d+(-\d+)?\)$/.test(u.get("msg")) && u.get("msg").length <= 240 && !u.has("layout"), `D: and the workspace deep link for that hole (${s10.link.slice(0, 60)}...)`);
  const noReasonA = await call("/api/admin/courses/suggestion", { admin: true, body: { id: s10.id, action: "accept" } }), noReasonD = await call("/api/admin/courses/suggestion", { admin: true, body: { id: s10.id, action: "dismiss", reason: "  " } });
  ok(noReasonA.j.error === "reason-required" && noReasonD.j.error === "reason-required" && (await call("/api/admin/courses/suggestion", { body: { id: s10.id, action: "accept", reason: "x" } })).status === 401, "D: accept and dismiss both need a reason, and an administrator");
  const v = cur.version;
  const ac = await call("/api/admin/courses/suggestion", { admin: true, body: { id: s10.id, action: "accept", reason: "green centre confirmed on imagery" } });
  const after = await saved(); const revs = (await call(`/api/admin/courses/maprevs?id=${C.id}`, { admin: true })).j.revisions || [];
  const rv = revs.find((x) => x.op === "suggestion-accept" && x.version === after.version);
  ok(ac.j.ok && after.version === v + 1 && geoMeters(H(10, after).greenC, s10.green) < 1 && rv && rv.reason === "green centre confirmed on imagery" && /golfer pin #\d+, hole 10/.test(rv.evidence), "D: an accept moves the mapped green to the pin and writes a restorable revision with the reason");
  ok((await call("/api/admin/courses/suggestion", { admin: true, body: { id: s10.id, action: "accept", reason: "again" } })).status === 404, "D: a decided pin cannot be decided twice");
  // the other waiting pins for the course were not applied by anything but that decision
  const still = (await queue(`?cid=${C.id}`)).suggestions; const s8 = still.find((x) => x.hole === 8);
  ok(s8 && s8.count === 4 && geoMeters(H(8, after).greenC, H(8, cur).greenC) < 0.01, "D: a pin four golfers agree on is still only a suggestion: nothing is accepted automatically");
  const dz = await call("/api/admin/courses/suggestion", { admin: true, body: { id: s8.id, action: "dismiss", reason: "temporary green in play" } });
  const act = (await cat(`adminactivity?key=${encodeURIComponent(KEY)}`)).activity.find((a) => a.op === "suggestion-dismiss");
  ok(dz.j.ok && act && act.reason === "temporary green in play" && /reported by 4 golfers/.test(act.evidence), "D: a dismissal is audited with its reason and how many golfers had reported it");
}

console.log(`P12R3 pins: ${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
