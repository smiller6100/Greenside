// P12R3 integration — the places where the round-3 workstreams meet (REAL worker in miniflare, REAL Legend at
// Bristlecone OpenStreetMap fixture and its official scorecard).
//   1. Admin gate x map routes: mapresolve / mapdraft / mappreview / mappublish / maprestore / maprevs are refused
//      without a platform-admin credential (401) and for a signed-in account without the role (403); the audit row,
//      the draft and the revision record the AUTHENTICATED actor, never a "by" the client sends.
//   2. Workspace x shared-map rules: a published map gets a current validation stamp for exactly the published
//      geometry; a hole the authoritative scorecard contradicts stays held for golfers after Publish (unverified AND
//      verified); the preview says the same thing the golfer endpoint then answers; a conflict resolution is bound to
//      scorecard revision + geometry (publishing other geometry lapses it); each revision records cardRev / geoSig.
//   3. Sandbox x admin map save: the Course Mapper export route refuses the test course by name / ground and by id.
//   4. Universal engine x shared-map identity: a layout named in a request with no catalog identity only steers that
//      one answer; it is never banked and never carries a course id.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//   npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
//   node worker/p12r3_integration_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { geoSigOf, cardRevOf } from "../assoc_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 integration (admin gate x shared map x workspace x sandbox x universal engine)");

const card = J("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), OSM = J("worker/fixtures/osm/legend_bristlecone.json"), KEN = J("worker/fixtures/osm/kennemer_nl.json");
const TEES = card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const AT = { lat: 43.1141, lng: -88.3225 }, KAT = { lat: 52.3737, lng: 4.5575 }, SBX = { name: "GS2 Test Golf Club", lat: 43.2204, lng: -89.7012 };
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const DO = (c) => ({ className: c, useSQLite: true });
const PERSIST = mkdtempSync(join(tmpdir(), "p12r3int-"));
const mk = (extra = {}) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...extra }, durableObjectsPersist: PERSIST,
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) {
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? OSM.elements : near(la, ln, KAT) ? KEN.elements : [] }), { headers: { "content-type": "application/json" } });
    }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const B = "http://x"; let ip = 20;
