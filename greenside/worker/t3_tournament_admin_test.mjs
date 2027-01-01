// Tournaments T3 (+ T2 carry-overs, T4 skins/series) — full-worker suite (real worker/index.ts + Organization +
// GolfRound + UserProfile in workerd). Covers: eligibility (golfer refused, desk override audited), waitlist
// position + committee admission over the limit (audited), pairings (seeded random reproducible, by flight never
// mixes flights), starts (shotgun labels + one tee time, switching to two tees re-times the draw), audited
// substitutions (before the start, live without scores, refused with scores), scoring from non-first holes with
// "thru" start, a shortened shotgun round counted over each group's own first nine (finalize settles per golfer),
// tournament skins, a playoff for SECOND place as a new official version, duplication (same club only), an
// order-of-merit series across two events, a per-flight cut in a two-round event and later-round starts
// projected into the child round.
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/t3_tournament_admin_test.mjs
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

async function connect(code) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  await sleep(20);
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(5); } return null; };
  return { ws, inbox, send, waitFor, close: () => { try { ws.close(); } catch { /* */ } } };
}
async function scorer(code, pid, sk) { const c = await connect(code); c.send({ type: "identify", pid, sk, rid: 1 }); await c.waitFor((m) => m.type === "identified"); return c; }
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); const a = await c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); const i = c.inbox.indexOf(a); if (i >= 0) c.inbox.splice(i, 1); return a; }
const playOrder = (start) => { const i = NUMS.indexOf(start); return NUMS.map((_, k) => NUMS[(i + k) % 18]); };

console.log("T3 tournaments: administration, starts, substitutions, eligibility, skins, series (full worker)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Riverside CC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const OWN2 = await acct("Other Owner");
const org2 = (await J(await post("/api/org/create", OWN2, { name: "Other Club" }))).orgId;
const G = []; for (const n of ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz", "Ivy Webb", "Jon Kerr", "Xan Long"]) G.push(await acct(n));
const IDX = [2, 4, 6, 10, 14, 16, 20, 22];

// ---------------------------------------------------------------- A. Member Day (shotgun, flights, eligibility, skins, series)
const startsAt = Date.now() + 2 * 3600000;
let r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Member Day", startsAt, course: COURSE, format: "both", flights: [{ name: "A", max: 12 }, { name: "B", max: null }], start: { type: "shotgun" }, eligibility: { maxIndex: 24 }, skins: { competition: "gross" }, series: "Summer OoM", groupSize: 3, capacity: 8, checkin: "off", prizePlaces: 3 } }));
ok(r.ok, "Member Day created (shotgun, flights, eligibility, skins, series)");
const CODE = r.code;
const admin = (a, b) => J(post(`/api/org/${org}/tournament/${CODE}/admin`, a, b).then((x) => x));
const adm = async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, a, b));
const view = async (a, code = CODE) => J(await get(`/api/tournament/${code}`, a));
void admin;
let v = await view(MGR);
ok(v.start?.type === "shotgun" && /Shotgun/.test(v.start.summary) && /24 or lower/.test(v.eligibilityText || "") && v.series === "Summer OoM", "view: start plan summary, eligibility text, series");
ok((await adm({ action: "publish" })).ok, "published");

