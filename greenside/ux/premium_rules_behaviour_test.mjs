// The premium audit's in-page rules, exercised on real pages: each rule is given a small page that breaks it and the
// same page put right, in a real browser, and must report the first and stay silent on the second. (These rules were
// previously "tested" by matching text in the audit function's own source, which passes whether or not a rule works.)
// No app and no network: the pages are set with setContent; the context is still guarded (ux/p12_netguard.mjs).
//   node ux/premium_rules_behaviour_test.mjs
import pw from "/opt/npm-tools/node_modules/playwright/index.js"; const { chromium } = pw;
import { blockProduction } from "./p12_netguard.mjs";
import { inPageAudit, SAFE_INSETS } from "./premium_checks.mjs";
let pass = 0, fail = 0; const ok = (n, c, d = "") => { if (c) pass++; else { fail++; console.log("  FAIL " + n + (d ? "  " + d : "")); } };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 }); const net = await blockProduction(ctx);
const pg = await ctx.newPage();
const BASE = `<style>*{box-sizing:border-box}body{margin:0;font:16px/1.4 sans-serif;background:#fff;color:#111}button{font:inherit;min-width:44px;min-height:44px;border:0;background:#0a5;color:#000}</style>`;
const audit = async (html, opts = {}) => { await pg.setContent(`<!doctype html><html><head>${BASE}</head><body>${html}</body></html>`); return pg.evaluate(inPageAudit, opts); };
const J = (v) => JSON.stringify(v).slice(0, 220);
const sheet = (inner, wrap = "position:fixed;inset:0;background:rgba(0,0,0,.5)") => `<p style="margin:60px 16px">Page behind</p><div class="modal" style="${wrap}"><div class="sheet" role="dialog" aria-modal="true" aria-label="Edit name" style="position:absolute;left:0;right:0;bottom:60px;background:#fff;padding:16px"><h2>Edit name</h2>${inner}</div></div>`;

// ---- a popup has a visible X named exactly "Close", at least 44 px
{ const good = await audit(sheet(`<button aria-label="Close" style="width:44px;height:44px">×</button><button>Save</button>`));
  ok("popup with a 44px X named Close: seen as a popup, nothing reported", good.modal === true && good.noClose.length === 0 && good.scrim.length === 0, J([good.modal, good.noClose, good.scrim]));
  const none = await audit(sheet(`<button>Save</button>`));
  ok("popup with no X is reported, by its title", none.noClose.length === 1 && none.noClose[0].label === "Edit name" && none.noClose[0].sig === "div.sheet", J(none.noClose));
  const cancel = await audit(sheet(`<button>Cancel</button><button>Save</button>`));
  ok("a Cancel button is not a Close", cancel.noClose.length === 1 && cancel.noClose[0].sig === "div.sheet", J(cancel.noClose));
  const wrong = await audit(sheet(`<button aria-label="Close dialog" style="width:44px;height:44px">×</button>`));
  ok('"Close dialog" is not named exactly Close', wrong.noClose.length === 1 && wrong.noClose[0].sig === "div.sheet", J(wrong.noClose));
  const small = await audit(sheet(`<button aria-label="Close" style="min-width:0;min-height:0;width:32px;height:32px">×</button>`));
  ok("a 32px X is reported as too small, with its size", small.noClose.length === 1 && small.noClose[0].sig === "div.sheet small-x" && small.noClose[0].label === "32x32", J(small.noClose));
  const hidden = await audit(sheet(`<button aria-label="Close" style="width:44px;height:44px;visibility:hidden">×</button><button>Save</button>`));
  ok("an invisible X does not count", hidden.noClose.length === 1 && hidden.noClose[0].sig === "div.sheet", J(hidden.noClose));
  const text = await audit(sheet(`<button style="width:60px;height:44px">Close</button>`));
  ok("a visible button whose text is Close counts", text.noClose.length === 0, J(text.noClose));
  const nested = await audit(sheet(`<button aria-label="Close" style="width:44px;height:44px">×</button><div role="dialog" aria-label="Inner"><button>OK</button></div>`));
  ok("a popup is judged once, on the outermost", nested.noClose.length === 0, J(nested.noClose)); }

// ---- the scrim covers the whole screen
{ const X = `<button aria-label="Close" style="width:44px;height:44px">×</button>`;
  const part = await audit(sheet(X, "position:fixed;left:0;right:0;top:200px;bottom:0;background:rgba(0,0,0,.5)"));
  ok("a scrim that starts 200px down is reported with its box", part.scrim.length === 1 && JSON.stringify(part.scrim[0].rect) === "[0,200,390,844]" && JSON.stringify(part.scrim[0].view) === "[390,844]", J(part.scrim));
  const full = await audit(sheet(X));
  ok("a full-screen scrim is not", full.scrim.length === 0, J(full.scrim)); }

