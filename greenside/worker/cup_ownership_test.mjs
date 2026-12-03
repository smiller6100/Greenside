// Tests for the Ryder Cup identity + match-participant ownership, mirroring CupEvent's hardened
// logic: TOFU token binding (NO re-issue to anyone, account ids included), fail-closed admin,
// actor resolution from the private token (never a public roster id), "only a participant or the
// commissioner may score", ownership-gated profile edits, and credential revocation on removal.
// Run: node worker/cup_ownership_test.mjs
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("FAIL:", m)); };

function env(adminToken) { return { adminToken, tokens: {} }; }
function fakeWs() { return { sent: [], send(s) { this.sent.push(JSON.parse(s)); } }; }
// issueToken: trust-on-first-use; never re-issues an existing token to anyone.
function issueToken(e, ws, id) {
  if (e.tokens[id]) return false;
  e.tokens[id] = "tok_" + id + "_" + Math.random().toString(36).slice(2, 6);
  ws.send(JSON.stringify({ type: "youare", id, token: e.tokens[id] }));
  return true;
}
function resolve(e, data) {
  const isAdmin = !!e.adminToken && data.token === e.adminToken; // fail closed
  let actorId = "";
  if (data.ptoken) { for (const pid in e.tokens) { if (e.tokens[pid] === data.ptoken) { actorId = pid; break; } } }
  return { isAdmin, actorId };
}
const canScore = (isAdmin, actorId, mt) => isAdmin || (!!actorId && (mt.sideA.includes(actorId) || mt.sideB.includes(actorId)));
// join: new id registers; an existing player's name/hcp changes only for the verified owner/admin.
function doJoin(isAdmin, actorId, roster, id, name, hcp) {
  const ex = roster.find((r) => r.id === id);
  if (ex) { if (actorId === id || isAdmin) { ex.name = name; if (Number.isFinite(hcp)) ex.hcp = Math.round(hcp); } }
  else roster.push({ id, name, hcp: Number.isFinite(hcp) ? Math.round(hcp) : 0, team: null });
}
function rosterRemove(e, roster, id) { const r = roster.filter((x) => x.id !== id); if (e.tokens[id]) delete e.tokens[id]; return r; }

const match = { id: "m1", sideA: ["p1"], sideB: ["p2"], format: "singles" }; // Sam(p1) vs Macik(p2); p3 not in this match

// --- TOFU binding: first bind delivers; nobody re-issues an existing token (device OR account id) ---
{
  const e = env("ADMIN");
  const ws1 = fakeWs();
  ok(issueToken(e, ws1, "p1") === true && ws1.sent[0]?.type === "youare", "first bind delivers a token");
  const tok = e.tokens["p1"]; const ws2 = fakeWs();
  ok(issueToken(e, ws2, "p1") === false && ws2.sent.length === 0, "device-id reclaim denied after first bind");
  // Account ids are TOFU too now — no special re-issue.
  const a1 = fakeWs(); issueToken(e, a1, "acct_7"); const a2 = fakeWs();
  ok(issueToken(e, a2, "acct_7") === false && a2.sent.length === 0, "account-id reclaim denied (no unrestricted re-issue)");
  ok(e.tokens["p1"] === tok, "existing token never rotated by a reclaim");
}

// --- ownership enforcement ---
{
  const e = env("ADMIN");
  issueToken(e, fakeWs(), "p1"); issueToken(e, fakeWs(), "p2"); issueToken(e, fakeWs(), "p3");
  let r = resolve(e, { ptoken: e.tokens["p1"] });
  ok(canScore(r.isAdmin, r.actorId, match), "participant (Sam) can score his match");
  r = resolve(e, { ptoken: e.tokens["p2"] });
  ok(canScore(r.isAdmin, r.actorId, match), "opponent (Macik) can also enter in the same match");
  r = resolve(e, { ptoken: e.tokens["p3"] });
  ok(canScore(r.isAdmin, r.actorId, match) === false, "a Cup member NOT in the match cannot score it");
  r = resolve(e, { token: "ADMIN" });
  ok(canScore(r.isAdmin, r.actorId, match), "commissioner can correct any match");
  r = resolve(e, { ptoken: "p1" });
  ok(r.actorId === "" && canScore(r.isAdmin, r.actorId, match) === false, "a public roster id presented as a token grants nothing");
  r = resolve(e, {});
  ok(canScore(r.isAdmin, r.actorId, match) === false, "no credential -> cannot score");
}

