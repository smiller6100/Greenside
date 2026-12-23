// P12 round 3 — a stored, audited assignment of a catalog nine (or a whole course) to an OpenStreetMap loop, for
// properties whose catalog names differ from the loop names or whose loops carry no name. Real worker (Miniflare) and
// the REAL 27- and 36-hole OpenStreetMap fixtures:
//   Ironwood (27): one loop named "Birr" and two unnamed loops told apart by routing; the catalog calls its nines
//                  Red / White / Blue.
//   Evergreen (27): loops N / E / S (S has no hole 6 in OpenStreetMap); the catalog calls them Lakes / Woods / Hills.
//   Grand Geneva (36): two unnamed 18s in one boundary; two catalog courses.
// NOTE ON THE CARDS: none of these three properties has an official scorecard in the corpus. Each test card is built
// from the mapped geometry itself (OpenStreetMap par tag, measured length). These sections are not official cards.
// (Where OpenStreetMap carries no par tag the TEST card takes 3 / 4 / 5 from the measured length. That is test data
// only; the product never infers a par.) They prove SELECTION, IDENTITY and BANKING RULES (which loop is served, when it may be shared), not that a scorecard is right.
//   I. Ironwood: nothing is served as a nine pair until an administrator assigns the nines; with the assignment the
//      server-resolved identity selects the loops, the pair is validated against the layout's card and banked under
//      the layout key; a pair with an unassigned nine is not; a wrong assignment is not banked; an assignment that no
//      longer matches OpenStreetMap is refused, never guessed around; every change is audited and drops the automatic
//      maps built from the earlier assignment
//   E. Evergreen: named loops under different catalog names; a nine with a hole missing in OpenStreetMap is served
//      but not banked
//   G. Grand Geneva: a whole course assigned to one of two unnamed 18s; the administrator's apply path with
//      useOsm.loop (previously untested) writes exactly that loop, and is bound to the previewed geometry
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 nine-to-loop assignment (real 27- and 36-hole OSM fixtures; geometry-derived test cards)");
const centre = (osm) => { const pts = osm.elements.flatMap((e) => (e.geometry || []).map((p) => [p.lat, p.lon])); return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]; };
const FX = { iron: { at: [43.1321, -88.2806], osm: J("worker/fixtures/osm/ironwood_27.json") }, ever: { at: [42.7149, -88.5355], osm: J("worker/fixtures/osm/evergreen_27.json") }, gg: { osm: J("worker/fixtures/osm/grand_geneva_36.json") } };
FX.gg.at = centre(FX.gg.osm);
let osmCalls = 0;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = Number(m?.[1]), ln = Number(m?.[2]); const f = Object.values(FX).find((x) => Math.abs(x.at[0] - la) < 0.05 && Math.abs(x.at[1] - ln) < 0.05); return new Response(JSON.stringify({ elements: f ? f.osm.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ipn = 0;
const call = async (p, { body, admin } = {}) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(ipn++ % 250) + 1}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const saved = (key) => cat(`getmap?key=${encodeURIComponent(key)}`);
const hm = (c, layout, extra = "") => call(`/api/holemap?lat=${c.lat}&lng=${c.lng}&holes=18${c.id ? `&cid=${c.id}` : ""}${layout ? `&layout=${encodeURIComponent(layout)}` : ""}${extra}`).then((r) => r.j);
const link = (id, nine, loop, reason = "checked against the club's course guide (test)", admin = true) => call("/api/admin/courses/looplink", { admin, body: { id, nine, loop, reason } });
const teeOf = (m, ref) => { const h = (m.holes || []).find((x) => x.ref === ref); return h ? (h.tee || h.line?.[0]) : null; };
const near = (a, b, m = 30) => !!a && !!b && Math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180)) <= m;
const refs = (m) => (m.holes || []).map((h) => h.ref).join();
const seq = (n) => Array.from({ length: n }, (_, i) => i + 1).join();
// each loop's outline (number, OSM par, measured length) through the administrator's candidate list
const probe = async (k) => { const f = FX[k]; const p = await cat("upsert", { name: `Loop probe ${k}`, where: "Test", lat: f.at[0], lng: f.at[1], holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 })), source: "provider", coordSrc: "provider" });
  const o = (await call(`/api/admin/courses/osmcourses?id=${p.id}`, { admin: true })).j; const by = {};
  for (const c of o.courses || []) if (c.loop) by[c.loop] = c;
  const lk = (await call(`/api/admin/courses/looplinks?id=${p.id}`, { admin: true })).j;
  return { id: p.id, lat: f.at[0], lng: f.at[1], cands: by, loops: Object.fromEntries((lk.loops || []).map((l) => [l.key, l])) }; };
