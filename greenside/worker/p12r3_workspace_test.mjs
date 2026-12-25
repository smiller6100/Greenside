// P12R3 — the mapping workspace's workflow on the server (REAL worker in miniflare, REAL Marquette GC OpenStreetMap
// fixture, and a course OpenStreetMap has nothing for). Draft (private, autosaved) -> preview (what a golfer would be
// answered with) -> publish (reason, audited, a revision) -> restore an earlier revision as a NEW revision.
// The point of every section: a draft is never served to a golfer, nothing is destroyed, and a map that fails
// association against the scorecard is published only with a recorded override.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P12R3 mapping workspace workflow (server)");
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
const holeWays = OSM.elements.filter((e) => e.tags.golf === "hole");
const GW_PAR = {}; for (const w of holeWays.filter((w) => w.geometry[0].lat < 46.5312)) GW_PAR[Number(w.tags.ref)] = Number(w.tags.par);
const cardOf = (pars, yards = {}) => Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: i + 1, ...(yards[i + 1] ? { yards: yards[i + 1] } : {}) }));
const CLUB = { lat: 46.5336581, lng: -87.4238937 };
let mode = "ok";
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: mode === "empty" ? [] : OSM.elements }), { headers: { "content-type": "application/json" } });
    if (u.hostname === "api.openstreetmap.org") return new Response("unavailable", { status: 503 });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://x";
const call = async (p, { body, key = "K", method } = {}) => { const r = await mf.dispatchFetch(B + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", ...(key ? { "x-admin-key": key } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const up = async (b) => (await CAT.fetch("https://do/upsert", { method: "POST", body: JSON.stringify(b) })).json();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const GWH = cardOf(GW_PAR, { 7: 347, 13: 514 });
const GW = await up({ name: "Marquette Gc — Greywalls", where: "Marquette, MI", holes: GWH, tees: [{ name: "White", holes: GWH }], defaultTee: "White", source: "provider", coordSrc: "provider", ...CLUB });
const golfer = async (c = GW, name = "Marquette Gc — Greywalls", n = 18, at = CLUB) => (await mf.dispatchFetch(`${B}/api/holemap?lat=${at.lat}&lng=${at.lng}&holes=${n}&course=${encodeURIComponent(name)}&cid=${c.id}`)).json();
const view = async (id = GW.id) => (await call(`/api/admin/courses/mapview?id=${id}`)).j;
// the draft the workspace sends: every hole, `o` = its number in the published map it started from
const draftOf = (holes) => holes.map((h) => ({ ref: h.ref, o: h.ref, par: h.par ?? null, tee: h.tee || null, greenC: h.greenC || null, line: h.line || [], green: h.green && h.green.length >= 3 ? h.green : null, tees: h.tees || [], fairways: h.fairways || [],
  hazards: (h.hazards || []).map((z) => ({ kind: z.kind, poly: z.poly })), marks: h.marks || [], teePts: Object.fromEntries(Object.entries(h.teeSets || {}).map(([k, v]) => [k, v.c])) }));
const audit = async (id = GW.id) => (await call(`/api/admin/courses/activity?id=${id}`)).j.activity;

// ---- 0. authorization: every workflow route is platform-admin only
for (const [p, body] of [[`/api/admin/courses/maprevs?id=${GW.id}`], ["/api/admin/courses/mapdraft", { id: GW.id, op: "save", baseVersion: 0, holes: [] }], ["/api/admin/courses/mappreview", { id: GW.id }], ["/api/admin/courses/mappublish", { id: GW.id, baseVersion: 0, reason: "x y z" }], ["/api/admin/courses/maprestore", { id: GW.id, rev: 1, baseVersion: 1, reason: "x y z" }]]) {
  const a = await call(p, { body, key: "" }), b = await call(p, { body, key: "wrong" });
  ok(a.status === 401 && b.status === 401, `${p.split("?")[0]} refuses a caller without the platform admin key (${a.status}, ${b.status})`);
}

// ---- 1. a course with OpenStreetMap data: start from the OSM course (the first published revision)
const osm = (await call(`/api/admin/courses/osmcourses?id=${GW.id}`)).j;
const gwC = osm.courses.find((c) => /Greywalls/.test(c.name || ""));
const first = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: 0, useOsm: { osmId: gwC.osmId, sig: gwC.sig }, reason: "Greywalls is the southern course" } })).j;
let v = await view();
ok(first.ok && v.saved.version === 1 && v.draft === null && v.assoc.status !== "mismatch", `setup: the OSM course is published as version 1 with no draft (${v.assoc?.status})`);
const g0 = await golfer();
const pub7 = v.saved.map.holes.find((h) => h.ref === 7);
ok(g0.available && same(g0.holes.find((h) => h.ref === 7).greenC, pub7.greenC), "setup: golfers are served the published map");

