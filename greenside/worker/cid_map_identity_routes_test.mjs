// WS-CID — saved hole maps keyed by the immutable catalog course/layout identity, against the REAL worker bundle +
// DOs (miniflare; no network: every outbound request fails, so only saved maps are served).
//   * identically named layouts at one facility; renamed courses (key unchanged); long names / normalized-name
//     collisions; nine-hole combinations at a 27-hole facility; unidentified legacy maps; verified maps never
//     overwritten; legacy rows never modified; old clients unchanged; client-claimed ids validated.
// Run: node worker/cid_map_identity_routes_test.mjs  (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  outboundService: async () => new Response("blocked in tests", { status: 503 }),
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("WS-CID map identity (real worker + DOs)");
const base = "http://127.0.0.1:8787";
let ip = 20;
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _raw: t, _status: r.status }; } };
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(ip++ % 200) + 1}`, ...h }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await J(r) }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const cat = ns.get(ns.idFromName("global"));
const doPost = async (p, b) => (await cat.fetch("https://do" + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const doGet = async (q) => (await cat.fetch("https://do/getmap?" + q)).json();
const at = (o, northM, eastM = 0) => [o[0] + northM / 110540, o[1] + eastM / (111320 * Math.cos((o[0] * Math.PI) / 180))];
const box = (c, r = 6) => [at(c, r), at(c, 0, r), at(c, -r), at(c, 0, -r)];
const mkHole = (ref, par, green, backYds) => { const start = at(green, -backYds / 1.09361); return { ref, par, line: [start, green], tee: start, greenC: green, green: box(green, 12), fairways: [], rough: [], hazards: [], tees: [box(start)], teeToGreenYds: backYds }; };
const mkMap = (n, o, par = 4) => ({ available: true, holes: Array.from({ length: n }, (_, i) => mkHole(i + 1, par, at(o, 600 * (i + 1)), 380)), counts: { found: n, courses: 1 } });
const card = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380, ...extra }));
const upsert = async (name, where, o, holes) => (await doPost("/upsert", { name, where, lat: o[0], lng: o[1], holes: holes || card(18), source: "admin" })).id;
const lk = (o) => `${o[0].toFixed(4)},${o[1].toFixed(4)}`;
const hm = (o, n, course, courseId, layout) => api("/api/holemap", { lat: o[0], lng: o[1], holes: n, card: [], ...(course ? { course } : {}), ...(courseId ? { courseId } : {}), ...(layout ? { layout } : {}) });
const tap = (o, dN) => ({ lat: at(o, dN)[0], lng: at(o, dN)[1], src: "tap" });

// ---------------- 1. Identically named layouts at one facility ----------------
{
  const C = [43.5001, -88.5002], K = lk(C);
  const idA = await upsert("Pine Hills", "Sheboygan, WI", C);
  const idB = await upsert("Pine Hills", "Sheboygan WI (Lake course)", at(C, 300));
  ok(idA && idB && idA !== idB, `two catalog rows with the same name at one facility (${idA}, ${idB})`);
  // An earlier WS-G name-scoped map exists for "Pine Hills" (cannot tell which layout it was)
  await doPost("/savemap", { coordkey: K + "|pinehills", name: "Pine Hills", map: mkMap(18, C) });
  const nameRowBefore = await doGet(`key=${encodeURIComponent(K + "|pinehills")}`);
  let r = await hm(C, 18, "Pine Hills", idA);
  ok(!r.body.available, "layout A is NOT handed the ambiguous name-keyed map (identical names)");
  const g = await doGet(`key=${encodeURIComponent("cid:" + idA)}&legacy=${K}&namekey=${encodeURIComponent(K + "|pinehills")}&course=Pine%20Hills&holes=18`);
  ok(!g.found && /ambiguous/.test(g.reason || ""), `reason recorded: ${g.reason}`);
  // Each layout maps its own holes under its own id key
  let s = await api("/api/savehole", { lat: C[0], lng: C[1], holeNum: 1, par: 4, courseName: "Pine Hills", mapCourse: "Pine Hills", holes: 18, courseId: idA, green: tap(C, 400), tee: tap(C, 50) }, { "x-admin-key": "K" });
  ok(s.body.ok && s.body.holes === 1, "layout A saves hole 1 to its id map");
  s = await api("/api/savehole", { lat: C[0], lng: C[1], holeNum: 1, par: 3, courseName: "Pine Hills", mapCourse: "Pine Hills", holes: 18, courseId: idB, green: tap(C, -300), tee: tap(C, -150) }, { "x-admin-key": "K" });
  ok(s.body.ok && s.body.holes === 1, "layout B saves hole 1 to its own id map");
  const a1 = await hm(C, 18, "Pine Hills", idA), b1 = await hm(C, 18, "Pine Hills", idB);
  ok(a1.body.available && a1.body.holes[0].par === 4 && a1.body.cid === idA, "layout A reads only A's geometry");
  ok(b1.body.available && b1.body.holes[0].par === 3 && b1.body.cid === idB, "layout B reads only B's geometry");
  ok(JSON.stringify((await doGet(`key=${encodeURIComponent(K + "|pinehills")}`)).map) === JSON.stringify(nameRowBefore.map), "the earlier name-keyed row was not modified");
  // Admin resolves the ambiguity explicitly: assign the earlier name map to B is refused (B has its own map), to a new
  // third layout C is allowed and copies (source untouched)
  const idC = await upsert("Pine Hills", "Sheboygan WI (Executive)", at(C, 600));
  ok((await api("/api/admin/courses/claimmap", { id: idB, source: "name" })).status === 401, "claim needs the admin key");
  const cb = await api("/api/admin/courses/claimmap", { id: idB, source: "name" }, { "x-admin-key": "K" });
  ok(cb.body.ok === false && cb.body.error === "exists", "admin claim never overwrites an existing id map");
  // C's own catalog coordinate is 600 m away; the claim reads the name key at C's coordinate, so seed one there too
  const KC = lk(at(C, 600));
  await doPost("/savemap", { coordkey: KC + "|pinehills", name: "Pine Hills", map: mkMap(9, C) });
  // LGCID: an assignment now needs the admin's explicit identity confirmation and their name (audited).
  const cc0 = await api("/api/admin/courses/claimmap", { id: idC, source: "name" }, { "x-admin-key": "K" });
  ok(cc0.body.ok === false && cc0.body.error === "confirm-required" && cc0.body.expected === "This map is Pine Hills (whole course)", "admin claim without the identity confirmation is refused");
  const cc = await api("/api/admin/courses/claimmap", { id: idC, source: "name", confirm: "This map is Pine Hills (whole course)", by: "Test admin" }, { "x-admin-key": "K" });
  ok(cc.body.ok && cc.body.key === "cid:" + idC, `admin assigns the earlier map to layout C explicitly (${JSON.stringify(cc.body)})`);
  const cc2 = await api("/api/admin/courses/claimmap", { id: idA, source: "name" }, { "x-admin-key": "K" });
  ok(cc2.body.ok === false, "the same earlier map cannot be assigned to a second layout");
}

// ---------------- 2. Renamed course: the key does not change ----------------
{
  const R = [43.6001, -88.6002], K = lk(R);
  const id = await upsert("Old Mill Golf", "Kohler, WI", R);
  let s = await api("/api/savehole", { lat: R[0], lng: R[1], holeNum: 5, par: 5, courseName: "Old Mill Golf", mapCourse: "Old Mill Golf", holes: 18, courseId: id, green: tap(R, 450), tee: tap(R, 0) }, { "x-admin-key": "K" });
  ok(s.body.ok, "hole 5 mapped before the rename");
  await doPost("/rename", { id, name: "Mill Creek Links", where: "Kohler, WI" });
  const after = await api(`/api/courses/${id}`);
  ok(after.body.name === "Mill Creek Links", "catalog course renamed (coords wiped by the rename, as before)");
  const r = await hm(R, 18, "Mill Creek Links", id);
  ok(r.body.available && r.body.holes.some((h) => h.ref === 5 && h.par === 5) && r.body.cid === id, "after the rename the same id map is served under the new name");
  ok(!(await doGet(`key=${encodeURIComponent(K + "|millcreeklinks")}`)).found, "no new name-keyed row was created by the rename");
  s = await api("/api/savehole", { lat: R[0], lng: R[1], holeNum: 6, par: 4, courseName: "Mill Creek Links", mapCourse: "Mill Creek Links", holes: 18, courseId: id, green: tap(R, 350), tee: tap(R, 0) }, { "x-admin-key": "K" });
  ok(s.body.ok && s.body.holes === 2, "contributions after the rename land in the same map (2 holes)");
}

// ---------------- 3. Long names / normalized-name collisions ----------------
{
  const L = [43.7001, -88.7002], K = lk(L);
  const n1 = "The Very Long Championship Golf Course At Pleasant Valley Resort North", n2 = "The Very Long Championship Golf Course At Pleasant Valley Resort South";
  const i1 = await upsert(n1, "Valley, WI", L), i2 = await upsert(n2, "Valley, WI", at(L, 200));
  // WS-G control: both names produce ONE name-scoped key
  const w1 = await api("/api/savehole", { lat: L[0], lng: L[1], holeNum: 1, par: 4, courseName: n1, mapCourse: n1, holes: 18, green: tap(L, 400), tee: tap(L, 50) }, { "x-admin-key": "K" });
  const w2 = await api("/api/savehole", { lat: L[0], lng: L[1], holeNum: 2, par: 3, courseName: n2, mapCourse: n2, holes: 18, green: tap(L, 200), tee: tap(L, 50) }, { "x-admin-key": "K" });
  ok(w1.body.ok && w2.body.ok && w2.body.holes === 2, "control: without ids the two long names write ONE name-scoped map (the reported defect)");
  // With ids: separate maps, and the collided name map is not adopted by either (ambiguous)
  const r1 = await hm(L, 18, n1, i1), r2 = await hm(L, 18, n2, i2);
  ok(!r1.body.available && !r2.body.available, "neither long-named course inherits the collided name map");
  await api("/api/savehole", { lat: L[0], lng: L[1], holeNum: 1, par: 4, courseName: n1, mapCourse: n1, holes: 18, courseId: i1, green: tap(L, 400), tee: tap(L, 50) }, { "x-admin-key": "K" });
  await api("/api/savehole", { lat: L[0], lng: L[1], holeNum: 1, par: 5, courseName: n2, mapCourse: n2, holes: 18, courseId: i2, green: tap(L, 480), tee: tap(L, 0) }, { "x-admin-key": "K" });
  const a = await hm(L, 18, n1, i1), b = await hm(L, 18, n2, i2);
  ok(a.body.holes.length === 1 && a.body.holes[0].par === 4 && b.body.holes.length === 1 && b.body.holes[0].par === 5, "each long-named course has its own map");
  // punctuation-only collision
  const P = [43.7501, -88.7502];
  const p1 = await upsert("St. Andrews-Links", "Here", P), p2 = await upsert("St Andrews Links", "There", at(P, 100));
  await api("/api/savehole", { lat: P[0], lng: P[1], holeNum: 3, par: 3, courseName: "St. Andrews-Links", mapCourse: "St. Andrews-Links", holes: 18, courseId: p1, green: tap(P, 150), tee: tap(P, 0) }, { "x-admin-key": "K" });
  const pp = await hm(P, 18, "St Andrews Links", p2);
  ok(!pp.body.available, "a course whose name normalizes to the same scope does not see the other's id map");
}

// ---------------- 4. 27-hole facility: nine combinations ----------------
{
  const F = [43.8001, -88.8002], K = lk(F);
  const nineHoles = ["Red", "White", "Blue"].flatMap((nine) => Array.from({ length: 9 }, (_, k) => ({ num: k + 1, par: 4, si: k + 1, yards: 360, nine })));
  const fid = await upsert("Three Nines Club", "Lakeside, WI", F, nineHoles);
  // an earlier, unstamped name-keyed map (which combination? unknown)
  await doPost("/savemap", { coordkey: K + "|threeninesclub", name: "Three Nines Club", map: mkMap(18, F) });
  let r = await hm(F, 18, "Three Nines Club", fid, "n:red+white");
  ok(!r.body.available, "an unstamped earlier map is not handed to Red+White");
  await api("/api/savehole", { lat: F[0], lng: F[1], holeNum: 10, par: 5, courseName: "Three Nines Club", mapCourse: "Three Nines Club", holes: 18, courseId: fid, layout: "n:red+white", green: tap(F, 450), tee: tap(F, 0) }, { "x-admin-key": "K" });
  await api("/api/savehole", { lat: F[0], lng: F[1], holeNum: 10, par: 3, courseName: "Three Nines Club", mapCourse: "Three Nines Club", holes: 18, courseId: fid, layout: "n:red+blue", green: tap(F, 150), tee: tap(F, 0) }, { "x-admin-key": "K" });
  const rw = await hm(F, 18, "Three Nines Club", fid, "n:red+white"), rb = await hm(F, 18, "Three Nines Club", fid, "n:red+blue");
  ok(rw.body.holes.find((h) => h.ref === 10)?.par === 5 && rw.body.layout === "n:red+white", "Red+White hole 10 (White 1) is its own");
  ok(rb.body.holes.find((h) => h.ref === 10)?.par === 3 && rb.body.layout === "n:red+blue", "Red+Blue hole 10 (Blue 1) is its own");
  const wr = await hm(F, 18, "Three Nines Club", fid, "n:white+red");
  ok(!wr.body.available, "White+Red (different play order) does not reuse Red+White's numbering");
  const bad = await hm(F, 18, "Three Nines Club", fid, "n:red+green");
  ok(bad.body.available && bad.body.holes.length === 18 && !bad.body.cid, "unknown nine 'green' -> identity refused, served the WS-G name-scoped map exactly as before");
  ok(!(await doGet(`key=${encodeURIComponent("cid:" + fid + "/n:red+green")}`)).found, "no id row created for an unknown nine");
}

// ---------------- 5. Unidentified legacy maps (no course id, coordinate-only) ----------------
{
  const U = [43.9001, -88.9002], K = lk(U);
  await doPost("/savemap", { coordkey: K, name: "osm", map: mkMap(18, U) });
  const before = await doGet(`key=${K}`);
  const solo = await upsert("Lone Oak", "Nowhere, WI", U);
  let r = await hm(U, 18, "Lone Oak", solo);
  ok(r.body.available && r.body.holes.length === 18 && r.body.cid === solo, "only course at the coordinate: the unidentified map is copied to its id key");
  const after = await doGet(`key=${K}`);
  ok(after.version === before.version && JSON.stringify(after.map) === JSON.stringify(before.map), "the coordinate-only row is untouched");
  const old = await hm(U, 18);
  ok(old.body.available && old.body.holes.length === 18 && !old.body.cid, "old client (no course, no id) still reads the coordinate map");
  // Two-course facility with an unidentified coordinate map: nobody gets it
  const T = [44.0001, -89.0002], TK = lk(T);
  await doPost("/savemap", { coordkey: TK, name: "osm", map: mkMap(18, T) });
  const t1 = await upsert("Twin Lakes East", "Twin, WI", T), t2 = await upsert("Twin Lakes West", "Twin, WI", at(T, 250));
  r = await hm(T, 18, "Twin Lakes East", t1);
  ok(!r.body.available, "unidentified coordinate map at a two-course facility is not guessed for East");
  r = await hm(T, 18, "Twin Lakes West", t2);
  ok(!r.body.available, "... nor for West");
  const qa = await api(`/api/admin/courses/qa?id=${t1}`, null, { "x-admin-key": "K" });
  ok(/not assigned: unidentified/.test(qa.body.map?.source || ""), `course QA explains why (${qa.body.map?.source})`);
  ok(!(await doGet(`key=${encodeURIComponent("cid:" + t1)}`)).found, "QA stays read-only (no id row created)");
  // a hand-mapped coordinate map NAMED for East is East's
  const H = [44.1001, -89.1002], HK = lk(H);
  await doPost("/savemap", { coordkey: HK, name: "Harbor North", map: mkMap(9, H) });
  const h1 = await upsert("Harbor North", "Port, WI", H), h2 = await upsert("Harbor South", "Port, WI", at(H, 200));
  ok((await hm(H, 9, "Harbor North", h1)).body.available, "hand-mapped coordinate map named 'Harbor North' -> Harbor North");
  ok(!(await hm(H, 9, "Harbor South", h2)).body.available, "... and never Harbor South");
}

// ---------------- 6. Verified maps are never overwritten ----------------
{
  const V = [44.2001, -89.2002], K = lk(V);
  await doPost("/savemap", { coordkey: K + "|verifiedridge", name: "Verified Ridge", map: mkMap(18, V), verified: true });
  const vid = await upsert("Verified Ridge", "Ridge, WI", V);
  let g = await doGet(`key=${encodeURIComponent("cid:" + vid)}&legacy=${K}&namekey=${encodeURIComponent(K + "|verifiedridge")}&course=Verified%20Ridge&holes=18`);
  // P12 round 3: a read no longer copies an earlier map into the id key. It is offered (unadopted); an administrator
  // assigns it explicitly (typed confirmation, audited), and it keeps its verified flag.
  ok(g.found && g.unadopted === true && g.via === "scoped" && !g.migrated && !(await doGet(`key=${encodeURIComponent("cid:" + vid)}`)).found, "a read offers the verified name-keyed map but does not copy it into the id key");
  { const pre = await api("/api/admin/courses/claimmap", { id: vid, source: "name" }, { "x-admin-key": "K" });
    const cl = await api("/api/admin/courses/claimmap", { id: vid, source: "name", confirm: pre.body.expected, by: "tester" }, { "x-admin-key": "K" });
    g = await doGet(`key=${encodeURIComponent("cid:" + vid)}`);
    ok(cl.body.ok && g.found && g.verified === true && !g.unadopted, `the administrator's assignment copies it with its verified flag (${JSON.stringify(cl.body).slice(0, 120)})`); }
  const o1 = await doPost("/savemap", { coordkey: "cid:" + vid, name: "osm", map: mkMap(3, V), legacy: K, nameKey: K + "|verifiedridge" });
  const g1 = await doGet(`key=${encodeURIComponent("cid:" + vid)}`);
  // exact: this 3-hole build cannot be judged against the course's 18-hole card, so the validation gate answers
  // ("not-validated", status "unknown") before confidence is compared; the stored verified map is byte-identical after.
  // (A build that DOES fit the card and is still refused for a verified map, "lower-confidence", is p12r3_upgrade_test A.)
  ok(o1.ok === false && o1.skipped === "not-validated" && o1.status === "unknown" && o1.cardState === "authoritative" && g1.verified === true && g1.version === g.version && JSON.stringify(g1.map) === JSON.stringify(g.map), `automatic OSM save cannot overwrite the verified id map (${o1.skipped}, ${o1.status})`);
  const o2 = await doPost("/savemap", { coordkey: "cid:" + vid, name: "Somebody", map: mkMap(3, V), confidence: 0.99 });
  ok(o2.ok === false, "even a higher-confidence unverified save cannot overwrite it");
  const sh = await api("/api/savehole", { lat: V[0], lng: V[1], holeNum: 1, par: 3, courseName: "Verified Ridge", mapCourse: "Verified Ridge", holes: 18, courseId: vid, green: tap(V, 900), tee: tap(V, 700) }, { "x-admin-key": "K" });
  g = await doGet(`key=${encodeURIComponent("cid:" + vid)}`);
  ok(g.verified === true && g.map.holes.length === 18, `a crowd contribution does not unverify the map (savehole ok=${sh.body.ok})`);
  const cm = await api("/api/admin/courses/claimmap", { id: vid, source: "legacy" }, { "x-admin-key": "K" });
  ok(cm.body.ok === false && cm.body.error === "verified-exists" && /never replaced/.test(cm.body.message || ""), "admin claim cannot replace the verified id map (clear 'verified-exists' message)");
  ok((await doGet(`key=${encodeURIComponent(K + "|verifiedridge")}`)).map.holes.length === 18, "the verified name-keyed source row is unchanged");
}

