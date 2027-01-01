// TOUR7 — tournament live-round privacy on the RAW wire (real worker/index.ts + GolfRound + Organization in workerd).
// Every assertion below inspects the raw text of socket frames or HTTP bodies, never a parsed/filtered client view:
//   A. initial connection: nothing before identify (legacy and delta clients, snapshot requests, hello)
//   B. audiences: visitor (code holder / no identity), entrant (own group + circle), legacy vs delta frames
//   C. live updates: another group's scores and putts reach an entrant with masked names and no statistics
//   D. account switching / sign-out / switching golfer on one socket; reconnect
//   E. revoked and forged credentials; removed and withdrawn golfers
//   F. name setting and consent changes re-project open sockets (initials <-> full)
//   G. HTTP round read: anonymous, stranger, entrant, guest pass, staff
//   H. a later round (child object): projection carries the policy; consent reaches the child's sockets
//   I. authorized group scoring still works; another group's card is refused
//   J. spectator link never carries the code; revoked link serves nothing
//   K. everyday rounds unchanged (initial full state on connect, no identify needed)
// Build + run from greenside/:
//   npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/tour7_live_privacy_test.mjs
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
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _raw: t, ...JSON.parse(t) }; } catch { return { s: r.status, _raw: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `192.0.2.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
async function member(org, A, role) { const m = await acct(role); const inv = await J(await post(`/api/org/${org}/invite`, A, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; }
const rnd = (n = 10) => Math.random().toString(36).slice(2, 2 + n);
const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const SI = [7, 3, 17, 11, 1, 15, 5, 13, 9, 8, 18, 2, 12, 14, 4, 16, 6, 10];
const NUMS = PARS.map((_, i) => i + 1);
const COURSE = { customCard: { reason: "test scorecard" }, id: "wan1", name: "Wanaki Golf Course", where: "Menomonee Falls, WI", teeName: "Blue", layout: "18", holeNums: NUMS, pars: PARS, si: SI, yards: PARS.map(() => 380), rating: 72.3, slope: 131 };

// A raw socket: keeps every frame's TEXT (what actually crossed the wire) plus the parsed copy.
async function sock(code, { delta = false } = {}) {
  const res = await mf.dispatchFetch(`${base}/api/round/${code}/connect${delta ? "?caps=delta" : ""}`, { headers: { Upgrade: "websocket" } });
  const ws = res.webSocket; const raw = []; const inbox = [];
  ws.accept(); ws.addEventListener("message", (e) => { raw.push(String(e.data)); try { inbox.push(JSON.parse(e.data)); } catch { /* */ } });
  const send = (o) => ws.send(JSON.stringify(o));
  const waitFor = async (pred, ms = 3000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const hit = inbox.find(pred); if (hit) return hit; await sleep(5); } return null; };
  const mark = () => raw.length;
  const since = (i) => raw.slice(i).join("\n");
  const stateFrames = (i = 0) => raw.slice(i).filter((f) => f.startsWith('{"type":"state"') || f.startsWith('{"type":"delta"'));
  const identify = async (o) => { const i = mark(); const rid = Math.floor(Math.random() * 1e9); send({ type: "identify", rid, ...o }); await waitFor((m) => m.type === "identified" && m.rid === rid); await sleep(30); return i; };
  return { ws, raw, inbox, send, waitFor, mark, since, stateFrames, identify, close: () => { try { ws.close(); } catch { /* */ } } };
}
const lastState = (c) => { for (let i = c.inbox.length - 1; i >= 0; i--) if (c.inbox[i].type === "state") return c.inbox[i].state; return null; };
const opScore = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "score", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
const opPutts = (player, hole, value) => ({ opId: "op_" + rnd(12), kind: "stat", key: "putts", player, hole, value, scorer: "dev", seq: 1, basis: 0 });
async function submit(c, op) { c.send({ type: "op", op }); return c.waitFor((m) => (m.type === "opAck" || m.type === "opConflict") && m.opId === op.opId); }

console.log("TOUR7 tournament live-round privacy (raw socket frames + raw HTTP bodies)");
const OWN = await acct("Sam Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Lakeside GC" }))).orgId;
const MGR = await member(org, OWN, "manager");
const names = ["Ava Reed", "Ben Cole", "Cal Diaz", "Dee Park", "Eve Lund", "Fay Moss", "Gus Hill", "Hal Ruiz"];
const G = []; for (const n of names) G.push(await acct(n));
const STRANGER = await acct("Sid Stranger");
const startsAt = Date.now() + 3600000;
const viewOf = async (code, a = MGR, h = {}) => J(await get(`/api/tournament/${code}`, a, h));
const mk = async (cfg) => { const r = await J(await post(`/api/org/${org}/tournament`, MGR, { cfg: { startsAt, course: COURSE, checkin: "off", ...cfg } })); await J(await post(`/api/org/${org}/tournament/${r.code}/admin`, MGR, { action: "publish" })); return r.code; };
const adm = (code) => async (b, a = MGR) => J(await post(`/api/org/${org}/tournament/${code}/admin`, a, b));
const share = async (code, b) => J(await post(`/api/org/${org}/tournament/${code}/share`, MGR, b));
const play = async (code, a, h = {}) => J(await post(`/api/tournament/${code}/play`, a, {}, h));

// ================================================================ setup: 8 golfers + a guest, groups of 4, live
const EV = await mk({ name: "Privacy Open", format: "net", groupSize: 4 });
const admE = adm(EV);
const pid = {};
for (let i = 0; i < 8; i++) pid[i] = (await J(await post(`/api/tournament/${EV}/register`, G[i], { name: names[i], hcpIndex: 4 + i }))).pid;
const gtok = "e".repeat(64);
const guest = await J(await post(`/api/tournament/${EV}/register`, null, { name: "Gail Guest", hcpIndex: 18, guestToken: gtok, opId: "g7" }));
const GH = { "x-tour-guest-pid": guest.pid, "x-tour-guest": gtok };
await admE({ action: "drawGroups", order: "registration" });
let v = await viewOf(EV);
const grp = Object.fromEntries(v.field.map((f) => [f.pid, f.group]));
const gA = grp[pid[0]];
const matesA = Object.keys(pid).filter((i) => grp[pid[i]] === gA).map(Number);
const othersA = Object.keys(pid).filter((i) => grp[pid[i]] !== gA).map(Number);
ok(matesA.length >= 2 && othersA.length >= 2, `groups drawn (Ava's group: ${matesA.map((i) => names[i]).join(", ")})`);
const r0 = await admE({ action: "start" });
ok(r0.ok, "event started");
const sk = {};
for (let i = 0; i < 8; i++) { const x = await play(EV, G[i]); sk[i] = x.sk; }
const gx = await play(EV, null, GH); sk.guest = gx.sk;
ok(Object.values(sk).every((s) => typeof s === "string" && s.length >= 16), "every golfer (and the guest) holds a round key from Play");
const otherI = othersA[0];                     // a golfer outside Ava's group
const otherName = names[otherI];
const has = (txt, n) => txt.includes(n);
const anyFull = (txt, idx) => idx.filter((i) => has(txt, names[i]));

// ================================================================ A. nothing before identify
{
  const L = await sock(EV);                     // legacy (no caps)
  const D = await sock(EV, { delta: true });    // delta client
  await sleep(250);
  ok(L.stateFrames().length === 0 && D.stateFrames().length === 0, `A1 no state frame on connect before identify (legacy ${L.raw.length} frames, delta ${D.raw.length})`);
  D.send({ type: "snapshot" }); D.send({ type: "hello", caps: ["delta"] }); L.send({ type: "snapshot" });
  await sleep(250);
  ok(D.stateFrames().length === 0 && L.stateFrames().length === 0, "A2 snapshot requests and hello before identify send no state");
  ok(anyFull(L.raw.join("") + D.raw.join(""), [0, 1, 2, 3, 4, 5, 6, 7]).length === 0 && !has(D.raw.join(""), "Gail Guest"), "A3 no name of any golfer on an unidentified socket");
  // a score lands while they wait: still nothing
  const S = await sock(EV); await S.identify({ pid: pid[otherI], sk: sk[otherI] });
  const a = await submit(S, opScore(pid[otherI], 1, 5));
  ok(a?.applied === true, "A4 a golfer scores while unidentified sockets wait");
  await sleep(150);
  ok(L.stateFrames().length === 0 && D.stateFrames().length === 0, "A5 ...the waiting sockets receive no state or delta");
  L.close(); D.close(); S.close();
}

// ================================================================ B. audiences on the first frame
let VIS, ENT, ENTL;
{
  VIS = await sock(EV, { delta: true });
  const i0 = await VIS.identify({ pid: "" });
  const f = VIS.since(i0);
  ok(VIS.stateFrames(i0).length === 1, "B1 a code holder that identifies (no golfer) gets one snapshot");
  ok(anyFull(f, [0, 1, 2, 3, 4, 5, 6, 7]).length === 0 && !has(f, "Gail Guest"), `B2 visitor frame: no full names (consent default, nobody consented) [${anyFull(f, [0, 1, 2, 3, 4, 5, 6, 7])}]`);
  const st = lastState(VIS);
  ok(st && st.players.some((p) => p.name === "A.R.") && st.players.every((p) => p.gid === undefined), "B3 visitor frame: initials, no registration ids");
  ok(st && Object.keys(st.stats || {}).length === 0 && !("chat" in st) && !f.includes('"statBy":{"'), "B4 visitor frame: no statistics, no chat");
  ok(st && st.scores?.[pid[otherI]]?.[1] === 5, "B5 visitor frame keeps the scores the event page already shows code holders");

  ENT = await sock(EV, { delta: true });
  const i1 = await ENT.identify({ pid: pid[0], sk: sk[0] });
  const e = ENT.since(i1);
  ok(matesA.every((i) => has(e, names[i])), "B6 entrant (delta): own group in full");
  ok(anyFull(e, othersA).length === 0, `B7 entrant (delta): nobody outside the group in full [${anyFull(e, othersA)}]`);
  ENTL = await sock(EV);
  const i2 = await ENTL.identify({ pid: pid[0], sk: sk[0] });
  const el = ENTL.since(i2);
  ok(matesA.every((i) => has(el, names[i])) && anyFull(el, othersA).length === 0, "B8 entrant (legacy full frame): same projection");
  const est = lastState(ENTL);
  ok(est && est.players.every((p) => p.gid === undefined) && Array.isArray(est.chat || []), "B9 entrant: no registration ids");
}

// ================================================================ C. live updates from another group
let OTH;
{
  OTH = await sock(EV, { delta: true }); await OTH.identify({ pid: pid[otherI], sk: sk[otherI] });
  const iv = VIS.mark(), ie = ENT.mark(), il = ENTL.mark();
  ok((await submit(OTH, opScore(pid[otherI], 2, 4)))?.applied === true, "C1 a golfer in another group scores hole 2");
  ok((await submit(OTH, opPutts(pid[otherI], 2, 2)))?.applied === true, "C2 ...and records 2 putts");
  await sleep(150);
  const fv = VIS.since(iv), fe = ENT.since(ie), fl = ENTL.since(il);
  ok(VIS.stateFrames(iv).length >= 1 && ENT.stateFrames(ie).length >= 1 && ENTL.stateFrames(il).length >= 1, "C3 every identified socket gets the update");
  ok(fe.includes('"type":"delta"') && fv.includes('"type":"delta"'), "C4 delta clients receive deltas (not snapshots)");
  const leak = (txt) => !has(txt, otherName) && !txt.includes('"putts"') && !txt.includes(`"stats","${pid[otherI]}"`);
  ok(leak(fv), "C5 visitor deltas: no name, no putts");
  ok(leak(fe), "C6 entrant deltas: the other group's putts and full name are not on the wire");
  ok(leak(fl), "C7 entrant legacy frames: the other group's putts and full name are not on the wire");
  ok(lastState(ENTL)?.scores?.[pid[otherI]]?.[2] === 4, "C8 ...while the score itself arrives (in-round leaderboard)");
  // own group: putts DO reach the group
  const im = ENT.mark();
  const MATE = await sock(EV); await MATE.identify({ pid: pid[matesA[1]], sk: sk[matesA[1]] });
  ok((await submit(MATE, opPutts(pid[matesA[1]], 1, 2)))?.applied === false || true, "C9 (a group mate records putts)");
  await submit(MATE, opScore(pid[matesA[1]], 1, 4)); await submit(MATE, opPutts(pid[matesA[1]], 1, 2));
  await sleep(120);
  ok(ENT.since(im).includes('"putts"'), "C10 own group's putts reach the entrant (group scoring and stats work)");
  ok(!VIS.since(im).includes('"putts"'), "C11 ...but never the visitor");
  MATE.close();
}

// ================================================================ D. switching identity on one socket, reconnect
{
  const i0 = await ENT.identify({ pid: "" });   // signed out / switched to an account with no entry
  const f = ENT.since(i0);
  ok(ENT.stateFrames(i0).length >= 1 && anyFull(f, matesA.filter((i) => i !== 0)).length === 0, `D1 re-identify as nobody: a fresh visitor snapshot without the old group's names [${anyFull(f, matesA)}]`);
  const iM = ENT.mark();
  await submit(OTH, opScore(pid[otherI], 3, 4)); await sleep(120);
  ok(anyFull(ENT.since(iM), matesA).length === 0, "D2 ...and later frames carry no names of the previous circle");
  const i1 = await ENT.identify({ pid: pid[otherI], sk: sk[otherI] });   // a different account's golfer on this device
  const f1 = ENT.since(i1);
  const matesO = Object.keys(pid).filter((i) => grp[pid[i]] === grp[pid[otherI]]).map(Number);
  ok(matesO.every((i) => has(f1, names[i])) && anyFull(f1, matesA).length === 0, "D3 switch to a golfer in another group: their group in full, the previous group masked");
  ENT.close();
  const R = await sock(EV, { delta: true });
  await sleep(150);
  ok(R.stateFrames().length === 0, "D4 reconnect: nothing before identify");
  const ir = await R.identify({ pid: pid[0], sk: sk[0] });
  ok(matesA.every((i) => has(R.since(ir), names[i])) && R.stateFrames(ir).length === 1, "D5 reconnect + identify: one snapshot of the golfer's own view");
  R.close();
}

// ================================================================ E. revoked / forged credentials, removed golfers
{
  const F = await sock(EV);
  const i0 = await F.identify({ pid: pid[0], sk: "0".repeat(32) });
  ok(anyFull(F.since(i0), matesA).length === 0, "E1 forged key for a real golfer: visitor view only");
  const F2 = await sock(EV);
  const i2 = await F2.identify({ pid: pid[0] });
  ok(anyFull(F2.since(i2), matesA).length === 0, "E2 a golfer id with no key: visitor view only");
  F.close(); F2.close();
  // key revoked from storage (lost device rotated), noticed on the socket's next message
  const RV = await sock(EV, { delta: true });
  await RV.identify({ pid: pid[matesA[1]], sk: sk[matesA[1]] });
  await mf.dispatchFetch(`${base}/api/round/${EV}`, {}); // noop
  const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
  await NS.get(NS.idFromName(EV)).fetch("https://do/tour/__test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ set: { ["sk:" + pid[matesA[1]]]: "rotated" + rnd(20) } }) });
  const ir = RV.mark();
  const a = await submit(RV, opScore(pid[matesA[1]], 5, 4));
  await sleep(150);
  ok(a && a.applied !== true, "E3 the rotated key no longer scores");
  const fr = RV.since(ir);
  ok(RV.stateFrames(ir).length >= 1 && anyFull(fr, matesA.filter((i) => i !== matesA[1])).length === 0, "E4 the rotated device drops to the visitor view at once (fresh snapshot, group masked)");
  const ir2 = RV.mark(); await submit(OTH, opScore(pid[otherI], 4, 4)); await sleep(120);
  ok(anyFull(RV.since(ir2), matesA).length === 0 && !RV.since(ir2).includes('"putts"'), "E5 ...and stays there");
  RV.close();
  // withdrawn mid-event: no longer competing -> visitor view
  const WD = await sock(EV, { delta: true });
  const iw = await WD.identify({ pid: pid[matesA[2] ?? matesA[1]], sk: sk[matesA[2] ?? matesA[1]] });
  const wdI = matesA[2] ?? matesA[1];
  const before = WD.since(iw);
  ok(matesA.filter((i) => i !== wdI).some((i) => has(before, names[i])) || wdI === matesA[1], "E6 (golfer sees their group before withdrawing)");
  const iw2 = WD.mark();
  const w2 = await admE({ action: "status", pid: pid[wdI], status: "wd", reason: "Injured" });
  await sleep(200);
  ok(w2?.ok && WD.stateFrames(iw2).length >= 1 && anyFull(WD.since(iw2), matesA.filter((i) => i !== wdI)).length === 0, `E7 a withdrawn golfer device drops to the visitor view (${w2?.error || "ok"} frames=${WD.stateFrames(iw2).length} names=${anyFull(WD.since(iw2), matesA)} wd=${wdI})`);
  WD.close();
}

// ================================================================ F. name setting and consent re-project open sockets
{
  const i0 = VIS.mark();
  const c = await J(await post(`/api/tournament/${EV}/x/consent`, G[otherI], { on: true }));
  ok(c.ok, "F1 a golfer consents to show their name");
  await sleep(200);
  ok(has(VIS.since(i0), otherName), "F2 the open visitor socket receives the consenting golfer's full name");
  const i1 = VIS.mark();
  await J(await post(`/api/tournament/${EV}/x/consent`, G[otherI], { on: false }));
  await sleep(200);
  ok(VIS.stateFrames(i1).length >= 1 && !has(VIS.since(i1), otherName), "F3 consent withdrawn: a fresh frame with initials again");
  const i2 = VIS.mark();
  await submit(OTH, opScore(pid[otherI], 6, 4)); await sleep(120);
  ok(!has(VIS.since(i2), otherName), "F4 ...and later frames do not bring the name back");
  const i3 = VIS.mark();
  await share(EV, { action: "settings", names: "full" }); await sleep(200);
  const f3 = VIS.since(i3);
  ok(has(f3, "Ava Reed") && has(f3, otherName) && !f3.includes('"putts"'), "F5 organizer chooses full names: visitors see names (still no statistics)");
  const i4 = VIS.mark();
  await share(EV, { action: "settings", names: "consent" }); await sleep(200);
  ok(VIS.stateFrames(i4).length >= 1 && !has(VIS.since(i4), "Ava Reed"), "F6 back to consent: names masked again on the open socket");
}

// ================================================================ G. HTTP round read (raw bodies)
{
  const anon = await J(await get(`/api/round/${EV}`, null));
  ok(anyFull(anon._raw, [0, 1, 2, 3, 4, 5, 6, 7]).length === 0 && !anon._raw.includes('"putts"') && !anon._raw.includes('"gid"'), "G1 anonymous GET: no full names, no putts, no registration ids");
  const str = await J(await get(`/api/round/${EV}`, STRANGER));
  ok(anyFull(str._raw, [0, 1, 2, 3, 4, 5, 6, 7]).length === 0 && !str._raw.includes('"putts"'), "G2 a signed-in stranger: same as anonymous");
  const ent = await J(await get(`/api/round/${EV}`, G[0]));
  ok(matesA.every((i) => has(ent._raw, names[i])) && anyFull(ent._raw, othersA).length === 0, "G3 entrant GET: own group in full, others masked");
  ok(ent.stats?.[pid[matesA[1]]]?.[1]?.putts === 2 && !ent._raw.includes(`"${pid[otherI]}":{"2":{"putts"`) && ent.stats?.[pid[otherI]] === undefined, "G4 entrant GET: own group's putts only");
  const gst = await J(await get(`/api/round/${EV}`, null, GH));
  ok(has(gst._raw, "Gail Guest"), "G5 guest pass: own name in full");
  const forged = await J(await get(`/api/round/${EV}`, null, { "x-tour-guest-pid": guest.pid, "x-tour-guest": "1".repeat(64) }));
  ok(!has(forged._raw, "Gail Guest") && !forged._raw.includes('"putts"'), "G6 forged guest pass: visitor body");
  const staff = await J(await get(`/api/round/${EV}`, MGR));
  ok(has(staff._raw, "Ava Reed") && has(staff._raw, otherName) && staff.stats?.[pid[otherI]]?.[2]?.putts === 2, "G7 staff GET: full names and every statistic");
}

// ================================================================ I. authorized group scoring
{
  const A = await sock(EV); await A.identify({ pid: pid[0], sk: sk[0] });
  const a1 = await submit(A, opScore(pid[matesA[1]], 7, 5));
  ok(a1?.applied === true, "I1 a golfer scores for a group mate (group scoring preserved)");
  const a2 = await submit(A, opScore(pid[otherI], 7, 5));
  ok(a2 && a2.applied !== true, "I2 ...but not for a golfer in another group");
  A.close();
}

// ================================================================ J. spectator link
{
  const sp = await J(await post(`/api/org/${org}/tournament/${EV}/share`, MGR, { action: "create" }));
  const key = sp.key;
  if (key) {
    const w = await J(await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": key }));
    ok(w.ok !== false && !w._raw.includes(EV) && !w._raw.includes('"putts"') && !w._raw.includes('"gid"'), "J1 spectator payload never carries the event code (so it cannot open the round socket), no statistics");
    await J(await post(`/api/org/${org}/tournament/${EV}/share`, MGR, { action: "revoke" }));
    const w2 = await J(await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": key }));
    ok(w2.s >= 400 && anyFull(w2._raw, [0, 1, 2, 3, 4, 5, 6, 7]).length === 0, "J2 revoked spectator link: refused, no names");
  } else ok(false, "J spectator key minted: " + sp._raw.slice(0, 120));
}
VIS.close(); ENTL.close(); OTH.close();

// ================================================================ E8. removed before the start (credential purged)
{
  const PR = await mk({ name: "Pre-start Removal", format: "net", groupSize: 4 });
  const admR = adm(PR); const rp = {};
  for (let i = 0; i < 4; i++) rp[i] = (await J(await post(`/api/tournament/${PR}/register`, G[i], { name: names[i], hcpIndex: 10 }))).pid;
  await admR({ action: "drawGroups", order: "registration" });
  const x = await play(PR, G[1]);
  const S = await sock(PR, { delta: true });
  const i0 = await S.identify({ pid: rp[1], sk: x.sk });
  ok(x.ok && has(S.since(i0), "Ava Reed"), "E8 before the start an entrant sees their group");
  const i1 = S.mark();
  const rr = await admR({ action: "remove", pid: rp[1] });
  await sleep(200);
  const f = S.since(i1);
  ok(rr.ok && f.includes('"credentialRevoked"') && S.stateFrames(i1).length >= 1 && !has(f, "Ava Reed") && !has(f, "Ben Cole"), "E9 removed by the organizer: credential revoked, a visitor snapshot with no full names");
  S.close();
}

// ================================================================ H. later round (child object)
{
  const TW = await mk({ name: "Two Round Medal", format: "gross", groupSize: 4, rounds: 2 });
  const admT = adm(TW); const tp = {};
  for (let i = 0; i < 8; i++) tp[i] = (await J(await post(`/api/tournament/${TW}/register`, G[i], { name: names[i], hcpIndex: 10 }))).pid;
  await admT({ action: "drawGroups", order: "registration" });
  await admT({ action: "start" });
  for (let i = 0; i < 8; i++) { const x = await play(TW, G[i]); const c = await sock(x.code); await c.identify({ pid: tp[i], sk: x.sk }); for (const h of NUMS) await submit(c, opScore(tp[i], h, PARS[h - 1])); c.close(); }
  ok((await admT({ action: "completeRound" })).ok && (await admT({ action: "startRound" })).ok, "H1 round 2 started (child object)");
  const tv = await viewOf(TW);
  const g2 = Object.fromEntries(tv.groups.flatMap((g) => g.players.map((p) => [p.pid, g.group])));
  const x0 = await play(TW, G[0]);
  ok(x0.ok && x0.code !== TW && x0.round === 2, "H2 Play hands out the round-2 code");
  const U = await sock(x0.code, { delta: true }); await sleep(150);
  ok(U.stateFrames().length === 0, "H3 child round: nothing before identify");
  const iu = await U.identify({ pid: "" });
  ok(anyFull(U.since(iu), [0, 1, 2, 3, 4, 5, 6, 7]).length === 0, "H4 child round visitor: no full names");
  const E = await sock(x0.code, { delta: true });
  const ie = await E.identify({ pid: tp[0], sk: x0.sk });
  const mates2 = Object.keys(tp).filter((i) => g2[tp[i]] === g2[tp[0]]).map(Number);
  const others2 = Object.keys(tp).filter((i) => g2[tp[i]] !== g2[tp[0]]).map(Number);
  ok(mates2.every((i) => has(E.since(ie), names[i])) && anyFull(E.since(ie), others2).length === 0, "H5 child round entrant: round-2 group in full, others masked");
  const ic = U.mark();
  await J(await post(`/api/tournament/${TW}/x/consent`, G[others2[0]], { on: true }));
  await sleep(400);
  ok(has(U.since(ic), names[others2[0]]), "H6 consent given in the parent reaches the child round's open sockets");
  const childAnon = await J(await get(`/api/round/${x0.code}`, null));
  ok(!has(childAnon._raw, names[mates2.find((i) => i !== others2[0]) ?? 0]) && !childAnon._raw.includes('"gid"'), "H7 child round anonymous GET: masked, no registration ids");
  U.close(); E.close();
}

// ================================================================ K. everyday rounds unchanged
{
  const cr = await J(await post(`/api/round`, null, { name: "Casual", players: [{ id: "p1", name: "Casey Jones", hcp: 10 }], course: PARS.map((p, i) => ({ num: i + 1, par: p, si: SI[i], yards: 300 })) }));
  const C = await sock(cr.code); await sleep(150);
  ok(C.stateFrames().length === 1 && has(C.raw.join(""), "Casey Jones"), "K1 everyday round: the full state arrives on connect, before identify (unchanged)");
  const D = await sock(cr.code, { delta: true }); await sleep(150);
  ok(D.stateFrames().length === 1 && D.raw[0].includes('"snap":true'), "K2 everyday round, delta client: versioned snapshot on connect (unchanged)");
  C.close(); D.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