// ---- 2. the draft: private, autosaved, never served
const moved = [pub7.greenC[0] + 0.00025, pub7.greenC[1] + 0.0001]; // roughly 30 yards
const d1 = draftOf(v.saved.map.holes); d1.find((h) => h.ref === 7).greenC = moved;
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 9, holes: d1 } })).status === 409, "a draft started from another version is refused (stale-map)");
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 1, holes: [{ ref: 7, o: 7, greenC: [200, 0] }] } })).j.error === "bad-point", "a draft with a point off the planet is refused");
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 1, holes: [{ ref: 7, o: 7 }, { ref: 7, o: 8 }] } })).j.error === "renumber-collision", "a draft cannot give two holes one number");
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 1, holes: [{ ref: 7, o: 7, marks: [{ kind: "lava", pts: [moved] }] }] } })).j.error === "bad-shape", "only bunker, water and fairway marks exist");
const s1 = await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 1, holes: d1 } });
ok(s1.status === 200 && s1.j.ok && s1.j.baseVersion === 1 && s1.j.updated > 0, "the draft is saved on the server");
v = await view();
ok(v.draft && v.draft.baseVersion === 1 && !v.draft.stale && same(v.draft.holes.find((h) => h.ref === 7).greenC.map((x) => Number(x.toFixed(6))), moved.map((x) => Number(x.toFixed(6)))) && /^admin-key:/.test(v.draft.by), `the workspace gets its draft back with who saved it (${v.draft?.by})`);
ok(v.saved.version === 1 && same(v.saved.map.holes.find((h) => h.ref === 7).greenC, pub7.greenC), "saving a draft does not change the published map or its version");
{ const g = await golfer(); const raw = await (await CAT.fetch(`https://do/getmap?key=${encodeURIComponent(v.key)}`)).json();
  ok(same(g.holes.find((h) => h.ref === 7).greenC, pub7.greenC) && same(raw.map.holes.find((h) => h.ref === 7).greenC, pub7.greenC), "a golfer is NOT served the draft (hole 7's green is still the published one)");
  const p = await (await mf.dispatchFetch(`${B}/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: CLUB.lat, lng: CLUB.lng, holes: 18, course: "Marquette Gc — Greywalls", courseId: GW.id, card: GWH }) })).json();
  ok(same(p.holes.find((h) => h.ref === 7).greenC, pub7.greenC), "nor through the POST hole-map request"); }
// autosave replaces the one draft
d1.find((h) => h.ref === 7).marks = [{ kind: "bunker", pts: [[moved[0] + 0.0001, moved[1]]] }, { kind: "water", pts: [[moved[0], moved[1] + 0.0002], [moved[0] + 0.0002, moved[1] + 0.0003]] }];
d1.find((h) => h.ref === 7).teePts = { White: [pub7.tee[0] + 0.00005, pub7.tee[1]] };
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 1, holes: d1 } })).j.ok && (await view()).draft.holes.find((h) => h.ref === 7).marks.length === 2, "saving again replaces the one draft (point and polyline marks, a tee-set point)");

// ---- 3. preview: what a golfer would be answered with, recomputed on the draft; nothing published
const pv = (await call("/api/admin/courses/mappreview", { body: { id: GW.id } })).j;
ok(pv.ok && pv.draft && pv.golfer.available && Math.abs(pv.golfer.holes.find((h) => h.ref === 7).greenC[0] - moved[0]) < 1e-6, "the preview is built from the draft's geometry");
ok(pv.golfer.assoc && pv.golfer.geoState && pv.assoc && pv.assoc.holes.length === 18 && pv.golfer.coverage && pv.measures.find((m) => m.ref === 7).straightYds > 0, `the preview carries the association verdict a golfer's request would get (${pv.golfer.geoState}, ${pv.golfer.assoc?.status})`);
ok(pv.changes.some((c) => c.ref === 7 && c.field === "green") && pv.changes.some((c) => c.field === "marks") && pv.changes.some((c) => c.field === "tee-sets") && pv.changes.every((c) => c.ref === 7), `the preview lists exactly what would change (${pv.changes.map((c) => c.field).join(", ")})`);
{ const g = await golfer(); ok((await view()).saved.version === 1 && same(g.holes.find((h) => h.ref === 7).greenC, pub7.greenC), "a preview publishes nothing"); }

// ---- 4. publish: reason required, version-checked, audited, a revision; the draft is consumed
ok((await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 1, reason: "" } })).j.error === "reason-required", "publishing needs a reason");
ok((await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 4, reason: "wrong version" } })).status === 409, "publishing against another version is refused");
ok((await view()).saved.version === 1, "refused publishes changed nothing");
const p1 = (await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 1, reason: "hole 7 green re-centred from imagery" } })).j;
ok(p1.ok && p1.version === 2 && !p1.override && p1.assoc && p1.assoc.status !== "mismatch", `the draft is published as version 2 (${p1.assoc?.status})`);
v = await view();
{ const h = v.saved.map.holes.find((x) => x.ref === 7); const g = await golfer();
  ok(v.saved.version === 2 && v.draft === null && Math.abs(h.greenC[0] - moved[0]) < 1e-6 && h.adminEdited && h.marks.length === 2 && h.marks[0].geom === "point" && h.marks[1].geom === "line" && h.teeSets.White.verified && h.teeSets.White.src === "admin", "the published map carries the draft's geometry, marks and tee-set point; the draft is gone");
  ok(Math.abs(g.holes.find((x) => x.ref === 7).greenC[0] - moved[0]) < 1e-6 && g.holes.length === 18, "golfers now receive the published revision");
  const r1map = (await call(`/api/admin/courses/maprevs?id=${GW.id}&rev=${(await call(`/api/admin/courses/maprevs?id=${GW.id}`)).j.revisions.find((r) => r.version === 1).id}`)).j.map;
  ok(r1map && same(v.saved.map.holes.find((x) => x.ref === 3), r1map.holes.find((x) => x.ref === 3)) && !same(h, r1map.holes.find((x) => x.ref === 7)), "holes the draft did not touch are byte-for-byte version 1's; hole 7 is not"); }
