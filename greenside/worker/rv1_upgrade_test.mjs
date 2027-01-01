// Review batch 1 — UPGRADE from the build that is live (19749e4) to the current build, on one storage.
// The current build signs mapped tee boxes into a map's geometry signature; the live build does not. Decisions a
// PERSON made under the live build are bound to the earlier signature and must survive the upgrade when neither the
// scorecard nor the geometry changed:
//   A. an administrator's resolution of a contradicted hole on a verified map still applies (no hold returns)
//   B. a golfer's pin suggestion filed under the live build is not reported stale
//   C. and both still lapse when the geometry really changes afterwards
// The live build is built from git history. If that cannot be done the test prints SKIPPED and "0 passed" and exits 1.
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/rv1_upgrade_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, mkdtempSync, existsSync, symlinkSync, mkdirSync, rmSync } from "node:fs";
import { execSync } from "node:child_process"; import { tmpdir } from "node:os"; import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Review 1: upgrade from the live build (administrator resolutions and golfer pins keep their binding)");
const ROOT = process.cwd(), LIVE = process.env.RV1_UP_LIVE || "19749e456813bd2c063df84eafa3cd033727477b", OLD = join(ROOT, "p12up_live_bundle.mjs"), NEW = join(ROOT, process.env.RV1_BUNDLE || "worker_bundle.mjs");
const buildOld = (commit, out) => { const W = mkdtempSync(join(tmpdir(), "rv1-up-")); rmSync(out, { force: true });
  try { try { execSync(`git cat-file -e ${commit}^{commit}`, { stdio: "ignore" }); } catch { try { execSync(`git fetch --quiet --depth=1 origin ${commit}`, { stdio: "ignore", timeout: 90000 }); } catch { /* reported as skipped below */ } }
    execSync(`git cat-file -e ${commit}^{commit}`, { stdio: "ignore" });
    mkdirSync(join(W, "src")); execSync(`git archive ${commit} worker src | tar -x -C "${join(W, "src")}"`, { cwd: ROOT, stdio: "ignore", shell: "/bin/bash" });
    symlinkSync(join(ROOT, "node_modules"), join(W, "src", "node_modules"));
    execSync(`npx esbuild "${join(W, "src", "worker", "index.ts")}" --bundle --format=esm --outfile="${out}" --log-level=error`, { cwd: ROOT, stdio: "inherit" });
  } catch { /* reported below */ }
  return existsSync(out); };
if (!buildOld(LIVE, OLD)) { console.log(`  SKIPPED: the live build (${LIVE}) could not be built here, so nothing was exercised`); console.log("0 passed, 0 failed"); process.exit(1); }

