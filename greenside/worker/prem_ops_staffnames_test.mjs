// PREMIUM (operations) — staff roster names, full worker under miniflare.
// Build + run from greenside/: npx esbuild worker/index.ts --bundle --format=esm --outfile=worker_bundle.mjs && node worker/prem_ops_staffnames_test.mjs
import mfpkg from "miniflare";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { Miniflare } = mfpkg;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL:", m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DO = (c) => ({ className: c, useSQLite: true });
const base = "http://localhost";
const PERSIST = mkdtempSync(join(tmpdir(), "premops-"));
const mk = () => new Miniflare({ outboundService: () => new Response("no network in test", { status: 599 }), modules: true, scriptPath: process.cwd() + "/worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "ga", ADMIN_KEY: "k", TEST_MODE: "1" }, durableObjectsPersist: PERSIST,
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
let mf = mk(); await mf.ready;
const J = async (r) => { const t = await r.text(); try { return { s: r.status, ...JSON.parse(t) }; } catch { return { s: r.status, _text: t }; } };
const auth = (a) => (a ? { "x-account-id": a.id, "x-account-secret": a.secret } : {});
let ipn = 0; const fip = () => `198.51.100.${(++ipn) % 250 + 1}`;
const post = (p, a, b, h = {}) => mf.dispatchFetch(`${base}${p}`, { method: "POST", headers: { ...auth(a), "content-type": "application/json", "cf-connecting-ip": fip(), ...h }, body: JSON.stringify(b || {}) });
const get = (p, a, h = {}) => mf.dispatchFetch(`${base}${p}`, { headers: { ...auth(a), "cf-connecting-ip": fip(), ...h } });
const acct = async (n) => { const d = await J(await mf.dispatchFetch(`${base}/api/account/create`, { method: "POST", body: JSON.stringify({ name: n }) })); return { id: d.accountId, secret: d.secret, name: n }; };
// The staff roster shows people, not account ids: /api/org/:id/get adds memberNames (display names of the club's own
// members) for the owner and administrators only. Other roles and other clubs' staff never receive them.
const OWN = await acct("Olivia Owner");
const org = (await J(await post("/api/org/create", OWN, { name: "Names Club" }))).orgId;
const join2 = async (name, role) => { const m = await acct(name); const inv = await J(await post(`/api/org/${org}/invite`, OWN, { role })); await post(`/api/org/${org}/accept`, m, { code: inv.code }); return m; };
const ADM = await join2("Adam Admin", "admin"), MGR = await join2("Mia Manager", "manager"), VW = await join2("Vic Viewer", "viewer");
const OUT = await acct("Otto Outsider"); const org2 = (await J(await post("/api/org/create", OUT, { name: "Other Club" }))).orgId;
const view = async (a, o = org) => J(await get(`/api/org/${o}/get`, a));
const vo = await view(OWN);
ok(vo.ok === true && vo.role === "owner", "owner reads the club " + vo.s);
ok(JSON.stringify(Object.keys(vo.memberNames || {}).sort()) === JSON.stringify([OWN.id, ADM.id, MGR.id, VW.id].sort()), "owner: one name per member " + JSON.stringify(vo.memberNames));
ok(vo.memberNames?.[ADM.id] === "Adam Admin" && vo.memberNames?.[MGR.id] === "Mia Manager" && vo.memberNames?.[VW.id] === "Vic Viewer" && vo.memberNames?.[OWN.id] === "Olivia Owner", "owner: the names are the members' display names");
const va = await view(ADM);
ok(va.role === "admin" && va.memberNames?.[MGR.id] === "Mia Manager", "administrator: names are included");
const vm = await view(MGR), vv = await view(VW);
ok(vm.ok === true && vm.role === "manager" && !("memberNames" in vm), "event manager: no member names");
ok(vv.ok === true && vv.role === "viewer" && !("memberNames" in vv), "viewer: no member names");
const vx = await view(OUT);
ok(vx.ok !== true && !("memberNames" in vx), "another club's owner: refused, no names " + vx.s);
const vy = await view(OUT, org2);
ok(vy.ok === true && JSON.stringify(Object.keys(vy.memberNames || {})) === JSON.stringify([OUT.id]), "another club's owner sees only their own club's members");
ok(!!vo.memberNames && !JSON.stringify(vo.memberNames).includes(OWN.secret) && Object.values(vo.memberNames).every((n) => typeof n === "string" && n.length <= 60), "names only: strings of at most 60 characters, no credential");
const anon = await J(await get(`/api/org/${org}/get`, null));
ok(anon.ok !== true && !("memberNames" in anon), "signed out: refused " + anon.s);
await mf.dispose(); try { rmSync(PERSIST, { recursive: true, force: true }); } catch { /* */ }
console.log(`PREMIUM ops staff names: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