ok((await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 2, reason: "again" } })).j.error === "no-draft", "with no draft there is nothing to publish");
{ const a = (await audit()).find((x) => x.op === "admin-publish");
  ok(a && a.reason === "hole 7 green re-centred from imagery" && /^admin-key:/.test(a.by) && a.at > 0 && a.fields.includes("green"), "the publish is audited: who, when, why, what"); }
let revs = (await call(`/api/admin/courses/maprevs?id=${GW.id}`)).j;
ok(revs.ok && revs.version === 2 && revs.revisions.length === 2 && revs.revisions[0].version === 2 && revs.revisions[0].op === "admin-publish" && revs.revisions[0].reason === "hole 7 green re-centred from imagery" && revs.revisions[1].version === 1 && revs.revisions[1].op === "admin-create", `the revision history has both published versions, newest first (${revs.revisions?.map((r) => `${r.version}:${r.op}`).join(", ")})`);
const REV2 = revs.revisions[0].id, MAP2 = v.saved.map;

// ---- 5. a draft that fails association needs an explicit override, and is recorded as one
const P3 = Number(Object.keys(GW_PAR).find((k) => GW_PAR[k] === 3));
const d2 = draftOf(v.saved.map.holes); d2.find((h) => h.o === 13).ref = P3; d2.find((h) => h.o === P3).ref = 13; // the par 5 and a par 3 trade numbers
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 2, holes: d2 } })).j.ok, "a draft that swaps two holes' numbers is saved");
const pv2 = (await call("/api/admin/courses/mappreview", { body: { id: GW.id } })).j;
ok(pv2.assoc.status === "mismatch" && pv2.golfer.guidance === "withheld" && pv2.changes.filter((c) => c.field === "number").length === 2, `the preview shows the draft failing the scorecard and that golfers would get no distances (${pv2.assoc.status}, ${pv2.golfer.guidance})`);
const no = await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 2, reason: "swap for testing" } });
ok(no.status === 409 && no.j.error === "assoc-override-required" && no.j.assoc.status === "mismatch" && no.j.assoc.failing.includes(13), `publishing it without an override is refused (${no.j.error}; failing ${no.j.assoc?.failing})`);
ok((await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 2, reason: "swap for testing", override: "ok" } })).j.error === "assoc-override-required", "a token override is not a reason");
v = await view();
ok(v.saved.version === 2 && v.draft && same(v.saved.map, MAP2), "the refused publish changed nothing and kept the draft");
const p2 = (await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 2, reason: "swap for testing", override: "club renumbered 13 and the short hole for 2027; scorecard not reissued yet" } })).j;
ok(p2.ok && p2.version === 3 && p2.override === true, "with an evidence-based override it is published");
revs = (await call(`/api/admin/courses/maprevs?id=${GW.id}`)).j;
ok(revs.revisions[0].op === "admin-publish-override" && /club renumbered/.test(revs.revisions[0].override) && revs.revisions[0].assoc.status === "mismatch" && revs.revisions[0].assoc.authoritative === true, "the revision records the override and the failed association");
{ const a = (await audit()).find((x) => x.op === "admin-publish-override"); const g = await golfer();
  ok(a && a.reason === "swap for testing", "the audit trail marks it as an override publish");
  ok(g.guidance === "withheld", `an unverified map that fails the card still shows golfers no distances (${g.guidance})`); }

