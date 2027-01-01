// CUP9 — validation of the INTEL8 group-association thresholds against a labelled evidence set (pure, deterministic).
// Instead of asking the owner to tune constants, realistic days at one course are simulated and every candidate pair
// (a group in a club event x a group in a golfer-shared projection) is labelled with the ground truth "same physical
// group" or not, then compared with assessPair's verdict. Scenarios:
//   tee8 / tee10   tee times 8 or 10 minutes apart (the tightest real intervals)
//   shotgun        every group starts at once on a different hole
//   split          two tees (1 and 10) at 8-minute intervals
//   guests         shared projections that are mostly guests (one identified member)
//   partial        a shared projection with only some of the group (league pairing inside a four-ball)
//   hostAway       a host's account on a projection played by the group BEHIND (the Package 8 reviewer case)
//   yesterday      the same golfers' projection from the previous day
// Score-entry lag 0-6 min per hole (occasionally 9), 15% of holes not entered, per-group pace 12-16 min per hole.
// A "proven" verdict merges the groups (counted once); "uncertain" keeps both and flags them; "none" keeps both.
// Precision = proven-and-same / proven; recall = proven-and-same / same. Safety rule: precision must be 1.0 (a
// wrong merge hides a group on the board); recall is reported, uncertain pairs are surfaced for staff, never merged.
// Build: npx esbuild worker/_intel8_entry.ts --bundle --format=esm --outfile=intel8_bundle.mjs
import { assessPair, resolveFacilities, HOLE_TOL_MS, START_TOL_MS } from "../intel8_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const MIN = 60000, DAY0 = Date.UTC(2026, 6, 11, 13, 0, 0);
const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
const course = PARS.map((par, i) => ({ num: i + 1, par, si: i + 1 }));
let seed = 20261218; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

// A physical group: members (with or without accounts), first hole, tee time, minutes per hole; holes played so far.
function physical(n, k, tee, startHole, played) {
  const members = Array.from({ length: 4 }, (_, i) => ({ id: `g${n}p${i}`, acct: rnd() < 0.55 ? `a:${n}-${i}` : null }));
  const per = 12 + rnd() * 4;
  const holes = []; for (let i = 0; i < played; i++) holes.push({ n: ((startHole - 1 + i) % 18) + 1, s: tee + i * per * MIN, c: tee + (i + 1) * per * MIN - 2 * MIN });
  return { key: `${k}:${n}`, members, holes, startHole, tee };
}
// What one projection records for a physical group: entry lag per hole, some holes missing.
function recorded(pg, shift = 0) {
  const h = {};
  for (const x of pg.holes) { if (rnd() < 0.15) continue; const lag = rnd() < 0.07 ? 9 * MIN : rnd() * 6 * MIN; h[String(x.n)] = { s: x.c + lag + shift }; }
  const ts = Object.values(h).map((v) => v.s);
  return ts.length ? { h, first: Math.min(...ts), upd: Math.max(...ts) } : { h: {} };
}
const projOf = (code, src, groups, auth) => {
  const players = [], ids = {}, progress = {}; let created = Infinity;
  for (const g of groups) { for (const m of g.members) { players.push({ id: `${code}:${m.id}`, name: m.id, group: g.g }); if (m.acct) ids[`${code}:${m.id}`] = m.acct; } progress[g.g] = g.prog; created = Math.min(created, g.prog.first || Infinity); }
  return { code, src, _ref: code, _auth: auth, paceOnly: auth === 1, createdAt: (Number.isFinite(created) ? created : DAY0) - 10 * MIN, positions: {}, state: { course, lat: 43.07, lng: -89.4, courseName: "Riverside", courseId: "riv", players, scores: {} }, progress, _ids: ids };
};

