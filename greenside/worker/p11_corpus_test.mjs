// P11 — real-course regression corpus. Each corpus card (worker/fixtures/corpus/*.json) is transcribed by hand from
// the course's OFFICIAL printed scorecard; expected results are the printed values, never GS2 conversion output.
//   1  Transcription integrity: every row's hole values add up to the card's printed OUT / IN / TOT; every handicap
//      row is a permutation of 1..18. (A transcription slip fails here.)
//   2  The production Brandybrook record (photo scan, worker/fixtures/p11_brandybrook_scan.json) compared hole by hole
//      with the official card: the par holes that differ, the stroke-index row, and the tees.
//   3  Admin card replacement through the REAL route: the official card replaces the defective record with per-tee
//      par/SI/rating/slope intact; evidence required; a card with row-label tees or missing par is refused; the full
//      previous card is kept in the correction log; a round recorded BEFORE the correction keeps its own snapshot.
// Run: node worker/p11_corpus_test.mjs (needs worker_bundle.mjs, card_sanitize_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
import { readFileSync, readdirSync } from "node:fs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const { sanitizeCard } = await import(join(ROOT, "card_sanitize_bundle.mjs"));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
console.log("P11 real-course corpus");

// ---- 1. transcription integrity (all corpus cards) ----
const DIR = join(ROOT, "worker/fixtures/corpus");
const cards = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => ({ f, c: JSON.parse(readFileSync(join(DIR, f), "utf8")) }));
ok(cards.length >= 1, `corpus has cards (${cards.length})`);
for (const { f, c } of cards) {
  const N = c.holesCount;
  for (const [k, r] of Object.entries(c.rows)) {
    ok(r.holes.length === N, `${f} ${k}: ${N} holes`);
    if (/^par/.test(k)) { ok(r.holes.every((p) => p >= 3 && p <= 6), `${f} ${k}: pars 3..6`);
      if (r.printed) ok(sum(r.holes.slice(0, 9)) === r.printed.out && sum(r.holes.slice(9)) === r.printed.in && sum(r.holes) === r.printed.tot, `${f} ${k}: par totals match printed ${r.printed.out}/${r.printed.in}/${r.printed.tot}`); }
    if (/^hcp/.test(k)) ok(same([...r.holes].sort((a, b) => a - b), Array.from({ length: N }, (_, i) => i + 1)), `${f} ${k}: handicap row is a permutation of 1..${N}`);
  }
  for (const t of c.tees) {
    ok(t.yards.length === N && c.rows[t.par] && c.rows[t.si], `${f} ${t.name}: ${N} yardages, par + SI row assigned`);
    ok(sum(t.yards.slice(0, 9)) === t.printed.out && sum(t.yards.slice(9)) === t.printed.in && sum(t.yards) === t.printed.tot, `${f} ${t.name}: yardages match printed ${t.printed.out}/${t.printed.in}/${t.printed.tot} (${sum(t.yards.slice(0, 9))}/${sum(t.yards.slice(9))}/${sum(t.yards)})`);
  }
}

// ---- 2. production scan vs official Brandybrook ----
const OFF = JSON.parse(readFileSync(join(DIR, "legend_brandybrook_2026.json"), "utf8"));
const SCAN = JSON.parse(readFileSync(join(ROOT, "worker/fixtures/p11_brandybrook_scan.json"), "utf8"));
const men = OFF.rows.parMen.holes;
const parDiff = SCAN.holes.map((h, i) => (h.par !== men[i] ? i + 1 : 0)).filter(Boolean);
// Expected list read off the printed card (ChatGPT's review listed 8 examples; hole 8 also differs: scan 5, men's 4).
ok(same(parDiff, [2, 3, 6, 7, 8, 13, 14, 15, 16]), `scan vs official men's par row: holes ${parDiff} differ (expected 2,3,6,7,8,13,14,15,16)`);
ok(same(SCAN.holes.map((h) => h.si), OFF.rows.hcpMen.holes), "scan stroke indexes equal the official men's handicap row");
const offYards = OFF.tees.map((t) => JSON.stringify(t.yards));
const scanTees = SCAN.tees.filter((t) => !/^(par|handicap)$/i.test(t.name));
ok(scanTees.length === 2 && scanTees.every((t) => !offYards.includes(JSON.stringify((t.holes || []).map((h) => h.yards)))), `scan tees (${scanTees.map((t) => t.name)}) match no official tee's yardages`);
ok(!OFF.tees.some((t) => /elders|junior/i.test(t.name)), "official card has no Elders/Junior tee row (the scan's tee names are not on the 2026 card)");

