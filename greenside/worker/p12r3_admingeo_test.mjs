// P12 round 3 (acceptance) — an ADMINISTRATOR's geometry is held to the geographic rule a golfer's pin is held to.
// The real worker (Miniflare). A catalog course with a known location and its official scorecard; OpenStreetMap has
// NOTHING for it (the hand-mapping flow), so every hole is placed by the administrator.
//   P. the pure rule (worker/pinSuggest.ts farNewGeometry): only positions a write ADDS are judged; no location, no rule
//   A. POST /api/savehole with the platform key: a pin ~55 km from the course is refused (the shared map, its history
//      and the audit trail are untouched); a short override is refused; an override with a reason is taken and audited
//   B. the workspace: mapping the course by hand next to its location needs no override (create, edit, draft, publish);
//      a direct edit and a published draft that place a green ~55 km away are refused until overridden with a reason;
//      the override is in the audit entry and on the revision; a preview reports it without refusing
//   C. a hole that already stands far away is not this write's: renumbering it, or editing another hole, refuses nothing
//   D. a golfer's pin an administrator accepts: after the course's location is corrected the accept is refused until
//      overridden; the Course Mapper export is held to the same rule
//   E. a catalog course with NO stored location is not judged (there is nothing to measure from)
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//        npx esbuild worker/pinSuggest.ts --bundle --format=esm --outfile=pinsuggest_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as PS from "../pinsuggest_bundle.mjs";
const { farNewGeometry, holeGeoPoints, PIN_RULES, GEO_OVERRIDE_MIN } = PS;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 administrator geometry: the far-from-course rule");

const cardF = J("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardF.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardF.rows[t.parRow][i], si: cardF.rows[t.siRow][i], yards: y })) }));
const BLUE = TEES.find((t) => t.name === "Blue").holes;
const AT = { lat: 43.1141, lng: -88.3225 }, HERE = [AT.lat, AT.lng];
const move = (p, north, east) => [Number((p[0] + north / 110540).toFixed(7)), Number((p[1] + east / (111320 * Math.cos((p[0] * Math.PI) / 180))).toFixed(7))];
const FAR = move(HERE, 55000, 0); // ~55 km north of the course
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname) || u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } }); // OpenStreetMap has nothing here
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ipn = 0; const fip = () => `198.51.100.${(ipn++ % 250) + 1}`;
const call = async (p, { body, admin = true, ip } = {}) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": ip || fip(), ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const ll = (p) => ({ lat: p[0], lng: p[1], src: "tap" });

// ---------------------------------------------------------------- P. the pure rule
{ const near = { ref: 1, tee: HERE, greenC: move(HERE, 350, 0) }, far = { ref: 2, tee: move(FAR, 0, 0), greenC: move(FAR, 350, 0), green: [move(FAR, 340, 0), move(FAR, 360, 10), move(FAR, 360, -10)], hazards: [{ kind: "bunker", poly: [move(FAR, 300, 0), move(FAR, 310, 5), move(FAR, 310, -5)] }] };
  ok(PIN_RULES.FAR_M === 5000 && GEO_OVERRIDE_MIN === 12, "P: the limit is the golfer rule's 5 km; an override reason needs 12 characters");
  ok(holeGeoPoints(far).length === 8 && holeGeoPoints(null).length === 0, "P: every stored position of a hole is read (ends, outline, hazards)");
  ok(holeGeoPoints({ ref: 1, marks: [{ kind: "bunker", geom: "point", pts: [FAR] }, { kind: "water", pts: [HERE, move(HERE, 5, 5)] }], teeSets: { Red: { c: move(FAR, 10, 0) }, Blue: { verified: true } } }).length === 4, "P: ...and the workspace's marks and a tee set's own point");
  ok(farNewGeometry(HERE, [near], [{ ...near, marks: [{ kind: "bunker", geom: "point", pts: [FAR] }] }]).points === 1 && farNewGeometry(HERE, [near], [{ ...near, teeSets: { Red: { c: FAR } } }]).points === 1, "P: a mark or a tee-set point placed far away is found");
  ok(farNewGeometry(HERE, [], [near]) === null, "P: a hole beside the course is fine");
  const f = farNewGeometry(HERE, [], [near, far]);
  ok(f && f.holes.join() === "2" && f.points === 8 && Math.abs(f.maxM - 55360) < 400 && f.limitM === 5000, `P: a hole ~55 km away is found, with how far (${f && f.maxM} m)`);
  ok(farNewGeometry(HERE, [far], [near, { ...far, ref: 7 }]) === null, "P: positions already in the map are not this write's (a renumbered far hole adds nothing)");
  ok(farNewGeometry(HERE, [far], [{ ...far, greenC: move(FAR, 400, 0) }]).points === 1, "P: only the position that is new is counted");
  ok(farNewGeometry(null, [], [far]) === null && farNewGeometry([0, 0], [], [far]) === null, "P: no known course location, no rule");
  ok(farNewGeometry(HERE, [], [{ ref: 3, greenC: move(HERE, 4900, 0) }]) === null && farNewGeometry(HERE, [], [{ ref: 3, greenC: move(HERE, 5100, 0) }]) !== null, "P: 4.9 km is inside the limit, 5.1 km is outside");
}

