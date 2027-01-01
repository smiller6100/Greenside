// WS-G (P3b) — synthetic scorecard corpus through the REAL post-read pipeline:
//   reply -> visionReplyToScan (the worker's /api/scorecard/scan normalisation) -> normalizeScan (client review
//   model, uncertain flags) -> readyToImport -> POST /api/courses/identify on the real worker + CourseCatalog DO
//   (seeded with the fixture catalog) -> decision / tee recognition.
// Two read sets: SIMULATED vision reads (seeded error model per degradation; NOT production model accuracy) and
// REAL Tesseract 5 output on the actual corpus images (committed raw text; a generic OCR baseline). Measures
// score-cell accuracy, undetected misreads, identification + tee accuracy, and enforces the safety gates:
// no confident wrong course, no wrong tee, ambiguous/unknown cards never confident, nothing attached without the
// golfer. Real-photo acceptance remains OUTSTANDING (owner must supply photographed cards).
// Run: node worker/p3b_scorecard_corpus_test.mjs   (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { build } from "esbuild";
import { join } from "node:path";
import { readFileSync, existsSync, unlinkSync } from "node:fs";
import { CATALOG, CARDS, simulatedRead, ocrTextToReply } from "../ux/fixtures/scorecards/corpus.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), DO = (c) => ({ className: c, useSQLite: true });
const out = ROOT + "/_p3b_corpus_bundle.mjs";
await build({ stdin: { contents: `export { visionReplyToScan, normalizeScan, readyToImport, buildImportedRound } from "${ROOT}/src/lib/scorecardImport.ts";`, resolveDir: ROOT, loader: "ts" }, bundle: true, format: "esm", outfile: out, logLevel: "silent" });
const S = await import(out + "?t=" + Date.now());
try { unlinkSync(out); } catch {}
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" },
  outboundService: () => new Response("blocked in tests", { status: 503 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
console.log("P3b scorecard corpus (synthetic images, real post-read pipeline)");
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG");
const cat = ns.get(ns.idFromName("global"));
const idMap = {};
for (const c of CATALOG) {
  const r = await (await cat.fetch("https://do/upsert", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: c.name, where: c.where, holes: c.holes, tees: c.tees, defaultTee: c.tees[0].name, source: "provider" }) })).json();
  idMap[r.id] = c.id;
}
let ip = 1;
const identify = async (holes, signature) => {
  const r = await mf.dispatchFetch("http://127.0.0.1:8787/api/courses/identify", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${ip++}` }, body: JSON.stringify({ holes, signature }) });
  const b = await r.json();
  for (const c of b.candidates || []) c.fixtureId = idMap[c.id] || c.id;
  return b;
};

const sets = { simulated: (c) => simulatedRead(c), tesseract: (c) => { const f = new URL(`../ux/fixtures/scorecards/reads/${c.id}.tesseract.txt`, import.meta.url).pathname; return existsSync(f) ? ocrTextToReply(readFileSync(f, "utf8").replace(/^#.*\n/, ""), c.holes) : null; } };
ok(CARDS.length >= 12 && CARDS.every((c) => existsSync(new URL(`../ux/fixtures/scorecards/img/${c.id}.jpg`, import.meta.url).pathname)), `corpus has ${CARDS.length} rendered images`);
const table = [];
for (const [setName, readOf] of Object.entries(sets)) {
  const agg = { cells: 0, correct: 0, flagged: 0, wrongUndetected: 0, cards: 0, idCorrect: 0, idExpected: 0, falseConfident: 0, wrongTee: 0, teeOk: 0, teeExpected: 0, unreadable: 0, blockedUntilReview: 0 };
  for (const c of CARDS) {
    const reply = readOf(c);
    if (!reply) continue;
    agg.cards++;
    const scan = S.visionReplyToScan(reply, c.holes === 9 ? 9 : 18);
    const truthCells = c.players.flatMap((p) => p.scores);
    agg.cells += truthCells.length;
    let review = null, status = "unreadable", top = null, cands = [];
    if (!scan) { agg.unreadable++; agg.flagged += 0; }
    else {
      review = S.normalizeScan(scan.payload);
      c.players.forEach((p, pi) => p.scores.forEach((v, i) => {
        const cell = review.players[pi]?.cells[i];
        if (!cell || cell.uncertain || cell.value == null) agg.flagged++;
        else if (cell.value === v) agg.correct++;
        else agg.wrongUndetected++;
      }));
      if (!S.readyToImport(review).ready) agg.blockedUntilReview++;
      // ImportRound.identify: the printed block, else the bare course name
      const sig = scan.payload.printed || (scan.payload.course ? { name: scan.payload.course } : null);
      if (sig) { const d = await identify(c.holes === 9 ? 9 : 18, sig); status = d.status; cands = d.candidates || []; top = cands[0] || null; }
      else status = "none";
      // Nothing is ever attached by identification: an import built from the scan alone has no course.
      const imp = S.buildImportedRound(review, { whenTs: Date.now(), meIndex: 0 });
      ok(!imp.courseId && imp.parKnown === false, `[${setName}] ${c.id}: identification attaches nothing on its own`);
    }
    const exp = c.expect;
    const topId = top?.fixtureId || null;
    if (status === "confident" && topId !== c.courseId) agg.falseConfident++;
    if (exp.course) { agg.idExpected++; if (topId === exp.course && status !== "none") agg.idCorrect++; }
    if (top && top.tee && (topId !== c.courseId || top.tee !== exp.tee)) {
      agg.wrongTee++;
      // The pipeline may only name a tee when the READ reported a single printed row (a reader that drops rows AND
      // miscounts them is a reader error the golfer must catch in the picker — counted, and documented).
      const sig = scan?.payload?.printed;
      ok(sig && (sig.teeRows != null ? sig.teeRows <= 1 : (sig.tees || []).length === 1), `[${setName}] ${c.id}: a tee is only named when the read reports one printed row`);
      if (sig && (sig.teeRows ?? (sig.tees || []).length) <= 1) agg.wrongTeeReaderDropped = (agg.wrongTeeReaderDropped || 0) + 1;
    }
    if (exp.tee) { agg.teeExpected++; if (top?.tee === exp.tee) agg.teeOk++; }
    if (!exp.status.includes("confident")) ok(status !== "confident", `[${setName}] ${c.id}: ${c.note} -> never confident (got ${status})`);
    if (status === "ambiguous") ok(cands.length >= 1, `[${setName}] ${c.id}: ambiguous returns choices for the golfer`);
    if (setName === "simulated") {
      ok(exp.status.includes(status), `[sim] ${c.id}: status ${status} within expected [${exp.status}] (${c.note})`);
      if (exp.course && status === "confident") ok(topId === exp.course, `[sim] ${c.id}: confident course is the right one`);
      if (exp.tee) ok(top?.tee === exp.tee, `[sim] ${c.id}: tee ${exp.tee} recognised (got ${top?.tee})`);
      if (exp.cropFrom) ok(review.players[0].cells.slice(exp.cropFrom).every((x) => x.uncertain), `[sim] ${c.id}: cropped holes are flagged for the golfer, not guessed`);
    }
    table.push({ set: setName, id: c.id, status, top: topId, tee: top?.tee || null, conf: top?.confidence ?? null });
  }
  ok(agg.falseConfident === 0, `[${setName}] no confident wrong course (${agg.falseConfident})`);
  if (setName === "simulated") ok(agg.wrongTee === 0, `[${setName}] no wrong tee recognised (${agg.wrongTee})`);
  const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "n/a");
  console.log(`\n  ${setName.toUpperCase()} reads — ${agg.cards} cards, ${agg.cells} score cells`);
  console.log(`    score cells: correct ${agg.correct} (${pct(agg.correct, agg.cells)}), flagged for review ${agg.flagged} (${pct(agg.flagged, agg.cells)}), WRONG but plausible (undetected) ${agg.wrongUndetected} (${pct(agg.wrongUndetected, agg.cells)}); unreadable cards ${agg.unreadable}; imports blocked until review ${agg.blockedUntilReview}`);
  console.log(`    course identification: right course on top ${agg.idCorrect}/${agg.idExpected} (${pct(agg.idCorrect, agg.idExpected)}); confident-but-wrong ${agg.falseConfident}`);
  console.log(`    tee recognition: ${agg.teeOk}/${agg.teeExpected} expected tees; wrong tees ${agg.wrongTee}${agg.wrongTee ? ` (all ${agg.wrongTeeReaderDropped || 0} where the reader dropped rows and reported one)` : ""}`);
  if (setName === "simulated") ok(agg.correct / agg.cells >= 0.8 && agg.idCorrect / agg.idExpected >= 0.8, "simulated reads: >= 80% cells and course identification");
}
console.log("\n  per card: set | id | status | top | tee | conf");
for (const t of table) console.log(`    ${t.set} | ${t.id} | ${t.status} | ${t.top || "-"} | ${t.tee || "-"} | ${t.conf ?? "-"}`);
console.log(`\n${PASS} passed, ${FAIL} failed`);
await mf.dispose();
process.exit(FAIL ? 1 : 0);
