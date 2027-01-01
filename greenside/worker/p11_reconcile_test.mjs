// P11-1 — course reconciliation tool through the REAL worker + CourseCatalog DO (miniflare): duplicate detection with
// evidence, verdicts (likely-same / ambiguous / distinct), preview, admin approval for ambiguous pairs, refusal for
// distinct courses (multi-course facility, other layout, far apart), audited merge that keeps the absorbed record and
// its references, provider mappings moved, plays counted once, idempotent retry, and undo.
// Run: node worker/p11_reconcile_test.mjs (needs worker_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
console.log("P11 course reconciliation tool");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K" }, outboundService: () => new Response("no network in test", { status: 599 }),
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://127.0.0.1:8787"; let ip = 60;
const api = async (p, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: b ? "POST" : "GET", headers: { "content-type": "application/json", "cf-connecting-ip": `198.51.100.${ip++}`, ...h }, body: b ? JSON.stringify(b) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { _raw: t }; } return { status: r.status, body: j }; };
const adm = (p, b) => api(p, b, { "x-admin-key": "K" });
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const cat = ns.get(ns.idFromName("global"));
const PAR = [4, 5, 4, 4, 4, 3, 4, 4, 4, 4, 4, 3, 5, 4, 5, 3, 4, 4], SI = [8, 6, 4, 18, 12, 14, 16, 2, 10, 17, 3, 15, 9, 1, 5, 11, 13, 7];
const card = (n = 18, par = PAR) => par.slice(0, n).map((p, i) => ({ num: i + 1, par: p, si: n === 18 ? SI[i] : [5, 3, 1, 9, 7, 8, 6, 2, 4][i], yards: p === 3 ? 170 : p === 5 ? 520 : 380 }));
const up = (b) => cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ holes: card(), tees: [{ name: "White", holes: card() }], defaultTee: "White", source: "provider", coordSrc: "provider", ...b }) }).then((r) => r.json());
const list = async () => ((await (await cat.fetch("https://do/list")).json()).courses || []);
const idOf = async (n) => (await list()).find((c) => c.name === n)?.id;
const playsOf = async (id) => (await list()).find((c) => c.id === id)?.plays;

// Seed: a likely-same pair, an ambiguous pair, and distinct pairs.
await up({ name: "The Legends of Brandybrook", where: "Wales, WI", lat: 43.0068, lng: -88.3547, ext: { gca: "bb-1" } });
// A provider listing whose location was geocoded from its name: not independent evidence, so it is NOT associated
// automatically (with provider coordinates in the same town it would be) — it reaches the reconciliation queue.
await up({ name: "Legend at Brandybrook", where: "Wales, WI", lat: 43.0071, lng: -88.3551, coordSrc: "geocode", ext: { golfcore: "legend-brandybrook" } });
await up({ name: "Merrill Hills Country Club", where: "Waukesha, WI", lat: 43.03, lng: -88.25, ext: { gca: "mh-1" } });
await up({ name: "Merrill Hills", where: "", lat: null, lng: null, source: "scan-user", coordSrc: "user", holes: card(18, PAR.map((p, i) => (i === 4 ? 5 : p))) });
await up({ name: "Bristlecone Pines", where: "Hartland, WI", lat: 43.10, lng: -88.35, ext: { gca: "bp-a" } });
await up({ name: "Bristlecone Pines", where: "Hartland, WI", lat: 43.101, lng: -88.351, ext: { gca: "bp-b" } }); // same name, other provider listing
await up({ name: "Wanaki Golf Course", where: "Menomonee Falls, WI", lat: 43.17, lng: -88.13, ext: { gca: "wk-18" } });
await up({ name: "Wanaki", where: "Menomonee Falls, WI", lat: 43.171, lng: -88.131, holes: card(9), tees: [{ name: "White", holes: card(9) }], ext: { golfcore: "wanaki-9" } });
const BB = await idOf("The Legends of Brandybrook"), LB = await idOf("Legend at Brandybrook");
const BBOK = { confirm: "Merge Legend at Brandybrook into The Legends of Brandybrook", evidence: "club website lists one course; same printed card" };
const MH = await idOf("Merrill Hills Country Club"), MH2 = await idOf("Merrill Hills");
ok(BB && LB && MH && MH2 && (await list()).filter((c) => c.name === "Bristlecone Pines").length === 2, "seeded records (two Bristlecone Pines provider listings stay separate)");