const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const slug = "legend_bristlecone", lat = 43.1141, lng = -88.3225;
const card = J(`worker/fixtures/corpus_p12/p12_${slug}_card.json`), osm = J(`worker/fixtures/osm/${slug}.json`);
const tees = card.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: card.rows[t.parRow][i], si: card.rows[t.siRow][i], yards: y })) }));
const holes = tees.find((t) => t.name === "Blue").holes;
const DO = (c) => ({ className: c, useSQLite: true }); const PERSIST = join(mkdtempSync(join(tmpdir(), "rv1-upst-")), "state");
let mf = null, ip = 1, up = true;
const start = async (script) => { if (mf) await mf.dispose(); mf = new Miniflare({ modules: true, scriptPath: script, compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
  outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) return up ? new Response(JSON.stringify({ elements: osm.elements }), { headers: { "content-type": "application/json" } }) : new Response("down", { status: 504 }); return new Response("no", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; };
const call = async (p, { body, admin, acct } = {}) => { const r = await mf.dispatchFetch("http://127.0.0.1:8787" + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...(admin ? { "x-admin-key": "K" } : {}), ...(acct ? { "x-account-id": acct.id, "x-account-secret": acct.secret } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const cat = async (path, body) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const r = await ns.get(ns.idFromName("global")).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {}); const t = await r.text(); try { return JSON.parse(t); } catch { return { _status: r.status, t }; } };
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
const saved = (C) => cat(`getmap?key=${encodeURIComponent("cid:" + C.id)}`);
const hm = async (C) => (await call(`/api/holemap?lat=${C.lat}&lng=${C.lng}&holes=18&course=${encodeURIComponent(C.name)}&cid=${C.id}&hv=1`)).j;
const arr = (v) => JSON.stringify(v || []);

// ---- under the LIVE build ----
await start(OLD);
const c0 = await cat("upsert", { name: "Upgrade Verified Club", where: "Hartland, WI", holes, tees, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat, lng: lng + 0.0015 });
const A = { id: c0.id, name: "Upgrade Verified Club", lat, lng: lng + 0.0015 };
await hm(A); await until(async () => (await saved(A)).found);
let mv = (await call(`/api/admin/courses/mapview?id=${A.id}`, { admin: true })).j;
const vr = await call("/api/admin/courses/mapedit", { admin: true, body: { id: A.id, baseVersion: mv.saved.version, verify: true, reason: "checked hole by hole", evidence: "aerial imagery 2026 + club yardage book (test)" } });
const K = 3, alt = (hs) => hs.map((h) => (h.num === K ? { ...h, par: 3, yards: 140 } : h));
const raw = await cat(`getraw?id=${A.id}`);
const cr = await call("/api/admin/courses/correct", { admin: true, body: { id: A.id, baseVersion: raw.version, reason: "hole 3 re-rated", evidence: "official scorecard (test)", replace: { holes: alt(holes), tees: tees.map((t) => ({ ...t, holes: alt(t.holes) })), defaultTee: "Blue" } } });
mv = (await call(`/api/admin/courses/mapview?id=${A.id}`, { admin: true })).j;
const rs = await call("/api/admin/courses/mapresolve", { admin: true, body: { id: A.id, holes: [K], reason: "hole 3 plays from the forward par-3 tee this season; map checked", evidence: "superintendent email 2026-12-20 (test)", cardRev: mv.integrity.cardRev, geoSig: mv.integrity.geoSig } });
const a0 = await hm(A), s0 = await saved(A);
const boxed = s0.map.holes.filter((h) => (h.tees || []).length).length;
ok(vr.j.ok && cr.j.ok && rs.j.ok && arr(a0.resolvedHoles) === "[3]" && arr(a0.holdHoles) === "[]", `(setup, live build) hole 3 is contradicted by the corrected card and resolved by the administrator: golfers get it (resolved ${arr(a0.resolvedHoles)}, held ${arr(a0.holdHoles)})`);
ok(boxed === 18, `(setup) the map carries tee boxes, which the live build does not sign (${boxed} of 18 holes)`);
// a golfer's pin on hole 7 of the verified map: filed as a suggestion
const acc = (await call("/api/account/create", { body: { name: "Golfer" } })).j; const GOLF = { id: acc.accountId, secret: acc.secret };
const h7 = s0.map.holes.find((h) => h.ref === 7), pin = [h7.greenC[0] + 0.00018, h7.greenC[1]];
const sp = await call("/api/savehole", { acct: GOLF, body: { lat: A.lat, lng: A.lng, holeNum: 7, par: h7.par ?? 4, courseName: A.name, mapCourse: A.name, holes: 18, courseId: A.id, green: { lat: pin[0], lng: pin[1], src: "tap" } } });
const q0 = (await call(`/api/admin/courses/suggestions?cid=${A.id}`, { admin: true })).j.suggestions || [];
ok(sp.j.ok && sp.j.pending === true && q0.length === 1 && q0[0].stale === false, `(setup, live build) a golfer's pin on hole 7 waits as a suggestion, not stale (${q0.length}, stale ${q0[0]?.stale})`);

// ---- the CURRENT build on the same storage; the provider is down, so nothing can be derived again ----
await start(NEW); up = false;
const s1 = await saved(A), a1 = await hm(A);
ok(JSON.stringify(s1.map) === JSON.stringify(s0.map) && s1.version === s0.version && s1.verified === s0.verified, "A: the stored map, its version and its verified flag are untouched by the upgrade");
ok(s1.integrity.geoSig !== s0.integrity.geoSig, `A: the current build signs the same geometry differently (${s0.integrity.geoSig} -> ${s1.integrity.geoSig})`);
ok(arr(s1.integrity.resolved) === "[3]" && arr(s1.integrity.hold) === "[]", `A: the administrator's resolution still applies (resolved ${arr(s1.integrity.resolved)}, held ${arr(s1.integrity.hold)})`);
ok(arr(a1.resolvedHoles) === "[3]" && arr(a1.holdHoles) === "[]" && a1.holes.some((h) => h.ref === 3 && h.greenC), `A: the golfer still gets hole 3 (resolved ${arr(a1.resolvedHoles)}, held ${arr(a1.holdHoles)})`);
const mvh = (await call(`/api/admin/courses/mapview?id=${A.id}`, { admin: true })).j;
ok(!(mvh.issues || []).some((i) => i.code === "verified-conflict" && i.severity === "block"), `A: the administrator is not asked to resolve it again (${JSON.stringify((mvh.issues || []).map((i) => `${i.code}:${i.hole ?? ""}:${i.severity}`))})`);
const q1 = (await call(`/api/admin/courses/suggestions?cid=${A.id}`, { admin: true })).j.suggestions || [];
ok(q1.length === 1 && q1[0].hole === 7 && q1[0].stale === false && arr(q1[0].staleWhy) === "[]" && q1[0].mapChanged === false, `B: the golfer's pin is still waiting and is not stale (${arr(q1[0]?.staleWhy)}, mapChanged ${q1[0]?.mapChanged})`);

// ---- C. a real change of geometry still ends both ----
const h3 = s1.map.holes.find((h) => h.ref === 3);
const ed = await call("/api/admin/courses/mapedit", { admin: true, body: { id: A.id, baseVersion: s1.version, reason: "green re-surveyed", evidence: "aerial imagery 2026 (test)", verify: true, edits: [{ ref: 3, greenC: [h3.greenC[0] + 0.0001, h3.greenC[1]] }, { ref: 7, greenC: [h7.greenC[0] + 0.0001, h7.greenC[1]] }] } });
const s2 = await saved(A);
ok(ed.j.ok === true && s2.version === s1.version + 1 && s2.verified === true, `C: (setup) the administrator moves the greens of holes 3 and 7 (${ed.status} ${ed.j.error || ""})`);
ok(arr(s2.integrity.resolved) === "[]" && arr(s2.integrity.hold) === "[3]", `C: the resolution lapses with the geometry it was made for (resolved ${arr(s2.integrity.resolved)}, held ${arr(s2.integrity.hold)})`);
const q2 = (await call(`/api/admin/courses/suggestions?cid=${A.id}`, { admin: true })).j.suggestions || [];
ok(q2.length === 1 && q2[0].stale === true && arr(q2[0].staleWhy) === '["geometry"]', `C: the pin is stale once its hole's geometry changed (${arr(q2[0]?.staleWhy)})`);

await mf.dispose();
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
