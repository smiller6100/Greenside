// Stage A.3 Phase A — account-based scoring recovery (D4). A signed-in golfer who already OWNS a claimed
// slot re-homes their scoring credential to a new device, without staff. Contract-preserving: ownership
// alone never mints scoring — recovery only re-homes an ALREADY-minted credential, and a claimed-but-never-
// scored slot gets no credential. Recovery cannot bypass staff reopen/revoke.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_recovery_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.114.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (name) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; };
const sx = (a, org, code, op, b) => post(`/api/org/${org}/outing/${code}/scoring/${op}`, a, b);
const gci = (a, org, pub, group, body) => post(`/api/reg/group-checkin`, a, { orgId: org, pub, group, ...body });

async function run() {
  console.log("Stage A.3 Phase A — account-based scoring recovery (D4)");
  const owner = await mkAccount("Owner");
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Rec", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 60, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "Aces", golfers: ["Ann", "Bo", "Cy", "Di"].map((n) => ({ name: n })), opId: rnd(8) }));
  const sc = await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner));
  const pub = sc.pub, g0 = sc.members[0].golferId, g1 = sc.members[1].golferId, grp = String(sc.members[0].group);
  await J(await sx(owner, org, code, "issue-passes", { all: true }));
  const cards = await J(await sx(owner, org, code, "claim-cards", {}));
  const secretOf = (gid) => cards.cards.find((c) => String(c.golferId) === gid).secret;

  // Ann signs in and redeems her invitation on her phone -> claimed + a scoring credential (sk) minted.
  const ann = await mkAccount("Ann");
  const red = await J(await post(`/api/reg/claim`, ann, { orgId: org, pub, golferId: g0, secret: secretOf(g0), recovery: rnd(20) }));
  ok(red.ok && red.sk && red.linked, "1: Ann redeems her invitation — claimed + account linked + sk minted");
  const sk0 = red.sk;

  // The check-in view, seen by Ann, marks her own slot resumable (a credential exists to re-home).
  const vAnn = await J(await gci(ann, org, pub, grp, {}));
  const annRow = vAnn.golfers.find((x) => x.golferId === g0);
  ok(annRow.mine === true && annRow.resumable === true, "2: Ann's own scored slot shows resumable in the check-in view");
  ok(vAnn.golfers.filter((x) => x.golferId !== g0).every((x) => !x.resumable), "2: no other slot is marked resumable (no leak of others' scoring state)");

  // Ann loses her phone. On a NEW device she signs in and resumes — same slot, a freshly rotated credential.
  const res = await J(await post(`/api/reg/resume`, ann, { orgId: org, pub, golferId: g0, recovery: rnd(20) }));
  ok(res.ok && res.scoring === true && res.sk && res.code === code, "3: Ann resumes scoring on a new device (credential re-homed, round code returned)");
  ok(res.sk !== sk0, "3: the credential is rotated (a fresh sk), so the lost device's copy is invalidated");

  // Retried / simultaneous recovery (two tabs, or a lost response then retry): each succeeds and rotates a
  // fresh credential (last device wins). No duplicate-ownership or lost-score side effect.
  const rA = await J(await post(`/api/reg/resume`, ann, { orgId: org, pub, golferId: g0, recovery: rnd(20) }));
  const rB = await J(await post(`/api/reg/resume`, ann, { orgId: org, pub, golferId: g0, recovery: rnd(20) }));
  ok(rA.ok && rA.scoring && rB.ok && rB.scoring, "3b: retried/simultaneous recovery both succeed");
  ok(rA.sk !== rB.sk && rB.sk !== res.sk, "3b: each resume rotates a fresh credential (prior device invalidated)");

  // Contract-preserving: a claimed-but-never-scored slot grants NO credential on resume.
  const bo = await mkAccount("Bo");
  await J(await sx(owner, org, code, "claim-slot", { golferId: g1, accountId: bo.id })); // staff links Bo's account; no sk
  const resBo = await J(await post(`/api/reg/resume`, bo, { orgId: org, pub, golferId: g1, recovery: rnd(20) }));
  ok(resBo.ok && resBo.scoring === false && !resBo.sk, "4: a claimed-but-never-scored slot resumes to recognition only — ownership never mints scoring");

  // A non-owner account cannot resume someone else's slot.
  const mallory = await mkAccount("Mallory");
  const resM = await J(await post(`/api/reg/resume`, mallory, { orgId: org, pub, golferId: g0, recovery: rnd(20) }));
  ok(resM.s === 403 && resM.error === "not_owner", "5: a non-owner account is refused (not_owner)");

  // Sign-in is required — no anonymous resume.
  const resAnon = await J(await post(`/api/reg/resume`, null, { orgId: org, pub, golferId: g0, recovery: rnd(20) }));
  ok(resAnon.s === 401 && resAnon.error === "sign-in-required", "6: resume requires sign-in (ownership is the proof)");

  // Recovery cannot bypass staff: after staff reopen the slot, the former owner can no longer resume.
  await J(await sx(owner, org, code, "reopen-slot", { golferId: g0 }));
  const resAfter = await J(await post(`/api/reg/resume`, ann, { orgId: org, pub, golferId: g0, recovery: rnd(20) }));
  ok(resAfter.s === 403 && resAfter.error === "not_owner", "7: after a staff reopen, recovery is refused — it cannot bypass staff");

  console.log(`A.3 Phase A recovery: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