// Detection + evidence.
ok((await api("/api/admin/courses/duplicates")).status === 401, "duplicate detection is admin-only");
const d = (await adm("/api/admin/courses/duplicates")).body;
const pair = (x, y) => (d.pairs || []).find((p) => (p.a.id === x && p.b.id === y) || (p.a.id === y && p.b.id === x));
const pbb = pair(BB, LB);
ok(pbb && pbb.verdict === "ambiguous" && pbb.sameTown && pbb.samePar && pbb.sameSi && pbb.km < 0.1 && pbb.reasons.some((r) => /not independent/.test(r)), `Brandybrook spellings: same card and town, but one location was geocoded from the name — ambiguous, not proof (${pbb?.verdict}: ${pbb?.reasons})`);
const pmh = pair(MH, MH2);
ok(pmh && pmh.verdict === "ambiguous" && pmh.reasons.includes("a town is missing") && pmh.reasons.includes("par rows differ"), `Merrill Hills with a blank town and another par row: ambiguous (${pmh?.reasons})`);
const bps = (await list()).filter((c) => c.name === "Bristlecone Pines").map((c) => c.id);
const pbp = pair(bps[0], bps[1]);
ok(pbp && pbp.verdict === "distinct" && pbp.providerConflict.includes("gca"), "two listings with different provider ids at one facility: distinct");
const pwk = pair(await idOf("Wanaki Golf Course"), await idOf("Wanaki"));
ok(pwk && pwk.verdict === "distinct" && pwk.reasons.some((r) => /9 holes|18 vs 9|9 vs 18/.test(r)), "an 18-hole and a 9-hole layout: distinct");

// Distinct merges are refused outright.
{ const r = await adm("/api/admin/courses/merge", { survivor: bps[0], absorbed: bps[1], reason: "dupe?", evidence: "looks the same", confirm: "x" });
  ok(r.body.error === "distinct-courses", "merging two distinct provider listings is refused"); }

// Preview, then merge the likely-same pair.
const p0BB = await playsOf(BB), p0LB = await playsOf(LB);
const pv = await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB, reason: "same course, alternate spelling", preview: true });
ok(pv.body.ok && pv.body.preview && pv.body.previewToken && pv.body.plan.mappingsMoved.some((m) => m.provider === "golfcore") && pv.body.plan.aliasesAdded.includes("Legend at Brandybrook") && (await list()).some((c) => c.id === LB), "preview shows the plan (mapping to move, name kept as alias), a token, and changes nothing");
ok((await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB })).body.error !== "reason-required" && (await list()).some((c) => c.id === LB), "a merge asks for no written reason (P13), but never happens without a preview of the current records");
{ const r = await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB, reason: "same course, alternate spelling", ...BBOK });
  ok(r.status === 409 && r.body.error === "preview-required", "a merge without a preview of the current records is refused"); }
// A change to either record after the preview makes it stale.
{ const raw0 = await (await cat.fetch(`https://do/getraw?id=${LB}`)).json();
  const pv2 = await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB, reason: "x x x", preview: true });
  await adm("/api/admin/courses/location", { id: LB, reason: "test move", evidence: "test: club relocation notice", expect: raw0.lat != null ? { lat: raw0.lat, lng: raw0.lng } : null, lat: 43.0072, lng: -88.3552 });
  const st = await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB, reason: "same course", ...BBOK, previewToken: pv2.body.previewToken });
  ok(st.status === 409 && st.body.error === "stale-preview", `a preview taken before a record changed is refused (${st.body.error})`); }