const rows = (cand, n, nine) => Array.from({ length: n }, (_, i) => { const h = (cand.outline || []).find((x) => x.ref === i + 1); const y = h && h.yds ? h.yds : 380; return { num: i + 1, par: (h && h.par) || (y < 250 ? 3 : y > 470 ? 5 : 4), si: i + 1, yards: h && h.yds ? Math.round(h.yds) : 380, ...(nine ? { nine } : {}) }; });

// ---------------------------------------------------------------- I. Ironwood: Birr + two unnamed loops
{ const P = await probe("iron"); const keys = Object.keys(P.loops).sort();
  ok(keys.join() === "birr,loop1,loop2" && keys.every((k) => P.loops[k].holes === 9 && P.cands[k] && P.cands[k].outline.length === 9), `I: the ground has three complete loops (${keys.map((k) => `${k}: ${P.loops[k].source}`).join("; ")}), each offered to the administrator on its own`);
  const TRUE = { red: "birr", white: "loop1", blue: "loop2" };
  const holes = [["Red", "birr"], ["White", "loop1"], ["Blue", "loop2"]].flatMap(([nine, k]) => rows(P.cands[k], 9, nine));
  const C = { ...(await cat("upsert", { name: "Ironwood Golf Course", where: "Sussex, WI", lat: P.lat, lng: P.lng, holes, tees: [{ name: "White", holes }], source: "provider", coordSrc: "provider" })), lat: P.lat, lng: P.lng };
  const K = (lay) => `cid:${C.id}/${lay}`;
  const before = await hm(C, "n:red+white");
  ok(before.available && before.ambiguous && /do not name loops/.test(before.ambiguous.why || "") && before.guidance === "withheld" && !before.loop && !before.validation && !(await saved(K("n:red+white"))).found, `I: before any assignment "Red + White" names no mapped loop: ambiguous, withheld, nothing banked (${before.ambiguous?.why})`);
  const lk0 = (await call(`/api/admin/courses/looplinks?id=${C.id}`, { admin: true })).j;
  ok(lk0.ok && lk0.nines.map((n) => n.nine).join() === "red,white,blue" && lk0.nines[0].label === "Red" && lk0.links.length === 0 && lk0.loops.length === 3 && lk0.loops.every((l) => Array.isArray(l.start)), "I: the administrator is shown the course's nines and the loops mapped on its ground");
  // refusals
  const r401 = await link(C.id, "red", "birr", "x y z", false), rNine = await link(C.id, "gold", "birr"), rWhole = await link(C.id, "", "birr"), rReason = await link(C.id, "red", "birr", " "), rLoop = await link(C.id, "red", "loop9");
  ok(r401.status === 401 && rNine.status === 400 && rNine.j.error === "unknown-nine" && rWhole.j.error === "unknown-nine" && rReason.j.error === "reason-required" && rLoop.status === 400 && rLoop.j.error === "unknown-loop" && (await call(`/api/admin/courses/looplinks?id=${C.id}`, { admin: true })).j.links.length === 0, "I: only an administrator, only one of the course's own nines, only a loop mapped on this ground, and only with a reason");
  const a1 = await link(C.id, "Red", "birr"), aDup = await link(C.id, "white", "birr"), a2 = await link(C.id, "white", "loop1");
  ok(a1.j.ok && aDup.status === 409 && aDup.j.error === "loop-in-use" && aDup.j.nine === "red" && a2.j.ok && a2.j.links.length === 2, "I: Red = Birr and White = loop 1 are stored; one loop cannot be two nines");
  // the identity now carries the assignment and selects the loops
  const calls0 = osmCalls; const rw = await hm(C, "n:red+white");
  ok(rw.available && !rw.ambiguous && rw.loopBy === "assigned" && rw.loop.join() === "birr,loop1" && refs(rw) === seq(18) && near(teeOf(rw, 1), P.loops.birr.start) && near(teeOf(rw, 10), P.loops.loop1.start) && rw.cid === C.id && rw.layout === "n:red+white", `I: with the assignment the catalog identity selects Birr as 1-9 and loop 1 as 10-18 (${rw.loopBy}: ${rw.loop?.join(" + ")})`);
  const sv = await saved(K("n:red+white"));
  ok(rw.validation && rw.validation.status === "ok" && rw.geoState === "plausible" && !rw.holdHoles && sv.found && sv.map.holes.length === 18 && sv.integrity.validated === true && sv.cardState === "authoritative", `I: the pair is validated against the layout's card (${rw.validation?.status}) and banked under the layout key`);
  const again = await hm(C, "n:red+white");
  ok(again.available && refs(again) === seq(18) && near(teeOf(again, 10), P.loops.loop1.start) && again.validation?.banked === true, "I: the next golfer is served the banked pair");
  const wr = await hm(C, "n:white+red");
  ok(wr.loopBy === "assigned" && wr.loop.join() === "loop1,birr" && near(teeOf(wr, 1), P.loops.loop1.start) && near(teeOf(wr, 10), P.loops.birr.start) && (await saved(K("n:white+red"))).found, "I: White + Red is the same two loops in the other play order, banked under its own key");
  const rb = await hm(C, "n:red+blue");
  ok(rb.available && rb.ambiguous && rb.guidance === "withheld" && !rb.validation && !(await saved(K("n:red+blue"))).found, "I: a pair with an UNASSIGNED nine (Blue) is still ambiguous, withheld and not banked");
  const anon = await hm({ lat: C.lat, lng: C.lng }, "n:red+white");
  ok(anon.available && anon.ambiguous && !anon.cid && !anon.loop, "I: the assignment belongs to the catalog identity: a request that only names the layout (no course id) gets no loop from it");
  // audit
  const act = (await cat(`adminactivity?key=${encodeURIComponent("cid:" + C.id)}`)).activity;
  ok(act.filter((a) => a.op === "loop-map").length === 2 && act.every((a) => a.op !== "loop-map" || (/admin-key:/.test(a.by) && /course guide/.test(a.reason))) && act.some((a) => /red = birr/i.test(a.evidence)), "I: each assignment is audited with who, why and what");
  // a WRONG assignment: White's card is loop 1's; assigning it to loop 2 must not bank
  const b1 = await link(C.id, "blue", "loop2"); const bluePair = await hm(C, "n:blue+red");
  ok(b1.j.ok && bluePair.loop.join() === "loop2,birr" && bluePair.validation?.status === "ok" && (await saved(K("n:blue+red"))).found, "I: (setup) Blue = loop 2 is assigned and Blue + Red is banked");
  const un = await call("/api/admin/courses/looplink", { admin: true, body: { id: C.id, nine: "blue", remove: true, reason: "assigned to the wrong loop (test)" } });
  ok(un.j.ok && un.j.removed && un.j.dropped === 1 && !(await saved(K("n:blue+red"))).found && (await saved(K("n:red+white"))).found, "I: removing Blue's assignment drops the automatic map that was built from it (and only that one)");
  const wrong = await link(C.id, "white", "loop2", "re-assigned (test: deliberately wrong)");
  const bad = await hm(C, "n:red+white");
  ok(wrong.j.ok && wrong.j.dropped === 2 && bad.loopBy === "assigned" && bad.loop.join() === "birr,loop2" && bad.validation && bad.validation.status !== "ok" && bad.validation.banked === false && !(await saved(K("n:red+white"))).found && ((bad.holdHoles || []).length > 0 || bad.guidance === "withheld"), `I: a wrong assignment is served for that answer but judged "${bad.validation?.status}" against the layout's card: holes held (${(bad.holdHoles || []).length}), nothing banked`);
  ok((await link(C.id, "white", "loop1", "corrected (test)")).j.ok && (await hm(C, "n:red+white")).validation?.status === "ok" && (await saved(K("n:red+white"))).found, "I: corrected, it validates and is banked again");
  // (review) a banked pair that carries an administrator-ACCEPTED golfer pin, then White is re-assigned. Hole 3 is in
  // Red (untouched by the re-assignment), hole 12 is in White (the nine being re-assigned).
  { const k = K("n:red+white"), LQ = `&layout=${encodeURIComponent("n:red+white")}`; const s0 = await saved(k); const cur = await hm(C, "n:red+white");
    const pinTee = (n) => { const h = s0.map.holes.find((x) => x.ref === n); return { lat: h.tee[0] + 0.00012, lng: h.tee[1], src: "tap" }; };
    for (const n of [3, 12]) await call("/api/savehole", { body: { lat: C.lat, lng: C.lng, holeNum: n, par: s0.map.holes.find((x) => x.ref === n).par, courseName: "Ironwood Golf Course", mapCourse: "Ironwood Golf Course", holes: 18, courseId: C.id, layout: "n:red+white", tee: pinTee(n), seen: { cardRev: cur.validation.cardRev, geoSig: cur.validation.geoSig } } });
    let accepted = 0; for (const n of [3, 12]) { const sg = ((await call(`/api/admin/courses/suggestions?cid=${C.id}`, { admin: true })).j.suggestions || []).find((x) => x.hole === n); const a = sg ? await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg.id, action: "accept", reason: "tee checked on imagery", ...(sg.stale ? { acceptStale: true, cardRev: sg.now.cardRev, geoSig: sg.now.geoSig } : {}) } }) : null; if (a && a.j.ok) accepted++; }
    const s1 = await saved(k); const t3 = s1.map.holes.find((h) => h.ref === 3).tee, t12 = s1.map.holes.find((h) => h.ref === 12).tee;
    ok(accepted === 2 && s1.version === s0.version + 2 && s1.name === "osm" && s1.provenance === "crowd" && s1.verified !== true && near(t3, [pinTee(3).lat, pinTee(3).lng]) && s1.integrity.validated === true, `I: (setup) two golfer pins accepted into the banked pair: still an unverified map named "osm", now carrying a person's decisions (version ${s0.version} -> ${s1.version})`);
    const re = await link(C.id, "white", "loop2", "re-assigned (test: wrong on purpose)"); const s2 = await saved(k);
    const revs = (await call(`/api/admin/courses/maprevs?id=${C.id}${LQ}`, { admin: true })).j.revisions || []; const drop = revs.find((r) => r.op === "loop-reassign");
    const dropMap = drop ? (await call(`/api/admin/courses/maprevs?id=${C.id}${LQ}&rev=${drop.id}`, { admin: true })).j.map : null;
    ok(re.j.ok && re.j.dropped >= 1 && !s2.found && drop && drop.version === s1.version && /hole.* 3, 12/.test(drop.evidence || "") && dropMap && JSON.stringify(dropMap.holes.find((h) => h.ref === 3).tee) === JSON.stringify(t3) && JSON.stringify(dropMap.holes.find((h) => h.ref === 12).tee) === JSON.stringify(t12),
      `I: the map built from the earlier assignment is dropped, but the map as it stood (both accepted pins) is first written to its revision history (${drop && drop.reason})`);
    const badRead = await hm(C, "n:red+white"); ok(badRead.validation?.banked === false && !(await saved(k)).found, "I: nothing is banked while the assignment is wrong");
    const back = await link(C.id, "white", "loop1", "corrected (test)"); const m3 = await hm(C, "n:red+white"); const s3 = await saved(k);
    const h3 = s3.found ? s3.map.holes.find((h) => h.ref === 3) : null, h12 = s3.found ? s3.map.holes.find((h) => h.ref === 12) : null;
    ok(back.j.ok && m3.validation?.status === "ok" && s3.found && s3.integrity.validated === true && h3 && JSON.stringify(h3.tee) === JSON.stringify(t3) && h3._teeProv === "crowd" && s3.provenance === "crowd", `I: the rebuilt map receives the accepted tee of hole 3 (a nine the re-assignment did not touch) again (${JSON.stringify(h3 && h3.tee)})`);
    ok(h12 && JSON.stringify(h12.tee) !== JSON.stringify(t12) && JSON.stringify(h12.tee) === JSON.stringify(s0.map.holes.find((h) => h.ref === 12).tee) && !h12._teeProv, "I: the pin on hole 12 (in the re-assigned nine) is NOT carried onto the new loop's hole; it stays in the history");
    ok(s3.version > s1.version, `I: the version carries on from the history; it never restarts below a version the history holds (${s1.version} -> ${s3.version})`);
    const revs2 = (await call(`/api/admin/courses/maprevs?id=${C.id}${LQ}`, { admin: true })).j.revisions || []; const carry = revs2.find((r) => r.op === "loop-carry");
    ok(carry && carry.version === s3.version && /hole 3 /.test(carry.reason) && new Set(revs2.map((r) => `${r.version}|${r.op}`)).size === revs2.length && revs2.filter((r) => r.version === s3.version).every((r) => r.op === "loop-carry"), `I: and the history says what was kept (${carry && carry.reason})`); }
  // (review 3) SEVERAL nines re-assigned in a row before any build is banked (the ordinary way to fix a multi-loop
  // facility). The list of ends to carry is written at the first drop; a nine re-assigned AFTERWARDS leaves it.
  { const k = K("n:red+white"), LQ = `&layout=${encodeURIComponent("n:red+white")}`; const s0 = await saved(k); const cur = await hm(C, "n:red+white");
    const h12o = s0.map.holes.find((x) => x.ref === 12); const pin12 = { lat: h12o.tee[0] + 0.00012, lng: h12o.tee[1], src: "tap" };
    await call("/api/savehole", { body: { lat: C.lat, lng: C.lng, holeNum: 12, par: h12o.par, courseName: "Ironwood Golf Course", mapCourse: "Ironwood Golf Course", holes: 18, courseId: C.id, layout: "n:red+white", tee: pin12, seen: { cardRev: cur.validation.cardRev, geoSig: cur.validation.geoSig } } });
    const sg = ((await call(`/api/admin/courses/suggestions?cid=${C.id}`, { admin: true })).j.suggestions || []).find((x) => x.hole === 12);
    const acc = sg ? await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg.id, action: "accept", reason: "tee checked on imagery", ...(sg.stale ? { acceptStale: true, cardRev: sg.now.cardRev, geoSig: sg.now.geoSig } : {}) } }) : null;
    const s1 = await saved(k); const t3 = s1.map.holes.find((h) => h.ref === 3).tee, t12 = s1.map.holes.find((h) => h.ref === 12).tee;
    ok(acc && acc.j.ok && s1.map.holes.find((h) => h.ref === 3)._teeProv === "crowd" && s1.map.holes.find((h) => h.ref === 12)._teeProv === "crowd" && near(t12, [pin12.lat, pin12.lng]), "I2: (setup) the banked pair carries a person-made tee on hole 3 (Red) and on hole 12 (White)");
    const a1 = await link(C.id, "red", "loop2", "step 1 (test): Red re-assigned");
    const revA = ((await call(`/api/admin/courses/maprevs?id=${C.id}${LQ}`, { admin: true })).j.revisions || []).filter((r) => r.op === "loop-reassign").sort((x, y) => y.id - x.id)[0];
    ok(a1.j.ok && a1.j.dropped >= 1 && !(await saved(k)).found && revA && /hole.* 3, 12/.test(revA.evidence || ""), `I2: Red is re-assigned: the map is dropped and written to the history with both ends (${revA && revA.evidence})`);
    const a2 = await link(C.id, "white", "birr", "step 2 (test): White re-assigned too, before any build was banked");
    const mid = await hm(C, "n:red+white");
    ok(a2.j.ok && mid.validation?.banked === false && !(await saved(k)).found, "I2: White is re-assigned as well; nothing is banked while the assignment is wrong");
    const a3 = await link(C.id, "white", "loop1", "step 3 (test): White corrected"), a4 = await link(C.id, "red", "birr", "step 4 (test): Red corrected");
    const m = await hm(C, "n:red+white"); const s3 = await saved(k);
    const h3 = s3.found ? s3.map.holes.find((h) => h.ref === 3) : null, h12 = s3.found ? s3.map.holes.find((h) => h.ref === 12) : null;
    ok(a3.j.ok && a4.j.ok && m.validation?.status === "ok" && s3.found && s3.version > s1.version, `I2: with both nines assigned correctly the pair validates and is banked again (version ${s1.version} -> ${s3.version})`);
    ok(h12 && JSON.stringify(h12.tee) !== JSON.stringify(t12) && !h12._teeProv, `I2: hole 12's pin is NOT carried: White was re-assigned after the list was made (${JSON.stringify(h12 && h12.tee)}, ${h12 && h12._teeProv})`);
    ok(h3 && JSON.stringify(h3.tee) !== JSON.stringify(t3) && !h3._teeProv, "I2: nor is hole 3's: Red was the nine re-assigned first");
    const dm = (await call(`/api/admin/courses/maprevs?id=${C.id}${LQ}&rev=${revA.id}`, { admin: true })).j.map;
    ok(dm && JSON.stringify(dm.holes.find((h) => h.ref === 12).tee) === JSON.stringify(t12) && JSON.stringify(dm.holes.find((h) => h.ref === 3).tee) === JSON.stringify(t3), "I2: both ends are still in the revision history (restorable)");
    // a later drop of the same key never applies the old list either
    const b1 = await link(C.id, "red", "loop2", "step 5 (test): Red re-assigned again"), b2 = await link(C.id, "red", "birr", "step 6 (test): and corrected");
    await hm(C, "n:red+white"); const s5 = await saved(k); const g12 = s5.found ? s5.map.holes.find((h) => h.ref === 12) : null;
    ok(b1.j.ok && b2.j.ok && s5.found && g12 && !g12._teeProv && JSON.stringify(g12.tee) !== JSON.stringify(t12), "I2: and a later re-assignment of the same pair does not bring the old list back"); }
  // OpenStreetMap changed since the assignment (the loop no longer starts where it did): refused, never guessed
  const moved = [P.loops.birr.start[0] + 0.004, P.loops.birr.start[1]];
  await cat("looplink", { id: C.id, nine: "red", loop: "birr", label: "birr", start: moved, reason: "test: simulate a loop that moved in OpenStreetMap", by: "test" });
  const brk = await hm(C, "n:red+white"); const lkB = (await call(`/api/admin/courses/looplinks?id=${C.id}`, { admin: true })).j;
  ok(brk.available && brk.ambiguous && /no longer matches/.test(brk.ambiguous.why || "") && brk.guidance === "withheld" && !brk.loop && !(await saved(K("n:red+white"))).found && lkB.links.find((l) => l.nine === "red").current === false && lkB.links.find((l) => l.nine === "white").current === true, `I: an assignment that no longer matches OpenStreetMap is refused (${brk.ambiguous?.why}) and shown to the administrator as out of date`);
  ok(calls0 <= osmCalls, "I: (provider was consulted through the stub only)");
}

