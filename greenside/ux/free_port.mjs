// A port for a running-app test's local server. Every gate used to carry its own default (8931 was the default of
// four of them, 8971 of four more), so two gates could not run at the same time and a port left open by an
// interrupted run failed the next one with EADDRINUSE. The gate's own environment variable (for example
// P12R3_PORT=8973) still pins it when a fixed port is wanted.
// The port is taken from BELOW the range the operating system hands out by itself (32768 and up on Linux). A port asked
// from the system (listen on 0), closed and opened again a moment later could meanwhile be given to any outgoing
// connection of a browser or a worker next door: that is how b7_history_nav stopped with EADDRINUSE on 35001 in CI.
import { createServer } from "node:net";

const FROM = 10240, SIZE = 32000 - FROM, given = new Set();
let next = (process.pid * 97) % SIZE; // gates that start together start looking in different places
const free = (port) => new Promise((resolve) => {
  const s = createServer(); s.once("error", () => resolve(false));
  s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
});
export async function freePort(pinned) {
  const want = Number(pinned);
  if (Number.isInteger(want) && want > 0) return want;
  for (let i = 0; i < 400; i++) { const port = FROM + next; next = (next + 1) % SIZE; if (!given.has(port) && await free(port)) { given.add(port); return port; } }
  throw new Error("no free port between " + FROM + " and 32000");
}