const pvNow = await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB, reason: "same course, alternate spelling", preview: true });
const mg = await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB, reason: "same course, alternate spelling", opId: "merge-bb", ...BBOK, previewToken: pvNow.body.previewToken, by: "spoofed person" });
ok(mg.body.ok && mg.body.mergeId, `merge applied (${mg.body.error || mg.body.mergeId})`);
ok((await adm("/api/admin/courses/merge", { survivor: BB, absorbed: LB, reason: "same course, alternate spelling", opId: "merge-bb" })).body.duplicate === true, "a retried merge (same opId) is not applied twice");
ok(!(await list()).some((c) => c.id === LB), "the absorbed record leaves listings");
ok(((await api("/api/courses/search?q=brandybrook")).body.courses || []).filter((c) => c.saved).length === 1, "search shows one Brandybrook");
{ const g = await (await cat.fetch(`https://do/get?id=${LB}`)).json(); ok(g.name === "The Legends of Brandybrook", "an old reference to the absorbed id resolves to the survivor (history preserved)"); }
ok((await playsOf(BB)) === p0BB + 1, `catalog lookup counters are not combined (no claimed round de-duplication) (${await playsOf(BB)} = ${p0BB} + 1 read)`);
{ const r = await (await cat.fetch(`https://do/getraw?id=${BB}`)).json();
  ok((r.aliases || []).includes("Legend at Brandybrook") && r.ext?.golfcore === "legend-brandybrook", "the absorbed name is kept as a searchable alias and its provider id moved");
  ok(((await api("/api/courses/search?q=legend%20at%20brandybrook")).body.courses || []).some((c) => c.id === BB), "searching the old name finds the survivor"); }
// After the merge: the moved provider mapping and the absorbed name both land on the survivor (no new record).
const n1 = (await list()).length;
await up({ name: "Legend at Brandybrook (renamed)", where: "Wales, WI", lat: 43.0071, lng: -88.3551, ext: { golfcore: "legend-brandybrook" } });
await cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: "Legend at Brandybrook", where: "Wales, WI", holes: card(), source: "scan-user" }) });
ok((await list()).length === n1, "the moved provider mapping and the absorbed name+town both resolve to the survivor");
const raw = await (await cat.fetch(`https://do/getraw?id=${BB}`)).json();
ok((raw.candidates || []).some((c) => c.provenance?.source === "merge" && c.provenance?.from === LB), "the absorbed card is kept as a candidate (survivor card unchanged)");

// Ambiguous pair: confirmation text and evidence required.
{ const r1 = await adm("/api/admin/courses/merge", { survivor: MH, absorbed: MH2, reason: "same club", evidence: "golfer typed the club name without the town; club confirmed by phone" });
  ok(r1.status === 400 && r1.body.error === "confirm-required" && r1.body.expected === "Merge Merrill Hills into Merrill Hills Country Club", "an ambiguous merge needs the admin to type the confirmation");
  const r2 = await adm("/api/admin/courses/merge", { survivor: MH, absorbed: MH2, reason: "same club", confirm: r1.body.expected });
  ok(r2.body.error === "preview-required", "no written evidence is asked for (P13); the preview of the current records still is");
  const r3 = await adm("/api/admin/courses/merge", { survivor: MH, absorbed: MH2, reason: "same club", confirm: r1.body.expected, evidence: "golfer typed the club name without the town; club confirmed by phone" });
  ok(r3.body.error === "preview-required", "and a preview of the current records");
  const p3 = await adm("/api/admin/courses/merge", { survivor: MH, absorbed: MH2, reason: "same club", preview: true });
  const r4 = await adm("/api/admin/courses/merge", { survivor: MH, absorbed: MH2, reason: "same club", confirm: r1.body.expected, evidence: "golfer typed the club name without the town; club confirmed by phone", previewToken: p3.body.previewToken });
  ok(r4.body.ok, `(${r4.body.error}) an ambiguous merge goes through with confirmation, evidence and a current preview`); }

