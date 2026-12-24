// GAP 1(d) — identity model: round snapshots, Mapping Center tasks and golfer pin suggestions record the scorecard
// revision and the geometry signature they were made against.
//   A. Mapping Center store (module on in-memory SQLite): columns are added to a table created by an earlier build
//      (add-column-if-missing), an earlier task reads "not recorded"; a task records the pair it was raised against,
//      last seen against and closed against; a re-raised task takes the new pair; every history entry carries its pair;
//      an outage report (no map seen) never invents a geometry signature; catalog-held tasks use the catalog's pair
//   B. the real worker (miniflare, real Bristlecone OSM fixture + official card):
//      - a production round at a catalog course records `mapRef` (course id, scorecard revision, geometry signature of
//        the map the catalog held) once; later map changes do not rewrite it; no public route can write it
//      - a typed (uncatalogued) course records nothing; a round started during a provider outage records the scorecard
//        revision with no geometry signature
//      - the golfer's task for a broken stored map carries the pair, and the pair it was closed against after the fix
//      - a dismissed golfer pin records what it was made against and what the map was when the decision was taken
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
//        npx esbuild worker/mapCenter.ts --bundle --format=esm --outfile=mapcenter_bundle.mjs --log-level=error
//        npx esbuild src/lib/holeAssoc.ts --bundle --format=esm --outfile=assoc_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
const emit = process.emitWarning; process.emitWarning = (w, ...a) => (String(w).includes("SQLite") ? undefined : emit.call(process, w, ...a));
const { DatabaseSync } = await import("node:sqlite");
const ROOT = process.cwd(); const JF = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const MC = await import(join(ROOT, "mapcenter_bundle.mjs")); const ENG = await import(join(ROOT, "assoc_bundle.mjs"));
const { mcInit, mcApply, mcDirect, mapCenterDO, buildReport } = MC; const { geoSigOf, cardRevOf } = ENG;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("A. Mapping Center store");
{ const db = new DatabaseSync(":memory:");
  const sql = { exec: (q, ...a) => { const st = db.prepare(q); const rows = /^\s*(SELECT|WITH|PRAGMA)/i.test(q) ? st.all(...a) : (st.run(...a), []); return { toArray: () => rows.map((r) => ({ ...r })) }; } };
  // the tables exactly as the build before this one created them, with one task and its history already in them
  sql.exec(`CREATE TABLE mc_task (id INTEGER PRIMARY KEY AUTOINCREMENT, cid TEXT NOT NULL, layout TEXT NOT NULL DEFAULT '', hole INTEGER NOT NULL DEFAULT 0, code TEXT NOT NULL,
    severity TEXT, detail TEXT, status TEXT NOT NULL DEFAULT 'open', assignee TEXT, first_at INTEGER, last_at INTEGER, n INTEGER DEFAULT 0, days INTEGER DEFAULT 0, last_day TEXT,
    resolved_at INTEGER, resolved_by TEXT, resolution TEXT, reopened INTEGER DEFAULT 0, retry_n INTEGER DEFAULT 0, retry_at INTEGER, src TEXT, UNIQUE (cid, layout, hole, code))`);
  sql.exec("CREATE TABLE mc_log (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, at INTEGER, by_txt TEXT, op TEXT, reason TEXT)");
  const T0 = Date.UTC(2026, 5, 1, 12);
  sql.exec("INSERT INTO mc_task (cid,layout,hole,code,severity,detail,status,first_at,last_at,src) VALUES ('c_old00000001','',4,'hole-fails-card','review','hole 4 is too short','open',?,?,'golfer')", T0, T0);
  sql.exec("INSERT INTO mc_log (task,at,by_txt,op,reason) VALUES (1,?,'system','detected','hole 4 is too short')", T0);
  const cols = (t) => sql.exec(`PRAGMA table_info(${t})`).toArray().map((r) => r.name);
  ok(!cols("mc_task").includes("card_rev") && !cols("mc_log").includes("geo_sig"), "an earlier build's tables have no revision columns");
  mcInit(sql); mcInit(sql);
  ok(["card_rev", "geo_sig", "last_card_rev", "last_geo_sig", "resolved_card_rev", "resolved_geo_sig", "rev_at"].every((c) => cols("mc_task").includes(c)), "mc_task gains the columns (add-column-if-missing; running it twice is harmless)");
  ok(["card_rev", "geo_sig", "rev"].every((c) => cols("mc_log").includes(c)), "mc_log gains the columns");
  let now = { cardRev: "c18-cat1", geoSig: "g18-cat1" };
  const courses = new Map([["c_old00000001", { id: "c_old00000001", name: "Old", where: "x", ok: true }], ["c_new00000001", { id: "c_new00000001", name: "New", where: "x", ok: true }]]);
  const host = { env: {}, course: (c) => courses.get(c) || null, located: () => true, rev: () => ({ ...now }) };
  const DOc = async (b) => (await mapCenterDO(sql, host, b, () => {})).json();
  const task = async (id) => (await DOc({ op: "get", id }));
  const t1 = await task(1);
  ok(t1.ok && t1.task.against === null && t1.history.length === 1 && t1.history[0].against === null, "the earlier task and its history read as not recorded (null), never as a guessed revision");

  const basis = (o = {}) => ({ map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs: [1, 2, 3, 4, 5, 6, 7, 8, 9], ...o });
  const rep = (issues, rev, o = {}) => ({ cid: "c_new00000001", layout: null, src: "golfer", basis: basis(o), issues, ...(rev ? { rev } : {}) });
  const ISS = [{ code: "hole-fails-card", severity: "review", hole: 7, detail: "hole 7 measures 240 yds against a 410 yd card" }];
  const A = { cardRev: "c18-aaaa", geoSig: "g18-1111" }, B = { cardRev: "c18-aaaa", geoSig: "g18-2222" }, C = { cardRev: "c18-bbbb", geoSig: "g18-3333" }, D = { cardRev: "c18-bbbb", geoSig: "g18-4444" };
  const r1 = mcApply(sql, host, rep(ISS, A), T0 + 1000);
  const id = Number(sql.exec("SELECT id FROM mc_task WHERE cid = 'c_new00000001' AND code = 'hole-fails-card'").toArray()[0].id);
  let t = await task(id);
  ok(r1.created === 1 && same(t.task.against, { raised: A, last: A, closed: null }), `a new task records the pair it was raised against (${JSON.stringify(t.task.against)})`);
  ok(same(t.history[0].against, A) && t.history[0].op === "detected", "its first history entry carries the same pair");
  mcApply(sql, host, rep(ISS, B), T0 + 2000); t = await task(id);
  ok(same(t.task.against, { raised: A, last: B, closed: null }), "met again on a changed map: raised stays, last seen moves to the new geometry signature");
  mcApply(sql, host, rep([], C), T0 + 3000); t = await task(id);
  ok(t.task.status === "resolved" && same(t.task.against, { raised: A, last: B, closed: C }), `closed on positive evidence: the pair it was closed against is recorded (${JSON.stringify(t.task.against.closed)})`);
  ok(t.history[0].op === "auto-resolved" && same(t.history[0].against, C), "the closing history entry carries that pair");
  mcApply(sql, host, rep(ISS, D), T0 + 4000); t = await task(id);
  ok(t.task.status === "open" && t.task.reopened === 1 && same(t.task.against, { raised: D, last: D, closed: null }), "re-raised: the task now records the pair it was re-raised against, and the closed pair is cleared");
  ok(t.history.map((h) => h.op).join(",") === "reopened,auto-resolved,detected" && same(t.history.map((h) => h.against), [D, C, A]), "the history keeps all three pairs, newest first");
  // an outage report saw no map: it must not write a geometry signature of its own
  mcApply(sql, host, { cid: "c_new00000001", layout: null, src: "golfer", basis: basis({ map: false, outage: true, card: false, refs: [] }), issues: [{ code: "provider-outage", severity: "info", hole: 0, detail: "no geometry source could be reached" }], rev: { cardRev: "c18-bbbb", geoSig: null } }, T0 + 5000);
  const og = await task(Number(sql.exec("SELECT id FROM mc_task WHERE code = 'provider-outage'").toArray()[0].id)); t = await task(id);
  ok(same(og.task.against.raised, now) && same(t.task.against.last, D), "an outage task records what the catalog holds (it saw no map); the other task's last-seen pair is untouched");
  // an administrator closes a task: the catalog's current pair
  now = { cardRev: "c18-cccc", geoSig: "g18-5555" };
  const act = await DOc({ op: "act", id, action: "dismiss", by: "admin:sam", reason: "temporary green in play" }); t = await task(id);
  ok(act.ok && t.task.status === "dismissed" && same(t.task.against.closed, now) && same(t.history[0].against, now), "an administrator's dismissal records the pair the catalog held at that moment");
  // a catalog-held (direct) task
  const d = mcDirect(sql, host, "c_new00000001", "card-conflict", [{ layout: null, hole: 0, severity: "review", detail: "the scorecard on record is in question" }], "", T0 + 6000);
  const dt = await task(Number(sql.exec("SELECT id FROM mc_task WHERE code = 'card-conflict'").toArray()[0].id));
  ok(d.created === 1 && same(dt.task.against.raised, now), "a catalog-held task (scorecard conflict) records the catalog's pair");
  // malformed revision text is not stored
  mcApply(sql, host, { ...rep([{ code: "tee-missing", severity: "review", hole: 3, detail: "no tee" }], { cardRev: "<script>", geoSig: "x".repeat(200) }) }, T0 + 7000);
  const bad = await task(Number(sql.exec("SELECT id FROM mc_task WHERE code = 'tee-missing'").toArray()[0].id));
  ok(same(bad.task.against.raised, { cardRev: null, geoSig: null }), "revision text that is not a revision is stored as null");
  // buildReport computes the signature from the map in hand
  const holes = [{ ref: 1, par: 4, tee: [43, -88], greenC: [43.003, -88], line: [[43, -88], [43.003, -88]] }];
  const br = buildReport({ cid: "c_new00000001", layout: null, src: "golfer", map: { available: true, holes }, card: null, cardState: "absent", cardRev: "c18-zzzz" });
  ok(br.rev.cardRev === "c18-zzzz" && br.rev.geoSig === geoSigOf(holes) && /^g1-/.test(br.rev.geoSig), `a report carries the scorecard revision it was given and the signature of the map it judged (${br.rev.geoSig})`);
  ok(buildReport({ cid: "c_new00000001", layout: null, src: "golfer", map: { available: false, reason: "provider-unavailable" }, card: null, cardState: "absent", cardRev: null }).rev.geoSig === null, "no map in hand: no geometry signature");
}

