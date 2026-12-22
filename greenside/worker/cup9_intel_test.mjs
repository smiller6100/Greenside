// CUP9 — course intelligence for the child rounds of PRIVATELY organized multi-round tournaments (real worker/index.ts
// + GolfRound + Organization). INTEL8 covered club-run tournaments; a golfer-organized tournament shared with the club
// by its organizer now brings its rounds 2..N (`<code>R<n>` objects) too:
//   C1 nothing before the organizer shares; after the share, the child round is on the board pace-only, under the
//      club's protected alias + "R<n>" (never the real code), no names/event name, stamps only from the share time on
//   C2 a child naming another parent, a club-owned child, or a child in another environment is never adopted
//   C3 the organizer's withdrawal removes the parent AND its child rounds; the mid-flight consent re-check drops them
//   C4 re-sharing starts a new consent window: stamps from the earlier window are not shown again
//   C5 TV display: the child round's group gets an anonymous tracking number; no codes or names on the display
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
import mfpkg from "miniflare";
import { createHmac } from "node:crypto";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", PLATFORM_OWNERS: "" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const auth = (a) => ({ "x-account-id": a.id, "x-account-secret": a.secret });
let ip = 0; const fip = () => `198.51.100.${(++ip) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...(a ? auth(a) : {}), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...(a ? auth(a) : {}), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const GR = await mf.getDurableObjectNamespace("GOLF_ROUND"), ORGNS = await mf.getDurableObjectNamespace("ORG");
async function sock(path) {
  const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = []; ws.accept();
  ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const waitFor = async (pred, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { const m = inbox.find(pred); if (m) return m; await sleep(15); } return null; };
  return { ws, waitFor };
}
const A = await acct("Owner");
const org = (await J(await post("/api/org/create", A, { name: "Meadowbrook" }))).orgId;
const AK = (await (await ORGNS.get(ORGNS.idFromName(org)).fetch("https://do/alias-key", { method: "POST" })).json()).key;
const AL = (c) => "S" + createHmac("sha256", Buffer.from(AK, "hex")).update(`pace-alias:${String(c).toUpperCase()}`).digest("hex").slice(0, 10).toUpperCase();
await post(`/api/org/${org}/pace-settings`, A, { acceptShared: true, targetMin18: 240 });
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
const LOC = { customCard: { reason: "test scorecard" }, courseName: "Meadowbrook", customCard: { reason: "test scorecard" }, lat: 43.2, lng: -89.1 };
const board = async () => J(await get(`/api/org/${org}/board`, A));
const G1 = await acct("Organizer"), G2 = await acct("Reg One"), G3 = await acct("Reg Two");
const pt = await J(await post("/api/tournaments/private", G1, { cfg: { name: "Buddies Two-Day", rounds: 2, startsAt: Date.now() + 3600000, checkin: "off", course: { customCard: { reason: "test scorecard" }, id: "mb", name: "Meadowbrook", where: "WI", lat: 43.2, lng: -89.1, teeName: "Blue", layout: "9", holeNums: course.map((h) => h.num), pars: PARS, si: course.map((h) => h.si), yards: PARS.map(() => 360) } }, lat: 43.2, lng: -89.1 }));
ok(pt.ok && pt.owner?.kind === "golfer", "setup: a golfer creates a two-round private tournament");
const P = pt.code;
await post(`/api/tournament/${P}/organize`, G1, { action: "publish" });
for (const g of [G2, G3]) await post(`/api/tournament/${P}/register`, g, { name: g === G2 ? "Rex Reed" : "Ria Rowe", hcpIndex: 9 });
await post(`/api/tournament/${P}/organize`, G1, { action: "drawGroups", order: "registration" });
await post(`/api/tournament/${P}/organize`, G1, { action: "start" });
const pst = await (await GR.get(GR.idFromName(P)).fetch("https://do/")).json();
ok(Number(pst.tourRounds) === 2 && !pst.orgId, `setup: the parent knows its two rounds and has no club (${pst.tourRounds})`);
const players = (pst.players || []).map((p) => ({ id: p.id, name: p.name, hcp: 9, group: String(p.group || "1") }));
const init = (code, extra) => GR.get(GR.idFromName(code)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "Buddies Two-Day · Round 2", ...LOC, course, outing: true, tournament: true, env: "prod", adminToken: "u".repeat(20), players, ...extra }) });
const C = `${P}R2`;
await init(C, { tourParent: P, tourRound: 2 });
const stamp = async (code, groups) => { const s = await sock(`/api/round/${code}/connect`); s.ws.send(JSON.stringify({ type: "__test_prog", groups })); await s.waitFor((m) => m.type === "__test_prog_ok"); s.ws.close(); };
const g1 = players[0]?.group || "1";
const n0 = Date.now();
await stamp(C, { [g1]: { h: { "1": { s: n0 - 50 * 60000, c: n0 - 46 * 60000 } }, first: n0 - 50 * 60000, upd: n0 - 46 * 60000 } }); // before any share
let b = await board();
ok(!JSON.stringify(b.rounds).includes(AL(P)) && !b.rounds.some((x) => String(x.code).toUpperCase().startsWith(P)), "C1a before the organizer shares, the club sees neither the tournament nor its round 2");
const sh = await J(await post(`/api/round/${P}/pace-share`, G1, { orgId: org, organize: true }));
ok(sh.ok && sh.shared, `C1b the organizer shares the tournament (${sh.s} ${sh.error || ""})`);
await sleep(30);
const n1 = Date.now();
await stamp(C, { [g1]: { h: { "1": { s: n0 - 50 * 60000, c: n0 - 46 * 60000 }, "2": { s: n1 + 10, c: n1 + 20 } }, first: n0 - 50 * 60000, upd: n1 + 20 } });
b = await board();
const kid = b.rounds.find((x) => x.code === AL(P) + "R2");
ok(!!kid, `C1c round 2 is on the board under the club's alias + R2 (${b.rounds.map((x) => x.code).join(",")})`);
ok(kid && kid.paceOnly && kid.src === "tournament" && /^Private tournament · Round 2/.test(kid.name), `C1d pace-only, labelled as a private tournament round (${kid?.name})`);
const h = kid?.progress?.[g1]?.h || {};
ok(!h["1"] && h["2"]?.s >= n1, `C1e only stamps from the share time on (${JSON.stringify(h)})`);
const bj = JSON.stringify(b);
ok(!bj.includes(P) && !/Rex Reed|Ria Rowe|Buddies/.test(bj), "C1f no real code, golfer names or event name reach staff");
ok(b.intel.groups.some((g) => String(g.key || "").startsWith(AL(P) + "R2:")), `C1g round 2's group is in the unified summary under the alias (${b.intel.groups.map((g) => g.key).join(",")})`);
ok(!(b.intel.dedup?.merged || []).length, "C1h rounds of one tournament are never associated with each other");

