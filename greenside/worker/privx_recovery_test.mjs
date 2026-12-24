// Privacy closure — STORED DATA AND ROLLBACK, on one storage carried through four builds:
//   1. the build that was live (19749e4, built from git history): accounts, rounds and one-sided "friends" are written
//      by that real build, and the exposure is reproduced (a stranger holding an id reads the rounds)
//   2. UPGRADE to this build: nothing written under 19749e4 grants visibility (one-sided records in either direction,
//      or both); requests from the old cached app in its old shapes open nothing; consent then works as designed
//   3. ROLLBACK, two ways, each on its own copy of the storage this build wrote:
//        bare 19749e4  -> the exposure is open again (why a bare rollback is not allowed)
//        19749e4 + docs/review/p12/accept/rollback_privacy.patch -> no rounds for anyone, and every other answer is
//        the same as bare 19749e4 (the newer rows and fields do not break the old build)
//   4. ROLL FORWARD again from the patched build: a removal made during the rollback still holds, a one-sided add made
//      during it grants nothing, pending / blocked / privacy are as they were left
// The old builds are built from git history. If that cannot be done the test prints SKIPPED and exits 1.
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/privx_recovery_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { mkdtempSync, existsSync, symlinkSync, mkdirSync, rmSync, cpSync } from "node:fs";
import { execSync } from "node:child_process"; import { tmpdir } from "node:os"; import { join } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Privacy closure: stored data from the live build, rollback and roll-forward");
const ROOT = process.cwd(), LIVE = process.env.PRIVX_LIVE || "19749e456813bd2c063df84eafa3cd033727477b", PATCH = join(ROOT, "docs/review/p12/accept/rollback_privacy.patch");
const OLD = join(ROOT, "privx_live_bundle.mjs"), PATCHED = join(ROOT, "privx_patched_bundle.mjs"), NEW = join(ROOT, process.env.PRIVX_BUNDLE || "worker_bundle.mjs");
const buildOld = (out, patch) => { const W = mkdtempSync(join(tmpdir(), "privx-b-")); rmSync(out, { force: true });
  try { try { execSync(`git cat-file -e ${LIVE}^{commit}`, { stdio: "ignore" }); } catch { try { execSync(`git fetch --quiet --depth=1 origin ${LIVE}`, { stdio: "ignore", timeout: 90000 }); } catch { /* reported as skipped below */ } }
    execSync(`git cat-file -e ${LIVE}^{commit}`, { stdio: "ignore" });
    const G = join(W, "greenside"); mkdirSync(G); execSync(`git archive ${LIVE} worker src run_all_tests.sh | tar -x -C "${G}"`, { cwd: ROOT, stdio: "ignore", shell: "/bin/bash" });
    if (patch) execSync(`git apply -p1 "${patch}"`, { cwd: W, stdio: "inherit" });       // W is outside any repository: a plain patch application
    symlinkSync(join(ROOT, "node_modules"), join(G, "node_modules"));
    execSync(`npx esbuild "${join(G, "worker", "index.ts")}" --bundle --format=esm --outfile="${out}" --log-level=error`, { cwd: ROOT, stdio: "inherit" });
  } catch { rmSync(out, { force: true }); }
  return existsSync(out); };
if (!buildOld(OLD) || !buildOld(PATCHED, PATCH)) { console.log(`  SKIPPED: the live build (${LIVE}) or its patched form could not be built here, so nothing was exercised`); console.log("0 passed, 0 failed"); process.exit(1); }