// ---- 6. restore an earlier revision: a NEW revision; nothing is destroyed
ok((await call("/api/admin/courses/maprestore", { body: { id: GW.id, rev: REV2, baseVersion: 3, reason: "" } })).j.error === "reason-required", "restoring needs a reason");
ok((await call("/api/admin/courses/maprestore", { body: { id: GW.id, rev: REV2, baseVersion: 2, reason: "stale" } })).status === 409, "restoring against another version is refused");
ok((await call("/api/admin/courses/maprestore", { body: { id: GW.id, rev: 99999, baseVersion: 3, reason: "unknown" } })).status === 404, "an unknown revision cannot be restored");
ok((await call("/api/admin/courses/maprestore", { body: { id: GW.id, rev: revs.revisions[0].id, baseVersion: 3, reason: "same" } })).j.error === "no-changes", "the published revision cannot be 'restored' onto itself");
const r1 = (await call("/api/admin/courses/maprestore", { body: { id: GW.id, rev: REV2, baseVersion: 3, reason: "the swap was a mistake" } })).j;
v = await view();
ok(r1.ok && r1.version === 4 && v.saved.version === 4 && same(v.saved.map, MAP2) && v.assoc.status !== "mismatch", "the earlier revision is published again as version 4");
revs = (await call(`/api/admin/courses/maprevs?id=${GW.id}`)).j;
ok(revs.revisions.length === 4 && same(revs.revisions.map((r) => r.version), [4, 3, 2, 1]) && revs.revisions[0].op === "admin-restore" && revs.revisions[0].fromRev === REV2 && revs.revisions[0].reason === "the swap was a mistake", "history keeps all four revisions; the restore says which one it came from");
{ const old = (await call(`/api/admin/courses/maprevs?id=${GW.id}&rev=${revs.revisions[1].id}`)).j.map; const g = await golfer();
  ok(old && old.holes.find((h) => h.ref === 13).par !== MAP2.holes.find((h) => h.ref === 13).par || !same(old.holes.find((h) => h.ref === 13).tee, MAP2.holes.find((h) => h.ref === 13).tee), "the overridden revision is still stored and readable");
  ok(!g.guidance && Math.abs(g.holes.find((x) => x.ref === 7).greenC[0] - moved[0]) < 1e-6, "golfers receive the restored revision, with distances");
  ok((await audit()).some((x) => x.op === "admin-restore" && x.reason === "the swap was a mistake"), "the restore is audited"); }

// ---- 7. a direct save elsewhere makes an open draft stale; it is kept, never silently published
const d3 = draftOf(v.saved.map.holes); d3.find((h) => h.ref === 2).tee = [d3.find((h) => h.ref === 2).tee[0] + 0.00005, d3.find((h) => h.ref === 2).tee[1]];
await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 4, holes: d3 } });
const dir = (await call("/api/admin/courses/mapedit", { body: { id: GW.id, baseVersion: 4, reason: "another admin moved hole 1", edits: [{ ref: 1, tee: [v.saved.map.holes[0].tee[0] + 0.00004, v.saved.map.holes[0].tee[1]] }] } })).j;
v = await view();
ok(dir.ok && v.saved.version === 5 && v.draft && v.draft.stale === true && v.draft.baseVersion === 4, "after another save the draft is reported stale");
ok((await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 5, reason: "publish a stale draft" } })).status === 409 && (await view()).draft, "a stale draft cannot be published, and is not thrown away");
ok((await call(`/api/admin/courses/maprevs?id=${GW.id}`)).j.revisions[0].op === "admin-edit", "the direct save is a revision too");
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 5, holes: d3 } })).j.ok && (await view()).draft.stale === false, "the administrator can carry the draft onto the new version");
ok((await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "discard" } })).j.discarded === true && (await view()).draft === null && (await view()).saved.version === 5, "discarding a draft removes only the draft");

