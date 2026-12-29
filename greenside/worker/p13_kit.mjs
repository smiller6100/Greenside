// Shared set-up of the Package 13 invitation and planned-round tests: the real worker on throwaway storage, invented
// golfers, no network.
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { mkdtempSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const DO = (c) => ({ className: c, useSQLite: true });
export const holes = (n = 18) => Array.from({ length: n }, (_, i) => ({ num: i + 1, par: 4, si: i + 1, yards: 350 }));
export async function kit({ bindings = {}, outbound = null, bundle = "worker_bundle.mjs" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "p13-")); const base = "http://localhost"; let ipn = 0, mf = null;
  const start = async (b = bundle) => { if (mf) await mf.dispose(); mf = new Miniflare({ modules: true, scriptPath: b.startsWith("/") ? b : join(process.cwd(), b), compatibilityDate: "2026-05-21", durableObjectsPersist: dir, bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "K", TEST_MODE: "1", ...bindings }, outboundService: outbound || (() => new Response("no network in test", { status: 599 })),
    durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } }); await mf.ready; };
  await start();
  const call = async (m, p, a, b, h = {}) => { const r = await mf.dispatchFetch(base + p, { method: m, headers: { ...(a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {}), "content-type": "application/json", "cf-connecting-ip": `198.51.100.${(++ipn) % 250 + 1}`, ...h }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* text */ } return { s: r.status, _text: t, _h: r.headers, ...(j && typeof j === "object" && !Array.isArray(j) ? j : {}) }; };
  const get = (p, a, h) => call("GET", p, a, undefined, h), post = (p, a, b, h) => call("POST", p, a, b || {}, h), put = (p, a, b) => call("PUT", p, a, b);
  const signup = async (username, name) => { const d = await post("/api/account/signup", null, { username, password: "secret-pw-1", name }); if (!d.ok) throw new Error("signup " + username + " " + d._text); await post("/api/account/name", { id: d.accountId, secret: d.secret }, { name }); return { id: d.accountId, secret: d.secret, name, username }; };
  const befriend = async (a, b) => { await post("/api/friends/request", a, { username: b.username }); const r = await post("/api/friends/respond", b, { id: a.id, accept: true }); if (!r.ok) throw new Error("befriend " + r._text); };
  const stub = async (name) => { const ns = await mf.getDurableObjectNamespace("USER_PROFILE"); return ns.get(ns.idFromName(name)); };
  const catalog = async (p, b) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); const r = await ns.get(ns.idFromName("global")).fetch("https://do/" + p, b ? { method: "POST", body: JSON.stringify(b) } : {}); return r.json(); };
  const ws = async (p) => { const r = await mf.dispatchFetch(base + p, { headers: { Upgrade: "websocket" } }); const w = r.webSocket; w.accept(); const got = []; w.addEventListener("message", (e) => { try { got.push(JSON.parse(e.data)); } catch { /* */ } });
    return { send: (o) => w.send(JSON.stringify(o)), until: async (f, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const x = got.find(f); if (x) return x; await new Promise((r2) => setTimeout(r2, 15)); } return null; }, close: () => { try { w.close(); } catch { /* */ } } }; };
  const catalogRaw = async (p, b) => { const ns = await mf.getDurableObjectNamespace("COURSE_CATALOG"); return ns.get(ns.idFromName("global")).fetch("https://do/" + p, { method: "POST", body: JSON.stringify(b) }); }; // the answer itself (status, bytes)
  const raw = (p, o = {}) => mf.dispatchFetch(base + p, o); // P16-B: a phone's own fetch
  return { dir, get, post, put, raw, signup, befriend, stub, catalog, catalogRaw, ws, start, stop: async () => { await mf.dispose(); rmSync(dir, { recursive: true, force: true }); } };
}
