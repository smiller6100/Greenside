// PREMIUM — unit tests for the premium audit's pure rules (ux/premium_checks.mjs): emoji detection, WCAG
// contrast maths, small-text classification, P0 gate classes, console-noise filtering and finding grouping.
// The running-app gate itself is ux/premium_audit.mjs --gate (needs a browser); this keeps its rules honest.
import { hasEmoji, parseColor, contrast, isSmallText, severityOf, isConsoleNoise, groupFindings, offScale, FONT_SCALE, RADIUS_SCALE, P0_KINDS, PREM_KINDS, STRICT_KINDS, SAFE_INSETS, inPageAudit } from "../ux/premium_checks.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };

// emoji: colour pictographs are caught; typographic symbols are not
for (const s of ["Nice round \u{1F3CC}", "\u26F3 Hole 1", "\u2B50 Favourite", "flag \u{1F1FA}\u{1F1F8}", "1\uFE0F\u20E3", "\u2764\uFE0F", "\u{1F3C6}"]) ok(hasEmoji(s), `emoji detected: ${JSON.stringify(s)}`);
for (const s of ["\u00A9 GS2", "Pinecrest\u2122", "A \u2194 B", "Done \u2713", "Play \u25B6", "\u00B7 Dec 17", "Par 4 \u2014 412 yds", "", null, "+2 / \u22121", "\u2190 Back"]) ok(!hasEmoji(s), `not an emoji: ${JSON.stringify(s)}`);

// colour parsing + WCAG contrast
ok(Math.abs(contrast(parseColor("#000"), parseColor("#fff")) - 21) < 0.01, "black on white = 21:1");
ok(Math.abs(contrast(parseColor("#fff"), parseColor("#fff")) - 1) < 0.001, "white on white = 1:1");
ok(Math.abs(contrast(parseColor("#767676"), parseColor("#ffffff")) - 4.54) < 0.02, "#767676 on white ~4.54 (the AA boundary grey)");
ok(contrast(parseColor("rgba(0,0,0,0.5)"), parseColor("#ffffff")) < 4.5, "half-transparent black on white is composited (< 4.5)");
ok(Math.abs(contrast(parseColor("color(srgb 1 1 1)"), parseColor("rgb(0, 0, 0)")) - 21) < 0.01, "color(srgb …) form parses");
ok(parseColor("transparent").a === 0 && parseColor("rgba(1, 2, 3, 0.25)").a === 0.25 && parseColor("#11223380").a > 0.49, "alpha parsed from rgba/#rrggbbaa/transparent");
ok(contrast(parseColor("#f4f2e8"), parseColor("#102a21")) > 4.5, "Signature ivory ink on deep forest passes AA");
ok(contrast(parseColor("#c4f34b"), parseColor("#f4f2e8")) < 4.5, "lime on ivory fails AA for small text (a real trap)");

// small-text rule
ok(isSmallText(14, 400) && isSmallText(18, 700) && isSmallText(23, 400), "14/400, 18/700, 23/400 are small text");
ok(!isSmallText(24, 400) && !isSmallText(19, 700), "24/400 and 19/700 are large text");

// P0 gate classes are exactly the four the owner directive names (+ page errors, which are console errors)
ok(["overlap-interactive", "h-overflow", "console-error", "emoji", "page-error"].every((k) => P0_KINDS.has(k)) && P0_KINDS.size === 5, "P0 set = interactive overlap, horizontal overflow, console/page errors, emoji");
for (const k of ["overlap-interactive", "h-overflow", "console-error", "page-error", "emoji"]) ok(severityOf(k) === "P0", `${k} is P0`);
for (const k of ["text-overlap", "clipped-text", "low-contrast"]) ok(severityOf(k) === "P1", `${k} is P1 (reported, never gate-failing)`);
ok(severityOf("tap-target", { min: 20 }) === "P1" && severityOf("tap-target", { min: 40 }) === "P2", "tap targets: < 24 px P1, 24-43 px P2");
// The strict kinds: gate-failing only for an area that audits itself strictly; never promoted to P0 for everyone.
ok(["tap-target", "clipped-text", "text-overlap", "low-contrast", "low-contrast-number", "popup-no-close", "dialog-scrim", "truncated-number", "safe-area", "dead-end", "layout-shift", "flow-step-failed"].every((k) => STRICT_KINDS.has(k)) && STRICT_KINDS.size === 12, "strict set = the twelve premium rules an audited area must hold");
ok([...STRICT_KINDS].every((k) => !P0_KINDS.has(k)), "no strict kind is a P0 kind (other areas' gates are unchanged)");
for (const k of ["popup-no-close", "dialog-scrim", "truncated-number", "safe-area", "dead-end", "layout-shift", "low-contrast-number"]) ok(severityOf(k) === "P1", `${k} is reported as P1`);
ok(severityOf("duplicate-control") !== "P0" && !STRICT_KINDS.has("duplicate-control"), "duplicate-control is a review prompt, not a gate (a tab and its submit button may share a label)");
ok(severityOf("nested-action") === "P2" && severityOf("truncated") === "P2", "nested corner actions and ellipsis truncation are polish (P2)");

