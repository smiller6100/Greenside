// P12 round 3 — the MAPPING CENTER: the server files course-map problems as review tasks by itself.
// Real worker (Miniflare) + REAL OpenStreetMap fixtures (worker/fixtures/osm) + the official Legend at Bristlecone
// scorecard (worker/fixtures/corpus_p12). The provider is a stub that answers like the real one (only what is mapped
// around the queried point) and can be switched off (an outage). Each defect is made by removing or shortening real
// ways, or by saving a real map with one thing wrong; nothing here is course-specific in the product code.
//   A. automatic detection, one family at a time (golfer hole-map loads; no report from anybody)
//   B. duplicates are not created: frequency, first and last occurrence, demand per day
//   C. priority: severity, then golfer demand
//   D. dashboard counts
//   E. nothing for the sandbox test course, for an uncatalogued (typed) course, for an unknown / archived id
//   F. assignment, in progress, resolve / dismiss / reopen, history and audit trail
//   G. automatic re-validation: resolved after a published correction / a conflict resolution / a later clean golfer
//      load; re-opened (history kept) when the problem is met again
//   H. a provider outage is not missing geometry; bounded, backed-off automatic retries; it clears itself
//   I. round-creation warm-up and the admin geometry check also file tasks
//   J. authorization
//   K. caps: per course, in total, per hour; pruning of completed tasks; the cap is reported
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 Mapping Center (automatic course-data review tasks; real OSM fixtures, stubbed provider)");

const cardJ = J("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json"), berJ = J("worker/fixtures/corpus_p12/p12_legend_bergamont_card.json");
const teesOf = (c) => c.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: c.rows[t.parRow][i], si: c.rows[t.siRow][i], yards: y })) }));
const TEES = teesOf(cardJ), HOLES = TEES.find((t) => t.name === "Blue").holes, BER_TEES = teesOf(berJ);
const OSM = J("worker/fixtures/osm/legend_bristlecone.json"), GG = J("worker/fixtures/osm/grand_geneva_36.json");
const AT = { lat: 43.1141, lng: -88.3225 }, GG_AT = { lat: 42.6099, lng: -88.3939 };
// The provider: `V` is what OpenStreetMap has at the Bristlecone ground right now; `down` = no source reachable.
let V = "real", down = false, osmCalls = 0;
const variant = () => { const els = JSON.parse(JSON.stringify(OSM.elements));
  if (V === "short3") { const w = els.find((e) => e.tags?.golf === "hole" && e.tags.ref === "3"); const g = w.geometry, a = g[g.length - 1], b = g[0]; w.geometry = [{ lat: a.lat + (b.lat - a.lat) * 0.3, lon: a.lon + (b.lon - a.lon) * 0.3 }, a]; return els; }
  if (V === "no7") return els.filter((e) => !(e.tags?.golf === "hole" && e.tags.ref === "7"));
  if (V === "none") return [];
  return els; };
const near = (la, ln, c) => Math.abs(la - c.lat) < 0.06 && Math.abs(ln - c.lng) < 0.08;
const DO = (c) => ({ className: c, useSQLite: true });
const mkMf = (bindings) => new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", ...bindings },
  outboundService: async (req) => {
    const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { osmCalls++; if (down) return new Response("down", { status: 504 });
      const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = m ? Number(m[1]) : NaN, ln = m ? Number(m[2]) : NaN;
      return new Response(JSON.stringify({ elements: near(la, ln, AT) ? variant() : near(la, ln, GG_AT) ? GG.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") { osmCalls++; return down ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } }); }
    return new Response("no network in test", { status: 599 });
  },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = mkMf({ MC_RETRY_BASE_S: "1", MC_MAX_RETRY: "2", MC_MANUAL_COOLDOWN_S: "1" });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const call = async (p, { body, admin = true, key = "K", method } = {}) => { const r = await mf.dispatchFetch(base + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}`, ...(admin ? { "x-admin-key": key } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
const up = (name, extra = {}) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT, ...extra });
const golfer = async (c, at = AT) => (await mf.dispatchFetch(`${base}/api/holemap?lat=${at.lat}&lng=${at.lng}&holes=18&cid=${c.id}`)).json();
const golferPost = async (c, at = AT) => (await mf.dispatchFetch(`${base}/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: at.lat, lng: at.lng, holes: 18, courseId: c.id, card: HOLES.map((h) => ({ num: h.num, par: h.par, yards: h.yards })) }) })).json();
const list = async (status = "active", id = "") => (await call(`/api/admin/courses/mapcenter?status=${status}${id ? `&id=${id}` : ""}&limit=400`)).j;
const flat = (l) => (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks)));
const tasksOf = async (c, status = "active") => flat(await list(status, c.id));
const sig = (ts) => ts.map((t) => `${t.code}#${t.hole || 0}`).sort().join(" ");
const find = async (c, code, hole = null, status = "active") => (await tasksOf(c, status)).find((t) => t.code === code && (t.hole || null) === hole) || null;
const waitTask = (c, code, hole = null, status = "active", pred = () => true) => until(async () => { const t = await find(c, code, hole, status); return t && pred(t) ? t : null; });
const act = (id, action, extra = {}) => call("/api/admin/courses/mapcenter/task", { body: { id, action, ...extra } });
const detail = async (id) => (await call(`/api/admin/courses/mapcenter/task?id=${id}`)).j;
const draftOf = (holes) => holes.map((h) => ({ ref: h.ref, o: h.ref, par: h.par ?? null, tee: h.tee || null, greenC: h.greenC || null, line: h.line || [], green: h.green && h.green.length >= 3 ? h.green : null, tees: h.tees || [], fairways: h.fairways || [], hazards: (h.hazards || []).map((z) => ({ kind: z.kind, poly: z.poly })), marks: h.marks || [], teePts: {} }));
const ME = (await call("/api/admin/session")).j.actor;

