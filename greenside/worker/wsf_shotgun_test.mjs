// WSF — shotgun-start allocation, as an exact table (pure rule + the real tournament engine).
//   Owner rule: a field smaller than the course starts on hole 1 plus the LAST holes (unused starting holes are the
//   ones squeezed out, from the back of the front run); a hole is doubled only when there are more groups than holes;
//   doubles go in course order from hole 1; groups take the slots in board order 1A, 1B, 2A, 2B, 3, 4 ...
//   P  pure shotgunSlots: every field size 1..36 on 18 holes and 1..18 on 9 holes, invariants + exact rows
//   U  unavailable holes are never used and never counted as capacity
//   T  the real worker: 8 / 36 / 38 / 40 golfers in twos -> 4 / 18 / 19 / 20 groups with the exact labels, ONE tee
//      time; 74 golfers (37 groups) is refused, never silently tripled; two waves split the field in half
// Build: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//        npx esbuild src/lib/tourFormats.ts --bundle --format=esm --outfile=tourformats_bundle.mjs
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import * as F from "../tourformats_bundle.mjs";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const lab = (n, holes) => F.shotgunSlots(n, Array.from({ length: holes }, (_, i) => i + 1)).map((s) => `${s.pos}${s.suffix}`);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));

console.log("P pure allocation");
ok(eq(lab(1, 18), ["1"]), "P1 one group: hole 1");
ok(eq(lab(2, 18), ["1", "18"]), "P2 two groups: 1 and 18");
ok(eq(lab(4, 18), ["1", "16", "17", "18"]), `P3 four groups: 1, 16, 17, 18 (${lab(4, 18)})`);
ok(eq(lab(10, 18), ["1", ...range(10, 18)]), "P4 ten groups: 1 and 10..18");
ok(eq(lab(17, 18), ["1", ...range(3, 18)]), "P5 seventeen groups: only hole 2 is left empty");
ok(eq(lab(18, 18), range(1, 18)), "P6 eighteen groups: one per hole, no letters");
ok(eq(lab(19, 18), ["1A", "1B", ...range(2, 18)]), `P7 nineteen groups: only hole 1 is doubled (${lab(19, 18).slice(0, 4)})`);
ok(eq(lab(20, 18), ["1A", "1B", "2A", "2B", ...range(3, 18)]), "P8 twenty groups: 1A, 1B, 2A, 2B, then 3..18");
ok(eq(lab(36, 18), range(1, 18).flatMap((h) => [h + "A", h + "B"])), "P9 thirty-six groups: every hole A then B, in course order");
ok(eq(lab(3, 9), ["1", "8", "9"]) && eq(lab(10, 9), ["1A", "1B", ...range(2, 9)]), "P10 nine holes: 3 -> 1, 8, 9; 10 -> 1A, 1B, 2..9");
for (const H of [9, 18]) for (let n = 1; n <= 2 * H; n++) {
  const L = lab(n, H); const holes = L.map((x) => parseInt(x)); const per = {}; holes.forEach((h) => { per[h] = (per[h] || 0) + 1; });
  const doubled = Object.keys(per).filter((h) => per[h] === 2).map(Number), max = Math.max(...Object.values(per));
  const good = L.length === n && max <= 2 && doubled.length === Math.max(0, n - H) && eq(doubled, range(1, doubled.length).map(Number))
    && L.every((x) => (/[AB]$/.test(x)) === (per[parseInt(x)] === 2)) && eq(holes, [...holes].sort((a, b) => a - b))
    && (n > H || n === 1 || eq(holes.slice(1), range(H - n + 2, H).map(Number))) && holes[0] === 1
    && L.every((x, i) => !/B$/.test(x) || L[i - 1] === parseInt(x) + "A");
  if (!good) { ok(false, `P11 invariants, ${n} groups on ${H} holes: ${L}`); break; }
  if (n === 2 * H && H === 18) ok(true, "P11 every field size on 9 and 18 holes: n slots, doubles only past one-per-hole and only from hole 1 upward, letters only on doubled holes, B directly after its A, unused holes squeezed out behind hole 1");
}

console.log("U unavailable holes");
{
  const P = (o) => F.planStarts({ groups: o.n, plan: { type: "shotgun", waves: o.waves || 1, waveGap: 300, unavailable: o.un || [] }, holeNums: Array.from({ length: 18 }, (_, i) => i + 1), first: 1000, interval: 10 });
  const s = P({ n: 4, un: [18, 17] }); ok(eq(Object.values(s).map((x) => x.label), ["1", "14", "15", "16"]), `U1 holes 17 and 18 closed: 1, 14, 15, 16 (${Object.values(s).map((x) => x.label)})`);
  const d = P({ n: 17, un: [1, 2] }); ok(eq(Object.values(d).map((x) => x.label), ["3A", "3B", ...range(4, 18)]), "U2 seventeen groups on sixteen open holes: the first OPEN hole is doubled");
  ok(F.waveCapacity({ type: "shotgun", waves: 1, waveGap: 300, unavailable: [1, 2] }, 18) === 32 && F.waveCapacity({ type: "shotgun", waves: 1, waveGap: 300 }, 18) === 36, "U3 capacity is two groups per open hole");
  const w = P({ n: 6, waves: 2 }); const lw = (k) => Object.values(w).filter((x) => x.wave === k);
  ok(eq(lw(0).map((x) => x.label), ["1", "17", "18"]) && eq(lw(1).map((x) => x.label), ["1", "17", "18"]) && new Set(lw(0).map((x) => x.teeTime)).size === 1 && lw(1)[0].teeTime - lw(0)[0].teeTime === 300 * 60000, "U4 two waves: each half is its own shotgun, the second wave one gap later");
}

