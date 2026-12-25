// Every running-app gate keeps the production site out of reach. A gate is any file listed in ux/run_app_gates.sh;
// each one must guard its browser contexts through ux/p12_netguard.mjs: by calling blockProduction /
// blockProductionAll itself, or by running entirely through a harness or runner (an import or a spawned script) that
// does. And the guard itself is exercised: a context guarded by blockProductionAll refuses the production host over
// HTTP and over a WebSocket, and reports both attempts.
//   node ux/netguard_static_test.mjs
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProductionAll } from "./p12_netguard.mjs";
const here = dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0; const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (d ? "  " + d : "")); } };

const gates = [...readFileSync(join(here, "run_app_gates.sh"), "utf8").matchAll(/^ux\/([A-Za-z0-9_]+\.mjs)\s*$/gm)].map((m) => m[1]);
ok("the gate list was read", gates.length >= 60, String(gates.length));
const GUARD = /\bblockProduction(All)?\s*\(/;
const src = (f) => readFileSync(join(here, f), "utf8");
// the local scripts a file runs through: static imports of ./x.mjs and scripts it spawns by name
const reaches = (f) => [...src(f).matchAll(/["'`]\.?\/?([A-Za-z0-9_]+\.mjs)["'`]/g)].map((m) => m[1]).filter((n) => n !== f && existsSync(join(here, n)));
const opensBrowser = (f) => /\.launch\(|newContext\(/.test(src(f));
function guarded(f, seen = new Set()) {
  if (seen.has(f)) return false; seen.add(f);
  const s = src(f);
  if (opensBrowser(f)) return GUARD.test(s) || (/\bnewContext\(/.test(s) === false && reaches(f).some((n) => guarded(n, seen)));
  return reaches(f).some((n) => guarded(n, seen)); // a wrapper: its runner must be guarded
}
const open = gates.filter((g) => !existsSync(join(here, g)) || !guarded(g));
ok("every registered gate guards its browser against the production host", open.length === 0, open.join(" "));
// No gate (or harness a gate runs through) may carry a fixed default port: two gates with the same default cannot run
// together, and a port left open by an interrupted run fails the next gate. ux/free_port.mjs hands out a free one.
const FIXED_PORT = /\bPORT\w*\s*=\s*[1-9]\d{3,4}\b|\|\|\s*"?[1-9]\d{3,4}\b"?\s*[,;)]|PORT\s*\|\|\s*[1-9]\d{3,4}\)|\.listen\(\s*[1-9]\d{3,4}\b|startApp\([^)\n]*\b[1-9]\d{3,4}\)|\d{4,5}\s*\+\s*Math\.floor\(Math\.random/;
const portFiles = [...new Set(gates.flatMap((g) => (existsSync(join(here, g)) ? [g, ...reaches(g)] : [])))];
const fixed = portFiles.filter((f) => src(f).split("\n").some((l) => !/^\s*\/\//.test(l) && /port|listen|startApp/i.test(l) && FIXED_PORT.test(l)));
ok("no registered gate has a fixed (or guessed-at-random) default port", fixed.length === 0, fixed.join(" "));
// Software WebGL is fine (the hole map needs it); moving ALL drawing onto it is not. See prem_golfer_app_test.mjs.
const emulated = portFiles.filter((f) => f !== "netguard_static_test.mjs" && src(f).split("\n").some((l) => !/^\s*\/\//.test(l) && /--use-(angle|gl)=|--ignore-gpu-blocklist/.test(l)));
ok("no registered gate moves the browser's ordinary drawing onto software emulation", emulated.length === 0, emulated.join(" "));
const browser = await blockProductionAll(await chromium.launch());
const ctx = await browser.newContext(); const pg = await ctx.newPage();
await pg.goto("about:blank");
const r = await pg.evaluate(async () => {
  const http = await fetch("https://greenside.example.workers.dev/api/health").then(() => "reached", () => "refused");
  const ws = await new Promise((res) => { const w = new WebSocket("wss://greenside.example.workers.dev/ws/ABCD"); let opened = false; w.onopen = () => { opened = true; }; w.onmessage = () => res("message"); w.onclose = (e) => res(opened && e.code !== 1008 ? "open" : "closed:" + e.code); setTimeout(() => res("timeout"), 4000); });
  return { http, ws };
});
ok("an HTTP request to the production host is refused", r.http === "refused", r.http);
ok("a WebSocket to the production host is closed by the guard", r.ws === "closed:1008", r.ws);
const tried = browser.productionAttempts();
ok("both attempts are reported", tried.length === 2 && tried.some((t) => t.startsWith("http ")) && tried.some((t) => t.startsWith("ws ")), JSON.stringify(tried));
const p2 = await browser.newPage(); await p2.goto("about:blank");
ok("a page opened straight from the browser is guarded too", (await p2.evaluate(() => fetch("https://x.workers.dev/").then(() => "reached", () => "refused"))) === "refused");
await browser.close();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
