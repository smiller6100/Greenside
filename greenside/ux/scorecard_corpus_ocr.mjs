// WS-G (P3b) — OPTIONAL local OCR baseline for the synthetic scorecard corpus: runs Tesseract 5 (offline, free;
// a dev-time tool, NOT part of the app or of production) on every corpus image and commits the raw text to
// ux/fixtures/scorecards/reads/<id>.tesseract.txt. The registered corpus test parses these committed texts, so the
// suite never needs Tesseract installed. Run: node ux/scorecard_corpus_ocr.mjs   (needs `tesseract` on PATH)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { CARDS } from "./fixtures/scorecards/corpus.mjs";
const IMG = new URL("./fixtures/scorecards/img/", import.meta.url).pathname;
const OUT = new URL("./fixtures/scorecards/reads/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
let ver = ""; try { ver = execFileSync("tesseract", ["--version"], { encoding: "utf8" }).split("\n")[0]; } catch { console.error("tesseract not installed"); process.exit(1); }
for (const c of CARDS) {
  const t0 = Date.now();
  const text = execFileSync("tesseract", [IMG + c.id + ".jpg", "stdout", "--psm", "6"], { encoding: "utf8", env: { ...process.env, OMP_THREAD_LIMIT: "1" }, stdio: ["ignore", "pipe", "ignore"] });
  writeFileSync(OUT + c.id + ".tesseract.txt", `# ${ver} --psm 6 (raw output, unedited)\n` + text);
  console.log(`  ${c.id}: ${text.split("\n").filter(Boolean).length} lines (${Date.now() - t0} ms)`);
}
