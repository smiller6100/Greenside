// GAP 1(e) — provider demand of the round-creation map warm-up during an outage (real worker, miniflare, the real
// Legend at Bristlecone OSM fixture, stubbed provider).
// Before: a map the provider could not serve was never remembered by the warm-up, so EVERY round start at the course
// asked all five provider endpoints again (three Overpass mirrors, then the OpenStreetMap API twice). The clubhouse
// displays already had a provider memo (2 minutes for an outage, 15 minutes for "nothing mapped here"); the warm-up
// now reads and writes the same memo.
//   A  outage: the first round start asks the five endpoints; three more round starts ask none
//   B  the memo is the documented one: 120 s for an outage, and a clubhouse display honours it too
//   C  a golfer's own hole-map request never reads the memo: with the provider back, the golfer gets the map at once
//   D  when the memo has ended (the entry is removed here; miniflare's cache clock cannot be moved) the next round
//      start asks again, and the map is banked for everyone
//   E  "nothing mapped here": asked once, remembered for 900 s; a different course is its own question
// Build first: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs   (GAP1_BUNDLE overrides)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const JF = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 }, EMPTY = { lat: 45.2, lng: -91.3 }, EMPTY2 = { lat: 46.4, lng: -92.6 };
let down = true; const calls = [];
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.env.GAP1_BUNDLE || join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { calls.push(u.hostname); if (down) return new Response("down", { status: 504 });
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") { calls.push(u.hostname); return down ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 0; const fip = () => `198.51.${100 + Math.floor(ip / 250)}.${(++ip) % 250 + 1}`;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
const post = async (p, a, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(base + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await sleep(40); } };
/** the warm-up runs after the response: wait until the provider has not been asked for a full second */
const settle = async () => { let n = -1; while (n !== calls.length) { n = calls.length; await sleep(1000); } return calls.length; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const up = (name, at) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at });
const round = (c, at) => post("/api/round", null, { name: "Saturday", courseName: c.name, courseId: c.id, lat: at.lat, lng: at.lng, teeName: "Blue", players: [{ id: "p1", name: "Sam", hcp: 10 }], course: HOLES, formats: { net: true }, handicapMode: "full" });
const cache = (await mf.getCaches()).default;
const memo = async (c) => { const r = await cache.match(`https://cache/displaymap/v1/${encodeURIComponent(c.id)}`); return r ? { reason: (await r.json()).reason, cc: r.headers.get("cache-control") } : null; };
const savedMap = async (c) => { const r = await cat(`getmap?${new URLSearchParams({ key: `cid:${c.id}` })}`); return r; };

const HOME = await up("Riverside Links", AT), BARE = await up("Unmapped Meadows", EMPTY), BARE2 = await up("Other Meadows", EMPTY2);
ok(!!HOME.id && !!BARE.id && !!BARE2.id && HOME.id !== BARE.id, "setup: three catalog courses");

console.log("A outage: one ask per window, not one per round start");
const r1 = await round(HOME, AT); const n1 = await settle();
ok(r1.s === 200 && /^[A-Z0-9]{4,8}$/.test(r1.code || ""), `the round is created during the outage (${r1.s})`);
ok(n1 === 5 && calls.filter((h) => /overpass/.test(h)).length === 3 && calls.filter((h) => h === "api.openstreetmap.org").length === 2, `the first round start asks the five provider endpoints (${n1}: ${calls.join(", ")})`);
const more = []; for (let i = 0; i < 3; i++) more.push(await round(HOME, AT));
const n2 = await settle();
ok(more.every((r) => r.s === 200 && r.code), "three more rounds are created at the course");
ok(n2 === n1, `…and none of them asks the provider again (${n2 - n1} extra requests; before the fix 15)`);

