// F — course intelligence, full worker (real worker/index.ts + GolfRound + Organization in workerd):
// server-recorded progression from score submissions (legacy + durable op paths) and consented GPS (with
// accuracy / age / layout rules), server-side tracking numbers (stable as groups enter), the PUBLIC TV
// endpoint (staff auth or display key; adversarial check that the payload has no names / ids / codes /
// coordinates / scores), display-key lifecycle, the reports route, permissions and env gating.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//   node worker/p5_intel_routes_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mk = (mode) => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: mode, ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = mk("ga");
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `198.51.100.${(++ip) % 250 + 1}`;
const post = (p, a, b, extra = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...extra }, body: JSON.stringify(b || {}) });
const get = (p, a, extra = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...extra } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }

console.log("F — course intelligence routes (full worker)");
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Riverside" }))).orgId;
const P = await member(org, A, "proshop"), V = await member(org, A, "viewer");
const X = await acct("Outsider");
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: 10 + i, par, si: i + 1 }));   // a BACK-NINE round: holes 10..18
const code = (await J(await post(`/api/org/${org}/outing`, A, { name: "Back Nine Scramble", courseName: "Riverside", customCard: { reason: "test scorecard" }, lat: 43.07, lng: -89.4, course, players: [] }))).code;
ok(!!code, "outing created (back-nine layout)");
ok((await J(await post(`/api/org/${org}/outing/${code}/schedule`, A, { startsAt: Date.now() - 30 * 60000, tz: "America/Chicago" }))).ok, "schedule set");

async function sock(p) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  ws.send(JSON.stringify({ type: "addPlayer", id: p.id, name: p.name, hcp: 10, group: p.group }));
  const sess = await waitFor((m) => m.type === "session" && m.pid === p.id);
  ws.send(JSON.stringify({ type: "identify", pid: p.id, sk: sess?.sk, rid: 1 }));
  await waitFor((m) => m.type === "identified");
  return { ws, inbox, waitFor, id: p.id };
}
const board = async (a = A) => J(await get(`/api/org/${org}/board`, a));
const progOf = async (g) => (await board()).rounds?.[0]?.progress?.[g] || null;

// ---- A: progression from score submissions ----
const amy = await sock({ id: "pAmy", name: "Amy Lee", group: "1" });
amy.ws.send(JSON.stringify({ type: "score", playerId: "pAmy", hole: 10, strokes: 4 }));
await sleep(200);
let p1 = await progOf("1");
ok(p1?.h?.["10"]?.s > 0 && p1.h["10"].c > 0, `legacy score stamps first-score + completion for a one-player group, keyed by real hole number (${JSON.stringify(p1)})`);
amy.ws.send(JSON.stringify({ type: "op", op: { opId: "o1", kind: "score", player: "pAmy", hole: 11, value: 5, seq: 0, basis: 0 } }));
await amy.waitFor((m) => m.type === "opAck" && m.opId === "o1");
await sleep(150);
p1 = await progOf("1");
ok(p1?.h?.["11"]?.c >= p1.h["10"].c, "durable op path stamps completion too");
const c10 = p1.h["10"].c;
amy.ws.send(JSON.stringify({ type: "op", op: { opId: "o2", kind: "score", player: "pAmy", hole: 10, value: 3, seq: 1, basis: 1 } }));
await amy.waitFor((m) => m.opId === "o2"); await sleep(100);
ok((await progOf("1")).h["10"].c === c10, "a later correction never rewrites the recorded completion time");

const ben = await sock({ id: "pBen", name: "Ben Ortiz", group: "2" });
const cal = await sock({ id: "pCal", name: "Cal Wren", group: "2" });
ben.ws.send(JSON.stringify({ type: "score", playerId: "pBen", hole: 10, strokes: 5 }));
await sleep(150);
let p2 = await progOf("2");
ok(p2?.h?.["10"]?.s > 0 && !p2.h["10"].c, "two-player group: one score is a first score, not completion");
cal.ws.send(JSON.stringify({ type: "score", playerId: "pCal", hole: 10, strokes: 4 }));
await sleep(150);
p2 = await progOf("2");
ok(p2?.h?.["10"]?.c >= p2.h["10"].s, "hole completes when every member has a score");

