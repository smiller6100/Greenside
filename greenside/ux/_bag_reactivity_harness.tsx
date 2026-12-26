// My Bag reactivity harness (ux/mybag_dnd_edit_test.mjs): mounts the REAL My Bag screen next to the REAL
// downstream consumers — the shared hole-experience hook (useHoleExperience), the club recommendation
// (the Smart Caddie) and the shared shot-tracking selector (ShotTracker) wired exactly as Round/Cup wire them —
// so the browser test can prove an edit/reorder/removal in My Bag re-renders every consumer immediately, and
// that a historical shot keeps its name snapshot while the selector shows the renamed club.
import { createRoot } from "react-dom/client";
import MyBag from "../src/components/MyBag";
import ShotTracker from "../src/components/ShotTracker";
import { useHoleExperience } from "../src/lib/useHoleExperience";
import { advise, caddieClubs } from "../src/lib/caddie";
import type { ClubRef, Shot } from "../src/lib/useShotTracking";

let renders = 0;
const pastShots: Shot[] = [{ clubId: "c7", club: "7 iron", lat: 0, lng: 0, recordedAt: 1, fixTs: 1, dist: 151 }];

function Consumer() {
  const { bag } = useHoleExperience();
  renders++;
  const rec = { club: advise({ yds: 150, clubs: caddieClubs(bag), lie: "fairway" }).pick?.club };
  // Same club-list resolution Round.tsx / Cup.tsx use for the shot selector (stable ids; putter excluded).
  const shotClubs: ClubRef[] = bag.filter((c) => c.type !== "putter").map((c) => ({ id: c.id, name: c.name }));
  const sel = shotClubs.find((c) => c.id === "c7") || shotClubs[0] || { name: "-" };
  return (
    <div id="consumer" data-renders={renders}>
      <div id="rec150">{rec.club ? rec.club.name : "none"}</div>
      <div id="order">{bag.map((c) => c.name).join("|")}</div>
      <ShotTracker clubs={shotClubs} selected={sel} onSelect={() => {}} shots={pastShots} onMark={() => {}} onUndo={() => {}} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <div className="gs"><div className="frame"><MyBag /><Consumer /></div></div>
);