// ---------------------------------------------------------------- E. Evergreen: N / E / S under other names
{ const P = await probe("ever");
  const holes = [["Lakes", "n"], ["Woods", "e"], ["Hills", "s"]].flatMap(([nine, k]) => rows(P.cands[k], 9, nine));
  const C = { ...(await cat("upsert", { name: "Evergreen Country Club", where: "Elkhorn, WI", lat: P.lat, lng: P.lng, holes, source: "provider", coordSrc: "provider" })), lat: P.lat, lng: P.lng };
  const pre = await hm(C, "n:lakes+woods");
  ok(P.loops.s.holes === 8 && P.loops.s.missing.join() === "6" && pre.ambiguous && !pre.loop, "E: the catalog's Lakes / Woods / Hills name no loop here (OpenStreetMap has N / E / S; S has no hole 6)");
  for (const [n, k] of [["lakes", "n"], ["woods", "e"], ["hills", "s"]]) await link(C.id, n, k);
  const lw = await hm(C, "n:lakes+woods");
  ok(lw.loopBy === "assigned" && lw.loop.join() === "n,e" && refs(lw) === seq(18) && near(teeOf(lw, 1), P.loops.n.start) && near(teeOf(lw, 10), P.loops.e.start) && lw.validation?.status === "ok" && (await saved(`cid:${C.id}/n:lakes+woods`)).found, "E: Lakes + Woods is served as the N then E loops, validated and banked");
  const hl = await hm(C, "n:hills+lakes");
  ok(hl.loopBy === "assigned" && hl.loop.join() === "s,n" && hl.holes.length === 17 && !hl.holes.some((h) => h.ref === 6) && hl.struct.missing.join() === "6" && hl.validation && hl.validation.status !== "ok" && hl.validation.banked === false && !(await saved(`cid:${C.id}/n:hills+lakes`)).found, `E: Hills + Lakes is served with hole 6 reported missing (never invented), judged "${hl.validation?.status}" and not banked`);
}

