// Stage A.2f — F3: emergency CONTAINMENT (registration-aware safe recovery), tested against PERSISTED
// A.2-managed outing data. The safe recovery for a registration incident is NOT a rollback to the pre-
// registration baseline (bebe2a6 does not enforce managed-outing scoring restrictions); it is redeploying
// THIS build with CONTAINMENT=1. Containment disables NEW registration intake while every scoring-auth
// guard stays enforced at the DO boundary, persisted data/scores are preserved, and personal/independent/
// Ryder play is unaffected.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a2f_containment_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mkOpts = (contain) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", ...(contain ? { CONTAINMENT: "1" } : {}) },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts(false)) });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.113.${(++ip) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 5000) => { const t = Date.now(); for (;;) { const v = f(); if (v) return v; if (Date.now() - t > ms) return v; await sleep(5); } }; // a reply is waited for, never guessed at
const has = (w, f) => until(() => w.inbox.some((m) => m.type === "state" && f(m.state)));
async function openWS(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  return { ws, inbox, send: (o) => ws.send(JSON.stringify(o)), close: () => { try { ws.close(); } catch { /* */ } } };
}

async function run() {
  console.log("Stage A.2f — F3 emergency containment (registration-aware safe recovery)");
  // ---- build PERSISTED managed-outing data BEFORE containment ----
  const A = await acct("Owner");
  const org = (await J(await post("/api/org/create", A, { name: "Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Managed", lat: 43, lng: -88 }))).code;
  const link = (await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 20, collectEmail: "off" } }))).regLinkId;
  const pub = (await J(await post("/api/reg/resolve", null, { regLinkId: link }))).event.pub;
  for (const n of ["A", "B"]) await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: n }] });
  const regs = (await J(await get(`/api/org/${org}/outing/${code}/registrations?status=registered&limit=10`, A))).registrations;
  const gA = regs[0].golfers[0].id, gB = regs[1].golfers[0].id;
  const asA = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, A, { golferId: gA, group: "1" }));
  const asB = await J(await post(`/api/org/${org}/outing/${code}/scoring/assign`, A, { golferId: gB, group: "1" }));
  const redA = await J(await post("/api/reg/claim", null, { orgId: org, pub, golferId: gA, secret: asA.secret, recovery: "dev-a-aaaaaaaaaaaa" }));
  // A scores a hole (persisted acknowledged score)
  let ws = await openWS(code); ws.send({ type: "identify", pid: asA.pid, sk: redA.sk }); await has(ws, () => true);
  ws.send({ type: "score", playerId: asA.pid, hole: 1, strokes: 4 }); await has(ws, (s) => s?.scores?.[asA.pid]?.["1"] === 4); ws.close();
  // a casual (personal/independent) round to prove non-registration play is unaffected
  const casual = await J(await post("/api/round", null, { name: "Casual" }));

  // ======================= ENABLE CONTAINMENT (preserves persisted storage) =======================
  await mf.setOptions(mkOpts(true));

  // (1) new registration intake is disabled
  const sg = await J(await post("/api/reg/signup", null, { regLinkId: link, idemKey: rnd(16), mgmtSecret: rnd(24), kind: "individual", golfers: [{ name: "C" }] }));
  ok(sg.s === 503 && sg.error === "registration-contained", "F3: new public signup is refused under containment");
  const ro = await J(await post(`/api/org/${org}/outing/${code}/registration`, A, { rotate: true, patch: { mode: "individual", capacity: 50 } }));
  ok(ro.s === 503 && ro.error === "registration-contained", "F3: opening/rotating a registration link is refused under containment");

  // (2) managed-outing scoring AUTHORIZATION is still enforced: an UNVERIFIED socket cannot score, and a
  // self-join is refused (guards are DO-level, independent of the containment flag).
  const wsX = await openWS(code); wsX.send({ type: "addPlayer", id: "intruder", name: "X", hcp: 0, group: "1" }); await sleep(150);
  ok(!wsX.inbox.some((m) => m.type === "session"), "F3: self-join on a managed outing is still refused under containment");
  wsX.send({ type: "identify", pid: asB.pid }); await sleep(15); // no sk → unverified
  wsX.inbox.length = 0; wsX.send({ type: "score", playerId: asB.pid, hole: 2, strokes: 2 }); await sleep(150);
  const leaked = wsX.inbox.filter((m) => m.type === "state").pop();
  ok(!(leaked?.state?.scores?.[asB.pid]?.["2"]), "F3: an unverified socket still cannot score a managed slot under containment");
  wsX.close();

  // (3) an EXISTING verified credential still scores (persisted data + acknowledged scores preserved) and
  // the earlier acknowledged score is intact.
  const wsA = await openWS(code); wsA.send({ type: "identify", pid: asA.pid, sk: redA.sk }); await has(wsA, () => true);
  const st0 = wsA.inbox.filter((m) => m.type === "state").pop();
  ok(st0?.state?.scores?.[asA.pid]?.["1"] === 4, "F3: a previously acknowledged score is preserved under containment");
  wsA.inbox.length = 0; wsA.send({ type: "score", playerId: asA.pid, hole: 3, strokes: 5 }); await has(wsA, (s) => s?.scores?.[asA.pid]?.["3"] === 5);
  const st1 = wsA.inbox.filter((m) => m.type === "state").pop();
  ok(st1?.state?.scores?.[asA.pid]?.["3"] === 5, "F3: an existing verified credential continues scoring an in-progress event under containment");
  wsA.close();

  // (4) revoked-device denial still holds: reissue A (rotate), old sk must stop scoring. (reissue is a staff
  // scoring op, not registration intake, so it remains available to contain a compromised device.)
  const re = await J(await post(`/api/org/${org}/outing/${code}/scoring/reissue`, A, { golferId: gA, confirm: true }));
  ok(re.ok && re.rotated, "F3: staff can still rotate a compromised credential under containment");
  const wsOld = await openWS(code); wsOld.send({ type: "identify", pid: asA.pid, sk: redA.sk }); await sleep(20);
  wsOld.inbox.length = 0; wsOld.send({ type: "score", playerId: asA.pid, hole: 4, strokes: 9 }); await sleep(150);
  const leak2 = wsOld.inbox.filter((m) => m.type === "state").pop();
  ok(!(leak2?.state?.scores?.[asA.pid]?.["4"] === 9), "F3: a revoked/rotated device cannot score under containment (revoked-device denial preserved)");
  wsOld.close();

  // (5) personal / independent / Ryder play is UNAFFECTED by containment. Containment only gates the two
  // registration-intake routes (/api/reg/signup, registration rotate); non-registration features never
  // touch /api/reg/*, so they are ungated by construction. Prove it: a casual/independent round is created
  // and serves live state, a Ryder Cup is created, and the account endpoint works — all under containment.
  const casual2 = await J(await post("/api/round", null, { name: "Casual Under Containment" }));
  ok(casual2.s === 200 && casual2.code, "F3: a casual/independent round is still created under containment");
  const wsCas = await openWS(casual2.code); await has(wsCas, () => true);
  ok(wsCas.inbox.some((m) => m.type === "state"), "F3: a casual round serves live scoring state under containment (personal play unaffected)");
  wsCas.close();
  // the ORIGINAL casual round's state is intact and still reachable
  const wsCas0 = await openWS(casual.code); await has(wsCas0, () => true);
  ok(wsCas0.inbox.some((m) => m.type === "state"), "F3: the pre-containment casual round is still reachable (data preserved)");
  wsCas0.close();
  const cup = await J(await post("/api/cup/create", A, { name: "Ryder" }));
  ok(cup.ok || cup.s === 200, "F3: Ryder Cup creation is unaffected by containment");
  ok((await J(await get("/api/account/me", A))).ok !== false, "F3: the account endpoint is unaffected by containment");

  // (6) a NEW org/outing create is still allowed (not registration intake) — only OPENING registration on it
  // is contained; existing scoring auth stays intact. (Create is harmless without a registration link.)
  const code2 = (await J(await post(`/api/org/${org}/outing`, A, { name: "New Under Containment", lat: 43, lng: -88 }))).code;
  ok(!!code2, "F3: creating an outing is still allowed under containment (opening its registration is not)");

  console.log(`\nA.2f F3 containment: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
