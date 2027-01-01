// Side-game picks as DESIRED-STATE operations (worker/roundPicks.ts + GolfRound.applyPick), against the real GolfRound
// object over WebSocket in miniflare. A pick operation states the value wanted ("Nassau press from hole 5 = on") with
// an operation id; the round alone decides. Covered here:
//   duplicates and lost acknowledgements, rapid on / off / on from one phone, a delayed repeat arriving out of order,
//   two golfers on the same press (same wish, opposite wishes), a stale offline pick against a newer one, the
//   one-press-per-match rule, wolf and Bingo Bango Bongo picks alike, who may change a pick (an outing visitor, a
//   golfer removed from the round), tournaments, round / environment binding, a restart of the round object,
//   and the messages a phone on production build 41550ee still sends (wolfPick / bbbPick / the `press` flip).
//   Section 11: that flip against another phone's change it cannot have seen, and what a phone is sent when it is not taken.
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/pick_ops_test.mjs
//   (PICK_BUNDLE=<path to another worker_bundle.mjs> runs the same assertions against that build.)
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const DO = (c) => ({ className: c, useSQLite: true });
const mkOpts = () => ({ modules: true, scriptPath: process.env.PICK_BUNDLE || process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "ADMINKEY", PLATFORM_OWNERS: "P" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), ...(mkOpts()) }); await mf.ready;
const base = "http://localhost";
const J = async (r) => { const t = await r.text(); try { return JSON.parse(t); } catch { return { _t: t.slice(0, 160) }; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = () => { const b = new Uint8Array(8); crypto.getRandomValues(b); return Buffer.from(b).toString("hex"); };
const post = async (p, b) => J(await mf.dispatchFetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }));
const get = async (p) => J(await mf.dispatchFetch(base + p));

// One phone's socket. `id` (optional) identifies it as a golfer / the host first, as the app does.
async function phone(code, id) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(5); } return null; };
  if (id) { send({ type: "identify", rid: 1, ...id }); await waitFor((m) => m.type === "identified"); }
  // send one pick operation and wait for the round's answer to THAT operation id
  const pick = async (o) => { const op = { opId: rnd(), kind: "pick", scorer: "dev", seq: 1, basis: 0, ...o }; send({ type: "op", op }); const a = await waitFor((m) => m.type === "opAck" && m.opId === op.opId); return { op, a }; };
  const again = async (op) => { const n = inbox.filter((m) => m.type === "opAck" && m.opId === op.opId).length; send({ type: "op", op }); const t0 = Date.now(); while (Date.now() - t0 < 5000) { const l = inbox.filter((m) => m.type === "opAck" && m.opId === op.opId); if (l.length > n) return l[l.length - 1]; await sleep(5); } return null; };
  return { send, waitFor, pick, again, inbox, close: () => { try { ws.close(); } catch { /* */ } } };
}
const round = async (code) => get(`/api/round/${code}`);
// wait until the stored round satisfies f (the write is durable before the answer, so this is immediate after an ack)
const stored = async (code, f, ms = 5000) => { const t0 = Date.now(); let s; while (Date.now() - t0 < ms) { s = await round(code); try { if (f(s)) return s; } catch { /* */ } await sleep(10); } return null; };
const rev = (s, k) => Number(s?.cellMeta?.[k]?.rev) || 0;
const four = [{ id: "p1", name: "Sam", hcp: 10 }, { id: "p2", name: "Bo", hcp: 4 }, { id: "p3", name: "Cy", hcp: 18 }, { id: "p4", name: "Di", hcp: 27 }];
const casual = async () => (await post("/api/round", { name: "Saturday", games: { wolf: true, bbb: true, nassau: true, sixes: true }, players: four }));

console.log("Side-game picks: desired-state operations (real GolfRound object)");