// PREM-COMPETE rules: reported as P1 (never added to the P0 gate set here; ux/prem_compete_app_test.mjs asserts each at zero)
for (const k of ["popup-no-close", "dead-end", "safe-area", "truncated-number"]) ok(severityOf(k) === "P1" && !P0_KINDS.has(k), `${k} is P1`);

// console noise: blocked third-party hosts and expected 4xx are not app defects; 5xx and app errors are
ok(isConsoleNoise("Failed to load resource: net::ERR_FAILED", "https://fonts.gstatic.com/x.woff2", false), "blocked font host is noise");
ok(isConsoleNoise("Failed to load resource: the server responded with a status of 404 (Not Found)", "/api/cup/ZZZZZZ", true), "404 on a not-found state is expected");
ok(!isConsoleNoise("Failed to load resource: the server responded with a status of 404 (Not Found)", "/api/round/X", false), "an unexpected 404 is reported");
ok(!isConsoleNoise("Failed to load resource: the server responded with a status of 500 ()", "/api/x", true), "a 5xx is never noise");
ok(!isConsoleNoise("TypeError: Cannot read properties of undefined (reading 'map')", "", true), "an app exception is never noise");

// grouping
const g = groupFindings([{ route: "a", kind: "tap-target", sig: "button.chip", combo: "390" }, { route: "a", kind: "tap-target", sig: "button.chip", combo: "320" }, { route: "a", kind: "tap-target", sig: "button.chip", combo: "390" }, { route: "b", kind: "tap-target", sig: "button.chip", combo: "390" }]);
ok(g.length === 2 && g.find((x) => x.route === "a").count === 3 && g.find((x) => x.route === "a").combos.length === 2, "findings group by route+kind+signature with combos de-duplicated");

// scales
ok(!offScale(14, FONT_SCALE) && offScale(13.5, FONT_SCALE, 0.25) && offScale(19, FONT_SCALE), "type scale membership");
ok(!offScale(12, RADIUS_SCALE) && !offScale(120, RADIUS_SCALE) && offScale(7, RADIUS_SCALE, 0.4), "radius scale (pills count as 999)");

// the in-page function must be self-contained (Playwright serialises its source)
const src = inPageAudit.toString();
ok(!/\b(hasEmoji|parseColor|contrast|severityOf|EMOJI_RE)\(/.test(src.replace(/const (parseC|ov|ratio|lum|ch)\b/g, "")), "inPageAudit does not reference module-scope helpers");
ok(/elementFromPoint/.test(src) && /scrollWidth/.test(src) && /Emoji_Presentation/.test(src), "inPageAudit carries hit-testing, overflow and emoji checks");

// PREM — the premium rules of the final audit: reported app-wide (P1), gate-failing in the area gates that cleared them
ok(["popup-no-close", "dead-end", "truncated-number", "safe-area", "low-contrast-number", "layout-shift"].every((k) => PREM_KINDS.has(k)) && PREM_KINDS.size === 6, "premium rule set = popup without Close, dead end, hidden number, safe area, outdoor number, layout shift");
ok([...PREM_KINDS].every((k) => STRICT_KINDS.has(k)), "one definition: a strict state holds every premium rule");
for (const k of PREM_KINDS) ok(severityOf(k) === "P1" && !P0_KINDS.has(k), `${k} is P1 in the app-wide audit`);
ok(SAFE_INSETS.portrait.top === 0 && SAFE_INSETS.portrait.bottom === 34 && SAFE_INSETS.landscape.left === 47 && SAFE_INSETS.landscape.right === 47 && SAFE_INSETS.landscape.bottom === 21, "emulated iPhone insets: no top inset under a non-translucent status bar; home indicator and landscape sides are real");
ok(/role=dialog/.test(src) && /=== "Close"/.test(src) && /out\.noClose/.test(src) && /num: /.test(src) && /opts\.safe/.test(src) && /out\.safeArea/.test(src) && /number \}/.test(src) && /out\.deadEnd/.test(src) && /out\.scrim/.test(src), "inPageAudit carries the popup-Close (named exactly Close), scrim, hidden-number, safe-area, outdoor-number and dead-end checks");
ok(/out\.noClose/.test(src) && /out\.deadEnd/.test(src) && /out\.safeArea/.test(src) && /num: /.test(src), "inPageAudit carries the popup-Close, dead-end, safe-area and hidden-number checks");
ok(/=== "Close"/.test(src), "a popup's dismiss control must be named exactly Close");

console.log(`\nPremium audit rules: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
