// P15 D13 — a strip of views to choose from. With a single view there is nothing to choose: its name is a label, not a button.
import { Children, isValidElement, type ReactNode } from "react";

export default function ViewStrip({ children }: { children: ReactNode }) {
  const all = Children.toArray(children).filter(isValidElement);
  if (all.length === 1) return <p className="seg-one">{(all[0].props as { children?: ReactNode }).children}</p>;
  return <div className="seg wrap">{children}</div>;
}