// A real, complete Bristlecone map to seed saved maps from (built once through the golfer path of a healthy course).
V = "real"; const HEALTHY = await up("Healthy Pines Golf Club"); const REAL = await golfer(HEALTHY);
ok(REAL.available && REAL.holes.length === 18 && REAL.geoState === "plausible" && !REAL.holdHoles, `setup: the real geometry fits its official card (${REAL.geoState})`);
const seed = (c, holes, extra = {}) => cat("savemap", { coordkey: `cid:${c.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes, osmName: REAL.osmName }, ...extra });
const copy = () => JSON.parse(JSON.stringify(REAL.holes));

// ------------------------------------------------------------------------------------------------ A. detection
console.log("A. automatic detection");
V = "short3"; const A1 = await up("Short Third Golf Club"); const a1 = await golfer(A1);
{ const t = await waitTask(A1, "hole-fails-card", 3);
  ok(a1.available && JSON.stringify(a1.holdHoles) === "[3]", `conflicting yardage: the golfer is served the map with hole 3 held (${JSON.stringify(a1.holdHoles)})`);
  ok(t && t.severity === "block" && t.status === "open" && t.n === 1 && !t.assignee, `-> a "hole does not fit the scorecard" task for hole 3 was filed by the server (${t && t.detail})`);
  ok(sig(await tasksOf(A1)) === "hole-fails-card#3", `   and nothing else for that course (${sig(await tasksOf(A1))})`); }
V = "no7"; const A2 = await up("Missing Seventh Golf Club"); const a2 = await golfer(A2);
{ const t = await waitTask(A2, "hole-missing", 7);
  ok(a2.available && a2.holes.length === 17 && t && t.severity === "review", `missing hole: 17 holes served; a "hole not mapped" task for hole 7 (${sig(await tasksOf(A2))})`); }
V = "none"; const A3 = await up("Unmapped Meadows Golf Club"); const a3 = await golfer(A3);
{ const t = await waitTask(A3, "map-missing");
  ok(a3.available === false && a3.reason === "no-geometry" && t && t.severity === "review" && !t.hole, `missing course map (the provider answered, nothing is mapped): a "no map" task for the course (${t && t.detail})`); }
V = "real";
const noPar = HOLES.map((h) => (h.num === 4 ? { ...h, par: null } : h));
const A5 = await cat("upsert", { name: "Parless Fourth Golf Club", where: "x", holes: noPar, tees: [{ name: "Blue", holes: noPar }], source: "provider", coordSrc: "provider", ...AT }); await golfer(A5);
{ const t = await waitTask(A5, "card-incomplete"); ok(t && /hole 4/.test(t.detail), `incomplete scorecard: a task naming the hole with no par (${t && t.detail})`); }
// structural: two holes' numbers exchanged in a saved, unverified map; a golfer-created card (so no card verdict)
const A6 = await cat("upsert", { name: "Swapped Numbers Golf Club", where: "x", holes: HOLES, source: "round", ...AT });
{ const hs = copy(); const a = hs.find((h) => h.ref === 4), b = hs.find((h) => h.ref === 12); a.ref = 12; b.ref = 4; await seed(A6, hs); const m = await golfer(A6);
  const ts = await until(async () => { const x = await tasksOf(A6); return x.length ? x : null; });
  ok(m.struct && m.struct.ok === false && ts && ts.some((t) => t.code === "routing-break") && ts.some((t) => t.code === "swap-suspect" && /4 and 12/.test(t.detail)), `structural evidence (routing breaks, suspected swap): tasks ${sig(ts || [])}`);
  ok(ts && ts.every((t) => t.severity === "review"), "   structural suspicions are for review, not blocking"); }
// wrong course: the Bergamont scorecard on Bristlecone's ground
const A7 = await cat("upsert", { name: "Wrong Card Golf Club", where: "x", holes: BER_TEES[0].holes, tees: BER_TEES, source: "provider", coordSrc: "provider", ...AT }); const a7 = await golfer(A7);
{ const t = await waitTask(A7, "course-mismatch"); ok(a7.guidance === "withheld" && t && t.severity === "block", `incorrect geometry association: distances withheld for the golfer and a blocking "map does not match the scorecard" task (${t && t.detail})`); }
// missing green / missing tee in a saved map
const A8 = await up("No Green Fifth Golf Club");
{ const hs = copy(); const h5 = hs.find((h) => h.ref === 5); h5.greenC = null; h5.green = null; h5.line = h5.line.slice(0, 1); const h6 = hs.find((h) => h.ref === 6); h6.tee = null; h6.line = []; h6.tees = [];
  await seed(A8, hs); await golfer(A8);
  const g = await waitTask(A8, "green-missing", 5), t = await waitTask(A8, "tee-missing", 6);
  ok(g && t, `missing green and missing tee: one task each (${sig(await tasksOf(A8))})`); }
// ambiguous build: two courses drawn in one boundary, nothing to tell them apart
const A9 = await cat("upsert", { name: "Twin Loops Resort", where: "x", holes: HOLES.map((h) => ({ num: h.num, par: 4, si: h.num })), source: "round", ...GG_AT }); const a9 = await golfer(A9, GG_AT);
// (integration 2: when the loops themselves are known and only the choice is open, the one task is the loop assignment
// that settles it, not a second "blended build" task for the same cause)
{ const t = await waitTask(A9, "loop-unassigned"); const all = await tasksOf(A9); ok(a9.available && a9.guidance === "withheld" && t && t.severity === "block" && !all.some((x) => x.code === "ambiguous-build"), `ambiguous build: withheld for the golfer; one blocking "assign the loop" task (${sig(all)}: ${t && t.detail})`); }
// verified-map conflict: a verified map, then the official card says hole 3 is a 140-yard par 3
const altTees = TEES.map((t) => ({ ...t, holes: t.holes.map((h) => (h.num === 3 ? { ...h, par: 3, yards: 140 } : h)) }));
const A10 = await cat("upsert", { name: "Verified Conflict Golf Club", where: "x", holes: altTees.find((t) => t.name === "Blue").holes, tees: altTees, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT });
await seed(A10, copy(), { verified: true }); const a10 = await golfer(A10);
{ const t = await waitTask(A10, "verified-conflict", 3);
  ok(a10.trusted === true && JSON.stringify(a10.holdHoles) === "[3]" && t && t.severity === "block", `verified-map conflict: hole 3 held on the verified map; a blocking task (${sig(await tasksOf(A10))})`);
  ok(sig(await tasksOf(A10)) === "verified-conflict#3", "   one task for the conflict, not a second one for the same hole"); }
// a healthy course files nothing, and its shared map is banked as before
ok((await tasksOf(HEALTHY)).length === 0 && REAL.validation?.banked === true, "a healthy course: no task; the map is banked as before");

// ------------------------------------------------------------------------------------------------ B. dedup
console.log("B. repeated reports");
{ const t0 = await find(A1, "hole-fails-card", 3);
  await golfer(A1); await golferPost(A1); await golfer(A1);
  const t = await waitTask(A1, "hole-fails-card", 3, "active", (x) => x.n === 4);
  ok(t && t.id === t0.id && (await tasksOf(A1)).length === 1, `three more golfers meeting the same problem: still ONE task, frequency 4 (n=${t && t.n})`);
  ok(t && t.firstAt === t0.firstAt && t.lastAt >= t0.lastAt && t.days === 1, `first occurrence kept (${t && t.firstAt === t0.firstAt}), most recent updated, seen on 1 day`);
  const l = await list("active", A1.id); ok(l.courses[0].demand === 4 && l.demandDays === 14, `demand is counted per course per day (${l.courses[0].demand} requests), with nothing about who asked`);
  const raw = JSON.stringify(await detail(t.id)) + JSON.stringify(l); ok(!/198\.51\.100|cf-connecting|accountId|x-account/.test(raw), "no golfer identity or address is stored with a task"); }

// ------------------------------------------------------------------------------------------------ C. priority
console.log("C. priority");
{ const l = await list(); const cs = l.courses; const w = { block: 3, review: 2, info: 1 };
  ok(cs[0].cid === A1.id, `the blocking problem met most often comes first (${cs[0].name}, demand ${cs[0].demand})`);
  ok(cs.every((c, i) => i === 0 || w[cs[i - 1].severity] > w[c.severity] || (cs[i - 1].severity === c.severity && cs[i - 1].demand >= c.demand)), `courses are ordered by severity, then golfer demand (${cs.map((c) => `${c.severity}:${c.demand}`).join(" ")})`);
  await golfer(A2); await golfer(A2); await waitTask(A2, "hole-missing", 7, "active", (x) => x.n === 3);
  const l2 = await list(); const rev = l2.courses.filter((c) => c.severity === "review");
  ok(rev[0].cid === A2.id && l2.courses.findIndex((c) => c.cid === A2.id) > l2.courses.findIndex((c) => c.cid === A7.id), `among review-level courses the most-requested is first, still after every blocking one (${rev[0].name})`); }

// ------------------------------------------------------------------------------------------------ D. counts
console.log("D. dashboard counts");
{ const l = await list(); const ts = flat(l); const c = l.counts;
  ok(c.affectedCourses === new Set(ts.map((t) => t.cid)).size && c.affectedCourses === 9, `courses affected: ${c.affectedCourses}`);
  ok(c.affectedHoles === new Set(ts.filter((t) => t.hole).map((t) => `${t.cid}|${t.hole}`)).size && c.affectedHoles >= 9, `holes affected: ${c.affectedHoles}`);
  ok(c.outstanding === ts.length && c.unassigned === ts.length && c.inProgress === 0 && c.completed === 0 && c.outages === 0, `corrections outstanding ${c.outstanding}, completed ${c.completed}`);
  ok(l.courses.every((co) => co.layouts.every((la) => la.holes.every((h) => h.tasks.every((t) => t.cid === co.cid && (t.layout || null) === (la.layout || null) && (t.hole || null) === (h.hole || null))))), "tasks are grouped by course, then layout, then hole"); }

// ------------------------------------------------------------------------------------------------ E. nothing filed
console.log("E. sandbox, uncatalogued and unknown courses");
{ const before = (await list()).counts.outstanding + (await list("outage")).counts.outages; const n2 = (await find(A2, "hole-missing", 7)).n;
  V = "no7";
  const typed = await (await mf.dispatchFetch(`${base}/api/holemap?lat=${AT.lat + 0.3}&lng=${AT.lng}&holes=18&course=${encodeURIComponent("My Typed Course")}`)).json();
  const typedHere = await (await mf.dispatchFetch(`${base}/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: AT.lat, lng: AT.lng, holes: 18, course: "Another Typed Course", card: HOLES.map((h) => ({ num: h.num, par: h.par, yards: h.yards })) }) })).json();
  const unknown = await (await mf.dispatchFetch(`${base}/api/holemap?lat=${AT.lat}&lng=${AT.lng}&holes=18&cid=c_doesnotexist1`)).json();
  V = "real";
  const sb = await cat("sandboxcourse", { ensure: true }); const sbid = sb.id || sb.course?.id;
  const sbMap = sbid ? await (await mf.dispatchFetch(`${base}/api/holemap?lat=${sb.lat ?? sb.course?.lat ?? 0}&lng=${sb.lng ?? sb.course?.lng ?? 0}&holes=18&cid=${sbid}`)).json() : null;
  // the same requests are followed by one for a known problem course: when ITS report has landed, theirs would have too
  await golfer(A2); await waitTask(A2, "hole-missing", 7, "active", (x) => x.n === n2 + 1);
  const l = await list(); const after = l.counts.outstanding + (await list("outage")).counts.outages;
  ok(typed.available === false && !typed.cid && typedHere.available === true && !typedHere.cid && typedHere.holes.length === 17, "an uncatalogued (typed) course is still answered, with no catalog identity");
  ok(after === before && !l.courses.some((c) => /Typed/.test(c.name)), `an uncatalogued course with no map, or with a missing hole, files nothing (${before} -> ${after} tasks)`);
  ok(unknown && !unknown.cid, "an id the catalog does not hold is no identity");
  ok(!!sbid && sbMap && sbMap.available === false && !flat(l).some((t) => t.cid === sbid), "the sandbox test course: a non-tester gets nothing and nothing is filed");
  const rep = (cid) => cat("mc", { op: "report", report: { cid, layout: null, src: "golfer", basis: { map: false, outage: false, none: true, card: false, cardState: "authoritative", verified: false, refs: [] }, issues: [{ code: "map-missing", severity: "review", hole: 0, detail: "forged" }] } });
  ok((await rep(sbid)).error === "not-a-catalog-course" && (await rep("c_doesnotexist1")).error === "not-a-catalog-course" && (await rep("Some Typed Name")).error === "not-a-catalog-course", "even a report sent straight to the catalog is refused for the sandbox course, an unknown id or a name");
  const ARCH = await up("Archived Links Golf Club"); await call("/api/admin/courses/archive", { body: { id: ARCH.id, reason: "closed for good" } });
  ok((await rep(ARCH.id)).error === "not-a-catalog-course" && (await list()).counts.outstanding === before, "an archived course files nothing"); }

