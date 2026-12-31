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
import { seedCourse } from "./_seed.mjs";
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
    const dis = (c.printedDiscrepancies || []).filter((d) => d.tee === t.name);
    if (dis.length) { // an error ON the official card: GS2 must detect it exactly, never "fix" it silently
      ok(dis.every((d) => d.printed === t.printed[d.field] && d.holeSum === (d.field === "out" ? sum(t.yards.slice(0, 9)) : d.field === "in" ? sum(t.yards.slice(9)) : sum(t.yards))), `${f} ${t.name}: printed-total error on the official card detected exactly (${dis.map((d) => `${d.field} printed ${d.printed}, holes ${d.holeSum}`)})`);
      continue;
    }
    ok(sum(t.yards.slice(0, 9)) === t.printed.out && sum(t.yards.slice(9)) === t.printed.in && sum(t.yards) === t.printed.tot, `${f} ${t.name}: yardages match printed ${t.printed.out}/${t.printed.in}/${t.printed.tot} (${sum(t.yards.slice(0, 9))}/${sum(t.yards.slice(9))}/${sum(t.yards)})`);
  }
}

// ---- 1b. independent sources agree; fixtures match their official text ----
const { parseOfficialText, resolveTees } = await import(join(ROOT, "worker/fixtures/corpus/officialText.mjs"));
const srcOf = (c) => (c._source.match(/Scorecard\/20\d\d\/([A-Za-z_0-9]+)\.pdf/) || [])[1];
for (const { f, c } of cards) {
  const src = srcOf(c); ok(!!src, `${f}: names its official PDF`);
  const p = parseOfficialText(readFileSync(join(DIR, "src", src + ".txt"), "utf8"));
  ok(same(resolveTees(c), resolveTees(p)), `${f}: every tee's par / SI / yards equal the official PDF text (${src})`);
  ok(same(c.tees.map((t) => t.name), p.tees.map((t) => t.name)), `${f}: same tees as the PDF (${p.tees.map((t) => t.name)})`);
  ok(c.tees.every((t) => { const q = p.tees.find((x) => x.name === t.name); const r = (o) => JSON.stringify([o?.men || null, o?.ladies || null]);
    return r(t.rating) === r(q.rating); }), `${f}: printed ratings/slopes equal the PDF's (unknown where the PDF has none for that tee name)`);
}
// Brandybrook: the hand transcription from the owner's photo and the PDF text layer are two independent sources.
ok(cards.some(({ c }) => /BY HAND/.test(c._source) && /Brandybrook/.test(c.course)), "Brandybrook fixture is the hand transcription (checked above against the PDF text)");
// Structure the cards actually have (expected values read off the printed cards, not computed by GS2):
const CARD = (n) => cards.find(({ f }) => f.includes(n)).c;
ok(same(Object.keys(CARD("brandybrook").rows).sort(), ["hcpLadies", "hcpMen", "parBlack", "parLadies", "parMen"]), "Brandybrook: 3 par rows + 2 handicap rows");
ok(Object.keys(CARD("merrillhills").rows).length === 4 && !same(CARD("merrillhills").rows.hcpMen.holes, CARD("merrillhills").rows.hcpLadies.holes), "Merrill Hills: men's and ladies' handicap rows differ (kept separate)");
ok(CARD("bristlecone").rows.parMen.printed.tot === 71 && !same(CARD("bristlecone").rows.hcpMen.holes, CARD("bristlecone").rows.hcpLadies.holes), "Bristlecone: par 71, separate handicap rows");
ok(CARD("bergamont").tees.find((t) => t.name === "Gold").si === "hcpLadies" && CARD("bergamont").tees.find((t) => t.name === "Gold").rating.men[0] === 67.7, "Bergamont: Gold uses the lower-block rows; its printed men's rating is kept");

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
  const tees = c.tees.map((t) => { const cat = t.category || (t.par === "parLadies" ? "ladies" : "men"); return { name: t.name, gender: cat === "ladies" ? "F" : "M",
    rating: t.rating?.[cat]?.[0] ?? null, slope: t.rating?.[cat]?.[1] ?? null, total: (c.printedDiscrepancies || []).some((d) => d.tee === t.name) ? null : t.printed.tot,
    holes: t.yards.map((y, i) => ({ num: i + 1, par: c.rows[t.par].holes[i], si: c.rows[t.si].holes[i], yards: y })) }; });
  const def = tees.find((t) => t.name === (c.defaultTee || "Blue")) || tees.find((t) => t.name === "Blue") || tees[0];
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
await seedCourse(mf, { name: "The Legends of Brandybrook", where: "Wales WI", lat: 43.0066, lng: -88.3545, holes: SCAN.holes, tees: SCAN.tees, defaultTee: "Handicap" });
const code = r0.body.code;
const id = ((await api("/api/courses/search?q=brandybrook")).body.courses || []).find((c) => c.saved)?.id;
ok(!!id && !!code, "defective record and a round on it exist");
const before = (await api(`/api/round/${code}`)).body.course?.map((h) => h.par);
// Refusals.
{ // P13 (E): a written reason or evidence is no longer demanded; without evidence nothing claims to be verified. (Preview: nothing is written here.)
  const r = (await adm("/api/admin/courses/correct", { id, baseVersion: 1, replace: OFFCARD, preview: true })).body, v = (await adm("/api/admin/courses/correct", { id, baseVersion: 1, preview: true, replace: OFFCARD, evidence: "" })).body;
  ok(r.ok === true && r.preview === true && !r.verified && !v.verified, `a replacement without evidence is accepted, and is not called verified (${JSON.stringify(r).slice(0, 120)})`); }