function day(kind, d) {
  const T = DAY0 + d * 86400000, G = kind === "shotgun" ? 18 : 12, gap = kind === "tee10" ? 10 : 8;
  const phys = [];
  for (let n = 0; n < G; n++) {
    const tee = kind === "shotgun" ? T : kind === "split" ? T + Math.floor(n / 2) * gap * MIN : T + n * gap * MIN;
    const start = kind === "shotgun" ? n + 1 : kind === "split" ? (n % 2 ? 10 : 1) : 1;
    phys.push(physical(n, kind + d, tee, start, 5 + Math.floor(rnd() * 8)));
  }
  // the club event: every physical group
  const ev = projOf(`EV${kind}${d}`, "tournament", phys.map((p, i) => ({ g: String(i + 1), members: p.members, prog: recorded(p) })), 2);
  ev._truth = Object.fromEntries(phys.map((p, i) => [String(i + 1), p.key]));
  const shared = [];
  const withAcct = phys.filter((p) => p.members.some((m) => m.acct));
  for (let s = 0; s < 5; s++) {
    const p = pick(withAcct); const code = `SH${kind}${d}${s}`;
    let members = p.members, src = "everyday", truth = p.key, rec = p, shift = 0;
    if (kind === "partial") { members = p.members.filter((m) => m.acct).slice(0, 2); src = "league"; if (!members.length) continue; }
    if (kind === "guests") { const host = p.members.find((m) => m.acct); members = [host, ...p.members.filter((m) => !m.acct).map((m) => ({ ...m, acct: null }))]; }
    if (kind === "hostAway") { // the host's account, but the round is played and scored by the group BEHIND, with guests
      const i = phys.indexOf(p), behind = phys[(i + 1) % phys.length]; if (behind === p) continue;
      const host = p.members.find((m) => m.acct); members = [host, ...behind.members.slice(0, 3).map((m) => ({ ...m, id: m.id + "x", acct: null }))]; rec = behind; truth = behind.key;
    }
    if (kind === "yesterday") shift = -86400000;
    if (kind === "yesterday") truth = "prev-day";
    const pr = projOf(code, src, [{ g: "\u2014", members, prog: recorded(rec, shift) }], 1);
    pr._truth = { "\u2014": truth };
    shared.push(pr);
  }
  return { ev, shared };
}

const KINDS = ["tee8", "tee10", "shotgun", "split", "guests", "partial", "hostAway", "yesterday"];
const by = {}; const tot = { tp: 0, fp: 0, fn: 0, tn: 0, unc: 0, uncSame: 0, pairs: 0, same: 0 };
for (const kind of KINDS) {
  const c = by[kind] = { tp: 0, fp: 0, fn: 0, tn: 0, unc: 0, uncSame: 0, pairs: 0, same: 0 };
  for (let d = 0; d < 25; d++) {
    const { ev, shared } = day(kind, d);
    for (const sh of shared) {
      const [a, b] = resolveFacilities([ev, sh]);
      for (const ga of Object.keys(ev.progress)) {
        const same = ev._truth[ga] === sh._truth["\u2014"];
        const v = assessPair(a, ga, b, "\u2014");
        if (v.reason === "no-shared-identity" && !same) continue; // trivially separate: not a candidate pair
        c.pairs++; if (same) c.same++;
        if (v.kind === "proven") { if (same) c.tp++; else c.fp++; }
        else { if (same) c.fn++; else c.tn++; if (v.kind === "uncertain") { c.unc++; if (same) c.uncSame++; } }
      }
    }
  }
  for (const k of Object.keys(tot)) tot[k] += c[k];
}
const pr = (c) => (c.tp + c.fp ? c.tp / (c.tp + c.fp) : 1), rc = (c) => (c.same ? c.tp / c.same : 1);
console.log("  scenario    pairs  same  proven-ok  wrong-merge  missed(uncertain)  precision  recall");
for (const k of KINDS) { const c = by[k]; console.log(`  ${k.padEnd(10)} ${String(c.pairs).padStart(6)} ${String(c.same).padStart(5)} ${String(c.tp).padStart(10)} ${String(c.fp).padStart(12)} ${String(c.fn).padStart(8)}(${c.uncSame})${" ".repeat(8)} ${pr(c).toFixed(3)}     ${rc(c).toFixed(3)}`); }
console.log(`  ALL        ${String(tot.pairs).padStart(6)} ${String(tot.same).padStart(5)} ${String(tot.tp).padStart(10)} ${String(tot.fp).padStart(12)} ${String(tot.fn).padStart(8)}(${tot.uncSame})         ${pr(tot).toFixed(3)}     ${rc(tot).toFixed(3)}`);
ok(tot.fp === 0, `no wrong merge across ${tot.pairs} labelled candidate pairs (precision ${pr(tot).toFixed(3)})`);
for (const k of ["tee8", "tee10", "shotgun", "split"]) ok(rc(by[k]) >= 0.7 && by[k].uncSame >= 0.95 * by[k].fn, `${k}: a whole group shared by its own golfers is merged (recall ${rc(by[k]).toFixed(3)} >= 0.7); misses are kept as two groups, >= 95% flagged uncertain for staff`);
ok(by.hostAway.tp === 0 && by.hostAway.fp === 0, "hostAway (reviewer case): never merged");
ok(by.yesterday.tp + by.yesterday.fp === 0, "yesterday's round is never associated with today's");
ok(by.partial.fp === 0, "partial participation: never wrongly merged");
ok(HOLE_TOL_MS === 8 * MIN && START_TOL_MS === 15 * MIN, "thresholds under test are the shipped INTEL8 constants (unchanged)");
console.log(`\ncup9_intel_eval: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