// ---- 1. a press is a value, not a flip: duplicates, lost acknowledgements, a round restart ----
{ const { code } = await casual(); const A = await phone(code, { pid: "p1", dev: "devA" });
  const on = await A.pick({ t: "press", game: "nassau", hole: 5, value: true, scorer: "devA" });
  ok(on.a && on.a.applied === true && on.a.rev === 1 && on.a.cellKey === "pick:p:nassau:5", `1: "Nassau press from hole 5 = on" is applied and answered (${JSON.stringify(on.a)})`);
  ok(!!(await stored(code, (s) => JSON.stringify(s.presses?.nassau) === "[5]" && rev(s, "pick:p:nassau:5") === 1)), "1: the round holds the press, at revision 1");
  const dup = await A.again(on.op);
  ok(dup && dup.dup === true && dup.rev === 1, `1: the same operation delivered again is answered as a duplicate (${JSON.stringify(dup)})`);
  ok(JSON.stringify((await round(code)).presses?.nassau) === "[5]", "1: and the press is still on (a repeat of the old flip message turned it off)");
  // the acknowledgement was lost and the phone reconnects: a new socket replays the same operation
  A.close(); const A2 = await phone(code, { pid: "p1", dev: "devA" });
  const re = await A2.again(on.op);
  ok(re && re.dup === true && JSON.stringify((await round(code)).presses?.nassau) === "[5]", "1: replayed on a new connection after a lost answer: duplicate, press still on");
  // a second operation asking for the same value (a retry made as a new operation) changes nothing either
  const same = await A2.pick({ t: "press", game: "nassau", hole: 5, value: true, scorer: "devA", seq: 2, basis: 1 });
  ok(same.a && same.a.applied === true && same.a.same === true && same.a.rev === 1, `1: asking again for the value the round holds: held, no new revision (${JSON.stringify(same.a)})`);
  A2.close(); }

// ---- 2. rapid on / off / on from one phone; a delayed repeat arriving after it ----
{ const { code } = await casual(); const A = await phone(code, { pid: "p1", dev: "devA" });
  const k = { t: "press", game: "sixes", hole: 2, scorer: "devA" };
  // all three leave the phone before any answer: each was made against revision 0
  const o1 = { opId: rnd(), kind: "pick", ...k, value: true, seq: 1, basis: 0 }, o2 = { opId: rnd(), kind: "pick", ...k, value: false, seq: 2, basis: 0 }, o3 = { opId: rnd(), kind: "pick", ...k, value: true, seq: 3, basis: 0 };
  for (const o of [o1, o2, o3]) A.send({ type: "op", op: o });
  const a3 = await A.waitFor((m) => m.type === "opAck" && m.opId === o3.opId);
  const a1 = A.inbox.find((m) => m.type === "opAck" && m.opId === o1.opId), a2 = A.inbox.find((m) => m.type === "opAck" && m.opId === o2.opId);
  ok(a1?.applied && a2?.applied && a3?.applied && a3.rev === 3, `2: on, off, on from one phone are each applied in order (revisions ${a1?.rev}, ${a2?.rev}, ${a3?.rev})`);
  ok(!!(await stored(code, (s) => JSON.stringify(s.presses?.sixes) === "[2]")), "2: the round ends on the last wish: on");
  const late = await A.again(o2);   // the middle "off" is delivered again, late
  ok(late && late.dup === true && JSON.stringify((await round(code)).presses?.sixes) === "[2]", `2: the middle "off" delivered again afterwards changes nothing (${JSON.stringify(late)})`);
  A.close(); }

// ---- 3. two golfers, one press ----
{ const { code } = await casual(); const A = await phone(code, { pid: "p1", dev: "devA" }), B = await phone(code, { pid: "p2", dev: "devB" });
  // both ask for ON at the same moment (each saw no press)
  const [x, y] = await Promise.all([A.pick({ t: "press", game: "nassau", hole: 12, value: true, scorer: "devA" }), B.pick({ t: "press", game: "nassau", hole: 12, value: true, scorer: "devB" })]);
  ok(x.a?.applied === true && y.a?.applied === true, `3: both golfers asking for the same press are both answered as held (${JSON.stringify([x.a, y.a])})`);
  ok(!!(await stored(code, (s) => JSON.stringify(s.presses?.nassau) === "[12]" && rev(s, "pick:p:nassau:12") === 1)), "3: one press, one revision (two flips used to cancel out and leave none)");
  // opposite wishes made against the same revision: the first to arrive stands, the other is told
  const off = await A.pick({ t: "press", game: "nassau", hole: 12, value: false, scorer: "devA", seq: 2, basis: 1 });
  const stale = await B.pick({ t: "press", game: "nassau", hole: 12, value: true, scorer: "devB", seq: 2, basis: 1 });
  ok(off.a?.applied === true && off.a.rev === 2, "3: A turns it off (revision 2)");
  ok(stale.a && stale.a.applied === false && stale.a.error === "superseded" && stale.a.serverValue === false && stale.a.rev === 2, `3: B's "on", made before A's change, is answered superseded with the value that stands (${JSON.stringify(stale.a)})`);
  ok(JSON.stringify((await round(code)).presses?.nassau) === "[]", "3: the round keeps A's off");
  const again = await B.again(stale.op);
  ok(again && again.error === "superseded" && again.applied === false, "3: the superseded operation replayed gets the same answer (never applied late)");
  // every phone is shown the one state
  ok(!!(await A.waitFor((m) => m.type === "state" && JSON.stringify(m.state?.presses?.nassau) === "[]")) && !!(await B.waitFor((m) => m.type === "state" && JSON.stringify(m.state?.presses?.nassau) === "[]")), "3: both phones were sent the same final state");
  A.close(); B.close(); }