// ---- 3. admin replacement through the real worker ----
const toCard = (c) => {
  const tees = c.tees.map((t) => { const cat = t.par === "parLadies" ? "ladies" : "men"; return { name: t.name, gender: cat === "ladies" ? "F" : "M",
    rating: t.rating?.[cat]?.[0] ?? null, slope: t.rating?.[cat]?.[1] ?? null, total: t.printed.tot,
    holes: t.yards.map((y, i) => ({ num: i + 1, par: c.rows[t.par].holes[i], si: c.rows[t.si].holes[i], yards: y })) }; });
  const def = tees.find((t) => t.name === "Blue");
  return { holes: def.holes.map((h) => ({ ...h })), tees, defaultTee: def.name };
};
const OFFCARD = toCard(OFF);
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 20;
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { _raw: t }; } return { status: r.status, body: j }; };
const adm = (p, b) => api(p, b, { "x-admin-key": "K" });
// The defective record exactly as production has it, plus a round recorded on it.
const r0 = await api("/api/round", { name: "Sat", courseName: "The Legends of Brandybrook", courseWhere: "Wales WI", lat: 43.0066, lng: -88.3545, course: SCAN.holes, tees: SCAN.tees, teeName: "Handicap", players: [{ name: "Sam" }], formats: { gross: true } });
const code = r0.body.code;
const id = ((await api("/api/courses/search?q=brandybrook")).body.courses || []).find((c) => c.saved)?.id;
ok(!!id && !!code, "defective record and a round on it exist");
const before = (await api(`/api/round/${code}`)).body.course?.map((h) => h.par);
// Refusals.
ok((await adm("/api/admin/courses/correct", { id, reason: "Official 2026 card", replace: OFFCARD })).body.error === "evidence-required", "replacement without evidence is refused");
ok((await api("/api/admin/courses/correct", { id, reason: "x", evidence: "official card url", replace: OFFCARD })).status === 401, "replacement without the admin key is refused");
{ const bad = JSON.parse(JSON.stringify(OFFCARD)); bad.tees.push({ name: "Par", holes: OFF.rows.parMen.holes.map((p, i) => ({ num: i + 1, yards: p })) });
  const r = await adm("/api/admin/courses/correct", { id, reason: "Official 2026 card", evidence: "thelegendclubs.com Brandybrook_2026.pdf", replace: bad });
  ok(r.body.error === "replacement-invalid", `a replacement containing a Par row as a tee is refused (${r.body.error})`); }
{ const bad = JSON.parse(JSON.stringify(OFFCARD)); bad.tees[4].holes[7].par = 0;
  ok((await adm("/api/admin/courses/correct", { id, reason: "Official 2026 card", evidence: "thelegendclubs.com Brandybrook_2026.pdf", replace: bad })).body.error === "replacement-invalid", "a replacement with a missing par is refused"); }
// The real correction.
const rr = await adm("/api/admin/courses/correct", { id, reason: "Replace misread scan with the official 2026 scorecard", evidence: "thelegendclubs.com/_filelib/FileCabinet/Scorecard/2026/Brandybrook_2026.pdf (owner photo of the same card)", replace: OFFCARD, verify: true });
ok(rr.body.ok === true && rr.body.replaced === true, `official card replaces the defective one (${JSON.stringify(rr.body).slice(0, 120)})`);
const g = (await api(`/api/courses/${id}`)).body;
ok(same((g.tees || []).map((t) => t.name), ["Black", "Blue", "White", "Gold", "Red", "Orange", "Teal"]), `all 7 official tees stored (${(g.tees || []).map((t) => t.name)})`);
const T = (n) => (g.tees || []).find((t) => t.name === n);
ok(same(T("Black").holes.map((h) => h.par), OFF.rows.parBlack.holes) && T("Black").holes[8].par === 3, "Black keeps its own par row (hole 9 par 3, par 71)");
ok(same(T("Red").holes.map((h) => h.par), OFF.rows.parLadies.holes) && same(T("Red").holes.map((h) => h.si), OFF.rows.hcpLadies.holes), "Red keeps the ladies' par and handicap rows");
ok(same(T("Blue").holes.map((h) => h.si), OFF.rows.hcpMen.holes), "Blue keeps the men's handicap row");
ok(T("Blue").rating === 72.6 && T("Blue").slope === 134 && T("Red").rating === 69.7 && T("Red").slope === 123 && T("Teal").rating === null, "printed rating/slope kept per tee; Teal's (ambiguous 'Junior' label) stays unknown");
ok(g.verified === true && g.needsReview === false && same(g.holes.map((h) => h.par), OFF.rows.parMen.holes), "corrected card is verified, not flagged, default (Blue) holes = men's par row");
ok(same((await api(`/api/round/${code}`)).body.course?.map((h) => h.par), before), "the round recorded before the correction keeps its own course snapshot (no silent rewrite)");
const ns = mf.getDurableObjectNamespace ? await mf.getDurableObjectNamespace("COURSE_CATALOG") : null;
const raw = ns ? await (await ns.get(ns.idFromName("global")).fetch(`https://do/getraw?id=${id}`)).json() : {};
const last = (raw.corrections || []).slice(-1)[0] || {};
ok(last.replaced === true && Array.isArray(last.previous?.tees) && last.previous.tees.some((t) => t.name === "Elders"), `correction log keeps the complete previous card (${Object.keys(last)})`);
await mf.dispose();
console.log(`\nP11 corpus: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