// ---- 8. verified maps: publishing as verified needs evidence; later changes need evidence
const d4 = draftOf(v.saved.map.holes); d4.find((h) => h.ref === 4).greenC = [d4.find((h) => h.ref === 4).greenC[0] + 0.00003, d4.find((h) => h.ref === 4).greenC[1]];
await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 5, holes: d4 } });
ok((await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 5, reason: "walked the course", verify: true } })).j.error === "evidence-required", "publishing as verified needs evidence");
const pvf = (await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 5, reason: "walked the course", evidence: "club yardage book 2026, all 18 holes", verify: true } })).j;
ok(pvf.ok && pvf.verified && (await golfer()).trusted === true, "published as verified, golfers get it flagged verified");
v = await view(); const d5 = draftOf(v.saved.map.holes); d5.find((h) => h.ref === 5).greenC = [d5.find((h) => h.ref === 5).greenC[0] + 0.00003, d5.find((h) => h.ref === 5).greenC[1]];
await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "save", baseVersion: 6, holes: d5 } });
ok((await call("/api/admin/courses/mappublish", { body: { id: GW.id, baseVersion: 6, reason: "small move" } })).j.error === "evidence-required", "a draft over a verified map cannot be published without evidence");
ok((await call("/api/admin/courses/maprestore", { body: { id: GW.id, rev: REV2, baseVersion: 6, reason: "back to v2" } })).j.error === "evidence-required", "nor can a verified map be replaced by a restore without evidence");
await call("/api/admin/courses/mapdraft", { body: { id: GW.id, op: "discard" } });

// ---- 9. a course OpenStreetMap has nothing for: scorecard + an empty map, hand-drawn through the same workflow
mode = "empty";
const HAND = await up({ name: "Hand Drawn Nine", where: "Nowhere, MI", holes: Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par: 3, si: i + 1, yards: 150 })), source: "provider", coordSrc: "provider", lat: 46.9, lng: -87.9 });
let hv = await view(HAND.id);
ok(hv.ok && hv.location && hv.saved === null && hv.draft === null && hv.card.length === 9 && hv.course.lat === 46.9, "a course with no map opens with its scorecard and its catalog coordinate");
ok((await call(`/api/admin/courses/osmcourses?id=${HAND.id}`)).status !== 200, "OpenStreetMap has nothing there");
const tee1 = [46.9, -87.9], gr1 = [46.90125, -87.9]; // about 152 yards
const hd = [{ ref: 1, o: null, tee: tee1, greenC: gr1, line: [tee1, gr1], marks: [{ kind: "bunker", pts: [[46.9012, -87.8998]] }], teePts: { Back: tee1 } }];
ok((await call("/api/admin/courses/mapdraft", { body: { id: HAND.id, op: "save", baseVersion: 0, holes: hd } })).j.ok, "a first hole is drafted with no published map at all");
hv = await view(HAND.id);
ok(hv.saved === null && hv.draft && hv.draft.holes.length === 1, "there is a draft and still no published map");
{ const g = await golfer(HAND, "Hand Drawn Nine", 9, { lat: 46.9, lng: -87.9 }); ok(!g.available && !(g.holes || []).length, "golfers get no map from a draft"); }
const hpv = (await call("/api/admin/courses/mappreview", { body: { id: HAND.id } })).j;
ok(hpv.ok && hpv.golfer.available && hpv.golfer.holes.length === 1 && Math.abs(hpv.measures[0].straightYds - 152) <= 3 && hpv.assoc.holes.find((h) => h.num === 1).verdict === "fits", `the preview measures the drafted hole against the card (${hpv.measures?.[0]?.straightYds} yds, ${hpv.assoc?.holes?.find((h) => h.num === 1)?.verdict})`);
const hp = (await call("/api/admin/courses/mappublish", { body: { id: HAND.id, baseVersion: 0, reason: "hole 1 traced from imagery" } })).j;
hv = await view(HAND.id);
ok(hp.ok && hp.version === 1 && hv.saved.version === 1 && hv.saved.provenance === "admin" && hv.saved.map.holes[0].teeToGreenYds > 140 && hv.draft === null, "publishing creates the map as version 1");
{ const g = await golfer(HAND, "Hand Drawn Nine", 9, { lat: 46.9, lng: -87.9 }); const hrev = (await call(`/api/admin/courses/maprevs?id=${HAND.id}`)).j;
  // WCA — published, not verified, and one hand-drawn hole proves nothing against a nine-hole card: the app receives the
  // hole (it applies the hold itself) marked as awaiting verification, and shows no distance from it; a client that
  // does not apply holds receives no geometry. Publishing AS VERIFIED (section 8 above) is what shows distances.
  const gApp = await (await mf.dispatchFetch(`${B}/api/holemap?lat=46.9&lng=-87.9&holes=9&course=${encodeURIComponent("Hand Drawn Nine")}&cid=${HAND.id}&hv=1`)).json();
  ok(gApp.available && gApp.cid === HAND.id && gApp.holes.length === 1 && same(gApp.holes[0].greenC, gr1) && gApp.guidance === "withheld" && gApp.guidanceWhy === "unvalidated", `the published hand-drawn hole is the course's map, awaiting verification: no distances yet (${gApp.guidance}/${gApp.guidanceWhy})`);
  ok(g.available && g.cid === HAND.id && g.holes.length === 1 && g.holes[0].held === true && g.holes[0].greenC == null && g.serverHeld === "all", "a client that does not apply holds itself gets no geometry from it");
  ok(hrev.revisions.length === 1 && hrev.revisions[0].op === "admin-publish" && hrev.revisions[0].holes === 1, "and its history starts with that publish"); }
