// PREMIUM (operations) — the in-page rules added by ux/prem_ops_app_test.mjs on top of ux/premium_checks.mjs.
// `opsAudit` is serialised into the page by Playwright, so it must stay self-contained.
//   safe-area      a control under the notch, the home indicator or a landscape side inset (the phone is emulated
//                  WITH its insets, so env(safe-area-inset-*) resolves to real numbers)
//   popup-no-close an open popup without a visible control named "Close"
//   popup-scrim    a popup whose scrim does not cover the whole screen, or a centred dialog that is not centred
//   dead-end       a screen with no enabled control at all
//   raw-id         visible text that shows an internal account id
//   dup-control    two visible controls with the same name that are not rows of a list (reported, not gated)
export const OPS_FAIL_KINDS = new Set(["safe-area", "popup-no-close", "popup-scrim", "dead-end", "raw-id"]);

export function opsAudit(opts) {
  const o = opts || {}; const W = window.innerWidth, H = window.innerHeight; const out = [];
  const vis = (e) => { if (!e || !e.isConnected) return false; const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; if (r.bottom <= 0 || r.right <= 0 || r.top >= H || r.left >= W) return false;
    for (let n = e; n && n !== document.documentElement; n = n.parentElement) { const c = getComputedStyle(n); if (c.display === "none" || c.visibility === "hidden" || Number(c.opacity) === 0) return false; if (n.tagName === "DETAILS" && !n.open && n !== e && e.closest("summary")?.parentElement !== n) return false; /* inside a closed list: only its own summary shows */ } return true; };
  const sig = (e) => { const cls = typeof e.className === "string" ? e.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".") : ""; return e.tagName.toLowerCase() + (cls ? "." + cls : "") + (e.getAttribute("data-testid") ? `[${e.getAttribute("data-testid")}]` : ""); };
  const name = (e) => (e.getAttribute("aria-label") || e.innerText || e.getAttribute("title") || e.value || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const ins = o.inset;
  const inter = [...document.querySelectorAll('a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"]')].filter(vis);
  // the topmost element at a point decides whether a control is really reachable there
  const onTop = (e, x, y) => { const t = document.elementFromPoint(Math.max(0, Math.min(W - 1, x)), Math.max(0, Math.min(H - 1, y))); return !!t && (t === e || e.contains(t) || t.contains(e)); };
  // A control is PINNED when it does not move with the content: a fixed / sticky ancestor is met before any scroller.
  const scrollerOf = (e) => { for (let n = e.parentElement; n && n !== document.documentElement && n !== document.body; n = n.parentElement) { const c = getComputedStyle(n); if (/(auto|scroll)/.test(c.overflowY) && n.scrollHeight > n.clientHeight + 1) return n; } return null; };
  const hscroller = (e) => { for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) { const c = getComputedStyle(n); if (/(auto|scroll)/.test(c.overflowX) && n.scrollWidth > n.clientWidth + 1) return n; } return null; };
  const pinned = (e) => { for (let n = e; n && n !== document.documentElement; n = n.parentElement) { const c = getComputedStyle(n); if (c.position === "fixed" || c.position === "sticky") return true; if (n !== e && /(auto|scroll)/.test(c.overflowY) && n.scrollHeight > n.clientHeight + 1) return false; } return false; };

  // ---- safe area
  const rectOf = (r) => [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
  if (ins) {
    const docEl = document.scrollingElement || document.documentElement;
    for (const e of inter) {
      const r = e.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2; if (!onTop(e, cx, cy)) continue;
      const sc = scrollerOf(e); const atTop = sc ? sc.scrollTop === 0 && sc.getBoundingClientRect().top < ins.top : docEl.scrollTop === 0;
      let where = "";
      if (ins.top && r.top < ins.top - 1 && (pinned(e) || (atTop && !sc))) where = `top (${Math.round(r.top)} < ${ins.top})`;
      else if (ins.bottom && r.bottom > H - ins.bottom + 1 && pinned(e)) where = `bottom (${Math.round(H - r.bottom)} < ${ins.bottom})`;
      else if (hscroller(e)) where = ""; // a chip in a sideways strip scrolls clear of the inset
      else if (ins.left && r.left < ins.left - 1) where = `left (${Math.round(r.left)} < ${ins.left})`;
      else if (ins.right && r.right > W - ins.right + 1) where = `right (${Math.round(W - r.right)} < ${ins.right})`;
      if (where) out.push({ kind: "safe-area", sig: sig(e), text: name(e), where, rect: rectOf(r) });
    }
    // the END of every scroller: scrolled all the way down, its last control must clear the home indicator
    if (ins.bottom) {
      const scs = new Set([docEl]); for (const e of inter) { const sc = scrollerOf(e); if (sc) scs.add(sc); }
      for (const sc of scs) {
        const keep = sc.scrollTop; sc.scrollTop = sc.scrollHeight;
        if (sc.scrollTop !== keep || sc === docEl) for (const e of inter) {
          if (sc !== docEl && !sc.contains(e)) continue; if (sc === docEl && (scrollerOf(e) || pinned(e))) continue;
          const r = e.getBoundingClientRect(); if (r.bottom <= H - ins.bottom + 1 || r.top >= H) continue; if (!onTop(e, r.left + r.width / 2, Math.min(H - 1, r.bottom - 2))) continue;
          out.push({ kind: "safe-area", sig: sig(e), text: name(e), where: `bottom at the end of the scroll (${Math.round(H - r.bottom)} < ${ins.bottom})`, rect: rectOf(r) });
        }
        sc.scrollTop = keep;
      }
    }
  }

  // ---- popups have a visible Close
  const pops = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')].filter(vis);
  for (const p of pops) {
    const closes = [...p.querySelectorAll("button, [role=button], a")].filter((b) => vis(b) && /^close\b/i.test(name(b)));
    if (!closes.length) out.push({ kind: "popup-no-close", sig: sig(p), text: (p.getAttribute("aria-label") || p.innerText || "").replace(/\s+/g, " ").slice(0, 60) });
    // the scrim is the nearest fixed ancestor; a panel that is itself fixed (a drawer) has its scrim elsewhere
    if (getComputedStyle(p).position !== "fixed") { let sc = null; for (let n = p.parentElement; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === "fixed") { sc = n; break; }
      if (sc) { const r = sc.getBoundingClientRect(), pr = p.getBoundingClientRect();
        if (r.width < W - 2 || r.height < H * 0.9) out.push({ kind: "popup-scrim", sig: sig(sc), text: `scrim ${Math.round(r.width)}x${Math.round(r.height)} on a ${W}x${H} screen` });
        else if (pr.left > 1 && pr.right < W - 1 && Math.abs((pr.left + pr.width / 2) - W / 2) > Math.max(4, ((ins && (ins.left + ins.right)) || 0))) out.push({ kind: "popup-scrim", sig: sig(p), text: `panel centre ${Math.round(pr.left + pr.width / 2)} on a ${W}px screen` }); } }
  }

  // ---- dead end
  const live = inter.filter((e) => !e.disabled && e.getAttribute("aria-disabled") !== "true");
  if (!live.length && !o.kiosk) out.push({ kind: "dead-end", sig: "page", text: (document.body.innerText || "").replace(/\s+/g, " ").slice(0, 80) });

  // ---- raw internal ids
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const idRes = (o.ids || []).filter(Boolean).map((id) => String(id).slice(0, 8)); // the first characters are enough to recognise one
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const t = (n.nodeValue || "").trim(); if (!t || !n.parentElement || !vis(n.parentElement)) continue;
    if (idRes.some((p) => t.includes(p))) out.push({ kind: "raw-id", sig: sig(n.parentElement), text: t.slice(0, 60) });
  }

  // ---- duplicate controls (same name, not siblings in a list)
  const seen = new Map();
  for (const e of live) { const nm = name(e); if (!nm || nm.length < 3 || e.tagName === "INPUT" || e.tagName === "SELECT") continue; const k = nm.toLowerCase(); (seen.get(k) || seen.set(k, []).get(k)).push(e); }
  for (const [k, els] of seen) { if (els.length < 2) continue; const parents = new Set(els.map((e) => e.closest("li, tr, .cm-roster, .cm-row, .cda-row, [data-row]") || e.parentElement?.parentElement)); if (parents.size === els.length && els.every((e) => e.closest("li, tr, .cm-roster, .cm-row, .cda-row, [data-row]"))) continue;
    out.push({ kind: "dup-control", sig: sig(els[0]) + "|" + sig(els[1]), text: k, n: els.length }); }

  return { findings: out, inter: inter.length, cls: Math.round(((window.__po && window.__po.cls) || 0) * 1000) / 1000 };
}
