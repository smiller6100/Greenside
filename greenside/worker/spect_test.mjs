// SPECT — spectator board sockets and cheaper legacy reads, on the real Worker + GolfRound object (miniflare).
//   A  event-page socket: ticket from the HTTP view, snapshot equals the HTTP view, versioned deltas, nothing when idle
//   B  privacy: a spectator socket never receives round frames; anonymous projection = anonymous HTTP view
//   C  gap / snapshot request; hibernation wake (in-memory state dropped) resumes the version chain without resending
//   D  spectator link: rotate and revoke disconnect at once; the old key is refused at connect
//   E  tickets: forged / wrong code refused; an expired ticket is told to re-authenticate
//   F  abuse: connect flood per IP, inbound message budget, socket cap per object, "ping" auto-response
//   G  legacy HTTP readers: ETag/304, anonymous + spectator-link public caches (no DO request on a hit), revocation
//      reaches a legacy poller within the cache TTL
// Build first: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//              npx esbuild src/lib/spectDelta.ts --bundle --format=esm --outfile=spectdelta_bundle.mjs
import mfpkg from "miniflare";
import { SpectTracker, applyJson, jsonEqual } from "../spectdelta_bundle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k-spect", TEST_MODE: "1", DO_METER: "1", SPECT_GAP_MS: "300", SPECT_MAX: "40" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const doCall = async (code, seg, body) => (await NS.get(NS.idFromName(code)).fetch("https://do/spect/" + seg, { method: "POST", body: JSON.stringify(body || {}) })).json();
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const meter = async () => (await (await mf.dispatchFetch(`${base}/__dometer`)).json()).total;
const rnd = () => Math.random().toString(36).slice(2, 12);

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const COURSE = { customCard: { reason: "test scorecard" }, id: "sp1", name: "Spect Links", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 72, slope: 128 };
const OWN = await acct("Owner Spect");
const org = (await J(await post("/api/org/create", OWN, { name: "Spect Club" }))).orgId;
const CODE = (await J(await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Spect Open", startsAt: Date.now() + 3600000, course: COURSE, format: "both", start: { type: "shotgun" }, groupSize: 4, checkin: "off" } }))).code;
const adm = async (b) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, OWN, b));
await adm({ action: "publish" });
const leads = [], pids = [];
for (let g = 0; g < 2; g++) {
  const a = await acct(`Lead ${g + 1}`); const rr = await J(await post(`/api/tournament/${CODE}/register`, a, { name: `Lead Golfer ${g + 1}`, hcpIndex: 10 + g })); leads.push(a); pids.push(rr.pid);
  for (let k = 0; k < 3; k++) { const d = await adm({ action: "addPlayer", name: `Player ${g + 1}-${k + 1}`, hcpIndex: 5 + k, opId: `sp-${g}-${k}` }); pids.push(d.pid); }
}
ok((await adm({ action: "drawGroups", order: "registration" })).groups === 2, "setup: 8 golfers in 2 groups");
ok((await adm({ action: "start" })).ok, "setup: started");