// cred: { key } (shared key) | { session } (admin session token) | { acct } (plain account headers) | none
const call = async (p, { body, method, key, session, acct } = {}) => {
  const h = { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}` };
  if (key) h["x-admin-key"] = key; if (session) h["x-admin-session"] = session; if (acct) { h["x-account-id"] = acct.id; h["x-account-secret"] = acct.secret; }
  const r = await mf.dispatchFetch(B + p, { method: method || (body ? "POST" : "GET"), headers: h, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j };
};
const cat = async (path, body) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return (await ns.get(ns.idFromName("global")).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json(); };
const signup = async (username, name) => { const d = (await call("/api/account/signup", { body: { username, password: "secret123", name } })).j; return { id: d.accountId, secret: d.secret }; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- setup: accounts, an owner session, one official course
const OWN = await signup("intowner", "Ida Owner"), GOLF = await signup("intgolfer", "Gus Golfer");
await mf.dispose(); mf = mk({ ADMIN_ACCOUNTS: "on", PLATFORM_OWNERS: OWN.id }); await mf.ready;
const sess = (await call("/api/admin/session", { method: "POST", acct: OWN })).j;
const S = { session: sess.token }, ACTOR = `acct:${OWN.id}`;
ok(OWN.id && GOLF.id && sess.ok && typeof sess.token === "string" && sess.role === "owner", `setup: a platform owner signed in with their account (${sess.role})`);
const C = await cat("upsert", { name: "Integration Links", where: "Hartland, WI", lat: AT.lat, lng: AT.lng, holes: HOLES, tees: TEES, source: "provider", coordSrc: "provider" });
const KEY = `cid:${C.id}`;
const golfer = async () => (await call(`/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&cid=${C.id}&course=${encodeURIComponent("Integration Links")}&hv=1`)).j; // as the current app asks (it enforces holds itself)
const view = async () => (await call(`/api/admin/courses/mapview?id=${C.id}`, S)).j;
const saved = () => cat(`getmap?key=${encodeURIComponent(KEY)}`);
const audit = async () => (await cat(`adminactivity?key=${encodeURIComponent(KEY)}`)).activity || [];
const revs = async () => (await call(`/api/admin/courses/maprevs?id=${C.id}`, S)).j;
const draftOf = (holes) => holes.map((h) => ({ ref: h.ref, o: h.ref, par: h.par ?? null, tee: h.tee || null, greenC: h.greenC || null, line: h.line || [], green: h.green && h.green.length >= 3 ? h.green : null, tees: h.tees || [], fairways: h.fairways || [],
  hazards: (h.hazards || []).map((z) => ({ kind: z.kind, poly: z.poly })), marks: h.marks || [], teePts: Object.fromEntries(Object.entries(h.teeSets || {}).map(([k, v]) => [k, v.c])) }));

const g0 = await golfer(); let v = await view();
ok(g0.available && g0.geoState === "plausible" && !g0.holdHoles && g0.validation && g0.validation.banked === true && v.saved && v.saved.version === 1 && v.integrity.stamp === "current" && v.integrity.validated === true && v.draft === null,
  `setup: the official card validates the OpenStreetMap build; it is banked as version 1 with a current stamp (${g0.geoState}, stamp ${v.integrity?.stamp})`);

// ---------------------------------------------------------------- 1. the one admin gate covers every new map route
const ROUTES = [
  ["mapresolve", "/api/admin/courses/mapresolve", { id: C.id, holes: [1], reason: "gate sample", evidence: "gate sample evidence" }],
  ["mapdraft", "/api/admin/courses/mapdraft", { id: C.id, op: "get" }],
  ["mappreview", "/api/admin/courses/mappreview", { id: C.id }],
  ["mappublish", "/api/admin/courses/mappublish", { id: C.id, baseVersion: 1, reason: "gate sample" }],
  ["maprestore", "/api/admin/courses/maprestore", { id: C.id, rev: 1, baseVersion: 1, reason: "gate sample" }],
  ["maprevs", `/api/admin/courses/maprevs?id=${C.id}`, undefined],
];
for (const [name, p, body] of ROUTES) {
  const none = await call(p, { body }), golf = await call(p, { body, acct: GOLF }), forged = await call(p, { body, session: sess.token.slice(0, -3) + "abc" });
  ok(none.status === 401 && golf.status === 403 && forged.status === 401, `1: ${name} — no credential ${none.status}, a signed-in golfer ${golf.status}, a tampered session ${forged.status}`);
}
ok((await saved()).version === 1 && (await revs()).revisions.length === 0 && (await view()).draft === null, "1: none of the refused requests wrote anything (version 1, no revision, no draft)");

// ---------------------------------------------------------------- 2. draft -> preview -> publish under the shared-map rules
// Hole K is redrawn far too short for its scorecard row (a par 4/5 drawn as a 40-yard hole): the authoritative card contradicts it.
const pub1 = v.saved.map.holes; const K = HOLES.find((h) => h.par >= 4 && pub1.some((m) => m.ref === h.num && Array.isArray(m.greenC))).num;
const hk = pub1.find((h) => h.ref === K); const shortTee = [hk.greenC[0] + 0.00033, hk.greenC[1]]; // about 40 yards north of the green
const d1 = draftOf(pub1); Object.assign(d1.find((h) => h.ref === K), { tee: shortTee, line: [shortTee, hk.greenC], tees: [] });
const sv = await call("/api/admin/courses/mapdraft", { ...S, body: { id: C.id, op: "save", baseVersion: 1, holes: d1, by: "mallory" } });
v = await view();
ok(sv.j.ok && v.draft && v.draft.by === ACTOR && v.saved.version === 1, `2: the draft records the signed-in administrator, not the "by" the client sent (${v.draft?.by})`);
const pv = (await call("/api/admin/courses/mappreview", { ...S, body: { id: C.id } })).j;
ok(pv.ok && pv.golferCard === true && Array.isArray(pv.golfer.holdHoles) && pv.golfer.holdHoles.includes(K) && pv.golfer.validation && pv.golfer.validation.cardRev === v.cardRev && pv.issues.some((i) => i.code === "hole-fails-card" && i.hole === K),
  `2: the preview stamps the draft as a golfer read would: hole ${K} held, issue listed (hold ${JSON.stringify(pv.golfer?.holdHoles)}, issues ${(pv.issues || []).map((i) => i.code + (i.hole ? ":" + i.hole : "")).join(",")})`);
ok(!(await golfer()).holdHoles && same((await golfer()).holes.find((h) => h.ref === K).tee, hk.tee), "2: before Publish a golfer still gets the published map (no hold, hole unchanged)");
const p2 = await call("/api/admin/courses/mappublish", { ...S, body: { id: C.id, baseVersion: 1, reason: "redrawn from the forward tee", by: "mallory" } });
const s2 = await saved(), g2 = await golfer(), a2 = await audit(), r2 = await revs();
ok(p2.j.ok && p2.j.version === 2 && s2.version === 2 && p2.j.integrity && p2.j.integrity.stamp === "current" && p2.j.integrity.geoSig === geoSigOf(s2.map.holes) && p2.j.integrity.geoSig !== v.integrity.geoSig && p2.j.integrity.hold.includes(K) && s2.integrity.stamp === "current" && s2.integrity.validatedAgainst.geoSig === geoSigOf(s2.map.holes),
  `2: Publish renews the validation stamp for exactly the published geometry (stamp ${p2.j.integrity?.stamp}, hold ${JSON.stringify(p2.j.integrity?.hold)})`);
ok(g2.available && same(g2.holes.find((h) => h.ref === K).tee.map((x) => +x.toFixed(6)), shortTee.map((x) => +x.toFixed(6))) && same(g2.holdHoles, pv.golfer.holdHoles) && g2.geoState === pv.golfer.geoState && g2.trusted !== true && g2.guidance === pv.golfer.guidance,
  `2: publishing does not lift a hold: the golfer is answered exactly as previewed (hold ${JSON.stringify(g2.holdHoles)}, ${g2.geoState})`);
const ap = a2.find((x) => x.op === "admin-publish");
ok(ap && ap.by === ACTOR && !a2.some((x) => /mallory/.test(JSON.stringify(x.by || ""))), `2: the publish audit row carries the authenticated account (${ap?.by})`);
const rv2 = r2.revisions.find((x) => x.version === 2), rv1 = r2.revisions.find((x) => x.version === 1);
ok(rv2 && rv2.by === ACTOR && rv2.op === "admin-publish" && rv2.cardRev === cardRevOf(HOLES, TEES) && rv2.cardRev === v.cardRev && rv2.geoSig === geoSigOf(s2.map.holes) && rv1 && rv1.op === "baseline" && rv1.geoSig === v.integrity.geoSig && rv1.cardRev === null,
  `2: the revision records who published it and the scorecard revision + geometry it stands on; the baseline records its geometry (${rv2?.cardRev}, ${rv2?.geoSig}; baseline ${rv1?.geoSig})`);

// ---- verified publish: the verified-conflict rule still applies
await call("/api/admin/courses/mapdraft", { ...S, body: { id: C.id, op: "save", baseVersion: 2, holes: draftOf(s2.map.holes) } });
const noEv = await call("/api/admin/courses/mappublish", { ...S, body: { id: C.id, baseVersion: 2, reason: "walked the course", verify: true, preview: true } });
const p3 = await call("/api/admin/courses/mappublish", { ...S, body: { id: C.id, baseVersion: 2, reason: "walked the course", verify: true, evidence: "site visit 2026-12-22 with the superintendent (test)" } });
const g3 = await golfer(); v = await view();
ok(noEv.j.ok && noEv.j.preview && p3.j.ok && p3.j.verified === true && p3.j.version === 3 && g3.trusted === true && g3.geoState === "verified" && same(g3.conflict, [K]) && same(g3.holdHoles, [K]) && g3.guidance !== "withheld",
  `2: "Publish verified" does not bypass the scorecard: hole ${K} is flagged and still held on the verified map (conflict ${JSON.stringify(g3.conflict)}, hold ${JSON.stringify(g3.holdHoles)})`);
ok(v.saved.verified === true && same(v.integrity.conflict, [K]) && same(v.integrity.hold, [K]) && v.issues.some((i) => i.code === "verified-conflict" && i.hole === K && i.severity === "block") && v.integrity.geoSig === p2.j.integrity.geoSig, "2: the admin view lists the verified conflict for the same geometry");

// ---- resolution through the gate; bound to scorecard revision + geometry
const rbody = { id: C.id, holes: [K], reason: "hole plays from the forward tee this season", evidence: "superintendent email 2026-12-22 (test)", cardRev: v.integrity.cardRev, geoSig: v.integrity.geoSig, by: "mallory" };
const rs = await call("/api/admin/courses/mapresolve", { ...S, body: rbody }); const g4 = await golfer(); const a4 = await audit();
const ar = a4.find((x) => x.op === "conflict-resolve");
ok(rs.j.ok && same(g4.resolvedHoles, [K]) && !g4.holdHoles && same(g4.conflict, [K]) && ar && ar.by === ACTOR, `2: an administrator's resolution releases the hole and is audited with the account (${ar?.by}; resolved ${JSON.stringify(g4.resolvedHoles)})`);
// an unchanged draft previews the resolution as still standing; a draft that moves the hole previews it as lapsed
await call("/api/admin/courses/mapdraft", { ...S, body: { id: C.id, op: "save", baseVersion: 3, holes: draftOf((await saved()).map.holes) } });
const pvSame = (await call("/api/admin/courses/mappreview", { ...S, body: { id: C.id } })).j;
const cur = (await saved()).map.holes; const d4 = draftOf(cur); const tee2 = [hk.greenC[0] + 0.00040, hk.greenC[1] + 0.00005];
Object.assign(d4.find((h) => h.ref === K), { tee: tee2, line: [tee2, hk.greenC] });
await call("/api/admin/courses/mapdraft", { ...S, body: { id: C.id, op: "save", baseVersion: 3, holes: d4 } });
const pvMoved = (await call("/api/admin/courses/mappreview", { ...S, body: { id: C.id } })).j;
ok(same(pvSame.golfer.resolvedHoles, [K]) && !pvSame.golfer.holdHoles && same(pvMoved.golfer.holdHoles, [K]) && !pvMoved.golfer.resolvedHoles && pvMoved.issues.some((i) => i.code === "verified-conflict" && i.hole === K),
  `2: the preview carries a resolution only while the geometry is the reviewed one (unchanged: resolved ${JSON.stringify(pvSame.golfer?.resolvedHoles)}; moved: hold ${JSON.stringify(pvMoved.golfer?.holdHoles)})`);
const p4 = await call("/api/admin/courses/mappublish", { ...S, body: { id: C.id, baseVersion: 3, reason: "tee marker moved", evidence: "site visit 2026-12-23 (test)" } });
const g5 = await golfer(); const r5 = await revs();
ok(p4.j.ok && p4.j.version === 4 && p4.j.verified === true && same(p4.j.integrity.hold, [K]) && same(p4.j.integrity.resolved, []) && same(g5.holdHoles, [K]) && !g5.resolvedHoles && g5.trusted === true,
  `2: publishing other geometry lapses the resolution: hole ${K} is held again until it is reviewed for the new geometry (hold ${JSON.stringify(g5.holdHoles)})`);
// restore the reviewed revision: nothing destroyed; the restored geometry is exactly the one the resolution was recorded for
const rev3 = r5.revisions.find((x) => x.version === 3);
const p5 = await call("/api/admin/courses/maprestore", { ...S, body: { id: C.id, rev: rev3.id, baseVersion: 4, reason: "tee marker put back", evidence: "site visit 2026-12-23, afternoon (test)", by: "mallory" } });
const g6 = await golfer(); const r6 = await revs(); const rv5 = r6.revisions.find((x) => x.version === 5);
ok(p5.j.ok && p5.j.version === 5 && r6.revisions.length === r5.revisions.length + 1 && rv5.by === ACTOR && rv5.fromRev === rev3.id && rv5.geoSig === rev3.geoSig && rv5.cardRev === rev3.cardRev && p5.j.integrity.stamp === "current",
  `2: Restore publishes the earlier revision as a new, stamped revision by the authenticated account (${rv5?.by}, from revision ${rv5?.fromRev})`);
ok(same(g6.resolvedHoles, [K]) && !g6.holdHoles && same(g6.conflict, [K]) && g6.trusted === true, `2: restored to exactly the reviewed scorecard revision and geometry, the recorded resolution applies again (resolved ${JSON.stringify(g6.resolvedHoles)})`);
// the shared key (default mode) goes through the same gate and is recorded as before
{ const fp = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("K")))].slice(0, 4).map((x) => x.toString(16).padStart(2, "0")).join("");
  const kd = await call("/api/admin/courses/mapdraft", { key: "K", body: { id: C.id, op: "save", baseVersion: 5, holes: draftOf((await saved()).map.holes), by: "mallory" } });
  const kv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { key: "K" })).j;
  ok(kd.j.ok && kv.draft && kv.draft.by === `admin-key:${fp}` && (await call("/api/admin/courses/mapdraft", { key: "wrong", body: { id: C.id, op: "get" } })).status === 401, `2: with the shared key the draft is recorded under the key's fingerprint (${kv.draft?.by}); a wrong key is refused`);
  await call("/api/admin/courses/mapdraft", { key: "K", body: { id: C.id, op: "discard" } }); }

