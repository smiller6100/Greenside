// Tests for the Ryder Cup identity + match-participant ownership (D2), mirroring CupEvent's logic:
// token binding on join/claim (device TOFU vs account re-issue), actor resolution from the private
// token (never a public roster id), and "only a participant or the commissioner may score".
// Run: node worker/cup_ownership_test.mjs
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

function env(adminToken) { return { adminToken, tokens: {} }; }
function fakeWs() { return { sent: [], send(s) { this.sent.push(JSON.parse(s)); } }; }
// Mirror of issueToken(id, force)
function issueToken(e, ws, id, force) {
  const firstBind = !e.tokens[id];
  if (firstBind) e.tokens[id] = "tok_" + id + "_" + Math.random().toString(36).slice(2, 6);
  if (firstBind || force) { try { ws.send(JSON.stringify({ type: "youare", id, token: e.tokens[id] })); } catch {} return true; }
  return false;
}
// Mirror of the handler's identity resolution + ownership check
function resolve(e, data) {
  const isAdmin = !e.adminToken || data.token === e.adminToken;
  let actorId = "";
  if (data.ptoken) { for (const pid in e.tokens) { if (e.tokens[pid] === data.ptoken) { actorId = pid; break; } } }
  return { isAdmin, actorId };
}
const canScore = (isAdmin, actorId, mt) => isAdmin || (!!actorId && (mt.sideA.includes(actorId) || mt.sideB.includes(actorId)));

const match = { id: "m1", sideA: ["p1"], sideB: ["p2"], format: "singles" }; // Sam(p1) vs Macik(p2); p3 is in the Cup but not this match

// --- token binding ---
{
  const e = env("ADMIN");
  const ws1 = fakeWs();
  ok(issueToken(e, ws1, "p1", false) === true && ws1.sent[0]?.type === "youare", "first join binds + delivers a token");
  const tok = e.tokens["p1"];
  // Same device-random id, second bind (lost token, re-claim) -> denied, no re-issue.
  const ws2 = fakeWs();
  ok(issueToken(e, ws2, "p1", false) === false && ws2.sent.length === 0, "device-id reclaim denied after first bind (TOFU)");
  ok(e.tokens["p1"] === tok, "token unchanged by denied reclaim");
  // Account id re-issues across devices.
  const wsA = fakeWs(); issueToken(e, wsA, "acct_7", false);
  const wsB = fakeWs();
  ok(issueToken(e, wsB, "acct_7", true) === true && wsB.sent[0]?.token === e.tokens["acct_7"], "account id re-issues to another device");
}

// --- ownership enforcement ---
{
  const e = env("ADMIN");
  issueToken(e, fakeWs(), "p1", false); // Sam
  issueToken(e, fakeWs(), "p2", false); // Macik
  issueToken(e, fakeWs(), "p3", false); // other Cup member
  const tokP1 = e.tokens["p1"], tokP2 = e.tokens["p2"], tokP3 = e.tokens["p3"];

  let r = resolve(e, { ptoken: tokP1 });
  ok(r.actorId === "p1" && canScore(r.isAdmin, r.actorId, match), "participant (Sam) can score his match");
  r = resolve(e, { ptoken: tokP2 });
  ok(r.actorId === "p2" && canScore(r.isAdmin, r.actorId, match), "the opponent (Macik) can also enter in the same match");
  r = resolve(e, { ptoken: tokP3 });
  ok(r.actorId === "p3" && canScore(r.isAdmin, r.actorId, match) === false, "a Cup member NOT in the match cannot score it");
  r = resolve(e, { token: "ADMIN" });
  ok(r.isAdmin && canScore(r.isAdmin, r.actorId, match), "commissioner (admin token) can correct any match");
  r = resolve(e, {});
  ok(!r.isAdmin && r.actorId === "" && canScore(r.isAdmin, r.actorId, match) === false, "no credential -> cannot score");
  // Knowing the public roster id is not enough — it is not the secret token.
  r = resolve(e, { ptoken: "p1" });
  ok(r.actorId === "" && canScore(r.isAdmin, r.actorId, match) === false, "a public roster id presented as a token grants nothing");
}

// --- secret stays out of public state (conceptual): tokens live in their own map, never on roster ---
{
  const e = env("ADMIN");
  issueToken(e, fakeWs(), "p1", false);
  const roster = [{ id: "p1", name: "Sam", team: "A" }];
  ok(!JSON.stringify(roster).includes(e.tokens["p1"]), "player token is not present in broadcast roster state");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
