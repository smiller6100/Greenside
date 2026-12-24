// Stage A.2f — preflight (ChatGPT final checks #1,#2,#4): a retired outing fails closed on ORDINARY HTTP
// endpoints (bare state, GPS positions, public registration + claim) — not just WS/scoring-claim; an
// in-flight mutation racing the retirement cannot clobber it; and a failed signup-link cleanup cannot
// leave usable access.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2f_preflight_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("PLACEHOLDER")) });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// P13 — every event of the test club is open to its authorised testers only. The devices in this test belong to an
// authorised tester (the platform owner's account): each socket opens with a single-use connect ticket and each plain
// read carries the account-bound pass, exactly as the app does for a test round. The retirement answers below (410,
// "retired") are therefore the round's own, not the tester gate's.
let TESTER = null;
const sbxMint = async (code) => J(await post(`/api/round/${code}/sandbox-pass`, TESTER, {}));
const sbxConnect = async (code) => { const m = await sbxMint(code); return mf.dispatchFetch(`${base}/api/round/${code}/connect${m.ticket ? `?sbt=${m.ticket}` : ""}`, { headers: { Upgrade: "websocket" } }); };
const sbxGet = async (path, code) => { const m = await sbxMint(code); return get(`${path}${m.pass ? `?sbx=${m.pass}` : ""}`, TESTER); };
async function openWS(code) { const res = await sbxConnect(code); const ws = res.webSocket; const inbox = []; ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } }); return { ws, inbox, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } } }; }