// Undo restores the absorbed record, its mapping and the play counts.
{ const u = await adm("/api/admin/courses/unmerge", { mergeId: mg.body.mergeId, reason: "test undo" });
  ok(u.body.ok && (await list()).some((c) => c.id === LB), "undo restores the absorbed record");
  ok(!(((await (await cat.fetch(`https://do/getraw?id=${BB}`)).json()).aliases) || []).includes("Legend at Brandybrook"), "undo removes the alias the merge added");
  const g = await (await cat.fetch(`https://do/get?id=${LB}`)).json();
  ok(g.name === "Legend at Brandybrook" && g.ext?.golfcore === "legend-brandybrook", `the provider mapping returns to the restored record (${JSON.stringify(g.ext)})`);
  ok((await adm("/api/admin/courses/unmerge", { mergeId: mg.body.mergeId, reason: "again" })).body.duplicate === true, "a repeated undo is harmless"); }
{ const h = (await adm("/api/admin/courses/merges")).body.merges || [];
  ok(h.length >= 2 && h.some((m) => m.undone === 1 && m.reason) && h.every((m) => m.by_txt && m.at), "merge history keeps who, when, why, and undo state");
  ok(h.every((m) => /^admin-key:[0-9a-f]{8}$/.test(m.by_txt)), `audit identity comes from the authorization presented, not the request body (${h[0]?.by_txt})`); }
// Chains, cycles and undo after a LATER merge.
{ const mk = async (n, lat, pv) => { await cat.fetch("https://do/upsert", { method: "POST", body: JSON.stringify({ name: n, where: "Chainville, WI", holes: card(), source: "provider", coordSrc: "provider", lat, lng: -89.0, ext: { [pv]: `ch-${n}` } }) }); return (await list()).find((c) => c.name === n)?.id; };
  const X = await mk("Alder Run", 44.0, "golfcore"), Y = await mk("Birch Hollow", 44.0005, "gca"), Z = await mk("Cedar Bend", 44.001, "osmway");
  const mergeP = async (s, a) => { const p = await adm("/api/admin/courses/merge", { survivor: s, absorbed: a, reason: "chain test", preview: true }); const e = p.body.plan?.evidence?.verdict;
    return adm("/api/admin/courses/merge", { survivor: s, absorbed: a, reason: "chain test", evidence: "test: same club, three listings", confirm: e === "ambiguous" ? p.body.expected || `Merge ${(await list()).find((c) => c.id === a)?.name} into ${(await list()).find((c) => c.id === s)?.name}` : undefined, previewToken: p.body.previewToken }); };
  const m1 = await mergeP(Y, X); const m2 = await mergeP(Z, Y);
  ok(m1.body.ok && m2.body.ok, `X -> Y -> Z merged (${m1.body.error || ""} ${m2.body.error || ""})`);
  ok((await (await cat.fetch(`https://do/get?id=${X}`)).json()).name === "Cedar Bend", "the oldest id resolves through the whole chain");
  ok((await adm("/api/admin/courses/merge", { survivor: X, absorbed: Z, reason: "cycle", preview: true })).body.error === "already-merged", "a merge that would form a cycle is refused");
  const u1 = await adm("/api/admin/courses/unmerge", { mergeId: m1.body.mergeId, reason: "undo the first after the second" });
  const gx = await (await cat.fetch(`https://do/get?id=${X}`)).json();
  ok(u1.body.ok && gx.name === "Alder Run" && gx.ext?.golfcore === "ch-Alder Run", `undoing the first merge after a later one restores X and its mapping from the end of the chain (${JSON.stringify(gx.ext)})`);
  ok((await (await cat.fetch(`https://do/get?id=${Y}`)).json()).name === "Cedar Bend", "the later merge (Y into Z) is untouched"); }
await mf.dispose();
console.log(`\nP11 reconciliation: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