// --- fail-closed admin: a Cup with no admin token must not make everyone a commissioner ---
{
  const e = env(""); // no admin token
  const r = resolve(e, { token: "anything" });
  ok(r.isAdmin === false, "missing admin token => not admin (fail closed)");
}

// --- ownership-gated profile edits ---
{
  const e = env("ADMIN");
  const roster = [{ id: "p1", name: "Sam", hcp: 8, team: "A" }];
  issueToken(e, fakeWs(), "p1");
  // A spoofer (no/other token) cannot change Sam's handicap.
  let r = resolve(e, {});
  doJoin(r.isAdmin, r.actorId, roster, "p1", "NotSam", 30);
  ok(roster[0].name === "Sam" && roster[0].hcp === 8, "unauthorized join cannot change an existing player's name/hcp");
  // Sam himself can.
  r = resolve(e, { ptoken: e.tokens["p1"] });
  doJoin(r.isAdmin, r.actorId, roster, "p1", "Sam M", 9);
  ok(roster[0].name === "Sam M" && roster[0].hcp === 9, "the verified owner can edit their own name/hcp");
  // A brand-new player still registers freely.
  doJoin(false, "", roster, "p9", "Newbie", 12);
  ok(roster.find((x) => x.id === "p9")?.name === "Newbie", "a new player registers freely");
}

// --- removal revokes the credential (recovery path) ---
{
  const e = env("ADMIN");
  let roster = [{ id: "p1", name: "Sam", hcp: 8, team: "A" }];
  issueToken(e, fakeWs(), "p1");
  roster = rosterRemove(e, roster, "p1");
  ok(!e.tokens["p1"], "removing a player revokes their token");
  const ws = fakeWs();
  ok(issueToken(e, ws, "p1") === true, "the freed seat can be re-bound cleanly on rejoin");
}

// --- stat-entry permissions (D3a) ---
function canStat(state, isAdmin, actorId, mt, playerId) {
  if (!state.statsOn) return false;
  if (mt.format !== "singles" && mt.format !== "fourball") return false;
  if (!(mt.sideA.includes(playerId) || mt.sideB.includes(playerId))) return false;
  const group = state.statEntryMode === "group";
  return isAdmin || (group ? (!!actorId && (mt.sideA.includes(actorId) || mt.sideB.includes(actorId))) : actorId === playerId);
}
{
  const sing = { id: "m1", sideA: ["p1"], sideB: ["p2"], format: "singles" };
  const fours = { id: "m2", sideA: ["p1", "x"], sideB: ["p2", "y"], format: "foursomes" };
  ok(canStat({ statsOn: false, statEntryMode: "personal" }, false, "p1", sing, "p1") === false, "stats off -> no stat writes");
  ok(canStat({ statsOn: true, statEntryMode: "personal" }, false, "p1", sing, "p1") === true, "personal: a player logs their own stat");
  ok(canStat({ statsOn: true, statEntryMode: "personal" }, false, "p2", sing, "p1") === false, "personal: can't log another player's stat");
  ok(canStat({ statsOn: true, statEntryMode: "group" }, false, "p2", sing, "p1") === true, "group: a match participant can log a teammate/opponent's stat");
  ok(canStat({ statsOn: true, statEntryMode: "group" }, false, "p3", sing, "p1") === false, "group: a non-participant still cannot");
  ok(canStat({ statsOn: true, statEntryMode: "group" }, false, "p1", fours, "p1") === false, "team-ball format excluded from individual stats");
  ok(canStat({ statsOn: true, statEntryMode: "personal" }, true, "", sing, "p1") === true, "commissioner can record/correct a stat");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
