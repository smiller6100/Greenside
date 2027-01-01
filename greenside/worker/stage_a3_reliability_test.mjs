// Stage A.3 Phase A — walk-up & credential RELIABILITY (final review pass). Idempotent walk-up registration
// (retry / lost response never duplicates), capacity rollover to a new group within MAX_GROUPS, auto-placed
// walk-up is findable, and containment of an already-minted credential via staff revoke (scores preserved).
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_reliability_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.121.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (name) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; };
const sx = (a, org, code, op, b) => post(`/api/org/${org}/outing/${code}/scoring/${op}`, a, b);
const scoring = async (a, org, code) => J(await get(`/api/org/${org}/outing/${code}/scoring`, a));

async function run() {
  console.log("Stage A.3 Phase A — walk-up & credential reliability");
  const owner = await mkAccount("Owner");
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Rel", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 80, waitlist: true, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "Core", golfers: ["Ann", "Bo", "Cy", "Di"].map((n) => ({ name: n })), opId: rnd(8) }));
  const sc = await scoring(owner, org, code);
  const pub = sc.pub;
  await J(await sx(owner, org, code, "set-walkup-mode", { mode: "open" }));

  // ---- 1) idempotent walk-up: a retry / lost response with the SAME opId never creates a duplicate ----
  const op1 = rnd(10);
  const w1 = await J(await post(`/api/reg/walkup`, null, { orgId: org, pub, name: "Pat Walker", opId: op1 }));
  const w1b = await J(await post(`/api/reg/walkup`, null, { orgId: org, pub, name: "Pat Walker", opId: op1 }));
  ok(w1.ok && w1b.ok && w1.golferId === w1b.golferId, "1: a retried walk-up with the same opId replays the SAME registration (no duplicate)");
  const after = await scoring(owner, org, code);
  const pats = [...after.members, ...after.pool].filter((m) => m.name === "Pat Walker");
  ok(pats.length === 1, "1: exactly one 'Pat Walker' exists after the retry");

  // ---- 2) auto-placement + capacity rollover: group 1 is full (team of 4), so the walk-up opens group 2 ----
  ok(w1.ok && w1.placed === true && String(w1.group) === "2", "2: the walk-up is auto-placed into group 2 (group 1 full) — capacity respected");
  const find = await J(await post(`/api/reg/find`, null, { orgId: org, pub, name: "Pat" }));
  ok(find.ok && find.matches.length === 1 && find.matches[0].placed === true && String(find.matches[0].group) === "2", "2: the placed walk-up is findable in group 2 (no dead end)");

  // ---- 3) a second walk-up fills group 2 alongside the first (within cap) ----
  const w2 = await J(await post(`/api/reg/walkup`, null, { orgId: org, pub, name: "Sal Walker", opId: rnd(10) }));
  ok(w2.ok && w2.placed === true && String(w2.group) === "2", "3: a second walk-up seats into group 2 (space remains under cap)");

  // ---- 4) containment: a minted scoring credential is revocable by staff; the golfer stays on the roster ----
  const ann = await mkAccount("Ann");
  const annGid = sc.members.find((m) => m.name === "Ann").golferId;
  await J(await sx(owner, org, code, "issue-passes", { all: true }));
  const cards = await J(await sx(owner, org, code, "claim-cards", {}));
  const annSecret = cards.cards.find((c) => String(c.golferId) === annGid).secret;
  const red = await J(await post(`/api/reg/claim`, ann, { orgId: org, pub, golferId: annGid, secret: annSecret, recovery: rnd(20) }));
  ok(red.ok && red.sk, "4: Ann holds a scoring credential (as any minted credential, incl. a legacy one, would)");
  const rev = await J(await sx(owner, org, code, "revoke-pass", { golferId: annGid }));
  ok(rev.ok, "4: staff revoke-pass contains the credential");
  const afterRev = await scoring(owner, org, code);
  ok(afterRev.members.some((m) => m.golferId === annGid), "4: Ann remains on the roster after revocation (scores never deleted)");
  const reRes = await J(await post(`/api/reg/resume`, ann, { orgId: org, pub, golferId: annGid, recovery: rnd(20) }));
  ok(reRes.ok ? reRes.scoring === false : reRes.s >= 400, "4: the revoked credential cannot be silently recovered");

  console.log(`A.3 Phase A reliability: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
