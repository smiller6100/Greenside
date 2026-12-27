// P15 — the finished competitions of a list, closed at its end. Nothing is shown when there are none.
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
export default function ArchivedFold({ n, children }: { n: number; children: ReactNode }) {
  return n > 0 ? <details className="arch-fold" data-testid="archived"><summary><ChevronRight size={16} aria-hidden="true" /> Archived ({n})</summary>{children}</details> : null;
}
