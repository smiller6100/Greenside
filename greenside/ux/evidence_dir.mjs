// Where a running-app test writes its screenshots. Every test names its evidence folder through evidenceDir(), so one
// rule holds everywhere: with SHOTS=0 (how ux/run_app_gates.sh runs every gate) nothing is written into the repository.
// The folder returned then is a throwaway directory outside the checkout, so a test that takes a screenshot without
// asking first still leaves the tree clean. Without SHOTS=0 it is docs/review/<parts...> under the app root, created.
//   const SHOTS = evidenceDir(ROOT, "p12", "final");
import { mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
export const shotsOff = () => process.env.SHOTS === "0";
let scratch = null;
export function evidenceDir(root, ...parts) {
  const d = shotsOff() ? join(scratch || (scratch = mkdtempSync(join(tmpdir(), "gs2-shots-"))), ...parts) : join(root, "docs", "review", ...parts);
  mkdirSync(d, { recursive: true });
  return d;
}
