// CUP9 — clubhouse display over live sockets (real Worker + GolfRound + Organization objects, miniflare).
//   T1 the display's tournament boards carry an opaque sid (never the event code); the tv-live socket upgrades with the
//      display key + sid and its snapshot equals the board the display read over HTTP (same public projection)
//   T2 an idle board costs zero Durable Object requests; a score reaches the display as a small delta
//   T3 failure injection: wrong key / wrong sid / missing protocol refused; the client drops and reconnects and gets a
//      fresh snapshot; display turned off for the event -> "off"; key rotated -> "revoked" at once and the old key is
//      refused at connect; key disabled -> "revoked"; new key connects
//   T4 privacy: socket frames carry no roster, audit, codes or account ids; names follow the event's privacy setting
//   T5 pace board: one GolfRound request per round (GolfRound /pace-read) instead of three
// Build first: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs
//              npx esbuild src/lib/spectDelta.ts --bundle --format=esm --outfile=spectdelta_bundle.mjs
import mfpkg from "miniflare";
import { SpectTracker, jsonEqual } from "../spectdelta_bundle.mjs";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21",
  bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k-cup9tv", TEST_MODE: "1", DO_METER: "1", SPECT_GAP_MS: "300" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const NS = await mf.getDurableObjectNamespace("GOLF_ROUND");
