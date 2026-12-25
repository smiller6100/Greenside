// FINAL 2 — tee categories (men / women / senior rows of ONE tee's card) in every playing format, through the REAL
// worker (miniflare) plus the pure engines.
//   lib        a category is offered only when its row differs; the default comes from the tee's own data; an unknown
//              category is refused, never mapped to another row
//   everyday   each golfer's tee / category is a CHOICE; the server resolves par, stroke index, yardage, rating and
//              slope from the catalog's card (or the round's own card when the round is not on the catalog's), stores
//              them on the round, and strokes / net / points follow each golfer's own row
//   outing     one category per round, checked against the catalog: its par / SI rows AND its rating / slope
//   league     the week's course carries the category; course handicaps use the category's rating, slope and par
//   tournament the same at start (frozen playing handicaps)
//   Ryder Cup  the course snapshot carries the category; a borrowed rating is refused
//   history    one golfer's tee / category corrected on its own in a casual round; competitions stay protected
// Run: node worker/final2_teecat_test.mjs (needs worker_bundle.mjs, golf_bundle.mjs, teecat_bundle.mjs, games9_bundle.mjs)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd();
const TC = await import(join(ROOT, "teecat_bundle.mjs"));
const GOLF = await import(join(ROOT, "golf_bundle.mjs"));
const G9 = await import(join(ROOT, "games9_bundle.mjs"));

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = PARS.map((_, i) => ((i * 7) % 18) + 1); // hole 1 SI 1, hole 3 SI 15
// The women's row printed on the White tee: hole 1 is a par 5, and holes 1 and 3 swap stroke index (15 and 1).
const F_PARS = PARS.map((p, i) => (i === 0 ? 5 : p)), F_SI = SI.map((s, i) => (i === 0 ? 15 : i === 2 ? 1 : s));
const rows = (yf) => PARS.map((par, i) => ({ num: i + 1, par, si: SI[i], yards: Math.round(par * yf) }));
const WHITE = { name: "White", rating: 70.1, slope: 124, ratings: { M: { rating: 70.1, slope: 124 }, F: { rating: 75.3, slope: 131 } },
  holes: rows(92).map((h, i) => (i === 0 ? { ...h, byCat: { F: { par: 5, si: 15 } } } : i === 2 ? { ...h, byCat: { F: { si: 1 } } } : h)) };
const BLUE = { name: "Blue", rating: 72.4, slope: 130, holes: rows(100) };
const CAT_TEES = [BLUE, WHITE];
const plain = (t) => ({ ...t, holes: t.holes.map(({ byCat, ...h }) => h) });

console.log("FINAL 2 tee categories");
console.log("1. the pure rules (src/lib/teeCat.ts)");
ok(JSON.stringify(TC.categoryOptions(BLUE)) === "[]" && TC.defaultCategory(BLUE) === null, "a tee whose card prints one row offers nothing (nobody is asked)");
ok(JSON.stringify(TC.categoryOptions({ ...BLUE, ratings: { M: { rating: 72.4, slope: 130 }, F: { rating: 72.4, slope: 130 } }, holes: BLUE.holes.map((h) => ({ ...h, byCat: { F: { par: h.par, si: h.si } } })) })) === "[]", "category rows that are printed but IDENTICAL to the tee's own row offer nothing either");
ok(JSON.stringify(TC.categoryOptions(WHITE)) === JSON.stringify([{ value: "", label: "Men" }, { value: "F", label: "Women" }]), `a differing women's row is offered beside the tee's own (${JSON.stringify(TC.categoryOptions(WHITE))})`);
ok(TC.defaultCategory(WHITE) === null && TC.defaultCategory({ ...WHITE, gender: "F" }) === "F", "the default is the tee's own row, or the tee's own gender when the card marks one");
{ const m = TC.resolveTeeCard(CAT_TEES, "White", null), f = TC.resolveTeeCard(CAT_TEES, "White", "F");
  ok(m.holes[0].par === 4 && m.holes[0].si === 1 && m.holes[2].si === 15 && m.rating === 70.1 && m.slope === 124, "the tee's own row: par 4 / SI 1 on hole 1, rating 70.1 / 124");
  ok(f.holes[0].par === 5 && f.holes[0].si === 15 && f.holes[2].si === 1 && f.holes[1].par === 5 && f.holes[1].si === SI[1] && f.rating === 75.3 && f.slope === 131, "the women's row: par 5 / SI 15 on hole 1, SI 1 on hole 3, rating 75.3 / 131; unprinted holes keep the tee's value");
  ok(f.holes[0].yards === m.holes[0].yards && f.holes[0].yards === WHITE.holes[0].yards, "yardage belongs to the tee, not the category");
  ok(TC.resolveTeeCard(CAT_TEES, "White", "S") === null && TC.resolveTeeCard(CAT_TEES, "Gold", null) === null, "a category or tee the card does not print resolves to nothing (never another row)");
  const nine = TC.resolveTeeCard(CAT_TEES, "White", "F", PARS.slice(0, 9).map((_, i) => ({ num: i + 1 })));
  ok(nine.holes.length === 9 && nine.rating === null && nine.slope === null, "a nine carved from the 18 never carries the 18-hole rating and slope"); }