console.log("T real tournament engine");
const DO = (c) => ({ className: c, useSQLite: true });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: new URL("../worker_bundle.mjs", import.meta.url).pathname, compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const B = "http://127.0.0.1:8787"; let ipn = 0;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const hdr = (a) => ({ "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}) });
const post = async (p, a, b) => J(await mf.dispatchFetch(B + p, { method: "POST", headers: hdr(a), body: JSON.stringify(b || {}) }));
const get = async (p, a) => J(await mf.dispatchFetch(B + p, { headers: hdr(a) }));
const OWN = await (async () => { const d = await post("/api/account/create", null, { name: "Host" }); return { id: d.accountId, secret: d.secret }; })();
const ORG = (await post("/api/org/create", OWN, { name: "Shotgun Test Club" })).orgId;
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4], SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const COURSE = { customCard: { reason: "test scorecard" }, name: "Own Card Links", where: "Testville, WI", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };
async function field(n, start = { type: "shotgun" }) {
  const r = await post(`/api/org/${ORG}/tournament`, OWN, { cfg: { name: `Shotgun ${n}`, startsAt: Date.now() + 3600000, course: COURSE, format: "gross", groupSize: 2, checkin: "off", start } });
  const adm = (b) => post(`/api/org/${ORG}/tournament/${r.code}/admin`, OWN, b);
  await adm({ action: "publish" });
  for (let i = 0; i < n; i++) { const a = await adm({ action: "addPlayer", name: `Golfer ${String(i + 1).padStart(2, "0")}`, hcpIndex: null, opId: `seed:${n}:${i}` }); if (!a.ok) throw new Error("addPlayer " + JSON.stringify(a)); }
  const draw = await adm({ action: "drawGroups", order: "registration" });
  return { code: r.code, adm, draw, view: () => get(`/api/tournament/${r.code}`, OWN) };
}
const starts = (v) => v.groups.map((g) => g.start);
{
  const t = await field(8); const v = await t.view();
  ok(t.draw.ok && eq(starts(v), ["1", "16", "17", "18"]) && new Set(v.groups.map((g) => g.teeTime)).size === 1, `T1 eight golfers, four groups: 1, 16, 17, 18 at one tee time (${starts(v)})`);
  ok(v.groups.every((g, i) => g.group === String(i + 1) && g.players.length === 2), "T2 groups are numbered in board order, two golfers each");
}
{ const t = await field(36); const v = await t.view(); ok(eq(starts(v), range(1, 18)), `T3 eighteen groups: one per hole, no letters (${starts(v).slice(0, 3)}...)`); }
{ const t = await field(38); const v = await t.view(); ok(eq(starts(v), ["1A", "1B", ...range(2, 18)]), `T4 nineteen groups: only hole 1 doubled (${starts(v).slice(0, 4)}...)`); }
{
  const t = await field(40); const v = await t.view();
  ok(eq(starts(v), ["1A", "1B", "2A", "2B", ...range(3, 18)]), `T5 twenty groups: 1A, 1B, 2A, 2B, 3..18 (${starts(v).slice(0, 6)}...)`);
  ok(new Set(v.groups.map((g) => g.teeTime)).size === 1 && v.start?.type === "shotgun", "T6 every group has the same start time");
  // a golfer withdraws and the draw is redone: nineteen groups again need only ONE doubled hole
  const out = v.groups[19].players.map((p) => p.pid);
  for (const pid of out) await t.adm({ action: "status", pid, status: "wd", reason: "test" });
  const re = await t.adm({ action: "drawGroups", order: "registration" }); const v2 = await t.view();
  ok(re.ok && v2.groups.length === 19 && eq(starts(v2), ["1A", "1B", ...range(2, 18)]), `T7 after two withdrawals and a redraw the second double is gone (${re.error || starts(v2).slice(0, 4)})`);
}
{
  const t = await field(74);
  ok(t.draw.ok === false && t.draw.error === "too-many-groups", `T8 thirty-seven groups: refused with too-many-groups, never three on a hole (${t.draw.s} ${t.draw.error})`);
  const v = await t.view(); ok(v.groups.length === 0, "T9 the refused draw leaves no groups behind");
}
{
  const t = await field(12, { type: "shotgun", waves: 2, waveGap: 300 }); const v = await t.view();
  const times = [...new Set(v.groups.map((g) => g.teeTime))].sort();
  ok(eq(starts(v), ["1", "17", "18", "1", "17", "18"]) && times.length === 2 && times[1] - times[0] === 300 * 60000, `T10 two waves of three groups: 1, 17, 18 twice, five hours apart (${starts(v)})`);
}
await mf.dispose();
console.log(`WSF shotgun allocation: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
