// The test site: proves it cannot be the live site, that marking a build leaves the app's own scripts alone, and that seeding gives the
// owner the two courses checklist steps 3 and 4 need (real worker in miniflare, real OpenStreetMap data (c) OpenStreetMap
// contributors, ODbL, the official Legend cards). Nothing here reaches Cloudflare.
import { seedCourse } from "./_seed.mjs";
import { readFileSync } from "node:fs";
import mfpkg from "miniflare"; const { Miniflare } = mfpkg;
import { configProblems, jsonc, stamp, seed, seedable, seedRounds, TEST_URL } from "../tools/test_site.mjs";
import { STEPS, checklistDoc } from "../tools/test_site_steps.mjs"; import { client, passwordProblem } from "../tools/test_site_data.mjs";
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
const W = (t) => wf.indexOf(t), cf = wf.split("\n").map((l) => l.trim()).filter((l) => /wrangler (?!\.)/.test(l) || /npx/.test(l)), deployAt = W("npx wrangler deploy");
ok(cf.length === 4 && cf.every((l) => /--config wrangler\.test\.jsonc/.test(l) && (l.match(/wrangler /g) || []).length === 1) && cf.filter((l) => /npx wrangler deploy --config wrangler\.test\.jsonc$/.test(l)).length === 2 && cf.filter((l) => /npx wrangler secret put (ADMIN_KEY|PLATFORM_OWNERS) --config/.test(l)).length === 2, `every Cloudflare command names the test configuration: two publishes and two settings (${cf.join(" | ")})`);
ok(/CANDIDATE: [0-9a-f]{40}\n/.test(wf) && /ref: \$\{\{ env\.CANDIDATE \}\}/.test(wf) && /test "\$\(git -C "\$TEST_APP" rev-parse HEAD\)" = "\$CANDIDATE"/.test(wf) && /TEST_APP: \$\{\{ github\.workspace \}\}\/candidate\/greenside/.test(wf) && cf.every((l) => !/npm|build/.test(l)) && /cd "\$TEST_APP" && npm ci && npm run build/.test(wf), "what is built is the one named commit, checked out by itself");
ok(/if \[ -z "\$TEST_SITE_PASSWORD" \]; then\n\s*once=\$\(openssl rand -hex 24\)\n\s*echo "::add-mask::\$once"\n/.test(wf) && /if \[ "\$TEST_SITE_OWN_ACCOUNT" = 1 \]; then echo "[^"$]*"; exit 0; fi\n\s*cd "\$TEST_APP"\n[^\n]*secret put ADMIN_KEY/.test(wf) && !/ONE_TIME[^\n]*wrangler/.test(wf), "with no password yet, a one-time one is hidden from the log before it is used and never opens Course Data Admin");
ok(W("TEST_SITE_PASSWORD}\" -ge 12") > 0 && ["TEST_SITE_PASSWORD}\" -ge 12", "rev-parse HEAD", "regression.yml/runs?head_sha=$CANDIDATE&status=success", "privacy_deploy_guard.sh", "npm run build", "test_site.mjs stamp", "test_site.mjs check"].every((t, i, l) => W(t) > (i ? W(l[i - 1]) : 0) && W(t) < deployAt), "the password, the exact commit, its green gate, the privacy guard and the configuration are all checked before anything is published");
ok(wf.lastIndexOf("test_site.mjs check") > wf.lastIndexOf("test_site.mjs stamp") && wf.lastIndexOf("test_site.mjs check") < wf.lastIndexOf("npx wrangler deploy"), "and the configuration again before the second publish");
ok([...new Set([...wf.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]))].sort().join() === "CLOUDFLARE_API_TOKEN,TEST_SITE_PASSWORD" && !/(echo|cat|tee|set -x)[^\n]*(PASSWORD|TOKEN|owner|links|once)/.test(wf.replace('echo "::add-mask::$once"', "")) && seedable((/TEST_URL: (\S+)/.exec(wf) || [])[1]), "it uses two secrets, prints neither, and fills in only the test address");
ok(!/continue-on-error|always\(\)|if:/.test(wf) && /permissions:\s*\n\s*contents: read\s*\n\s*actions: read/.test(wf), "no step can be skipped past a failure, and it may only read the repository");
ok(!/test-site|wrangler\.test/.test(dep), "the live deploy knows nothing of it");

