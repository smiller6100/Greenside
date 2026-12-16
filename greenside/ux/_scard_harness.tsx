// Mount the shared <Scorecard> with populated data for the visual harness (screenshots + contrast/overflow).
import { createRoot } from "react-dom/client";
import Scorecard from "../src/components/Scorecard";

const holeNums = Array.from({ length: 18 }, (_, i) => i + 1);
const pars = [4, 5, 3, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4];
// Long name (overflow test), multiple golfers, one complete round, one incomplete, varied scores for indicators.
const complete = [4, 6, 2, 4, 5, 3, 5, 4, 3, 4, 3, 7, 4, 5, 4, 2, 5, 4];
const incomplete = [5, 5, 4, null, 4, 3, null, 4, 5, null, null, 6, 4, null, 4, 3, null, null];
const players = [
  { name: "Alexandra Montgomery-Fitzgerald", isMe: true, scores: complete },
  { name: "Bo", scores: [3, 5, 3, 4, 4, 2, 5, 4, 4, 4, 3, 5, 4, 4, 3, 3, 5, 4] },
  { name: "Christopher Wellington III", scores: incomplete },
];

// A back-nine-only round (holes 10–18) to exercise correct "In" labeling, and a no-par round for par gating.
const backNine = Array.from({ length: 9 }, (_, i) => i + 10);
const root = createRoot(document.getElementById("root")!);
root.render(
  <div>
    <h3 style={{ color: "var(--ink)", font: "700 14px system-ui", margin: "4px 0 8px" }}>Read-only (18 holes, par)</h3>
    <Scorecard holeNums={holeNums} pars={pars} players={players} editable={false} />
    <h3 style={{ color: "var(--ink)", font: "700 14px system-ui", margin: "16px 0 8px" }}>Editable (direct entry)</h3>
    <Scorecard holeNums={holeNums} pars={pars} players={[{ name: "You", isMe: true, scores: incomplete }]} editable />
    <h3 style={{ color: "var(--ink)", font: "700 14px system-ui", margin: "16px 0 8px" }}>Back nine only, no par</h3>
    <Scorecard holeNums={backNine} players={[{ name: "You", isMe: true, scores: complete.slice(9) }]} editable={false} />
  </div>
);