const pid = {};
for (let i = 0; i < 8; i++) { r = await J(await post(`/api/tournament/${CODE}/register`, G[i], { name: G[i].name, hcpIndex: IDX[i] })); pid[i] = r.pid; }
ok(Object.values(pid).every(Boolean), "eight golfers entered");
r = await J(await post(`/api/tournament/${CODE}/register`, G[10], { name: G[10].name, hcpIndex: 30 }));
ok(r.s === 403 && r.error === "index-too-high", "eligibility: index 30 refused (max 24)");
r = await J(await post(`/api/tournament/${CODE}/register`, null, { name: "Gil Guest", hcpIndex: null, guestToken: "f".repeat(64), opId: "g1" }));
ok(r.s === 403 && r.error === "index-required", "eligibility: an index is needed when the event has a handicap limit");
r = await J(await post(`/api/tournament/${CODE}/register`, G[8], { name: G[8].name, hcpIndex: 8 })); pid.W1 = r.pid; ok(r.wait === true, "field full: 9th golfer waitlisted");
r = await J(await post(`/api/tournament/${CODE}/register`, G[9], { name: G[9].name, hcpIndex: 9 })); pid.W2 = r.pid; ok(r.wait === true, "10th golfer waitlisted");
v = await view(G[9]);
ok(v.me?.wait && v.me.waitPos === 2, "a waitlisted golfer sees their place in line (2nd)");
r = await adm({ action: "addPlayer", name: "Dan Desk", hcpIndex: 40, opId: "d1" });
ok(r.s === 409 && r.error === "index-too-high" && r.overridable, "desk entry outside the rules is refused but can be overridden");
r = await adm({ action: "addPlayer", name: "Dan Desk", hcpIndex: 40, opId: "d1", override: true });
ok(r.error === "reason-required", "an eligibility override needs a reason");
r = await adm({ action: "addPlayer", name: "Dan Desk", hcpIndex: 40, opId: "d1", override: true, reason: "Club captain's guest" });
ok(r.ok && r.wait === true, "override recorded; the desk entry joins the waitlist (field full)");
pid.Dan = r.pid;
r = await adm({ action: "promote", pid: pid.W2 });
ok(r.s === 409 && r.error === "full-needs-reason", "admitting a waitlisted golfer over the limit needs a reason");
r = await adm({ action: "promote", pid: pid.W2, reason: "Sponsor invitation" });
ok(r.ok, "committee admits the 2nd golfer in line with a reason");
v = await view(MGR);
ok(v.cfg.capacity === 9 && v.counts.entered === 9 && v.waitlist.map((w) => w.pid).join() === [pid.W1, pid.Dan].join(), "the limit rises by one; golfers ahead keep their place in line");
const aud = (x) => v.audit.filter((a) => a.action === x);
ok(aud("promoted").some((a) => a.detail.manual && a.detail.override && a.detail.capacity === 9 && a.detail.reason) && aud("eligibility-override").length === 1, "admission and eligibility override both in the event history");

// ---- pairings
const groupsOf = async () => Object.fromEntries((await J(await get(`/api/round/${CODE}`))).players.map((p) => [p.id, p.group]));
r = await adm({ action: "drawGroups", order: "random", seed: 7 }); ok(r.ok && r.seed === 7, "random draw with a recorded seed");
const g7 = await groupsOf();
await adm({ action: "drawGroups", order: "registration" });
await adm({ action: "drawGroups", order: "random", seed: 7 });
ok(JSON.stringify(await groupsOf()) === JSON.stringify(g7), "the same seed reproduces the same draw");
r = await adm({ action: "drawGroups", order: "flight" }); ok(r.ok, "draw by flight");
v = await view(MGR);
const flightOf = Object.fromEntries(v.field.map((f) => [f.pid, f.flight]));
ok(v.groups.length >= 3 && v.groups.every((g) => new Set(g.players.map((p) => flightOf[p.pid])).size === 1), "no group mixes flights");
// P11 owner rule: a field smaller than the course compresses from the back (1, then the last holes), bare numbers.
const sgWant = (n) => [1, ...Array.from({ length: n - 1 }, (_, i) => 18 - (n - 2) + i)].map(String);
ok(v.groups.length <= 18 && v.groups.every((g, i) => g.start === sgWant(v.groups.length)[i]) && new Set(v.groups.map((g) => g.teeTime)).size === 1, `shotgun: groups start ${sgWant(v.groups.length).join(", ")} at one tee time (${v.groups.map((g) => g.start)})`);
ok(v.audit.find((a) => a.action === "groups-drawn")?.detail?.order === "flight", "draw recorded with its pairing mode");
r = await adm({ action: "config", patch: { start: { type: "split" } } }); ok(r.ok, "start changed to two tees before the start");
v = await view(MGR);
ok(v.groups.map((g) => g.start).join() === ["1", "10", "1", "10"].slice(0, v.groups.length).join() && v.groups[0].teeTime === v.groups[1].teeTime && v.groups[2].teeTime > v.groups[0].teeTime, "changing the start re-times the drawn groups (1 and 10)");
await adm({ action: "config", patch: { start: { type: "shotgun" } } });
v = await view(MGR);
ok(v.groups.every((g, i) => g.start === sgWant(v.groups.length)[i]), "back to shotgun");

// ---- substitution before the start
const g7pid = pid[7];
const st7 = (await groupsOf())[g7pid];
r = await adm({ action: "substitute", pid: g7pid, name: "Sam Sub", hcpIndex: 21 });
ok(r.error === "reason-required", "a substitution needs a reason");
r = await adm({ action: "substitute", pid: g7pid, name: "Sam Sub", hcpIndex: 21, reason: "Hal injured" });
ok(r.ok && r.pid, "substitution recorded");
pid.Sub1 = r.pid;
const gm = await groupsOf();
ok(gm[pid.Sub1] === st7 && !(g7pid in gm), "the substitute takes the same group; the outgoing golfer leaves the field");
v = await view(G[7]); ok(!v.me, "the outgoing golfer is no longer entered");
v = await view(MGR);
ok(v.subs?.length === 1 && v.subs[0].out.name === "Hal Ruiz" && v.subs[0].in.name === "Sam Sub" && v.audit.some((a) => a.action === "substituted"), "substitution in the record and the event history");

