// P12F — geometry placed with no imagery or street map on screen is never published silently, and a course with no
// location is given one through the audited route the workspace uses. The real worker (Miniflare).
//   A. a draft the editor flags (noRef) is refused at publish with reference-ack-required until a statement of what it
//      was checked against (12+ characters) is given; a short statement is refused; nothing reaches golfers meanwhile
//   B. the statement is on the audit entry and on the revision; the flag does not outlive the draft
//   C. a draft that is NOT flagged publishes exactly as before (no acknowledgement asked, none recorded)
//   D. the flag follows the draft: saved again without it (the blind step was undone), publish needs no statement
//   E. a publish preview reports the flag without refusing
//   F. a course with no location: the map workflow answers no-location; POST /api/admin/courses/location (reason,
//      evidence, expected current value) sets it; then the workspace opens located and a hole can be published
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P12F publish without imagery: audited acknowledgement; course location from the workspace");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname) || u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787";
const call = async (p, body) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-admin-key": "K" }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const nine = Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
const AT = { lat: 44.61, lng: -90.21 };
const hole = (ref, dn = 0) => ({ ref, o: null, par: null, tee: [AT.lat + dn, AT.lng], greenC: [AT.lat + dn + 0.0031, AT.lng], line: [[AT.lat + dn, AT.lng], [AT.lat + dn + 0.0031, AT.lng]], green: null, tees: [], fairways: [], hazards: [], marks: [], teePts: {} });
const golfer = async (c) => (await (await mf.dispatchFetch(`${base}/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=9&hv=1&course=${encodeURIComponent(c.name)}&cid=${c.id}`)).json());
const audit = async (id) => (await call(`/api/admin/courses/activity?id=${id}`)).j.activity || [];

