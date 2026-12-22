// P11-4 — server-side course gate for competition snapshots, through the REAL worker (miniflare). A UI block can be
// bypassed by an older client or a direct API call, so the worker refuses: a missing par; a missing / repeated stroke
// index when net strokes can apply; a card that is not the named tee's card; a catalog card flagged for course-data
// review (found by catalog id OR by name+town, so omitting the id is no bypass). A casual round is never gated.
// Run: node worker/p11_gate_test.mjs (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P11 competition course gate (server side)");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 40;
const api = async (p, b) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}` }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { _raw: t }; } return { status: r.status, body: j }; };
const PAR = [4, 5, 4, 4, 4, 3, 4, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4, 4], SI = [8, 6, 4, 18, 12, 14, 16, 2, 10, 17, 3, 15, 9, 1, 5, 11, 13, 7];
const card = (par = PAR, si = SI) => par.map((p, i) => ({ num: i + 1, par: p, si: si[i], yards: p === 3 ? 170 + i : p === 5 ? 520 + i : 380 + i }));
const base0 = { name: "Event", courseName: "Gate Hills", courseWhere: "Gateville, WI", lat: 43.1, lng: -88.1, players: [{ name: "A" }], formats: { net: true, gross: true } };

// 1. casual rounds are never gated (honest raw scoring), even with an incomplete card
ok((await api("/api/round", { ...base0, course: card(PAR.map((p, i) => (i === 3 ? 0 : p))) })).status === 200, "a casual round with a missing par is not refused by the server (Home asks for it)");
// 2. an API-declared outing with a missing par is refused
{ const r = await api("/api/round", { ...base0, courseName: "Gate A", outing: true, course: card(PAR.map((p, i) => (i === 3 ? 0 : p))) });
  ok(r.status === 422 && r.body.error === "course-incomplete" && r.body.issues.some((i) => i.code === "par-missing" && i.hole === 4), `outing with a missing par refused (${r.status} ${r.body.error})`); }
// 3. a repeated stroke index: refused when net can apply, allowed for a gross-only event
const dupSi = SI.map((v, i) => (i === 1 ? SI[0] : v));
{ const r = await api("/api/round", { ...base0, courseName: "Gate B", outing: true, course: card(PAR, dupSi) });
  ok(r.status === 422 && r.body.issues.some((i) => i.code === "si-duplicate"), "net outing with a repeated stroke index refused");
  const g = await api("/api/round", { ...base0, courseName: "Gate B", outing: true, handicapMode: "gross", formats: { gross: true }, course: card(PAR, dupSi) });
  ok(g.status === 200, `gross-only outing does not need a stroke index (${g.status} ${g.body.error || ""})`); }
// 4. league round type is gated like an outing
ok((await api("/api/round", { ...base0, courseName: "Gate C", roundType: "league", course: card(PAR.map((p, i) => (i === 0 ? 0 : p))) })).status === 422, "a league-typed round with a missing par is refused");
// 5. the snapshot must be the named tee's card
{ const red = { name: "Red", holes: card(PAR.map((p, i) => (i === 7 ? 5 : p)), SI) }, blue = { name: "Blue", holes: card() };
  const r = await api("/api/round", { ...base0, courseName: "Gate D", outing: true, tees: [blue, red], teeName: "Red", course: card() });
  ok(r.status === 422 && r.body.error === "tee-card-mismatch", "an outing on Red with Blue's par row is refused");
  ok((await api("/api/round", { ...base0, courseName: "Gate D", outing: true, tees: [blue, red], teeName: "Red", course: red.holes })).status === 200, "the same outing with Red's own card is accepted"); }
// 6. a catalog card flagged for review blocks events using it, by id and by name+town
const flaggedCard = card(PAR, dupSi);
ok((await api("/api/round", { ...base0, courseName: "Flagged Links", courseWhere: "Flagtown, WI", course: flaggedCard })).status === 200, "casual round banks a flawed card (catalog flags it)");
const cs = (await api("/api/courses/search?q=flagged")).body.courses || [];
const fid = cs.find((c) => c.saved)?.id;
const fg = fid ? (await api(`/api/courses/${fid}`)).body : {};
ok(fid && fg.needsReview === true, `catalog flags the card (needsReview ${fg.needsReview})`);
{ const gross = { ...base0, courseName: "Flagged Links", courseWhere: "Flagtown, WI", outing: true, handicapMode: "gross", formats: { gross: true }, course: flaggedCard };
  const r1 = await api("/api/round", { ...gross, courseId: fid });
  ok(r1.status === 422 && r1.body.error === "course-needs-review", `event on the flagged card refused by catalog id (${r1.status} ${r1.body.error})`);
  const r2 = await api("/api/round", gross);
  ok(r2.status === 422 && r2.body.error === "course-needs-review", "omitting the catalog id is not a bypass (resolved by name+town)");
  const own = { ...gross, course: card(PAR, SI) };
  { const ro = await api("/api/round", own); ok(ro.status === 422 && ro.body.error === "course-needs-review", "a DIFFERENT (edited) card for a flagged course is refused too: the flag covers the course, not one row"); }
  ok((await api("/api/round", { ...own, customCard: { reason: "Club's printed card, checked by the coordinator" } })).status === 200, "the explicit custom-card path (with a reason) is judged on the event's own complete card");
  ok((await api("/api/round", { ...gross, outing: false, handicapMode: undefined })).status === 200, "a casual round may still use the flagged card"); }
// 6b. Ryder Cup: a Cup created on the flagged card starts with no course; one with its own complete card keeps it
{ const ns = await mf.getDurableObjectNamespace("CUP_EVENT");
  const mk = async (code, holes, cn = "Flagged Links", cw = "Flagtown, WI") => { const st = ns.get(ns.idFromName(code)); await st.fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, adminToken: "t".repeat(20), name: "Cup", env: "prod", owner: null, course: { name: cn, where: cw, holes } }) }); return (await (await mf.dispatchFetch(`${base}/api/cup/${code}`)).json()); };
  const s1 = await mk("CUPFLAG1", flaggedCard), s2 = await mk("CUPFLAG2", card(PAR, SI), "Own Card Cup", "Elsewhere, WI");
  ok(s1 && !s1.defaultCourseId, `a Cup on the flagged card gets no course snapshot (${s1?.defaultCourseId})`);
  ok(s2 && !!s2.defaultCourseId, "a Cup with its own complete card (not a catalog course) keeps it");
  // A record flagged for a reason the card itself does not show (a handicap row saved as a tee): the valid-looking
  // card is still refused for events until course data is reviewed.
  ok((await api("/api/round", { ...base0, courseName: "Row Links", courseWhere: "Rowville, WI", course: card(), tees: [{ name: "White", holes: card() }, { name: "Hcp", holes: card().map((h, i) => ({ ...h, yards: SI[i] })) }], teeName: "White" })).status === 200, "casual round banks a card with a handicap row saved as a tee");
  const rid = ((await api("/api/courses/search?q=row%20links")).body.courses || []).find((c) => c.saved)?.id;
  ok(rid && (await api(`/api/courses/${rid}`)).body.needsReview === true, "catalog flags that record");
  const st3 = await mk("CUPFLAG3", card(), "Row Links", "Rowville, WI");
  ok(!st3.defaultCourseId, `a Cup on that record's card gets no course snapshot (catalog flag, not card shape) (${st3.defaultCourseId})`);
  const o3 = await api("/api/round", { ...base0, courseName: "Row Links", courseWhere: "Rowville, WI", outing: true, course: card() });
  ok(o3.status === 422 && o3.body.error === "course-needs-review", "an outing on that record's card is refused for review"); }
