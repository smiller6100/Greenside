// SPECT — pure unit tests: element-wise JSON diff/apply (fuzzed), version tracker, reconnect backoff, signed tickets,
// the per-isolate limiter, and the ctx wrapper that hides spectator sockets from every round broadcast.
// Build first: npx esbuild src/lib/spectDelta.ts --bundle --format=esm --outfile=spectdelta_bundle.mjs
//              npx esbuild worker/spectRoutes.ts --bundle --format=esm --outfile=spectroutes_bundle.mjs
//              npx esbuild worker/spectHub.ts --bundle --format=esm --outfile=specthub_bundle.mjs
import { diffJson, applyJson, jsonEqual, SpectTracker, backoffMs, hash53 } from "../spectdelta_bundle.mjs";
import { mintTicket, verifyTicket, localLimited } from "../spectroutes_bundle.mjs";
import { spectCtx, SpectHub, SPECT_TAG } from "../specthub_bundle.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };

// ---- diff/apply
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (a) => a[Math.floor(rnd() * a.length)];
function randVal(d = 0) {
  const r = rnd();
  if (d > 3 || r < 0.35) return pick([0, 1, -2, "a", "E", "+3", null, true, false, 3.5]);
  if (r < 0.65) { const n = Math.floor(rnd() * 5); return Array.from({ length: n }, () => randVal(d + 1)); }
  const o = {}; const n = Math.floor(rnd() * 5); for (let i = 0; i < n; i++) o[pick(["a", "b", "c", "rows", "pid", "thru", "x"])] = randVal(d + 1); return o;
}
function mutate(v, d = 0) {
  if (v === null || typeof v !== "object" || rnd() < 0.15) return rnd() < 0.5 ? randVal(d) : v;
  if (Array.isArray(v)) { const c = v.map((x) => (rnd() < 0.3 ? mutate(x, d + 1) : x)); if (rnd() < 0.15) c.push(randVal(d + 1)); if (rnd() < 0.1) c.pop(); return c; }
  const c = { ...v }; for (const k of Object.keys(c)) { const r = rnd(); if (r < 0.1) delete c[k]; else if (r < 0.4) c[k] = mutate(c[k], d + 1); } if (rnd() < 0.2) c[pick(["n1", "n2", "a"])] = randVal(d + 1); return c;
}
let fuzzOk = 0, aliasOk = 0;
for (let i = 0; i < 2000; i++) {
  const a = { rows: randVal(), meta: randVal(), list: [randVal(), randVal(), randVal()] };
  const b = mutate(a);
  const frozen = JSON.stringify(a);
  const out = applyJson(JSON.parse(frozen), JSON.parse(JSON.stringify(diffJson(a, b))));
  if (jsonEqual(out, JSON.parse(JSON.stringify(b)))) fuzzOk++;
  const base = JSON.parse(frozen); applyJson(base, diffJson(a, b)); if (JSON.stringify(base) === frozen) aliasOk++;
}
ok(fuzzOk === 2000, `U1 2,000 random diffs round-trip through the wire (${fuzzOk})`);
ok(aliasOk === 2000, "U2 applying never mutates the base");
ok(diffJson({ a: [1, 2, 3] }, { a: [1, 2, 3] }).length === 0, "U3 equal values produce no ops");
const rowsA = { boards: [{ rows: Array.from({ length: 144 }, (_, i) => ({ pid: "p" + i, pos: String(i + 1), toPar: "E", thru: 5 })) }] };
const rowsB = structuredClone(rowsA); rowsB.boards[0].rows[7].thru = 6; rowsB.boards[0].rows[7].toPar = "+1";
const ops = diffJson(rowsA, rowsB);
ok(ops.length === 2 && JSON.stringify(ops).length < 120, `U4 one changed row of 144 costs two tiny ops (${JSON.stringify(ops)})`);
let keyedOk = 0, keyedSmall = 0;
for (let i = 0; i < 300; i++) {
  const n = 20 + Math.floor(rnd() * 130);
  const rows = Array.from({ length: n }, (_, j) => ({ pid: "g" + j, pos: String(j + 1), toPar: j % 5, thru: Math.floor(rnd() * 18) }));
  const next = rows.map((r) => (rnd() < 0.05 ? { ...r, thru: r.thru + 1, toPar: r.toPar + 1 } : r));
  for (let k = 0; k < 4; k++) { const x = Math.floor(rnd() * n), y = Math.floor(rnd() * n); [next[x], next[y]] = [next[y], next[x]]; }
  if (rnd() < 0.2) next.push({ pid: "new" + i, pos: "", toPar: 0, thru: 0 });
  if (rnd() < 0.2) next.splice(Math.floor(rnd() * next.length), 1);
  const a = { boards: [{ rows }] }, b = { boards: [{ rows: next }] };
  const o2 = JSON.parse(JSON.stringify(diffJson(a, b)));
  if (jsonEqual(applyJson(JSON.parse(JSON.stringify(a)), o2), b)) keyedOk++;
  if (JSON.stringify(o2).length < JSON.stringify(next).length) keyedSmall++;
}
ok(keyedOk === 300, `U4b re-sorted keyed rows round-trip (${keyedOk}/300)`);
ok(keyedSmall >= 290, `U4c ...and cost less than resending the rows (${keyedSmall}/300)`);
ok(diffJson({ a: [1, 2] }, { a: [1, 2, 3] }).length === 1, "U5 a length change replaces the array whole");
ok(diffJson({ a: 1, b: undefined }, { a: 1 }).length === 0, "U6 undefined keys are absent (as on the wire)");
ok(hash53("x") === hash53("x") && hash53("x") !== hash53("y"), "U7 content hash is stable and discriminates");

