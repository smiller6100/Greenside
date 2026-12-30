// P12R3 (review) — UPGRADE paths, proven with the real earlier builds writing the data (built from git history, as the
// rollback test does) and the CURRENT build then running on the same storage.
//   A. Package 11 (20f054f) banks another course's holes under a course's id (its known defect) and merges a golfer's
//      pin into that shared row. Under the current build the stored map fails the authoritative scorecard; a build that
//      fits it REPLACES the stored unverified map (it used to be refused as "lower confidence" for ever, so every
//      golfer re-derived the course and got nothing in an outage). The replaced map stays in the revision history, the
//      replacement is audited, the version carries on, and a verified map is never replaced this way.
//   B. The round-2 build (19e3fc2) files a golfer pin suggestion with no record of what it was made against. Under the
//      current build it is listed as needing a fresh look ("unbound"), a plain accept is refused with a readable
//      reason, and accepting it after re-review against the CURRENT scorecard and geometry works.
// When an earlier build cannot be made here (its commit is not in the checkout, or it does not compile) the part that
// needs it reports SKIPPED with the actual cause and asserts nothing, and the WHOLE test then reports "0 passed" and
// exits non-zero: a run with a part skipped is never reported as a pass (the runner rejects "0 passed").
// (P12R3_UP_P11 / P12R3_UP_R2 name another commit for either part: only to prove that rule.)
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/p12r3_upgrade_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync, mkdtempSync, existsSync, symlinkSync, mkdirSync, rmSync } from "node:fs";
import { execSync } from "node:child_process"; import { tmpdir } from "node:os"; import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P12R3 upgrade paths (earlier builds write, the current build reads; one storage)");
const ROOT = process.cwd(); const P11 = process.env.P12R3_UP_P11 || "20f054fc57e8d85390ace44630bca101a77d170b", R2 = process.env.P12R3_UP_R2 || "19e3fc2f5543d796dd6215237df166bd59276092";
const SKIPPED = []; const has = (commit) => { try { execSync(`git cat-file -e ${commit}^{commit}`, { stdio: "ignore" }); return true; } catch { return false; } };
const skip = (part, what, commit) => { const why = has(commit) ? "is in this checkout, so the build itself failed" : "is not in this checkout"; SKIPPED.push(part); console.log(`  SKIPPED: the ${what} worker could not be built here (commit ${commit.slice(0, 7)} ${why}), so part ${part} was not exercised`); };
const buildOld = (commit, out) => { const W = mkdtempSync(join(tmpdir(), "p12r3-up-")); rmSync(out, { force: true });
  try { try { execSync(`git cat-file -e ${commit}^{commit}`, { stdio: "ignore" }); } catch { try { execSync(`git fetch --quiet --depth=1 origin ${commit}`, { stdio: "ignore", timeout: 90000 }); } catch { /* skipped below */ } }
    execSync(`git cat-file -e ${commit}^{commit}`, { stdio: "ignore" });
    mkdirSync(join(W, "src")); execSync(`git archive ${commit} worker src | tar -x -C "${join(W, "src")}"`, { cwd: ROOT, stdio: "ignore", shell: "/bin/bash" });
    symlinkSync(join(ROOT, "node_modules"), join(W, "src", "node_modules"));
    execSync(`npx esbuild "${join(W, "src", "worker", "index.ts")}" --bundle --format=esm --outfile="${out}" --log-level=error`, { cwd: ROOT, stdio: "inherit" });
  } catch { /* reported by the caller */ }
  return existsSync(out); };
