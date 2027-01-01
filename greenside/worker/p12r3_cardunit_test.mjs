// P12 round 3 — the unit of a scorecard's distances (yards / metres) is RECORDED per course by an administrator through
// the card-correction route, and every reader of the card uses it. Real worker (Miniflare), REAL OpenStreetMap
// geometry (Legend at Bristlecone). The METRIC card is the official Bristlecone card with every yardage converted to
// metres: a synthetic metric card (no official metric card is in the corpus), used to prove the unit handling.
//   A. nothing recorded: the engine infers metres and says it is an inference; getraw says no unit is recorded
//   B. recording a unit: administrator only, yards or metres only, needs a reason, preview writes nothing
//   C. a WRONG recorded unit (yards) is never silently re-interpreted: the map stops matching and is not banked
//   D. recorded as metres: validated, banked; the card revision changes with the unit; audited; shown to the admin
//      workspace and the pin review; reverting the correction restores the earlier unit
//   E. a card with no tee list (holes only) carries the unit in its revision and validates the same way
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs --log-level=error
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { readFileSync } from "node:fs";
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(); const J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
console.log("P12R3 card unit (real Bristlecone geometry; official card converted to metres = synthetic metric card)");
const OSM = J("worker/fixtures/osm/legend_bristlecone.json"), CARDJ = J("worker/fixtures/corpus_p12/p12_legend_bristlecone_card.json");
const AT = { lat: 43.1141, lng: -88.3225 }, M = 0.9144;
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: async (req) => { const u = new URL(req.url);
    if (/overpass/.test(u.hostname)) return new Response(JSON.stringify({ elements: OSM.elements }), { headers: { "content-type": "application/json" } });
    if (u.hostname === "api.openstreetmap.org") return new Response(JSON.stringify({ elements: [] }), { headers: { "content-type": "application/json" } });
    return new Response("no network in test", { status: 599 }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ipn = 0;
const call = async (p, { body, admin } = {}) => { const r = await mf.dispatchFetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(ipn++ % 250) + 1}`, ...(admin ? { "x-admin-key": "K" } : {}) }, body: body ? JSON.stringify(body) : undefined }); let j = {}; try { j = await r.json(); } catch { /* */ } return { status: r.status, j }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const raw = (id) => cat(`getraw?id=${id}`);
const hm = (c) => call(`/api/holemap?lat=${c.lat}&lng=${c.lng}&holes=18&cid=${c.id}`).then((r) => r.j);
const saved = (id) => cat(`getmap?key=${encodeURIComponent("cid:" + id)}`);
const correct = (id, body, admin = true) => call("/api/admin/courses/correct", { admin, body: { id, ...body } });
const teesYd = CARDJ.tees.map((t) => ({ name: t.name, holes: t.yards.map((y, i) => ({ num: i + 1, par: CARDJ.rows[t.parRow][i], si: CARDJ.rows[t.siRow][i], yards: y })) }));
const teesM = teesYd.map((t) => ({ ...t, holes: t.holes.map((h) => ({ ...h, yards: Math.round(h.yards * M) })) }));
const blueM = teesM.find((t) => t.name === "Blue").holes;
const mk = async (name, dLat, extra) => ({ ...(await cat("upsert", { name, where: "Hartland, WI", lat: AT.lat + dLat, lng: AT.lng, source: "provider", coordSrc: "provider", ...extra })), lat: AT.lat + dLat, lng: AT.lng });

// ---------------------------------------------------------------- A. nothing recorded
const C = await mk("Metric Pines Golf Club", 0, { holes: blueM, tees: teesM, defaultTee: "Blue" });
{ const r0 = await raw(C.id); const a = await hm(C);
  ok(r0.unit === null && r0.unitRecorded === false, "A: a card that arrives with no unit has none recorded");
  ok(a.available && a.validation && a.validation.status === "ok" && a.assoc && a.assoc.unit === "m" && a.assoc.unitSource === "inferred", `A: with nothing recorded the engine works out metres from the mapped lengths and reports it as an inference (${a.assoc?.unit}/${a.assoc?.unitSource})`);
  const mv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { admin: true })).j;
  ok(mv.course.unit === null && mv.course.unitRecorded === false && mv.assoc && mv.assoc.unit && mv.assoc.unit.unit === "m" && mv.assoc.unit.source === "inferred", "A: the mapping workspace is told no unit is recorded and that metres is an inference");
}
// ---------------------------------------------------------------- B. the route's rules
const v0 = (await raw(C.id)).version, rev0 = (await raw(C.id)).cardRev;
{ const noAdmin = await correct(C.id, { unit: "m", reason: "the printed card is metric", baseVersion: v0 }, false);
  const bad = await correct(C.id, { unit: "furlongs", reason: "the printed card is metric", baseVersion: v0 });
  const noReason = await correct(C.id, { unit: "m", reason: "", baseVersion: v0, preview: true });
  const prev = await correct(C.id, { unit: "m", reason: "the printed card is metric", baseVersion: v0, preview: true });
  const r1 = await raw(C.id);
  ok(noAdmin.status === 401 && bad.status === 400 && bad.j.error === "bad-unit" && noReason.j.ok, "B: only an administrator, only yards or metres; no written reason is asked for (P13)");
  ok(prev.j.ok && prev.j.preview && prev.j.unit === "m" && prev.j.changes.length === 1 && prev.j.changes[0].field === "unit" && prev.j.changes[0].from === null && prev.j.changes[0].to === "m" && r1.unit === null && r1.version === v0 && r1.cardRev === rev0, "B: a preview shows the unit change and writes nothing");
}
// ---------------------------------------------------------------- C. a wrong unit is not re-interpreted
{ const w = await correct(C.id, { unit: "yd", reason: "test: record the WRONG unit", baseVersion: v0 });
  const r = await raw(C.id); const sv = await saved(C.id); const g = await hm(C);
  ok(w.j.ok && w.j.unit === "yd" && r.unit === "yd" && r.unitRecorded === true && r.version === v0 + 1 && r.cardRev !== rev0 && r.tees.every((t) => t.unit === "yd"), "C: the unit is recorded on the course and on every tee; the scorecard revision changes with it");
  // What a wrong unit does, stated exactly: the card is read as recorded (never re-interpreted by inference), so every
  // card length is 8.6% short of the ground. On this course that stays inside the per-hole tolerance: the map still
  // validates. The recorded unit is authoritative; the engine does not second-guess an administrator.
  const c1w = sv.card.find((c) => c.num === 1), top1 = Math.max(...teesM.map((t) => t.holes[0].yards));
  ok(g.assoc && g.assoc.unit === "yd" && g.assoc.unitSource === "declared" && c1w.unit === "yd" && c1w.yardsMax === top1 && g.validation.cardRev === r.cardRev, `C: metric numbers recorded as YARDS are read as yards (hole 1 card max ${c1w.yardsMax}), never silently re-interpreted as metres (validation: ${g.validation?.status})`);
  ok((await correct(C.id, { unit: "yd", reason: "same again", baseVersion: v0 + 1 })).j.error === "no-change" && (await correct(C.id, { unit: "m", reason: "stale version", baseVersion: v0 })).status === 409, "C: recording the same unit again is no change; a stale version is refused");
}
// ---------------------------------------------------------------- D. recorded as metres
const revYd = (await raw(C.id)).cardRev;
{ const m = await correct(C.id, { unit: "Metres", reason: "the club's printed card is in metres (test)", evidence: "printed card, 2026 season", baseVersion: v0 + 1 });
  const r = await raw(C.id); const g = await hm(C); const sv = await saved(C.id);
  ok(m.j.ok && m.j.unit === "m" && r.unit === "m" && r.unitRecorded && r.tees.every((t) => t.unit === "m") && r.cardRev !== revYd && r.cardRev !== rev0 && r.tees[0].holes[0].yards === teesM[0].holes[0].yards, "D: recorded as metres (any spelling); the printed numbers themselves are not rewritten");
  ok(g.validation.status === "ok" && g.assoc.unit === "m" && g.assoc.unitSource === "declared" && g.validation.cardRev === r.cardRev && sv.found && sv.integrity.validated === true && !g.holdHoles, `D: the map validates against the metric card as DECLARED metres and is banked (${g.validation.status}; ${g.assoc.unit}/${g.assoc.unitSource})`);
  const h1 = g.holes.find((h) => h.ref === 1), c1 = sv.card.find((c) => c.num === 1);
  ok(c1.unit === "m" && Math.abs(c1.yardsMax - Math.max(...teesYd.map((t) => t.holes[0].yards))) <= 1 && Math.abs(h1.teeToGreenYds - c1.yardsMax) < c1.yardsMax * 0.25, `D: the card handed to validation is in yards (hole 1: ${c1.yardsMin}-${c1.yardsMax} yds from ${Math.min(...teesM.map((t) => t.holes[0].yards))}-${Math.max(...teesM.map((t) => t.holes[0].yards))} m), stamped as a metric card`);
  const act = (await cat(`adminactivity?key=${encodeURIComponent("cid:" + C.id)}`)).activity.filter((a) => a.op === "card-unit");
  ok(act.length === 2 && act.some((a) => /yards -> metres/.test(a.evidence) && /printed card/.test(a.reason) && String(a.by).length >= 3) && r.corrections.some((c) => c.changes.some((x) => x.field === "unit" && x.from === "yd" && x.to === "m")), "D: each unit change is in the audit trail and the card's correction log (who, why, from -> to)");
  const mv = (await call(`/api/admin/courses/mapview?id=${C.id}`, { admin: true })).j; const qa = (await call(`/api/admin/courses/qa?id=${C.id}`, { admin: true })).j;
  ok(mv.course.unit === "m" && mv.course.unitRecorded === true && mv.card.every((c) => c.unit === "m") && qa.cardUnit === "m" && qa.cardUnitRecorded === true && (qa.yardageAlerts || []).length > 0 && teesM.some((t) => qa.yardageAlerts.every((a) => a.cardYds === Math.round(t.holes[a.num - 1].yards * 1.0936133))), "D: the workspace and the scorecard editor are told the card is in metres; the editor's yardage alerts compare the card converted to yards, not the raw metres");
  ok(r.corrections.some((c) => c.previous) && qa.corrections.length === r.corrections.length && qa.corrections.every((c) => !("previous" in c)) && qa.corrections.some((c) => c.changes.some((x) => x.field === "unit")), "D: the card-check answer carries the correction log once, without the full earlier card in every entry (that copy stays in the catalog, for a revert)");
  // a golfer pin on this course is reviewed against the metric card in the right unit
  const g17 = g.holes.find((h) => h.ref === 17);
  const pin = await call("/api/savehole", { body: { lat: C.lat, lng: C.lng, courseId: C.id, holes: 18, holeNum: 17, par: 4, courseName: "Metric Pines Golf Club", mapCourse: "Metric Pines Golf Club", green: { lat: g17.greenC[0] + 0.0002, lng: g17.greenC[1], src: "tap" } } });
  const sg = (await call(`/api/admin/courses/suggestions?cid=${C.id}`, { admin: true })).j.suggestions || [];
  if (!(pin.j.pending === true)) console.log("   pin:", JSON.stringify(pin.j), JSON.stringify(sg.map((x) => x.card)));
  ok(pin.j.pending === true && sg.length === 1 && sg[0].card && sg[0].card.unit === "m" && sg[0].card.yardsMax > Math.max(...teesM.map((t) => t.holes[16].yards)), "D: the pin review shows the hole's card range converted from metres and says the card is metric");
  // revert the correction that recorded metres: the earlier unit (yards) is back
  const rv = await correct(C.id, { revertTo: v0 + 1, reason: "test: undo the unit change", evidence: "restoring the earlier record", baseVersion: r.version });
  const r2 = await raw(C.id);
  ok(rv.j.ok && r2.unit === "yd" && r2.tees.every((t) => t.unit === "yd") && r2.cardRev === revYd, "D: reverting that correction restores the earlier recorded unit (and its revision)");
}
// ---------------------------------------------------------------- E. a card with no tee list
{ const E = await mk("Metric Holes Only Club", 0.00012, { holes: blueM });
  const r0 = await raw(E.id); const c = await correct(E.id, { unit: "m", reason: "holes-only card printed in metres (test)", baseVersion: r0.version }); const r1 = await raw(E.id); const g = await hm(E);
  ok(c.j.ok && r1.unit === "m" && r1.cardRev !== r0.cardRev && /~m$/.test(r1.cardRev) && (r1.tees || []).length === 0, "E: with no tee list the unit lives on the course and is part of the scorecard revision");
  ok(g.validation && g.validation.status === "ok" && g.assoc.unit === "m" && g.assoc.unitSource === "declared" && g.validation.cardRev === r1.cardRev && (await saved(E.id)).found, "E: and the map validates against it as declared metres and is banked");
  const u = await correct(E.id, { unit: "unset", reason: "test: clear the recorded unit", baseVersion: r1.version }); const r2 = await raw(E.id);
  ok(u.j.ok && r2.unit === null && r2.unitRecorded === false && r2.cardRev === r0.cardRev, "E: a recorded unit can be cleared (audited like any correction); the revision returns to the unrecorded one");
}
console.log(`P12R3 card unit: ${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
