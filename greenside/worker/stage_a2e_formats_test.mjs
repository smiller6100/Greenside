// A.2e source-hardening evidence — the scoring-format init default is SAFE:
//   (1) an explicitly selected format is preserved verbatim (never overridden to net/gross);
//   (2) a format-less creation defaults to net+gross so the leaderboard/scorecard always has a key;
//   (3) the default never produces INVALID net standings — net is valid, and an unset handicap stays
//       provisional (hcpSet:false), never a fabricated/NaN value;
//   (4) init only runs at creation (`!existing`), so a pre-existing legacy round is never silently rewritten.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2e_formats_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  console.log("A.2e — scoring-format init default: source-hardening evidence");
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "FmtClub" }))).orgId;
  const COURSE = Array.from({ length: 18 }, (_, i) => ({ num: i + 1, par: 4, si: i + 1 }));

  // (1) format-LESS org outing → defaults to net+gross
  const c1 = (await J(await post(`/api/org/${org}/outing`, A, { name: "No Formats", lat: 43, lng: -88, customCard: { reason: "test scorecard" }, course: COURSE }))).code;
  const d1 = await J(await get(`/api/org/${org}/outing/${c1}/detail`, A));
  ok(d1.ok && d1.outing.formats && d1.outing.formats.net === true && d1.outing.formats.gross === true, "(1) a format-less outing defaults to net+gross at init");
  ok(Object.keys(d1.outing.formats).filter((k) => d1.outing.formats[k]).length === 2, "(1) exactly net+gross defaulted (no extra formats fabricated)");

  // (2) an EXPLICIT single-format selection is preserved verbatim — NOT overridden to net/gross
  const c2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Stableford Only", lat: 43, lng: -88, customCard: { reason: "test scorecard" }, course: COURSE, formats: { stableford: true } }))).code;
  const d2 = await J(await get(`/api/org/${org}/outing/${c2}/detail`, A));
  ok(d2.outing.formats.stableford === true, "(2) an explicitly selected format (stableford) is preserved");
  ok(!d2.outing.formats.net && !d2.outing.formats.gross, "(2) the default did NOT inject net/gross over an explicit selection");

  // (2b) an explicit selection that EXCLUDES net (gross-only) is preserved (net stays off)
  const c3 = (await J(await post(`/api/org/${org}/outing`, A, { name: "Gross Only", lat: 43, lng: -88, customCard: { reason: "test scorecard" }, course: COURSE, formats: { gross: true, net: false } }))).code;
  const d3 = await J(await get(`/api/org/${org}/outing/${c3}/detail`, A));
  ok(d3.outing.formats.gross === true && !d3.outing.formats.net, "(2b) a gross-only selection keeps net OFF (not silently re-enabled)");

  // (3) the defaulted net standing is VALID (not NaN/fabricated); an unset handicap stays provisional.
  // Score a golfer on the format-less (now net+gross) outing, leave the handicap UNSET.
  const link1 = (await J(await post(`/api/org/${org}/outing/${c1}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "off" } }))).regLinkId;
  const pub = (await J(await post("/api/reg/resolve", null, { regLinkId: link1 }))).event.pub;
  await post("/api/reg/signup", null, { regLinkId: link1, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "NoHcp" }] });
  const gid = (await J(await get(`/api/org/${org}/outing/${c1}/registrations?status=registered&limit=5`, A))).registrations[0].golfers[0].id;
  const asg = await J(await post(`/api/org/${org}/outing/${c1}/scoring/assign`, A, { golferId: gid, group: "1" }));
  const red = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gid, secret: asg.secret, recovery: "dev-nohcp-aaaaaaaa" }));
  const wsRes = await mf.dispatchFetch(`${base}/api/round/${c1}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = wsRes.webSocket; ws.accept(); let last = null;
  ws.addEventListener("message", (e) => { if (typeof e.data === "string" && e.data.startsWith('{"type":"state"')) last = e.data; });
  await sleep(20); ws.send(JSON.stringify({ type: "identify", pid: asg.pid, sk: red.sk })); await sleep(20);
  for (let h = 1; h <= 9; h++) ws.send(JSON.stringify({ type: "score", playerId: asg.pid, hole: h, strokes: 5 }));
  await sleep(80);
  const st = JSON.parse(last).state;
  const golf = await import(process.cwd() + "/golf_bundle.mjs");
  const rs = { players: st.players, scores: st.scores, customCard: { reason: "test scorecard" }, course: COURSE, handicapMode: st.handicapMode };
  const net = golf.computeStandings(rs, "net");
  const row = net.find((r) => r.id === asg.pid);
  ok(row && Number.isFinite(row.net) && Number.isFinite(row.gross), "(3) net+gross standings are finite/valid (no NaN) on a defaulted-format round");
  ok(row.gross === 45, "(3) gross is the real sum of strokes (9 holes x 5)");
  ok(row.hcpSet === false, "(3) an unset handicap stays PROVISIONAL (hcpSet:false) — never a fabricated value");
  try { ws.close(); } catch { /* */ }

  console.log(`\nA.2e formats-default safety: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
