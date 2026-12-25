// Build stamp: which revision a build was made from, written to /version.json at build time (vite.config.ts).
// It is a static file and is shown nowhere in the app; tools/verify_live.sh reads it to confirm the live revision
// exactly. A promotion to the live branch is a new commit with the tree of the reviewed commit, so the stamp carries
// both: `commit` (the commit that was built) and `tree` (its content; equal for the reviewed and the promoted commit).
// `dirty` is true when tracked files differed from that commit at build time: such a build is not that revision.
import { execSync } from "node:child_process";
import type { Plugin } from "vite";

export type Stamp = { commit: string; tree: string; dirty: boolean; built: string };
type Run = (cmd: string) => string;
const sh: Run = (cmd) => execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
const HEX40 = /^[0-9a-f]{40}$/;

export function buildStamp(run: Run = sh, now: Date = new Date()): Stamp {
  const get = (cmd: string) => { try { return run(cmd); } catch { return ""; } };
  const commit = get("git rev-parse HEAD"), tree = get("git rev-parse HEAD^{tree}");
  let dirty = true;                                   // unknown counts as dirty: never claim a revision that was not checked
  try { dirty = run("git status --porcelain --untracked-files=no") !== ""; } catch { /* not a git checkout */ }
  const known = HEX40.test(commit) && HEX40.test(tree);
  return { commit: known ? commit : "unknown", tree: known ? tree : "unknown", dirty: known ? dirty : true, built: now.toISOString() };
}

export default function buildStampPlugin(): Plugin {
  return {
    name: "gs-build-stamp",
    apply: "build",
    generateBundle() { this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify(buildStamp()) + "\n" }); },
  };
}