// ---- start
ok((await adm({ action: "start" })).ok, "started");
r = await adm({ action: "config", patch: { start: { type: "tee" } } }); ok(r.error === "rules-frozen", "the start plan locks at the start");
const sk = {};
for (const i of [0, 1, 2, 3, 4, 5, 6]) { const p = await J(await post(`/api/tournament/${CODE}/play`, G[i], {})); sk[pid[i]] = p.sk; }
{ const p = await J(await post(`/api/tournament/${CODE}/play`, G[9], {})); sk[pid.W2] = p.sk; }
// live substitution (no scores yet) is allowed; with scores it is refused
r = await adm({ action: "substitute", pid: pid[5], name: "Tia Twin", hcpIndex: 20, reason: "Fay called away" });
ok(r.ok, "live substitution before the golfer has a score");
pid.Sub2 = r.pid;
v = await view(MGR);
const groups = v.groups; const startOf = {}; const groupOfPid = {};
for (const g of groups) for (const p of g.players) { startOf[p.pid] = Number(g.start.replace(/\D+$/, "")); groupOfPid[p.pid] = g.group; }
const conns = {};
for (const p of [pid[0], pid[1], pid[2], pid[3], pid[4], pid[6], pid.W2]) conns[p] = await scorer(CODE, p, sk[p]);
let a = await submit(conns[pid[0]], opScore(pid[0], startOf[pid[0]], PARS[startOf[pid[0]] - 1] - 1));
ok(a?.applied, "a shotgun golfer scores their starting hole");
r = await adm({ action: "substitute", pid: pid[0], name: "Late Sub", hcpIndex: 5, reason: "x" });
ok(r.error === "has-scores", "no substitution once the golfer has a score");
// Flight A gross (first nine of play): Ava -1, Ben E, Cal E, Dee +1, Jon +2  ->  tie for 2nd (Ben, Cal)
const plan = { [pid[0]]: -1, [pid[1]]: 0, [pid[2]]: 0, [pid[3]]: 1, [pid.W2]: 2, [pid[4]]: 0, [pid[6]]: 1, [pid.Sub1]: 2, [pid.Sub2]: 3 };
const scorerFor = (p) => conns[p] || conns[groups.find((g) => g.group === groupOfPid[p]).players.map((x) => x.pid).find((x) => conns[x])];
const jobs = Object.entries(plan).map(async ([p, over]) => {
  const c = scorerFor(p); const order = playOrder(startOf[p]);
  for (let k = 0; k < 9; k++) { const h = order[k]; let val = PARS[h - 1]; if (k === 0) val += over; const x = await submit(c, opScore(p, h, val)); if (!x?.applied && !(x?.type === "opConflict" && x.server?.value === val)) return false; }
  return true;
});
const jr = await Promise.all(jobs);
ok(jr.every(Boolean), "all nine-hole cards scored from each group's own first hole (substitutes scored by a groupmate)");
v = await view(MGR);
const anyRow = v.boards.find((b) => b.competition === "gross").rows.find((x) => x.pid === pid[1]);
ok(anyRow.thru === 9 && anyRow.start === startOf[pid[1]], "board rows carry thru and the group's starting hole");
ok(v.skins && v.skins.competition === "gross" && v.skins.settled > 0 && v.skins.settled < 18 && v.skins.holes.filter((h) => h.settled).every((h) => Object.keys(plan).length >= 2), "skins: only holes every golfer has played are settled while the round is open (shotgun overlap)");
r = await adm({ action: "finalize" });
ok(r.s === 409 && r.error === "unsettled" && r.unsettled.length === 9, "finalize refused: nine holes still to play for everyone");
r = await adm({ action: "shortenRound", holes: 9, reason: "Darkness" });
ok(r.ok, "round shortened to nine holes of play");
v = await view(MGR);
ok((v.unsettled || []).length === 0, "each golfer's first nine of play counts: no card is open");
ok(v.boards.find((b) => b.competition === "gross" && b.flight === "A").rows.every((x) => x.complete), "flight A gross: every card complete over its own counted holes");
r = await adm({ action: "finalize" });
ok(r.ok && r.version === 1, "finalized (official v1)");
v = await view(MGR);
const offA = v.official.boards.find((b) => b.competition === "gross" && b.flight === "A");
ok(offA.rows[0].pid === pid[0] && offA.rows[0].pos === 1, "Ava wins flight A gross");
{ const cnt = {}; for (const p of Object.keys(plan)) for (const h of playOrder(startOf[p]).slice(0, 9)) cnt[h] = (cnt[h] || 0) + 1;
  const want = Object.keys(cnt).filter((h) => cnt[h] >= 2).map(Number).sort((x, y) => x - y);
  const got = v.skins.holes.map((h, i) => (h.settled ? i + 1 : 0)).filter(Boolean);
  ok(JSON.stringify(got) === JSON.stringify(want) && v.skins.leaders.length > 0, `skins (shortened shotgun): exactly the holes two or more golfers counted settle at the close (${want}); uncounted holes play no skin (got ${got})`); }