// ---------------- 7. Client-claimed ids are validated ----------------
{
  const X = [44.3001, -89.3002], K = lk(X);
  await doPost("/savemap", { coordkey: K + "|realcourse", name: "Real Course", map: mkMap(18, X) });
  const far = await upsert("Far Away Course", "Elsewhere", [45.5, -91.5]);
  let r = await hm(X, 18, "Real Course", far);
  ok(r.body.available && !r.body.cid && r.body.holes.length === 18, "an id whose course is > 5 km away is refused: the name-scoped map is served as before");
  ok(!(await doGet(`key=${encodeURIComponent("cid:" + far)}`)).found, "nothing written under the far course's id");
  r = await hm(X, 18, "Real Course", "c_doesnotexist");
  ok(r.body.available && !r.body.cid, "an unknown id is ignored (WS-G behaviour)");
  const s = await api("/api/savehole", { lat: X[0], lng: X[1], holeNum: 2, par: 4, courseName: "Real Course", mapCourse: "Real Course", holes: 18, courseId: far, green: tap(X, 300), tee: tap(X, 0) }, { "x-admin-key": "K" });
  ok(s.body.ok && !(await doGet(`key=${encodeURIComponent("cid:" + far)}`)).found, "a savehole with a mismatched id writes the name-scoped map, never the other course's id map");
}