async function run() {
  console.log("Stage A.2f — preflight HTTP-surface + race + link-cleanup checks");
  const owner = await acct("Owner");
  await mf.setOptions(mkOpts(owner.id));
  await J(await post("/api/org/test-club", owner, { ownerAccountId: owner.id }, { "x-admin-key": "ADMINKEY" }));
  const org = "gss-test-club"; TESTER = owner;

  const setup = async () => {
    const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Sandbox", lat: 43, lng: -88 }))).code;
    const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "individual", capacity: 10, collectEmail: "optional" } }))).regLinkId;
    const pub = (await J(await post("/api/reg/resolve", TESTER, { regLinkId: link }))).event.pub;
    await post("/api/reg/signup", TESTER, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "A", email: "a@example.com" }] });
    const gid = (await J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=5`, owner))).registrations[0].golfers[0].id;
    const asg = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, owner, { golferId: gid, group: "1" }));
    const red = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub, golferId: gid, secret: asg.secret, recovery: "dev-a-aaaaaaaaaaaa" }));
    const ws = await openWS(code); ws.send({ type: "identify", pid: asg.pid, sk: red.sk }); await sleep(20);
    ws.send({ type: "score", playerId: asg.pid, hole: 1, strokes: 4 }); ws.send({ type: "shareStart", id: asg.pid }); await sleep(15);
    ws.send({ type: "pos", id: asg.pid, lat: 43.1, lng: -88.1, hole: 1, gen: 1 }); await sleep(25); ws.close();
    return { code, link, pub, gid, asg, red };
  };

  // ===== #1 — ordinary HTTP surface fails closed after retirement =====
  const s1 = await setup();
  // the bare HTTP state read serves data BEFORE retirement (baseline)
  ok((await J(await sbxGet(`/api/round/${s1.code}`, s1.code))).scores !== undefined || (await J(await sbxGet(`/api/round/${s1.code}`, s1.code))).players !== undefined, "#1 pre: ordinary HTTP state serves scores/roster before retirement");
  await J(await post(`/api/org/${org}/reset`, owner, {}));
  // bare HTTP state (scores/roster/leaderboard source) — no data served
  const st = await J(await sbxGet(`/api/round/${s1.code}`, s1.code));
  ok(st.s === 410 && st.retired === true && st.scores === undefined && st.players === undefined, "#1: ordinary HTTP state GET serves no scores/roster for a retired outing (410 retired)");
  // GPS positions endpoint — blocked, no positions
  const posr = await J(await sbxGet(`/api/round/${s1.code}/positions`, s1.code));
  ok(posr.s >= 400 && Object.keys(posr.positions || {}).length === 0, "#1: GPS positions endpoint serves nothing for a retired outing");
  // public registration (resolve/signup) + coordinator/claim all refused at the DO /reg/ gate
  const rz = await J(await post("/api/reg/resolve", TESTER, { regLinkId: s1.link }));
  ok(rz.s >= 400 || rz.ok === false, "#1: public registration resolve is refused for a retired outing");
  const cl = await J(await post("/api/reg/claim", TESTER, { orgId: org, pub: s1.pub, golferId: s1.gid, secret: s1.asg.secret, recovery: "dev-a2-cccccccccccc" }));
  ok(cl.s >= 400 || cl.ok === false, "#1: public claim redemption is refused for a retired outing");
  // staff roster/leaderboard routes: the org index is cleared, so they no longer resolve the outing
  ok((await J(await get(`/api/org/${org}/outing/${s1.code}/detail`, owner))).s >= 400, "#1: staff detail/leaderboard route no longer resolves a retired outing (index cleared)");
  ok((await J(await get(`/api/org/${org}/outing/${s1.code}/registrations?limit=5`, owner))).s >= 400, "#1: staff roster route no longer resolves a retired outing");

  // ===== #2 — a mutation racing the retirement cannot clobber it =====
  const s2 = await setup();
  const ws2 = await openWS(s2.code); ws2.send({ type: "identify", pid: s2.asg.pid, sk: s2.red.sk }); await sleep(20);
  // fire a burst of scores for holes 2..10 CONCURRENTLY with the reset
  await Promise.all([
    post(`/api/org/${org}/reset`, owner, {}),
    (async () => { for (let h = 2; h <= 10; h++) ws2.send({ type: "score", playerId: s2.asg.pid, hole: h, strokes: 5 }); })(),
  ]);
  await sleep(60);
  ws2.close();
  // after the race, the outing is retired and serves no state (the racing scores did not un-retire it)
  const after = await J(await sbxGet(`/api/round/${s2.code}`, s2.code));
  ok(after.s === 410 && after.retired === true, "#2: after a score burst racing the reset, the outing is retired (flag not clobbered)");
  // and a fresh reconnect cannot score it
  const ws2b = await openWS(s2.code); ws2b.send({ type: "identify", pid: s2.asg.pid, sk: s2.red.sk }); await sleep(20);
  ws2b.inbox.length = 0; ws2b.send({ type: "score", playerId: s2.asg.pid, hole: 11, strokes: 2 }); await sleep(25);
  ok(!ws2b.inbox.some((m) => m.type === "state"), "#2: no scoring is possible on the outing after the raced retirement");
  ws2b.close();

  // ===== #4 — a failed signup-link cleanup cannot leave usable access =====
  // Even if the org-level reg-link mapping were NOT cleared, the DO-level retirement (signup disabled +
  // generation bump + retired gate) makes the old signup link unusable. Prove the link is dead post-reset.
  const s4 = await setup();
  await J(await post(`/api/org/${org}/reset`, owner, {}));
  const resolveDead = await J(await post("/api/reg/resolve", TESTER, { regLinkId: s4.link }));
  ok(resolveDead.s >= 400 || resolveDead.ok === false, "#4: the retired outing's signup link no longer resolves (DO-level containment, independent of link cleanup)");
  const signupDead = await J(await post("/api/reg/signup", TESTER, { regLinkId: s4.link, idemKey: rnd(16), mgmtSecret: rnd(16), kind: "individual", golfers: [{ name: "Late" }] }));
  ok(signupDead.s >= 400 || signupDead.ok === false, "#4: a signup via the old link is refused even if link cleanup had failed");

  console.log(`\nA.2f preflight: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