ok((await api("/api/admin/courses/correct", { id, baseVersion: 1, reason: "x", evidence: "official card url", replace: OFFCARD })).status === 401, "replacement without the admin key is refused");
{ const bad = JSON.parse(JSON.stringify(OFFCARD)); bad.tees.push({ name: "Par", holes: OFF.rows.parMen.holes.map((p, i) => ({ num: i + 1, yards: p })) });
  const r = await adm("/api/admin/courses/correct", { id, baseVersion: 1, reason: "Official 2026 card", evidence: "thelegendclubs.com Brandybrook_2026.pdf", replace: bad });
  ok(r.body.error === "replacement-invalid", `a replacement containing a Par row as a tee is refused (${r.body.error})`); }
{ const bad = JSON.parse(JSON.stringify(OFFCARD)); bad.tees[4].holes[7].par = 0;
  ok((await adm("/api/admin/courses/correct", { id, baseVersion: 1, reason: "Official 2026 card", evidence: "thelegendclubs.com Brandybrook_2026.pdf", replace: bad })).body.error === "replacement-invalid", "a replacement with a missing par is refused"); }
const EV = { reason: "Official 2026 card", evidence: "thelegendclubs.com Brandybrook_2026.pdf" };
const badRepl = async (mut, code, msg) => { const bad = JSON.parse(JSON.stringify(OFFCARD)); mut(bad); const r = await adm("/api/admin/courses/correct", { id, baseVersion: 1, ...EV, replace: bad });
  ok(r.body.error === "replacement-invalid" && (r.body.issues || []).some((i) => i.code === code), `${msg} (${JSON.stringify(r.body.issues || r.body.error).slice(0, 90)})`); };
await badRepl((c) => { c.tees[4].holes[1].si = c.tees[4].holes[0].si; }, "si-duplicate", "a replacement whose Red SI row repeats a value is refused (per-tee permutation)");
await badRepl((c) => { c.tees[0].total += 10; }, "total-mismatch", "a printed tee total that disagrees with its holes is refused");
await badRepl((c) => { c.tees[2].holes[3].yards = 0; }, "yards-zero", "a zero yardage is refused (unknown must be null)");
await badRepl((c) => { c.tees[1].holes.pop(); }, "tee-holes-mismatch", "a tee missing a physical hole is refused");
await badRepl((c) => { c.tees[1].holes[17].num = 17; }, "tee-holes-mismatch", "a tee with a duplicated hole number is refused");
await badRepl((c) => { c.tees[0].slope = null; }, "rating-slope-pair", "a rating without its slope is refused");
await badRepl((c) => { c.tees[0].ratings = { M: { rating: 74.2, slope: 140 }, X: { rating: 80, slope: 145 } }; }, "ratings-category", "an unknown rating category is refused");
await badRepl((c) => { c.holes[8].par = 3; }, "card-row-mismatch", "a card row that differs from the default tee is refused");
// Verification is refused on the defective scan record (no changes, verify only).
{ const r = await adm("/api/admin/courses/correct", { id, baseVersion: 1, ...EV, verify: true });
  ok(r.body.error === "not-verifiable" && r.body.issues.length > 0, `the defective scan cannot simply be marked verified (${(r.body.issues || []).slice(0, 2).map((i) => i.code)})`); }