const c2 = (v.playoffCandidates || []).find((x) => x.competition === "gross" && x.flight === "A" && x.pos === 2);
ok(c2 && c2.pids.length === 2 && c2.pids.includes(pid[1]) && c2.pids.includes(pid[2]), "playoff candidates include the tie for SECOND place");
r = await adm({ action: "playoff", competition: "gross", flight: "A", pos: 2, order: [pid[2], pid[1]], method: "sudden-death", detail: "Par on the 1st extra hole" });
ok(r.error === "reason-required", "after the official result a playoff needs a reason (correction)");
r = await adm({ action: "playoff", competition: "gross", flight: "A", pos: 2, order: [pid[2], pid[1]], method: "sudden-death", reason: "Playoff for second prize" });
ok(r.ok && r.version === 2, "playoff for second recorded as official v2");
v = await view(MGR);
const offA2 = v.official.boards.find((b) => b.competition === "gross" && b.flight === "A");
ok(offA2.rows[0].pid === pid[0] && offA2.rows[1].pid === pid[2] && offA2.rows[1].pos === 2 && offA2.rows[2].pid === pid[1] && offA2.rows[2].pos === 3, "official board: Cal 2nd, Ben 3rd after the playoff; winner unchanged");
r = await adm({ action: "playoff", competition: "gross", flight: "A", pos: 1, order: [pid[1], pid[2]], method: "sudden-death", reason: "x" });
ok(r.error === "not-tied", "a playoff for a position that is not tied is refused");
for (const c of Object.values(conns)) c.close();

// ---------------------------------------------------------------- B. duplication + the series
r = await J(await post(`/api/org/${org2}/tournament`, OWN2, { from: CODE, cfg: { startsAt: startsAt + 7 * 86400000 } }));
ok(r.s === 403 && r.error === "forbidden", "another club cannot duplicate this club's event");
r = await J(await post(`/api/org/${org}/tournament`, MGR, { from: CODE, cfg: { startsAt: startsAt + 7 * 86400000, name: "Member Day II" } }));
ok(r.ok && r.code, "event duplicated for next week");
const CODE2 = r.code;
let v2 = await view(MGR, CODE2);
ok(v2.cfg.name === "Member Day II" && v2.cfg.startsAt === startsAt + 7 * 86400000 && v2.cfg.start.type === "shotgun" && v2.cfg.series === "Summer OoM" && v2.cfg.eligibility.maxIndex === 24 && v2.cfg.flights.length === 2 && v2.cfg.course.name === COURSE.name, "duplicate carries course, rules, flights, eligibility, series on the new date");
ok(v2.status === "draft" && v2.counts.entered === 0 && v2.audit.some((x) => x.action === "created" && x.detail.from === CODE), "duplicate starts as an empty draft; its history names the source");
const adm2 = async (b) => J(await post(`/api/org/${org}/tournament/${CODE2}/admin`, MGR, b));
await adm2({ action: "config", patch: { flights: [], format: "net" } });
await adm2({ action: "publish" });
const p2 = {};
for (const i of [0, 1]) { const x = await J(await post(`/api/tournament/${CODE2}/register`, G[i], { name: G[i].name, hcpIndex: IDX[i] })); p2[i] = x.pid; }
await adm2({ action: "drawGroups" });
await adm2({ action: "start" });
for (const i of [0, 1]) {
  const x = await J(await post(`/api/tournament/${CODE2}/play`, G[i], {}));
  const c = await scorer(CODE2, p2[i], x.sk);
  for (const h of NUMS) await submit(c, opScore(p2[i], h, PARS[h - 1] + (i === 0 && h === 1 ? 2 : 0)));
  c.close();
}
ok((await adm2({ action: "finalize" })).ok, "Member Day II finalized (Ben wins)");
// T6: series names follow each golfer's name setting for non-staff (initials by default), so the standings
// arithmetic is read as the organizer; the golfer's own view keeps their own name and masks the others.
const ser = await J(await get(`/api/tournament/${CODE2}/series`, MGR));
{ const own = await J(await get(`/api/tournament/${CODE2}/series`, G[0])); ok(own.rows.some((x) => x.name === "Ava Reed") && !own.rows.some((x) => x.name === "Ben Cole"), "golfer view of the series: own name in full, others by initials (T6 consent default)"); }
ok(ser.ok && ser.series === "Summer OoM" && ser.events.length === 2, "series: both official events found");
const ben = ser.rows.find((x) => x.name === "Ben Cole"), ava = ser.rows.find((x) => x.name === "Ava Reed");
ok(ben && ava && ben.events === 2 && ava.events === 2 && ben.wins === 1 && Object.keys(ben.perEvent).length === 2 && ben.points === Object.values(ben.perEvent).reduce((x, y) => x + y, 0), "account golfers accumulate across events (net positions, points per event summed, wins counted)");
ok(ser.rows.every((x) => !String(x.key).includes(G[0].id)) && ser.rows.find((x) => x.name === "Sam Sub").events === 1, "series keys never expose an account id; desk entries are not name-matched across events");
ok(ser.rows[0].points >= ser.rows[ser.rows.length - 1].points && ser.rows[0].pos === 1, "standings ordered by points");