// ---- 4. one press at a time in a match; off is always allowed ----
{ const { code } = await casual(); const A = await phone(code, { pid: "p1", dev: "devA" });
  await A.pick({ t: "press", game: "nassau", hole: 3, value: true });
  const second = await A.pick({ t: "press", game: "nassau", hole: 6, value: true });
  ok(second.a && second.a.applied === false && second.a.error === "press-live", `4: a second press in the same nine is refused with a reason (${JSON.stringify(second.a)})`);
  const back = await A.pick({ t: "press", game: "nassau", hole: 14, value: true });
  ok(back.a?.applied === true, "4: the back nine is its own match");
  const off = await A.pick({ t: "press", game: "nassau", hole: 6, value: false });
  ok(off.a?.applied === true && off.a.same === true, "4: turning off a press that is not there is simply held");
  ok(JSON.stringify((await round(code)).presses?.nassau) === "[3,14]", "4: the round holds exactly the two presses");
  A.close(); }

// ---- 5. wolf and Bingo Bango Bongo: the same rules ----
{ const { code } = await casual(); const A = await phone(code, { pid: "p1", dev: "devA" }), B = await phone(code, { pid: "p2", dev: "devB" });
  const w = await A.pick({ t: "wolf", hole: 4, value: "p3", scorer: "devA" });
  ok(w.a?.applied === true && w.a.cellKey === "pick:w:4" && (await round(code)).wolf?.["4"] === "p3", "5: a wolf partner is set");
  ok((await A.again(w.op))?.dup === true, "5: delivered twice: duplicate");
  // B was offline since before A's pick: B's own pick for the hole was made against revision 0
  const staleW = await B.pick({ t: "wolf", hole: 4, value: "lone", scorer: "devB", basis: 0 });
  ok(staleW.a?.error === "superseded" && staleW.a.serverValue === "p3" && (await round(code)).wolf?.["4"] === "p3", `5: a pick made offline before someone else's newer pick does not overwrite it (${JSON.stringify(staleW.a)})`);
  const fresh = await B.pick({ t: "wolf", hole: 4, value: "lone", scorer: "devB", seq: 2, basis: 1 });
  ok(fresh.a?.applied === true && (await round(code)).wolf?.["4"] === "lone", "5: asked again against the pick as it stands, it is applied");
  const clr = await B.pick({ t: "wolf", hole: 4, value: null, scorer: "devB", seq: 3, basis: 2 });
  ok(clr.a?.applied === true && (await round(code)).wolf?.["4"] == null, "5: a pick can be cleared (value none)");
  const nope = await A.pick({ t: "wolf", hole: 5, value: "nobody" });
  ok(nope.a?.applied === false && nope.a.error === "no-player", "5: a partner who is not in the round is refused with a reason");
  const b1 = await A.pick({ t: "bbb", hole: 4, which: "bingo", value: "p1" }), b2 = await A.pick({ t: "bbb", hole: 4, which: "bango", value: "p2" });
  ok(b1.a?.applied && b2.a?.applied && b1.a.cellKey === "pick:b:4:bingo", "5: Bingo and Bango on one hole are separate picks");
  { const s = await round(code); ok(s.bbb?.["4"]?.bingo === "p1" && s.bbb?.["4"]?.bango === "p2" && s.bbb?.["4"]?.bongo == null, "5: the round holds both, and no Bongo"); }
  for (const bad of [{ t: "bbb", hole: 4, which: "bungle", value: "p1" }, { t: "wolf", hole: 19, value: "p1" }, { t: "press", game: "nassau", hole: 5, value: "yes" }, { t: "press", game: "skins", hole: 5, value: true }]) {
    const r = await A.pick(bad); ok(r.a && r.a.applied === false && /^bad-/.test(r.a.error || ""), `5: malformed pick ${JSON.stringify(bad)} is refused (${r.a?.error})`);
  }
  A.close(); B.close(); }