// ---- A / B
const c1 = await up({ name: "Blind Draft Golf Club", where: "Gridtown, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider", coordSrc: "provider", ...AT });
{
  const s = await call("/api/admin/courses/mapdraft", { id: c1.id, layout: null, op: "save", baseVersion: 0, holes: [hole(1)], noRef: true });
  ok(s.status === 200 && s.j.ok && s.j.noRef === true, `A: the flagged draft is stored (${JSON.stringify(s.j)})`);
  const v = await call(`/api/admin/courses/mapview?id=${c1.id}`);
  ok(v.j.draft && v.j.draft.noRef === true && v.j.draft.holes.length === 1, "A: the workspace reads the flag back with the draft");
  const pv = await call("/api/admin/courses/mappublish", { id: c1.id, layout: null, baseVersion: 0, reason: "first hole", preview: true });
  ok(pv.status === 200 && pv.j.ok && pv.j.preview === true && pv.j.noRef === true, "E: a publish preview reports the flag and refuses nothing");
  const p0 = await call("/api/admin/courses/mappublish", { id: c1.id, layout: null, baseVersion: 0, reason: "first hole" });
  ok(p0.status === 409 && p0.j.error === "reference-ack-required", `A: publishing it with no statement is refused (${p0.status} ${p0.j.error})`);
  const p1 = await call("/api/admin/courses/mappublish", { id: c1.id, layout: null, baseVersion: 0, reason: "first hole", refAck: "ok fine" });
  ok(p1.status === 409 && p1.j.error === "reference-ack-required", "A: a statement under 12 characters is refused");
  const g0 = await golfer(c1);
  ok(!(g0.holes || []).some((h) => h.greenC) && (await call(`/api/admin/courses/mapview?id=${c1.id}`)).j.saved === null, "A: nothing was published and golfers get no geometry from the refused draft");
  const ACK = "GPS survey by the greenkeeper, March";
  const p2 = await call("/api/admin/courses/mappublish", { id: c1.id, layout: null, baseVersion: 0, reason: "first hole", refAck: ACK });
  ok(p2.status === 200 && p2.j.ok && p2.j.version === 1 && p2.j.noRef === true, `B: with the statement it publishes as version 1 (${JSON.stringify(p2.j).slice(0, 120)})`);
  const rv = await call(`/api/admin/courses/maprevs?id=${c1.id}`); const r1 = (rv.j.revisions || []).find((r) => r.version === 1);
  ok(!!r1 && r1.override === `placed without imagery; checked against: ${ACK}`, `B: the revision records the statement (${r1 && r1.override})`);
  const act = await audit(c1.id); const a1 = act.find((a) => a.op === "admin-publish");
  ok(!!a1 && a1.reason === "first hole", `B: the publish is in the course's audit trail (${act.map((a) => a.op).join(",")})`);
  const v2 = await call(`/api/admin/courses/mapview?id=${c1.id}`);
  ok(v2.j.saved && v2.j.saved.version === 1 && v2.j.draft === null, "B: the draft (and its flag) is gone after the publish");
  const g1 = await golfer(c1);
  ok((g1.holes || []).some((h) => h.ref === 1 && Array.isArray(h.greenC)), "B: golfers now receive the published hole");
  // the next draft on the same map starts unflagged
  const s2 = await call("/api/admin/courses/mapdraft", { id: c1.id, layout: null, op: "save", baseVersion: 1, holes: [{ ...hole(1), o: 1 }, hole(2, 0.004)] });
  const p3 = await call("/api/admin/courses/mappublish", { id: c1.id, layout: null, baseVersion: 1, reason: "second hole, traced on imagery" });
  ok(s2.j.ok && s2.j.noRef === false && p3.status === 200 && p3.j.ok && p3.j.version === 2 && p3.j.noRef === undefined, `C: an unflagged draft publishes with no statement, as before (${p3.status} ${JSON.stringify(p3.j).slice(0, 90)})`);
  const r2 = ((await call(`/api/admin/courses/maprevs?id=${c1.id}`)).j.revisions || []).find((r) => r.version === 2);
  ok(!!r2 && r2.override === "", "C: and nothing about imagery is recorded on that revision");
}
// ---- D
{
  const c = await up({ name: "Undone Blind Golf Club", where: "Gridtown, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider", coordSrc: "provider", lat: 44.71, lng: -90.21 });
  const h = { ...hole(1), tee: [44.71, -90.21], greenC: [44.7131, -90.21], line: [[44.71, -90.21], [44.7131, -90.21]] };
  await call("/api/admin/courses/mapdraft", { id: c.id, layout: null, op: "save", baseVersion: 0, holes: [h], noRef: true });
  const s = await call("/api/admin/courses/mapdraft", { id: c.id, layout: null, op: "save", baseVersion: 0, holes: [h], noRef: false });
  const p = await call("/api/admin/courses/mappublish", { id: c.id, layout: null, baseVersion: 0, reason: "placed on imagery" });
  ok(s.j.noRef === false && p.status === 200 && p.j.ok && p.j.noRef === undefined, "D: the flag follows the draft as last saved; cleared, the publish needs no statement");
  const s3 = await call("/api/admin/courses/mapdraft", { id: c.id, layout: null, op: "save", baseVersion: 1, holes: [{ ...h, o: 1, greenC: [44.7132, -90.21] }], noRef: "yes" });
  ok(s3.j.ok && s3.j.noRef === false, "D: only a literal true sets the flag");
}
// ---- F
{
  const c = await up({ name: "Unplaced Links", where: "Nowhere, WI", holes: nine, tees: [{ name: "White", holes: nine }], source: "provider" });
  const v0 = await call(`/api/admin/courses/mapview?id=${c.id}`);
  ok(v0.j.ok && v0.j.location === false && v0.j.course.lat === null, "F: the workspace is told the course has no location");
  const d0 = await call("/api/admin/courses/mapdraft", { id: c.id, layout: null, op: "save", baseVersion: 0, holes: [hole(1)] });
  ok(d0.status === 400 && d0.j.error === "no-location", "F: no draft can be stored for it");
  const bad = await call("/api/admin/courses/location", { id: c.id, lat: 44.9, lng: -90.4, expect: null, preview: true });
  ok(bad.j.ok === true && bad.j.preview === true, "F: setting the location asks for no written reason or evidence (P13)");
  const zero = await call("/api/admin/courses/location", { id: c.id, lat: 0, lng: 0, expect: null, reason: "found it", evidence: "clubhouse visible in imagery" });
  ok(zero.j.ok === false && zero.j.error === "invalid-coords", "F: 0,0 is not a location");
  const set = await call("/api/admin/courses/location", { id: c.id, lat: 44.9, lng: -90.4, expect: null, reason: "found it", evidence: "clubhouse visible in imagery", opId: "loc-1" });
  ok(set.j.ok && set.j.from === null && set.j.to.lat === 44.9 && set.j.to.lng === -90.4, `F: the location is set (${JSON.stringify(set.j)})`);
  const again = await call("/api/admin/courses/location", { id: c.id, lat: 45.5, lng: -91, expect: null, reason: "second writer", evidence: "another look at the imagery" });
  ok(again.status === 409 && again.j.error === "location-conflict", "F: a second writer who still expects 'no location' is refused");
  const v1 = await call(`/api/admin/courses/mapview?id=${c.id}`);
  ok(v1.j.ok && v1.j.location === true && v1.j.course.lat === 44.9 && v1.j.course.lng === -90.4 && v1.j.saved === null, "F: the workspace now opens on the located course");
  const h = { ...hole(1), tee: [44.9, -90.4], greenC: [44.9031, -90.4], line: [[44.9, -90.4], [44.9031, -90.4]] };
  const d1 = await call("/api/admin/courses/mapdraft", { id: c.id, layout: null, op: "save", baseVersion: 0, holes: [h] });
  const p = await call("/api/admin/courses/mappublish", { id: c.id, layout: null, baseVersion: 0, reason: "hole one" });
  ok(d1.j.ok && p.j.ok && p.j.version === 1, "F: and its first hole can be drafted and published");
}
await mf.dispose();
console.log(`\nP12F noref: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