// ------------------------------------------------------------------------------------------------ F. workflow
console.log("F. assignment, status, history, audit");
{ const t = await find(A2, "hole-missing", 7);
  const a = await act(t.id, "assign"); ok(a.j.ok && a.j.task.assignee === ME && a.j.task.status === "open", `assign to me: the assignee is the signed-in administrator (${a.j.task?.assignee})`);
  const s = await act(t.id, "start", { reason: "tracing hole 7 from imagery" }); ok(s.j.ok && s.j.task.status === "in-progress" && (await list()).counts.inProgress === 1 && flat(await list("in-progress")).some((x) => x.id === t.id), "start work: in progress, counted and listed as such");
  const other = await act(t.id, "assign", { assignee: "acct:a_other_admin" }); ok(other.j.ok && other.j.task.assignee === "acct:a_other_admin", "a task can be assigned to another administrator identity");
  const noReason = await act(t.id, "resolve"); ok(noReason.status === 400 && noReason.j.error === "reason-required", "resolving needs a reason");
  const noReason2 = await act(t.id, "dismiss", { reason: " " }); ok(noReason2.status === 400, "dismissing needs a reason");
  const d = await act(t.id, "dismiss", { reason: "hole 7 is closed for rebuilding this season" });
  const out = (await list()).counts;
  ok(d.j.ok && d.j.task.status === "dismissed" && d.j.task.resolvedBy === ME && !(await find(A2, "hole-missing", 7)) && out.dismissed === 1, "dismissed with a reason: out of the outstanding list, recorded with who");
  await golfer(A2); const still = await waitTask(A2, "hole-missing", 7, "dismissed", (x) => x.n === t.n + 1);
  ok(still && still.status === "dismissed", `met again by a golfer: a dismissed task stays dismissed, the frequency still counts (n=${still && still.n})`);
  ok((await act(t.id, "start")).status === 409, "a closed task cannot be started");
  const r = await act(t.id, "reopen", { reason: "hole 7 reopened in May" }); ok(r.j.ok && r.j.task.status === "open" && r.j.task.reopened === 1, "reopened with a reason");
  const h = (await detail(t.id)).history; const ops = h.map((x) => x.op).reverse();
  ok(JSON.stringify(ops) === JSON.stringify(["detected", "assigned", "started", "assigned", "dismissed", "reopened"]), `the history keeps every state change in order (${ops.join(" > ")})`);
  ok(h.filter((x) => x.op !== "detected").every((x) => x.by === ME && x.at > 0 && x.reason) && h.find((x) => x.op === "dismissed").reason === "hole 7 is closed for rebuilding this season" && h.find((x) => x.op === "detected").by === "system", "each entry has actor, time and reason");
  const audit = (await call(`/api/admin/courses/activity?id=${A2.id}`)).j.activity;
  ok(["task-assigned", "task-started", "task-dismissed", "task-reopened"].every((op) => audit.some((x) => x.op === op && x.by === ME)) && audit.find((x) => x.op === "task-dismissed").reason === "hole 7 is closed for rebuilding this season", "and each is in the course's audit trail with the acting administrator");
  const m = await act(t.id, "resolve", { reason: "hole 7 traced and published" }); ok(m.j.ok && m.j.task.status === "resolved" && (await list()).counts.completed === 1, "an administrator can mark a task resolved (counted as completed)");
  await golfer(A2); const back = await waitTask(A2, "hole-missing", 7, "active", (x) => x.reopened === 2);
  ok(back && back.status === "open", "but it re-opens by itself if a golfer meets the problem again"); ok((await act(999999, "assign")).status === 404, "an unknown task is a 404"); }

