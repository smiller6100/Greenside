// The test site: proves it cannot be the live site, that marking a build changes no script, and that seeding gives the
// owner the two courses checklist steps 3 and 4 need (real worker in miniflare, real OpenStreetMap data (c) OpenStreetMap
// contributors, ODbL, the official Legend cards). Nothing here reaches Cloudflare.
import { readFileSync } from "node:fs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { configProblems, jsonc, stamp, seed, seedable, seedRounds } from "../tools/test_site.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const J = (p) => JSON.parse(readFileSync(p, "utf8"));
const LIVE = jsonc(readFileSync("wrangler.jsonc", "utf8")), TEST = jsonc(readFileSync("wrangler.test.jsonc", "utf8"));
console.log("The test site");
ok(configProblems(TEST, LIVE).length === 0, `the committed configuration is accepted (${configProblems(TEST, LIVE).join("; ")})`);
ok(configProblems(LIVE, LIVE).length > 0, "the live configuration is refused");
const refuse = (what, f) => { const c = structuredClone(TEST); f(c); ok(configProblems(c, LIVE).length > 0, `refused: ${what}`); };
refuse("the live Worker's name", (c) => { c.name = "greenside"; });
refuse("another name", (c) => { c.name = "greenside-staging"; });
refuse("the live domain", (c) => { c.routes = [{ pattern: "greensidestrokes.com", custom_domain: true }]; });
refuse("an environment that could rename it", (c) => { c.env = { production: { name: "greenside" } }; });
refuse("storage that belongs to the live Worker", (c) => { c.durable_objects.bindings[0].script_name = "greenside"; });
refuse("a missing storage class", (c) => { c.durable_objects.bindings.pop(); });
refuse("a migration that deletes", (c) => { c.migrations.push({ tag: "v2", deleted_classes: ["GolfRound"] }); });
refuse("a new storage class", (c) => { c.migrations[0].new_sqlite_classes.push("Extra"); });
refuse("a key written into the file", (c) => { c.vars.ADMIN_KEY = "x"; });
refuse("a deploy that wipes the dashboard's variables", (c) => { delete c.keep_vars; });
refuse("paid photo reading", (c) => { c.ai = { binding: "AI" }; });
refuse("another server", (c) => { c.main = "worker/other.ts"; });