const DO = (c) => ({ className: c, useSQLite: true }); const DIR = mkdtempSync(join(tmpdir(), "privx-r-")); const PERSIST = join(DIR, "state");
let mf = null, ipn = 0;
const start = async (script, persist = PERSIST) => { if (mf) await mf.dispose();
  mf = new Miniflare({ modules: true, scriptPath: script, compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" }, durableObjectsPersist: persist, outboundService: () => new Response("no network", { status: 599 }),
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; };
const J = async (r) => { const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* text */ } return { ...(j && typeof j === "object" && !Array.isArray(j) ? j : {}), s: r.status, _text: t }; };
const rq = (m) => (p, a, b) => mf.dispatchFetch("http://localhost" + p, { method: m, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}` }, ...(b && m !== "GET" ? { body: JSON.stringify(b) } : {}) }).then(J);
const put = rq("PUT"), get = rq("GET"), post = rq("POST");
const signup = async (username, name) => { const d = await post("/api/account/signup", null, { username, password: "secret-pw-1", name }); if (!d.ok) throw new Error("signup " + username + " " + d._text); return { id: d.accountId, secret: d.secret, username, name }; };
const holes = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));
const snap = (code, at, s) => ({ code, me: "p1", savedAt: at, endedAt: at, name: "Round " + code, courseName: "Zqx Links " + code.slice(-1), course: holes, players: [{ id: "p1", name: "A", hcp: 10 }, { id: "p2", name: "Secretpartner", hcp: 3 }], scores: { p1: Object.fromEntries(holes.map((h) => [h.num, s])), p2: Object.fromEntries(holes.map((h) => [h.num, 3])) }, stats: { p1: Object.fromEntries(holes.map((h) => [h.num, { putts: 2 }])) }, source: "casual" });
const SNAPSHOT = /PRVR\d|Secretpartner|"scores"|"players"/, ANY = /PRVR\d|Secretpartner|"scores"|"players"|Zqx Links/;
const card = (viewer, owner) => get(`/api/account/card/${owner.id}`, viewer), view = (viewer, owner) => get(`/api/friends/view/${owner.id}`, viewer);
const T = Date.parse("2026-06-01T12:00:00Z");

// ================================================================ 1. the build that was live
await start(OLD);
ok((await get("/api/version", null)).version === "v133", "1: running the real 19749e4 build");
const ANA = await signup("ana_privr", "Ana Ruiz"), EVE = await signup("eve_privr", "Eve Stone"), LEG = await signup("leg_privr", "Leg Oldway"), MUT = await signup("mut_privr", "Mut Bothway"), REV = await signup("rev_privr", "Rev Listed");
const BEN = await signup("ben_privr", "Ben Ross"), CAL = await signup("cal_privr", "Cal Dunn"), DAN = await signup("dan_privr", "Dan Blocked");
ok((await put("/api/account/round", ANA, snap("PRVR1", T, 5))).ok === true && (await put("/api/account/round", ANA, snap("PRVR2", T + 86400000, 4))).ok === true, "1: Ana's two rounds are stored by the live build");
await post("/api/account/friends", LEG, { add: { id: ANA.id, name: "Ana Ruiz" } });                                          // Leg lists Ana
await post("/api/account/friends", ANA, { add: { id: REV.id, name: "Rev Listed" } });                                        // Ana lists Rev (Rev never listed her)
await post("/api/account/friends", MUT, { add: { id: ANA.id, name: "Ana Ruiz" } }); await post("/api/account/friends", ANA, { add: { id: MUT.id, name: "Mut Bothway" } }); // each lists the other
{ const c = await card(EVE, ANA);
  ok(c.s === 200 && c.rounds.length === 2 && SNAPSHOT.test(c._text), `1: DEFECT REPRODUCED on the live build: a stranger holding Ana's id reads her full round snapshots (${c.s}, ${c.rounds?.length} rounds)`);
  ok((await card(LEG, ANA)).rounds.length === 2, "1: the live build's one-sided friend reads them too (no consent was ever asked)"); }

// ================================================================ 2. upgrade to this build
await start(NEW);
{ for (const [who, A] of [["a stranger", EVE], ["a golfer who listed Ana under the live build", LEG], ["a golfer Ana listed under the live build", REV], ["a pair who listed each other under the live build", MUT]]) {
    const c = await card(A, ANA), v = await view(A, ANA);
    ok(c.s === 403 && v.s === 403 && !ANY.test(c._text + v._text), `2: after the upgrade ${who} reads nothing (${c.s}/${v.s})`); }
  const la = await get("/api/friends", ANA), lm = await get("/api/friends", MUT);
  ok(la.friends.length === 0 && lm.friends.length === 0 && la.privacy.rounds === false && la.privacy.stats === false, "2: records from the live build are not friendships: Ana has no friends and shares nothing");
  const meA = await get("/api/account/me", ANA);
  ok(meA.rounds.length === 2 && meA.friends.length === 2 && meA.friends.some((f) => f.id === MUT.id), "2: Ana's own rounds and her playing-partner list came through the upgrade unchanged");
  // Ana switches sharing on: it applies to accepted friends only, so the legacy records still see nothing
  await put("/api/friends/privacy", ANA, { rounds: true, stats: true });
  for (const [who, A] of [["listed Ana", LEG], ["listed by Ana", REV], ["listed each other", MUT]]) { const c = await card(A, ANA), v = await view(A, ANA); ok(c.s === 403 && v.s === 403 && !ANY.test(c._text + v._text), `2: with Ana sharing to friends, the legacy record (${who}) still reads nothing`); }
  // the old cached app: its add-by-code step (card read, then add) and a repeat add
  const oldAdd = await card(EVE, ANA); await post("/api/account/friends", EVE, { add: { id: ANA.id, name: "Ana" } }); await post("/api/account/friends", EVE, { add: { id: ANA.id, name: "Ana" } });
  ok(oldAdd.s === 403 && (await card(EVE, ANA)).s === 403 && (await view(EVE, ANA)).s === 403, "2: the old cached app's add-a-friend requests open nothing");
  ok(!(await get("/api/friends", ANA)).incoming.length, "2: and they put no request in front of Ana");
  // consent
  await post("/api/friends/request", BEN, { username: "ana_privr" }); await post("/api/friends/respond", ANA, { id: BEN.id, accept: true });
  await post("/api/friends/request", DAN, { username: "ana_privr" }); await post("/api/friends/respond", ANA, { id: DAN.id, accept: true }); await post("/api/friends/block", ANA, { id: DAN.id, on: true });
  await post("/api/friends/request", CAL, { username: "ana_privr" });
  const v = await view(BEN, ANA), c = await card(BEN, ANA);
  ok(v.s === 200 && v.rounds.length === 2 && v.stats.rounds === 2 && !SNAPSHOT.test(v._text) && c.rounds.length === 2 && !SNAPSHOT.test(c._text), "2: an accepted friend sees the summaries Ana chose to share, never a snapshot");
  ok((await view(CAL, ANA)).s === 403 && (await view(DAN, ANA)).s === 403, "2: pending and blocked read nothing");
  ok((await put("/api/account/hcp", ANA, { index: 12.4 })).ok === true && (await put("/api/account/round", ANA, snap("PRVR3", T + 2 * 86400000, 5))).ok === true, "2: this build writes a seed and a third round (storage the old build will meet)"); }
await mf.dispose(); mf = null;
const BARE = join(DIR, "bare"), PAT = join(DIR, "patched"); cpSync(PERSIST, BARE, { recursive: true }); cpSync(PERSIST, PAT, { recursive: true });

// ================================================================ 3. rollback
const AUD = [["stranger", EVE], ["legacy one-sided", LEG], ["legacy pair", MUT], ["pending", CAL], ["accepted friend", BEN], ["blocked", DAN]];
const READS = [["GET", "/api/account/me", ANA], ["GET", "/api/account/me", BEN], ["GET", "/api/account/me", MUT], ["GET", "/api/account/find?u=ana_privr", EVE], ["GET", "/api/account/find?u=nobody_here", EVE], ["GET", "/api/account/username-available?u=ana_privr", null], ["GET", "/api/account/me", null], ["GET", "/api/version", null], ["GET", "/api/account/card/" + ANA.id, null]];
const readAll = async () => { const out = {}; for (const [m, p, A] of READS) { const r = await rq(m)(p, A); out[`${m} ${p} as ${A ? A.name : "signed out"}`] = r.s + " " + r._text; } return out; };
await start(OLD, BARE);
{ const bad = []; for (const [who, A] of AUD) { const c = await card(A, ANA); if (c.s === 200 && c.rounds.length === 3 && SNAPSHOT.test(c._text)) bad.push(who); }
  ok(bad.length === AUD.length, `3: BARE 19749e4 on this build's storage serves Ana's snapshots to everyone again: ${bad.join(", ")}`); }
const bareReads = await readAll();
await start(PATCHED, PAT);
{ for (const [who, A] of AUD) { const c = await card(A, ANA); ok(c.s === 200 && c.ok === true && c.name === "Ana Ruiz" && Array.isArray(c.rounds) && c.rounds.length === 0 && !ANY.test(c._text), `3: patched 19749e4, ${who}: a name and no rounds (${c._text})`); }
  ok((await card(null, ANA)).s === 401, "3: patched 19749e4: signed out is refused");
  const ns = await mf.getDurableObjectNamespace("USER_PROFILE"); const r = await ns.get(ns.idFromName(ANA.id)).fetch("https://do/card"); const t = await r.text();
  ok(r.status === 401 && !ANY.test(t), `3: patched 19749e4: the account object has no secretless card read (${r.status})`);
  const patReads = await readAll(); const diff = Object.keys(bareReads).filter((k) => bareReads[k] !== patReads[k]);
  ok(Object.keys(bareReads).length === READS.length && diff.length === 0, `3: every other answer is byte-for-byte what bare 19749e4 gives on the same storage (${diff.join("; ") || READS.length + " reads identical"})`);
  const meA = await get("/api/account/me", ANA);
  ok(meA.s === 200 && meA.rounds.length === 3 && meA.hcpSeed && meA.hcpSeed.index === 12.4 && meA.friends.some((f) => f.id === BEN.id) && meA.username === "ana_privr", "3: downgrade: the old build reads the account this build wrote (3 rounds, seed, partners incl. the accepted friend)");
  const li = await post("/api/account/login", null, { username: "ana_privr", password: "secret-pw-1" }); ok(li.ok === true && li.accountId === ANA.id, "3: downgrade: sign-in by username and password works");
  ok((await put("/api/account/round", ANA, snap("PRVR4", T + 3 * 86400000, 4))).ok === true && (await get("/api/account/me", ANA)).rounds.length === 4, "3: downgrade: saving a round works");
  ok((await put("/api/account/hcp", ANA, { index: 11.9 })).hcpSeed.rev > meA.hcpSeed.rev, "3: downgrade: the seed's revision keeps counting up");
  // what golfers do during the rollback: Rev lists Ana (one-sided), Ana removes Ben (old request shape)
  const add = await card(REV, ANA); await post("/api/account/friends", REV, { add: { id: ANA.id, name: add.name } });
  ok((await get("/api/account/me", REV)).friends.some((f) => f.id === ANA.id && f.name === "Ana Ruiz"), "3: the old Friends screen still adds a golfer by code (name from the card reply)");
  const rm = await post("/api/account/friends", ANA, { removeId: BEN.id }); ok(rm.ok === true && !rm.friends.some((f) => f.id === BEN.id), "3: Ana removes Ben during the rollback"); }

// ================================================================ 4. roll forward again (from the patched build's storage)
await start(NEW, PAT);
{ const v = await view(BEN, ANA), c = await card(BEN, ANA), r = await view(ANA, BEN);
  ok(v.s === 403 && c.s === 403 && r.s === 403 && !ANY.test(v._text + c._text), `4: Ben, removed during the rollback, reads nothing after rolling forward (${v.s}/${c.s}), nor does Ana read Ben`);
  ok(!(await get("/api/friends", ANA)).friends.some((f) => f.id === BEN.id), "4: Ben is no longer in Ana's friends");
  ok((await view(REV, ANA)).s === 403 && (await card(REV, ANA)).s === 403 && (await view(EVE, ANA)).s === 403, "4: the one-sided add Rev made during the rollback (now each lists the other) grants nothing");
  const la = await get("/api/friends", ANA);
  ok(la.privacy.rounds === true && la.privacy.stats === true && la.incoming.some((x) => x.id === CAL.id) && la.blocked.some((x) => x.id === DAN.id), "4: Ana's privacy choices, Cal's pending request and the block on Dan are as she left them");
  ok((await view(CAL, ANA)).s === 403 && (await view(DAN, ANA)).s === 403 && (await view(LEG, ANA)).s === 403 && (await view(MUT, ANA)).s === 403, "4: pending, blocked and legacy records still read nothing");
  ok((await get("/api/account/me", ANA)).rounds.length === 4, "4: the round saved during the rollback is in Ana's history"); }
await mf.dispose();
rmSync(OLD, { force: true }); rmSync(PATCHED, { force: true });
console.log(`${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