// ------------------------------------------------------------------------------------------------ G. revalidation
console.log("G. automatic re-validation");
{ // a published correction (draft -> publish) resolves the task; restoring the broken revision re-opens it
  const g0 = await find(A8, "green-missing", 5); const calls0 = osmCalls;
  const mv = (await call(`/api/admin/courses/mapview?id=${A8.id}`)).j;
  ok(mv.issues.some((x) => x.code === "green-missing" && x.hole === 5), "the workspace's own issue list shows the same problem");
  const real5 = REAL.holes.find((h) => h.ref === 5), real6 = REAL.holes.find((h) => h.ref === 6);
  const dr = draftOf(mv.saved.map.holes).map((h) => (h.ref === 5 ? { ...h, greenC: real5.greenC, line: real5.line } : h));
  const s = await call("/api/admin/courses/mapdraft", { body: { id: A8.id, op: "save", baseVersion: mv.saved.version, holes: dr } });
  ok(s.j.ok && (await find(A8, "green-missing", 5)).status === "open", "a saved draft changes nothing: the task stays open");
  const p = await call("/api/admin/courses/mappublish", { body: { id: A8.id, baseVersion: mv.saved.version, reason: "green of hole 5 placed from imagery" } });
  const done = await find(A8, "green-missing", 5, "resolved");
  ok(p.j.ok && done && done.id === g0.id && done.resolvedBy === "system" && /automatically/.test(done.resolution), `publishing the correction resolves the task by itself, at once (${done && done.resolution})`);
  ok(!!(await find(A8, "tee-missing", 6)), "the other problem on that course (hole 6 tee) is untouched");
  ok(osmCalls === calls0, "re-validation made no provider request");
  const c = (await list()).counts; ok(c.completed === 1 && c.autoResolved === 1, `completed work is counted (${c.completed}, ${c.autoResolved} automatically)`);
  const m2 = await golfer(A8); ok(m2.holes.find((h) => h.ref === 5).greenC && !(m2.holdHoles || []).includes(5), "the next golfer is served the published correction (hole 5 has its green)");
  const revs = (await call(`/api/admin/courses/maprevs?id=${A8.id}`)).j.revisions; const baseRev = revs[revs.length - 1];
  const r = await call("/api/admin/courses/maprestore", { body: { id: A8.id, rev: baseRev.id, baseVersion: p.j.version, reason: "testing: bring the broken revision back" } });
  const again = await find(A8, "green-missing", 5);
  ok(r.j.ok && again && again.id === g0.id && again.status === "open" && again.reopened === 1, "when the problem comes back the SAME task re-opens");
  const ops = (await detail(g0.id)).history.map((x) => x.op).reverse();
  ok(JSON.stringify(ops) === JSON.stringify(["detected", "auto-resolved", "reopened"]), `its history is kept (${ops.join(" > ")})`);
  // tee of hole 6 repaired by a direct audited edit of the saved map (mapedit)
  const v3 = (await call(`/api/admin/courses/mapview?id=${A8.id}`)).j;
  const dr2 = draftOf(v3.saved.map.holes).map((h) => (h.ref === 5 ? { ...h, greenC: real5.greenC, line: real5.line } : h.ref === 6 ? { ...h, tee: real6.tee, line: real6.line } : h));
  await call("/api/admin/courses/mapdraft", { body: { id: A8.id, op: "save", baseVersion: v3.saved.version, holes: dr2 } });
  const p2 = await call("/api/admin/courses/mappublish", { body: { id: A8.id, baseVersion: v3.saved.version, reason: "hole 5 green and hole 6 tee placed" } });
  ok(p2.j.ok && (await tasksOf(A8)).length === 0 && (await tasksOf(A8, "resolved")).length === 2, "a later publish that repairs both holes resolves both tasks"); }
{ // verified conflict: the administrator's resolution closes the task; withdrawing it re-opens it
  const t0 = await find(A10, "verified-conflict", 3); const mv = (await call(`/api/admin/courses/mapview?id=${A10.id}`)).j;
  const rs = await call("/api/admin/courses/mapresolve", { body: { id: A10.id, holes: [3], reason: "hole 3 plays from the forward tee this season", evidence: "superintendent note (test)", cardRev: mv.integrity.cardRev, geoSig: mv.integrity.geoSig } });
  const done = await find(A10, "verified-conflict", 3, "resolved");
  ok(rs.j.ok && done && done.id === t0.id && done.resolvedBy === "system", "a verified-map conflict resolved by an administrator closes its task automatically");
  const rv = await call("/api/admin/courses/mapresolve", { body: { id: A10.id, holes: [3], reason: "withdrawn: the note was for another hole", revoke: true } });
  const back = await find(A10, "verified-conflict", 3);
  ok(rv.j.ok && back && back.id === t0.id && back.reopened === 1, "withdrawing the resolution re-opens it"); }
{ // a later golfer load that no longer shows the issue: OpenStreetMap now has the course
  const t0 = await find(A3, "map-missing"); V = "real"; const m = await golfer(A3);
  const done = await waitTask(A3, "map-missing", null, "resolved");
  ok(m.available && m.holes.length === 18 && done && done.id === t0.id && done.resolvedBy === "system", "a course that was unmapped and is now mapped: the task resolves on the next golfer's load, with nobody reporting"); }
{ // no positive evidence = no resolution: the scorecard-dependent task stays open when the card can no longer judge
  const t0 = await find(A1, "hole-fails-card", 3);
  const r = await cat("mc", { op: "report", report: { cid: A1.id, layout: null, src: "golfer", basis: { map: true, outage: false, none: false, card: false, cardState: "not-authoritative", verified: false, refs: Array.from({ length: 18 }, (_, i) => i + 1) }, issues: [] } });
  ok(r.ok && r.resolved === 0 && (await find(A1, "hole-fails-card", 3)).id === t0.id, "a clean-looking load that could not have detected the problem (no authoritative card) does NOT resolve it");
  const r2 = await cat("mc", { op: "report", report: { cid: A1.id, layout: null, src: "golfer", basis: { map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs: Array.from({ length: 18 }, (_, i) => i + 1).filter((n) => n !== 3) }, issues: [] } });
  ok(r2.resolved === 0, "nor does a load in which the hole itself is absent"); }