console.log("B. the real worker");
const cardJ = JF("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const TEES = cardJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: cardJ.rows[t.parRow][i], si: cardJ.rows[t.siRow][i], yards: y })) }));
const HOLES = TEES.find((t) => t.name === "Blue").holes;
const OSM = JF("worker/fixtures/osm/legend_bristlecone.json");
const AT = { lat: 43.1141, lng: -88.3225 };
let down = false;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: process.env.GAP1_BUNDLE || join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) { if (down) return new Response("down", { status: 504 }); const body = decodeURIComponent(await req.text().catch(() => "")); const m = /around:\d+,(-?[\d.]+),(-?[\d.]+)/.exec(body); const near = m && Math.abs(Number(m[1]) - AT.lat) < 0.06 && Math.abs(Number(m[2]) - AT.lng) < 0.08; return new Response(JSON.stringify({ elements: near ? OSM.elements : [] }), { headers: { "content-type": "application/json" } }); }
    if (u.hostname === "api.openstreetmap.org") return down ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ipn = 0; const fip = () => `198.51.${100 + Math.floor(ipn / 250)}.${(ipn++ % 250) + 1}`;
const call = async (p, { body, admin, method } = {}) => { const r = await mf.dispatchFetch(base + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", "cf-connecting-ip": fip(), ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* */ } return { s: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const rns = await mf.getDurableObjectNamespace("GOLF_ROUND"); const RD = (code) => rns.get(rns.idFromName(code));
const until = async (f, ms = 10000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await new Promise((r) => setTimeout(r, 50)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = (name, at) => cat("upsert", { name, where: "Hartland, WI", holes: HOLES, tees: TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", ...at });
const round = (c, at, extra = {}) => call("/api/round", { body: { name: "Saturday", courseName: c.name, ...(c.id ? { courseId: c.id } : {}), lat: at.lat, lng: at.lng, teeName: "Blue", players: [{ id: "p1", name: "Sam", hcp: 10 }], course: HOLES, formats: { net: true }, handicapMode: "full", ...extra } });
const state = async (code) => (await call(`/api/round/${code}`)).j;
const saved = (c) => cat(`getmap?${new URLSearchParams({ key: `cid:${c.id}` })}`);
const tasksOf = async (c, status = "active") => { const r = (await call(`/api/admin/courses/mapcenter?status=${status}&id=${c.id}&limit=400`, { admin: true })).j; return (r.courses || []).flatMap((x) => x.layouts.flatMap((l) => l.holes.flatMap((h) => h.tasks))); };

const HOME = await up("Identity Links", AT);
const CARD_REV = cardRevOf(HOLES, TEES);
{ // round snapshot
  const r = await round(HOME, AT); const code = r.j.code;
  const st = await until(async () => { const s = await state(code); return s && s.mapRef ? s : null; });
  const sv = await until(async () => { const s = await saved(HOME); return s.found ? s : null; });
  ok(!!st && !!sv, "a production round at a catalog course gets its map reference, and the map is banked");
  const ref = st ? st.mapRef : {};
  ok(ref.cid === HOME.id && ref.layout === null, `the round records the course id it was checked against (${ref.cid})`);
  ok(ref.cardRev === CARD_REV && ref.cardRev === sv.cardRev, `…the scorecard revision (${ref.cardRev}; the catalog's is ${sv && sv.cardRev})`);
  ok(ref.geoSig === geoSigOf(sv.map.holes) && /^g18-/.test(ref.geoSig), `…and the geometry signature of the map the catalog held (${ref.geoSig})`);
  ok(ref.source === "live" && ref.verified === false && Number.isInteger(ref.at), `…with where that map came from (${ref.source})`);
  // the map changes afterwards (an administrator moves a green): the finished round still says what it was made against
  const h9 = sv.map.holes.find((h) => h.ref === 9);
  const pin = await call("/api/savehole", { admin: true, body: { lat: AT.lat, lng: AT.lng, holeNum: 9, par: HOLES[8].par, courseName: HOME.name, mapCourse: HOME.name, holes: 18, courseId: HOME.id, green: { lat: h9.greenC[0] + 0.00003, lng: h9.greenC[1], src: "tap" }, reason: "test: hole 9 green nudged" } });
  const sv2 = await saved(HOME);
  ok(pin.j && pin.j.ok && geoSigOf(sv2.map.holes) !== ref.geoSig, "the course's map is then changed by an administrator");
  const again = await (await RD(code).fetch("https://do/mapref", { method: "POST", body: JSON.stringify({ cid: HOME.id, cardRev: "c18-other", geoSig: geoSigOf(sv2.map.holes), source: "saved" }) })).json();
  ok(again.recorded === false && same((await state(code)).mapRef, ref), "the round's reference is written once: a later call does not rewrite it");
  const pub = await call(`/api/round/${code}/mapref`, { body: { cid: HOME.id, cardRev: "c18-evil", geoSig: "g18-evil" } });
  ok(pub.s === 404 && same((await state(code)).mapRef, ref), `no public route reaches it (${pub.s})`);
  // a new round now records the new geometry
  const r2 = await round(HOME, AT); const st2 = await until(async () => { const s = await state(r2.j.code); return s && s.mapRef ? s : null; });
  ok(!!st2 && st2.mapRef.geoSig === geoSigOf(sv2.map.holes) && st2.mapRef.source === "saved" && st2.mapRef.cardRev === CARD_REV, "a round created after the change records the new geometry signature (from the saved map)");
  // typed course: nothing
  const r3 = await round({ name: "Somewhere Typed Golf" }, { lat: 44.9, lng: -90.9 }); await sleep(1500);
  ok(r3.j.code && (await state(r3.j.code)).mapRef === undefined, "a typed (uncatalogued) course records no reference");
  // provider outage at a course with no banked map
  down = true; const DOWNC = await up("Outage Valley", { lat: 46.1, lng: -92.2 });
  const r4 = await round(DOWNC, { lat: 46.1, lng: -92.2 }); const st4 = await until(async () => { const s = await state(r4.j.code); return s && s.mapRef ? s : null; }, 15000);
  ok(!!st4 && st4.mapRef.cid === DOWNC.id && st4.mapRef.cardRev === CARD_REV && st4.mapRef.geoSig === null && st4.mapRef.source === "none", `during a provider outage the round records the scorecard revision and no geometry signature (${JSON.stringify(st4 && st4.mapRef)})`);
  down = false;
}
{ // a golfer's task through the real path: a stored map with a broken hole, then repaired
  const BRK = await up("Broken Seven Links", { lat: AT.lat + 0.0003, lng: AT.lng });
  await call("/api/holemap", { body: { lat: AT.lat + 0.0003, lng: AT.lng, holes: 18, courseId: BRK.id } });
  const sv = await until(async () => { const s = await saved(BRK); return s.found ? s : null; });
  const good = JSON.parse(JSON.stringify(sv.map)); const broken = JSON.parse(JSON.stringify(sv.map));
  const h7 = broken.holes.find((h) => h.ref === 7); const a = h7.tee, b = h7.greenC; h7.greenC = [a[0] + (b[0] - a[0]) * 0.3, a[1] + (b[1] - a[1]) * 0.3]; h7.line = [a, h7.greenC]; h7.green = null;
  const key = `cid:${BRK.id}`;
  const w1 = await cat("savemap", { coordkey: key, name: "admin", map: broken, admin: true, by: "admin:test", reason: "test: break hole 7", force: true });
  await cat("mc", { op: "revalidate", cid: BRK.id });
  await call("/api/holemap", { body: { lat: AT.lat + 0.0003, lng: AT.lng, holes: 18, courseId: BRK.id } });
  const t1 = await until(async () => { const t = (await tasksOf(BRK)).filter((x) => x.hole === 7); return t.length ? t : null; });
  const svB = await saved(BRK);
  ok(!!t1 && t1.length >= 1, `a broken stored hole is filed as a task (${JSON.stringify((t1 || []).map((x) => x.code))}; savemap ${JSON.stringify(w1).slice(0, 80)})`);
  const want = { cardRev: CARD_REV, geoSig: geoSigOf(svB.map.holes) };
  ok(!!t1 && t1.every((x) => x.against && same(x.against.raised, want) && x.against.closed === null), `the task records the scorecard revision and geometry signature it was raised against (${JSON.stringify(t1 && t1[0] && t1[0].against && t1[0].against.raised)})`);
  await cat("savemap", { coordkey: key, name: "admin", map: good, admin: true, by: "admin:test", reason: "test: repair hole 7", force: true });
  await cat("mc", { op: "revalidate", cid: BRK.id });
  await call("/api/holemap", { body: { lat: AT.lat + 0.0003, lng: AT.lng, holes: 18, courseId: BRK.id } });
  const ids = new Set((t1 || []).map((x) => x.id));
  const t2 = await until(async () => { const t = (await tasksOf(BRK, "resolved")).filter((x) => ids.has(x.id)); return t.length === ids.size && ids.size ? t : null; });
  const svG = await saved(BRK); const wantG = { cardRev: CARD_REV, geoSig: geoSigOf(svG.map.holes) };
  ok(!!t2 && wantG.geoSig !== want.geoSig && t2.every((x) => same(x.against.raised, want) && same(x.against.closed, wantG)), `after the repair the task is closed, and says which geometry it was closed against (${JSON.stringify(t2 && t2[0] && t2[0].against)})`);
}
{ // golfer pin: decision revisions
  const sv = await saved(HOME); const h2 = sv.map.holes.find((h) => h.ref === 2);
  const f = await call("/api/savehole", { body: { lat: AT.lat, lng: AT.lng, holeNum: 2, par: HOLES[1].par, courseName: HOME.name, mapCourse: HOME.name, holes: 18, courseId: HOME.id, green: { lat: h2.greenC[0] - 0.00004, lng: h2.greenC[1] + 0.00002, src: "tap" } } });
  const q = (await call(`/api/admin/courses/suggestions?cid=${HOME.id}`, { admin: true })).j; const sg = (q.suggestions || [])[0];
  const made = { cardRev: CARD_REV, geoSig: geoSigOf(sv.map.holes) };
  ok(f.j && f.j.filed === true && !!sg && same(sg.bound, made), `a golfer's pin records what it was made against (${JSON.stringify(sg && sg.bound)})`);
  // the map changes before the administrator decides
  const h5 = sv.map.holes.find((h) => h.ref === 5);
  await call("/api/savehole", { admin: true, body: { lat: AT.lat, lng: AT.lng, holeNum: 5, par: HOLES[4].par, courseName: HOME.name, mapCourse: HOME.name, holes: 18, courseId: HOME.id, green: { lat: h5.greenC[0] + 0.00003, lng: h5.greenC[1], src: "tap" }, reason: "test: hole 5 green nudged" } });
  const sv2 = await saved(HOME); const decided = { cardRev: CARD_REV, geoSig: geoSigOf(sv2.map.holes) };
  const dz = await call("/api/admin/courses/suggestion", { admin: true, body: { id: sg.id, action: "dismiss", reason: "temporary green in play" } });
  const dec = ((await cat(`suggestions?status=decided&cid=${HOME.id}`)).decided || []).find((x) => x.id === sg.id);
  ok(dz.j && dz.j.ok && decided.geoSig !== made.geoSig && !!dec && dec.status === "dismissed" && same(dec.madeAgainst, made) && same(dec.decidedAgainst, decided), `the decision records the pair the map stood at when it was taken (${JSON.stringify(dec)})`);
}
await mf.dispose();
console.log(`gap1_identity_test: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
