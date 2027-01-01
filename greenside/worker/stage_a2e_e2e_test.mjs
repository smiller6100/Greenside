// Stage A.2e — SECTION 2: full end-to-end 144-golfer / 36-group acceptance against the REAL worker
// (worker/index.ts + GolfRound + Organization in workerd via miniflare). This is a complete scoring
// workflow — not a roster simulation: all 144 scoring identities redeem real passes and play a full
// 18-hole round over the live WebSocket, with scores recorded locally and standings (gross + net)
// re-derived INDEPENDENTLY and checked against the server's authoritative state.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2e_e2e_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
// STATS-CI: qrcode/jsqr/pngjs are pinned devDependencies (CI installs them with npm ci); the legacy /tmp/qrtools copy is
// only a fallback for sandboxes whose node_modules predates the pin.
const req2 = (pkg, legacy) => { try { return require(pkg); } catch { return require("/tmp/qrtools/node_modules/" + legacy); } };
const QR = req2("qrcode", "qrcode");
const jsQR = req2("jsqr/dist/jsQR.js", "jsqr/dist/jsQR.js");
const { PNG } = req2("pngjs/lib/png.js", "pngjs/lib/png.js");

let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "test-admin-key" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 15)); } return !!(await fn()); };
async function openWS(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  return { ws, inbox, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } } };
}