// ------------------------------------------------------------------------------------------------ H. outage
console.log("H. provider outage vs missing geometry; retries");
{ const O = await up("Outage Links Golf Club"); const before = (await list()).counts;
  down = true; const m = await golfer(O);
  const t = await waitTask(O, "provider-outage", null, "outage");
  ok(m.available === false && m.reason === "provider-unavailable" && t && t.severity === "info" && t.retryN === 0 && t.retryAt > Date.now() - 100, "no source reachable: an outage is recorded for the course, with a first retry scheduled");
  const c = (await list()).counts;
  ok(!(await find(O, "map-missing")) && (await tasksOf(O)).length === 0 && c.outstanding === before.outstanding && c.affectedCourses === before.affectedCourses && c.outages === 1, "it is NOT a missing-map task and is not counted among courses needing correction");
  // an outage says nothing about a course that already has open tasks
  const n1 = (await find(A1, "hole-fails-card", 3)).n; await golfer(A1);
  await golfer(O); const t2 = await waitTask(O, "provider-outage", null, "outage", (x) => x.n === 2);
  ok(t2 && t2.id === t.id && (await find(A1, "hole-fails-card", 3)).n >= n1, "a second golfer during the outage: the same outage record, and other tasks are neither resolved nor lost");
  // automatic retries: bounded (2 here), backed off (1 s, then 2 s), driven by the Mapping Center being opened
  const calls0 = osmCalls;
  const r1 = await until(async () => { const x = await find(O, "provider-outage", null, "outage"); return x && x.retryN >= 1 ? x : null; }, 15000);
  await until(() => osmCalls > calls0);
  ok(r1 && r1.retryN >= 1 && osmCalls > calls0, `the provider is asked again automatically once the wait has passed (attempt ${r1 && r1.retryN})`);
  const r2 = await until(async () => { const x = await find(O, "provider-outage", null, "outage"); return x && x.retryN >= 2 ? x : null; }, 20000);
  ok(r2 && r2.retryN === 2 && r2.retryAt - Date.now() > 1500, `the second retry waits longer (next wait ${r2 && Math.round((r2.retryAt - Date.now()) / 100) / 10}s)`);
  await until(async () => { const x = await find(O, "provider-outage", null, "outage"); return x && Date.now() > x.retryAt + 50; }, 20000);
  const due = await cat("mc", { op: "due", limit: 5 }); const fin = await find(O, "provider-outage", null, "outage");
  ok(due.ok && due.due.length === 0 && fin.retryN === 2 && fin.status === "open", "after the retry limit no further automatic request is made; the outage stays listed");
  ok((await detail(t.id)).history.filter((x) => x.op === "retry").length === 2, "each retry is in the task's history");
  const man = await act(t.id, "retry"); ok(man.j.ok && man.j.retried === "still-unavailable" && man.j.task.status === "open", "an administrator's 'check again' during the outage: still unreachable, still open");
  // (review) an administrator's check is not one of the bounded automatic re-asks: the automatic budget and the stated
  // next automatic time are untouched, it is in the history as the administrator's, and it has its own short cooldown
  const afterMan = await find(O, "provider-outage", null, "outage"); const hMan = (await detail(t.id)).history.filter((x) => x.op === "retry");
  ok(afterMan.retryN === fin.retryN && afterMan.retryAt === fin.retryAt && hMan.length === 3 && hMan.filter((x) => x.by === ME).length === 1, `a manual check does not use up the automatic budget or move the automatic schedule (retryN ${afterMan.retryN}, history ${hMan.length})`);
  const callsCd = osmCalls; const cd = await act(t.id, "retry");
  ok(cd.status === 429 && cd.j.error === "retry-cooldown" && osmCalls === callsCd && (await detail(t.id)).history.filter((x) => x.op === "retry").length === 3, "a second manual check at once is refused (cooldown): no provider request, nothing logged");
  ok((await list("outage")).caps.maxRetry === 2, "the list says how many automatic checks there are, so the row never promises one past the limit");
  down = false; V = "real";
  const man2 = await until(async () => { const x = await act(t.id, "retry"); return x.status === 429 ? null : x; }, 6000);
  ok(man2.j.ok && man2.j.retried === "map" && man2.j.task.status === "resolved" && man2.j.task.resolvedBy === "system" && (await tasksOf(O)).length === 0, "when the provider answers, the outage clears itself and no geometry task is left behind");
  ok((await act(t.id, "retry")).status === 409, "a closed outage is not retried");
  // an outage followed by a golfer's own later request (no administrator involved)
  const O2 = await up("Second Outage Golf Club"); down = true; await golfer(O2); const o2 = await waitTask(O2, "provider-outage", null, "outage"); down = false; V = "none";
  const m2 = await golfer(O2); const gone2 = await waitTask(O2, "provider-outage", null, "resolved"); const miss = await waitTask(O2, "map-missing");
  ok(o2 && m2.reason === "no-geometry" && gone2 && miss, "a golfer's later request that gets an answer clears the outage; if the answer is 'nothing mapped', THEN a missing-map task is filed");
  V = "real"; }