// ---- 6. who may change a pick ----
{ // an outing: a visitor to the link (not identified, or identified as nobody in a group) may not; a seated golfer may
  const out = await post("/api/round", { name: "Member day", outing: true, groupCount: 1, games: { wolf: true }, players: four.map((p) => ({ ...p, group: "1" })) });
  const V = await phone(out.code), G = await phone(out.code, { pid: "p1", dev: "devG" }), X = await phone(out.code, { pid: "zz", dev: "devX" });
  const v = await V.pick({ t: "wolf", hole: 1, value: "p2" });
  ok(v.a && v.a.applied === false && v.a.error === "forbidden", `6: outing, a socket that is no golfer in it: refused (${JSON.stringify(v.a)})`);
  const x = await X.pick({ t: "wolf", hole: 1, value: "p2" });
  ok(x.a && x.a.applied === false && x.a.error === "not-in-round", `6: outing, identified as someone not in the round: refused (${JSON.stringify(x.a)})`);
  V.send({ type: "wolfPick", hole: 1, partner: "p2" }); V.send({ type: "press", game: "nassau", hole: 1 }); V.send({ type: "bbbPick", hole: 1, which: "bingo", player: "p1" });
  const g = await G.pick({ t: "wolf", hole: 2, value: "p3" });   // answered after the visitor's three messages were processed
  ok(g.a?.applied === true, "6: outing, a golfer seated in a group: applied");
  { const s = await round(out.code); ok(s.wolf?.["1"] == null && !(s.presses?.nassau || []).length && s.bbb?.["1"] == null && s.wolf?.["2"] === "p3", `6: the visitor's old-style messages changed nothing either (wolf ${JSON.stringify(s.wolf)} presses ${JSON.stringify(s.presses)} bbb ${JSON.stringify(s.bbb)})`); }
  V.close(); G.close(); X.close();
  // a casual round: a golfer the host removed can no longer change picks; their queued pick is answered, not dropped
  const r = await casual(); const H = await phone(r.code, { pid: "p1", token: r.adminToken, dev: "devH" }), R = await phone(r.code, { pid: "p4", dev: "devR" });
  ok((await R.pick({ t: "wolf", hole: 1, value: "p2", scorer: "devR" })).a?.applied === true, "6: casual round, a golfer in it: applied");
  H.send({ type: "removePlayer", token: r.adminToken, id: "p4" });
  ok(!!(await stored(r.code, (s) => !s.players.some((p) => p.id === "p4"))), "6: the host removes that golfer");
  const gone = await R.pick({ t: "wolf", hole: 2, value: "p3", scorer: "devR", seq: 2 });
  ok(gone.a && gone.a.applied === false && gone.a.error === "not-in-round" && (await round(r.code)).wolf?.["2"] == null, `6: the removed golfer's next pick is refused, with the reason (${JSON.stringify(gone.a)})`);
  // an operation id is bound to its author and its pick: another phone cannot reuse it for a different pick
  const mine = await H.pick({ t: "wolf", hole: 7, value: "p2", scorer: "devH" });
  const theft = await H.again({ ...mine.op, hole: 8 });
  ok(theft && theft.applied === false && theft.error === "opid-mismatch", "6: an operation id replayed for a different pick is refused");
  // round and environment binding
  const wrong = await H.pick({ t: "wolf", hole: 9, value: "p2", code: "ZZZZ" });
  ok(wrong.a?.error === "wrong-round" && (await H.pick({ t: "wolf", hole: 9, value: "p2", env: "sandbox" })).a?.error === "wrong-env", "6: an operation addressed to another round or environment is refused");
  H.close(); R.close(); }