const wf = readFileSync("../.github/workflows/test-site.yml", "utf8").replace(/^\s*#.*$/gm, ""), dep = readFileSync("../.github/workflows/deploy.yml", "utf8").replace(/^\s*#.*$/gm, "");
ok(/on:\s*\n\s*push:\s*\n\s*branches: \[test-site\]\s*\n/.test(wf) && !/workflow_dispatch|schedule|pull_request|workflow_run/.test(wf), "it runs on a push to test-site and on nothing else");
const deploys = wf.split("\n").filter((l) => /wrangler/.test(l));
ok(deploys.length === 1 && deploys[0].trim() === "run: npx wrangler deploy --config wrangler.test.jsonc", "its only publishing command names the test configuration");
ok(wf.indexOf("test_site.mjs check") > 0 && wf.indexOf("test_site.mjs check") < wf.indexOf("wrangler deploy") && wf.indexOf("regression.yml/runs?head_sha=${{ github.sha }}&status=success") < wf.indexOf("wrangler deploy") && wf.indexOf("privacy_deploy_guard.sh") < wf.indexOf("wrangler deploy"), "the green gate for the exact commit, the privacy guard and the configuration check come first");
ok(!/continue-on-error|always\(\)|if:/.test(wf) && /permissions:\s*\n\s*contents: read\s*\n\s*actions: read/.test(wf), "no step can be skipped past a failure, and it may only read the repository");
ok(!/test-site|wrangler\.test/.test(dep), "the live deploy knows nothing of it");

const html = readFileSync("index.html", "utf8"), mani = readFileSync("public/manifest.webmanifest", "utf8"), S = stamp(html, mani);
ok(/apple-mobile-web-app-title" content="GS2 TEST"/.test(S.html) && /noindex/.test(S.html) && /content:"TEST SITE"/.test(S.html) && /pointer-events:none/.test(S.html), "a marked build has its own Home Screen name, a visible mark that takes no taps, and is not indexed");
ok((S.html.match(/<script[\s\S]*?<\/script>/g) || []).join() === (html.match(/<script[\s\S]*?<\/script>/g) || []).join(), "no script is added, removed or changed");
const { name, short_name, ...rest } = JSON.parse(S.manifest), { name: n0, short_name: s0, ...rest0 } = JSON.parse(mani);
ok(short_name === "GS2 TEST" && JSON.stringify(rest) === JSON.stringify(rest0), "only the names change in the manifest");
let twice = false; try { stamp(S.html, S.manifest); } catch { twice = true; } ok(twice, "a build is marked once");
for (const u of ["https://greensidestrokes.com", "https://www.greensidestrokes.com", "https://greenside.smiller6100.workers.dev", "https://greenside-test.evil.com", "https://greenside-test.x.workers.dev.evil.com", "http://greenside-test.x.workers.dev", "", "nope"]) ok(!seedable(u), `seeding refuses "${u}"`);
ok(seedable("https://greenside-test.smiller6100.workers.dev"), "seeding accepts the test Worker's address");
let hit = 0, threw = false; try { await seed("https://greensidestrokes.com", async () => { hit++; return new Response("{}"); }); } catch { threw = true; } ok(threw && hit === 0, "refused before any request is made");

const DO = (c) => ({ className: c, useSQLite: true }), [A, B] = seedRounds();
const OSM = [[A, J("worker/fixtures/osm/legend_merrill_hills.json")], [B, J("worker/fixtures/osm/same_name_timber_ridge_minocqua_wi.json")]];
const mf = new Miniflare({ modules: true, scriptPath: "worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "pilot" },
  outboundService: async (req) => { const u = new URL(req.url); if (!/overpass/.test(u.hostname)) return new Response("no network in test", { status: 599 });
    const q = decodeURIComponent((await req.text()).replace(/\+/g, " ") + u.search), hitC = OSM.find(([r]) => q.includes(r.lat.toFixed(2))); return Response.json({ elements: hitC ? hitC[1].elements : [] }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const base = "http://127.0.0.1:8799", f = (u, o = {}) => mf.dispatchFetch(u, { ...o, headers: { ...(o.headers || {}), "cf-connecting-ip": "10.0.0.9" } });
try {
  const first = await seed(base, f); ok(first.map((x) => x.did).join() === "added,added", `both courses are added (${JSON.stringify(first)})`);
  ok((await seed(base, f)).map((x) => x.did).join() === "already there,already there", "a second publish adds nothing");
  const course = async (r) => (await (await f(`${base}/api/courses/search?q=${encodeURIComponent(r.courseName)}`)).json()).courses.find((c) => c.name === r.courseName);
  // asked exactly as the hole view asks: with the card of the round being played (src/components/hole/useHoleGeometry.ts)
  const map = async (r) => { const c = await course(r); return (await f(`${base}/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: r.lat, lng: r.lng, holes: 18, hv: 1, course: r.courseName, courseId: c.id, layout: null, card: r.course.map((h) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si })) }) })).json(); };
  const a = await map(A), b = await map(B);
  ok(a.available && a.holes.length === 18 && a.guidance !== "withheld", `step 3: "${A.courseName}" shows its map (${a.guidance || "shown"} ${a.guidanceWhy || ""} ${JSON.stringify(a.assoc || null).slice(0, 300)})`);
  ok(b.guidance === "withheld", `step 4: "${B.courseName}" is withheld (${b.guidance}/${b.guidanceWhy})`);
} finally { await mf.dispose(); }
console.log(`Test site: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