// ------------------------------------------------------------------------------------------------ H2. archive / merge and back
console.log("H2. a course that leaves golfer search and comes back keeps its open tasks");
{ V = "no7"; const R = await up("Restored Links Golf Club"); await golfer(R); const t = await waitTask(R, "hole-missing", 7);
  // a second task the administrator dismisses on purpose: that decision must survive
  await cat("mc", { op: "report", report: { cid: R.id, layout: null, src: "system", basis: { map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs: Array.from({ length: 18 }, (_, i) => i + 1).filter((n) => n !== 7) }, issues: [{ code: "hole-missing", hole: 7, severity: t.severity, detail: t.detail }, { code: "green-missing", hole: 3, severity: "review", detail: "no green drawn" }] } });
  const t3 = await until(async () => (await tasksOf(R)).find((x) => x.hole === 3) || null);
  const dm = t3 ? await act(t3.id, "dismiss", { reason: "hole 3 is being rebuilt, known" }) : null;
  V = "no7"; await golfer(R); const t7 = await waitTask(R, "hole-missing", 7);
  await call("/api/admin/courses/archive", { body: { id: R.id, reason: "wrong record archived by mistake" } });
  const arch = await until(async () => (await tasksOf(R, "dismissed")).find((x) => x.id === t.id) || null);
  ok(t && t7 && t3 && dm && dm.j.ok && arch && arch.resolvedBy === "system" && (await tasksOf(R)).length === 0, "(setup) archiving the course closes its open task as the system; nothing is outstanding");
  await call("/api/admin/courses/archive", { body: { id: R.id, reason: "restored, archived in error", restore: true } });
  const back = await until(async () => (await tasksOf(R)).find((x) => x.id === t.id) || null);
  ok(back && back.status === "open" && back.reopened >= 1 && !back.resolvedBy, "restoring the course re-opens the task the system had closed, without waiting for a golfer");
  ok((await detail(t.id)).history.some((x) => x.op === "reopened" && x.by === "system" && /back in golfer search/.test(x.reason)), "the history says why it came back");
  const dis = (await tasksOf(R, "dismissed")).find((x) => x.id === t3.id);
  ok(dis && dis.status === "dismissed" && dis.resolvedBy === ME, "the task an administrator dismissed stays dismissed through archive and restore");
  const n0 = back.n; const m = await golfer(R); const again = await waitTask(R, "hole-missing", 7, "active", (x) => x.n === n0 + 1);
  ok(m.available && again && again.id === t.id, "and a golfer who meets the same broken hole after the restore is counted on the open task");
  // the general rule in the reporting path itself: a system-dismissed task met again re-opens (e.g. closed by an archive whose restore ran no check)
  const U = await up("Met Again Golf Club"); await golfer(U); const u = await waitTask(U, "hole-missing", 7);
  await cat("mc", { op: "revalidate", cid: "c_doesnotexist0" });
  const rowsBefore = (await tasksOf(U)).length;
  // close it the way the catalog does for a course out of search, then let a golfer meet it again
  await call("/api/admin/courses/archive", { body: { id: U.id, reason: "archived for the test" } }); await until(async () => (await tasksOf(U)).length === 0);
  const raw = await cat("mc", { op: "report", report: { cid: U.id, layout: null, src: "golfer", basis: { map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs: [1] }, issues: [{ code: "hole-missing", hole: 7, severity: "blocking", detail: "x" }] } });
  ok(u && rowsBefore === 1 && raw.error === "not-a-catalog-course" && (await tasksOf(U)).length === 0, "while the course is archived nothing is filed or re-opened");
  V = "real"; }

// ------------------------------------------------------------------------------------------------ H3. merge and unmerge
console.log("H3. a course merged away and unmerged gets its open task back");
{ V = "no7"; const B = await up("Old Meadow Name Golf Club", { lat: AT.lat + 0.0004, lng: AT.lng }); const S = await up("Meadow Survivor Golf Club", { lat: AT.lat + 0.0008, lng: AT.lng });
  await golfer(B, { lat: AT.lat + 0.0004, lng: AT.lng }); const t = await waitTask(B, "hole-missing", 7);
  const pre = (await call("/api/admin/courses/merge", { body: { survivor: S.id, absorbed: B.id, reason: "same course, renamed", preview: true } })).j;
  const mg = (await call("/api/admin/courses/merge", { body: { survivor: S.id, absorbed: B.id, reason: "same course, renamed", previewToken: pre.previewToken, evidence: "the club confirmed the rename in 2025", confirm: pre.expected } })).j;
  const gone = await until(async () => { const d = await detail(t.id); return d.task && d.task.status === "dismissed" ? d.task : null; });
  ok(t && mg.ok && gone && gone.resolvedBy === "system", `(setup) merging the course away closes its open task as the system (${mg.error || "merged"})`);
  const un = (await call("/api/admin/courses/unmerge", { body: { mergeId: mg.mergeId, reason: "they are two courses after all" } })).j;
  const back = await until(async () => { const d = await detail(t.id); return d.task && d.task.status === "open" ? d : null; });
  ok(un.ok && back && back.task.reopened >= 1 && !back.task.resolvedBy && back.history.some((x) => x.op === "reopened" && x.by === "system" && /back in golfer search/.test(x.reason)), "undoing the merge re-opens that task at once, with the reason in its history");
  ok((await tasksOf(B)).some((x) => x.id === t.id), "and it is listed as outstanding for the course again");
  V = "real"; }

// ------------------------------------------------------------------------------------------------ L. no saved location
console.log("L. a catalog course with no saved location");
{ const NL = await cat("upsert", { name: "No Location Golf Club", where: "Nowhere, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider" });
  const raw0 = await cat(`getraw?id=${NL.id}`);
  const round = () => mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++ % 250}` }, body: JSON.stringify({ name: "r", players: [{ id: "p1", name: "A", hcp: 10 }], courseName: "No Location Golf Club", courseWhere: "Nowhere, WI", courseId: NL.id, course: HOLES }) });
  const r1 = await round(); const t = await waitTask(NL, "location-missing");
  ok(raw0.lat == null && raw0.lng == null && r1.status === 200 && t && t.severity === "block" && t.n === 1 && !t.hole, `a round at a catalog course with no location files ONE blocking course-level task (${t && t.detail})`);
  await round(); const t2 = await waitTask(NL, "location-missing", null, "active", (x) => x.n === 2);
  const co = (await list("active", NL.id)).courses[0];
  ok(t2 && t2.id === t.id && co && co.demand === 2, `a second round is counted on the same task and as golfer demand (n ${t2 && t2.n}, demand ${co && co.demand})`);
  // a course WITH a location never gets one
  const before = (await tasksOf(HEALTHY)).length; await mf.dispatchFetch(`${base}/api/round`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "r", players: [{ id: "p1", name: "A", hcp: 10 }], courseName: "Healthy Pines Golf Club", courseWhere: "Hartland, WI", courseId: HEALTHY.id, ...AT, course: HOLES }) });
  await new Promise((r) => setTimeout(r, 300)); ok(!(await find(HEALTHY, "location-missing")) && (await tasksOf(HEALTHY)).length === before, "(control) a course that has a location files nothing of the kind");
  // the administrator's location correction closes it
  const fix = await call("/api/admin/courses/location", { body: { id: NL.id, lat: AT.lat + 0.02, lng: AT.lng, reason: "location from the club's site", evidence: "club website contact page, checked on the map", expect: null } });
  const done = await until(async () => (await tasksOf(NL, "resolved")).find((x) => x.id === t.id) || null);
  ok(fix.j.ok && done && done.resolvedBy === "system" && /saved location/.test(done.resolution) && !(await find(NL, "location-missing")), `setting the location closes the task by itself (${fix.j.error || done?.resolution})`); }

// ------------------------------------------------------------------------------------------------ M. outage: golfer-driven re-check
console.log("M. an outage re-checked by a golfer's later request for the same course (no administrator)");
{ const O3 = await up("Third Outage Golf Club", { lat: AT.lat + 0.0012, lng: AT.lng }); const at = { lat: AT.lat + 0.0012, lng: AT.lng };
  const rowOf = async () => (await cat("mc", { op: "list", status: "outage", cid: O3.id, limit: 5 })).courses.flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks)))[0] || null; // read straight from the catalog: the admin list would drive retries itself
  down = true; let c0 = osmCalls; await golfer(O3, at); const perRead = osmCalls - c0;
  const t = await until(async () => await rowOf());
  ok(t && t.retryN === 0 && perRead > 0, `(setup) an outage with no check counted yet; one golfer read makes ${perRead} provider request(s)`);
  c0 = osmCalls; await golfer(O3, at); const inside = await until(async () => { const x = await rowOf(); return x && x.n === 2 ? x : null; });
  ok(inside && inside.retryN === 0 && inside.retryAt === t.retryAt && osmCalls - c0 <= perRead, "a golfer inside the wait: nothing counted, schedule unchanged, no provider request beyond the read's own");
  await until(async () => Date.now() > t.retryAt + 30, 5000);
  c0 = osmCalls; await golfer(O3, at); const adv = await until(async () => { const x = await rowOf(); return x && x.retryN === 1 ? x : null; });
  const hist = adv ? (await detail(adv.id)).history.filter((x) => x.op === "retry") : [];
  ok(adv && adv.retryAt > t.retryAt && osmCalls - c0 <= perRead && hist.length === 1 && hist[0].by === "system" && /golfer opened the course/.test(hist[0].reason), `after the wait the golfer's own request counts as automatic check 1 (${hist[0]?.reason}); still no extra provider request (${osmCalls - c0} vs ${perRead})`);
  down = false; V = "real"; const m = await golfer(O3, at); const closed = await until(async () => (await tasksOf(O3, "resolved")).find((x) => x.id === t.id) || null);
  ok(m.available && closed && closed.resolvedBy === "system", "and the first golfer request that gets an answer closes the outage"); }

