// Shared by every Package 12 running-app test: the production site is never contacted from a test, over HTTP or over
// a WebSocket. The app falls back to its production host for the live socket when the page's own host refuses one, and
// Playwright's ctx.route() does not see WebSocket handshakes, so the socket needs its own rule. Both rules are
// unconditional: a Playwright too old to route WebSockets fails the test instead of leaving the socket open.
// Usage (once per browser context, before any page is opened):  const net = await blockProduction(ctx);
// net.attempts() lists what the app tried to reach there (each attempt was refused).
export const PRODUCTION = /workers\.dev/i;
export async function blockProduction(ctx) {
  if (typeof ctx.routeWebSocket !== "function") throw new Error("this Playwright cannot route WebSockets: the production socket host would not be blocked");
  const tried = [];
  await ctx.route(PRODUCTION, (r) => { tried.push("http " + r.request().url().slice(0, 120)); return r.abort(); });
  await ctx.routeWebSocket(PRODUCTION, (ws) => { tried.push("ws " + ws.url().slice(0, 120)); ws.close({ code: 1008, reason: "blocked in tests" }); });
  return { attempts: () => tried.slice() };
}
// For a test file that opens many contexts: guard the BROWSER once, right after launch, and every context it opens
// from then on (browser.newContext, and the private context behind browser.newPage) is guarded before any page
// exists. Usage:  const browser = await blockProductionAll(await chromium.launch());
// browser.productionAttempts() lists what was refused across all its contexts.
export async function blockProductionAll(browser) {
  const nets = [];
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => { const ctx = await newContext(...a); nets.push(await blockProduction(ctx)); return ctx; };
  browser.newPage = async (...a) => { const ctx = await browser.newContext(...a); return ctx.newPage(); };
  browser.productionAttempts = () => nets.flatMap((n) => n.attempts());
  return browser;
}