// ---------------- 8. A round carries its catalog id; its hole view adopts the course's map under that id ----------------
{
  const Z = [44.4001, -89.4002];
  const zid = await upsert("Zephyr Hills", "Z, WI", Z);
  await doPost("/savemap", { coordkey: lk(Z) + "|zephyrhills", name: "Zephyr Hills", map: mkMap(18, Z) });
  const rr = await api("/api/round", { name: "R", courseName: "Zephyr Hills", courseWhere: "Z, WI", courseId: zid, courseLayout: "18", lat: Z[0], lng: Z[1], course: card(18), players: [{ name: "Pat" }], formats: { gross: true } });
  ok(!!rr.body.code, "round created with its catalog id");
  const rs = await (await mf.getDurableObjectNamespace("GOLF_ROUND")).get((await mf.getDurableObjectNamespace("GOLF_ROUND")).idFromName(rr.body.code)).fetch("https://do/").then((x) => x.json());
  ok(rs.courseId === zid && rs.courseLayout === "18", "the round's stored snapshot keeps courseId + layout (what the hole view sends)");
  const r = await hm(Z, 18, rs.courseName, rs.courseId, null);
  const g = await doGet(`key=${encodeURIComponent("cid:" + zid)}`);
  ok(r.body.available && r.body.cid === zid && g.found && g.map.cid === zid, "the round's hole view reads (and banks) the course map under its id key");
}