// ------------------------------------------------------------------------------------------------ I. other detection points
console.log("I. warm-up and the geometry check");
{ V = "no7"; const W = await up("Warm Up Golf Club");
  const r = await call("/api/round", { admin: false, body: { name: "r", courseName: "Warm Up Golf Club", courseId: W.id, ...AT, course: HOLES, players: [{ id: "p1", name: "A", hcp: 10 }] } });
  const t = await waitTask(W, "hole-missing", 7);
  ok(r.j.code && t && t.n === 0, "creating a round on a catalog course files what the warm-up load found (not counted as a golfer request)");
  await golfer(W); ok(!!(await waitTask(W, "hole-missing", 7, "active", (x) => x.n === 1)), "the golfer's own load then counts once");
  V = "real";
  const Q = await up("Never Loaded Golf Club"); const hs = copy(); const h9 = hs.find((h) => h.ref === 9); h9.greenC = null; h9.green = null; h9.line = h9.line.slice(0, 1); await seed(Q, hs);
  ok((await tasksOf(Q)).length === 0, "a saved map no golfer has asked for has no task yet");
  let next = "", seen = false; for (let i = 0; i < 20 && !seen; i++) { const g = (await call("/api/admin/courses/geoqa", { body: { after: next, limit: 25 } })).j; seen = (g.checked || []).some((x) => x.key === `cid:${Q.id}`); next = g.next || ""; if (!g.next) break; }
  const t2 = await find(Q, "green-missing", 9);
  ok(seen && t2 && t2.n === 0, "the admin geometry check files it (found by a check, no golfer demand)");
  const rc = await call("/api/admin/courses/mapcenter/recheck", { body: { id: Q.id } }); ok(rc.j.ok && rc.j.layouts.length === 1, "an administrator can have one course checked again from the catalog"); }

// ------------------------------------------------------------------------------------------------ J. authorization
console.log("J. authorization");
{ const t = await find(A1, "hole-fails-card", 3);
  for (const [p, body] of [["/api/admin/courses/mapcenter"], [`/api/admin/courses/mapcenter/task?id=${t.id}`], ["/api/admin/courses/mapcenter/task", { id: t.id, action: "dismiss", reason: "not allowed" }], ["/api/admin/courses/mapcenter/recheck", { id: A1.id }]]) {
    const a = await call(p, { body, admin: false }), b = await call(p, { body, key: "wrong" });
    ok(a.status === 401 && b.status === 401 && !a.j.courses && !a.j.task, `${body ? "POST" : "GET"} ${p.split("?")[0]} without the admin credential: 401`); }
  ok((await find(A1, "hole-fails-card", 3)).status === "open", "and nothing was changed by the refused calls");
  ok((await mf.dispatchFetch(`${base}/api/mc`, { method: "POST", body: "{}" })).status !== 200 && (await mf.dispatchFetch(`${base}/api/admin/courses/mapcenter/task`, { method: "POST", headers: { "content-type": "application/json", "x-admin-key": "K" }, body: JSON.stringify({ id: t.id, action: "explode" }) })).status === 400, "there is no public route to the queue; an unknown action is refused"); }
// ------------------------------------------------------------------------------------------------ N. every administrator repair route re-checks
console.log("N. (review 3) a Course Mapper upload and an administrator's pin are checked again at once");
{ V = "none"; const C1 = await up("Hand Mapped Golf Club"); await golfer(C1);
  ok(!!(await waitTask(C1, "map-missing")), "(setup) nothing in OpenStreetMap: a `map-missing` task is filed");
  const exp = { lat: AT.lat, lng: AT.lng, course: "Hand Mapped Golf Club", courseId: C1.id, reason: "hand mapped from imagery", holes: REAL.holes.map((h) => ({ hole: h.ref, par: h.par, tee: h.tee || h.line[0], green: { center: h.greenC || h.line[h.line.length - 1] } })) };
  const cm = await call("/api/coursemap", { body: exp });
  const mv = (await call(`/api/admin/courses/mapview?id=${C1.id}`)).j;
  ok(cm.status === 200 && cm.j.ok && cm.j.holes === 18 && mv.saved?.map?.holes?.length === 18, `(setup) the administrator uploads a hand-drawn map of all 18 holes (${cm.status} ${JSON.stringify(cm.j).slice(0, 80)})`);
  const after = await tasksOf(C1), closed = flat(await list("resolved", C1.id)).find((t) => t.code === "map-missing");
  ok(!after.some((t) => t.code === "map-missing") && closed && closed.resolvedBy === "system", `the \`map-missing\` task is resolved by the upload itself, with no golfer load in between (active: ${sig(after) || "none"})`);
  V = "real"; const C2 = await up("Pinned Green Golf Club");
  const hs = copy(); const h5 = hs.find((h) => h.ref === 5); const gC = h5.greenC, teeP = h5.tee || h5.line[0]; h5.greenC = null; h5.green = null; h5.line = h5.line.slice(0, 1);
  await seed(C2, hs); await golfer(C2);
  ok(!!(await waitTask(C2, "green-missing", 5)), "(setup) a saved map whose hole 5 has no green: `green-missing` is filed for hole 5");
  const sh = await call("/api/savehole", { body: { lat: AT.lat, lng: AT.lng, courseId: C2.id, holeNum: 5, par: 4, holes: 18, green: { lat: gC[0], lng: gC[1], src: "tap" }, tee: { lat: teeP[0], lng: teeP[1], src: "tap" }, reason: "pin from imagery", evidence: "aerial imagery checked against the club's own course guide" } });
  const s5 = (await call(`/api/admin/courses/mapview?id=${C2.id}`)).j.saved?.map?.holes?.find((h) => h.ref === 5);
  ok(sh.j.ok && Array.isArray(s5?.greenC), `(setup) the administrator pins hole 5's green onto the saved map (${JSON.stringify(sh.j).slice(0, 80)})`);
  const a2 = await tasksOf(C2);
  ok(!a2.some((t) => t.code === "green-missing"), `the \`green-missing\` task is resolved by the pin itself, with no golfer load in between (active: ${sig(a2) || "none"})`); }
