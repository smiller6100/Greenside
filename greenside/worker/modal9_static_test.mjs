// MODAL9 (Package 9 A6) — permanent static gate: no popup, modal, dialog, bottom sheet or full-screen overlay can
// be added to the SPA without the shared dismissal contract (src/components/ui/Sheet.tsx / Dialog.tsx, or the
// src/lib/overlay9.ts hook for bespoke non-modal popovers). Fails when:
//   - a file renders dialog / overlay markup but does not use the shared component or hook;
//   - a raw backdrop (className "modal", "chatwrap", "editwrap", "roundswrap", "tn-modal", "rm-modal-bg", ...) is
//     written by hand outside the shared component (except the listed hook-based components, each with a reason);
//   - a role="dialog" file has no close control whose accessible name is "Close";
//   - a close control is labelled with lowercase "close" / a bare glyph (inconsistent accessible name);
//   - the shared component / hook / CSS lose a part of the contract (44px X, Escape, Back, focus, safe areas, keyboard).
// Run: node worker/modal9_static_test.mjs
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const ROOT = process.cwd(), SRC = join(ROOT, "src");
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []; });
const files = walk(SRC).map((p) => ({ p, rel: relative(ROOT, p).replace(/\\/g, "/"), s: readFileSync(p, "utf8") }));

