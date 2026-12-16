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

const root = createRoot(document.getElementById("root")!);
root.render(<Scorecard holeNums={holeNums} pars={pars} players={players} editable={false} />);