// ---- 7. phones on the production build (41550ee) still work: wolfPick / bbbPick / the `press` flip ----
{ const { code } = await casual(); const Old = await phone(code, { pid: "p1" }), New = await phone(code, { pid: "p2", dev: "devN" });
  Old.send({ type: "wolfPick", hole: 1, partner: "p2" });
  ok(!!(await stored(code, (s) => s.wolf?.["1"] === "p2" && rev(s, "pick:w:1") === 1)), "7: old wolfPick is applied, and counts as a revision of that pick");
  Old.send({ type: "wolfPick", hole: 1, partner: null });
  ok(!!(await stored(code, (s) => s.wolf?.["1"] == null && rev(s, "pick:w:1") === 2)), "7: old wolfPick with null clears it");
  Old.send({ type: "bbbPick", hole: 1, which: "bongo", player: "p4" });
  ok(!!(await stored(code, (s) => s.bbb?.["1"]?.bongo === "p4")), "7: old bbbPick is applied");
  Old.send({ type: "press", game: "nassau", hole: 5 });
  ok(!!(await stored(code, (s) => JSON.stringify(s.presses?.nassau) === "[5]" && rev(s, "pick:p:nassau:5") === 1)), "7: the old press message turns a press on");
  Old.send({ type: "press", game: "nassau", hole: 7 });
  Old.send({ type: "press", game: "nassau", hole: 5 });
  ok(!!(await stored(code, (s) => JSON.stringify(s.presses?.nassau) === "[]" && rev(s, "pick:p:nassau:5") === 2 && rev(s, "pick:p:nassau:7") === 0)), "7: a second press in the nine is ignored as before; the old message on the same hole turns it off");
  // an updated phone that last saw the press ON (revision 1) and was offline while the old phone turned it off
  const stale = await New.pick({ t: "press", game: "nassau", hole: 5, value: false, scorer: "devN", basis: 1 });
  ok(stale.a?.applied === true && stale.a.same === true, "7: an updated phone asking for what the old phone already did: held");
  const lost = await New.pick({ t: "wolf", hole: 1, value: "lone", scorer: "devN", basis: 1 });
  ok(lost.a?.error === "superseded" && lost.a.serverValue === null, `7: an updated phone's stale pick does not overwrite the old phone's newer change (${JSON.stringify(lost.a)})`);
  // and the reverse: the old phone's message after an updated phone's pick wins as the latest (it carries no basis)
  const np = await New.pick({ t: "wolf", hole: 2, value: "p3", scorer: "devN" });
  Old.send({ type: "wolfPick", hole: 2, partner: "lone" });
  ok(np.a?.applied === true && !!(await stored(code, (s) => s.wolf?.["2"] === "lone" && rev(s, "pick:w:2") === 2)), "7: an old phone's later pick replaces an updated phone's, as the latest change");
  Old.close(); New.close(); }

// ---- 8. a round stored before this change (picks present, no revisions) ----
{ const { code } = await casual(); const Old = await phone(code, { pid: "p1" });
  // written the old way would leave no revision; simulate by reading a round whose press predates any pick revision
  Old.send({ type: "press", game: "sixes", hole: 8 });
  const s0 = await stored(code, (s) => JSON.stringify(s.presses?.sixes) === "[8]");
  ok(!!s0 && Array.isArray(s0.presses.sixes), "8: presses are still stored as the list of holes (unchanged shape)");
  const A = await phone(code, { pid: "p2", dev: "devA" });
  const off = await A.pick({ t: "press", game: "sixes", hole: 8, value: false, scorer: "devA", basis: rev(s0, "pick:p:sixes:8") });
  ok(off.a?.applied === true && JSON.stringify((await round(code)).presses?.sixes) === "[]", "8: an updated phone turns that press off");
  // a pick with NO revision record at all (stored by a build that kept none) is at revision 0: a first operation applies
  const first = await A.pick({ t: "bbb", hole: 9, which: "bingo", value: "p1", scorer: "devA", basis: 0 });
  ok(first.a?.applied === true && first.a.rev === 1, "8: a pick that has no revision yet takes its first operation at basis 0");
  Old.close(); A.close(); }

// ---- 9. a tournament round takes no side-game picks, and says so ----
{ const GR = await mf.getDurableObjectNamespace("GOLF_ROUND"); const code = "PKT" + rnd().slice(0, 3).toUpperCase();
  await GR.get(GR.idFromName(code)).fetch("https://do/init", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: "Club championship", outing: true, tournament: true, env: "prod", adminToken: "t".repeat(24), players: four.map((p) => ({ ...p, group: "1" })) }) });
  const T = await phone(code, { pid: "p1", token: "t".repeat(24), dev: "devT" });
  const t = await T.pick({ t: "press", game: "nassau", hole: 2, value: true });
  ok(!!t.a && t.a.applied === false && t.a.error === "not-allowed", `9: a pick operation on a tournament round is refused (${JSON.stringify(t.a)})`);
  ok(!((await round(code)).presses?.nassau || []).length, "9: and nothing is stored");
  T.close(); }