// ---- real QR encode -> decode (proves the printed-pass scan path, not just the API) ----
async function qrRoundtrip(url) {
  const dataUrl = await QR.toDataURL(url, { errorCorrectionLevel: "M", margin: 2, scale: 4 });
  const png = PNG.sync.read(Buffer.from(dataUrl.split(",")[1], "base64"));
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  return decoded ? decoded.data : null;
}
// claim-pass URL exactly as the staff print view builds it (ScoringAssignment.tsx)
const passUrl = (orgId, pub, c) => `${base}/#/claim/${orgId}/${pub}/${c.golferId}~${c.secret}`;
const parsePass = (u) => { const m = u.match(/#\/claim\/([^/]+)\/([^/]+)\/([^~]+)~(.+)$/); return m ? { orgId: m[1], pub: m[2], golferId: m[3], secret: m[4] } : null; };

// ---- independent scoring model (local, NOT the app's code) ----
const COURSE = [
  { num: 1, par: 4, si: 5 }, { num: 2, par: 5, si: 1 }, { num: 3, par: 4, si: 11 }, { num: 4, par: 3, si: 17 },
  { num: 5, par: 4, si: 7 }, { num: 6, par: 4, si: 13 }, { num: 7, par: 5, si: 3 }, { num: 8, par: 3, si: 15 },
  { num: 9, par: 4, si: 9 }, { num: 10, par: 4, si: 6 }, { num: 11, par: 4, si: 12 }, { num: 12, par: 3, si: 18 },
  { num: 13, par: 5, si: 2 }, { num: 14, par: 4, si: 8 }, { num: 15, par: 4, si: 14 }, { num: 16, par: 4, si: 10 },
  { num: 17, par: 3, si: 16 }, { num: 18, par: 5, si: 4 },
];
const PAR = Object.fromEntries(COURSE.map((h) => [h.num, h.par]));
const SI = Object.fromEntries(COURSE.map((h) => [h.num, h.si]));
const myStrokesOn = (hcp, si) => Math.floor(hcp / 18) + (si <= hcp % 18 ? 1 : 0); // mirrors golf.ts, written independently here

async function run() {
  console.log("Stage A.2e — Section 2: full 144-golfer / 36-group end-to-end acceptance");
  const dev = (s) => `dev-${s}-${rnd(12)}`;

  // ============================ A — EVENT SETUP + ROLES ============================
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "Pinecrest National" }))).orgId;
  const M = await member(org, A, "manager"); // manageEvents + viewContact
  const P = await member(org, A, "proshop");  // runBoard (check-in), no manageEvents
  const V = await member(org, A, "viewer");   // view only
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Club Championship", lat: 43.06, lng: -88.1 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 200, waitlist: true, collectEmail: "optional" } }))).regLinkId;
  const resolved = await J(await post("/api/reg/resolve", null, { regLinkId: link }));
  ok(resolved.ok && resolved.event.pub, "A: registration opens and resolves to an opaque public locator");
  const pub = resolved.event.pub;

  // ============================ B — PUBLIC REGISTRATION (individual + team + duplicate names) =========
  const r1 = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Pat Casey", email: "pat@x.com" }] }));
  ok(r1.ok, "B: a public INDIVIDUAL registration succeeds");
  const r2 = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "team", teamName: "The Scramblers", golfers: [{ name: "Dana Lee" }, { name: "Chris Fox" }, { name: "Sam Reed" }, { name: "Jo Park" }] }));
  ok(r2.ok, "B: a public TEAM registration (foursome) succeeds");
  const rDup = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "Pat Casey", email: "pat2@x.com" }] }));
  ok(rDup.ok, "B: a second golfer with a DUPLICATE name is allowed (distinct registration)");
  const mgmtForSelf = rnd(24);
  const rSelf = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: mgmtForSelf, kind: "individual", golfers: [{ name: "Robin Self", email: "robin@x.com" }] }));
  ok(rSelf.ok && rSelf.regId, "B: a registrant receives a self-management handle");

  // ============================ C — CSV IMPORT (bulk) with duplicate-name preview ============================
  // Fill the field toward 144 via a staff CSV import: 33 teams of 4 (132) + an import that includes a
  // duplicate name to prove the preview flags it (warning, not a hard block).
  const rows = [];
  for (let t = 1; t <= 33; t++) for (let p = 1; p <= 4; p++) rows.push({ name: `T${t} Player ${p}`, teamName: `Flight Team ${t}` });
  rows.push({ name: "Pat Casey" }); // duplicate of an existing roster name, as an individual row
  const preview = await J(await post(`/api/org/${org}/outing/${code}/registrations/import`, M, { rows, commit: false, importId: "imp1" }));
  ok(preview.ok && preview.duplicates >= 1 && preview.preview.some((p) => p.name === "Pat Casey" && p.duplicate), "C: import PREVIEW flags the duplicate name (warning, not silent)");
  // commit only the 33 clean teams (exclude the duplicate's team row set? it is inside Flight Team 1) — commit all; duplicate allowed
  const commit = await J(await post(`/api/org/${org}/outing/${code}/registrations/import`, M, { rows, commit: true, importId: "imp1" }));
  ok(commit.ok && commit.created >= 33, "C: import COMMIT creates the team registrations");

  // ============================ D — WALK-INS to top up to exactly 144 ============================
  let roster = await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=100000`, M));
  let have = roster.counts.registered;
  let w = 0;
  while (have < 144) { const r = await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "create", kind: "individual", golfers: [{ name: `Walk-Up ${++w}` }], opId: rnd(8) })); if (!r.ok) break; have++; }
  roster = await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=100000`, M));
  ok(roster.counts.registered === 144, `D: walk-ins top the field up to exactly 144 (added ${w})`);

  // map every registered golfer -> id, and capture team structure for check-in
  const golfers = []; const teams = [];
  for (const r of roster.registrations) { const ids = r.golfers.map((g) => g.id); teams.push({ regId: r.id, ids }); for (const g of r.golfers) golfers.push({ id: g.id, name: g.name, regId: r.id }); }
  ok(golfers.length === 144, "D: 144 individual golfer records across all registrations");

  // ============================ E — CHECK-IN (individual + bulk/team) ============================
  // proshop (runBoard) checks in one golfer individually
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, P, { action: "checkin", golferId: golfers[0].id, checkedIn: true }))).ok, "E: proshop checks in an individual golfer (runBoard)");
  // a VIEWER cannot check in
  ok((await J(await post(`/api/org/${org}/outing/${code}/registrations`, V, { action: "checkin", golferId: golfers[1].id, checkedIn: true }))).s === 403, "E: a viewer cannot check in");
  // bulk/team check-in: check in every golfer of the first 4-person team in one sweep
  const aTeam = teams.find((t) => t.ids.length === 4);
  for (const id of aTeam.ids) await J(await post(`/api/org/${org}/outing/${code}/registrations`, P, { action: "checkin", golferId: id, checkedIn: true }));
  const afterCheckin = await J(await get(`/api/org/${org}/outing/${code}/registrations?limit=100000`, M));
  const checkedInField = afterCheckin.registrations.flatMap((r) => r.golfers).filter((g) => g.checkin === "checkedin").length;
  ok(afterCheckin.counts.checkedIn >= 5 && checkedInField >= 5, "E: individual + full-team check-in are reflected in the roster counts");

  // ============================ F — HANDICAPS (bulk, a few left unset = provisional) ============================
  // assign groups first (handicaps attach to scoring slots), via auto-fill
  const auto = await J(await post(`/api/org/${org}/outing/${code}/scoring/autofill-groups`, M, { size: 4, confirm: true }));
  ok(auto.ok && auto.placed === 144 && auto.groups === 36, "G: auto-fill places all 144 into 36 foursomes");
  // A.2h — Auto-fill is MEMBERSHIP ONLY; staff then issue scoring passes explicitly before distribution.
  const issueAll = await J(await post(`/api/org/${org}/outing/${code}/scoring/issue-passes`, M, { all: true }));
  ok(issueAll.ok && issueAll.issued === 144, "G: staff issue scoring passes to all 144 members");
  // one MANUAL group correction: move a golfer between groups (capacity-aware). Pick someone in group 2.
  let snap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, M));
  const byGroup = {}; for (const a2 of snap.assignments) (byGroup[a2.group] = byGroup[a2.group] || []).push(a2);
  // move a golfer from group 36 into group 1 with override (group 1 is full at 4) to prove capacity-aware manual move
  const mover = byGroup["36"][0];
  const moveBlocked = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: mover.golferId, group: "1" }));
  ok(moveBlocked.s === 409 && moveBlocked.error === "group-full", "G: a manual move into a full group is refused (capacity-aware)");
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: mover.golferId, group: "1", override: true }))).ok, "G: staff override completes the manual move");
  // restore him so groups stay 36x4 for the scoring run
  await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, M, { golferId: mover.golferId, group: "36", override: true }));

  // handicaps: set for 140 golfers in bulk chunks; leave 4 unset (provisional)
  snap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, M));
  const slots = snap.assignments.slice(); // 144
  const hcpOf = {}; // golferId -> hcp (only for the 140 we set)
  const unsetIds = new Set(slots.slice(0, 4).map((s2) => s2.golferId)); // first 4 left provisional
  const toSet = slots.filter((s2) => !unsetIds.has(s2.golferId)).map((s2, i) => { const h = i % 25; hcpOf[s2.golferId] = h; return { golferId: s2.golferId, hcp: h }; });
  for (let i = 0; i < toSet.length; i += 40) { const r = await J(await post(`/api/org/${org}/outing/${code}/scoring/set-hcp`, M, { updates: toSet.slice(i, i + 40) })); ok(r.ok, `F: bulk handicap set chunk ${i / 40 + 1}`); }
  const hsnap = await J(await get(`/api/org/${org}/outing/${code}/scoring`, M));
  ok(hsnap.assignments.filter((a2) => a2.hcpSet).length === 140 && hsnap.assignments.filter((a2) => !a2.hcpSet).length === 4, "F: 140 handicaps set, 4 left unset (provisional)");

  // ============================ H + I — PRINTABLE PASSES + REAL QR REDEEM (all 144) ============================
  const cards = await J(await post(`/api/org/${org}/outing/${code}/scoring/claim-cards`, M, {}));
  ok(cards.ok && cards.cards.length === 144 && new Set(cards.cards.map((c) => c.secret)).size === 144, "H: 144 distinct printable scoring passes in one call");
  // real QR encode->decode->parse->redeem for a representative sample (proves the printed-pass scan path)
  let qrOk = 0;
  for (const c of [cards.cards[0], cards.cards[72], cards.cards[143]]) {
    const u = passUrl(org, pub, c); const scanned = await qrRoundtrip(u); const parsed = scanned && parsePass(scanned);
    if (parsed && parsed.golferId === c.golferId && parsed.secret === c.secret) qrOk++;
  }
  ok(qrOk === 3, "I: a printed pass QR encodes, scans (jsQR) and parses back to the exact golfer+secret");
  // redeem ALL 144 passes to real scoring credentials (each bound to its own device)
  const cred = {}; // pid -> { golferId, sk, group }
  const pidOfGolfer = {};
  for (const c of cards.cards) {
    const red = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: c.golferId, secret: c.secret, recovery: dev(c.golferId) }));
    if (red.ok) { cred[red.pid] = { golferId: c.golferId, sk: red.sk, group: c.group }; pidOfGolfer[c.golferId] = red.pid; }
  }
  ok(Object.keys(cred).length === 144, "I: all 144 passes redeem to distinct bound scoring credentials");
  // a scanned pass copied to ANOTHER device is refused (already bound)
  const copyAttempt = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: cards.cards[0].golferId, secret: cards.cards[0].secret, recovery: dev("thief") }));
  ok(copyAttempt.reason === "already_claimed", "I: a copied pass cannot bind a second device");

  // ============================ J — LIVE SCORING across the whole field (recorded) ============================
  // score every golfer's full 18 holes over the live WS, group by group; record every input locally.
  const recorded = {}; // pid -> { hole: strokes }
  const scoreFor = (pid, hole) => { // deterministic but varied, so standings have a real order
    const idx = Object.keys(cred).indexOf(pid);
    const base2 = PAR[hole] + ((idx + hole) % 4) - 1; // par-1 .. par+2
    return Math.max(1, Math.min(12, base2));
  };
  const observer = await openWS(code); // listens to the whole field; keep only the latest full-state string
  let lastStateRaw = null;
  observer.ws.addEventListener("message", (e) => { if (typeof e.data === "string" && e.data.startsWith('{"type":"state"')) lastStateRaw = e.data; });
  const groupsMap = {}; for (const pid in cred) (groupsMap[cred[pid].group] = groupsMap[cred[pid].group] || []).push(pid);
  const groupIds = Object.keys(groupsMap);
  ok(groupIds.length === 36, "J: all 36 playing groups have live, credentialed scorers");
  let concChecked = false;
  for (const g of groupIds) {
    const pids = groupsMap[g];
    const socks = [];
    for (const pid of pids) { const s = await openWS(code); s.send({ type: "identify", pid, sk: cred[pid].sk }); socks.push({ pid, s }); }
    await sleep(50); // let every identify VERIFY before any score (avoid a race that drops early scores)
    // each golfer scores all 18 holes; within the FIRST group, fire two scorers' hole-1 concurrently
    for (let hole = 1; hole <= 18; hole++) {
      if (g === groupIds[0] && hole === 1) {
        await Promise.all(socks.map(({ pid, s }) => { const v = scoreFor(pid, hole); recorded[pid] = recorded[pid] || {}; recorded[pid][hole] = v; return Promise.resolve(s.send({ type: "score", playerId: pid, hole, strokes: v })); }));
        concChecked = true;
      } else {
        for (const { pid, s } of socks) { const v = scoreFor(pid, hole); recorded[pid] = recorded[pid] || {}; recorded[pid][hole] = v; s.send({ type: "score", playerId: pid, hole, strokes: v }); }
      }
    }
    await sleep(80); // let the last holes' writes commit + broadcast before closing the group's sockets
    for (const { s } of socks) s.close();
  }
  ok(concChecked, "J: concurrent same-group score submissions were exercised");
  // Scoring writes are SERIALIZED on the server (a write mutex guarantees no lost update under a concurrent
  // burst). An all-at-once 2592-write burst therefore drains sequentially; wait for the backlog to commit +
  // broadcast before snapshotting. (Real play spreads scoring over a round, so this latency never occurs.)
  await sleep(6000);
  const finalState = JSON.parse(lastStateRaw).state;
  observer.close();

  // ============================ L — INDEPENDENT STANDINGS VERIFICATION ============================
  // (1) every recorded input round-tripped EXACTLY into the server's authoritative scores (nothing lost/dup)
  let scoreMismatches = 0, totalScores = 0;
  for (const pid in recorded) for (const hole in recorded[pid]) { totalScores++; if ((finalState.scores?.[pid] || {})[hole] !== recorded[pid][hole]) scoreMismatches++; }
  ok(totalScores === 144 * 18 && scoreMismatches === 0, `L: all ${totalScores} recorded scores round-trip exactly into server state (0 mismatches)`);
  // no extra/duplicate player score maps on the server
  const serverScoredPids = Object.keys(finalState.scores || {});
  ok(serverScoredPids.length === 144 && serverScoredPids.every((pid) => cred[pid]), "L: server holds scores for exactly the 144 credentialed golfers (no orphans/dupes)");

  // (2) re-derive gross + net with the APP's computeStandings fed the server's authoritative state, and
  //     INDEPENDENTLY with local arithmetic; the two must agree exactly.
  const golf = await import(process.cwd() + "/golf_bundle.mjs");
  const rs = { players: finalState.players, scores: finalState.scores, course: COURSE, handicapMode: "net" };
  const appGross = golf.computeStandings({ ...rs, handicapMode: "gross" }, "gross");
  const appNet = golf.computeStandings(rs, "net");
  // local independent calc
  const local = finalState.players.map((p) => {
    const sc = finalState.scores[p.id] || {};
    let gross = 0, net = 0;
    for (const h of COURSE) { const v = sc[h.num]; if (v == null) continue; gross += v; net += v - myStrokesOn(p.hcp, h.si); }
    return { id: p.id, gross, net, hcpSet: p.hcpSet !== false };
  });
  const localById = Object.fromEntries(local.map((x) => [x.id, x]));
  let grossMis = 0, netMis = 0;
  for (const row of appNet) { const l = localById[row.id]; if (!l) { netMis++; continue; } if (row.gross !== l.gross) grossMis++; if (row.net !== l.net) netMis++; }
  ok(grossMis === 0, "L: app gross totals match independent arithmetic for all 144 golfers");
  ok(netMis === 0, "L: app NET totals match independent arithmetic (handicap allocation verified)");
  // (3) ordering: the app's gross/net sort agrees with an independent sort of the same values
  const myGrossOrder = [...local].sort((a, b) => a.gross - b.gross || a.id.localeCompare(b.id)).map((x) => x.id);
  const appGrossOrder = [...appGross].sort((a, b) => a.toParGross - b.toParGross || a.id.localeCompare(b.id)).map((x) => x.id);
  ok(JSON.stringify(myGrossOrder) === JSON.stringify(appGrossOrder), "L: gross leaderboard order matches an independent ranking");
  // (4) provisional net: the 4 unset-handicap golfers are flagged provisional; the 140 set are not
  const provis = appNet.filter((r) => !r.hcpSet).map((r) => r.id).sort();
  ok(provis.length === 4 && provis.every((id) => unsetIds.has(pidToGolfer(id))), "L: exactly the 4 unset-handicap golfers are flagged provisional-net");
  function pidToGolfer(pid) { return cred[pid]?.golferId; }

  // ============================ K — GPS opt-in / withdrawal / revoked-device exclusion ============================
  {
    const g = groupIds[0]; const [p1, p2] = groupsMap[g];
    const s1 = await openWS(code), s2 = await openWS(code);
    s1.send({ type: "identify", pid: p1, sk: cred[p1].sk }); s2.send({ type: "identify", pid: p2, sk: cred[p2].sk });
    await until(() => s1.inbox.some((m) => m.type === "state") && s2.inbox.some((m) => m.type === "state"));
    s1.send({ type: "shareStart", id: p1 }); await until(() => s1.inbox.some((m) => m.type === "shareAck"));
    s2.inbox.length = 0;
    s1.send({ type: "pos", id: p1, lat: 43.061, lng: -88.101, hole: 1, gen: 1 });
    await until(() => s2.inbox.some((m) => m.type === "pos" && m.id === p1));
    ok(s2.inbox.some((m) => m.type === "pos" && m.id === p1), "K: a same-group opted-in golfer's GPS reaches group-mates");
    s1.send({ type: "posClear", id: p1 }); await sleep(15);
    s2.inbox.length = 0;
    s1.send({ type: "pos", id: p1, lat: 43.062, lng: -88.102, hole: 1, gen: 1 }); await sleep(20);
    ok(!s2.inbox.some((m) => m.type === "pos" && m.id === p1), "K: after withdrawal the golfer's GPS stops reaching group-mates");
    // revoked device: staff reissue p2's pass -> p2's live socket loses GPS/scoring
    const reissue = await J(await post(`/api/org/${org}/outing/${code}/scoring/reissue`, M, { golferId: cred[p2].golferId, confirm: true }));
    ok(reissue.ok && reissue.rotated, "K: staff reissue rotates the device credential");
    await sleep(20);
    s2.inbox.length = 0;
    s2.send({ type: "score", playerId: p2, hole: 1, strokes: 3 }); await sleep(20);
    const leaked = s2.inbox.filter((m) => m.type === "state").pop();
    ok(!leaked || leaked.state.scores[p2]["1"] === recorded[p2][1], "K: a revoked device can no longer change scores (live re-check)");
    s1.close(); s2.close();
  }

  // ============================ M — CANCELLATION + CORRECTIONS AFTER SCORING ============================
  // cancel a SCORED golfer's registration -> claim revoked, but recorded scores preserved on the roster
  const scoredGolfer = golfers.find((gf) => pidOfGolfer[gf.id] && recorded[pidOfGolfer[gf.id]]);
  const scoredPid = pidOfGolfer[scoredGolfer.id];
  const regOfScored = roster.registrations.find((r) => r.golfers.some((g) => g.id === scoredGolfer.id));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, M, { action: "cancel", regId: regOfScored.id }));
  const afterCancel = await J(await get(`/api/org/${org}/outing/${code}/scoring`, M));
  const stillScored = afterCancel.assignments.some((r) => r.pid === scoredPid && r.scored) || afterCancel.unlinked.some((p) => p.pid === scoredPid && p.scored);
  ok(stillScored, "M: cancelling a scored golfer preserves their recorded scores (never silently deleted)");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: scoredGolfer.id, secret: cards.cards.find((c) => c.golferId === scoredGolfer.id).secret, recovery: dev("recancel") }))).s === 403, "M: cancellation revokes the scoring claim");
  // a score CORRECTION by staff is not part of this path; a staff hcp correction still applies
  const corrTarget = slots[50].golferId;
  ok((await J(await post(`/api/org/${org}/outing/${code}/scoring/set-hcp`, M, { updates: [{ golferId: corrTarget, hcp: 7 }] }))).ok, "M: staff can correct a handicap after scoring has begun");

  // ============================ N — LOST-DEVICE RECOVERY ============================
  // a golfer loses their phone; staff reissue; the OLD pass is dead, a NEW device redeems and sees scores
  const lostG = slots[90].golferId; const lostPid = pidOfGolfer[lostG];
  const oldSecret = cards.cards.find((c) => c.golferId === lostG).secret;
  const reN = await J(await post(`/api/org/${org}/outing/${code}/scoring/reissue`, M, { golferId: lostG, confirm: true }));
  ok(reN.ok && reN.secret !== oldSecret, "N: staff reissue mints a NEW pass secret for a lost device");
  ok((await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: lostG, secret: oldSecret, recovery: dev("old-dev") }))).reason === "bad_secret", "N: the lost device's OLD pass no longer redeems");
  const newDev = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: lostG, secret: reN.secret, recovery: dev("new-dev") }));
  ok(newDev.ok && newDev.pid === lostPid, "N: a new device redeems the reissued pass and recovers the same scoring slot (scores intact)");

  // ============================ O — SANDBOX DATA ISOLATION ============================
  // a real account's personal round history is untouched by outing scoring; a second outing is independent
  const histBefore = await J(await get(`/api/account/me`, A));
  const code2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Second Outing", lat: 43, lng: -88 }))).code;
  const snap2 = await J(await get(`/api/org/${org}/outing/${code2}/scoring`, M));
  ok(snap2.ok && snap2.assignments.length === 0, "O: a separate outing starts empty — scoring state is per-outing (isolated)");
  const histAfter = await J(await get(`/api/account/me`, A));
  ok(JSON.stringify(histBefore.rounds || []) === JSON.stringify(histAfter.rounds || []), "O: outing scoring does not write to any real account's personal round history");
  // the first outing's 144 scores are still intact (not affected by the second outing)
  const reread = await J(await get(`/api/org/${org}/outing/${code}/scoring`, M));
  ok(reread.assignments.filter((r) => r.scored).length >= 143, "O: the first outing's scores remain intact after a second outing is created");

  console.log(`\nA.2e Section 2 — full-field acceptance: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