// ------------------------------------------------------------------------------------------------ O. the administrator's view of a never-banked build
console.log("O. (review 3) a course with no stored map: the administrator's view carries the build golfers are served");
{ V = "short3"; const C = await up("Unbanked Third Golf Club"); const g = await golfer(C); const t = await waitTask(C, "hole-fails-card", 3);
  const v = (await call(`/api/admin/courses/mapview?id=${C.id}`)).j;
  ok(g.available && JSON.stringify(g.holdHoles) === "[3]" && g.validation?.banked === false && !!t && v.saved === null && v.draft === null, "(setup) the live build fails hole 3, is served held and is never banked; the task is filed");
  ok(v.liveState === "served" && v.live && v.live.holes.length === g.holes.length && JSON.stringify(v.live.hold) === "[3]" && v.live.holes.find((h) => h.ref === 3) && v.assoc && v.assoc.holes.find((h) => h.num === 3).verdict === "fails", `mapview carries that build: ${v.live?.holes?.length} holes, hole 3 held, judged against the scorecard (${v.liveState})`);
  ok(v.issues.some((x) => x.code === "hole-fails-card" && x.hole === 3) && v.issues.some((x) => x.code === "unbanked") && !v.issues.some((x) => x.code === "map-missing"), `its problems are the build's, not "no map for this course" (${v.issues.map((x) => x.code + (x.hole ? "#" + x.hole : "")).join(" ")})`);
  const again = (await call(`/api/admin/courses/mapview?id=${C.id}`)).j, tk = await find(C, "hole-fails-card", 3);
  ok(again.saved === null && again.draft === null && tk && tk.n === t.n && tk.status === "open", "looking stores nothing and counts no golfer demand");
  V = "none"; const E = await up("Nothing Drawn Golf Club"); await golfer(E); const ve = (await call(`/api/admin/courses/mapview?id=${E.id}`)).j;
  ok(ve.saved === null && ve.live === null && ve.liveState === "none" && ve.issues.some((x) => x.code === "map-missing"), `where OpenStreetMap has nothing the view says so (${ve.liveState})`);
  down = true; const D = await up("Unreachable Golf Club"); const vd = (await call(`/api/admin/courses/mapview?id=${D.id}`)).j; down = false;
  ok(vd.ok && vd.saved === null && vd.live === null && vd.liveState === "unreachable" && vd.issues.some((x) => x.code === "provider-outage") && !vd.issues.some((x) => x.code === "map-missing") && (await tasksOf(D)).length === 0, `with the provider unreachable the view says that, claims nothing about the course and files nothing (${vd.liveState})`);
  V = "real"; }
await mf.dispose();

// ------------------------------------------------------------------------------------------------ K. caps
console.log("K. caps and pruning");
{ const mf2 = mkMf({ MC_MAX_PER_COURSE: "3", MC_MAX_ACTIVE: "5", MC_NEW_PER_HOUR: "7", MC_KEEP_RESOLVED: "2" }); await mf2.ready;
  const ns2 = await mf2.getDurableObjectNamespace("COURSE_CATALOG"); const C2 = ns2.get(ns2.idFromName("global"));
  const c2 = async (path, body) => (await C2.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
  const mk = (name) => c2("upsert", { name, where: "x", holes: HOLES, tees: TEES, source: "provider", coordSrc: "provider", ...AT });
  const X = await mk("Cap One Golf Club"), Y = await mk("Cap Two Golf Club"), Z = await mk("Cap Three Golf Club");
  const rep = (c, missing, refs) => c2("mc", { op: "report", report: { cid: c.id, layout: null, src: "golfer", basis: { map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs }, issues: missing.map((h) => ({ code: "hole-missing", severity: "review", hole: h, detail: "no mapped hole for this scorecard hole" })) } });
  const all = Array.from({ length: 18 }, (_, i) => i + 1);
  const x = await rep(X, [1, 2, 3, 4, 5], all.filter((n) => n > 5));
  let l = await c2("mc", { op: "list" });
  ok(x.created === 3 && x.capped === 2 && l.counts.outstanding === 3 && l.caps.hit && l.caps.hit.kind === "course" && l.caps.hit.dropped === 2, `per-course cap (3): 3 filed, 2 not, and the dashboard says so (${JSON.stringify(l.caps.hit)})`);
  const x2 = await rep(X, [1, 2, 3, 4, 5], all.filter((n) => n > 5)); ok(x2.created === 0 && x2.updated === 3 && x2.capped === 2, "the same report again creates nothing new");
  const y = await rep(Y, [1, 2, 3], all.filter((n) => n > 3)); l = await c2("mc", { op: "list" });
  ok(y.created === 2 && y.capped === 1 && l.counts.outstanding === 5 && l.caps.full === true && l.caps.hit.kind === "total", `total cap (5): the queue stops at 5 and reports itself full (${l.caps.active}/${l.caps.maxActive})`);
  const fix = await rep(X, [], all); ok(fix.resolved === 3, "repairing course one resolves its three tasks");
  const z = await rep(Z, [1, 2, 3], all.filter((n) => n > 3)); l = await c2("mc", { op: "list" });
  ok(z.created === 2 && z.capped === 1 && l.caps.hit.kind === "rate", `creation rate cap (7 per hour): the 8th new task this hour is not filed (${l.caps.hit.kind})`);
  await c2("mc", { op: "prune" }); l = await c2("mc", { op: "list", status: "resolved" });
  ok(l.counts.completed === 2 && l.caps.keepResolved === 2, `completed tasks are pruned to the retention limit (${l.counts.completed} kept of 3)`);
  const open = await c2("mc", { op: "list" }); ok(open.counts.outstanding === 4, "pruning never removes an open task");
  await mf2.dispose(); }

console.log(`P12R3 Mapping Center: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