const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: join(ROOT, "worker_bundle.mjs"), compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const base = "http://localhost"; let ipN = 1; const ip = () => `203.0.113.${(ipN++ % 250) + 1}`;
const J = async (r) => { const t = await r.text(); try { return { status: r.status, ...JSON.parse(t) }; } catch { return { status: r.status, _t: t.slice(0, 200) }; } };
const post = (p, body, headers = {}) => mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip(), ...headers }, body: JSON.stringify(body) }).then(J);
const get = (p, headers = {}) => mf.dispatchFetch(base + p, { headers: { "cf-connecting-ip": ip(), ...headers } }).then(J);
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: n }) })); return { "x-account-id": d.accountId, "x-account-secret": d.secret }; };
const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const CAT = ns.get(ns.idFromName("global"));
const cat = async (path, body) => (await CAT.fetch(`https://do/${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {})).json();
const roundOf = async (code) => { const r = await get(`/api/round/${code}`); return r.state || r; };

const REC = await cat("upsert", { name: "Category Glen Golf Club", where: "Glen, ON", holes: BLUE.holes, tees: CAT_TEES, defaultTee: "Blue", source: "provider", coordSrc: "provider", lat: 45.5, lng: -75.5 });
const recCard = async () => (await get(`/api/courses/${REC.id}`));
{ const c = await recCard(); const w = (c.tees || []).find((t) => t.name === "White");
  ok(typeof REC.id === "string" && w && w.holes[0].byCat?.F?.par === 5 && w.ratings?.F?.rating === 75.3, "setup: an authoritative catalog course whose White tee prints a women's row and rating"); }
const IDENT = { courseName: "Category Glen Golf Club", courseWhere: "Glen, ON", courseId: REC.id, lat: 45.5, lng: -75.5 };
const whiteBase = plain(WHITE).holes, whiteF = TC.resolveTeeCard(CAT_TEES, "White", "F").holes;

console.log("2. everyday: each golfer's own row");
const mkCasual = (o = {}) => post("/api/round", { name: "Sat", formats: { net: true, gross: true }, handicapMode: "perHole", ...IDENT, teeName: "White", defaultTee: "White", tees: CAT_TEES, course: whiteBase, courseLayout: "18",
  players: [{ id: "p1", name: "Sam", hcp: 5, cat: "" }, { id: "p2", name: "Ann", hcp: 5, cat: "F" }, { id: "p3", name: "Bo", hcp: 5, tee: "Blue" }, { id: "p4", name: "Cy", hcp: 5, cat: "S" }], ...o });
const c1 = await mkCasual({ playerCards: { p1: { tee: "White", category: "F", holes: whiteF.map((h) => ({ ...h, par: 3 })) } } });
const st1 = await roundOf(c1.code);
ok(c1.status === 200 && st1.playerCards && !st1.playerCards.p1, `a client-authored player card is never stored; the golfer on the tee's own row has none (${c1.status})`);
{ const a = st1.playerCards?.p2;
  ok(a && a.tee === "White" && a.category === "F" && a.src === "catalog" && a.rating === 75.3 && a.slope === 131 && a.holes.length === 18 && a.holes[0].par === 5 && a.holes[0].si === 15 && a.holes[2].si === 1 && a.holes[0].yards === WHITE.holes[0].yards,
    `the golfer on the women's row is stored with the CATALOG's par, stroke index, yardage, rating and slope (${JSON.stringify(a && { t: a.tee, c: a.category, s: a.src, r: a.rating, sl: a.slope, h1: a.holes?.[0] })})`);
  const b = st1.playerCards?.p3;
  ok(b && b.tee === "Blue" && b.category === null && b.rating === 72.4 && b.holes[0].yards === BLUE.holes[0].yards && b.holes[0].par === 4, "a golfer on another tee is stored with that tee's card");
  ok(!st1.playerCards?.p4 && !st1.players.find((p) => p.id === "p4").cat, "a category the card does not print is dropped: that golfer plays the round's card (the round still starts)");
  ok(st1.players.find((p) => p.id === "p2").cat === "F" && st1.players.find((p) => p.id === "p3").tee === "Blue" && st1.course[0].par === 4 && st1.course[0].si === 1 && !st1.teeCategory, "the round's own card is untouched; each golfer carries their choice"); }
{ // strokes, net and points from each golfer's own row: everyone has 5 strokes
  const st = { ...st1, scores: { p1: { 1: 5, 3: 3 }, p2: { 1: 5, 3: 3 }, p3: { 1: 5, 3: 3 } } };
  const P = (id) => st.players.find((p) => p.id === id), H = (n) => st.course.find((h) => h.num === n);
  ok(GOLF.popsOn(st, P("p1"), H(1)) === 1 && GOLF.popsOn(st, P("p2"), H(1)) === 0, "hole 1: the golfer on the tee's row receives a stroke (SI 1), the golfer on the women's row does not (SI 15)");
  ok(GOLF.popsOn(st, P("p1"), H(3)) === 0 && GOLF.popsOn(st, P("p2"), H(3)) === 1, "hole 3: the other way round (SI 15 against SI 1)");
  const net = GOLF.computeStandings(st, "net"), row = (id) => net.find((r) => r.id === id);
  ok(row("p1").net === 7 && row("p1").toParNet === 0 && row("p1").toParGross === 1, `tee's row: 5 and 3 gross, one stroke on hole 1, par 4 + 3 (net ${row("p1").net}, ${row("p1").toParNet})`);
  ok(row("p2").net === 7 && row("p2").toParNet === -1 && row("p2").toParGross === 0, `women's row: the same scores, one stroke on hole 3, par 5 + 3 (net ${row("p2").net}, ${row("p2").toParNet})`);
  const sf = GOLF.computeStandings(st, "stableford");
  ok(sf.find((r) => r.id === "p1").points === 4 && sf.find((r) => r.id === "p2").points === 5, "Stableford points follow each golfer's own par and strokes (4 against 5 for identical scores)");
  // the catalog engines (GAMES9) read the same per-golfer rows
  const { cards, handicaps } = G9.cardsFromRound(st);
  ok(cards.playerHoles && cards.playerHoles.p2[0].par === 5 && !cards.playerHoles.p1, "the game catalog receives each golfer's own rows");
  const g = G9.scoreGame("stableford", { competition: "net", allowance: [100] }, cards, handicaps);
  const val = (id) => g.rows.find((r) => r.key === id)?.value;
  ok(g.ok && val("p1") === 4 && val("p2") === 5, `a catalog Stableford board agrees (${val("p1")} / ${val("p2")})`); }
{ // the round is NOT on the catalog's card (the golfer edited par on Home): its own tee list is the card
  const mine = CAT_TEES.map((t) => ({ ...t, holes: t.holes.map((h, i) => (i === 5 ? { ...h, par: 4 } : h)) }));
  const c = await mkCasual({ tees: mine, course: plain(mine[1]).holes });
  const st = await roundOf(c.code);
  ok(c.status === 200 && st.playerCards?.p2?.src === "round" && st.playerCards.p2.holes[5].par === 4 && st.playerCards.p2.holes[0].par === 5, `an edited card is the round's card: the women's row comes from the round's own tee list (${st.playerCards?.p2?.src})`); }
{ const c = await mkCasual({ players: [{ id: "p1", name: "Sam", hcp: 5 }, { id: "p2", name: "Ann", hcp: 9 }] }); const st = await roundOf(c.code);
  ok(c.status === 200 && !st.playerCards && !st.teeCategory, "no choice sent: nothing is stored and nothing changes (older clients)"); }

console.log("3. outing: one category for the round, checked against the catalog");
const outing = (o = {}) => post("/api/round", { name: "Outing", outing: true, roundType: "outing", formats: { net: true, gross: true }, ...IDENT, teeName: "White", defaultTee: "White", tees: CAT_TEES, course: whiteF, teeCategory: "F", rating: 75.3, slope: 131, players: [{ id: "p1", name: "A", hcp: 5, cat: "" }], ...o });
{ const r = await outing(); const st = r.code ? await roundOf(r.code) : {};
  ok(r.status === 200 && st.teeCategory === "F" && st.course[0].par === 5 && st.course[0].si === 15 && st.rating === 75.3 && st.slope === 131 && st.courseSource === "catalog" && !st.playerCards && !st.players[0].cat && !("teeCard" in st),
    `the women's row with its own rating is accepted and snapshotted; a per-golfer choice is not taken in a competition (${r.status} ${r.error || ""} ${st.teeCategory} ${st.rating})`);
  const no = await outing({ teeCategory: undefined });
  ok(no.status === 422 && no.error === "tee-card-mismatch", `the same rows WITHOUT the category are refused: they are not the tee's own (${no.status} ${no.error})`);
  const rs = await outing({ rating: 70.1, slope: 124 });
  ok(rs.status === 422 && rs.error === "tee-card-mismatch" && /rating and slope/.test(rs.message || ""), `the women's row with the men's rating and slope is refused (${rs.status} ${rs.error})`);
  const un = await outing({ teeCategory: "S" });
  ok(un.status === 422 && un.error === "tee-category-unknown", `a category this tee's card does not print is refused (${un.status} ${un.error})`);
  const mix = await outing({ course: whiteBase });
  ok(mix.status === 422 && mix.error === "tee-card-mismatch", "the category with the tee's own rows is refused too");
  const c = await recCard(); const w = c.tees.find((t) => t.name === "White");
  ok(w.holes[0].par === 4 && w.holes[0].si === 1 && w.holes[0].byCat.F.par === 5 && c.holes[0].par === 4, "the catalog's own rows are unchanged: a category round never banks its row as the tee's"); }

console.log("4. history: one golfer's tee / category corrected on its own (casual only)");
{ const fix = (code, token, body) => post(`/api/round/${code}/card-correction`, { token, ...body });
  const info = await get(`/api/round/${c1.code}/card-correction`, { "x-round-token": c1.adminToken });
  ok(info.ok && info.players.length === 4 && info.players.find((p) => p.id === "p2").category === "F" && info.players.find((p) => p.id === "p1").category === null && JSON.stringify(info.teeCats.White) === JSON.stringify([{ value: "", label: "Men" }, { value: "F", label: "Women" }]) && !info.teeCats.Blue,
    "the correction sheet is told each golfer's tee and category and which tees print more than one row");
  const a = await fix(c1.code, c1.adminToken, { player: "p1", tee: "White", category: "F" });
  let st = await roundOf(c1.code);
  ok(a.ok && a.kind === "player" && st.playerCards.p1.category === "F" && st.playerCards.p1.holes[0].par === 5 && st.playerCards.p2.category === "F" && st.playerCards.p3.tee === "Blue" && st.course[0].par === 4 && st.players.find((p) => p.id === "p1").cat === "F" && st.cardFix,
    `one golfer is moved to the women's row; the others and the round's own card are untouched (${a.status} ${a.error || ""})`);
  const b = await fix(c1.code, c1.adminToken, { player: "p3", tee: "White", category: null });
  st = await roundOf(c1.code);
  ok(b.ok && !st.playerCards.p3 && !st.players.find((p) => p.id === "p3").tee && st.playerCards.p1 && st.playerCards.p2, "a golfer moved back to the round's tee simply plays the round's card again");
  const again = await fix(c1.code, c1.adminToken, { player: "p3", tee: "White", category: null });
  ok(again.ok && again.unchanged === true, "saving what is already recorded changes nothing");
  const bad = await fix(c1.code, c1.adminToken, { player: "p1", tee: "White", category: "S" }), badP = await fix(c1.code, c1.adminToken, { player: "p9", tee: "Blue" });
  ok(bad.status === 422 && bad.error === "tee-unknown" && badP.status === 422 && badP.error === "player-unknown", "an unprinted category or an unknown golfer is refused, nothing changed");
  ok((await fix(c1.code, "wrong-token", { player: "p1", tee: "Blue" })).status === 403, "only the round's coordinator (or the account that started it) may correct a golfer's tee");
  ok(a.audit.at(-1).kind === "player" && a.audit.at(-1).player === "p1" && a.audit.at(-1).card.category === "F", "the audit trail names the golfer and the card they were moved to");
  const rv = await fix(c1.code, c1.adminToken, { revert: true });
  st = await roundOf(c1.code);
  ok(rv.ok && !st.playerCards.p1 && st.playerCards.p2.category === "F" && st.playerCards.p3.tee === "Blue" && !st.cardFix, "restoring the first record brings back every golfer's card as played");
  const o = await outing(); const oa = await fix(o.code, o.adminToken, { player: "p1", tee: "White", category: null });
  ok(oa.status === 409 && oa.error === "protected", `a competition round's cards cannot be changed from personal history (${oa.status} ${oa.error})`);
  const wt = await fix(c1.code, c1.adminToken, { tee: "Blue" }); st = await roundOf(c1.code);
  ok(wt.ok && st.teeName === "Blue" && st.playerCards.p2.tee === "White" && st.playerCards.p2.category === "F", "a whole-round tee correction still works and keeps a golfer's own card"); }

console.log("5. league: the week's category decides par, strokes and course handicaps");
const TZ = "America/Toronto";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
{ const V2 = { "x-league-client": "2" };
  const CH = await acct("Commissioner");
  const c = await post("/api/league/create", { name: "Ladies League", tz: TZ }, CH);
  const A = { "x-league-admin": c.adminSecret, ...CH, ...V2 };
  const adm = (op, body = {}) => post(`/api/league/${c.code}/admin`, { op, ...body }, A);
  const sid = (await adm("season.save", { season: { name: "2026", start: addDays(today, -60), end: addDays(today, 60), format: "net", points: [10, 8, 6, 5], participation: 1, dropWorst: 0, flightMode: "none", bands: [{ name: "A", max: null }], subsCount: true } })).seasons[0].id;
  const course = (o = {}) => ({ id: REC.id, name: "Category Glen Golf Club", where: "Glen, ON", teeName: "White", teeCategory: "F", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: F_PARS, si: F_SI, yards: WHITE.holes.map((h) => h.yards), rating: 75.3, slope: 131, ...o });
  const mkEv = async (name, crs) => (await adm("event.save", { event: { seasonId: sid, date: today, holes: 18, name, course: crs } })).events.find((e) => e.name === name);
  const join = async (name) => { const h = await acct(name); const j = await post(`/api/league/${c.code}/join`, { name, hcp: 10 }, h); return { "x-league-token": j.memberToken, ...V2, ...h }; };
  const start = (M, body) => post(`/api/league/${c.code}/start`, body, M);
  const AMY = await join("Amy Day"), BEA = await join("Bea Ross"), CAZ = await join("Caz Young");
  const E1 = await mkEv("Women's card", course());
  ok(E1.course.teeCategory === "F", "the week's course keeps the category it was picked with");
  const s1 = await start(AMY, { eventId: E1.id }); const st = s1.roundCode ? await roundOf(s1.roundCode) : {};
  // Course Handicap, index 10: women 10 x 131/113 + (75.3 - 73) = 13.9 -> 14; the tee's own row would give 10 x 124/113 + (70.1 - 72) = 9.07 -> 9
  ok(s1.ok && s1.courseCheck === "catalog" && st.teeCategory === "F" && st.course[0].par === 5 && st.course[0].si === 15 && st.course[2].si === 1 && st.rating === 75.3 && st.slope === 131 && st.players[0].hcp === 14,
    `the round is on the women's row with its rating: course handicap 14, not the tee row's 9 (${s1.status} ${s1.error || ""} hcp ${st.players?.[0]?.hcp} ${st.teeCategory})`);
  const E2 = await mkEv("Borrowed rating", course({ rating: 70.1, slope: 124 }));
  const s2 = await start(BEA, { eventId: E2.id });
  ok(!s2.ok && s2.status === 422 && s2.error === "tee-card-mismatch" && s2.recover === "commissioner", `the women's row with the tee row's rating is refused at the start (${s2.status} ${s2.error})`);
  const E3 = await mkEv("Rows without category", course({ teeCategory: undefined }));
  const s3 = await start(CAZ, { eventId: E3.id });
  ok(!s3.ok && s3.error === "tee-card-mismatch", `the women's rows without the category are not the tee's card (${s3.error})`); }

console.log("6. tournament: frozen playing handicaps from the category's card");
{   const OWN = await acct("Sam Owner");
  const org = (await post("/api/org/create", { name: "Glen CC" }, OWN)).orgId;
  const G = []; for (const n of ["Ava Reed", "Bea Cole"]) G.push(await acct(n));
  const tcourse = (o = {}) => ({ id: REC.id, name: "Category Glen Golf Club", where: "Glen, ON", teeName: "White", teeCategory: "F", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: F_PARS, si: F_SI, yards: WHITE.holes.map((h) => h.yards), rating: 75.3, slope: 131, ...o });
  const create = (name, crs) => post(`/api/org/${org}/tournament`, { cfg: { name, startsAt: Date.now() + 2 * 3600000, course: crs, format: "net", allowance: 100, rounds: 1, checkin: "none", groupSize: 4 } }, OWN);
  const cr = await create("Ladies Open", tcourse());
  const adm = (b) => post(`/api/org/${org}/tournament/${cr.code}/admin`, b, OWN);
  await adm({ action: "publish" });
  { let k = 0; for (const g of G) await post(`/api/tournament/${cr.code}/register`, { name: ["Ava Reed", "Bea Cole"][k++], hcpIndex: 10 }, g); }
  await adm({ action: "drawGroups" });
  const started = await adm({ action: "start" });
  const v = await get(`/api/tournament/${cr.code}`, OWN);
  const phs = (v.field || []).map((e) => e.playingHcp);
  // index 10 on the women's row: 10 x 131/113 + (75.3 - 73) = 13.9 -> 14 (the tee's own row would freeze 9)
  ok(cr.ok === true && started.ok === true && v.frozen?.course?.teeCategory === "F" && v.frozen.course.rating === 75.3 && phs.length === 2 && phs.every((x) => x === 14), `the event starts on the women's row; index 10 freezes at playing handicap 14 (${cr.error || ""} ${started.error || ""} ${JSON.stringify(phs)})`);
  const st = await roundOf(cr.code);
  ok(st.course && st.course[0].par === 5 && st.course[0].si === 15 && st.teeCategory === "F", "its scoring round is on the women's par and stroke index");
  const t2 = await create("Borrowed rating Open", tcourse({ rating: 70.1, slope: 124 }));
  ok(t2.ok === false && t2.status === 422 && t2.error === "tee-card-mismatch" && !t2.code, `the women's row with the tee row's rating is refused when the event is created (${t2.status} ${t2.error})`);
  const t3 = await create("Unknown category Open", tcourse({ teeCategory: "S" }));
  ok(t3.ok === false && t3.error === "tee-category-unknown" && !t3.code, `a category the tee does not print is refused (${t3.error})`);
  // a draft saved before the catalog changed is checked again at the start
  const cr4 = await create("Changed later Open", tcourse()); const adm4 = (b) => post(`/api/org/${org}/tournament/${cr4.code}/admin`, b, OWN);
  await adm4({ action: "publish" }); await post(`/api/tournament/${cr4.code}/register`, { name: "Ava Reed", hcpIndex: 10 }, G[0]); await adm4({ action: "drawGroups" });
  const rec = await get(`/api/courses/${REC.id}`);
  const chg = await post("/api/admin/courses/correct", { id: REC.id, baseVersion: rec.version, reason: "women's hole 2 par from the printed card", evidence: "printed card, women's par row", holes: [{ num: 2, tee: "White", category: "F", par: 6 }] }, { "x-admin-key": "ADMINKEY" });
  const s4 = await adm4({ action: "start" });
  ok(chg.ok === true && s4.ok === false && s4.status === 422 && s4.error === "tee-card-mismatch", `after the catalog's women's row is corrected, the stale draft cannot start (${chg.error || ""} ${s4.status} ${s4.error})`); }

console.log("7. Ryder Cup: the course snapshot carries the category");
{ const cns = await mf.getDurableObjectNamespace("CUP_EVENT");
  const mk = async (code, crs) => { const s = cns.get(cns.idFromName(code)); await s.fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, adminToken: "t".repeat(20), name: "Cup", env: "prod", owner: null, course: crs }) }); return (await mf.dispatchFetch(`${base}/api/cup/${code}`)).json(); };
  const nowTees = (await get(`/api/courses/${REC.id}`)).tees; const whiteF2 = TC.resolveTeeCard(nowTees, "White", "F").holes;
  ok(whiteF2[1].par === 6, "setup: the catalog's women's row now has a par 6 on hole 2");
  const cc = (o = {}) => ({ name: "Category Glen Golf Club", where: "Glen, ON", catalogCourseId: REC.id, teeName: "White", teeCategory: "F", layout: "18", holes: whiteF2, rating: 75.3, slope: 131, ...o });
  const s1 = await mk("CUPCAT1", cc()); const snap = s1.courses?.[s1.defaultCourseId];
  ok(snap && snap.teeCategory === "F" && snap.rating === 75.3 && snap.slope === 131 && snap.holes[0].par === 5 && snap.holes[0].si === 15, `the Cup's course snapshot is the women's row with its rating (${JSON.stringify(snap && { c: snap.teeCategory, r: snap.rating })})`);
  const s2 = await mk("CUPCAT2", cc({ rating: 70.1, slope: 124 }));
  ok(s2 && !s2.defaultCourseId, "a Cup on the women's row with the tee row's rating gets no course snapshot");
  const s5 = await mk("CUPCAT5", cc({ holes: whiteF }));
  ok(s5 && !s5.defaultCourseId, "a Cup on the women's row as it was BEFORE the catalog correction gets no snapshot");
  const s3 = await mk("CUPCAT3", cc({ teeCategory: undefined }));
  ok(s3 && !s3.defaultCourseId, "the women's rows without the category are refused for a Cup too");
  const s4 = await mk("CUPCAT4", cc({ teeCategory: undefined, holes: whiteBase, rating: 70.1, slope: 124 }));
  ok(s4 && s4.courses?.[s4.defaultCourseId]?.holes[0].par === 4 && !s4.courses[s4.defaultCourseId].teeCategory, "the tee's own row is accepted as before, with no category"); }

await mf.dispose();
console.log(`\n${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