const NEW = join(ROOT, "worker_bundle.mjs");
const OSM = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/osm/marquette_gc.json"), "utf8"));
const south = OSM.elements.filter((e) => e.tags.golf === "hole").filter((w) => w.geometry[0].lat < 46.5312);
const pars = {}; for (const w of south) pars[Number(w.tags.ref)] = Number(w.tags.par);
const GW_CARD = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: pars[i + 1], si: i + 1, ...(i + 1 === 7 ? { yards: 347 } : i + 1 === 13 ? { yards: 514 } : {}) }));
const CLUB = { lat: 46.5336581, lng: -87.4238937 }, NAME = "Marquette Gc — Greywalls";
const DO = (c) => ({ className: c, useSQLite: true });
const world = () => { const st = { up: true, calls: 0, mf: null, ip: 20 }; const PERSIST = join(mkdtempSync(join(tmpdir(), "p12r3-upst-")), "state");
  const mk = (script) => new Miniflare({ modules: true, scriptPath: script, compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
    outboundService: async (req) => { const u = new URL(req.url); if (/overpass/.test(u.hostname)) { st.calls++; if (!st.up) return new Response("down", { status: 504 }); const body = decodeURIComponent(await req.text().catch(() => "")) + u.search; return new Response(JSON.stringify({ elements: /46\.5\d/.test(body) ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); } return new Response("no network in test", { status: 599 }); },
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
  const start = async (script) => { if (st.mf) await st.mf.dispose(); st.mf = mk(script); await st.mf.ready; };
  const call = async (p, { body, admin, method, acct } = {}) => { const r = await st.mf.dispatchFetch("http://127.0.0.1:8787" + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${st.ip++ % 250}`, ...(admin ? { "x-admin-key": "K" } : {}), ...(acct ? { "x-account-id": acct.id, "x-account-secret": acct.secret } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
  const cat = async (path, body) => { const ns = await st.mf.getDurableObjectNamespace("COURSE_CATALOG"); const r = await ns.get(ns.idFromName("global")).fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {}); const t = await r.text(); try { return JSON.parse(t); } catch { return { _status: r.status }; } };
  return { st, start, call, cat, saved: (key) => cat(`getmap?key=${encodeURIComponent(key)}`) }; };
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 60)); } };
const golferBody = (id) => ({ ...CLUB, holes: 18, course: NAME, courseId: id, card: GW_CARD, hv: 1 });

// ------------------------------------------------------------------ A. Package 11 data
console.log("A. a Package 11 banked map that fails the scorecard, with a Package 11 golfer pin merged into it");
{ const OLD = join(ROOT, "p12up_p11_bundle.mjs");
  if (!buildOld(P11, OLD)) skip("A", "Package 11", P11);
  else { const W = world(); await W.start(OLD);
    const A = (await W.call("/api/account/create", { body: { name: "Golfer" } })).j; const GOLF = { id: A.accountId, secret: A.secret };
    const GW = await W.cat("upsert", { name: NAME, where: "Marquette, MI", holes: GW_CARD, source: "provider", coordSrc: "provider", ...CLUB });
    await W.call("/api/holemap", { body: golferBody(GW.id) });
    const b0 = await until(async () => { const s = await W.saved(`cid:${GW.id}`); return s.found ? s : null; });
    const h3 = b0?.map?.holes?.find((h) => h.ref === 3);
    const sp = h3 ? await W.call("/api/savehole", { acct: GOLF, body: { ...CLUB, holeNum: 3, par: h3.par ?? 4, courseName: NAME, mapCourse: NAME, holes: 18, courseId: GW.id, green: { lat: h3.greenC[0] + 0.00005, lng: h3.greenC[1], src: "tap" } } }) : { j: {} };
    // a verified map on a second course (must never be replaced by an automatic build)
    const KC = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 380 }));
    const KEEP = await W.cat("upsert", { name: "Upgrade Keep Golf Club", where: "Keep, WI", lat: 44.1, lng: -88.5, holes: KC, tees: [{ name: "White", holes: KC }], source: "admin" });
    const vh = Array.from({ length: 18 }, (_, i) => { const la = 44.1 + i * 0.006; return { ref: i + 1, par: 4, tee: [la, -88.5], greenC: [la + (380 * 0.9144) / 111320, -88.5], line: [[la, -88.5], [la + (380 * 0.9144) / 111320, -88.5]] }; });
    await W.cat("savemap", { coordkey: `cid:${KEEP.id}`, name: "admin", map: { available: true, holes: vh, counts: { found: 18, greens: 18, bunkers: 0, water: 0 } }, force: true, provenance: "admin", verified: true });
    const old = await W.saved(`cid:${GW.id}`);
    ok(b0 && sp.j.ok && old.found && old.verified !== true && old.provenance === "crowd", `(setup, Package 11) a map is banked under the course id and a golfer's pin was merged into that shared row (provenance ${old.provenance}, version ${old.version})`);

    await W.start(NEW);
    const pre = await W.saved(`cid:${GW.id}`);
    ok(pre.found && pre.integrity && pre.integrity.validated === false && pre.integrity.hold.length > 0, `current build: that stored map does not fit the authoritative scorecard (${pre.integrity?.status}, ${pre.integrity?.hold?.length} holes contradicted)`);
    W.st.calls = 0; const g1 = (await W.call("/api/holemap", { body: golferBody(GW.id) })).j;
    ok(g1.available && g1.guidance !== "withheld" && g1.validation && g1.validation.status === "ok" && W.st.calls > 0, `the golfer is served a build that fits the scorecard (${g1.validation?.status})`);
    const post = await until(async () => { const s = await W.saved(`cid:${GW.id}`); return s.integrity && s.integrity.validated === true ? s : null; });
    ok(post && g1.validation.banked === true && post.version === old.version + 1 && post.verified !== true, `and that build REPLACES the stored map that did not (banked ${g1.validation?.banked}, version ${old.version} -> ${post && post.version})`);
    const revs = (await W.call(`/api/admin/courses/maprevs?id=${GW.id}`, { admin: true })).j.revisions || [];
    const baseRev = revs.find((r) => r.op === "baseline" && r.version === old.version), repRev = revs.find((r) => r.op === "replace-unvalidated");
    const baseMap = baseRev ? (await W.call(`/api/admin/courses/maprevs?id=${GW.id}&rev=${baseRev.id}`, { admin: true })).j.map : null;
    ok(baseRev && repRev && repRev.version === old.version + 1 && baseMap && JSON.stringify(baseMap.holes.find((h) => h.ref === 3).greenC) === JSON.stringify(old.map.holes.find((h) => h.ref === 3).greenC), "the replaced map (with the golfer's pin) is kept in the revision history, restorable");
    const act = ((await W.cat(`adminactivity?key=${encodeURIComponent("cid:" + GW.id)}`)).activity || []).find((a) => a.op === "replace-unvalidated");
    ok(act && /did not fit the authoritative scorecard/.test(act.reason || ""), "and the replacement is in the audit trail with its reason");
    // the point of it: the next golfer costs no provider request, and an outage no longer takes the course's map away
    W.st.calls = 0; const g2 = (await W.call("/api/holemap", { body: golferBody(GW.id) })).j;
    ok(g2.available && g2.validation?.status === "ok" && W.st.calls === 0, `the next golfer is served the banked map with no provider request (${W.st.calls})`);
    await W.start(NEW); W.st.up = false; W.st.calls = 0; const g3 = (await W.call("/api/holemap", { body: golferBody(GW.id) })).j;
    ok(g3.available && g3.guidance !== "withheld" && g3.holes.length === 18 && !g3.holdHoles, `with the provider down and a cold cache the golfer still has the validated map (guidance ${g3.guidance || "given"})`);
    W.st.up = true;
    const mc = (await W.call(`/api/admin/courses/mapcenter?id=${GW.id}`, { admin: true })).j;
    ok((mc.courses || []).every((c) => c.cid !== GW.id), "the Mapping Center lists nothing for the course, and now that is true of the stored record");
    // a verified map is not replaced by any automatic build
    const k0 = await W.saved(`cid:${KEEP.id}`); const tryV = await W.cat("savemap", { coordkey: `cid:${KEEP.id}`, name: "osm", map: { available: true, holes: vh.map((h) => ({ ...h, tee: [h.tee[0] + 0.00001, h.tee[1]] })) }, by: "system", expect: k0.version });
    const k1 = await W.saved(`cid:${KEEP.id}`);
    ok(k0.verified === true && tryV.ok === false && tryV.skipped === "lower-confidence" && k1.version === k0.version && k1.verified === true, `(control) an automatic build never replaces a verified map (${tryV.skipped})`);
    // nor an unverified person-touched map that DOES fit the scorecard
    const acc = await W.call("/api/savehole", { admin: true, body: { ...CLUB, holeNum: 4, par: GW_CARD[3].par, courseId: GW.id, holes: 18, mapCourse: NAME, green: { lat: post.map.holes.find((h) => h.ref === 4).greenC[0] + 0.00002, lng: post.map.holes.find((h) => h.ref === 4).greenC[1], src: "tap" }, reason: "green centre from imagery" } });
    const withPin = await W.saved(`cid:${GW.id}`); const tryU = await W.cat("savemap", { coordkey: `cid:${GW.id}`, name: "osm", map: { available: true, holes: g2.holes, osmName: g2.osmName, idev: g2.idev /* QA4: an automatic build as the worker sends it, with its identity evidence (this card prints two yardages) */ }, by: "system", expect: withPin.version });
    ok(acc.j.ok && withPin.version === post.version + 1 && withPin.integrity.validated === true && tryU.ok === false && tryU.skipped === "lower-confidence" && (await W.saved(`cid:${GW.id}`)).version === withPin.version, `(control) an unverified map a person changed that still fits the scorecard is not replaced by an automatic build (${tryU.skipped})`);
    await W.st.mf.dispose(); } }

// ------------------------------------------------------------------ B. round-2 suggestions
console.log("B. a golfer pin suggestion filed by the round-2 build");
{ const OLD = join(ROOT, "p12up_r2_bundle.mjs");
  if (!buildOld(R2, OLD)) skip("B", "round-2", R2);
  else { const W = world(); await W.start(OLD);
    const A = (await W.call("/api/account/create", { body: { name: "Golfer" } })).j; const GOLF = { id: A.accountId, secret: A.secret };
    const GW = await W.cat("upsert", { name: NAME, where: "Marquette, MI", holes: GW_CARD, source: "provider", coordSrc: "provider", ...CLUB });
    await W.call("/api/holemap", { body: golferBody(GW.id) });
    const b0 = await until(async () => { const s = await W.saved(`cid:${GW.id}`); return s.found ? s : null; });
    const h3 = b0?.map?.holes?.find((h) => h.ref === 3);
    const pin = [h3.greenC[0] + 0.00018, h3.greenC[1]]; // 20 m from the mapped green centre (a nearer pin would only corroborate it)
    const sp = await W.call("/api/savehole", { acct: GOLF, body: { ...CLUB, holeNum: 3, par: h3.par ?? 4, courseName: NAME, mapCourse: NAME, holes: 18, courseId: GW.id, green: { lat: pin[0], lng: pin[1], src: "tap" } } });
    const q0 = (await W.call("/api/admin/courses/suggestions", { admin: true })).j.suggestions || [];
    ok(b0 && sp.j.ok && sp.j.pending === true && q0.length === 1, `(setup, round 2) the pin is filed as a suggestion (${q0.length} waiting)`);

    await W.start(NEW);
    const q = (await W.call(`/api/admin/courses/suggestions?cid=${GW.id}`, { admin: true })).j.suggestions || []; const s = q[0];
    ok(q.length === 1 && s.hole === 3 && s.stale === true && JSON.stringify(s.staleWhy) === '["unbound"]' && s.bound.cardRev == null && s.bound.geoSig == null && s.now.cardRev && s.now.geoSig, `after the upgrade the pin is still waiting, marked as needing a fresh look: it records nothing it was made against (${JSON.stringify(s?.staleWhy)})`);
    const mcT = (await W.call(`/api/admin/courses/mapcenter?id=${GW.id}`, { admin: true })).j;
    const plain = await W.call("/api/admin/courses/suggestion", { admin: true, body: { id: s.id, action: "accept", reason: "looks right" } });
    const still = await W.saved(`cid:${GW.id}`);
    ok(plain.status === 409 && plain.j.error === "stale-suggestion" && JSON.stringify(plain.j.staleWhy) === '["unbound"]' && JSON.stringify(still.map.holes.find((h) => h.ref === 3).greenC) === JSON.stringify(h3.greenC), "a plain accept is refused and the map is unchanged");
    const ref = ((await W.cat(`adminactivity?key=${encodeURIComponent("cid:" + GW.id)}`)).activity || []).find((a) => a.op === "suggestion-accept.refused");
    ok(ref && /filed by an earlier version that did not record what it was made against/.test(ref.reason || "") && !/the unbound changed/.test(ref.reason || ""), `the refusal is recorded in words an administrator can read (${ref && ref.reason})`);
    const wrong = await W.call("/api/admin/courses/suggestion", { admin: true, body: { id: s.id, action: "accept", reason: "looks right", acceptStale: true, cardRev: "c18-zzzz", geoSig: s.now.geoSig } });
    ok(wrong.status === 409, "re-review must name the CURRENT scorecard revision and geometry");
    const good = await W.call("/api/admin/courses/suggestion", { admin: true, body: { id: s.id, action: "accept", reason: "checked against today's map and card", acceptStale: true, cardRev: s.now.cardRev, geoSig: s.now.geoSig } });
    const after = await W.saved(`cid:${GW.id}`); const g3 = after.map.holes.find((h) => h.ref === 3).greenC;
    ok(good.j.ok && Math.abs(g3[0] - pin[0]) < 1e-6 && after.version === still.version + 1 && ((await W.call(`/api/admin/courses/suggestions?cid=${GW.id}`, { admin: true })).j.suggestions || []).length === 0, "accepted after re-review against the current state: the pin is applied and leaves the queue");
    const rv = ((await W.call(`/api/admin/courses/maprevs?id=${GW.id}`, { admin: true })).j.revisions || []).find((r) => r.op === "suggestion-accept");
    ok(rv && /filed by an earlier version/.test(rv.evidence || ""), `the revision says it was re-reviewed and why (${rv && rv.evidence})`);
    ok((mcT.courses || []).some((c) => c.cid === GW.id && JSON.stringify(c).includes("pin-suggestion")), "and it is a Mapping Center task for the course, like a pin filed today");
    await W.st.mf.dispose(); } }

if (SKIPPED.length) { console.log(`  INCOMPLETE: part ${SKIPPED.join(" and ")} did not run (${PASS} checks of the other part passed, ${FAIL} failed). Not a pass.`); console.log(`P12R3 upgrade paths: 0 passed, ${FAIL} failed (incomplete: part ${SKIPPED.join(", ")} skipped)`); process.exit(1); }
console.log(`P12R3 upgrade paths: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