console.log("C2 adoption rules");
const X1 = `${P}R3`; // beyond the tournament's round count
await init(X1, { tourParent: P, tourRound: 3 });
const Y = await acct("Other Organizer");
const pt2 = await J(await post("/api/tournaments/private", Y, { cfg: { name: "Other", startsAt: Date.now() + 3600000, checkin: "off", course: { customCard: { reason: "test scorecard" }, id: "mb", name: "Meadowbrook", where: "WI", lat: 43.2, lng: -89.1, teeName: "Blue", layout: "9", holeNums: course.map((x) => x.num), pars: PARS, si: course.map((x) => x.si), yards: PARS.map(() => 360) } }, lat: 43.2, lng: -89.1 }));
ok(pt2.ok, "setup: a second private tournament");
b = await board();
ok(!b.rounds.some((x) => x.code === AL(P) + "R3"), "C2a a child beyond the tournament's round count is not adopted");
// a child object naming ANOTHER parent at R2 of a different code is never adopted under this parent
const Z = `${pt2.code}R2`; await init(Z, { tourParent: P, tourRound: 2 });
b = await board();
ok(!b.rounds.some((x) => String(x.code).includes(pt2.code) || x.code === AL(pt2.code) + "R2"), "C2b an unshared tournament's child is never shown, whatever parent it names");

console.log("C3 withdrawal");
let r = await J(await get(`/api/org/${org}/board`, A, { "x-test-midflight-withdraw": P }));
ok(r.ok && !r.rounds.some((x) => x.code === AL(P) || x.code === AL(P) + "R2"), "C3a a withdrawal landing mid-read drops the parent and its round 2 from that read");
// the mid-flight helper removed the org link only (the round's consent is unchanged); restore it, then withdraw
await post(`/api/round/${P}/pace-share`, G1, { orgId: org, organize: true });
b = await board();
ok(b.rounds.some((x) => x.code === AL(P) + "R2"), "C3b' link restored: round 2 is back");
r = await J(await post(`/api/round/${P}/pace-share`, G1, { orgId: org, organize: true, on: false }));
ok(r.ok, "C3b the organizer withdraws");
b = await board();
ok(!b.rounds.some((x) => String(x.code).startsWith(AL(P))), "C3c the parent and its round 2 leave the board");

console.log("C5 TV display");
await sleep(30);
await post(`/api/round/${P}/pace-share`, G1, { orgId: org, organize: true });
b = await board();
const kid2 = b.rounds.find((x) => x.code === AL(P) + "R2");
ok(!!kid2 && !kid2.progress?.[g1]?.h?.["2"], `C4 re-sharing after a withdrawal starts a new consent window: earlier stamps are not shown again (${JSON.stringify(kid2?.progress?.[g1]?.h || null)})`);
await stamp(C, { [g1]: { h: { "3": { s: Date.now() + 500, c: Date.now() + 900 } }, first: Date.now() + 500, upd: Date.now() + 900 } });
const tk = (await J(await post(`/api/org/${org}/tv-key`, A, {}))).key;
const tv = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": tk }));
const tj = JSON.stringify(tv);
ok(tv.ok !== false && (tv.rows || []).length >= 1, `C5a the display shows the round-2 group (${(tv.rows || []).length} rows)`);
ok(!tj.includes(P) && !tj.includes(AL(P)) && !/Rex Reed|Ria Rowe|Buddies/.test(tj), "C5b no codes, aliases or names on the display");
console.log(`\ncup9_intel: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