// ---------------------------------------------------------------- 3. sandbox x the admin Course Mapper save
{ const sb = await cat("sandboxcourse", { ensure: true }); const sKey = `cid:${sb.id}`; const before = await cat(`getmap?key=${encodeURIComponent(sKey)}`);
  const exp = (extra) => ({ lat: SBX.lat, lng: SBX.lng, holes: [], reason: "integration probe", ...extra });
  const byName = await call("/api/coursemap", { ...S, body: exp({ course: SBX.name }) }), byGround = await call("/api/coursemap", { ...S, body: exp({ course: "Some Other Name" }) }), byId = await call("/api/coursemap", { key: "K", body: exp({ courseId: sb.id, lat: SBX.lat + 0.01 }) });
  const control = await call("/api/coursemap", { ...S, body: { lat: AT.lat + 0.3, lng: AT.lng, course: "Nowhere Links", holes: [] } }), unauth = await call("/api/coursemap", { body: exp({ course: SBX.name }) });
  const after = await cat(`getmap?key=${encodeURIComponent(sKey)}`);
  ok(sb.id && byName.j.error === "sandbox" && byGround.j.error === "sandbox" && byId.j.error === "sandbox" && control.j.error === "no-holes-mapped" && unauth.status === 401,
    `3: the Course Mapper save refuses the test course by name, by its ground and by id (${byName.j.error}, ${byGround.j.error}, ${byId.j.error}); elsewhere the same empty export is just "no holes" (${control.j.error})`);
  ok(before.found && after.found && same(before.map, after.map) && before.version === after.version, "3: the test course's map is untouched"); }

