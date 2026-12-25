// Shared clipping probe (page-side) for the P12E label gate. Returns a list of clipped labels in `root`.
//  * an HTML element whose own text is cut by its own box (overflow hidden/clip, scrollWidth > clientWidth or
//    scrollHeight > clientHeight), or whose text box leaves a clipping ancestor;
//  * an SVG <text> whose rendered box leaves its <svg> viewport;
//  * anything that sticks out of the viewport horizontally.
export function clipProbe(sel) {
  const out = [];
  const roots = [...document.querySelectorAll(sel)];
  const vis = (e) => { const s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  // .scard-nm: the scorecard grid's name column is cut by design and discloses the full name on tap (asserted by the
  // caller); everything else in the grid is checked.
  const srOnly = (e) => !!e.closest(".sr-only, [hidden], [aria-hidden='true'], .scard-nm");
  const name = (e) => `${e.tagName.toLowerCase()}.${String(e.getAttribute("class") || "").split(" ").filter(Boolean).join(".")} "${(e.textContent || "").trim().slice(0, 40)}"`;
  const vw = document.documentElement.clientWidth;
  for (const root of roots) {
    const all = [root, ...root.querySelectorAll("*")];
    for (const e of all) {
      if (srOnly(e) || !vis(e)) continue;
      if (e instanceof SVGTextElement) {
        const svg = e.ownerSVGElement; const b = e.getBoundingClientRect(), s = svg.getBoundingClientRect();
        if (b.left < s.left - 0.5 || b.right > s.right + 0.5 || b.top < s.top - 0.5 || b.bottom > s.bottom + 0.5) out.push({ kind: "svg-text-outside", el: name(e), by: [Math.round(s.left - b.left), Math.round(b.right - s.right), Math.round(s.top - b.top), Math.round(b.bottom - s.bottom)] });
        continue;
      }
      if (e instanceof SVGElement) continue;
      const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!ownText) continue;
      const cs = getComputedStyle(e);
      const clipsX = /hidden|clip/.test(cs.overflowX), clipsY = /hidden|clip/.test(cs.overflowY);
      if (clipsX && e.scrollWidth > e.clientWidth + 1) out.push({ kind: "text-cut-x", el: name(e), by: e.scrollWidth - e.clientWidth });
      if (clipsY && e.scrollHeight > e.clientHeight + 1) out.push({ kind: "text-cut-y", el: name(e), by: e.scrollHeight - e.clientHeight });
      // the text's own rendered box against every clipping ancestor and the viewport
      const rg = document.createRange(); rg.selectNodeContents(e); const tb = rg.getBoundingClientRect();
      if (tb.width === 0) continue;
      if (tb.right > vw + 1 || tb.left < -1) out.push({ kind: "outside-viewport", el: name(e), by: Math.round(Math.max(tb.right - vw, -tb.left)) });
      for (let a = e.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const as = getComputedStyle(a); if (!/hidden|clip/.test(as.overflowX) && !/hidden|clip/.test(as.overflowY)) continue;
        const ar = a.getBoundingClientRect();
        if (/hidden|clip/.test(as.overflowX) && (tb.right > ar.right + 1 || tb.left < ar.left - 1)) { out.push({ kind: "cut-by-ancestor-x", el: name(e), anc: name(a).slice(0, 50), by: Math.round(Math.max(tb.right - ar.right, ar.left - tb.left)) }); break; }
        if (/hidden|clip/.test(as.overflowY) && (tb.bottom > ar.bottom + 1 || tb.top < ar.top - 1)) { out.push({ kind: "cut-by-ancestor-y", el: name(e), anc: name(a).slice(0, 50), by: Math.round(Math.max(tb.bottom - ar.bottom, ar.top - tb.top)) }); break; }
      }
    }
  }
  return out;
}
// Text-only zoom (what iOS "Larger text" / Safari text zoom does to a px-sized page): every HTML element's own font
// size is multiplied; layout boxes are not scaled.
export function largeText(f) {
  const seen = new WeakSet();
  const apply = () => { for (const e of document.querySelectorAll("body *")) { if (seen.has(e) || e instanceof SVGElement) continue; seen.add(e); e.dataset.fs0 = getComputedStyle(e).fontSize; } for (const e of document.querySelectorAll("body [data-fs0]")) e.style.fontSize = (parseFloat(e.dataset.fs0) * f) + "px"; };
  apply(); new MutationObserver(() => apply()).observe(document.body, { childList: true, subtree: true });
}
