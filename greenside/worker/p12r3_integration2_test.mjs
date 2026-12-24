// P12 round 3, integration 2 — the Mapping Center x golfer pins x structural holds x nine-to-loop assignment.
// Real worker (Miniflare), REAL OpenStreetMap fixtures (Legend at Bristlecone, Ironwood 27) and the official
// Bristlecone scorecard; the provider is a stub that answers with those fixtures. Nothing here is course-specific in
// the product code.
//   S. a structural HOLD (a hole reversed with no green of its own fixing its direction) files a BLOCKING task for that
//      hole, one task (not a second "may be drawn backwards" one); it resolves itself when a corrected map no longer shows it
//   P. a golfer's pin waiting for review is an outstanding correction: one task per hole however many pins / reporters;
//      dismissing one of two keeps it, deciding the last closes it; a later pin re-opens the same task; an uncatalogued
//      course files nothing; ACCEPTING a pin re-validates the course (the "green not mapped" task it repairs closes)
//   L. several loops mapped and none assigned to the nines played: ONE blocking "nine not assigned" task for that
//      selection (instead of the blended-build task); it closes when every nine of the selection is assigned
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 integration 2 (Mapping Center x pins x structural holds x loop assignment)");
const cardJ = J("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const BLUE = TEES.find((t) => t.name === "Blue").holes;
const BRIS = J("worker/fixtures/osm/legend_bristlecone.json"), IRON = J("worker/fixtures/osm/ironwood_27.json");
const AT = { lat: 43.1141, lng: -88.3225 }, IAT = { lat: 43.1321, lng: -88.2806 };
let bris = BRIS.elements;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const la = Number(m?.[1]), ln = Number(m?.[2]); const nr = (c) => Math.abs(la - c.lat) < 0.02 && Math.abs(ln - c.lng) < 0.02;
      return new Response(JSON.stringify({ elements: nr(AT) ? bris : nr(IAT) ? IRON.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250)}.${(ipn++ % 250) + 1}`;
const call = async (p, { body, admin } = {}) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const until = async (f, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 40)); } };
const hm = (c, layout) => call(`/api/holemap?lat=${c.lat}&lng=${c.lng}&holes=18&cid=${c.id}${layout ? `&layout=${encodeURIComponent(layout)}` : ""}`).then((r) => r.j);
const flat = (l) => (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks)));
const tasksOf = async (c, status = "active") => flat((await call(`/api/admin/courses/mapcenter?status=${status}&id=${c.id}&limit=400`, { admin: true })).j);
const sig = (ts) => ts.map((t) => `${t.code}#${t.hole || 0}${t.layout ? "@" + t.layout : ""}`).sort().join(" ");
const find = async (c, code, hole = null, status = "active") => (await tasksOf(c, status)).find((t) => t.code === code && (t.hole || null) === hole) || null;
const waitTask = (c, code, hole = null, status = "active", pred = () => true) => until(async () => { const t = await find(c, code, hole, status); return t && pred(t) ? t : null; });
const detail = async (id) => (await call(`/api/admin/courses/mapcenter/task?id=${id}`, { admin: true })).j;
const geoM = (a, b) => Math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * Math.cos(a[0] * Math.PI / 180));
const move = (p, north, east) => [p[0] + north / 110540, p[1] + east / (111320 * Math.cos((p[0] * Math.PI) / 180))];
const ll = (p) => ({ lat: p[0], lng: p[1], src: "tap" });
const clone = (x) => JSON.parse(JSON.stringify(x));
const upB = (name, extra = {}) => cat("upsert", { name, where: "Hartland, WI", holes: BLUE, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...AT, ...extra }).then((c) => ({ ...c, ...AT }));

// the real map, to derive the defects from
const HEALTHY = await upB("Healthy Pines Golf Club"); const REAL = await hm(HEALTHY);
ok(REAL.available && REAL.holes.length === 18 && !REAL.holdHoles && (await tasksOf(HEALTHY)).length === 0, `setup: the real geometry fits its official card, nothing held, no task (${REAL.geoState})`);
const H = (n) => REAL.holes.find((h) => h.ref === n);

// ---------------------------------------------------------------- S. structural hold -> blocking task
{ const K = 7, els = clone(BRIS.elements), h0 = H(K); const w = els.find((e) => e.tags && e.tags.golf === "hole" && e.geometry && String(e.tags.ref) === String(K));
  const end = (e) => [e.center ? e.center.lat : e.geometry.reduce((s, p) => s + p.lat, 0) / e.geometry.length, e.center ? e.center.lon : e.geometry.reduce((s, p) => s + p.lon, 0) / e.geometry.length];
  const drop = new Set(els.filter((e) => e.tags && (((e.tags.golf === "green" || e.tags.golf === "pin") && e.geometry && geoM(end(e), h0.greenC) < 60) || (e.tags.golf === "tee" && (e.geometry || e.lat != null) && geoM(e.geometry ? end(e) : [e.lat, e.lon], h0.tee) < 80))).map((e) => `${e.type}/${e.id}`));
  w.geometry = w.geometry.slice().reverse(); if (Array.isArray(w.nodes)) w.nodes = w.nodes.slice().reverse();
  bris = els.filter((e) => !drop.has(`${e.type}/${e.id}`));
  // a golfer-created record: its scorecard is not an authority, so nothing is banked and each load is a fresh build
  const S = { ...(await cat("upsert", { name: "Reversed Seven Golf Club", where: "WI", holes: BLUE.map((h) => ({ num: h.num, par: h.par, si: h.si })), source: "round", ...AT })), ...AT };
  const m = await hm(S);
  ok(m.available && JSON.stringify(m.holdHoles) === `[${K}]`, `S: (setup) the worker holds hole ${K} for structure on the unverified map (${JSON.stringify(m.holdHoles)})`);
  const t = await waitTask(S, "reversed-suspect", K);
  ok(t && t.severity === "block" && /distances are withheld/.test(t.detail) && t.n === 1, `S: the held hole is a BLOCKING task for hole ${K} (${t && t.severity}: ${t && t.detail})`);
  await hm(S); const t2 = await waitTask(S, "reversed-suspect", K, "active", (x) => x.n === 2); const all = await tasksOf(S);
  ok(t2 && t2.id === t.id && all.filter((x) => x.hole === K && x.code === "reversed-suspect").length === 1, `S: met again it is the same task, counted twice, never a second one for the hole (${sig(all)})`);
  // an administrator's corrected map (the live build of a ground is cached, so the provider's own fix would arrive later)
  bris = BRIS.elements; await cat("savemap", { coordkey: `cid:${S.id}`, name: "admin", provenance: "admin", force: true, map: { available: true, holes: clone(REAL.holes), osmName: REAL.osmName } });
  const fixed = await hm(S);
  const r = await waitTask(S, "reversed-suspect", K, "resolved");
  ok(fixed.available && !fixed.holdHoles && r && r.id === t.id && r.resolvedBy === "system", `S: once a corrected map no longer shows it the task resolves by itself (${r && r.resolution})`);
}

// ---------------------------------------------------------------- P. golfer pins <-> tasks
{ const C = await upB("Pin Queue Golf Club"); const KEY = `cid:${C.id}`;
  // its saved map has no green on hole 5 (an administrator-made map with one thing wrong)
  const hs = clone(REAL.holes); const h5 = hs.find((h) => h.ref === 5); const g5 = H(5).greenC; h5.greenC = null; h5.green = null; h5.line = h5.line.slice(0, 1);
  await cat("savemap", { coordkey: KEY, name: "admin", provenance: "admin", force: true, map: { available: true, holes: hs, osmName: REAL.osmName } });
  await hm(C); const gm = await waitTask(C, "green-missing", 5);
  ok(gm, `P: (setup) the saved map's missing green on hole 5 is a task (${sig(await tasksOf(C))})`);
  const pin = (n, ends, extra = {}) => call("/api/savehole", { body: { ...AT, holeNum: n, par: BLUE[n - 1].par, courseName: "Pin Queue Golf Club", mapCourse: "Pin Queue Golf Club", holes: 18, courseId: C.id, ...(ends.tee ? { tee: ll(ends.tee) } : {}), ...(ends.green ? { green: ll(ends.green) } : {}), ...extra } });
  const queue = async () => (await call(`/api/admin/courses/suggestions?cid=${C.id}`, { admin: true })).j.suggestions || [];
  const decide = (id, action, reason, extra = {}) => call("/api/admin/courses/suggestion", { admin: true, body: { id, action, reason, ...extra } });
  const p1 = await pin(2, { green: move(H(2).greenC, 5, 2) });
  const t1 = await waitTask(C, "pin-suggestion", 2);
  ok(p1.j.pending === true && t1 && t1.severity === "review" && /a golfer's pin is waiting/.test(t1.detail), `P: a golfer's pin on hole 2 is an outstanding correction in the Mapping Center (${t1 && t1.detail})`);
  await pin(2, { green: move(H(2).greenC, 6, 2) }); // another golfer, the same spot: merged
  const t1b = await waitTask(C, "pin-suggestion", 2, "active", (x) => /2 golfers/.test(x.detail));
  await pin(2, { green: move(H(2).greenC, -40, 10) }); // a different spot: a second open pin on the hole
  const t1c = await waitTask(C, "pin-suggestion", 2, "active", (x) => /^2 golfer pins/.test(x.detail));
  const q = (await queue()).filter((x) => x.hole === 2);
  ok(t1b && t1c && t1c.id === t1.id && q.length === 2 && (await tasksOf(C)).filter((x) => x.code === "pin-suggestion").length === 1, `P: two pins and three reporters on one hole are still ONE task (${t1c && t1c.detail})`);
  const noR = await decide(q[0].id, "dismiss", "");
  const d1 = await decide(q[0].id, "dismiss", "not on the green (test)");
  const still = await find(C, "pin-suggestion", 2);
  ok(noR.status === 400 && d1.j.ok && still && still.id === t1.id && /a golfer's pin is waiting/.test(still.detail), "P: dismissing one of two pins keeps the task open for the other");
  const d2 = await decide(q[1].id, "dismiss", "also not on the green (test)");
  const done = await waitTask(C, "pin-suggestion", 2, "resolved");
  const hist = done ? (await detail(done.id)).history.map((x) => x.op) : [];
  ok(d2.j.ok && done && done.id === t1.id && done.resolvedBy === "system" && hist.includes("auto-resolved") && hist.includes("detected"), `P: deciding the last pin closes the task by itself, history kept (${hist.join(", ")})`);
  await pin(2, { green: move(H(2).greenC, 4, -3) });
  const re = await waitTask(C, "pin-suggestion", 2, "active", (x) => x.reopened === 1);
  ok(re && re.id === t1.id, "P: a later pin on the hole re-opens the same task");
  // an uncatalogued (typed) course: the pin may be queued, but no task exists for it anywhere
  const before = (await call("/api/admin/courses/mapcenter?status=active&limit=400", { admin: true })).j.counts.outstanding;
  const typed = await call("/api/savehole", { body: { lat: 45.1, lng: -89.1, holeNum: 1, par: 4, courseName: "Typed Meadow", mapCourse: "Typed Meadow", holes: 18, green: { lat: 45.103, lng: -89.1, src: "tap" } } });
  const after = (await call("/api/admin/courses/mapcenter?status=active&limit=400", { admin: true })).j.counts.outstanding;
  ok(typed.status === 200 && after === before, `P: a pin on an uncatalogued course files no task (${before} -> ${after})`);
  // ACCEPTING a pin re-validates the course: the golfer's green for hole 5 repairs the missing green
  const p5 = await pin(5, { green: g5 }); const t5 = await waitTask(C, "pin-suggestion", 5);
  const s5 = (await queue()).find((x) => x.hole === 5);
  ok(p5.j.pending === true && t5 && s5, `P: (setup) a golfer pins the missing green of hole 5 (${JSON.stringify(p5.j).slice(0, 120)})`);
  const acc = await decide(s5.id, "accept", "matches the aerial imagery (test)", s5.stale ? { acceptStale: true, cardRev: s5.now.cardRev, geoSig: s5.now.geoSig } : {});
  const gDone = await waitTask(C, "green-missing", 5, "resolved"), pDone = await waitTask(C, "pin-suggestion", 5, "resolved");
  const sv = await cat(`getmap?key=${encodeURIComponent(KEY)}`); const n5 = sv.map.holes.find((h) => h.ref === 5);
  ok(acc.j.ok && n5 && n5.greenC && geoM(n5.greenC, g5) < 3 && gDone && gDone.id === gm.id && gDone.resolvedBy === "system" && pDone, `P: accepting the pin applies it and re-validates the course: the "green not mapped" task and the pin task both close (${acc.status} ${JSON.stringify(acc.j).slice(0, 100)}; ${sig(await tasksOf(C))})`);
  const audit = (await cat(`adminactivity?key=${encodeURIComponent(KEY)}`)).activity || [];
  ok(audit.some((a) => a.op === "suggestion-accept") && audit.filter((a) => a.op === "suggestion-dismiss").length === 2, "P: every decision is in the course's audit trail");
}

// ---------------------------------------------------------------- L. loops mapped, none assigned -> one task
{ const nine = (name, par) => Array.from({ length: 9 }, (_, i) => ({ num: i + 1, par, si: i + 1, yards: 380, nine: name }));
  const holes = [...nine("Red", 4), ...nine("White", 4), ...nine("Blue", 4)];
  const C = { ...(await cat("upsert", { name: "Three Nines Golf Course", where: "Sussex, WI", ...IAT, holes, tees: [{ name: "White", holes }], source: "provider", coordSrc: "provider" })), ...IAT };
  const before = await hm(C, "n:red+white");
  ok(before.available && before.ambiguous && before.ambiguous.loopChoice === true && before.guidance === "withheld" && Array.isArray(before.loops) && before.loops.length === 3, `L: (setup) "Red + White" names no mapped loop: ambiguous and withheld, three loops listed (${before.ambiguous?.why})`);
  const t = await waitTask(C, "loop-unassigned"); const all = await tasksOf(C);
  ok(t && t.severity === "block" && t.layout === "n:red+white" && /3 loops are mapped/.test(t.detail) && !all.some((x) => x.code === "ambiguous-build"), `L: one blocking "nine not assigned to its loop" task for that selection, not a blended-build one (${sig(all)}: ${t && t.detail})`);
  const link = (n, loop) => call("/api/admin/courses/looplink", { admin: true, body: { id: C.id, nine: n, loop, reason: "checked against the club's course guide (test)" } });
  const a1 = await link("red", "birr"); const half = await find(C, "loop-unassigned");
  ok(a1.j.ok && half && half.id === t.id, "L: with only one of the two nines assigned the task stays open");
  const a2 = await link("white", "loop1"); const done = await waitTask(C, "loop-unassigned", null, "resolved");
  ok(a2.j.ok && done && done.id === t.id && done.resolvedBy === "system" && /assigned/.test(done.resolution || ""), `L: with every nine of the selection assigned it closes by itself (${done && done.resolution})`);
  const now = await hm(C, "n:red+white");
  await until(async () => !(await find(C, "loop-unassigned")));
  ok(now.available && !now.ambiguous && now.loopBy === "assigned" && !(await find(C, "loop-unassigned")), "L: the next golfer load is built from the assignment and does not file it again");
  const un = await call("/api/admin/courses/looplink", { admin: true, body: { id: C.id, nine: "white", remove: true, reason: "wrong loop (test)" } });
  const again = await hm(C, "n:red+white"); const re = await waitTask(C, "loop-unassigned", null, "active", (x) => x.reopened === 1);
  ok(un.j.ok && again.ambiguous && re && re.id === t.id, "L: the assignment removed, the next load meets the problem again and the same task re-opens");
}

console.log(`P12R3 integration 2: ${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