const doCall = async (code, seg, body) => (await NS.get(NS.idFromName(code)).fetch("https://do/spect/" + seg, { method: "POST", body: JSON.stringify(body || {}) })).json();
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _len: t.length, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `203.0.113.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
const meterAll = async () => (await (await mf.dispatchFetch(`${base}/__dometer`)).json());
const meter = async () => (await meterAll()).total;
const rnd = () => Math.random().toString(36).slice(2, 12);

const PARS = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
const COURSE = { customCard: { reason: "test scorecard" }, id: "c9", name: "Coastal Links", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 72, slope: 128 };
const OWN = await acct("Owner Cup9");
const org = (await J(await post("/api/org/create", OWN, { name: "Cup9 Club" }))).orgId;
const CODE = (await J(await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "Display Open", startsAt: Date.now() + 3600000, course: COURSE, format: "net", groupSize: 4, checkin: "off" } }))).code;
const adm = async (b) => J(await post(`/api/org/${org}/tournament/${CODE}/admin`, OWN, b));
await adm({ action: "publish" });
const lead = await acct("Lead Golfer");
const lr = await J(await post(`/api/tournament/${CODE}/register`, lead, { name: "Lead Golfer", hcpIndex: 12 }));
const pids = [lr.pid];
for (let k = 0; k < 3; k++) pids.push((await adm({ action: "addPlayer", name: `Player ${k + 1}`, hcpIndex: 5 + k, opId: `c9-${k}` })).pid);
await adm({ action: "drawGroups", order: "registration" });
ok((await adm({ action: "start" })).ok, "setup: started");
await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "settings", display: true });
let key = (await J(await post(`/api/org/${org}/tv-key`, OWN, {}))).key;
ok(typeof key === "string" && key.length >= 20, "setup: display key");

const pl = await J(await post(`/api/tournament/${CODE}/play`, lead, {}));
const scorer = (await mf.dispatchFetch(`${base}/api/round/${CODE}/connect`, { headers: { Upgrade: "websocket" } })).webSocket; scorer.accept();
const inbox = new Map(); let identified = false;
scorer.addEventListener("message", (e) => { try { const m = JSON.parse(e.data); if (m.type === "identified") identified = true; if (m.opId) inbox.set(m.opId, m); } catch { /* */ } });
scorer.send(JSON.stringify({ type: "identify", pid: pl.pid, sk: pl.sk, rid: 1 }));
for (let i = 0; i < 200 && !identified; i++) await sleep(10);
async function score(pid, hole, value) {
  const op = { opId: "op_" + rnd(), kind: "score", player: pid, hole, value, scorer: "dev", seq: 1, basis: 0 };
  scorer.send(JSON.stringify({ type: "op", op }));
  for (let i = 0; i < 500 && !inbox.has(op.opId); i++) await sleep(5);
  return inbox.get(op.opId);
}
function sock(protos, ip) {
  return (async () => {
    const res = await mf.dispatchFetch(`${base}/api/org/${org}/tv-live`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": protos.join(", "), "cf-connecting-ip": ip || fip() } });
    const c = { status: res.status, frames: [], raw: [], tr: new SpectTracker(), data: null, ws: res.webSocket };
    if (!c.ws) { c.body = await res.text().catch(() => ""); return c; }
    c.ws.accept();
    c.ws.addEventListener("message", (e) => {
      const s = typeof e.data === "string" ? e.data : ""; c.raw.push(s);
      let m; try { m = JSON.parse(s); } catch { return; }
      c.frames.push(m); if (m.t === "bye") c.bye = m.why;
      const r = c.tr.onFrame(m); if (r.data) c.data = r.data; if (r.resync) c.ws.send(JSON.stringify({ t: "snap" }));
    });
    c.wait = async (pred, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (pred(c)) return true; await sleep(10); } return false; };
    return c;
  })();
}
const tvKinds = async () => (await doCall(CODE, "__stats")).atts.filter((a) => a.k === "tv").length;
const leadThru = (v) => (v?.boards?.[0]?.rows || []).find((r) => r.name === "L.G.")?.thru; // public rows: initials only

console.log("T1 board ids and snapshot");
const tt = await J(await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": key }));
const b0 = tt.boards?.[0];
ok(tt.ok && tt.boards.length === 1 && /^[0-9a-f]{20}$/.test(b0?.sid || ""), "T1a each displayed board carries a 20-hex sid");
ok(!JSON.stringify(tt).includes(CODE), "T1b the display payload never contains the event code");
const S = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]);
ok(S.status === 101, `T1c the tv-live socket upgrades (${S.status})`);
await S.wait((c) => c.data);
const { sid: _s, updated: _u, ...b0nosid } = b0;
const noUpd = (x) => { const { updated: _x, ...r } = x || {}; return r; };
ok(S.frames[0]?.t === "snap" && jsonEqual(noUpd(S.data), b0nosid), "T1d the snapshot equals the board read over HTTP");
ok(await tvKinds() === 1, "T1e the tournament object holds one display socket");

console.log("T2 idle cost and deltas");
// Setup's own background work (the round start's waitUntil map lookup) must finish first: wait until the request
// count holds still for 500 ms (an until-wait, not a fixed sleep), then measure the display's idle cost.
{ let last = await meter(), still = Date.now(); const t0 = Date.now(); while (Date.now() - still < 500 && Date.now() - t0 < 10000) { await sleep(50); const n = await meter(); if (n !== last) { last = n; still = Date.now(); } } }
const m0 = await meter(); const nF = S.frames.length;
await sleep(1500);
ok((await meter()) - m0 === 0 && S.frames.length === nF, "T2a an idle display costs no DO requests and receives nothing");
const ack = await score(pids[0], 1, 4);
ok(ack?.applied, "T2b score applied");
ok(await S.wait((c) => String(leadThru(c.data)) === "1"), "T2c the score reaches the display");
const dl = S.raw.filter((s) => s.startsWith("{\"t\":\"d\""));
ok(dl.length >= 1 && dl.every((s) => s.length < 8000), `T2d as small delta frames (${dl.map((s) => s.length).join(",")} bytes)`);

console.log("T3 failure injection");
const bad1 = await sock(["gs2-spect.1", "k.WRONGKEY0000000000000000", "s." + b0.sid]);
ok(bad1.status === 403, `T3a a wrong key is refused (${bad1.status})`);
const bad2 = await sock(["gs2-spect.1", "k." + key, "s." + "0".repeat(20)]);
ok(bad2.status === 404, `T3b an unknown sid is refused (${bad2.status})`);
const bad3 = await sock(["k." + key, "s." + b0.sid]);
ok(bad3.status === 400, `T3c the spectator subprotocol is required (${bad3.status})`);
const bad4 = await sock(["gs2-spect.1", "k." + key, "s." + CODE]);
ok(bad4.status === 403, `T3d an event code is not a sid (${bad4.status})`);
// drop + reconnect: the client closes, the object lets the socket go, a new one gets a fresh snapshot
try { S.ws.close(1000); } catch { /* */ }
await sleep(300);
const S2 = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]);
await S2.wait((c) => c.data);
ok(S2.status === 101 && S2.frames[0]?.t === "snap" && String(leadThru(S2.data)) === "1", "T3e after a drop the display reconnects to a fresh, current snapshot");
// display turned off for the event -> the socket is told "off"
await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "settings", display: false });
ok(await S2.wait((c) => c.bye === "off", 3000), `T3f taking the event off the display closes its socket ("${S2.bye}")`);
const off = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]);
ok(off.status === 404 || off.status === 403, `T3g and it cannot reconnect while off (${off.status})`);
await post(`/api/org/${org}/tournament/${CODE}/share`, OWN, { action: "settings", display: true });
const S3 = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]); await S3.wait((c) => c.data);
const S4 = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]); await S4.wait((c) => c.data);
ok(S3.status === 101 && S4.status === 101, "T3h back on the display: two screens connect");
const t0 = Date.now();
const rot = await J(await post(`/api/org/${org}/tv-key`, OWN, {}));
ok(await S3.wait((c) => c.bye === "revoked", 2000) && await S4.wait((c) => c.bye === "revoked", 2000), `T3i rotating the display key revokes every open screen at once (${Date.now() - t0} ms)`);
ok(await tvKinds() === 0, "T3j and the tournament object holds no display socket");
const old = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]);
ok(old.status === 403, `T3k the old key is refused at connect (${old.status})`);
key = rot.key;
const S5 = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]); await S5.wait((c) => c.data);
ok(S5.status === 101 && S5.data, "T3l the new key connects (same sid: the sid does not depend on the key)");
await post(`/api/org/${org}/tv-key`, OWN, { action: "disable" });
ok(await S5.wait((c) => c.bye === "revoked", 2000), "T3m disabling the display revokes open screens");
const dis = await sock(["gs2-spect.1", "k." + key, "s." + b0.sid]);
ok(dis.status === 403, `T3n and the key no longer connects (${dis.status})`);
// a non-owner cannot rotate (and so cannot trigger revocation)
const X = await acct("Stranger");
const xr = await J(await post(`/api/org/${org}/tv-key`, X, {}));
ok(!xr.ok, "T3o a stranger cannot rotate the display key");

console.log("T4 privacy");
const all = [S, S2, S3, S5].flatMap((c) => c.raw).join("\n");
ok(!all.includes(CODE) && !all.includes(OWN.id) && !all.includes(lead.id), "T4a no event code or account ids on the display socket");
ok(!/"roster"|"audit"|"phone"|"email"/.test(all), "T4b no roster, audit or contact fields");

console.log("T5 pace board");
key = (await J(await post(`/api/org/${org}/tv-key`, OWN, {}))).key;
await get(`/api/org/${org}/tv`, null, { "x-tv-key": key }).then((r) => r.text());
const p0 = (await meterAll()).byPath || {};
const tv = await J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": key }));
const p1 = (await meterAll()).byPath || {};
const d = Object.fromEntries(Object.entries(p1).map(([k, v]) => [k, v - (p0[k] || 0)]).filter(([, v]) => v > 0));
const gr = Object.entries(d).filter(([k]) => k.startsWith("GOLF_ROUND")).reduce((a, [, v]) => a + v, 0);
ok(tv.ok !== false && Array.isArray(tv.rows), "T5a the pace board still reads");
ok(gr === 1 && (d["GOLF_ROUND /pace-read"] || 0) === 1, `T5b one GolfRound request for the round (${JSON.stringify(d)})`);
ok(tv.rows.every((r) => !("name" in r) && !("pid" in r)), "T5c the pace board stays anonymous (tracking numbers only)");

console.log(`\ncup9_tv: ${pass} passed, ${fail} failed`);
await mf.dispose();
process.exit(fail ? 1 : 0);