// ---- scoring socket (one group lead) ----
const pl = await J(await post(`/api/tournament/${CODE}/play`, leads[0], {}));
const scorer = (await mf.dispatchFetch(`${base}/api/round/${CODE}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; scorer.accept();
const scorerInbox = new Map(); let identified = false;
scorer.addEventListener("message", (e) => { try { const m = JSON.parse(e.data); if (m.type === "identified") identified = true; if (m.opId) scorerInbox.set(m.opId, m); } catch { /* */ } });
scorer.send(JSON.stringify({ type: "identify", pid: pl.pid, sk: pl.sk, rid: 1 }));
for (let i = 0; i < 200 && !identified; i++) await sleep(10);
ok(identified, "setup: scoring socket identified");
const revs = {};
async function score(pid, hole, value) {
  const op = { opId: "op_" + rnd(), kind: "score", player: pid, hole, value, scorer: "dev", seq: 1, basis: revs[`${pid}:${hole}`] || 0 };
  const t0 = Date.now(); scorer.send(JSON.stringify({ type: "op", op }));
  for (let i = 0; i < 500 && !scorerInbox.has(op.opId); i++) await sleep(5);
  const a = scorerInbox.get(op.opId); if (a?.rev) revs[`${pid}:${hole}`] = a.rev;
  return { ack: a, t0, tAck: Date.now() };
}

// ---- spectator client ----
function spect(path, protos, h = {}) {
  return (async () => {
    const res = await mf.dispatchFetch(`${base}${path}`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": protos.join(", "), "cf-connecting-ip": h.ip || fip() } });
    const c = { status: res.status, proto: res.headers.get("sec-websocket-protocol"), frames: [], raw: [], tr: new SpectTracker(), data: null, closed: null, ws: res.webSocket };
    if (!c.ws) { c.body = await res.text().catch(() => ""); return c; }
    c.ws.accept();
    c.ws.addEventListener("message", (e) => {
      const s = typeof e.data === "string" ? e.data : ""; c.raw.push(s);
      let m; try { m = JSON.parse(s); } catch { return; }
      c.frames.push(m);
      if (m.t === "bye") c.bye = m.why;
      const r = c.tr.onFrame(m); if (r.data) c.data = r.data; if (r.resync) c.ws.send(JSON.stringify({ t: "snap" }));
    });
    c.ws.addEventListener("close", (e) => { c.closed = c.closed || { code: e.code, reason: e.reason }; });
    c.wait = async (pred, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred(c)) return true; await sleep(10); } return false; };
    return c;
  })();
}
// The server closes right after "bye"; miniflare's client does not always surface the close event, so the
// server side is checked too: the socket must be gone from the object.
const kinds = async () => (await doCall(CODE, "__stats")).atts.map((a) => a.k + (a.s ? "s" : ""));
const strip = (v) => { const { s: _s, live: _l, ...rest } = v; return rest; };
const rowOf = (v, pid) => (v?.boards?.[0]?.rows || []).find((r) => r.pid === pid);

// ================================================================ A
console.log("A event-page socket");
const anonView = await J(await get(`/api/tournament/${CODE}`, null));
ok(anonView.ok && anonView.live && typeof anonView.live.t === "string" && anonView.live.exp > Date.now(), "A1 the HTTP view carries a live ticket");
const ownView = await J(await get(`/api/tournament/${CODE}`, OWN));
const leadView = await J(await get(`/api/tournament/${CODE}`, leads[1]));
ok(ownView.live && leadView.live && ownView.live.t !== anonView.live.t, "A2 each viewer class gets its own ticket");
const A = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + anonView.live.t]);
ok(A.status === 101 && A.proto === "gs2-spect.1", `A3 the socket upgrades and selects the subprotocol (${A.status}, ${A.proto})`);
await A.wait((c) => c.data);
ok(A.frames[0]?.t === "snap" && typeof A.frames[0].v === "number", "A4 first frame is a versioned snapshot");
ok(jsonEqual(A.data, strip(anonView)), "A5 the anonymous snapshot equals the anonymous HTTP view");
const S = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + ownView.live.t]);
await S.wait((c) => c.data);
const ownNow = await J(await get(`/api/tournament/${CODE}`, OWN));
ok(jsonEqual(S.data, strip(ownNow)), "A6 the staff snapshot equals the staff HTTP view (roles included)");
ok(Array.isArray(S.data?.roster) && !("roster" in (A.data || {})) && !("audit" in (A.data || {})), "A7 staff-only fields only on the staff socket");
const L = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + leadView.live.t]);
await L.wait((c) => c.data);
ok(L.data?.me?.pid === pids[4], "A8 an entrant's socket carries their own entry");
const nA = A.frames.length;
await sleep(900);
ok(A.frames.length === nA, "A9 an idle board sends nothing");
const v0 = A.tr.v;
const sc = await score(pids[0], 1, 4);
ok(sc.ack?.applied, "A10 score applied");
const seen = await A.wait((c) => (rowOf(c.data, pids[0])?.thru || 0) >= 1);
const fresh = Date.now() - sc.tAck;
ok(seen, `A11 the score reaches the spectator (${fresh} ms after the ack)`);
const dl = A.frames.filter((f) => f.t === "d");
ok(dl.length >= 1 && dl[0].f === v0 && dl[0].v === v0 + 1, "A12 a delta from the held version to the next");
ok(A.raw.filter((s) => s.startsWith("{\"t\":\"d\"")).every((s) => s.length < 20000), "A13 delta frames are small");
await sleep(600);
// the signed-out projection straight from the object, plus the fields the route adds (role, COURSE-COMP owner)
const anonDirect = await (await NS.get(NS.idFromName(CODE)).fetch("https://do/tour/view", { method: "POST", body: JSON.stringify({ accountId: "", staff: false }) })).json();
anonDirect.role = null; anonDirect.canManage = false; anonDirect.canBoard = false; anonDirect.orgId = org; anonDirect.owner = { kind: "facility", facilityId: org }; anonDirect.organizer = false;
ok(jsonEqual(A.data, anonDirect), "A14 after deltas the spectator's board equals the server's projection");
const leadNow = await J(await get(`/api/tournament/${CODE}`, leads[1]));
ok(await L.wait((c) => jsonEqual(c.data, strip(leadNow)), 1500), "A15 the entrant's board equals their HTTP view after the change");
// a burst of scores is coalesced: fewer frames than ops
const fBefore = A.frames.length;
for (let h = 2; h <= 6; h++) await score(pids[1], h, 4);
await A.wait((c) => (rowOf(c.data, pids[1])?.thru || 0) >= 5);
ok(A.frames.length - fBefore <= 5, `A16 five quick scores arrive in ≤5 frames (${A.frames.length - fBefore})`);
ok((rowOf(A.data, pids[1])?.thru || 0) === 5, "A17 coalesced frames still converge on every score");

// ================================================================ B
console.log("B privacy");
ok(A.frames.every((f) => !("type" in f)) && S.frames.every((f) => !("type" in f)), "B1 spectator sockets never receive round frames (state/delta/chat/positions)");
scorer.send(JSON.stringify({ type: "chat", text: "secret chat" }));
await sleep(300);
ok(!A.raw.some((s) => s.includes("secret chat")), "B2 round chat does not reach a spectator");
ok(!JSON.stringify(A.data).includes(pl.sk), "B3 no scoring credential in a projection");
const anonNames = (A.data.boards?.[0]?.rows || []).map((r) => r.name);
ok(anonNames.length && anonNames.every((n) => !/Lead Golfer|Player/.test(n)), "B4 anonymous names stay masked (consent default)");

// ================================================================ C
console.log("C gaps and hibernation");
const snapsBefore = A.frames.filter((f) => f.t === "snap").length;
A.ws.send(JSON.stringify({ t: "snap" }));
ok(await A.wait((c) => c.frames.filter((f) => f.t === "snap").length > snapsBefore), "C1 a snapshot request is answered");
// forced gap: drop the next delta on the client
{
  const orig = A.tr.onFrame.bind(A.tr); let dropped = false;
  A.tr.onFrame = (m, now) => { if (!dropped && m.t === "d") { dropped = true; return {}; } return orig(m, now); };
  await score(pids[2], 1, 5); await sleep(450); await score(pids[2], 2, 5);
  ok(await A.wait((c) => (rowOf(c.data, pids[2])?.thru || 0) >= 2), "C2 a lost delta is detected and repaired by a snapshot");
  ok(A.tr.gaps >= 1, "C3 the tracker counted the gap");
  A.tr.onFrame = orig;
}
await doCall(CODE, "__reset");
const vBeforeWake = A.tr.v, nBeforeWake = A.frames.length;
await doCall(CODE, "__wake");
await doCall(CODE, "bump");
await sleep(500);
const st1 = (await doCall(CODE, "__stats")).stats;
ok(A.frames.length === nBeforeWake, "C4 after a wake with no change, nothing is re-sent");
ok(st1.adopted >= 1 && st1.snaps === 0, `C5 the woken object adopted the versions the sockets hold (adopted ${st1.adopted}, snaps ${st1.snaps})`);
await score(pids[3], 1, 3);
ok(await A.wait((c) => (rowOf(c.data, pids[3])?.thru || 0) >= 1), "C6 the next change arrives after the wake");
const firstAfter = A.frames.slice(nBeforeWake)[0];
ok(firstAfter?.t === "d" && firstAfter.f === vBeforeWake, "C7 as a delta continuing the version chain (no snapshot)");

// ================================================================ D
console.log("D spectator link revoke/rotate");
const k1 = (await J(await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "create" }))).key;
ok(typeof k1 === "string" && k1.length >= 20, "D1 spectator link created");
const W = await spect(`/api/tournament/watch/${org}/live`, ["gs2-spect.1", "k." + k1]);
await W.wait((c) => c.data);
ok(W.status === 101 && W.data?.name === "Spect Open" && Array.isArray(W.data?.boards), "D2 the watch socket gets the public payload");
ok(!JSON.stringify(W.data).includes(CODE) && !JSON.stringify(W.data).includes(pids[0]), "D3 no event code and no golfer ids in the public payload");
const W2 = await spect(`/api/tournament/watch/${org}/live`, ["gs2-spect.1", "k." + k1]);
await W2.wait((c) => c.data);
const t0 = Date.now();
const k2 = (await J(await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "rotate" }))).key;
ok(await W.wait((c) => c.bye, 2000) && await W2.wait((c) => c.bye, 2000), `D4 rotating the link disconnects its sockets (${Date.now() - t0} ms)`);
ok(W.bye === "revoked" && !(await kinds()).includes("watch"), "D5 with an explicit 'revoked' notice, and the object holds no watch socket");
const Wold = await spect(`/api/tournament/watch/${org}/live`, ["gs2-spect.1", "k." + k1]);
ok(Wold.status === 403, `D6 the old key is refused at connect (${Wold.status})`);
const W3 = await spect(`/api/tournament/watch/${org}/live`, ["gs2-spect.1", "k." + k2]);
await W3.wait((c) => c.data);
ok(W3.status === 101 && W3.data, "D7 the new key connects");
const t1 = Date.now();
await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "revoke" });
ok(await W3.wait((c) => c.bye === "revoked", 2000) && !(await kinds()).includes("watch"), `D8 revoking disconnects at once (${Date.now() - t1} ms)`);
ok(A.bye == null, "D9 event-page sockets are unaffected by the link change");

// ================================================================ E
console.log("E tickets");
// tamper the FIRST signature char: every bit of it is significant (the last base64 char of a 32-byte HMAC
// has 2 unused bits, so swapping A<->B there can decode to the identical, still-valid signature 1 time in 16)
const forged = anonView.live.t.replace(/\.(.)/, (_, c) => "." + (c === "A" ? "Q" : "A"));
ok((await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + forged])).status === 401, "E1 a forged ticket is refused");
ok((await spect(`/api/tournament/ZZZZZZ/live`, ["gs2-spect.1", "t." + anonView.live.t])).status === 401, "E2 a ticket for another code is refused");
ok((await spect(`/api/tournament/${CODE}/live`, ["t." + anonView.live.t])).status === 400, "E3 the spectator subprotocol is required");
const shortV = await J(await get(`/api/tournament/${CODE}`, OWN, { "x-test-ticket-ms": "700" }));
const X = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + shortV.live.t]);
await X.wait((c) => c.data);
ok(X.status === 101, "E4 a short-lived staff ticket connects");
await sleep(900);
await score(pids[3], 2, 4);
ok(await X.wait((c) => c.bye === "reauth", 3000) && (await kinds()).filter((k) => k === "events").length === 1, "E5 an expired ticket is told to re-authenticate and closed");
ok((await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + shortV.live.t])).status === 401, "E6 the expired ticket cannot reconnect");

// ================================================================ F
console.log("F abuse");
const ipF = "192.0.2.77";
const codes = [];
for (let i = 0; i < 22; i++) { const c = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + anonView.live.t], { ip: ipF }); codes.push(c.status); try { c.ws?.close(); } catch { /* */ } }
ok(codes.slice(0, 20).every((s) => s === 101) && codes.slice(20).every((s) => s === 429), `F1 connect flood from one IP is limited (${codes.slice(18).join(",")})`);
const F = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + anonView.live.t]);
await F.wait((c) => c.data);
for (let i = 0; i < 20; i++) F.ws.send(JSON.stringify({ t: "noise", i }));
ok(await F.wait((c) => c.bye === "busy", 2000), "F2 a socket over its message budget is closed");
const P = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + anonView.live.t]);
await P.wait((c) => c.data);
P.ws.send("ping");
ok(await P.wait((c) => c.raw.includes("pong")), "F3 ping is answered with pong");
const live = (await doCall(CODE, "__stats")).sockets;
const extra = [];
for (let i = live; i < 41; i++) extra.push(await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + anonView.live.t]));
ok(extra.length && extra[extra.length - 1].status === 429 && extra.slice(0, -1).every((c) => c.status === 101), `F4 the per-object socket cap holds (${live} open before, cap 40)`);
for (const c of extra) try { c.ws?.close(); } catch { /* */ }

// ================================================================ G
console.log("G legacy HTTP readers");
const g1 = await get(`/api/tournament/${CODE}`, OWN);
const e1 = g1.headers.get("etag"); await g1.text();
ok(!!e1, "G1 the event view carries an ETag");
const g2 = await get(`/api/tournament/${CODE}`, OWN, { "if-none-match": e1 });
ok(g2.status === 304 && (await g2.text()) === "", "G2 If-None-Match answers 304 with no body");
await score(pids[3], 3, 4); await sleep(100);
const g3 = await get(`/api/tournament/${CODE}`, OWN, { "if-none-match": e1 });
ok(g3.status === 200 && g3.headers.get("etag") !== e1, "G3 after a score the tag changes and the body is sent");
await g3.text();
const a1 = await get(`/api/tournament/${CODE}`, null); const a1e = a1.headers.get("etag"); await a1.text();
const pen = await adm({ action: "penalty", pid: pids[3], strokes: 2, hole: 3, reason: "Wrong ball" });
const a2 = await get(`/api/tournament/${CODE}`, null, { "if-none-match": a1e }); const a2t = await a2.text();
ok(pen.ok && a2.status === 200 && a2.headers.get("etag") !== a1e, `G4 an anonymous reader sees an organiser change on the very next read (${pen.ok}, ${a2.status})`);
ok(!a2t.includes("roster") && JSON.parse(a2t).me == null, "G5 the anonymous view is the anonymous projection");
const a3 = await get(`/api/tournament/${CODE}`, leads[1]); const a3j = await a3.json();
ok(a3j.me?.pid === pids[4], "G6 a signed-in reader is never served the shared cache");
const k3 = (await J(await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "create" }))).key;
const w1 = await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": k3 }); const w1e = w1.headers.get("etag"); await w1.text();
const w2 = await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": k3, "if-none-match": w1e });
ok(w1.status === 200 && w2.status === 304 && (await w2.text()) === "", `G7 the legacy spectator link answers If-None-Match with 304 and no body (${w2.status})`);
const wrong = await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": "Wrongkey123456789012345" });
ok(wrong.status === 403, "G8 a wrong key is refused");
await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "revoke" });
const w3 = await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": k3 });
ok(w3.status === 403, `G9 a revoked link stops working for legacy pollers at once (${w3.status})`);

// ================================================================ P
// TOUR7 parity: spectator frames carry no more than TOUR7's visitor projection (worker/tourLive.ts) allows —
// no registration ids, no statistics, no chat, names per the organizer's setting and each golfer's consent — and
// those settings re-project OPEN sockets. Asserted on the raw wire text of the event socket and the link socket.
console.log("P privacy parity with TOUR7 (raw frames)");
const pv = await J(await get(`/api/tournament/${CODE}`, null));
const PA = await spect(`/api/tournament/${CODE}/live`, ["gs2-spect.1", "t." + pv.live.t]);
const k4 = (await J(await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "create" }))).key;
const PW = await spect(`/api/tournament/watch/${org}/live`, ["gs2-spect.1", "k." + k4]);
ok(PA.status === 101 && PW.status === 101 && (await PA.wait((c) => !!c.data)) && (await PW.wait((c) => !!c.data)), "P1 event and link spectator sockets open with a snapshot");
const statOp = { opId: "op_" + rnd(), kind: "stat", key: "putts", player: pids[0], hole: 1, value: 2, scorer: "dev", seq: 1, basis: 0 };
scorer.send(JSON.stringify({ type: "op", op: statOp })); for (let i = 0; i < 300 && !scorerInbox.has(statOp.opId); i++) await sleep(5);
scorer.send(JSON.stringify({ type: "chat", text: "parity chat line" }));
await score(pids[0], 9, 4); await sleep(900);
const wire = () => PA.raw.join("\n") + "\n" + PW.raw.join("\n");
const FULL = ["Lead Golfer 1", "Lead Golfer 2", "Player 1-1", "Player 2-3"];
const fullOn = (txt) => FULL.filter((n) => txt.includes(n));
ok(!/"gid"\s*:/.test(wire()) && !leads.some((a) => wire().includes(a.id)), "P2 no registration ids or account ids on the spectator wire");
ok(!wire().includes('"putts"') && !wire().includes('"statBy"') && !/"stats"\s*:\s*\{\s*"/.test(wire()), "P3 no statistics on the spectator wire (putts were just recorded)");
ok(!wire().includes("parity chat line") && !wire().includes('"chat"'), "P4 no chat on the spectator wire");
ok(fullOn(wire()).length === 0, `P5 consent default: no full names on either socket [${fullOn(wire())}]`);
const pa1 = PA.raw.length, pw1 = PW.raw.length;
ok((await J(await post(`/api/tournament/${CODE}/x/consent`, leads[0], { on: true }))).ok, "P6 a golfer consents to show their name");
ok((await PA.wait((c) => c.raw.slice(pa1).join("").includes("Lead Golfer 1"), 4000)) && (await PW.wait((c) => c.raw.slice(pw1).join("").includes("Lead Golfer 1"), 4000)), "P7 the open sockets receive that golfer's full name");
ok(!fullOn(PA.raw.slice(pa1).join("") + PW.raw.slice(pw1).join("")).some((n) => n !== "Lead Golfer 1"), "P8 ...and nobody else's");
await post(`/api/tournament/${CODE}/x/consent`, leads[0], { on: false }); await sleep(900);
ok(!JSON.stringify(PA.data).includes("Lead Golfer 1") && !JSON.stringify(PW.data).includes("Lead Golfer 1"), "P9 consent withdrawn: the open boards drop the name again");
const pa2 = PA.raw.length;
ok((await J(await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "settings", names: "full" }))).ok !== false, "P10 organizer chooses full names");
ok(await PA.wait((c) => FULL.every((n) => JSON.stringify(c.data).includes(n)), 4000) && await PW.wait((c) => FULL.every((n) => JSON.stringify(c.data).includes(n)), 4000), "P11 open sockets show everyone's name");
ok(!PA.raw.slice(pa2).join("").includes('"putts"') && !PA.raw.slice(pa2).join("").includes('"gid"'), "P12 ...still no statistics or registration ids");
await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "settings", names: "consent" }); await sleep(900);
ok(fullOn(JSON.stringify(PA.data) + JSON.stringify(PW.data)).length === 0, "P13 back to consent: the open boards are masked again");
for (const c of [PA, PW]) try { c.ws?.close(); } catch { /* */ }

// ================================================================ Q
// COURSE-COMP private tournament: the organizer is a golfer (hashed key, no club). The organizer's socket gets the
// organizer view (Manage, owner golfer, no club); anyone else's socket gets the public one, with no account id.
console.log("Q COURSE-COMP private tournament");
const PG = await acct("Private Organizer");
const pt = await J(await post("/api/tournaments/private", PG, { cfg: { name: "Buddies Spect", startsAt: Date.now() + 86400000, course: COURSE, checkin: "off" } }));
ok(pt.ok && pt.code, `Q1 a golfer creates a private tournament (${pt.error || "ok"})`);
const org1 = await J(await post(`/api/tournament/${pt.code}/organize`, PG, { action: "publish" }));
const ptv = await J(await get(`/api/tournament/${pt.code}`, PG)), ptA = await J(await get(`/api/tournament/${pt.code}`, null));
ok(org1.ok && ptv.live && ptA.live && ptv.organizer === true, "Q2 published; organizer and visitor views carry tickets");
const QO = await spect(`/api/tournament/${pt.code}/live`, ["gs2-spect.1", "t." + ptv.live.t]);
const QV = await spect(`/api/tournament/${pt.code}/live`, ["gs2-spect.1", "t." + ptA.live.t]);
ok((await QO.wait((c) => !!c.data)) && (await QV.wait((c) => !!c.data)), "Q3 both sockets open with a snapshot");
ok(QO.data?.organizer === true && QO.data?.canManage === true && QO.data?.owner?.kind === "golfer" && QO.data?.orgId === null, "Q4 organizer socket: Manage, golfer owner, no club (same as the HTTP view)");
ok(QV.data?.organizer === false && !QV.data?.canManage && !QV.raw.join("").includes(PG.id), "Q5 visitor socket: no Manage and no organizer account id on the wire");
const qv0 = QV.raw.length;
await J(await post(`/api/tournament/${pt.code}/register`, leads[1], { name: "Lead Golfer 2", hcpIndex: 11 }));
ok(await QV.wait((c) => c.raw.length > qv0, 4000), "Q6 an entry to the private event reaches the open visitor board");
for (const c of [QO, QV]) try { c.ws?.close(); } catch { /* */ }

for (const c of [A, S, L, P, F]) try { c.ws?.close(); } catch { /* */ }
try { scorer.close(); } catch { /* */ }
console.log(`\n${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