// ---- tap targets
{ const s = await audit(`<button style="min-width:0;min-height:0;width:36px;height:36px" aria-label="Tee">T</button><button style="width:44px;height:44px" aria-label="Green">G</button>`);
  ok("a 36px button is reported with its size; the 44px one beside it is not", s.small.length === 1 && s.small[0].label === "Tee" && s.small[0].w === 36 && s.small[0].h === 36, J(s.small));
  const l = await audit(`<label style="display:flex;align-items:center;min-height:44px;width:200px"><input type="checkbox" style="width:18px;height:18px"> Shotgun start</label><button>Save</button>`);
  ok("a small checkbox inside a 44px label row is a full target", l.small.length === 0, J(l.small));
  const l2 = await audit(`<label style="display:flex;align-items:center;height:28px;width:200px"><input type="checkbox" style="width:18px;height:18px"> Shotgun start</label><button>Save</button>`);
  ok("the same checkbox in a 28px row is reported at the row's size", l2.small.length === 1 && l2.small[0].w === 200 && l2.small[0].h === 28, J(l2.small)); }

// ---- dead end
{ const d = await audit(`<p style="margin:40px 16px">Nothing here yet</p>`);
  ok("a screen with nothing to act on is a dead end, quoted", !!d.deadEnd && d.deadEnd.text === "Nothing here yet", J(d.deadEnd));
  const g = await audit(`<p style="margin:40px 16px">Nothing here yet</p><button>Back</button>`);
  ok("one control in view and it is not", g.deadEnd === null, J(g.deadEnd)); }

// ---- sideways scroll, hidden numbers, safe area
{ const o = await audit(`<div style="width:520px;height:40px;background:#ccc">wide</div><button>OK</button>`);
  ok("a page that scrolls sideways is reported with both widths", !!o.overflow && o.overflow.scrollWidth === 520 && o.overflow.width === 390, J(o.overflow));
  const n = await audit(`<div style="width:390px;height:40px;background:#ccc">fits</div><button>OK</button>`);
  ok("a page that fits is not", n.overflow === null, J(n.overflow));
  const t = await audit(`<div class="yd" style="width:60px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">1234567 yards</div><button>OK</button>`);
  ok("a number cut off by an ellipsis is reported as a hidden number", t.truncated.length === 1 && t.truncated[0].num === true && t.truncated[0].sig === "div.yd", J(t.truncated));
  const t2 = await audit(`<div class="yd" style="width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">1234567 yards</div><button>OK</button>`);
  ok("the same number with room is not", t2.truncated.length === 0, J(t2.truncated));
  const bar = (b) => `<p style="margin:40px 16px">Round</p><div class="bar" style="position:fixed;left:0;right:0;bottom:0;padding-bottom:${b}px;background:#eee"><button style="width:100%">Save score</button></div>`;
  const sa = await audit(bar(0), { safe: SAFE_INSETS.portrait });
  ok("a fixed bar's button inside the home-indicator band is reported at the bottom edge", sa.safeArea.length >= 1 && sa.safeArea.every((x) => x.edge === "bottom") && sa.safeArea.some((x) => x.sig === "button@bottom"), J(sa.safeArea));
  const sb = await audit(bar(34), { safe: SAFE_INSETS.portrait });
  ok("the same bar padded by the inset is not", sb.safeArea.length === 0, J(sb.safeArea));
  const sc = await audit(bar(0));
  ok("with no insets emulated the rule is silent", sc.safeArea.length === 0, J(sc.safeArea)); }

// ---- emoji, contrast
{ const e = await audit(`<p class="t" style="margin:40px 16px">Nice round \u{1F3C6}</p><button>OK</button>`);
  ok("an emoji in text is reported", e.emoji.length === 1 && e.emoji[0].sig === "p.t", J(e.emoji));
  const e2 = await audit(`<p class="t" style="margin:40px 16px">Nice round, 4 &amp; 3</p><button>OK</button>`);
  ok("plain text with digits is not", e2.emoji.length === 0, J(e2.emoji));
  const c = await audit(`<p class="q" style="margin:40px 16px;color:#aaaaaa;background:#ffffff">Faint words</p><button>OK</button>`);
  ok("#aaa on white (2.32:1) is reported with its ratio", c.contrast.length === 1 && c.contrast[0].sig === "p.q" && c.contrast[0].ratio === 2.32 && c.contrast[0].need === 4.5, J(c.contrast));
  const c2 = await audit(`<p class="q" style="margin:40px 16px;color:#111111;background:#ffffff">Clear words</p><button>OK</button>`);
  ok("#111 on white is not", c2.contrast.length === 0, J(c2.contrast)); }

ok("production was never contacted", net.attempts().length === 0, net.attempts().join(","));
await browser.close();
console.log(`\nPremium audit rules on real pages: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