// ---------------------------------------------------------------- the course (no OpenStreetMap data, no map yet)
const C = await cat("upsert", { name: "Far Rule Golf Club", where: "Hartland, WI", holes: BLUE, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
const KEY = `cid:${C.id}`;
const saved = () => cat(`getmap?key=${encodeURIComponent(KEY)}`);
const activity = async () => (await cat(`adminactivity?key=${encodeURIComponent(KEY)}`)).activity;
const revs = async () => (await call(`/api/admin/courses/maprevs?id=${C.id}`)).j;
const view = async () => (await call(`/api/admin/courses/mapview?id=${C.id}`)).j;
const T1 = move(HERE, 100, 100), G1 = move(T1, 330, 0), T2 = move(HERE, 100, 300), G2 = move(T2, 150, 0), G3 = move(HERE, 600, 500);
const pin = (over, extra = {}) => call("/api/savehole", { body: { ...AT, courseId: C.id, mapCourse: "Far Rule Golf Club", courseName: "Far Rule Golf Club", holes: 18, ...extra, ...over } });

// ---------------------------------------------------------------- A. the administrator's own pin
{ ok(!(await saved()).found, "A: the course starts with no map (OpenStreetMap has nothing for it)");
  const p1 = await pin({ holeNum: 1, tee: ll(T1), green: ll(G1) });
  ok(p1.j.ok && (await saved()).map.holes.length === 1 && !p1.j.far, "A: an administrator's pin beside the course is applied, with no override asked");
  const v1 = (await saved()).version, a1 = (await activity()).length, r1 = (await revs()).revisions.length;
  const far = await pin({ holeNum: 2, green: ll(FAR) });
  ok(far.status === 409 && far.j.ok === false && far.j.error === "far-from-course" && far.j.reason === "far-from-course" && far.j.far.holes.join() === "2" && far.j.far.maxM > 54000 && far.j.far.limitM === 5000 && /55\.\d km/.test(far.j.message), `A: a pin ~55 km from the course is refused (${far.status} ${far.j.error}, ${far.j.far && far.j.far.maxM} m)`);
  const s2 = await saved();
  ok(s2.version === v1 && s2.map.holes.length === 1 && (await activity()).length === a1 && (await revs()).revisions.length === r1, "A: nothing was stored: same version, same holes, no audit entry, no revision");
  const farBoth = await pin({ holeNum: 2, tee: ll(move(FAR, -300, 0)), green: ll(FAR) });
  ok(farBoth.status === 409 && farBoth.j.far.points >= 2 && farBoth.j.far.holes.join() === "2", "A: both ends far away: refused, both counted");
  // the request itself positioned far away (the device is elsewhere) still names this course: same refusal, or no write at all
  const elsewhere = await pin({ holeNum: 2, green: ll(FAR) }, { lat: FAR[0], lng: FAR[1] });
  ok(elsewhere.j.ok !== true || !(await saved()).map.holes.some((h) => h.ref === 2), `A: the same pin sent from ~55 km away does not reach the course's map either (${elsewhere.status} ${elsewhere.j.error || elsewhere.j.reason || "ok elsewhere"})`);
  ok((await saved()).version === v1, "A: ...and the course's map is still unchanged");
  const short = await pin({ holeNum: 2, green: ll(FAR), geoOverride: "it is fine" });
  ok(short.status === 409 && short.j.error === "far-from-course", "A: an override of a few characters is not a reason");
  const over = await pin({ holeNum: 2, green: ll(FAR), geoOverride: "second site of the club, confirmed with the secretary", reason: "satellite nine" });
  const s3 = await saved(), act = (await activity()).find((a) => a.op === "admin-pin" && a.far), rv = (await revs()).revisions[0];
  ok(over.j.ok && over.j.far && over.j.far.override === "second site of the club, confirmed with the secretary" && s3.version === v1 + 1 && s3.map.holes.find((h) => h.ref === 2).greenC.join() === FAR.join(), "A: with a reason the pin is applied");
  ok(act && act.far.override === "second site of the club, confirmed with the secretary" && act.far.holes.join() === "2" && act.far.maxM > 54000 && act.reason === "satellite nine" && rv.op === "admin-pin" && /far from the course's location \(55\.\d km\): second site of the club/.test(rv.override), "A: the override (who, why, how far, which hole) is in the audit trail and on the revision");
  // clean up for B: take hole 2 out again through the workspace
  const cl = await call("/api/admin/courses/mapedit", { body: { id: C.id, baseVersion: s3.version, edits: [{ ref: 2, clear: true }], reason: "remove the test pin" } });
  ok(cl.j.ok, "A: removing the far hole needs no override (nothing is added)");
}

// ---------------------------------------------------------------- B. the workspace (hand mapping, no OpenStreetMap data)
{ let v = (await saved()).version;
  const e1 = await call("/api/admin/courses/mapedit", { body: { id: C.id, baseVersion: v, edits: [{ ref: 2, tee: T2, greenC: G2 }, { ref: 3, greenC: G3, green: [move(G3, 8, 0), move(G3, -6, 8), move(G3, -6, -8)] }], reason: "mapped by hand from the imagery" } });
  ok(e1.j.ok && !e1.j.far && (await saved()).map.holes.length === 3, "B: mapping holes by hand beside the course is saved with no override (no OpenStreetMap data involved)");
  v = e1.j.version;
  const pv = await call("/api/admin/courses/mapedit", { body: { id: C.id, baseVersion: v, edits: [{ ref: 4, greenC: FAR }], reason: "preview only", preview: true } });
  ok(pv.j.ok && pv.j.preview && pv.j.far && pv.j.far.holes.join() === "4", "B: a preview reports the far hole without refusing");
  const e2 = await call("/api/admin/courses/mapedit", { body: { id: C.id, baseVersion: v, edits: [{ ref: 4, greenC: FAR }], reason: "hole 4 green" } });
  ok(e2.status === 409 && e2.j.error === "far-from-course" && e2.j.far.holes.join() === "4" && (await saved()).version === v, "B: a direct edit that puts a green ~55 km away is refused; the map is unchanged");
  const e3 = await call("/api/admin/courses/mapedit", { body: { id: C.id, baseVersion: v, edits: [{ ref: 4, greenC: FAR }], reason: "hole 4 green", geoOverride: "the stored location is wrong: the course moved in 2024" } });
  const a3 = (await activity()).find((a) => a.op === "admin-edit" && a.far);
  ok(e3.j.ok && e3.j.far.override.startsWith("the stored location is wrong") && a3 && a3.far.holes.join() === "4" && /the stored location is wrong/.test((await revs()).revisions[0].override), "B: with a reason the edit is saved and the override is audited");
  v = e3.j.version;
  // draft -> publish
  const vw = await view(); const dh = (vw.draft?.holes || vw.holes || (await saved()).map.holes).map((h) => ({ ...h, o: h.o ?? h.ref }));
  const mk = (holes) => call("/api/admin/courses/mapdraft", { body: { id: C.id, op: "save", baseVersion: v, holes } });
  const nearDraft = dh.map((h) => (h.ref === 3 ? { ...h, greenC: move(G3, 5, 5), green: undefined } : h));
  ok((await mk(nearDraft)).j.ok, "B: a draft that moves a green a few metres is saved");
  const pb1 = await call("/api/admin/courses/mappublish", { body: { id: C.id, baseVersion: v, reason: "hole 3 green re-centred" } });
  ok(pb1.j.ok && !pb1.j.far, `B: publishing it needs no override although hole 4 already stands far away (${pb1.status} ${pb1.j.error || ""})`);
  v = pb1.j.version;
  const cur = (await saved()).map.holes.map((h) => ({ ...h, o: h.ref }));
  ok((await mk(cur.map((h) => (h.ref === 2 ? { ...h, greenC: move(FAR, 900, 0) } : h)))).j.ok, "B: a draft may hold anything (it is private)");
  const pp = await call("/api/admin/courses/mappublish", { body: { id: C.id, baseVersion: v, reason: "hole 2 green", preview: true } });
  const pb2 = await call("/api/admin/courses/mappublish", { body: { id: C.id, baseVersion: v, reason: "hole 2 green" } });
  ok(pp.j.ok && pp.j.far && pp.j.far.holes.join() === "2" && pb2.status === 409 && pb2.j.error === "far-from-course" && pb2.j.far.holes.join() === "2" && (await saved()).version === v && (await view()).draft, "B: publishing a draft that puts hole 2's green ~56 km away is refused; the published map and the draft are kept");
  const pb3 = await call("/api/admin/courses/mappublish", { body: { id: C.id, baseVersion: v, reason: "hole 2 green", geoOverride: "satellite site, checked on the club's plan" } });
  const a4 = (await activity()).find((a) => /publish/.test(a.op) && a.far);
  ok(pb3.j.ok && pb3.j.far && a4 && a4.far.override === "satellite site, checked on the club's plan" && /satellite site, checked/.test((await revs()).revisions[0].override), "B: with a reason it is published; the override is in the audit entry and on the revision");
  v = pb3.j.version;
  // C. what already stands far away is not the next write's
  const rn = await call("/api/admin/courses/mapedit", { body: { id: C.id, baseVersion: v, renumber: { 4: 5 }, reason: "that hole is the fifth" } });
  ok(rn.j.ok && !rn.j.far, `C: renumbering a hole that already stands far away refuses nothing (${rn.status} ${rn.j.error || ""})`);
  v = rn.j.version;
  const ed = await call("/api/admin/courses/mapedit", { body: { id: C.id, baseVersion: v, edits: [{ ref: 1, greenC: move(G1, 3, 3) }], reason: "hole 1 green touched up" } });
  ok(ed.j.ok && !ed.j.far, "C: nor does editing another hole of that map");
  v = ed.j.version;
  // restore: the first revision is entirely near the course
  const rr = (await revs()).revisions; const firstNear = rr[rr.length - 1];
  const rs = await call("/api/admin/courses/maprestore", { body: { id: C.id, rev: firstNear.id, baseVersion: v, reason: "back to the first pin" } });
  ok(rs.j.ok && !rs.j.far, `C: restoring a revision that adds nothing far away needs no override (${rs.status} ${rs.j.error || ""})`);
  v = rs.j.version;
  const farRev = rr.find((r) => /satellite site/.test(r.override));
  const rs2 = await call("/api/admin/courses/maprestore", { body: { id: C.id, rev: farRev.id, baseVersion: v, reason: "bring the satellite site back" } });
  const rs3 = await call("/api/admin/courses/maprestore", { body: { id: C.id, rev: farRev.id, baseVersion: v, reason: "bring the satellite site back", geoOverride: "satellite site, checked on the club's plan" } });
  ok(rs2.status === 409 && rs2.j.error === "far-from-course" && rs3.j.ok && rs3.j.far, "C: restoring a revision that brings far geometry back is refused until overridden");
}

// ---------------------------------------------------------------- D. an accepted golfer pin; the Course Mapper export
{ const D = await cat("upsert", { name: "Moved Location Golf Club", where: "Hartland, WI", holes: BLUE, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
  const DK = `cid:${D.id}`;
  const g = await call("/api/savehole", { admin: false, body: { ...AT, courseId: D.id, mapCourse: "Moved Location Golf Club", holes: 18, holeNum: 1, tee: ll(T1), green: ll(G1) } });
  const q = (await call(`/api/admin/courses/suggestions?cid=${D.id}`)).j.suggestions || [];
  ok(g.j.ok && q.length === 1, `D: a golfer's pin beside the course is filed (${JSON.stringify(g.j).slice(0, 80)})`);
  // the catalog's location for the course is corrected to a place ~55 km away: the waiting pin is now far from it
  const loc = await call("/api/admin/courses/location", { body: { id: D.id, lat: FAR[0], lng: FAR[1], expect: AT, reason: "moved for the test", evidence: "test evidence for the move" } });
  ok(loc.j.ok, `D: the course's location is corrected (${loc.status} ${JSON.stringify(loc.j).slice(0, 120)})`);
  const acc = await call("/api/admin/courses/suggestion", { body: { id: q[0].id, action: "accept", reason: "looks right on the imagery", acceptStale: true, cardRev: q[0].now?.cardRev, geoSig: q[0].now?.geoSig } });
  ok(acc.status === 409 && acc.j.error === "far-from-course" && !(await cat(`getmap?key=${encodeURIComponent(DK)}`)).found, `D: accepting it is refused: the administrator would be writing ~55 km from the course (${acc.status} ${acc.j.error})`);
  const acc2 = await call("/api/admin/courses/suggestion", { body: { id: q[0].id, action: "accept", reason: "looks right on the imagery", acceptStale: true, cardRev: q[0].now?.cardRev, geoSig: q[0].now?.geoSig, geoOverride: "the new stored location is the mistake" } });
  const dAct = (await cat(`adminactivity?key=${encodeURIComponent(DK)}`)).activity;
  ok(acc2.j.ok && (await cat(`getmap?key=${encodeURIComponent(DK)}`)).found && dAct.some((a) => a.op === "suggestion-accept" && a.far && a.far.override === "the new stored location is the mistake") && dAct.some((a) => a.op === "suggestion-accept.refused"), `D: with a reason it is accepted; refusal and override are both audited (${acc2.status} ${acc2.j.error || ""})`);
  // Course Mapper export (a whole hand-drawn map) for a course with no map yet: far away, then with a reason, and near
  const X = await cat("upsert", { name: "Exported Map Golf Club", where: "Hartland, WI", holes: BLUE, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
  const XK = `cid:${X.id}`, xmap = () => cat(`getmap?key=${encodeURIComponent(XK)}`), xact = async () => (await cat(`adminactivity?key=${encodeURIComponent(XK)}`)).activity;
  const exp = (pts) => ({ course: "Exported Map Golf Club", courseId: X.id, ...AT, holes: pts.map(([t, gr], i) => ({ hole: i + 1, par: 4, tee: t, green: { center: gr } })) });
  const cm1 = await call("/api/coursemap", { body: exp([[move(FAR, 0, 0), move(FAR, 330, 0)]]) });
  ok(cm1.status === 409 && cm1.j.error === "far-from-course" && !(await xmap()).found && !(await xact()).length, `D: a Course Mapper export drawn ~55 km from the course is refused, nothing stored (${cm1.status} ${JSON.stringify(cm1.j).slice(0, 100)})`);
  const cm2 = await call("/api/coursemap", { body: { ...exp([[move(FAR, 0, 0), move(FAR, 330, 0)]]), geoOverride: "the club's second site, on its own plan" } });
  ok(cm2.j.ok && (await xmap()).found && (await xact()).some((a) => a.op === "admin-savemap" && a.far && a.far.override === "the club's second site, on its own plan"), `D: ...and taken with a reason, audited (${cm2.status} ${JSON.stringify(cm2.j).slice(0, 100)})`);
  const Y = await cat("upsert", { name: "Exported Near Golf Club", where: "Hartland, WI", holes: BLUE, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: AT.lat + 0.2, lng: AT.lng });
  const YAT = [AT.lat + 0.2, AT.lng];
  const cm3 = await call("/api/coursemap", { body: { course: "Exported Near Golf Club", courseId: Y.id, lat: YAT[0], lng: YAT[1], holes: [{ hole: 1, par: 4, tee: move(YAT, 50, 50), green: { center: move(YAT, 380, 50) } }] } });
  ok(cm3.j.ok && (await cat(`getmap?key=${encodeURIComponent(`cid:${Y.id}`)}`)).found, `D: an export drawn at the course needs no override (${cm3.status} ${JSON.stringify(cm3.j).slice(0, 100)})`);
}

// ---------------------------------------------------------------- E. no stored location: nothing to measure from
{ const N = await cat("upsert", { name: "Nowhere Known Golf Club", where: "Hartland, WI", holes: BLUE, tees: TEES, defaultTee: "Blue", source: "provider" });
  const e = await call("/api/admin/courses/mapedit", { body: { id: N.id, baseVersion: 0, create: true, edits: [{ ref: 1, tee: T1, greenC: G1 }], reason: "first hole by hand" } });
  ok(e.j.ok && !e.j.far, `E: a course with no stored location is mapped by hand without the rule (${e.status} ${e.j.error || ""})`);
}

console.log(`P12R3 administrator geometry (far-from-course rule): ${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
