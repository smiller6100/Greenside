// LGSCHED9 — the sheet used by season setup and the event editor. MODAL9: now built on the shared <Sheet>
// (src/components/ui/Sheet.tsx), so it inherits the one popup contract: a visible 44x44 X ("Close") in a fixed
// header, Escape / Back / backdrop close, focus trap + return to the opener, safe areas, landscape and keyboard
// handling, and closing never performs an action (nothing is saved or sent on close). The lgs-* classes are kept
// as stable visual / test hooks.
import { Sheet } from "../ui/Sheet";

export default function LgSheet({ title, sub, onClose, children, foot, wide, dirty }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; foot?: React.ReactNode; wide?: boolean; labelId?: string; dirty?: boolean }) {
  return (
    <Sheet title={title} subtitle={sub} onClose={() => onClose()} dirty={dirty}
      backdropClassName="modal lgs-modal" className={`lgs-sheet${wide ? " wide" : ""}`}
      headClassName="lgs-head" titleClassName="lgs-head-t" closeClassName="lgs-x" bodyClassName="lgs-body"
      foot={foot} footClassName="lgs-foot">
      {children}
    </Sheet>
  );
}