// 7. after an admin verifies the corrected card the event is allowed
{ const raw = await (await mf.dispatchFetch(`${base}/api/admin/courses/qa?id=${fid}`, { headers: { "x-admin-key": "K" } })).json();
  const fixed = card(PAR, SI);
  const cr = await (await mf.dispatchFetch(`${base}/api/admin/courses/correct`, { method: "POST", headers: { "x-admin-key": "K", "content-type": "application/json" },
    body: JSON.stringify({ id: fid, baseVersion: raw.version, reason: "fix SI from printed card", evidence: "printed card photo 2026", replace: { holes: fixed, tees: [{ name: "White", holes: fixed }], defaultTee: "White" }, verify: true }) })).json();
  ok(cr.ok, `admin replaces the flagged card (${cr.error || ""} ${JSON.stringify(cr.issues || "").slice(0, 80)})`);
  ok((await api("/api/round", { ...base0, courseName: "Flagged Links", courseWhere: "Flagtown, WI", outing: true, courseId: fid, course: fixed })).status === 200, "the reviewed card can be used for an event"); }
// 8. the SERVER's tee card is the authority (client-sent tees can't vouch for a doctored snapshot)
{ const ev = { ...base0, courseName: "Flagged Links", courseWhere: "Flagtown, WI", outing: true, courseId: fid };
  const fixed = card(PAR, SI), doctored = fixed.map((h, i) => (i === 2 ? { ...h, par: 5 } : h));
  const t1 = await api("/api/round", { ...ev, course: fixed, tees: [{ name: "Blue", holes: fixed }], teeName: "Blue" });
  ok(t1.status === 422 && t1.body.error === "tee-unknown", `a tee the catalog record doesn't have is refused (${t1.body.error})`);
  const t2 = await api("/api/round", { ...ev, course: doctored, tees: [{ name: "White", holes: doctored }], teeName: "White" });
  ok(t2.status === 422 && t2.body.error === "tee-card-mismatch", `a snapshot + client tee list doctored together is refused against the server's White card (${t2.body.error})`);
  const t3 = await api("/api/round", { ...ev, course: [...fixed, { num: 19, par: 4, si: 18, yards: 400 }].slice(1) });
  ok(t3.status === 422, `a hole the course doesn't have is refused (${t3.status} ${t3.body.error})`);
  const t4 = await api("/api/round", { ...ev, course: fixed.slice(0, 9).map((h) => ({ ...h })), teeName: "White", handicapMode: "gross", formats: { gross: true } });
  ok(t4.status === 200, `a nine of the real tee card is accepted (${t4.status} ${t4.body.error || ""})`); }
