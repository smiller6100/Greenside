// A port for a running-app test's local server. Every gate used to carry its own default (8931 was the default of
// four of them, 8971 of four more), so two gates could not run at the same time and a port left open by an
// interrupted run failed the next one with EADDRINUSE. The operating system now hands out a free port; the gate's own
// environment variable (for example P12R3_PORT=8973) still pins it when a fixed port is wanted.
import { createServer } from "node:net";

export async function freePort(pinned) {
  const want = Number(pinned);
  if (Number.isInteger(want) && want > 0) return want;
  return await new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close((e) => (e ? reject(e) : resolve(port))); });
  });
}