// Revision protection + preview.
ok((await adm("/api/admin/courses/correct", { id, ...EV, replace: OFFCARD })).body.error === "base-version-required", "a correction must name the card version it was prepared against");
{ const r = await adm("/api/admin/courses/correct", { id, baseVersion: 7, ...EV, replace: OFFCARD }); ok(r.status === 409 && r.body.error === "version-conflict" && r.body.version === 1, "a stale version is refused (409) with the current version"); }
{ const r = await adm("/api/admin/courses/correct", { id, baseVersion: 1, ...EV, replace: OFFCARD, verify: true, preview: true });
  const g0 = (await api(`/api/courses/${id}`)).body;
  ok(r.body.ok && r.body.preview && r.body.proposed.tees.length === 7 && g0.version === 1 && (g0.tees || []).some((t) => t.name === "Elders"), "preview shows the proposed card and writes nothing"); }
// The real correction.
const rr = await adm("/api/admin/courses/correct", { id, baseVersion: 1, opId: "bb-2026-replace", reason: "Replace misread scan with the official 2026 scorecard", evidence: "thelegendclubs.com/_filelib/FileCabinet/Scorecard/2026/Brandybrook_2026.pdf (owner photo of the same card)", replace: OFFCARD, verify: true });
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
// Idempotency: the same operation retried (e.g. after a dropped connection) is answered from the log, not re-applied.
{ const r = await adm("/api/admin/courses/correct", { id, baseVersion: 1, opId: "bb-2026-replace", reason: "Replace misread scan with the official 2026 scorecard", evidence: "thelegendclubs.com Brandybrook_2026.pdf", replace: OFFCARD, verify: true });
  ok(r.body.ok && r.body.duplicate === true && (await api(`/api/courses/${id}`)).body.version === 2, "a retried correction (same opId) is not applied twice"); }