// 8b. open review findings stay until a VERIFIED correction with evidence (a correction alone doesn't clear them)
{ const rid = ((await api("/api/courses/search?q=row%20links")).body.courses || []).find((c) => c.saved)?.id;
  const adm = async (p, b) => (await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "x-admin-key": "K", "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined })).json();
  const q = await adm(`/api/admin/courses/qa?id=${rid}`);
  const tn = (q.tees || q.course?.tees || [])[0]?.name || "White";
  const p1 = await adm("/api/admin/courses/correct", { id: rid, baseVersion: q.version, reason: "yardage typo", holes: [{ num: 1, yards: [{ tee: tn, yards: 401 }] }] });
  ok(p1.ok && (await api(`/api/courses/${rid}`)).body.needsReview === true, `a partial correction leaves the course flagged for review (${p1.error || ""})`);
  const v0 = await adm("/api/admin/courses/correct", { id: rid, baseVersion: p1.version, reason: "reviewed", verify: true });
  ok(v0.error === "evidence-required", "verifying needs authoritative evidence");
  const v1 = await adm("/api/admin/courses/correct", { id: rid, baseVersion: p1.version, reason: "reviewed against the printed card", evidence: "club printed card photo, Dec 2026", verify: true });
  ok(v1.ok && v1.verified && (await api(`/api/courses/${rid}`)).body.needsReview === false && v1.entry?.findingsCleared?.length > 0, `a verified correction with evidence resolves the review, and the log records which findings it cleared (${v1.error || ""})`); }
await mf.dispose();

// 9. the gate module itself: catalog outage / nonsense fails CLOSED; a draft may have no course but activation needs one
{ const { execSync } = await import("node:child_process");
  execSync(`npx esbuild worker/compGate.ts --bundle --format=esm --outfile=compgate_bundle.mjs --log-level=error`);
  const { courseGate } = await import(join(ROOT, "compgate_bundle.mjs"));
  const cfg = { outing: true, courseName: "Anywhere", courseWhere: "X", course: card(), formats: { net: true } };
  const envOf = (fetch) => ({ COURSE_CATALOG: { idFromName: () => 1, get: () => ({ fetch }) } });
  const down = await courseGate(envOf(async () => { throw new Error("catalog down"); }), { ...cfg });
  ok(down && down.error === "course-check-unavailable" && down.status === 503, `catalog outage refuses the event (${down?.error})`);
  const junk = await courseGate(envOf(async () => new Response("<html>oops")), { ...cfg });
  ok(junk && junk.error === "course-check-unavailable", "a malformed catalog answer refuses the event");
  ok((await courseGate({}, { ...cfg })).error === "course-check-unavailable", "a missing catalog binding refuses the event");
  ok((await courseGate(envOf(async () => { throw new Error("x"); }), { ...cfg, outing: false })) === null, "a casual round never depends on the catalog");
  ok((await courseGate({}, { outing: true, course: [] })) === null, "a draft without a course is allowed");
  ok((await courseGate({}, { outing: true, course: [] }, { requireCourse: true }))?.error === "course-required", "activation without a course is refused");
  ok((await courseGate({}, { outing: true, course: card(), env: "test" }, { requireCourse: true })) === null, "a sandbox event is judged on structure only (never reads the shared catalog)");
  ok((await courseGate({}, { roundType: "tournament", course: card().map((h, i) => (i ? h : { ...h, par: 0 })), env: "test" }, { requireCourse: true }))?.error === "course-incomplete", "activation with a missing par is refused");
}
console.log(`\nP11 gate: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