const html = readFileSync("index.html", "utf8"), mani = readFileSync("public/manifest.webmanifest", "utf8"), S = stamp(html, mani);
const scripts = (h) => h.match(/<script[\s\S]*?<\/script>/g) || [], added = scripts(S.html).filter((x) => /^<script data-test-site>/.test(x));
ok(/apple-mobile-web-app-title" content="GS2 TEST"/.test(S.html) && /noindex/.test(S.html), "a marked build has its own Home Screen name and is not indexed");
ok(added.length === 1 && scripts(S.html).filter((x) => x !== added[0]).join() === scripts(html).join() && S.html.replace(/<meta name="robots"[^>]*>/, "").replace(added[0], "").replace('content="GS2 TEST"', 'content="GS2"').replace("<title>TEST GS2", "<title>GS2") === html, "one script is added, the checklist; apart from the names, the app's page is unchanged to the letter");
ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|\.src\s*=/.test(added[0]), "the checklist sends nothing by itself: a report leaves only through the phone's share sheet or a copy");
ok(STEPS.length === 25 && STEPS.every((x, i) => x.n === i + 1 && x.title && x.do.length && x.expect && x.fail && typeof x.must === "boolean"), "25 numbered steps, each with what to tap, what should happen and what is a failure");
const cand = (/CANDIDATE: (\w+)/.exec(wf) || [])[1]; ok(readFileSync("docs/review/p12/accept/IPHONE_CHECKLIST.md", "utf8") === checklistDoc(TEST_URL, cand), "the printed checklist is the one on the test site, for the same candidate");
ok(passwordProblem("") && passwordProblem("elevenchars") && !passwordProblem("twelve-chars"), "a missing or short test password is refused");
const { name, short_name, ...rest } = JSON.parse(S.manifest), { name: n0, short_name: s0, ...rest0 } = JSON.parse(mani);
ok(short_name === "GS2 TEST" && JSON.stringify(rest) === JSON.stringify(rest0), "only the names change in the manifest");
let twice = false; try { stamp(S.html, S.manifest); } catch { twice = true; } ok(twice, "a build is marked once");
for (const u of ["https://greensidestrokes.com", "https://www.greensidestrokes.com", "https://greenside.smiller6100.workers.dev", "https://greenside-test.evil.com", "https://greenside-test.x.workers.dev.evil.com", "http://greenside-test.x.workers.dev", "", "nope"]) ok(!seedable(u), `seeding refuses "${u}"`);
ok(seedable("https://greenside-test.smiller6100.workers.dev"), "seeding accepts the test Worker's address");
let hit = 0, threw = false; try { await seed("https://greensidestrokes.com", async () => { hit++; return new Response("{}"); }); } catch { threw = true; } ok(threw && hit === 0, "refused before any request is made");
{ let said = ""; try { await seed("http://127.0.0.1:1", async () => Response.json({ courses: [] })); } catch (e) { said = e.message; } ok(/Course Data Admin/.test(said), "a missing practice course is asked of an administrator: a round cannot add one"); }
threw = false; try { client("https://greensidestrokes.com", "a-long-test-password"); } catch { threw = true; } ok(threw, "and so do the practice accounts and events");

const DO = (c) => ({ className: c, useSQLite: true }), [A, B] = seedRounds();
const OSM = [[A, J("worker/fixtures/osm/legend_merrill_hills.json")], [B, J("worker/fixtures/osm/same_name_timber_ridge_minocqua_wi.json")]];
const mf = new Miniflare({ modules: true, scriptPath: "worker_bundle.mjs", compatibilityDate: "2026-05-21", bindings: { COURSE_MGMT: "pilot" },
  outboundService: async (req) => { const u = new URL(req.url); if (!/overpass/.test(u.hostname)) return new Response("no network in test", { status: 599 });
    const q = decodeURIComponent((await req.text()).replace(/\+/g, " ") + u.search), hitC = OSM.find(([r]) => q.includes(r.lat.toFixed(2))); return Response.json({ elements: hitC ? hitC[1].elements : [] }); },
  durableObjects: { GOLF_ROUND: DO("GolfRound"), COURSE_CATALOG: DO("CourseCatalog"), USER_PROFILE: DO("UserProfile"), LEAGUE: DO("League"), CUP_EVENT: DO("CupEvent"), ACCOUNT_CRED: DO("AccountCred"), RATE_LIMIT: DO("RateLimit"), ORG: DO("Organization") } });
const base = "http://127.0.0.1:8799", f = (u, o = {}) => mf.dispatchFetch(u, { ...o, headers: { ...(o.headers || {}), "cf-connecting-ip": "10.0.0.9" } });
try {
  const first = await seed(base, f, (r) => seedCourse(mf, { name: r.courseName, where: r.courseWhere, lat: r.lat, lng: r.lng, holes: r.course, tees: r.tees, defaultTee: r.teeName })); ok(first.map((x) => x.did).join() === "added,added", `both courses are added (${JSON.stringify(first)})`);
  ok((await seed(base, f, (r) => seedCourse(mf, { name: r.courseName, where: r.courseWhere, lat: r.lat, lng: r.lng, holes: r.course, tees: r.tees, defaultTee: r.teeName }))).map((x) => x.did).join() === "already there,already there", "a second publish adds nothing");
  const course = async (r) => (await (await f(`${base}/api/courses/search?q=${encodeURIComponent(r.courseName)}`)).json()).courses.find((c) => c.name === r.courseName);
  // asked exactly as the hole view asks: with the card of the round being played (src/components/hole/useHoleGeometry.ts)
  const map = async (r) => { const c = await course(r); return (await f(`${base}/api/holemap`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lat: r.lat, lng: r.lng, holes: 18, hv: 1, course: r.courseName, courseId: c.id, layout: null, card: r.course.map((h) => ({ num: h.num, par: h.par, yards: h.yards, si: h.si })) }) })).json(); };
  const a = await map(A), b = await map(B);
  ok(a.available && a.holes.length === 18 && a.guidance !== "withheld", `step 3: "${A.courseName}" shows its map (${a.guidance || "shown"} ${a.guidanceWhy || ""} ${JSON.stringify(a.assoc || null).slice(0, 300)})`);
  ok(b.guidance === "withheld", `step 4: "${B.courseName}" is withheld (${b.guidance}/${b.guidanceWhy})`);
} finally { await mf.dispose(); }
console.log(`Test site: ${PASS} passed, ${FAIL} failed`); process.exit(FAIL ? 1 : 0);