// Partial corrections need EXPLICIT targeting; equal earlier values never drag other tees along (hypothetical hole 8 par 3).
const C = (b) => adm("/api/admin/courses/correct", { id, ...b });
{ const r = await C({ baseVersion: 2, reason: "test untargeted edit", holes: [{ num: 8, par: 3 }] });
  ok(r.status === 400 && r.body.error === "target-required" && r.body.tees.length === 7 && (await api(`/api/courses/${id}`)).body.version === 2, "a par edit that names no tee is refused (lists the tees); nothing changes"); }
{ const r = await C({ baseVersion: 2, reason: "test listed tees", evidence: "hypothetical: club notice re-rating hole 8", holes: [{ num: 8, tees: ["Black", "Blue", "White", "Gold"], par: 3 }] }); const g2 = (await api(`/api/courses/${id}`)).body; const T2 = (n) => g2.tees.find((t) => t.name === n);
  ok(r.body.ok && ["Black", "Blue", "White", "Gold"].every((n) => T2(n).holes[7].par === 3) && ["Red", "Orange", "Teal"].every((n) => T2(n).holes[7].par === 5), "an edit applies to exactly the listed tees; the ladies' par 5 is untouched");
  ok((r.body.kept || []).filter((k) => k.hole === 8 && k.value === 5).length === 3, "values on tees not targeted are reported as kept");
  ok(g2.verified === true, "an edit WITH evidence to a verified card that stays complete keeps its verification"); }
{ const r = await C({ baseVersion: 3, reason: "test tee edit", holes: [{ num: 8, tee: "Red", par: 4 }] }); const g3 = (await api(`/api/courses/${id}`)).body;
  ok(r.body.ok && g3.tees.find((t) => t.name === "Red").holes[7].par === 4 && g3.tees.find((t) => t.name === "Orange").holes[7].par === 5 && g3.holes[7].par === 3, "a tee-targeted edit changes only that tee");
  ok(g3.verified === true && r.body.verified === true && r.body.unconfirmed.join() === "#8", "P13: correcting one hole leaves the rest of the card confirmed, and that hole is listed as not confirmed"); }
{ const v = (await adm("/api/admin/courses/correct", { id, baseVersion: 4, preview: true, replace: { ...OFFCARD, tees: OFFCARD.tees.map((t, i) => (i ? t : { ...t, holes: t.holes.map((h) => (h.num === 1 ? { ...h, yards: h.yards + 1 } : h.num === 2 ? { ...h, yards: h.yards - 1 } : h)) })) } })).body;
  ok(v.ok === true && v.verified === false, `swapping the WHOLE card without evidence still drops verification (structural validity is not proof of accuracy) (${JSON.stringify(v).slice(0, 140)})`); }
{ const r = await C({ baseVersion: 4, reason: "test si", holes: [{ num: 1, tee: "Red", si: 2 }] });
  ok(r.body.error === "si-not-permutation", "a single SI edit that duplicates another hole is refused"); }
{ const r = await C({ baseVersion: 4, reason: "test si swap", holes: [{ num: 1, tee: "Red", si: 2 }, { num: 2, tee: "Red", si: 10 }] }); const g4 = (await api(`/api/courses/${id}`)).body;
  ok(r.body.ok && g4.tees.find((t) => t.name === "Red").holes[0].si === 2 && g4.tees.find((t) => t.name === "Blue").holes[0].si === 8, "an SI swap sent together is accepted, on that tee only"); }
// Per-category rows on one tee: a women's par on the Blue tee line is its own row; the men's row is untouched.
{ const r = await C({ baseVersion: 5, reason: "test category", holes: [{ num: 3, tee: "Blue", category: "F", par: 5 }] }); const g6 = (await api(`/api/courses/${id}`)).body; const bh = g6.tees.find((t) => t.name === "Blue").holes[2];
  ok(r.body.ok && bh.byCat?.F?.par === 5 && bh.par === OFF.rows.parMen.holes[2], `a category edit writes that category's row only (F par ${bh.byCat?.F?.par}, men's ${bh.par})`);
  ok((await C({ baseVersion: 6, reason: "test category si", holes: [{ num: 3, tee: "Blue", category: "F", si: 4 }, { num: 4, tee: "Blue", category: "F", si: 4 }] })).body.error === "si-not-permutation", "a category SI row is checked as its own permutation"); }
// Recovery: revert to the card as it was before the version-2 edits.
{ const r = await C({ baseVersion: 6, reason: "undo test edits", evidence: "revert to the official replacement", revertTo: 2 }); const g5 = (await api(`/api/courses/${id}`)).body;
  ok(r.body.ok && r.body.mode === "revert" && g5.tees.find((t) => t.name === "Blue").holes[7].par === 4 && g5.tees.find((t) => t.name === "Red").holes[0].si === 10 && !g5.tees.find((t) => t.name === "Blue").holes[2].byCat && g5.version === 7, "revert restores the card from before a correction (as a new version)");
  ok(g5.verified === false, "a reverted card is not verified automatically");
  ok((await C({ baseVersion: 7, reason: "x x", evidence: "nothing there", revertTo: 99 })).body.error === "no-such-revision", "revert to an unknown revision is refused"); }