// ---------------------------------------------------------------- 4. a request's layout with no catalog identity
{ const q = (layout) => call(`/api/holemap?lat=${KAT.lat}&lng=${KAT.lng}&holes=18&course=${encodeURIComponent("Kennemer Golf & Country Club")}${layout ? `&layout=${encodeURIComponent(layout)}` : ""}`).then((r) => r.j);
  const a = await q("n:pennink+colt"), b = await q("n:vanhengel+pennink"), bogusCid = (await call(`/api/holemap?lat=${KAT.lat}&lng=${KAT.lng}&holes=18&course=${encodeURIComponent("Kennemer Golf & Country Club")}&cid=c_doesnotexist1&layout=${encodeURIComponent("n:pennink+colt")}`)).j;
  const list = (await call("/api/admin/courses/list", S)).j; const maps = JSON.stringify(list);
  ok(a.available && a.loopBy === "layout" && a.holes.length === 18 && !a.cid && !a.layout && a.geoState === "unchecked" && !a.validation && b.available && b.holes[9].line.join() === a.holes[0].line.join(),
    `4: with no catalog identity the layout steers this one answer only (loops by ${a.loopBy}; no course id, ${a.geoState})`);
  ok(bogusCid.available && !bogusCid.cid && !bogusCid.validation && bogusCid.geoState === "unchecked" && bogusCid.holes[0].line.join() === a.holes[0].line.join(), "4: a course id the catalog does not confirm is not an identity: same private answer, no id echoed");
  const k4 = `${KAT.lat.toFixed(4)},${KAT.lng.toFixed(4)}`;
  const banked = await Promise.all([`${k4}`, `${k4}|kennemergolfcountryclub`, "cid:c_doesnotexist1", "cid:c_doesnotexist1/n:pennink+colt"].map((k) => cat(`getmap?key=${encodeURIComponent(k)}&adopt=0`)));
  ok(banked.every((x) => x.found === false) && !/Kennemer/.test(maps), "4: nothing from those requests was banked under any key, and no catalog course was created"); }

await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`P12R3 integration: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