// ---- 10. one phone's requests delivered OUT OF ORDER (an older one still in flight on a dropped connection lands
//          after a newer one sent on the next connection): the golfer's LAST wish stands, in every arrival order ----
{ const perms = (a) => a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((q) => [x, ...q]));
  for (const wishes of [[true, false], [true, false, true], [true, false, true, false]]) {
    const wrong = [];
    for (const order of perms(wishes.map((_, i) => i))) {
      const { code } = await casual();
      // every request was made before any answer came back (basis 0), numbered 1..n by the phone, same sign-in
      const ops = wishes.map((value, i) => ({ opId: rnd(), kind: "pick", t: "press", game: "nassau", hole: 5, value, scorer: "devA", authId: "guest:p1", seq: i + 1, basis: 0 }));
      for (const i of order) { const S = await phone(code, { pid: "p1", dev: "devA" }); await S.again(ops[i]); S.close(); }
      const got = JSON.stringify((await round(code)).presses?.nassau || []), want = wishes[wishes.length - 1] ? "[5]" : "[]";
      if (got !== want) wrong.push(`${order.map((i) => i + 1).join(">")} ended ${got}`);
    }
    ok(wrong.length === 0, `10: ${wishes.map((v) => (v ? "on" : "off")).join(", ")} from one phone, delivered in every order, ends ${wishes[wishes.length - 1] ? "on" : "off"} (${wrong.length} orders wrong: ${wrong.slice(0, 4).join("; ")})`);
  }
  // the late, older request is answered as overtaken with the value that stands; and a second sign-in on the same
  // phone (its own numbering, starting again at 1) is NOT mistaken for an older request of the first
  const { code } = await casual(); const A = await phone(code, { pid: "p1", dev: "devA" });
  const off2 = await A.pick({ t: "press", game: "nassau", hole: 5, value: false, scorer: "devA", authId: "acctA:p1", seq: 2 });
  const on1 = await A.pick({ t: "press", game: "nassau", hole: 5, value: true, scorer: "devA", authId: "acctA:p1", seq: 1 });
  ok(off2.a?.applied === true && on1.a?.applied === false && on1.a.error === "superseded" && on1.a.serverValue === false && JSON.stringify((await round(code)).presses?.nassau || []) === "[]", `10: the older "on" arriving after the newer "off" is answered overtaken, press stays off (${JSON.stringify(on1.a)})`);
  const again = await A.again(on1.op);
  ok(again?.error === "superseded" && JSON.stringify((await round(code)).presses?.nassau || []) === "[]", "10: and delivered again it is answered the same way");
  const other = await A.pick({ t: "press", game: "nassau", hole: 5, value: true, scorer: "devA", authId: "acctB:p1", seq: 1 });
  ok(other.a?.applied === true && JSON.stringify((await round(code)).presses?.nassau || []) === "[5]", `10: another sign-in on the same phone, numbering from 1 again, is not treated as stale (${JSON.stringify(other.a)})`);
  A.close(); }

