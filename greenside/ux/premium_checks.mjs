// PREMIUM — pure, browser-free building blocks of the premium audit harness (ux/premium_audit.mjs).
// Kept separate so the classification rules are unit-tested (worker/premium_audit_checks_test.mjs) and the
// gate's P0 definition cannot drift silently. `inPageAudit` is serialised into the page by Playwright, so it
// must stay self-contained (no references to anything else in this module).

// An emoji is a character that RENDERS as a colour pictograph by default (Emoji_Presentation), a
// pictograph forced to emoji style with VS16, a keycap sequence, or a regional-indicator flag. Plain text
// symbols (©, ™, ↔, ✓, ▶ without VS16) are typography, not emoji. Astral-plane pictographs (U+1F000..1FAFF,
// e.g. the golfer U+1F3CC) render as colour emoji on every phone even without VS16, so they count too.
export const EMOJI_RE = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|(?=\p{Extended_Pictographic})[\u{1F000}-\u{1FAFF}]|[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}/u;
export const hasEmoji = (s) => EMOJI_RE.test(String(s || ""));

// ---- colour maths (WCAG 2.x) ----
export function parseColor(c) {
  const s = String(c || "").trim();
  if (!s || s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (s[0] === "#") {
    let h = s.slice(1); if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const m = (s.match(/-?[\d.]+%?/g) || []).map((x) => (x.endsWith("%") ? Number(x.slice(0, -1)) / 100 : Number(x)));
  if (/^color\(srgb/.test(s)) return { r: (m[0] || 0) * 255, g: (m[1] || 0) * 255, b: (m[2] || 0) * 255, a: m[3] == null ? 1 : m[3] };
  return { r: m[0] || 0, g: m[1] || 0, b: m[2] || 0, a: m[3] == null ? 1 : m[3] };
}
export function over(f, b) {
  const a = f.a + b.a * (1 - f.a);
  const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1);
  return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a };
}
const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
export const luminance = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
export function contrast(fg, bg) {
  const f = over(fg, bg); const L1 = luminance(f), L2 = luminance(bg);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
}
// WCAG "large text": >= 24px, or >= 18.66px bold. Everything else is small text and needs 4.5:1.
export const isSmallText = (px, weight) => !(px >= 24 || (px >= 18.66 && Number(weight) >= 700));

// ---- token reference scales (see docs/review/premium/PREMIUM_AUDIT.md "Design tokens") ----
// GS2_DESIGN_SYSTEM.md defines colour/elevation tokens but NO type, radius or spacing scale; these are the
// de-facto scales measured from the running app (the most-used values), used to flag one-off values.
export const FONT_SCALE = [10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28, 32, 40];
export const RADIUS_SCALE = [0, 4, 6, 8, 10, 11, 12, 14, 16, 18, 20, 22, 24, 999];
export const offScale = (v, scale, tol = 0.5) => !scale.some((s) => Math.abs(s - v) <= tol) && !(scale.includes(999) && v >= 40);

// ---- severity: which automated findings are P0 (gate-failing) ----
export const P0_KINDS = new Set(["overlap-interactive", "h-overflow", "console-error", "page-error", "emoji"]);
// PREM — the premium rules of the final audit, one definition for every area. They are reported app-wide (P1) by
// ux/premium_audit.mjs and are gate-failing in the area gates that have cleared them: a popup with no visible
// "Close", a screen with nothing to tap, a number hidden behind an ellipsis, a control or text under the notch or
// home indicator, a large number that is hard to read outdoors, a layout that jumps under the golfer.
export const PREM_KINDS = new Set(["popup-no-close", "dead-end", "truncated-number", "safe-area", "low-contrast-number", "layout-shift"]);
// A "strict" state (an area whose states live in ux/premium_audit.mjs and have been through the premium experience
// audit) fails that gate on the premium rules and on these: a popup whose scrim does not cover the screen, a tap
// target under 44 px, unreadable or cut text, a scripted step of the journey that could not be performed.
export const STRICT_KINDS = new Set([...PREM_KINDS, "dialog-scrim", "tap-target", "clipped-text", "text-overlap", "low-contrast", "flow-step-failed"]);
// iPhone insets (points) the harnesses emulate. GS2 ships apple-mobile-web-app-status-bar-style "default" (not
// translucent), so in Safari and as an installed app the page starts BELOW the status bar: the top inset is 0 in
// portrait. The home indicator (bottom) and, in landscape, the notch side insets are real.
export const SAFE_INSETS = { portrait: { top: 0, bottom: 34, left: 0, right: 0 }, landscape: { top: 0, bottom: 21, left: 47, right: 47 } };
export function severityOf(kind, detail = {}) {
  if (P0_KINDS.has(kind)) return "P0";
  if (kind === "text-overlap" || kind === "clipped-text" || kind === "low-contrast" || kind === "resource-5xx") return "P1";
  if (kind === "tap-target") return detail.min != null && detail.min < 24 ? "P1" : "P2";
  if (PREM_KINDS.has(kind) || STRICT_KINDS.has(kind)) return "P1";
  return "P2";
}
// Console noise that is NOT an app defect: requests the harness deliberately blocks (fonts/tiles/geo hosts),
// and the browser's own "Failed to load resource" line for an API 4xx on a state that is SUPPOSED to 404
// (not-found / revoked link screens). A 5xx is never noise.
export function isConsoleNoise(text, url, expect4xx) {
  const t = String(text || ""); const u = String(url || "");
  if (/net::ERR_(FAILED|ABORTED|BLOCKED_BY_CLIENT|INTERNET_DISCONNECTED|NAME_NOT_RESOLVED)/.test(t)) return true;
  if (/fonts\.(googleapis|gstatic)|openstreetmap|overpass|arcgis|basemaps|tile\.|nominatim|\/api\/weather|\/api\/holemap/.test(u + " " + t)) return true;
  // STATS-CI: the audit aborts the satellite tile host on purpose; MapLibre reports each aborted tile as
  // "TypeError: Failed to fetch" with only its own bundle in the stack (no tile URL), so it is noise, not an app error.
  if (/TypeError: Failed to fetch/.test(t) && /maplibre-gl/.test(u + " " + t)) return true;
  if (/Failed to load resource: the server responded with a status of 4\d\d/.test(t)) return !!expect4xx;
  return false;
}

// Groups per-element findings into one register line per (route, kind, signature) so 40 identical chips do
// not read as 40 defects.
export function groupFindings(list) {
  const m = new Map();
  for (const f of list) {
    const k = `${f.route}|${f.kind}|${f.sig || ""}`;
    const g = m.get(k) || { ...f, combos: new Set(), count: 0 };
    g.count++; if (f.combo) g.combos.add(f.combo); m.set(k, g);
  }
  return [...m.values()].map((g) => ({ ...g, combos: [...g.combos] }));
}

// ---- the in-page audit (serialised into the page; must be self-contained) ----
export function inPageAudit(opts) {
  const W = innerWidth, H = innerHeight;
  const EM = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|(?=\p{Extended_Pictographic})[\u{1F000}-\u{1FAFF}]|[0-9#*]\uFE0F?\u20E3|\p{Regional_Indicator}/u;
  const out = { overflow: null, overlapI: [], overlapT: [], clipped: [], truncated: [], small: [], contrast: [], unknownBg: 0, emoji: [], fonts: {}, weights: {}, radii: {}, textCount: 0, interCount: 0, noClose: [], scrim: [], modal: false, deadEnd: null, safeArea: [], dupes: [] };
  // PREM — the iPhone safe-area insets the harness emulated, { top, bottom, left, right } in CSS px (see SAFE_INSETS)
  const SAFE = (opts && opts.safe) || null;
  const cssOf = (el) => getComputedStyle(el);
  const visible = (el) => { if (!el.isConnected) return false; const cs = cssOf(el); if (cs.visibility === "hidden" || cs.display === "none") return false; for (let n = el; n; n = n.parentElement) { const c = cssOf(n); if (Number(c.opacity) === 0) return false; if (n.tagName === "DETAILS" && !n.open && n !== el && el.closest("summary")?.parentElement !== n) return false; /* (only its own summary shows; one of a closed list inside it does not) */ } const r = el.getBoundingClientRect(); return r.width > 1.5 && r.height > 1.5; };
  const sig = (el) => { let s = el.tagName.toLowerCase(); const cl = [...el.classList].filter((c) => !/^(on|active|sel|selected|is-|open)$/.test(c)).slice(0, 2); if (cl.length) s += "." + cl.join("."); return s; };
  const label = (el) => (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || el.getAttribute("placeholder") || el.value || "").trim().replace(/\s+/g, " ").slice(0, 32);
  const inView = (r) => r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
  const related = (a, b) => a === b || a.contains(b) || b.contains(a);
  const topAt = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? document.elementFromPoint(x, y) : null);

  // 1. horizontal overflow of the PAGE (the whole viewport scrolls sideways / content is cut at the edge)
  const se = document.scrollingElement || document.documentElement;
  const sw = Math.max(se.scrollWidth, document.body ? document.body.scrollWidth : 0);
  if (sw > W + 1) {
    const culprits = [];
    for (const el of document.body.querySelectorAll("*")) {
      const r = el.getBoundingClientRect(); if (r.right <= W + 1 || r.width < 2 || !visible(el)) continue;
      let clipped = false; for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const c = cssOf(n); if (c.overflowX !== "visible" && n.getBoundingClientRect().right <= W + 1) { clipped = true; break; } }
      if (clipped || cssOf(el).position === "fixed") continue;
      if (culprits.some((c) => c.el.contains(el))) continue;
      culprits.push({ el, right: Math.round(r.right) });
      if (culprits.length >= 4) break;
    }
    out.overflow = { scrollWidth: sw, width: W, culprits: culprits.map((c) => `${sig(c.el)} right=${c.right}`) };
  }

  const clipOf = (el) => { const c = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }; for (let n = el; n && n !== document.body; n = n.parentElement) { const cs = cssOf(n); if (cs.overflowX !== "visible" || cs.overflowY !== "visible") { const r = n.getBoundingClientRect(); if (cs.overflowX !== "visible") { c.left = Math.max(c.left, r.left); c.right = Math.min(c.right, r.right); } if (cs.overflowY !== "visible") { c.top = Math.max(c.top, r.top); c.bottom = Math.min(c.bottom, r.bottom); } } } return c; };
  const paintClip = (el) => { const c = { left: -1e9, top: -1e9, right: 1e9, bottom: 1e9 }; if (cssOf(el).position === "fixed") return c; for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const cs = cssOf(n); if (cs.overflowX !== "visible" || cs.overflowY !== "visible") { const r = n.getBoundingClientRect(); if (cs.overflowX !== "visible") { c.left = Math.max(c.left, r.left); c.right = Math.min(c.right, r.right); } if (cs.overflowY !== "visible") { c.top = Math.max(c.top, r.top); c.bottom = Math.min(c.bottom, r.bottom); } } if (cs.position === "fixed") break; } return c; };
  // 2. interactive elements: overlap + tap targets
  const ISEL = 'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=tab],[role=link],[role=switch],[role=checkbox],[role=radio],[role=menuitem],[role=option],summary,[tabindex]:not([tabindex="-1"])';
  const inter = [];
  const layerOf = (el) => { for (let n = el; n && n !== document.body; n = n.parentElement) { const p = cssOf(n).position; if (p === "fixed" || p === "sticky") return n; } return null; };
  for (const el of document.querySelectorAll(ISEL)) {
    if (el.closest("[aria-hidden=true],[inert]") || el.disabled) continue;
    if (!visible(el)) continue; const r = el.getBoundingClientRect(); if (!inView(r)) continue;
    // A control is only where it PAINTS: `v` is its box cut by every scrolling / clipping ancestor. A row scrolled out
    // of a list box does not overlap the button drawn below that box, and is not under the home indicator either.
    // (A fixed-position layer is not clipped by the scrollers it sits inside in the DOM: a full-screen map opened from
    // a scrolling page paints over the whole viewport.)
    const cl = paintClip(el); const v = { left: Math.max(r.left, cl.left), right: Math.min(r.right, cl.right), top: Math.max(r.top, cl.top), bottom: Math.min(r.bottom, cl.bottom) }; v.width = v.right - v.left; v.height = v.bottom - v.top;
    if (v.width < 4 || v.height < 4) continue;
    // actionable = the element (or something inside it / its wrapping label) is what a tap would hit
    let hit = false; for (const [fx, fy] of [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75]]) { const t = topAt(v.left + v.width * fx, v.top + v.height * fy); if (t && (related(el, t) || (t.tagName === "LABEL" && t.contains(el)) || (el.labels && [...el.labels].includes(t)))) { hit = true; break; } }
    if (!hit) continue; inter.push({ el, r, v });
  }
  out.interCount = inter.length;
  for (let i = 0; i < inter.length; i++) for (let j = i + 1; j < inter.length; j++) {
    const a = inter[i], b = inter[j]; if (related(a.el, b.el)) continue;
    // Content scrolling beneath a fixed/sticky bar (tab bar, header) is normal: only compare elements in the same layer.
    if (layerOf(a.el) !== layerOf(b.el)) continue;
    const la = a.el.closest("label"), lb = b.el.closest("label"); if ((la && la.contains(b.el)) || (lb && lb.contains(a.el))) continue;
    const iw = Math.min(a.v.right, b.v.right) - Math.max(a.v.left, b.v.left), ih = Math.min(a.v.bottom, b.v.bottom) - Math.max(a.v.top, b.v.top);
    if (iw < 4 || ih < 4) continue;
    const t = topAt((Math.max(a.v.left, b.v.left) + Math.min(a.v.right, b.v.right)) / 2, (Math.max(a.v.top, b.v.top) + Math.min(a.v.bottom, b.v.bottom)) / 2);
    if (!t) continue;
    // A corner action laid entirely INSIDE a tappable card (e.g. a card's "hide" button) is a deliberate
    // nested-action pattern, not a broken layout: reported separately (P2), never as a P0 overlap.
    const inside = (x, y) => x.left >= y.left - 1 && x.right <= y.right + 1 && x.top >= y.top - 1 && x.bottom <= y.bottom + 1;
    if (inside(a.r, b.r) || inside(b.r, a.r)) { const [sm, bg] = inside(a.r, b.r) ? [a, b] : [b, a]; (out.nested = out.nested || []).push({ a: `${sig(sm.el)} "${label(sm.el)}"`, b: `${sig(bg.el)}`, sig: sig(sm.el) + " in " + sig(bg.el) }); continue; }
    out.overlapI.push({ a: `${sig(a.el)} "${label(a.el)}"`, b: `${sig(b.el)} "${label(b.el)}"`, w: Math.round(iw), h: Math.round(ih), sig: sig(a.el) + "|" + sig(b.el) });
    if (out.overlapI.length > 12) break;
  }
  for (const { el, r } of inter) {
    if (el.tagName === "A" && cssOf(el).display === "inline" && el.parentElement && /^(P|LI|SPAN|SMALL|DIV)$/.test(el.parentElement.tagName) && (el.parentElement.textContent || "").trim().length > (el.textContent || "").trim().length + 12) continue; // inline text link
    let w = r.width, h = r.height; const lab = el.closest("label"); if (lab) { const lr = lab.getBoundingClientRect(); w = Math.max(w, lr.width); h = Math.max(h, lr.height); }
    if (w >= 43.5 && h >= 43.5) continue;
    out.small.push({ sig: sig(el), label: label(el), w: Math.round(w), h: Math.round(h) });
  }

  // 2b. PREM — popups, dead ends, duplicate controls.
  // Every open popup (shared Sheet / Dialog, ask9, or a bespoke overlay) shows a visible, full-size X whose accessible
  // name is exactly "Close"; judged once, on the outermost popup.
  const POP = "[role=dialog],[role=alertdialog],[aria-modal=true],.modal > .sheet";
  const nameOf = (el) => (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ");
  for (const d of document.querySelectorAll(POP)) {
    if (!visible(d) || d.closest("[aria-hidden=true],[inert]")) continue;
    if (d.parentElement && d.parentElement.closest(POP)) continue;
    out.modal = true;
    const scope = d.matches(".sheet") && d.parentElement && d.parentElement.matches(".modal") ? d.parentElement : d;
    const x = [...scope.querySelectorAll("button,a[href],[role=button]")].find((b) => nameOf(b) === "Close" && visible(b));
    const xr = x ? x.getBoundingClientRect() : null;
    const title = (d.getAttribute("aria-label") || (d.querySelector("h1,h2,h3,.sheet-title") || {}).textContent || "").trim().slice(0, 40);
    if (!x || !inView(xr)) out.noClose.push({ sig: sig(d), label: title });
    else if (xr.width < 43.5 || xr.height < 43.5) out.noClose.push({ sig: sig(d) + " small-x", label: `${Math.round(xr.width)}x${Math.round(xr.height)}` });
    // ...and its scrim covers the whole screen: the page behind a popup is dimmed and cannot be tapped anywhere.
    let scrim = null; for (let n = d; n && n !== document.body; n = n.parentElement) if (cssOf(n).position === "fixed") scrim = n;
    if (scrim) { const q = scrim.getBoundingClientRect(); if (q.left > 1 || q.top > 1 || q.right < W - 1 || q.bottom < H - 1) out.scrim.push({ sig: sig(scrim), rect: [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)], view: [W, H] }); }
  }
  // A dead end: a settled screen with nothing in view the golfer can act on (no way forward, no way back).
  if (!inter.length) out.deadEnd = { text: (document.body.innerText || "").trim().replace(/\s+/g, " ").slice(0, 60) };
  // Two controls with the same name on one screen that are not rows of a list (the same action offered twice).
  {
    const rowOf = (el) => el.closest("li,tr,[role=row],[role=listitem],[class*=row],[class*=card],[class*=item],[class*=cell],[class*=chip]");
    const byName = new Map();
    for (const { el } of inter) { if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) continue; const nm = label(el).toLowerCase(); if (nm.length < 3) continue; (byName.get(nm) || byName.set(nm, []).get(nm)).push(el); }
    for (const [nm, els] of byName) { if (els.length < 2) continue; const rows = new Set(els.map(rowOf)); if (rows.size === els.length && !rows.has(null)) continue; if (out.dupes.length < 10) out.dupes.push({ sig: nm.slice(0, 40), label: nm.slice(0, 32), n: els.length, els: els.map(sig).join(",") }); }
  }

  // 3. text: emoji, overlap, clipping, contrast, type tallies
  const leaves = new Set(); const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const textBoxes = [];
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const s = n.nodeValue; if (!s || !s.trim()) continue; const el = n.parentElement; if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION)$/.test(el.tagName)) continue;
    if (!visible(el)) continue;
    const cs0 = cssOf(el); if (cs0.clip === "rect(0px, 0px, 0px, 0px)" || cs0.clipPath === "inset(50%)") continue;
    if (EM.test(s) && out.emoji.length < 10) out.emoji.push({ sig: sig(el), text: s.trim().slice(0, 40) });
    leaves.add(el);
    const rg = document.createRange(); rg.selectNodeContents(n); const clip = clipOf(el);
    for (const r0 of rg.getClientRects()) {
      // a text run is only visible inside its overflow-clipping ancestors (ellipsis/scroll boxes)
      const rr = { left: Math.max(r0.left, clip.left), right: Math.min(r0.right, clip.right), top: Math.max(r0.top, clip.top), bottom: Math.min(r0.bottom, clip.bottom) }; rr.width = rr.right - rr.left; rr.height = rr.bottom - rr.top;
      if (rr.width < 2 || rr.height < 2 || !inView(rr)) continue; textBoxes.push({ el, r: rr }); if (textBoxes.length > 900) break;
    }
  }
  for (const el of document.querySelectorAll("[title],[placeholder],[aria-label],img[alt]")) { const v = [el.getAttribute("title"), el.getAttribute("placeholder"), el.getAttribute("aria-label"), el.getAttribute("alt")].filter(Boolean).join(" "); if (EM.test(v) && out.emoji.length < 10 && visible(el)) out.emoji.push({ sig: sig(el), text: v.slice(0, 40), attr: true }); }
  // text overlap: boxes of unrelated elements that intersect, where the topmost element at the overlap is one of them
  const visibleBox = (b) => { const t = topAt(b.r.left + b.r.width / 2, b.r.top + b.r.height / 2); return t && (related(t, b.el) || b.el.contains(t)); };
  const tb = textBoxes.filter(visibleBox);
  for (let i = 0; i < tb.length && out.overlapT.length < 10; i++) for (let j = i + 1; j < tb.length; j++) {
    const a = tb[i], b = tb[j]; if (related(a.el, b.el)) continue;
    const iw = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), ih = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (iw < 3 || ih < 3) continue; const small = Math.min(a.r.width * a.r.height, b.r.width * b.r.height); if (iw * ih < small * 0.2) continue;
    out.overlapT.push({ a: `${sig(a.el)} "${(a.el.textContent || "").trim().slice(0, 20)}"`, b: `${sig(b.el)} "${(b.el.textContent || "").trim().slice(0, 20)}"`, sig: sig(a.el) + "|" + sig(b.el) });
    if (out.overlapT.length >= 10) break;
  }
  out.textCount = leaves.size;
  const parseC = (c) => { const s = String(c || ""); if (!s || s === "transparent") return { r: 0, g: 0, b: 0, a: 0 }; const m = (s.match(/-?[\d.]+%?/g) || []).map((x) => (x.endsWith("%") ? Number(x.slice(0, -1)) / 100 : Number(x))); if (/^color\(srgb/.test(s)) return { r: m[0] * 255, g: m[1] * 255, b: m[2] * 255, a: m[3] == null ? 1 : m[3] }; return { r: m[0], g: m[1], b: m[2], a: m[3] == null ? 1 : m[3] }; };
  const ov = (f, b) => { const a = f.a + b.a * (1 - f.a); const mix = (x, y) => (x * f.a + y * b.a * (1 - f.a)) / (a || 1); return { r: mix(f.r, b.r), g: mix(f.g, b.g), b: mix(f.b, b.b), a }; };
  const ch = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c) => 0.2126 * ch(c.r) + 0.7152 * ch(c.g) + 0.0722 * ch(c.b);
  const ratio = (f, b) => { const x = ov(f, b); const L1 = lum(x), L2 = lum(b); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  // Effective background candidates: walk up collecting colour + gradient layers until an opaque one; a
  // gradient contributes each of its colour stops (worst case is reported). Photos/maps => unknown.
  const bgCandidates = (el) => {
    const layers = []; let opaque = false, unknown = false;
    for (let n = el; n; n = n.parentElement) {
      const c = cssOf(n); const bi = c.backgroundImage;
      if (n.tagName === "CANVAS" || n.classList.contains("maplibregl-map") || n.classList.contains("maplibregl-canvas-container")) { unknown = true; break; }
      if (bi && bi !== "none") {
        if (/url\(/.test(bi) && !/gradient/.test(bi)) { unknown = true; break; }
        const stops = (bi.match(/rgba?\([^)]*\)|color\([^)]*\)/g) || []).map(parseC);
        if (stops.length) { layers.push({ stops }); if (stops.every((s) => s.a >= 0.99)) { opaque = true; break; } }
      }
      const p = parseC(c.backgroundColor); if (p.a > 0) { layers.push({ stops: [p] }); if (p.a >= 0.99) { opaque = true; break; } }
    }
    // No opaque layer in the element's own ancestry (e.g. the page colour comes from a fixed pseudo-element or
    // the canvas): the backdrop cannot be known from the DOM, so do not guess white — count it as unknown.
    if (unknown || !opaque) return null;
    let cands = [];
    for (let i = layers.length - 1; i >= 0; i--) { const L = layers[i]; const next = []; const base = cands.length ? cands : [{ r: 0, g: 0, b: 0, a: 0 }]; for (const b of base) for (const s of L.stops) next.push(b.a ? ov(s, b) : s); next.sort((x, y) => lum(x) - lum(y)); cands = next.length > 2 ? [next[0], next[next.length - 1]] : next; }
    return cands.length ? cands : [{ r: 255, g: 255, b: 255, a: 1 }];
  };
  for (const el of leaves) {
    const cs = cssOf(el); const px = parseFloat(cs.fontSize) || 0; const wt = Number(cs.fontWeight) || 400;
    out.fonts[Math.round(px * 2) / 2] = (out.fonts[Math.round(px * 2) / 2] || 0) + 1; out.weights[wt] = (out.weights[wt] || 0) + 1;
    const r = el.getBoundingClientRect(); const own = [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join("").trim();
    // clipping (horizontal): content wider than the box on a non-visible overflow without an ellipsis intent
    if (!/^(INPUT|SELECT|BUTTON)$/.test(el.tagName) || el.tagName === "BUTTON") {
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && cs.overflowX !== "visible") {
        // PREM — a cut-off NUMBER (score, yardage, handicap, total) is never acceptable: a golfer reads "10" for "108".
        if (cs.textOverflow === "ellipsis") { if (out.truncated.length < 30) out.truncated.push({ sig: sig(el), text: own.slice(0, 30), num: /\d/.test(own) }); }
        else if (out.clipped.length < 30) out.clipped.push({ sig: sig(el), text: own.slice(0, 30), axis: "x", sw: el.scrollWidth, cw: el.clientWidth });
      } else if (el.scrollHeight > el.clientHeight + 3 && el.clientHeight > 0 && cs.overflowY === "hidden" && cs.webkitLineClamp === "none" && !/ellipsis/.test(cs.textOverflow) && out.clipped.length < 30) {
        out.clipped.push({ sig: sig(el), text: own.slice(0, 30), axis: "y", sh: el.scrollHeight, ch: el.clientHeight });
      }
    }
    // contrast for small text in the viewport
    if (!inView(r) || !own) continue;
    if (el.closest(":disabled,[aria-disabled=true]")) continue; // WCAG 1.4.3 exempts inactive controls
    // Large text needs 3:1 (WCAG 1.4.3). A large NUMBER is a primary figure a golfer reads at arm's length in sun
    // (a score, an index, a distance): it is held to the small-text 4.5:1 so it never relies on its size alone.
    const large = px >= 24 || (px >= 18.66 && wt >= 700); const number = large && /\d/.test(own);
    const need = large && !number ? 3 : 4.5;
    const bgs = bgCandidates(el); if (!bgs) { out.unknownBg++; continue; }
    let op = 1; for (let n = el; n; n = n.parentElement) op *= Number(cssOf(n).opacity) || 1;
    const fg = parseC(cs.color); fg.a *= op;
    const worst = Math.min(...bgs.map((b) => ratio(fg, b)));
    if (worst < need && out.contrast.length < 40) out.contrast.push({ sig: sig(el), text: own.slice(0, 24), ratio: Math.round(worst * 100) / 100, px, color: cs.color, need, number });
  }
  // A number typed into a field must be readable in that field: a value wider than its box is a number the golfer
  // cannot check (three number fields across a narrow sheet at a larger text size cut "108" to "1(").
  for (const el of document.querySelectorAll("input")) {
    if (!visible(el) || !/^(text|number|tel|)$/.test(el.type || "") || !/^[\d.+\-]+$/.test(el.value || "")) continue;
    const r = el.getBoundingClientRect(); if (!inView(r)) continue;
    if (el.scrollWidth > el.clientWidth + 1) out.truncated.push({ sig: sig(el) + "[value]", text: el.value.slice(0, 30), num: true });
  }
  // PREM — safe areas (iPhone notch / rounded corners / home indicator; the harness emulates the insets). A control
  // or a line of text must not sit inside them: always for fixed/sticky layers, and for flowing content when the
  // golfer cannot scroll it clear (top band at scroll 0, bottom band at the end of the scroll).
  if (SAFE) {
    const S = SAFE;
    // can the golfer scroll this element clear of the band? (any scroller around it, the page included, with room left)
    const room = (el, dir, stopAt) => { for (let n = el.parentElement; n && n !== stopAt; n = n.parentElement) { const isDoc = n === document.body || n === document.documentElement; const box = isDoc ? se : n; if (!isDoc && !/(auto|scroll)/.test(cssOf(n).overflowY)) continue; const max = box.scrollHeight - (isDoc ? H : box.clientHeight); if (max < 8) continue; if (dir === "top" ? box.scrollTop > 1 : box.scrollTop < max - 1) return true; } return false; };
    // pinned to the viewport's top/bottom: fixed, or sticky on the vertical axis (a sticky-left table column still scrolls away)
    const pinned = (el) => { for (let n = el; n && n !== document.body; n = n.parentElement) { const c = cssOf(n); if (c.position === "fixed" || (c.position === "sticky" && (c.top !== "auto" || c.bottom !== "auto"))) return n; } return null; };
    const judge = (el, r, what) => {
      if (out.safeArea.length >= 20) return; if (el.matches("canvas.maplibregl-canvas") && r.left <= 0 && r.right >= W) return; // the map itself runs edge to edge on purpose; every control on it is still checked
      const layer = pinned(el); const stop = layer ? layer.parentElement : null;
      const top = S.top && r.top < S.top - 1 && r.bottom > 2, bot = S.bottom && r.bottom > H - S.bottom + 1 && r.top < H - 2, lft = S.left && r.left < S.left - 1 && r.right > 2, rgt = S.right && r.right > W - S.right + 1 && r.left < W - 2;
      let edge = "";
      if (top && !room(el, "top", stop)) edge = "top";
      else if (bot && !room(el, "bottom", stop)) edge = "bottom";
      else if (lft) edge = "left"; else if (rgt) edge = "right";
      if (edge && !out.safeArea.some((x) => x.sig === sig(el) + "@" + edge)) out.safeArea.push({ sig: sig(el) + "@" + edge, what, edge, label: label(el), box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
    };
    for (const { el, v } of inter) judge(el, v, "control");
    for (const b of tb) judge(b.el, b.r, "text");
  }

  // radii of surfaces that draw something (cards, buttons, chips)
  for (const el of document.querySelectorAll("body *")) {
    const cs = cssOf(el); if (cs.borderTopLeftRadius === "0px") continue; const r = el.getBoundingClientRect(); if (r.width < 20 || r.height < 16 || !inView(r)) continue;
    if (cs.backgroundColor === "rgba(0, 0, 0, 0)" && cs.backgroundImage === "none" && cs.borderTopWidth === "0px") continue;
    const v = Math.round(parseFloat(cs.borderTopLeftRadius)); const k = v >= Math.min(r.width, r.height) / 2 - 1 ? 999 : v; out.radii[k] = (out.radii[k] || 0) + 1;
  }
  return out;
}
