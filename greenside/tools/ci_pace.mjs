// The pace of the server suites on a shared CI runner (loaded by run_all_tests.sh with `node --import` when TEST_PACE is above 1).
//
// Many suites send a message, pause for a fixed 20-600 ms and read the answer. On a shared runner the worker is sometimes slower than that
// pause, so a different one of them failed on each run with nothing wrong in GS2 (docs/review/p9_integ/DEPLOY9_CI_FLAKES.md). This gives
// every such pause of the TEST process TEST_PACE times as long. It changes no assertion, skips and repeats nothing, never touches the worker (a
// process of its own), and makes "nothing arrives" checks stricter: they listen for longer. New tests still wait for the answer itself (`until`).
import { promisify } from "node:util";
const pace = Math.min(10, Number(process.env.TEST_PACE) || 1), real = globalThis.setTimeout;
if (pace > 1) {
  const paced = (fn, ms, ...a) => real(fn, ms >= 20 && ms <= 600 ? ms * pace : ms, ...a);
  Object.defineProperty(paced, promisify.custom, { value: (ms, v, o) => real[promisify.custom](ms >= 20 && ms <= 600 ? ms * pace : ms, v, o) });
  globalThis.setTimeout = paced;
}