// ---- B: GPS progression rules ----
amy.ws.send(JSON.stringify({ type: "shareStart", id: "pAmy", op: "s1" }));
const ack = await amy.waitFor((m) => m.type === "shareAck");
amy.ws.send(JSON.stringify({ type: "pos", id: "pAmy", lat: 43.071, lng: -89.401, acc: 6, hole: 12, gen: ack?.gen, age: 1500 }));
await sleep(200);
p1 = await progOf("1");
ok(p1?.h?.["12"]?.gf > 0 && p1.h["12"].gl >= p1.h["12"].gf, "accurate fresh GPS stamps arrival on the reported hole");
let b = await board();
ok(b.rounds[0].positions.pAmy?.hole === 12, "fix stored as the current position");
// stale fix (device-reported age 2 min): neither stored nor recorded. (server throttles stores to ~9 s, so
// wait past the throttle first, then send the stale one.)
await sleep(9300);
amy.ws.send(JSON.stringify({ type: "pos", id: "pAmy", lat: 43.072, lng: -89.402, acc: 6, hole: 13, gen: ack?.gen, age: 120000 }));
await sleep(200);
b = await board();
ok(b.rounds[0].positions.pAmy?.hole === 12 && !b.rounds[0].progress["1"].h["13"], "stale fix (age 2 min) is refused: position and progression unchanged");
amy.ws.send(JSON.stringify({ type: "pos", id: "pAmy", lat: 43.072, lng: -89.402, acc: 180, hole: 13, gen: ack?.gen, age: 1000 }));
await sleep(200);
b = await board();
ok(b.rounds[0].positions.pAmy?.hole === 13 && !b.rounds[0].progress["1"].h["13"]?.gf, "inaccurate fix (180 m) is relayed/stored but never recorded as progression");
await sleep(9300);
amy.ws.send(JSON.stringify({ type: "pos", id: "pAmy", lat: 43.072, lng: -89.402, acc: 5, hole: 3, gen: ack?.gen, age: 1000 }));
await sleep(200);
ok(!(await progOf("1")).h["3"], "a hole number outside this round's layout is never recorded");
ok((await mf.dispatchFetch(`${base}/api/round/${code}/progress`)).status === 404, "progression is not reachable through the public round route");

// ---- D: server-side tracking numbers ----
b = await board(V);
const n1 = b.tv?.[`${code}:1`], n2 = b.tv?.[`${code}:2`];
ok(n1 >= 101 && n1 <= 998 && n2 >= 101 && n2 !== n1, `board carries server-assigned tracking numbers (${n1}, ${n2})`);
ok((await board(P)).tv[`${code}:1`] === n1, "same numbers for every staff device / poll");
const dee = await sock({ id: "pDee", name: "Dee Park", group: "3" });
b = await board();
ok(b.tv[`${code}:1`] === n1 && b.tv[`${code}:2`] === n2 && b.tv[`${code}:3`] && ![n1, n2].includes(b.tv[`${code}:3`]), "a new group gets a fresh number; existing numbers are unchanged");
const n3 = b.tv[`${code}:3`];
dee.ws.send(JSON.stringify({ type: "removePlayer", id: "pDee", token: "nope" })); // not a coordinator: ignored, harmless