// ---- 11. the old press message says "flip it": it is applied only when that phone can have seen the press as it stands ----
//          (what the live client 41550ee does: one message per tap, sent at once on an open socket, shown flipped at once,
//          never stored or replayed; `identify` carries the phone's id; it corrects itself from the next state it is sent)
{ const press5 = (P) => P.send({ type: "press", game: "nassau", hole: 5 }), nas = async (c) => JSON.stringify((await round(c)).presses?.nassau || []);
  const oldPhone = (code, pid, dev) => phone(code, { pid, dev });
  // a request/answer round trip on this socket: everything it sent before has been decided
  const settled = async (P) => { const n = P.inbox.length; P.send({ type: "identify", rid: 9, pid: P.pid, dev: P.dev }); const t0 = Date.now(); while (Date.now() - t0 < 5000) { if (P.inbox.slice(n).some((m) => m.type === "identified")) return; await sleep(5); } };
  const open = async (code, pid, dev) => Object.assign(await oldPhone(code, pid, dev), { pid, dev });
  const lastState = (P, from) => P.inbox.slice(from).filter((m) => m.type === "state").pop();

  // two golfers press at once, both on the old build: both showed "no press" and tapped "Press"
  { const { code } = await casual(); const A = await open(code, "p1", "devA11"), B = await open(code, "p2", "devB11");
    const from = B.inbox.length; press5(A); press5(B); await settled(A); await settled(B);
    ok(await nas(code) === "[5]" && rev(await round(code), "pick:p:nassau:5") === 1, `11: two old phones press the same hole at once: one press, on (round holds ${await nas(code)}; two flips cancelled out)`);
    ok(JSON.stringify(lastState(B, from)?.state?.presses?.nassau) === "[5]", "11: the second phone's last state shows the press on (what it asked for)");
    A.close(); B.close(); }
  // Which of two taps at the same instant arrives first is not fixed, and it decides whose press it is. So each order is made:
  for (const own of [false, true]) {
    const { code } = await casual(); const A = await open(code, "p1", "devA11"), B = await open(code, "p2", "devB11"), [first, second] = own ? [B, A] : [A, B];
    press5(first); await settled(first); press5(second); await settled(second); ok(await nas(code) === "[5]", `11: ${own ? "the second" : "the first"} golfer's tap arrives first: one press, on`);
    // B's phone was showing the press on, then flipped it off when tapped again
    const f2 = B.inbox.length; press5(B); await settled(B); const shows = JSON.stringify(lastState(B, f2)?.state?.presses?.nassau || null), holds = await nas(code);
    if (own) ok(holds === "[]" && shows === "[]", `11: it was that phone's own press: its next tap takes it off (${holds}, shown ${shows})`);
    else ok(holds === "[5]" && shows === "[5]", `11: a tap that is not taken is answered with the state that stands, to that phone (it had already shown its own flip) (${holds}, shown ${shows})`);
    A.close(); B.close(); }
  // an updated phone and an old phone press at once
  { const { code } = await casual(); const N = await phone(code, { pid: "p1", dev: "devN11" }), B = await open(code, "p2", "devB11");
    const n = await N.pick({ t: "press", game: "nassau", hole: 5, value: true, scorer: "devN11" }); press5(B); await settled(B);
    ok(n.a?.applied === true && await nas(code) === "[5]", `11: an updated phone and an old phone press at once: on (${await nas(code)})`);
    N.close(); B.close(); }
  // one old phone, on then off then on, as fast as it can be tapped; and across a reconnect of the same phone
  { const { code } = await casual(); const A = await open(code, "p1", "devA11");
    press5(A); await settled(A); const on = await nas(code); press5(A); await settled(A); const off = await nas(code); press5(A); await settled(A);
    ok(on === "[5]" && off === "[]" && await nas(code) === "[5]", `11: one old phone turning a press on, off and on again is always followed (${on} ${off} ${await nas(code)})`);
    press5(A); press5(A); press5(A); await settled(A); ok(await nas(code) === "[]", "11: three quick taps in one go are three taps");
    press5(A); await settled(A); A.close(); const A2 = await open(code, "p1", "devA11"); press5(A2); await settled(A2);
    ok(await nas(code) === "[]", "11: the same phone on a new connection may undo its own press straight away");
    A2.close(); }
  // another golfer undoes a press they have had time to see
  { const { code } = await casual(); const A = await open(code, "p1", "devA11"), B = await open(code, "p2", "devB11");
    press5(A); await settled(A); press5(B); await settled(B); const early = await nas(code);
    await sleep(5200); press5(B); await settled(B);
    ok(early === "[5]" && await nas(code) === "[]", `11: another old phone cannot undo it within five seconds of it being made, and can afterwards (${early} then ${await nas(code)})`);
    A.close(); B.close(); }
  // a refused old press (one press per match) used to leave that phone showing a press the round does not hold
  { const { code } = await casual(); const A = await open(code, "p1", "devA11"), B = await open(code, "p2", "devB11");
    press5(A); await settled(A); await settled(B); const f = B.inbox.length;
    B.send({ type: "press", game: "nassau", hole: 7 }); await settled(B);
    ok(await nas(code) === "[5]" && JSON.stringify(lastState(B, f)?.state?.presses?.nassau) === "[5]", "11: an old phone's second press in the nine is refused, and that phone is sent the state that stands");
    const f3 = B.inbox.length; B.send({ type: "wolfPick", hole: 3, partner: "nobody" }); await settled(B);
    ok((await round(code)).wolf?.["3"] == null && lastState(B, f3)?.state?.wolf?.["3"] == null && !!lastState(B, f3), "11: the same for a wolf partner who is not in the round");
    A.close(); B.close(); }
}

await mf.dispose();
console.log(`Side-game pick operations: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
