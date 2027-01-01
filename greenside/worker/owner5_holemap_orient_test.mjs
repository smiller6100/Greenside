// OWNER5-HOLE (O5-05) — OSM hole ways drawn BACKWARDS (green -> tee) are re-oriented by the real worker's hole-map
// parse, so the served tee is the real tee and the client's playing view (tee at the bottom, green at the top) points
// the right way. Forward-drawn ways are untouched; a way whose start is near a DIFFERENT hole's green is untouched.
// Real worker bundle + DOs in miniflare; Overpass is a local mock (no network).
// Run: node worker/owner5_holemap_orient_test.mjs  (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DO = (c) => ({ className: c, useSQLite: true });
const O = [44.2101, -89.4302];
const at = (northM, eastM = 0) => [O[0] + northM / 110540, O[1] + eastM / (111320 * Math.cos((O[0] * Math.PI) / 180))];
const gg = (pts) => pts.map(([la, lo]) => ({ lat: la, lon: lo }));
const sq = (c, r) => { const [la, lo] = c; const dl = r / 110540, dn = r / (111320 * Math.cos((la * Math.PI) / 180)); return [[la - dl, lo - dn], [la - dl, lo + dn], [la + dl, lo + dn], [la + dl, lo - dn], [la - dl, lo - dn]]; };
// three holes running north: 1 forward, 2 drawn BACKWARDS, 3 forward with its tee 20 m from hole 1's green (tight
// routing) and its end on its own green, so it must never be reversed. (Green centres are polygon centroids: <6 m.)
const T = [at(0, 0), at(0, 120), at(340, 240)];
const G = [at(360, 0), at(360, 120), at(700, 240)];
const T3 = at(372, 20);   // hole 3 starts right beside hole 1's green
const els = () => [
  { type: "way", id: 1, tags: { leisure: "golf_course", name: "Orient Links" }, geometry: gg([at(-200, -200), at(-200, 600), at(900, 600), at(900, -200), at(-200, -200)]) },
  { type: "way", id: 11, tags: { golf: "hole", ref: "1", par: "4" }, geometry: gg([T[0], at(180, 5), G[0]]) },
  { type: "way", id: 12, tags: { golf: "hole", ref: "2", par: "4" }, geometry: gg([G[1], at(180, 125), T[1]]) },   // drawn backwards
  { type: "way", id: 13, tags: { golf: "hole", ref: "3", par: "4" }, geometry: gg([T3, at(540, 200), G[2]]) },
  ...G.map((g, i) => ({ type: "way", id: 21 + i, tags: { golf: "green" }, geometry: gg(sq(g, 14)) })),
];
const outboundService = async (req) => {
  const u = new URL(req.url);
  if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: els() }), { headers: { "content-type": "application/json" } });
  return new Response("blocked in tests", { status: 503 });
};
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", outboundService,
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("OWNER5-HOLE hole-map orientation (real worker)");
const r = await mf.dispatchFetch("http://127.0.0.1:8787/api/holemap", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.77" }, body: JSON.stringify({ lat: O[0], lng: O[1], holes: 3, card: [], hv: 1 /* the geometry itself is under test; WCA: with no scorecard its guidance is withheld and a client that does not apply holds gets no geometry */ }) });
const body = await r.json().catch(() => ({}));
ok(body.available && Array.isArray(body.holes) && body.holes.length === 3, `hole map served with 3 holes (${body.holes?.length})`);
const m = (a, b) => Math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * Math.cos((O[0] * Math.PI) / 180));
const byRef = (n) => (body.holes || []).find((h) => h.ref === n) || {};
const h1 = byRef(1), h2 = byRef(2), h3 = byRef(3);
if (process.env.O5_DEBUG) console.log(JSON.stringify(body.holes.map((h) => ({ ref: h.ref, tee: h.tee, gc: h.greenC }))), JSON.stringify({ T, G, T3 }));
ok(m(h1.tee, T[0]) < 1 && m(h1.greenC, G[0]) < 6, "hole 1 (drawn tee -> green): unchanged");
ok(m(h2.tee, T[1]) < 1, `hole 2 (drawn green -> tee): the tee is the real tee (${h2.tee && m(h2.tee, T[1]).toFixed(1)} m off)`);
ok(m(h2.greenC, G[1]) < 6, "hole 2: the green is its own green");
ok(Array.isArray(h2.line) && m(h2.line[0], T[1]) < 1 && m(h2.line[h2.line.length - 1], G[1]) < 1, "hole 2: the line of play runs tee -> green");
ok(h2.teeToGreenYds > 350 && h2.teeToGreenYds < 420, `hole 2: tee -> green yardage is the hole's (${h2.teeToGreenYds})`);
ok(m(h3.tee, T3) < 1 && m(h3.greenC, G[2]) < 6, "hole 3 (tee beside another hole's green, end on its own green): not reversed");
await mf.dispose();
console.log(`\nOWNER5-HOLE holemap orientation: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