const SHARED = new Set(["src/components/ui/Sheet.tsx", "src/components/ui/Dialog.tsx", "src/lib/overlay9.ts", "src/components/NavDrawer.tsx", "src/components/ui/ask9.tsx"]);
const usesContract = (s) => /from ["'][./]*(components\/)?ui\/(Sheet|Dialog)["']|from ["'][./]*ui\/(Sheet|Dialog)["']|from ["'][./]*lib\/overlay9["']|from ["'][./]*overlay9["']|<NavDrawer\b/.test(s);
// markup that means "this file renders an overlay"
const MARK = /role="(dialog|alertdialog)"|aria-modal|className=\{?["`](modal|chatwrap|editwrap|roundswrap|drawer-wrap|tn-modal|rm-modal-bg|sa-print-overlay)\b/;
// hand-written backdrops. Hook-based exceptions keep their own (already compliant) markup:
const RAW = /<div[^>]*className=\{?["`](modal|chatwrap|editwrap|roundswrap|tn-modal|rm-modal-bg)\b/;
const RAW_OK = {
  "src/components/MyBag.tsx": "club form: own focus order + in-sheet remove confirmation; overlay9 hook gives Back / Escape stack",
  "src/components/cup/CupShare.tsx": "share sheet: overlay9 hook; 44px X .csh-x focused on open (cup tests)",
  "src/components/cup/SeatManager.tsx": "seat sheet: overlay9 hook; focuses the requested seat on open",
  "src/components/cup/CupFinal.tsx": "match-complete card: overlay9 hook; shown once per match (seen-key), never re-opens",
  "src/screens/Cup.tsx": "Cup invite sheet: overlay9 hook; hands over to AddGolfers (shared Sheet)",
  "src/components/ScoreEditor.tsx": "score editor (OWNER-3/4/5): overlay9 hook; opens only from Scorecard cells",
};

for (const f of files) {
  if (SHARED.has(f.rel)) continue;
  if (MARK.test(f.s)) ok(usesContract(f.s), `${f.rel}: renders dialog/overlay markup without the shared Sheet/Dialog or the overlay9 hook`);
  if (RAW.test(f.s)) ok(!!RAW_OK[f.rel], `${f.rel}: hand-written backdrop — build it with <Sheet>/<Dialog> (src/components/ui)`);
  if (/role="(dialog|alertdialog)"/.test(f.s)) ok(/aria-label=("Close"|\{[^}]*"Close")/.test(f.s) || /<Sheet\b|<Dialog\b/.test(f.s), `${f.rel}: a role="dialog" without a close control named "Close"`);
  ok(!/aria-label="close"/.test(f.s), `${f.rel}: close control labelled lowercase "close" — use "Close"`);
  // a bare text glyph as the only close affordance (no accessible name)
  ok(!/<button[^>]*>\s*[✕×]\s*<\/button>/.test(f.s.replace(/aria-label="[^"]+"[^>]*>\s*[✕×]/g, "")), `${f.rel}: a bare ✕/× close glyph without an accessible name`);
}

// native browser boxes (GAP-4c): NONE anywhere in src/. window.prompt() / confirm() / alert() cannot be styled, have no
// 44px X, ignore the app's themes and block the page; askText / askConfirm / askNotice (src/components/ui/ask9) replace
// them. There is no allowlist: any call, with or without "window.", with any argument, fails the gate.
// (a bare name must be followed directly by "(": prose in JSX such as "you confirm (a two-step handoff)" is not a call)
const NATIVE = /(^|[^.\w$])(?:(?:window|globalThis|self)\s*\.\s*(prompt|confirm|alert)\s*\(|(prompt|confirm|alert)\()/gm;
let nativeCalls = 0;
for (const f of files) {
  // comments and string / template text are not code; a local `function confirm()` declaration is not a call
  const code = f.s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\/\/ .*$/gm, "").replace(/\bfunction\s+(prompt|confirm|alert)\s*\(/g, "function $1_decl(");
  const hits = [...code.matchAll(NATIVE)].map((m) => m[2] || m[3]);
  nativeCalls += hits.length;
  ok(hits.length === 0, `${f.rel}: native ${[...new Set(hits)].join(" / ")}() — use askText / askConfirm / askNotice from src/components/ui/ask9 (${hits.length} call${hits.length === 1 ? "" : "s"})`);
}
// the detector itself: it sees every spelling, and does not fire on the in-app helpers or on property calls
{ const seen = (t) => [...t.matchAll(NATIVE)].length;
  ok(seen("if (window.confirm(`Remove ${n}?`)) go();") === 1 && seen("if (confirm(msg)) x();") === 1 && seen("const r = prompt('Why');") === 1 && seen("  alert(e);") === 1 && seen("globalThis.alert (x)") === 1 && seen("x = window . prompt(q)") === 1, "native-dialog detector: finds window.confirm, bare confirm / prompt / alert, and spaced or globalThis forms");
  ok(seen("and you confirm (a two-step handoff)") === 0 && seen("await askConfirm(msg)") === 0 && seen("dlg.confirm(x)") === 0 && seen("onClick={confirm}") === 0 && seen("this.alert(x); obj?.prompt(y); isConfirm(x); reconfirm(y)") === 0, "native-dialog detector: ignores askConfirm, method calls and names that merely end in confirm"); }
const ask = readFileSync(join(SRC, "components/ui/ask9.tsx"), "utf8");
ok(/<Dialog\b/.test(ask) && /onClose=\{\(\) => done\(null\)\}/.test(ask) && /onClose=\{\(\) => done\(false\)\}/.test(ask), "ask9: built on Dialog; closing resolves as cancelled (null / false)");
ok(/disabled=\{!ok\}/.test(ask), "ask9: a required reason keeps the confirm button disabled");

// the shared component enforces the contract
const sheet = readFileSync(join(SRC, "components/ui/Sheet.tsx"), "utf8");
ok(/className=\{`m9-x/.test(sheet) && /aria-label=\{p\.closeLabel \|\| "Close"\}/.test(sheet), "Sheet: renders the X with default accessible name Close");
ok(/role=\{p\.role \|\| "dialog"\}/.test(sheet) && /aria-modal="true"/.test(sheet), "Sheet: role=dialog + aria-modal");
ok(/useOverlay\(/.test(sheet), "Sheet: uses the overlay contract hook");
ok(/dirty/.test(sheet) && /Keep editing/.test(sheet) && /Discard/.test(sheet), "Sheet: unsaved changes ask (Keep editing / Discard)");
ok(!/onClose\([^)]*\)\s*;\s*(start|join|submit|confirm|delete)/i.test(sheet), "Sheet: close performs no action");
const dlg = readFileSync(join(SRC, "components/ui/Dialog.tsx"), "utf8");
ok(/<Sheet\b/.test(dlg) && /onClose=\{\(\) => p\.onCancel\(\)\}/.test(dlg), "Dialog/ConfirmDialog: built on Sheet; close = cancel");
const hook = readFileSync(join(SRC, "lib/overlay9.ts"), "utf8");
ok(/addEventListener\("popstate"/.test(hook) && /history\.pushState/.test(hook) && /history\.back\(\)/.test(hook), "overlay9: Back closes (history entry pushed, consumed on close)");
ok(/key !== "Escape"/.test(hook) && /stack\[stack\.length - 1\]/.test(hook), "overlay9: Escape closes the topmost overlay only");
ok(/openerRef/.test(hook) && /opener\.focus/.test(hook), "overlay9: focus returns to the opener");
ok(/visualViewport/.test(hook), "overlay9: on-screen keyboard tracked (visualViewport)");
ok(/stateDepth\(\) === depth/.test(hook), "overlay9: never goes back past a route a close navigated to");
ok(/location\.href !== e\.url/.test(hook), "overlay9: a hash navigation (popstate to another URL) is never treated as an overlay Back");
const css = readFileSync(join(SRC, "styles.css"), "utf8");
const blk = (css.match(/\/\* MODAL9 —[\s\S]*?\/\* MODAL9 end \*\//) || [""])[0];
ok(!!blk, "styles.css: one tagged MODAL9 block");
ok(/\.m9-x \{[^}]*width: 44px; height: 44px/.test(blk), "CSS: X is 44 x 44");
ok(/safe-area-inset-top/.test(blk) && /safe-area-inset-bottom/.test(blk), "CSS: safe areas respected");
ok(/gs-sheet-head/.test(sheet) && /gs-sheet-x/.test(sheet) && /gs-sheet-body/.test(sheet) && /gs-sheet-title/.test(sheet), "Sheet: uses DESIGN9's sheet classes for its look (no duplicate styling)");
ok(/\.m9-head \{[^}]*flex: none/.test(blk) && /\.m9-body \{[^}]*overflow-y: auto/.test(blk), "CSS: header fixed, body scrolls (X never scrolls away)");
ok(/orientation: landscape/.test(blk), "CSS: landscape sizing");
ok(/\.m9-kb/.test(blk), "CSS: keyboard-open sizing");
ok(!/#[0-9a-fA-F]{3,8}\b/.test(blk), "CSS: MODAL9 block is token-based (no hard-coded hex colours)");
// the owner's reproduction stays fixed
const round = readFileSync(join(SRC, "screens/Round.tsx"), "utf8");
const inv = (round.match(/<Sheet title="Invite your group"[\s\S]*?<\/Sheet>/) || [""])[0];
ok(!!inv, "Round: Invite your group is a shared Sheet (visible X)");
ok(/onClose=\{\(\) => setInviteOpen\(false\)\}/.test(inv), "Round: closing the invite sheet only closes it (no scoring started)");
ok(/Back to Home/.test(inv) && /Cancel round/.test(inv), "Round: invite sheet offers leave (round kept) and cancel exits");

console.log(`MODAL9 static popup contract: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