// another course's revision cannot be restored onto this map
ok((await call("/api/admin/courses/maprestore", { body: { id: HAND.id, rev: REV2, baseVersion: 1, reason: "cross-course" } })).status === 404, "a revision of another course's map cannot be restored here");

// ---- 10. a map that predates revision history keeps its first state restorable
mode = "ok";
// QA4 — par order alone no longer validates a map: Heritage's card carries the yardages measured on its own mapped holes
// (hv=1 lookup by name), so a normal lookup still validates and banks its automatic map.
const { mappedYards } = await import(join(ROOT, "worker/_qa4_yards.mjs"));
const OLD_YDS = mappedYards((await (await mf.dispatchFetch(`${B}/api/holemap?lat=${CLUB.lat}&lng=${CLUB.lng}&holes=18&course=${encodeURIComponent("Marquette Golf Club")}&hv=1`)).json()).holes);
const OLD = await up({ name: "Marquette Gc — Heritage", where: "Marquette, MI", holes: cardOf(Object.fromEntries(holeWays.filter((w) => w.geometry[0].lat >= 46.5312).map((w) => [Number(w.tags.ref), Number(w.tags.par)])), OLD_YDS), source: "provider", coordSrc: "provider", ...CLUB });
const og = await golfer(OLD, "Marquette Gc — Heritage");
let ov = await view(OLD.id);
ok(og.available && ov.saved && ov.saved.provenance !== "admin" && (await call(`/api/admin/courses/maprevs?id=${OLD.id}`)).j.revisions.length === 0, "setup: an automatically saved map with no revisions yet");
const od = draftOf(ov.saved.map.holes); od[0].greenC = [od[0].greenC[0] + 0.00003, od[0].greenC[1]];
await call("/api/admin/courses/mapdraft", { body: { id: OLD.id, op: "save", baseVersion: ov.saved.version, holes: od } });
const op1 = (await call("/api/admin/courses/mappublish", { body: { id: OLD.id, baseVersion: ov.saved.version, reason: "first admin correction" } })).j;
const orev = (await call(`/api/admin/courses/maprevs?id=${OLD.id}`)).j;
ok(op1.ok && orev.revisions.length === 2 && orev.revisions[1].op === "baseline" && orev.revisions[1].version === ov.saved.version, "the automatic map is snapshotted as a baseline before the first publish");
const or1 = (await call("/api/admin/courses/maprestore", { body: { id: OLD.id, rev: orev.revisions[1].id, baseVersion: op1.version, reason: "back to the automatic map" } })).j;
ok(or1.ok && same((await view(OLD.id)).saved.map.holes[0].greenC, ov.saved.map.holes[0].greenC), "and can be restored");

await mf.dispose();
console.log(`p12r3_workspace_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