// The validator refuses a card carrying the printed Green total (it disagrees with the holes) — no silent fix.
{ const bg = toCard(CARD("bergamont")); bg.tees.find((t) => t.name === "Green").total = 2839;
  const r = await api("/api/round", { name: "Seed", courseName: "Bergamont check", courseWhere: "Oregon, WI", course: bg.holes, players: [{ name: "S" }], formats: { gross: true } });
  await seedCourse(mf, { name: "Bergamont check", where: "Oregon, WI", holes: bg.holes });
  const bid = ((await api("/api/courses/search?q=bergamont%20check")).body.courses || []).find((x) => x.saved)?.id;
  const rv = await adm("/api/admin/courses/correct", { id: bid, baseVersion: 1, reason: "Official card", evidence: "Bergamont_Scorecards_2025.pdf", replace: bg });
  ok(r.status === 200 && rv.body.error === "replacement-invalid" && rv.body.issues.some((i) => i.code === "total-mismatch" && i.tee === "Green"), "the card's own printed Green total is refused by validation (it disagrees with the holes)");
  // Kept as PRINTED instead: printed and calculated totals live side by side; the difference is reported, not fixed.
  const bg2 = toCard(CARD("bergamont")); const gr = bg2.tees.find((t) => t.name === "Green"); gr.total = null; gr.printed = { out: 1215, tot: 2839 };
  const rv2 = await adm("/api/admin/courses/correct", { id: bid, baseVersion: 1, reason: "Official card", evidence: "Bergamont_Scorecards_2025.pdf", replace: bg2, preview: true });
  ok(rv2.body.ok && rv2.body.printedNotes?.some((n) => n.tee === "Green" && n.field === "out" && n.printed === 1215 && n.holeSum === 1512) && rv2.body.printedNotes?.some((n) => n.field === "tot" && n.printed === 2839 && n.holeSum === 3136),
    "the printed Green totals are kept as printed and the conflict with the hole sum is reported (course to confirm)"); }
// ---- 4. every official card through the real correction route (full validation, per-tee rows kept) ----
for (const { f, c } of cards.filter(({ c }) => !/Brandybrook/.test(c.course))) {
  const r0 = await api("/api/round", { name: "Seed", courseName: c.course, courseWhere: c.where, lat: null, lng: null, course: toCard(c).holes.map((h) => ({ ...h, si: 0 })), players: [{ name: "S" }], formats: { gross: true } });
  await seedCourse(mf, { name: c.course, where: c.where, holes: toCard(c).holes.map((h) => ({ ...h, si: 0 })) });
  const cid = ((await api(`/api/courses/search?q=${encodeURIComponent(c.course.split(" ").pop())}`)).body.courses || []).find((x) => x.saved && x.name === c.course)?.id;
  const card4 = toCard(c);
  const rr4 = cid ? await adm("/api/admin/courses/correct", { id: cid, baseVersion: (await api(`/api/courses/${cid}`)).body.version, reason: "Official card", evidence: c._source.slice(0, 200), replace: card4, verify: true }) : { body: {} };
  ok(r0.status === 200 && rr4.body.ok, `${f}: official card accepted by full validation and verified (${rr4.body.error || ""} ${JSON.stringify(rr4.body.issues || "").slice(0, 100)})`);
  const g4 = cid ? (await api(`/api/courses/${cid}`)).body : {};
  ok(c.tees.every((t) => { const gt = (g4.tees || []).find((x) => x.name === t.name); return gt && same(gt.holes.map((h) => h.par), c.rows[t.par].holes) && same(gt.holes.map((h) => h.si), c.rows[t.si].holes) && same(gt.holes.map((h) => h.yards), t.yards); }),
    `${f}: every tee keeps its own printed par, handicap and yardage rows after a save and reload`);
}

const ns = mf.getDurableObjectNamespace ? await mf.getDurableObjectNamespace("COURSE_CATALOG") : null;
const raw = ns ? await (await ns.get(ns.idFromName("global")).fetch(`https://do/getraw?id=${id}`)).json() : {};
const last = (raw.corrections || []).find((e) => e.mode === "replace") || {};
ok(last.replaced === true && Array.isArray(last.previous?.tees) && last.previous.tees.some((t) => t.name === "Elders"), `correction log keeps the complete previous card (${Object.keys(last)})`);
await mf.dispose();
console.log(`\nP11 corpus: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