// ---- D: public TV endpoint ----
const names = ["Amy", "Ben", "Cal", "Dee", "Lee", "Ortiz", "Wren", "Park"];
const forbidden = (js) => {
  const hits = [];
  for (const n of names) if (js.includes(n)) hits.push(n);
  for (const s of ["pAmy", "pBen", "pCal", "pDee", code, org, "Back Nine Scramble", "Riverside\",\"code", "\"lat\"", "\"lng\"", "43.07", "-89.4", "groupId", "eventCode", "\"label\"", "\"key\"", "scores", "\"name\"", "Group 1", "Group 2", "progress", "positions", "sk"]) if (js.includes(s)) hits.push(s);
  return hits;
};
ok((await J(await get(`/api/org/${org}/tv`))).s === 401, "TV endpoint without staff sign-in or display key: 401");
ok((await J(await get(`/api/org/${org}/tv`, X))).s === 403, "outsider: 403");
const tvV = await J(await get(`/api/org/${org}/tv`, V));
const { s: _s, ...tvBody } = tvV;
ok(tvV.ok && Array.isArray(tvV.rows) && tvV.rows.length === 3, `viewer (staff preview) gets the board (${tvV.rows?.length} rows)`);
ok(JSON.stringify(Object.keys(tvBody).sort()) === JSON.stringify(["behind", "club", "notes", "ok", "onPace", "rows", "targetMin18", "updatedAt"]), `public payload has only the allowed fields (${Object.keys(tvBody)})`);
ok(tvV.rows.every((r) => JSON.stringify(Object.keys(r).sort()) === JSON.stringify(["est", "hole", "kind", "no", "pace", "status", "thru"])), "rows carry only tracking no. / hole / thru / status / pace / generic kind / est flag");
ok(JSON.stringify(tvV.rows.map((r) => r.no)) === JSON.stringify([n1, n2, n3].sort((a, c) => a - c)), "rows are the server tracking numbers, ordered by number");
const hits = forbidden(JSON.stringify(tvBody).replace(/"club":"[^"]*"/, ""));
ok(hits.length === 0, `ADVERSARIAL: public TV payload leaks nothing identifying (found: ${hits.join(", ")})`);
ok(tvV.rows.find((r) => r.no === n1)?.hole === 13 || tvV.rows.find((r) => r.no === n1)?.hole === 12, `hole shown is a real back-nine hole number (${JSON.stringify(tvV.rows.find((r) => r.no === n1))})`);

// display key lifecycle
ok((await J(await post(`/api/org/${org}/tv-key`, V, {}))).s === 403, "viewer cannot create a display link");
const k1 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
ok(typeof k1 === "string" && k1.length >= 20, "pro-shop creates a display link (key returned once)");
ok((await board()).tvDisplay?.enabled === true && !JSON.stringify(await board()).includes(k1), "board shows the link is enabled but never the key");
const tvK = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k1 }));
ok(tvK.ok && JSON.stringify(tvK.rows) === JSON.stringify(tvV.rows), "display key (no sign-in) gets exactly the staff-preview payload");
ok(forbidden(JSON.stringify(tvK).replace(/"club":"[^"]*"/, "")).length === 0, "ADVERSARIAL: display-key payload leaks nothing identifying");
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": "wrong" + k1.slice(5) }))).s === 403, "wrong key: 403");
const org2 = (await J(await post("/api/org/create", X, { name: "Other club" }))).orgId;
const kx = (await J(await post(`/api/org/${org2}/tv-key`, X, {}))).key;
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": kx }))).s === 403, "another club's display key cannot read this club's board (org isolation)");
const k2 = (await J(await post(`/api/org/${org}/tv-key`, P, {}))).key;
ok((await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k1 }))).s === 403 && (await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 }))).ok, "rotating the link revokes the old key");
ok((await J(await post(`/api/org/${org}/tv-key`, P, { action: "disable" }))).ok && (await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": k2 }))).s === 403, "turning the link off revokes it");

// ---- E: reports ----
ok((await J(await get(`/api/org/${org}/reports`, X))).s === 403, "outsider cannot read reports");
let rp = await J(await get(`/api/org/${org}/reports?days=30`, V));
ok(rp.ok && rp.report?.events?.length === 1 && rp.report.coverage.groups === 3, `viewer reads the report; the outing is counted (${JSON.stringify(rp.report?.coverage)})`);
// historical hole times (seeded through the TEST_MODE-only seam; a test cannot wait 2 hours)
// (times sit inside this outing's tee window — a GPS "start" long before the scheduled tee is ignored by design)
const t0 = Date.now() - 29 * 60000;
const hist = {}; for (const g of ["1", "2", "3"]) { const h = { "10": { gf: t0 + (Number(g) - 1) * 60000 } }; let t = t0 + (Number(g) - 1) * 60000; course.forEach((x) => { t += 2.5 * 60000; h[String(x.num)] = { ...(h[String(x.num)] || {}), c: t }; }); hist[g] = { h }; }
amy.ws.send(JSON.stringify({ type: "__test_prog", groups: hist }));
await amy.waitFor((m) => m.type === "__test_prog_ok");
rp = await J(await get(`/api/org/${org}/reports?days=30`, V));
ok(rp.report.coverage.measuredGroups === 3 && rp.report.holes.length === 9 && rp.report.holes[0].num === 10, `recorded hole times feed hole-by-hole figures on real hole numbers (${rp.report.holes.map((h) => h.num).join(",")})`);
ok(rp.report.rounds.n === 0 || rp.report.rounds.n === 3, "round time only where start and finish are both known");

// ---- gating ----
const off = mk("off"); await off.ready;
ok((await off.dispatchFetch(`${base}/api/org/${org}/tv`, { headers: { "x-tv-key": "x" } })).status === 503, "TV route gated by COURSE_MGMT");
ok((await off.dispatchFetch(`${base}/api/org/${org}/reports`, { headers: auth(V) })).status === 503, "reports route gated by COURSE_MGMT");
await off.dispose();

for (const s of [amy, ben, cal, dee]) { try { s.ws.close(); } catch { /* */ } }
await mf.dispose();
console.log(`F course intelligence routes: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