// ---------------------------------------------------------------- G. Grand Geneva: two unnamed 18s, two courses
{ const P = await probe("gg"); const at = (d) => ({ lat: P.lat + d, lng: P.lng });
  ok(Object.keys(P.loops).sort().join() === "loop1,loop2" && P.loops.loop1.holes === 18 && P.loops.loop2.holes === 18, "G: the boundary holds two unnamed 18-hole loops");
  // The Highlands has a card that cannot say which 18 it is (every hole par 4, no yardage).
  const parOnly = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
  const H = { ...(await cat("upsert", { name: "Grand Geneva Resort — The Highlands", where: "Lake Geneva, WI", ...at(0.0001), holes: parOnly, source: "provider", coordSrc: "provider" })), ...at(0.0001) };
  const pre = await hm(H);
  ok(pre.available && pre.ambiguous && pre.guidance === "withheld" && !pre.loop && !(await saved(`cid:${H.id}`)).found, `G: with a card that fits neither 18 better than the other, nothing says which 18 is The Highlands: ambiguous, withheld (${pre.ambiguous?.why})`);
  ok((await link(H.id, "back", "loop2")).j.error === "unknown-nine", "G: a course with no named nines is assigned as a whole (nine \"\"), not by a made-up nine");
  const a = await link(H.id, "", "loop2", "The Highlands is the northern 18 on the resort map (test)");
  const post = await hm(H);
  ok(a.j.ok && post.available && !post.ambiguous && post.loopBy === "assigned" && post.loop.join() === "loop2" && refs(post) === seq(18) && near(teeOf(post, 1), P.loops.loop2.start) && !near(teeOf(post, 1), P.loops.loop1.start), "G: assigned as a whole course, The Highlands is served loop 2 and only loop 2");
  // an assignment decides which loop is SERVED; it never passes validation by itself. A course whose card is loop 2's
  // (so the card alone selects loop 2, validated and banked) is assigned to loop 1: served loop 1, not ok, not banked.
  const X = { ...(await cat("upsert", { name: "Grand Geneva Resort — Card Of Loop Two", where: "Lake Geneva, WI", ...at(0.0002), holes: rows(P.cands.loop2, 18), source: "provider", coordSrc: "provider" })), ...at(0.0002) };
  const x0 = await hm(X); const xa = await link(X.id, "", "loop1", "test: deliberately the other 18"); const x1 = await hm(X);
  ok(x0.loopBy === "card" && x0.loop.join() === "loop2" && x0.validation?.banked === true && xa.j.ok && xa.j.dropped === 1 && x1.loopBy === "assigned" && x1.loop.join() === "loop1" && x1.validation && x1.validation.status !== "ok" && x1.validation.banked === false && !(await saved(`cid:${X.id}`)).found, `G: an assignment that contradicts the scorecard is served as assigned but judged "${x1.validation?.status}" and never banked (the automatic map from before it is dropped)`);
  // the administrator's apply path with useOsm.loop (previously untested)
  const B = { ...(await cat("upsert", { name: "Grand Geneva Resort — The Brute", where: "Lake Geneva, WI", ...at(0), holes: rows(P.cands.loop1, 18).map(({ yards, ...h }) => h), source: "provider", coordSrc: "provider" })), ...at(0) };
  const o = (await call(`/api/admin/courses/osmcourses?id=${B.id}`, { admin: true })).j; const c1 = o.courses.find((c) => c.loop === "loop1"), c2 = o.courses.find((c) => c.loop === "loop2");
  ok(c1 && c2 && c1.holes === 18 && c2.holes === 18 && c1.sig !== c2.sig && c1.osmId === c2.osmId && /loop 1/.test(c1.name) && c1.struct && typeof c1.struct.ok === "boolean", "G: the candidate list offers each loop of the boundary on its own, with its own geometry signature");
  const stale = await call("/api/admin/courses/mapedit", { admin: true, body: { id: B.id, baseVersion: 0, useOsm: { osmId: c1.osmId, sig: c2.sig, loop: "loop1" }, reason: "use loop 1 (test)" } });
  const ghost = await call("/api/admin/courses/mapedit", { admin: true, body: { id: B.id, baseVersion: 0, useOsm: { osmId: c1.osmId, sig: c1.sig, loop: "loop7" }, reason: "use a loop that does not exist (test)" } });
  ok(stale.status === 409 && stale.j.error === "osm-changed" && ghost.j.ok !== true && !(await saved(`cid:${B.id}`)).found, `G: applying a loop with another loop's signature, or a loop that is not there, writes nothing (${stale.j.error} / ${ghost.j.error})`);
  const ap = await call("/api/admin/courses/mapedit", { admin: true, body: { id: B.id, baseVersion: 0, useOsm: { osmId: c1.osmId, sig: c1.sig, loop: "loop1" }, reason: "The Brute is loop 1 (test)" } });
  const mv = (await call(`/api/admin/courses/mapview?id=${B.id}`, { admin: true })).j;
  ok(ap.j.ok && mv.saved && mv.saved.map.holes.length === 18 && mv.saved.map.holes.map((h) => h.ref).sort((x, y) => x - y).join() === seq(18) && near(teeOf(mv.saved.map, 1), P.loops.loop1.start) && !near(teeOf(mv.saved.map, 1), P.loops.loop2.start), "G: \"Use this OpenStreetMap course\" with a loop writes exactly that loop's 18 holes as the course's map");
  const revs = (await call(`/api/admin/courses/maprevs?id=${B.id}`, { admin: true })).j.revisions || [];
  ok(revs.length >= 1 && /The Brute is loop 1/.test(revs[0].reason) && /admin-key:/.test(revs[0].by), "G: and records it as a map revision with who and why");
  // a 9-hole course on the 27-hole ground: the same apply path with one of its unnamed nines
  const PI = await probe("iron"); const ci = PI.cands.loop2;
  const ap9 = await call("/api/admin/courses/mapedit", { admin: true, body: { id: PI.id, baseVersion: 0, useOsm: { osmId: ci.osmId, sig: ci.sig, loop: "loop2" }, reason: "this nine is loop 2 (test)" } });
  const mv9 = (await call(`/api/admin/courses/mapview?id=${PI.id}`, { admin: true })).j;
  ok(ap9.j.ok && mv9.saved.map.holes.length === 9 && near(teeOf(mv9.saved.map, 1), PI.loops.loop2.start), "G: on the 27-hole ground the apply path writes the chosen unnamed nine (9 holes)");
}

console.log(`P12R3 loops: ${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