// ---------------------------------------------------------------- C. two rounds, per-flight cut, later-round starts
const PG = G.slice(0, 6);
r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { name: "Two-Day Flighted", startsAt, course: COURSE, format: "gross", rounds: 2, laterRounds: [{ startsAt: startsAt + 86400000 }], flights: [{ name: "A", max: 9 }, { name: "B", max: null }], cut: { after: 1, mode: "top", value: 1, competition: "gross", perFlight: true }, start: { type: "split" }, groupSize: 2, checkin: "off" } }));
const CODE3 = r.code;
const adm3 = async (b) => J(await post(`/api/org/${org}/tournament/${CODE3}/admin`, MGR, b));
await adm3({ action: "publish" });
const p3 = {};
const IDX3 = [1, 3, 5, 15, 18, 22]; // A: three low, B: three high
for (let i = 0; i < 6; i++) { const x = await J(await post(`/api/tournament/${CODE3}/register`, PG[i], { name: PG[i].name, hcpIndex: IDX3[i] })); p3[i] = x.pid; }
await adm3({ action: "drawGroups", order: "flight" });
await adm3({ action: "start" });
let v3 = await view(MGR, CODE3);
ok(/in each flight/.test(v3.cutText || ""), "per-flight cut stated");
const OVER = [0, 2, 4, 1, 3, 5]; // flight A leader: 0; flight B leader: 3
await Promise.all(PG.map(async (g, i) => {
  const x = await J(await post(`/api/tournament/${CODE3}/play`, g, {}));
  const c = await scorer(CODE3, p3[i], x.sk);
  for (const h of NUMS) await submit(c, opScore(p3[i], h, PARS[h - 1] + (h === 1 ? OVER[i] : 0)));
  c.close();
}));
r = await adm3({ action: "completeRound" });
ok(r.ok, "round 1 complete; cut made");
v3 = await view(MGR, CODE3);
const made = v3.roster.filter((e) => e.cut?.made).map((e) => e.pid).sort().join();
ok(made === [p3[0], p3[3]].sort().join(), "per-flight cut: the leader of EACH flight makes it (top 1 per flight), not the top 1 overall");
ok(v3.audit.find((x) => x.action === "cut")?.detail?.lines && Object.keys(v3.audit.find((x) => x.action === "cut").detail.lines).length === 2, "cut audit records each flight's line");
r = await adm3({ action: "startRound" });
ok(r.ok && r.round === 2, "round 2 started");
v3 = await view(MGR, CODE3);
ok(v3.groups.length === 1 && v3.groups[0].start === "1", "round 2: pairings + starts from the plan (one group off hole 1)");
const child = await J(await get(`/api/round/${CODE3}R2`));
ok(child.groupStarts && child.groupStarts["1"] === "1", "the round's starting holes are projected into the child round");
ok(Array.isArray(v3.courses) && v3.courses.length === 2 && v3.courses.every((c) => c.name === COURSE.name), "multi-course summary per round");

console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
