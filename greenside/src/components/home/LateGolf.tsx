// P15 — golf that reached Home after it was drawn (src/lib/homeArrivals.ts): one bar over the foot of the page, so nothing
// moves under the golfer's thumb. One round opens; anything else is put in its place at the top of Home.
import { useEffect, useRef } from "react";
import { Play, ChevronRight } from "lucide-react";
import { openResume, type ResumeItem } from "../../lib/homeResume";
import type { EventRow } from "../../lib/golfFeed";
import type { Play as Plan } from "../../lib/plays";

export default function LateGolf({ rounds, plans, events, onShow }: { rounds: ResumeItem[]; plans: Plan[]; events: EventRow[]; onShow: () => void }) {
  const n = rounds.length + plans.length + events.length, since = useRef(0);
  useEffect(() => { since.current = n ? performance.now() : 0; }, [n]);
  if (!n) return null;
  const one = n === 1 ? rounds[0] : undefined, title = one?.title || (n === 1 ? plans[0]?.title || events[0]?.title : rounds.length === n ? `${n} rounds` : `${n} to open`);
  const go = () => {
    if (performance.now() - since.current < 500) return; // a tap already on its way to what was here
    if (one) openResume(one); else { onShow(); window.scrollTo({ top: 0 }); }
  };
  return <div className="hl-late" role="status"><button type="button" data-testid="late-golf" onClick={go}><Play size={18} aria-hidden="true" /><span><b>{one ? (one.kind === "submit" ? "Submit to league" : "Resume round") : rounds.length === n ? "In progress" : "Today's Golf"}</b><small>{one?.sim ? `${title} · Simulator` : title}</small></span><ChevronRight size={18} aria-hidden="true" /></button></div>;
}
