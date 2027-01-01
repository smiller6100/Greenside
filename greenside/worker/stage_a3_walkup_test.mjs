// Stage A.3 Phase A — walk-up modes (D5). Staff-configurable arrival policy: staff-only (default),
// self-request pending approval, or open self-registration. Both self paths enforce capacity, waitlist
// and duplicate prevention; pending adds a staff approval queue. No scoring is granted by a walk-up.
//
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/stage_a3_walkup_test.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _t: t.slice(0, 160) }; } };
const mkOpts = (owners) => ({ modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: owners },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts("P")) }); await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `203.0.116.${(++ip) % 250 + 1}`;
const post = (p, a, b, h) => mf.dispatchFetch("http://localhost" + p, { method: "POST", headers: { ...(a ? auth(a) : {}), ...(h || {}), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a) => mf.dispatchFetch("http://localhost" + p, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip() } });
const rnd = (n) => { const b = new Uint8Array(n); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const mkAccount = async (name) => { const d = await J(await mf.dispatchFetch("http://localhost/api/account/create", { method: "POST", body: JSON.stringify({ name }) })); return { id: d.accountId, secret: d.secret }; };
const sx = (a, org, code, op, b) => post(`/api/org/${org}/outing/${code}/scoring/${op}`, a, b);
const setMode = (a, org, code, walkupMode) => post(`/api/org/${org}/outing/${code}/registration`, a, { patch: { walkupMode } });
const walkup = (a, org, pub, name) => post(`/api/reg/walkup`, a, { orgId: org, pub, name });

async function run() {
  console.log("Stage A.3 Phase A — walk-up modes (D5)");
  const owner = await mkAccount("Owner");
  await mf.setOptions(mkOpts(owner.id));
  // P13 — guest and non-member flows run on an ORDINARY club: every event of the GS2 Test Golf Club is closed to
  // anyone but its authorised testers (worker/p13_sandbox_test.mjs section D proves that side).
  const org = (await J(await post("/api/org/create", owner, { name: "Ordinary Golf Club" }))).orgId;
  const code = (await J(await post(`/api/org/${org}/outing`, owner, { name: "MG", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 5, waitlist: true, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code}/registrations`, owner, { action: "create", kind: "team", teamName: "Aces", golfers: ["Ann", "Bo", "Cy", "Di"].map((n) => ({ name: n })), opId: rnd(8) }));
  const pub = (await J(await get(`/api/org/${org}/outing/${code}/scoring`, owner))).pub;

  // Default mode is staff-only — a public walk-up is refused.
  ok((await J(await get(`/api/outing/${code}/join-info`))).walkupMode === "staff", "0: a new outing defaults to staff-only walk-ups");
  ok((await J(await walkup(null, org, pub, "Walker One"))).error === "staff-only", "1: staff-only mode refuses a public self-add");

  // Pending mode — a self-request is queued, deduped, and visible to staff; approval registers the golfer.
  await J(await setMode(owner, org, code, "pending"));
  const w1 = await J(await walkup(null, org, pub, "Pat Pending"));
  ok(w1.ok && w1.pending === true, "2: pending mode queues a self-request");
  ok((await J(await walkup(null, org, pub, "Pat Pending"))).error === "duplicate", "2: a duplicate pending request is rejected");
  ok((await J(await walkup(null, org, pub, "Ann"))).error === "duplicate", "2: a name already registered cannot self-request");
  const q = await J(await sx(owner, org, code, "walkups", {}));
  ok(q.ok && q.requests.length === 1 && q.requests[0].name === "Pat Pending", "3: staff see the pending queue");
  const ap = await J(await sx(owner, org, code, "walkup-approve", { id: q.requests[0].id }));
  ok(ap.ok && ap.status === "registered" && ap.golferId, "3: staff approval registers the golfer (capacity 5 -> 5th seat)");
  ok((await J(await sx(owner, org, code, "walkups", {}))).requests.length === 0, "3: the approved request leaves the queue");

  // Decline removes a request without registering.
  await J(await walkup(null, org, pub, "Dot Decline"));
  const q2 = await J(await sx(owner, org, code, "walkups", {}));
  await J(await sx(owner, org, code, "walkup-decline", { id: q2.requests[0].id }));
  ok((await J(await sx(owner, org, code, "walkups", {}))).requests.length === 0, "4: a declined request is removed and not registered");

  // Open mode — immediate self-registration; capacity now full (5/5) so the next lands on the waitlist.
  await J(await setMode(owner, org, code, "open"));
  const o1 = await J(await walkup(null, org, pub, "Olive Open"));
  ok(o1.ok && o1.pending === false && o1.status === "waitlisted", "5: open mode self-registers; over capacity -> waitlisted (capacity enforced)");
  ok((await J(await walkup(null, org, pub, "Olive Open"))).error === "duplicate", "5: open mode prevents a duplicate name");

  // A walk-up grants no scoring credential in any mode.
  ok(!("sk" in o1) && !("secret" in o1), "6: a walk-up never returns a scoring credential");

  // ---- 7) open walk-up with room: registered -> auto-placed into a group -> findable (no dead end) ----
  const code2 = (await J(await post(`/api/org/${org}/outing`, owner, { name: "Open", lat: 43, lng: -88 }))).code;
  await J(await post(`/api/org/${org}/outing/${code2}/registration`, owner, { rotate: true, patch: { mode: "both", teamSize: 4, capacity: 40, waitlist: true, collectEmail: "off" } }));
  await J(await post(`/api/org/${org}/outing/${code2}/registrations`, owner, { action: "create", kind: "team", teamName: "Core", golfers: ["Ed", "Fi", "Gu", "Ha"].map((n) => ({ name: n })), opId: rnd(8) }));
  const pub2 = (await J(await get(`/api/org/${org}/outing/${code2}/scoring`, owner))).pub;
  await J(await setMode(owner, org, code2, "open"));
  const w = await J(await walkup(null, org, pub2, "Fresh Walker"));
  ok(w.ok && w.status === "registered" && w.group != null, "7: an open walk-up is registered AND auto-placed into a group (not stranded)");
  const found = await J(await post(`/api/reg/find`, null, { orgId: org, pub: pub2, name: "Fresh" }));
  ok(found.ok && found.matches.length === 1 && String(found.matches[0].group) === String(w.group), "7: the placed walk-up is now findable in the Join flow (dead end resolved)");

  // ---- 8) a distinct golfer sharing a name is warned, then allowed on confirmation (not hard-blocked) ----
  const dup = await J(await walkup(null, org, pub2, "Fresh Walker"));
  ok(dup.s === 409 && dup.error === "duplicate" && dup.needsConfirm === true, "8: a same-name walk-up warns (needsConfirm), not a silent hard block");
  const dup2 = await J(await post(`/api/reg/walkup`, null, { orgId: org, pub: pub2, name: "Fresh Walker", confirm: true }));
  ok(dup2.ok && dup2.status === "registered", "8: a confirmed distinct golfer with the same name is allowed");

  console.log(`A.3 Phase A walk-up: ${pass} passed, ${fail} failed`);
  await mf.dispose();
  process.exit(fail ? 1 : 0);
}
run().catch(async (e) => { console.error(e); try { await mf.dispose(); } catch { /* */ } process.exit(1); });