// ---- tracker
const tr = new SpectTracker();
ok(tr.onFrame({ t: "d", f: 1, v: 2, o: [] }).resync === true, "U8 a delta before any snapshot asks for one");
tr.onFrame({ t: "snap", v: 10, d: { a: 1 } });
ok(tr.onFrame({ t: "d", f: 10, v: 11, o: [[["a"], 2]] }).data.a === 2 && tr.v === 11, "U9 an in-order delta applies");
ok(Object.keys(tr.onFrame({ t: "d", f: 9, v: 10, o: [] })).length === 0, "U10 an old delta is ignored");
ok(tr.onFrame({ t: "d", f: 12, v: 13, o: [] }, 100000).resync === true && tr.gaps === 1, "U11 a gap asks for a snapshot");
ok(Object.keys(tr.onFrame({ t: "d", f: 12, v: 13, o: [] }, 101000)).length === 0, "U12 ...only once per 3 s");
ok(tr.onFrame({ t: "snap", v: 20, d: { a: 5 } }).data.a === 5 && tr.v === 20, "U13 a snapshot always wins");

// ---- backoff
const lo = backoffMs(0, 0), hi = backoffMs(0, 1), cap = backoffMs(20, 1), mid = backoffMs(3, 0.5);
ok(lo === 500 && hi === 1000 && cap === 30000 && mid > 4000 && mid < 8000, `U14 backoff grows and caps with jitter (${lo}, ${hi}, ${mid}, ${cap})`);
ok(backoffMs(0, 0, 30000) === 30000, "U15 a refusal floor is respected");
const spread = new Set(Array.from({ length: 50 }, () => backoffMs(4, Math.random()))); ok(spread.size > 30, "U16 jitter spreads a reconnect storm");

// ---- tickets
const env = { ADMIN_KEY: "unit-key" };
const t = await mintTicket(env, { c: "ABC123", p: "p1", s: 1, r: "owner" }, 1000);
ok(t && t.exp === 1000 + 600000, "U17 staff tickets live 10 minutes");
const v = await verifyTicket(env, t.t, 2000);
ok(v && v.c === "ABC123" && v.p === "p1" && v.s === 1 && v.r === "owner", "U18 a ticket verifies and carries its class");
ok((await verifyTicket(env, t.t, 1000 + 600001)) === null, "U19 an expired ticket is refused");
ok((await verifyTicket({ ADMIN_KEY: "other" }, t.t, 2000)) === null, "U20 a ticket signed with another key is refused");
const [body, sig] = t.t.split(".");
const forgedBody = Buffer.from(JSON.stringify({ c: "ABC123", p: "p1", s: 1, r: "owner", x: 9e15 })).toString("base64url");
ok((await verifyTicket(env, forgedBody + "." + sig, 2000)) === null, "U21 an edited payload fails the signature");
ok((await mintTicket({}, { c: "X", p: null, s: 0, r: null })) === null, "U22 no key configured: no ticket (clients fall back to polling)");
const o = await mintTicket(env, { c: "ABC123", p: null, s: 0, r: null }, 0);
ok(o.exp === 1800000, "U23 other tickets live 30 minutes");
void body;

// ---- limiter
let lim = 0; for (let i = 0; i < 25; i++) if (localLimited("u:ip", 20, 60000, 5000)) lim++;
ok(lim === 5, "U24 the isolate limiter refuses past its budget");
ok(!localLimited("u:ip", 20, 60000, 70000), "U25 ...and resets after the window");

// ---- ctx wrapper
const mk = (tags) => ({ tags });
const sockets = [mk(["cap:delta"]), mk([]), mk([SPECT_TAG]), mk([SPECT_TAG])];
const fake = { getWebSockets: (tag) => (tag ? sockets.filter((s) => s.tags.includes(tag)) : sockets.slice()), getTags: (ws) => ws.tags, storage: { marker: 1 }, acceptWebSocket() { return "accepted"; } };
const w = spectCtx(fake);
ok(w.getWebSockets().length === 2 && w.getWebSockets().every((s) => !s.tags.includes(SPECT_TAG)), "U26 an untagged getWebSockets() hides spectator sockets");
ok(w.getWebSockets(SPECT_TAG).length === 2 && w.getWebSockets("cap:delta").length === 1, "U27 tagged lookups pass through");
ok(w.storage.marker === 1 && w.acceptWebSocket() === "accepted", "U28 every other member passes through");
ok(SpectHub.isSpect(fake, sockets[2]) && !SpectHub.isSpect(fake, sockets[0]), "U29 spectator sockets are recognised by tag");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