// ---------------- 9. Rounds with no catalog id (created before WS-CID / typed name) ----------------
{
  const Y = [44.5001, -89.5002], K = lk(Y);
  const yid = await upsert("Yarrow Glen", "Y, WI", Y);
  await api("/api/savehole", { lat: Y[0], lng: Y[1], holeNum: 4, par: 3, courseName: "Yarrow Glen", mapCourse: "Yarrow Glen", holes: 18, courseId: yid, green: tap(Y, 150), tee: tap(Y, 0) }, { "x-admin-key": "K" });
  const r = await hm(Y, 18, "Yarrow Glen");
  ok(r.body.available && r.body.cid === yid && r.body.holes.some((h) => h.ref === 4), "a name-only round resolves to the id map when exactly one catalog course here has that name");
  // ambiguous name (section 1's two "Pine Hills" rows): never resolved by name
  const C = [43.5001, -88.5002];
  const p = await hm(C, 18, "Pine Hills");
  ok(!p.body.cid, "a name shared by two catalog courses at the facility is never resolved to either id");
  // composed nines cannot be resolved by name (the played combination is unknown)
  const F = [43.8001, -88.8002];
  const n = await hm(F, 18, "Three Nines Club");
  ok(!n.body.cid, "a multi-nine course is never resolved by name alone");
}

console.log(`${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