console.log("B the documented memo, shared with the displays");
const m1 = await memo(HOME);
ok(!!m1 && m1.reason === "provider-unavailable" && m1.cc === "max-age=120", `the outage is remembered for 120 s (${JSON.stringify(m1)})`);
const A = { id: null, secret: null }; { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: "Owner" }) })); A.id = d.accountId; A.secret = d.secret; }
const org = (await post("/api/org/create", A, { name: "Riverside Club" })).orgId;
ok((await post(`/api/org/${org}/display-course`, A, { courseId: HOME.id })).ok === true, "a club shows this course on its display");
const cm = await get(`/api/org/${org}/course-map`, A); const n3 = await settle();
ok(cm.state === "unavailable" && cm.map === null, `the display says the map is unavailable (${cm.state})`);
ok(n3 === n2, `…from the same memo, without asking the provider (${n3 - n2} requests)`);

console.log("C a golfer's own request is never delayed by the memo");
down = false;
const g = await get(`/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&cid=${HOME.id}&course=${encodeURIComponent(HOME.name)}`); const n4 = calls.length;
ok((await memo(HOME)) !== null, "the memo is still in force");
ok(n4 > n3, `the golfer's hole-map request asks the provider anyway (${n4 - n3} requests)`);
ok(g.available === true && Array.isArray(g.holes) && g.holes.length === 18, `and gets the 18 mapped holes at once (${g.available}, ${g.holes && g.holes.length})`);
await settle();

console.log("D after the window the warm-up asks again");
{ // a second course at the same ground, never asked for by a golfer, so nothing is banked for it yet
  down = true; const TWIN = await up("Riverside Links North", { lat: AT.lat + 0.0002, lng: AT.lng });
  const c0 = calls.length; await round(TWIN, { lat: AT.lat + 0.0002, lng: AT.lng }); const c1 = await settle();
  ok(c1 - c0 === 5 && (await memo(TWIN))?.reason === "provider-unavailable", `outage at a second course: asked once (${c1 - c0}), remembered`);
  down = false;
  await round(TWIN, { lat: AT.lat + 0.0002, lng: AT.lng }); const c2 = await settle();
  ok(c2 === c1, `provider back, memo still in force: this round start does not ask (${c2 - c1}); it will within 120 s`);
  ok((await savedMap(TWIN)).found === false, "…and nothing is banked yet");
  ok(await cache.delete(`https://cache/displaymap/v1/${encodeURIComponent(TWIN.id)}`), "the memo ends (entry removed: the cache clock cannot be moved in the test)");
  await round(TWIN, { lat: AT.lat + 0.0002, lng: AT.lng }); const c3 = await settle();
  ok(c3 > c2, `the next round start asks the provider again (${c3 - c2} requests)`);
  const sv = await until(async () => { const s = await savedMap(TWIN); return s.found ? s : null; });
  ok(!!sv && sv.map && sv.map.available === true && sv.map.holes.length === 18, "and the validated map is banked for the course");
  ok((await memo(TWIN)) === null, "no memo is left behind by a successful load");
  const c4 = calls.length; await round(TWIN, { lat: AT.lat + 0.0002, lng: AT.lng }); const c5 = await settle();
  ok(c5 === c4, `later round starts read the banked map (${c5 - c4} provider requests)`);
}

console.log("E nothing mapped here");
{ const c0 = calls.length; await round(BARE, EMPTY); const c1 = await settle();
  ok(c1 - c0 === 5, `the provider is asked once (${c1 - c0} requests: the mirrors answer "nothing", then the OSM API twice)`);
  const m = await memo(BARE);
  ok(!!m && m.reason === "no-geometry" && m.cc === "max-age=900", `"nothing mapped here" is remembered for 900 s (${JSON.stringify(m)})`);
  await round(BARE, EMPTY); await round(BARE, EMPTY); const c2 = await settle();
  ok(c2 === c1, `two more round starts ask nobody (${c2 - c1})`);
  await round(BARE2, EMPTY2); const c3 = await settle();
  ok(c3 - c2 === 5 && (await memo(BARE2))?.reason === "no-geometry", `a different course is its own question (${c3 - c2} requests)`);
}

await mf.dispose();
console.log(`gap1_warm_outage_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
