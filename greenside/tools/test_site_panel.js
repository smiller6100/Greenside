/* The TEST SITE label and checklist. Added only to the test site's page by tools/test_site.mjs stamp; the app's own files
   are not touched, and none of this exists on the live site. It watches (errors, connection) and never changes a request.
   It is a panel over the app, not a page of its own: the app's offline copy keeps whatever page was opened last. */
(function () {
  "use strict";
  var D = /*DATA*/null, KEY = "gs2test:results", LOG = "gs2test:errors", Y = "gs2test:last";
  var get = function (k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } }, put = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* the report still works */ } };
  // no addresses, account ids, long keys or link secrets
  var clean = function (s) { return String(s == null ? "" : s).replace(/\S+@\S+/g, "[email]").replace(/https?:\/\/[^\s)]+/g, function (u) { return u.replace(/^https?:\/\/[^/]+/, "").replace(/[?#].*$/, ""); }).replace(/[A-Za-z0-9_\-.]{12,}/g, function (w) { return /^[A-Za-z]+$/.test(w) || /\.(js|css|png|svg)$/.test(w) ? w : "[id]"; }).slice(0, 180); };
  var note = function (what) { var l = get(LOG, []); l.push(new Date().toISOString().slice(11, 19) + " " + clean(what)); put(LOG, l.slice(-15)); };
  addEventListener("error", function (e) { if (e.message) note("error: " + e.message + (e.filename ? " (" + (e.filename.split(/[?#]/)[0].split("/").pop() || "page") + ":" + e.lineno + ")" : "")); });
  addEventListener("unhandledrejection", function (e) { note("unhandled: " + (e.reason && e.reason.message || e.reason)); });
  addEventListener("offline", function () { note("signal lost"); }); addEventListener("online", function () { note("signal back"); });
  try { new PerformanceObserver(function (l) { l.getEntries().forEach(function (r) { if (r.responseStatus >= 400 && /\/api\//.test(r.name)) note("answer " + r.responseStatus + " " + r.name.replace(/\/[A-Za-z0-9_-]{4,}(?=\/|$)/g, function (m) { return /^\/[a-z-]+$/.test(m) ? m : "/[id]"; })); }); }).observe({ type: "resource", buffered: true }); } catch (e) { /* not on this iPhone version */ }

  // waiting changes: how many, never what they are
  function waiting() {
    return new Promise(function (res) {
      var t = setTimeout(function () { res("storage did not answer"); }, 3000), end = function (v) { clearTimeout(t); res(v); };
      try {
        (indexedDB.databases ? indexedDB.databases() : Promise.resolve([{ name: "gss-outbox" }])).then(function (l) {
          if (!l.some(function (d) { return d.name === "gss-outbox"; })) return end("none");
          var q = indexedDB.open("gss-outbox"); q.onerror = function () { end("storage could not be read"); };
          q.onsuccess = function () { try { var a = q.result.transaction("kv").objectStore("kv").getAll(); a.onerror = function () { end("storage could not be read"); };
            a.onsuccess = function () { q.result.close(); var o = a.result.filter(function (e) { return e && e.opId; }); end(o.filter(function (e) { return !e.acked && !e.conflict && !e.rejected; }).length + " waiting, " + o.filter(function (e) { return e.conflict || e.rejected; }).length + " to review"); }; } catch (e) { end("storage could not be read"); } };
        }, function () { end("storage could not be read"); });
      } catch (e) { end("storage could not be read"); }
    });
  }
  function details() {
    var p = document.createElement("div"); p.style.cssText = "position:fixed;visibility:hidden;font:-apple-system-body;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)"; document.body.appendChild(p);
    var c = getComputedStyle(p), text = c.fontSize, safe = c.paddingTop + " / " + c.paddingBottom; p.remove();
    var sw = navigator.serviceWorker && navigator.serviceWorker.controller, home = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    return waiting().then(function (w) { return [
      "Build: " + D.sha, "Screen open: " + ((/^#\/[a-z]+/.exec(location.hash) || ["home"])[0]),
      "Opened from: " + (home ? "Home Screen icon" : "Safari or another browser"), "iPhone says: " + navigator.userAgent.replace(/^Mozilla\/5\.0 /, ""),
      "Size: " + innerWidth + " x " + innerHeight + " at " + devicePixelRatio + "x, edges " + safe, "Text size: " + text,
      "Signal: " + (navigator.onLine ? "yes" : "no"), "Offline copy: " + (sw ? "ready" : "not ready"), "Changes on the phone: " + w,
      "Recent errors:" + (get(LOG, []).length ? "" : " none")].concat(get(LOG, []).map(function (x) { return "  " + x; })).join("\n"); });
  }
  // An iPhone opens its share sheet only straight from a tap, so the details are gathered beforehand.
  var ready = "", prepare = function () { details().then(function (d) { ready = d; }, function () { ready = "(no details: this phone refused)"; }); };
  function send(text, btn) {
    var copied = function () { btn.textContent = "Copied. Paste it to Claude"; }, byHand = function () { var a = root.querySelector("#out"); a.hidden = false; a.value = text; a.focus(); a.select(); btn.textContent = "Copy the text below"; };
    var copy = function () { try { navigator.clipboard.writeText(text).then(copied, byHand); } catch (e) { byHand(); } };
    if (navigator.share) navigator.share({ text: text }).then(function () { btn.textContent = "Sent"; }, function (e) { if (!e || e.name !== "AbortError") copy(); }); else copy();
  }

  var host, root, el = function (t, o, kids) { var n = document.createElement(t); Object.keys(o || {}).forEach(function (k) { if (k === "text") n.textContent = o[k]; else if (k === "on") n.onclick = o[k]; else n.setAttribute(k, o[k]); }); (kids || []).forEach(function (c) { if (c) n.appendChild(c); }); return n; };
  var CSS = ":host{all:initial}*{box-sizing:border-box}#tab{position:fixed;z-index:2147483646;left:0;top:46%;margin:0;min-height:0;transform:rotate(180deg);writing-mode:vertical-rl;background:#8A4B00;color:#fff;border:0;border-radius:8px 0 0 8px;padding:10px 3px;font:700 11px/14px -apple-system,system-ui,sans-serif;letter-spacing:.04em;white-space:nowrap}" +
    "#p{position:fixed;z-index:2147483647;inset:0;background:#F5F6F9;color:#142640;font:17px/1.45 -apple-system,system-ui,sans-serif;overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:calc(env(safe-area-inset-top,0px) + 12px) max(16px,env(safe-area-inset-right,0px)) calc(env(safe-area-inset-bottom,0px) + 32px) max(16px,env(safe-area-inset-left,0px))}" +
    "#p[hidden]{display:none}h1{font-size:24px;margin:0 56px 4px 0}h2{font-size:20px;margin:28px 0 4px}p{margin:4px 0 10px}ol,ul{margin:6px 0 10px;padding-left:22px}.c{background:#fff;border:1px solid #C9D1DC;border-radius:12px;padding:14px;margin:12px 0}.c h3{font-size:18px;margin:0 0 6px}.r{font-weight:700}.s{font-size:15px;color:#44536A}" +
    "button{font:600 17px/1.2 -apple-system,system-ui,sans-serif;min-height:46px;padding:10px 16px;border-radius:10px;border:1px solid #142640;background:#fff;color:#142640;margin:8px 8px 0 0}.go{background:#142640;color:#fff}.on-pass{background:#1D6B3A;border-color:#1D6B3A;color:#fff}.on-bad{background:#A32626;border-color:#A32626;color:#fff}#x{position:absolute;right:12px;top:calc(env(safe-area-inset-top,0px) + 8px);margin:0}#out{width:100%;height:160px;font-size:16px;margin-top:10px}";
  function go(key) { var h = D.links[key]; if (!h) return; shut(); if (location.hash === h) location.reload(); else location.hash = h; }
  function shut() { root.querySelector("#p").hidden = true; }
  function step(s) {
    var r = get(KEY, {}), v = r[s.n], box = el("div", { "class": "c", id: "s" + s.n });
    var mark = function (x) { return function () { var a = get(KEY, {}); a[s.n] = a[s.n] === x ? undefined : x; put(KEY, a); put(Y, s.n); box.replaceWith(step(s)); tally(); prepare(); }; };
    var waits = D.waits.indexOf(s.n) >= 0, links = waits ? [] : s.links || (s.open && D.links[s.open] ? [["Open it", s.open]] : []);
    [el("h3", { text: s.n + ". " + s.title }), waits && el("p", { "class": "r", text: "Waits for the test site password. Skip it for now." }), el("ol", {}, s.do.map(function (d) { return el("li", { text: d }); })),
      el("p", {}, [el("span", { "class": "r", text: "Should happen: " }), document.createTextNode(s.expect)]), el("p", {}, [el("span", { "class": "r", text: "It fails if: " }), document.createTextNode(s.fail)])]
      .concat(links.map(function (l) { return el("button", { "class": "go", text: l[0], on: function () { put(Y, s.n); go(l[1]); } }); }),
        [el("div", {}, [el("button", { "class": v === "pass" ? "on-pass" : "", "aria-pressed": String(v === "pass"), text: "Passed", on: mark("pass") }), el("button", { "class": v === "bad" ? "on-bad" : "", "aria-pressed": String(v === "bad"), text: "Problem", on: mark("bad") })]),
          v === "bad" && el("div", {}, [el("p", { "class": "s", text: "1. Close this list and take a screenshot of the problem (side button and volume up). 2. Come back and send the report. 3. Send the screenshot too." }), el("button", { "class": "go", text: "Send report", on: function (e) { send("GS2 test, step " + s.n + " (" + s.title + "): PROBLEM\n\n" + ready, e.target); } })])])
      .forEach(function (n) { if (n) box.appendChild(n); });
    return box;
  }
  function tally() { var r = get(KEY, {}), f = function (m, x) { return D.steps.filter(function (s) { return s.must === m && r[s.n] === x; }).length; }, t = function (m) { return D.steps.filter(function (s) { return s.must === m; }).length; };
    root.querySelector("#t").textContent = "Must pass: " + f(true, "pass") + " of " + t(true) + ". Extra: " + f(false, "pass") + " of " + t(false) + ". Problems: " + (f(true, "bad") + f(false, "bad")) + "."; }
  function results() { var r = get(KEY, {}), l = function (x) { return D.steps.filter(function (s) { return r[s.n] === x; }).map(function (s) { return s.n; }).join(", ") || "none"; };
    return "GS2 test results\nPassed: " + l("pass") + "\nProblems: " + l("bad") + "\nNot done: " + (D.steps.filter(function (s) { return !r[s.n]; }).map(function (s) { return s.n; }).join(", ") || "none"); }
  function open() {
    var p = root.querySelector("#p"); p.textContent = ""; p.hidden = false;
    [el("button", { id: "x", "aria-label": "Close", text: "Close", on: shut }), el("h1", { text: "GS2 test checklist" }), el("p", { id: "t", "class": "s", "aria-live": "polite" }), el("p", { text: "This is the test site. Nothing here can reach the live app." }),
      el("details", { "class": "c" }, [el("summary", { "class": "r", text: "Get ready" }), el("ol", {}, D.setup.map(function (s) { return el("li", { text: s }); }))]),
      el("h2", { text: "Must pass" }), el("p", { "class": "s", text: "The release stops if one of these fails." })].concat(D.steps.filter(function (s) { return s.must; }).map(step),
      [el("h2", { text: "Extra checks" }), el("p", { "class": "s", text: "A problem here is recorded and judged. It does not stop the release by itself, unless a score is lost or wrong." })], D.steps.filter(function (s) { return !s.must; }).map(step),
      [el("button", { "class": "go", text: "Send all results", on: function (e) { send(results() + "\n\n" + ready, e.target); } }), el("textarea", { id: "out", hidden: "", readonly: "", "aria-label": "Report text" })]).forEach(function (n) { p.appendChild(n); });
    tally(); prepare(); var last = root.querySelector("#s" + get(Y, 0)); if (last) last.scrollIntoView(); else p.querySelector("details").open = true;
  }
  function start() { host = document.createElement("div"); host.id = "gs2-test-site"; root = host.attachShadow({ mode: "open" }); root.appendChild(el("style", { text: CSS })); root.appendChild(el("button", { id: "tab", text: "TEST SITE", "aria-label": "Test site: open the checklist", on: open })); root.appendChild(el("div", { id: "p", role: "dialog", "aria-label": "Test checklist", hidden: "" })); document.body.appendChild(host); }
  if (document.body) start(); else addEventListener("DOMContentLoaded", start);
})();
