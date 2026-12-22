// PRIV8 — local measurement (not in run_all): DO requests, bytes and latency per clubhouse-display read and per legacy poll.
// Run from greenside/: node worker/priv8_display_meas.mjs <bundle path>  (needs DO_METER, i.e. worker/doMeter.ts in the bundle)
import mfpkg from "miniflare";
const { Miniflare } = mfpkg;
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const mf = new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.argv[2], compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1", DO_METER: "1" },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, _len: t.length, _h: r.headers, ...JSON.parse(t) }; } catch { return { s: r.status, _len: t.length }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `192.0.2.${(++ipn) % 250 + 1}`;
const post = (p, a, b) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip() }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret }; };
const meter = async () => (await (await mf.dispatchFetch(`${base}/__dometer`)).json()).total;
const PARS = [4,5,3,4,4,3,5,4,4,4,3,5,4,4,4,3,5,4];
const COURSE = { id: "w", name: "Wanaki", teeName: "Blue", layout: "18", holeNums: PARS.map((_, i) => i + 1), pars: PARS, si: PARS.map((_, i) => i + 1), yards: PARS.map(() => 380), rating: 72, slope: 130 };
const OWN = await acct("o"); const org = (await J(await post("/api/org/create", OWN, { name: "C" }))).orgId;
const codes = [];
for (let e = 0; e < 2; e++) {
  const code = (await J(await post(`/api/org/${org}/tournament`, OWN, { cfg: { name: "E" + e, startsAt: Date.now() + 3600000, course: COURSE, checkin: "off", format: "net", groupSize: 4 } }))).code;
  await post(`/api/org/${org}/tournament/${code}/admin`, OWN, { action: "publish" });
  for (let i = 0; i < 40; i++) await post(`/api/org/${org}/tournament/${code}/admin`, OWN, { action: "addPlayer", name: "Player " + e + "-" + i, hcpIndex: i % 30, opId: "a" + e + i });
  await post(`/api/org/${org}/tournament/${code}/admin`, OWN, { action: "drawGroups", order: "registration" });
  await post(`/api/org/${org}/tournament/${code}/admin`, OWN, { action: "start" });
  await post(`/api/org/${org}/tournament/${code}/share`, OWN, { action: "settings", display: true });
  codes.push(code);
}
const tvk = await J(await post(`/api/org/${org}/tv-key`, OWN, {}));
const wk = await J(await post(`/api/org/${org}/tournament/${codes[0]}/share`, OWN, { action: "create" }));
const N = 10; const out = {};
const paths = async () => (await (await mf.dispatchFetch(`${base}/__dometer`)).json()).byPath || {};
async function m(label, fn) { const p0 = process.env.MEAS_PATHS ? await paths() : null; const t0 = await meter(); let bytes = 0, st = 0; const ts = []; for (let i = 0; i < N; i++) { const s = performance.now(); const r = await fn(); ts.push(performance.now() - s); bytes += r._len; st = r.s; } out[label] = { doReqPerRead: (await meter() - t0) / N, bytesPerRead: Math.round(bytes / N), status: st, msMedian: Math.round(ts.sort((a, b) => a - b)[N >> 1]) }; if (p0) { const p1 = await paths(); out[label].byPath = Object.fromEntries(Object.entries(p1).map(([k, v]) => [k, (v - (p0[k] || 0)) / N]).filter(([, v]) => v > 0)); } }
await m("display tv-tour (2 live events, key)", async () => J(await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": tvk.key })));
await m("display pace board /tv (key)", async () => J(await get(`/api/org/${org}/tv`, null, { "x-tv-key": tvk.key })));
await m("legacy event poll, anonymous", async () => J(await get(`/api/tournament/${codes[0]}`, null)));
await m("legacy event poll, staff", async () => J(await get(`/api/tournament/${codes[0]}`, OWN)));
await m("legacy link poll", async () => J(await get(`/api/tournament/watch/${org}`, null, { "x-watch-key": wk.key })));
const e = await get(`/api/tournament/${codes[0]}`, null); const et = e.headers.get("etag"); await e.text();
await m("legacy event poll, anonymous, If-None-Match (304)", async () => J(await get(`/api/tournament/${codes[0]}`, null, { "if-none-match": et })));
// CUP9 — live display sockets (only when the bundle has /api/org/:org/tv-live): cost of one connect per board, of an idle
// minute, and of one score update reaching every connected screen. Socket frames are not DO requests.
const tvt = await J(await get(`/api/org/${org}/tv-tour`, null, { "x-tv-key": tvk.key }));
const sids = (tvt.boards || []).map((b) => b.sid).filter(Boolean);
if (sids.length) {
  const c0 = await meter(); const socks = [];
  for (const sid of sids) { const r = await mf.dispatchFetch(`${base}/api/org/${org}/tv-live`, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": `gs2-spect.1, k.${tvk.key}, s.${sid}`, "cf-connecting-ip": fip() } }); if (r.webSocket) { r.webSocket.accept(); socks.push(r.webSocket); } }
  out["CUP9 tv-live connect, all boards"] = { boards: sids.length, sockets: socks.length, doReq: (await meter()) - c0 };
  await new Promise((r) => setTimeout(r, 300));
  const i0 = await meter(); await new Promise((r) => setTimeout(r, 3000));
  out["CUP9 tv-live idle 3 s"] = { doReq: (await meter()) - i0 };
  for (const w of socks) try { w.close(1000); } catch { /* */ }
}
console.log(JSON.stringify(out, null, 1));
await mf.dispose();
